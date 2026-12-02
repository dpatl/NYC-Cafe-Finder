"""Score a ``CafeCandidate`` against existing cafes: accept, review or new.

Conservative by design: when in doubt the decision is ``review``. Existing cafes
without coordinates can only be reached by phone or address, and only to ``review``.

Guards against false accepts on real data: the name rule also needs a high
``token_sort_ratio`` (``token_set_ratio`` scores 100 when one name is a subset of the
other, e.g. "Joe & The Juice" vs "Joe Coffee"); a pair whose token sets are a strict
subset is at most ``review`` unless an identifying phone also agrees (an equal address
does not lift it: multi-tenant buildings); the phone and address rules also need a
``token_sort_ratio`` at their own threshold; two different street keys cap a name and
distance match at ``review``; phones shared by several existing cafes do not identify
one; an equal street key beyond 2 km is ignored.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Literal

from rapidfuzz import fuzz

from pipeline.matching.geo import GridIndex, haversine_m
from pipeline.matching.normalize import normalize_name, numbers_differ, street_key
from pipeline.places.candidate import CafeCandidate, normalize_phone

# ACCEPT rules.
ACCEPT_NAME_SCORE = 90
ACCEPT_NAME_DISTANCE_M = 75
ACCEPT_PHONE_NAME_SCORE = 70
ACCEPT_PHONE_DISTANCE_M = 150
ACCEPT_ADDRESS_NAME_SCORE = 80
ACCEPT_ADDRESS_DISTANCE_M = 100
# REVIEW rules.
REVIEW_NAME_SCORE = 70
REVIEW_NAME_DISTANCE_M = 200
REVIEW_PHONE_DISTANCE_M = 2000
# Equal street keys only count when the cafes are at most this far apart.
ADDRESS_MAX_DISTANCE_M = 2000
# A phone held by this many existing cafes or more is non-identifying (head offices,
# chains, data-entry placeholders) and is ignored by the phone rules.
SHARED_PHONE_MIN_CAFES = 3
# Among several accept-level cafes, the best must beat the next by this many points
# and be the nearest, otherwise the decision is review.
AMBIGUITY_MARGIN = 10

Kind = Literal["accept", "review", "new"]

# ``cafes.match_exclude`` (task 71). A ``not_a_cafe`` row (a clothing store, a gas
# station, a corporate office, a restaurant) is left out of mention matching and never
# names a venue by handle. A ``generic_name`` row ("Coffee Shop", "WORK CAFE", "The
# Corner") never names a venue by handle and is never auto-matched to a mention; it may
# still be suggested for review. Null: an ordinary cafe.
NOT_A_CAFE = "not_a_cafe"
GENERIC_NAME = "generic_name"
MATCH_EXCLUDE_VALUES: frozenset[str] = frozenset({NOT_A_CAFE, GENERIC_NAME})


@dataclass(frozen=True)
class ExistingCafe:
    """A row of ``cafes`` as the matcher sees it.

    ``borough`` (spelled as in ``cafes.borough``) is optional; only the mention
    matcher's borough rule reads it.
    """

    id: int
    name: str
    address: str | None
    phone: str | None
    website: str | None
    latitude: float | None
    longitude: float | None
    borough: str | None = None
    # Not used for matching; lets a loader skip fills of a value already set.
    opening_hours: str | None = None
    # ``cafes.match_exclude``: None, ``NOT_A_CAFE`` or ``GENERIC_NAME`` (task 71).
    match_exclude: str | None = None


def handle_names(cafes: Iterable[ExistingCafe]) -> frozenset[str]:
    """Names a cafe handle may match: every cafe whose ``match_exclude`` is null.

    A flagged row's name is left out even when an unflagged row spells it in another
    case, so flag every spelling of a generic name.
    """
    cafe_list = list(cafes)
    flagged = {c.name.casefold() for c in cafe_list if c.match_exclude is not None}
    return frozenset(
        c.name for c in cafe_list if c.match_exclude is None and c.name.casefold() not in flagged
    )


@dataclass(frozen=True)
class MatchDecision:
    """The outcome for one candidate; ``reasons`` is always strict-JSON serialisable."""

    kind: Kind
    cafe_id: int | None
    score: float
    reasons: dict[str, object] = field(hash=False)


@dataclass(frozen=True)
class _Evaluation:
    cafe: ExistingCafe
    name_score: float
    name_sort_score: float
    name_subset: bool
    street_keys_differ: bool
    distance_m: float | None
    phone_equal: bool
    shared_phone: bool
    address_equal: bool
    address_too_far: bool
    accept_rule: str | None
    review_rule: str | None

    def reasons(self) -> dict[str, object]:
        return {
            "name_score": round(self.name_score, 2),
            "name_sort_score": round(self.name_sort_score, 2),
            "name_subset": self.name_subset,
            "street_keys_differ": self.street_keys_differ,
            "distance_m": None if self.distance_m is None else round(self.distance_m, 1),
            "phone_equal": self.phone_equal,
            "shared_phone": self.shared_phone,
            "address_equal": self.address_equal,
            "address_too_far": self.address_too_far,
        }


def _accept_rule(
    name: float,
    sort: float,
    subset: bool,
    keys_differ: bool,
    dist: float | None,
    phone: bool,
    address: bool,
) -> str | None:
    """``phone`` and ``address`` here are the counted signals (identifying, in range).

    Each rule needs both ``token_set_ratio`` (``name``) and ``token_sort_ratio``
    (``sort``) at its threshold, so a name that is a subset of the other never passes on
    ``token_set_ratio`` alone.
    """
    if dist is None:
        return None
    if subset and not phone:
        return None
    if not keys_differ and min(name, sort) >= ACCEPT_NAME_SCORE and dist <= ACCEPT_NAME_DISTANCE_M:
        return "accept_name_distance"
    if phone and min(name, sort) >= ACCEPT_PHONE_NAME_SCORE and dist <= ACCEPT_PHONE_DISTANCE_M:
        return "accept_phone_name_distance"
    if (
        address
        and min(name, sort) >= ACCEPT_ADDRESS_NAME_SCORE
        and dist <= ACCEPT_ADDRESS_DISTANCE_M
    ):
        return "accept_address_name_distance"
    return None


def _review_rule(name: float, dist: float | None, phone: bool, address: bool) -> str | None:
    if dist is None:
        if phone:
            return "review_phone_no_coordinates"
        if address:
            return "review_address_no_coordinates"
        return None
    if name >= REVIEW_NAME_SCORE and dist <= REVIEW_NAME_DISTANCE_M:
        return "review_name_distance"
    if phone and dist <= REVIEW_PHONE_DISTANCE_M:
        return "review_phone_distance"
    if address:
        return "review_address"
    return None


def _evaluate(
    candidate: CafeCandidate, cafe: ExistingCafe, dist: float | None, shared_phone: bool
) -> _Evaluation:
    a, b = normalize_name(candidate.name), normalize_name(cafe.name)
    name = float(fuzz.token_set_ratio(a, b))
    sort = float(fuzz.token_sort_ratio(a, b))
    if numbers_differ(a, b):
        # "Twelve Chairs" is not "Two Chairs", however alike the strings are.
        name, sort = min(name, ACCEPT_NAME_SCORE - 1.0), min(sort, ACCEPT_NAME_SCORE - 1.0)
    tokens_a, tokens_b = set(a.split()), set(b.split())
    subset = tokens_a < tokens_b or tokens_b < tokens_a
    cand_phone = normalize_phone(candidate.phone)
    phone_equal = cand_phone is not None and cand_phone == normalize_phone(cafe.phone)
    phone = phone_equal and not shared_phone
    cand_key, cafe_key = street_key(candidate.address), street_key(cafe.address)
    address_equal = cand_key is not None and cand_key == cafe_key
    keys_differ = cand_key is not None and cafe_key is not None and cand_key != cafe_key
    too_far = address_equal and dist is not None and dist > ADDRESS_MAX_DISTANCE_M
    address = address_equal and not too_far
    return _Evaluation(
        cafe=cafe,
        name_score=name,
        name_sort_score=sort,
        name_subset=subset,
        street_keys_differ=keys_differ,
        distance_m=dist,
        phone_equal=phone_equal,
        shared_phone=phone_equal and shared_phone,
        address_equal=address_equal,
        address_too_far=too_far,
        accept_rule=_accept_rule(name, sort, subset, keys_differ, dist, phone, address),
        review_rule=_review_rule(name, dist, phone, address),
    )


def _rank_key(e: _Evaluation) -> tuple[float, float, int]:
    """Best first: higher name score, then nearer (no coordinates last), then lower id."""
    return (-e.name_score, _distance(e), e.cafe.id)


def _distance(e: _Evaluation) -> float:
    return float("inf") if e.distance_m is None else e.distance_m


def _decision(kind: Kind, e: _Evaluation, rule: str, **extra: object) -> MatchDecision:
    reasons = {**e.reasons(), "rule": rule, **extra}
    cafe_id = None if kind == "new" else e.cafe.id
    return MatchDecision(kind=kind, cafe_id=cafe_id, score=e.name_score, reasons=reasons)


def match(candidate: CafeCandidate, index: GridIndex[ExistingCafe]) -> MatchDecision:
    """Decide whether ``candidate`` is an existing cafe (accept), maybe one (review), or new."""
    distances: dict[int, float | None] = {}
    cafes: dict[int, ExistingCafe] = {}
    for cafe, d in index.within(candidate.latitude, candidate.longitude, REVIEW_PHONE_DISTANCE_M):
        cafes[cafe.id] = cafe
        distances[cafe.id] = d
    shared_phone = index.phone_count(candidate.phone) >= SHARED_PHONE_MIN_CAFES
    for cafe in [*index.by_phone(candidate.phone), *index.by_street_key(candidate.address)]:
        if cafe.id in cafes:
            continue
        cafes[cafe.id] = cafe
        if cafe.latitude is None or cafe.longitude is None:
            distances[cafe.id] = None
        else:
            distances[cafe.id] = haversine_m(
                candidate.latitude, candidate.longitude, cafe.latitude, cafe.longitude
            )

    evaluations = sorted(
        (_evaluate(candidate, cafes[cid], distances[cid], shared_phone) for cid in cafes),
        key=_rank_key,
    )
    accepts = [e for e in evaluations if e.accept_rule is not None]
    if len(accepts) == 1:
        assert accepts[0].accept_rule is not None
        return _decision("accept", accepts[0], accepts[0].accept_rule)
    if accepts:
        best, runner_up = accepts[0], accepts[1]
        nearest = min(accepts, key=lambda e: (_distance(e), e.cafe.id))
        clear = best.name_score - runner_up.name_score >= AMBIGUITY_MARGIN
        ids = [e.cafe.id for e in accepts]
        assert best.accept_rule is not None
        if clear and nearest is best:
            return _decision("accept", best, best.accept_rule, other_accept_ids=ids[1:])
        return _decision("review", best, "review_ambiguous_accept", ambiguous_ids=ids)
    reviews = [e for e in evaluations if e.review_rule is not None]
    if reviews:
        best = reviews[0]
        assert best.review_rule is not None
        others = [e.cafe.id for e in reviews[1:]]
        return _decision("review", best, best.review_rule, other_review_ids=others)
    reasons: dict[str, object] = {
        "name_score": 0.0,
        "name_sort_score": 0.0,
        "name_subset": False,
        "street_keys_differ": False,
        "distance_m": None,
        "phone_equal": False,
        "shared_phone": False,
        "address_equal": False,
        "address_too_far": False,
        "rule": "new_no_match",
        "best_cafe_id": None,
    }
    if evaluations:
        top = evaluations[0]
        reasons.update(top.reasons())
        reasons["best_cafe_id"] = top.cafe.id
        return MatchDecision(kind="new", cafe_id=None, score=top.name_score, reasons=reasons)
    return MatchDecision(kind="new", cafe_id=None, score=0.0, reasons=reasons)
