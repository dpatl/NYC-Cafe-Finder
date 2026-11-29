"""Score a ``CafeCandidate`` against existing cafes: accept, review or new.

Conservative by design: when in doubt the decision is ``review``. Existing cafes
without coordinates can only be reached by phone or address, and only to ``review``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from rapidfuzz import fuzz

from pipeline.matching.geo import GridIndex, haversine_m
from pipeline.matching.normalize import normalize_name, street_key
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
# Among several accept-level cafes, the best must beat the next by this many points
# and be the nearest, otherwise the decision is review.
AMBIGUITY_MARGIN = 10

Kind = Literal["accept", "review", "new"]


@dataclass(frozen=True)
class ExistingCafe:
    """A row of ``cafes`` as the matcher sees it."""

    id: int
    name: str
    address: str | None
    phone: str | None
    website: str | None
    latitude: float | None
    longitude: float | None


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
    distance_m: float | None
    phone_equal: bool
    address_equal: bool
    accept_rule: str | None
    review_rule: str | None

    def reasons(self) -> dict[str, object]:
        return {
            "name_score": round(self.name_score, 2),
            "distance_m": None if self.distance_m is None else round(self.distance_m, 1),
            "phone_equal": self.phone_equal,
            "address_equal": self.address_equal,
        }


def _accept_rule(name: float, dist: float | None, phone: bool, address: bool) -> str | None:
    if dist is None:
        return None
    if name >= ACCEPT_NAME_SCORE and dist <= ACCEPT_NAME_DISTANCE_M:
        return "accept_name_distance"
    if phone and name >= ACCEPT_PHONE_NAME_SCORE and dist <= ACCEPT_PHONE_DISTANCE_M:
        return "accept_phone_name_distance"
    if address and name >= ACCEPT_ADDRESS_NAME_SCORE and dist <= ACCEPT_ADDRESS_DISTANCE_M:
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


def _evaluate(candidate: CafeCandidate, cafe: ExistingCafe, dist: float | None) -> _Evaluation:
    name = float(fuzz.token_set_ratio(normalize_name(candidate.name), normalize_name(cafe.name)))
    cand_phone = normalize_phone(candidate.phone)
    phone = cand_phone is not None and cand_phone == normalize_phone(cafe.phone)
    cand_key = street_key(candidate.address)
    address = cand_key is not None and cand_key == street_key(cafe.address)
    return _Evaluation(
        cafe=cafe,
        name_score=name,
        distance_m=dist,
        phone_equal=phone,
        address_equal=address,
        accept_rule=_accept_rule(name, dist, phone, address),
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
        (_evaluate(candidate, cafes[cid], distances[cid]) for cid in cafes), key=_rank_key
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
        "distance_m": None,
        "phone_equal": False,
        "address_equal": False,
        "rule": "new_no_match",
        "best_cafe_id": None,
    }
    if evaluations:
        top = evaluations[0]
        reasons.update(top.reasons())
        reasons["best_cafe_id"] = top.cafe.id
        return MatchDecision(kind="new", cafe_id=None, score=top.name_score, reasons=reasons)
    return MatchDecision(kind="new", cafe_id=None, score=0.0, reasons=reasons)
