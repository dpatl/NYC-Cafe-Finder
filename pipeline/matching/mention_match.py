"""Match a validated mention to a row of ``cafes`` by name and location hint.

Conservative by design: an uncertain match stays ``needs_review`` with its
candidates recorded, and a mention never creates a cafe.

1. Candidates are cafes whose ``normalize_name`` ``token_set_ratio`` against the
   mention's name is at least ``CANDIDATE_NAME_SCORE``, filtered by the hint: within
   the neighbourhood radius plus ``HINT_SLACK_M`` of its (approximate) centroid, or in
   the same borough when only a borough is known (``ExistingCafe.borough``, else the
   borough of the nearest neighbourhood centroid). The hint is ``location_hint``
   resolved by ``resolve_hint``, else the mention's ``borough``.
2. Auto-match (``needs_review`` false) only when the hint resolved and either
   - ``address_match``: exactly one candidate has name score 100 and the same
     ``street_key`` as ``address_hint`` (the only way a chain auto-matches); or
   - ``name_in_neighborhood``: the hint is a neighbourhood, the name is not a chain
     (its normalised name is shared by ``CHAIN_MIN_CAFES`` or more cafes) and exactly
     one candidate has name score at least ``AUTO_MATCH_NAME_SCORE``; that candidate's
     ``token_sort_ratio`` must also reach it, so "Joe" never auto-matches
     "Joe & The Juice" on the subset score alone.
   Neither applies to ``review_hint_conflict``: the areas the hint names
   (``resolve_all``) plus the mention's ``borough`` lie in more than one borough
   ("Koreatown" with borough Brooklyn, "Williamsburg Bridge, NoHo", "Chinatown,
   Flushing"). Candidates are then searched in every one of those areas.
3. Otherwise ``needs_review`` is true and ``cafe_id`` is the best candidate only when
   both its ``token_set_ratio`` and ``token_sort_ratio`` are at least
   ``SUGGEST_NAME_SCORE`` and it beats the next by at least ``SUGGEST_MARGIN`` points.
   No resolvable hint at all always means review.
4. ``candidates`` holds the best ``MAX_CANDIDATES``; ``reasons`` always has
   ``name_score``, ``hint``, ``resolved_area``, ``areas`` (every area named),
   ``distance_m``, ``chain`` and ``rule``,
   and both are strict-JSON serialisable.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

from rapidfuzz import fuzz

from pipeline.extract.mentions import ValidMention
from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.geo import GridIndex, haversine_m
from pipeline.matching.neighborhoods import (
    Borough,
    Neighborhood,
    area_borough,
    nearest_borough,
    resolve_all,
    resolve_hint,
)
from pipeline.matching.normalize import normalize_name, street_key

CANDIDATE_NAME_SCORE = 80
AUTO_MATCH_NAME_SCORE = 92
EXACT_NAME_SCORE = 100
SUGGEST_NAME_SCORE = 85
SUGGEST_MARGIN = 8
HINT_SLACK_M = 300
MAX_CANDIDATES = 5
CHAIN_MIN_CAFES = 3

RULE_ADDRESS = "address_match"
RULE_NAME_IN_NEIGHBORHOOD = "name_in_neighborhood"
RULE_NO_HINT = "review_no_hint"
RULE_NO_CANDIDATES = "review_no_candidates"
RULE_BOROUGH_ONLY = "review_borough_only"
RULE_CHAIN = "review_chain"
RULE_AMBIGUOUS = "review_ambiguous"
RULE_HINT_CONFLICT = "review_hint_conflict"


@dataclass(frozen=True)
class MentionMatch:
    """The match for one mention; ``reasons`` and ``candidates`` are strict JSON."""

    cafe_id: int | None
    score: float
    needs_review: bool
    reasons: dict[str, object] = field(hash=False)
    candidates: list[dict[str, object]] = field(hash=False)


class MentionIndex:
    """Cafes with precomputed normalised names, chain counts and boroughs."""

    def __init__(self, cafes: Iterable[ExistingCafe]) -> None:
        self.cafes: tuple[ExistingCafe, ...] = tuple(sorted(cafes, key=lambda c: c.id))
        self.names: dict[int, str] = {c.id: normalize_name(c.name) for c in self.cafes}
        self.name_counts: Counter[str] = Counter(self.names.values())
        self.boroughs: dict[int, str | None] = {c.id: _borough_of(c) for c in self.cafes}


def _borough_of(cafe: ExistingCafe) -> str | None:
    if cafe.borough:
        return cafe.borough
    if cafe.latitude is None or cafe.longitude is None:
        return None
    return nearest_borough(cafe.latitude, cafe.longitude)


def build_index(cafes: Iterable[ExistingCafe]) -> MentionIndex:
    """Index ``cafes`` for ``match_mention``."""
    return MentionIndex(cafes)


@dataclass(frozen=True)
class _Candidate:
    cafe: ExistingCafe
    name_score: float
    sort_score: float
    distance_m: float | None

    def as_json(self) -> dict[str, object]:
        return {
            "cafe_id": self.cafe.id,
            "name": self.cafe.name,
            "name_score": round(self.name_score, 2),
            "distance_m": None if self.distance_m is None else round(self.distance_m, 1),
        }


def _area_json(area: Neighborhood | Borough | None) -> dict[str, object] | None:
    if isinstance(area, Neighborhood):
        return {"kind": "neighborhood", "name": area.name, "borough": area.borough}
    if isinstance(area, Borough):
        return {"kind": "borough", "name": area.name}
    return None


def _in_any(
    cafe: ExistingCafe, areas: Sequence[Neighborhood | Borough], index: MentionIndex
) -> tuple[bool, float | None]:
    """Whether ``cafe`` is in any of ``areas``, and its nearest matching centroid distance."""
    inside = False
    distances: list[float] = []
    for area in areas:
        hit, d = _in_area(cafe, area, index)
        if hit:
            inside = True
            if d is not None:
                distances.append(d)
    return inside, min(distances) if distances else None


def _in_area(
    cafe: ExistingCafe, area: Neighborhood | Borough | None, index: MentionIndex
) -> tuple[bool, float | None]:
    """Whether ``cafe`` passes the hint filter, and its distance to the centroid."""
    if isinstance(area, Neighborhood):
        if cafe.latitude is None or cafe.longitude is None:
            return False, None
        d = haversine_m(area.lat, area.lon, cafe.latitude, cafe.longitude)
        return d <= area.radius_m + HINT_SLACK_M, d
    if isinstance(area, Borough):
        return index.boroughs[cafe.id] == area.name, None
    return True, None


def _rank(c: _Candidate) -> tuple[float, float, int]:
    distance = float("inf") if c.distance_m is None else c.distance_m
    return (-c.name_score, distance, c.cafe.id)


def match_mention(
    mention: ValidMention, index: MentionIndex | GridIndex[ExistingCafe]
) -> MentionMatch:
    """Match ``mention`` against the indexed cafes; see the module docstring."""
    if isinstance(index, GridIndex):
        index = build_index(index.cafes)
    area = resolve_hint(mention.location_hint)
    if area is None and mention.borough is not None:
        area = resolve_hint(mention.borough)
    areas = resolve_all(mention.location_hint)
    stated = resolve_hint(mention.borough) if mention.borough is not None else None
    if stated is not None and stated not in areas:
        areas.append(stated)
    if area is not None and area not in areas:
        areas.insert(0, area)
    conflict = len({area_borough(a) for a in areas}) > 1
    # A conflicting hint widens the search to every area it names, for the reviewer.
    search: list[Neighborhood | Borough] = areas if conflict else [area] if area else []
    name = normalize_name(mention.cafe_name)

    candidates: list[_Candidate] = []
    for cafe in index.cafes:
        cafe_name = index.names[cafe.id]
        score = float(fuzz.token_set_ratio(name, cafe_name))
        if score < CANDIDATE_NAME_SCORE:
            continue
        if search:
            inside, distance = _in_any(cafe, search, index)
        else:
            inside, distance = True, None
        if inside:
            sort_score = float(fuzz.token_sort_ratio(name, cafe_name))
            candidates.append(_Candidate(cafe, score, sort_score, distance))
    candidates.sort(key=_rank)

    best = candidates[0] if candidates else None
    chain = index.name_counts[name] >= CHAIN_MIN_CAFES or (
        best is not None and index.name_counts[index.names[best.cafe.id]] >= CHAIN_MIN_CAFES
    )
    hint_key = street_key(mention.address_hint)
    address_hits = [
        c
        for c in candidates
        if hint_key is not None
        and c.name_score >= EXACT_NAME_SCORE
        and street_key(c.cafe.address) == hint_key
    ]
    strong = [c for c in candidates if c.name_score >= AUTO_MATCH_NAME_SCORE]

    chosen: _Candidate | None = None
    if area is None:
        rule = RULE_NO_HINT
    elif len(address_hits) == 1:
        rule, chosen = RULE_ADDRESS, address_hits[0]
    elif conflict:
        rule = RULE_HINT_CONFLICT
    elif not candidates:
        rule = RULE_NO_CANDIDATES
    elif isinstance(area, Borough):
        rule = RULE_BOROUGH_ONLY
    elif chain:
        rule = RULE_CHAIN
    elif len(strong) == 1 and strong[0].sort_score >= AUTO_MATCH_NAME_SCORE:
        rule, chosen = RULE_NAME_IN_NEIGHBORHOOD, strong[0]
    else:
        rule = RULE_AMBIGUOUS

    needs_review = chosen is None
    if chosen is None and best is not None:
        runner_up = candidates[1].name_score if len(candidates) > 1 else None
        clear = runner_up is None or best.name_score - runner_up >= SUGGEST_MARGIN
        if min(best.name_score, best.sort_score) >= SUGGEST_NAME_SCORE and clear:
            chosen = best
    top = chosen if chosen is not None else best
    reasons: dict[str, object] = {
        "name_score": 0.0 if top is None else round(top.name_score, 2),
        "hint": {
            "location_hint": mention.location_hint,
            "borough": mention.borough,
            "address_hint": mention.address_hint,
        },
        "resolved_area": _area_json(area),
        "areas": [_area_json(a) for a in areas],
        "distance_m": None if top is None or top.distance_m is None else round(top.distance_m, 1),
        "chain": chain,
        "rule": rule,
    }
    return MentionMatch(
        cafe_id=None if chosen is None else chosen.cafe.id,
        score=0.0 if top is None else round(top.name_score, 2),
        needs_review=needs_review,
        reasons=reasons,
        candidates=[c.as_json() for c in candidates[:MAX_CANDIDATES]],
    )
