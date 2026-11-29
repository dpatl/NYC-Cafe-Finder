"""Decide what loading a batch of place candidates means for the database.

``build_plan`` is pure: it takes candidates, the existing cafes and the
``(source, source_id)`` keys already in ``cafe_sources``, and returns a frozen
``LoadPlan`` that ``pipeline.places.sql.render_sql`` turns into SQL.

Per candidate, after deduplication by ``(source, source_id)`` (highest confidence
wins) and dropping places outside NYC or not cafe-like (a place whose alternates or
hierarchy hold ``coffee_shop``/``cafe`` is kept, see ``links_by_coffee_role``):

- key already in ``cafe_sources``: refresh that row only (name, confidence, raw);
- ``accept``: a ``cafe_sources`` row linked to the cafe, plus a fill of
  ``website``/``opening_hours`` where the cafe's value is null. ``phone`` is never
  written: it belongs to DOHMH;
- ``review``: an unlinked ``cafe_sources`` row and one pending review per candidate
  cafe id;
- a ``links_by_coffee_role`` place that is not ``accept``: skipped
  (``skipped_coffee_role_unmatched``); it never creates a cafe or a review;
- ``new`` and closed (``CLOSED_STATUSES``): skipped (``skipped_closed``);
- ``new``: a new cafe if ``qualifies_as_new_cafe``, otherwise an unlinked row and a
  pending review with a null candidate cafe. New cafes in one plan are matched
  against each other (best confidence first), so two records for one place make one
  cafe linked to both keys; a ``review`` between two new places holds the later one
  for review.

Invariant: every unlinked ``cafe_sources`` row the plan writes has a pending review.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from pipeline.matching.cafe_match import ExistingCafe, MatchDecision, match
from pipeline.matching.geo import GridIndex
from pipeline.places.candidate import CafeCandidate
from pipeline.places.policy import (
    CLOSED_STATUSES,
    is_cafe_like,
    links_by_coffee_role,
    qualifies_as_new_cafe,
)

SourceKey = tuple[str, str]

# New candidates further apart than this are never compared with each other.
TWIN_SEARCH_RADIUS_M = 2000.0


@dataclass(frozen=True)
class SourceRow:
    """One ``cafe_sources`` upsert; ``cafe_id`` None means unlinked (pending review)."""

    source: str
    source_id: str
    cafe_id: int | None
    name: str
    confidence: float | None
    raw: Mapping[str, object]


@dataclass(frozen=True)
class NewCafe:
    """One ``cafes`` insert plus the ``cafe_sources`` rows linked to it.

    ``source``/``source_id`` name the representative record (the first of ``sources``).
    """

    source: str
    source_id: str
    name: str
    address: str | None
    borough: str | None
    zipcode: str | None
    phone: str | None
    website: str | None
    latitude: float
    longitude: float
    opening_hours: str | None
    sources: tuple[SourceRow, ...]

    @property
    def source_keys(self) -> tuple[SourceKey, ...]:
        """Every ``(source, source_id)`` this cafe links to, its own first."""
        return tuple((s.source, s.source_id) for s in self.sources)


@dataclass(frozen=True)
class Review:
    """One pending ``cafe_match_reviews`` row; ``candidate_cafe_id`` may be None."""

    source: str
    source_id: str
    candidate_cafe_id: int | None
    score: float
    reasons: Mapping[str, object]


@dataclass(frozen=True)
class CafeUpdate:
    """Values to fill on an existing cafe, only where its column is null."""

    cafe_id: int
    values: Mapping[str, str]


@dataclass(frozen=True)
class LoadPlan:
    """Everything one load writes, in a deterministic order."""

    source_rows: tuple[SourceRow, ...]
    new_cafes: tuple[NewCafe, ...]
    reviews: tuple[Review, ...]
    cafe_updates: tuple[CafeUpdate, ...]
    stats: Mapping[str, int]


def _rank(c: CafeCandidate) -> tuple[float, str, str]:
    """Sort key: highest confidence first, then by key (input order never matters)."""
    conf = -1.0 if c.confidence is None else c.confidence
    return (-conf, c.source, c.source_id)


def _check_finite(c: CafeCandidate) -> None:
    for label, value in (
        ("confidence", c.confidence),
        ("latitude", c.latitude),
        ("longitude", c.longitude),
    ):
        if value is not None and not math.isfinite(value):
            raise ValueError(f"{label} of {c.source}:{c.source_id} is not finite")


def _dedupe(candidates: Iterable[CafeCandidate]) -> tuple[list[CafeCandidate], int]:
    """Keep the best-ranked candidate per key; return them and how many were dropped."""
    best: dict[SourceKey, CafeCandidate] = {}
    dropped = 0
    for c in candidates:
        k = (c.source, c.source_id)
        seen = best.get(k)
        if seen is None:
            best[k] = c
            continue
        dropped += 1
        if _tiebreak(c) > _tiebreak(seen):
            best[k] = c
    return sorted(best.values(), key=lambda c: (c.source, c.source_id)), dropped


def _tiebreak(c: CafeCandidate) -> tuple[float, str, float, float]:
    conf = -1.0 if c.confidence is None else c.confidence
    return (conf, c.name, c.latitude, c.longitude)


def _source_row(c: CafeCandidate, cafe_id: int | None) -> SourceRow:
    return SourceRow(c.source, c.source_id, cafe_id, c.name, c.confidence, dict(c.raw))


def _review_ids(decision: MatchDecision) -> list[int]:
    """The decision's cafe id first, then the other plausible ids, without repeats."""
    ids: list[int] = [] if decision.cafe_id is None else [decision.cafe_id]
    for extra in ("ambiguous_ids", "other_review_ids"):
        value = decision.reasons.get(extra)
        if isinstance(value, list):
            ids.extend(i for i in value if isinstance(i, int) and not isinstance(i, bool))
    return list(dict.fromkeys(ids))


def _as_pseudo_cafe(ordinal: int, c: CafeCandidate) -> ExistingCafe:
    return ExistingCafe(
        id=-(ordinal + 1),
        name=c.name,
        address=c.address,
        phone=c.phone,
        website=c.website,
        latitude=c.latitude,
        longitude=c.longitude,
    )


def _group_new(
    candidates: Sequence[CafeCandidate],
) -> tuple[list[list[CafeCandidate]], list[tuple[CafeCandidate, MatchDecision, SourceKey]]]:
    """Group qualifying new candidates into cafes; return groups and held-back twins.

    Candidates are visited best-ranked first; each is matched against the group heads
    already chosen within ``TWIN_SEARCH_RADIUS_M``.
    """
    ordered = sorted(candidates, key=_rank)
    pseudo = [_as_pseudo_cafe(i, c) for i, c in enumerate(ordered)]
    everyone = GridIndex(pseudo)
    head_of: dict[int, int] = {}  # pseudo id of a head -> group index
    groups: list[list[CafeCandidate]] = []
    held: list[tuple[CafeCandidate, MatchDecision, SourceKey]] = []
    for i, c in enumerate(ordered):
        near = [
            cafe
            for cafe, _ in everyone.within(c.latitude, c.longitude, TWIN_SEARCH_RADIUS_M)
            if cafe.id in head_of
        ]
        decision = match(c, GridIndex(near)) if near else None
        if decision is None or decision.kind == "new":
            head_of[pseudo[i].id] = len(groups)
            groups.append([c])
        elif decision.kind == "accept":
            assert decision.cafe_id is not None
            groups[head_of[decision.cafe_id]].append(c)
        else:
            assert decision.cafe_id is not None
            head = groups[head_of[decision.cafe_id]][0]
            held.append((c, decision, (head.source, head.source_id)))
    return groups, held


def _first_value(group: Sequence[CafeCandidate], field: str) -> str | None:
    for c in group:
        value = getattr(c, field)
        if isinstance(value, str) and value:
            return value
    return None


def _new_cafe(group: Sequence[CafeCandidate]) -> NewCafe:
    head = group[0]
    return NewCafe(
        source=head.source,
        source_id=head.source_id,
        name=head.name,
        address=_first_value(group, "address"),
        borough=head.borough,
        zipcode=_first_value(group, "zipcode"),
        phone=_first_value(group, "phone"),
        website=_first_value(group, "website"),
        latitude=head.latitude,
        longitude=head.longitude,
        opening_hours=_first_value(group, "opening_hours"),
        sources=tuple(_source_row(c, None) for c in group),
    )


def _borough_key(borough: str) -> str:
    return "borough_" + borough.lower().replace(" ", "_")


def build_plan(
    candidates: Sequence[CafeCandidate],
    existing: Sequence[ExistingCafe],
    already_linked: Mapping[SourceKey, int | None],
) -> LoadPlan:
    """Return the ``LoadPlan`` for loading ``candidates``; raises ValueError on NaN/inf."""
    for c in candidates:
        _check_finite(c)
    stats: dict[str, int] = dict.fromkeys(
        (
            "input",
            "duplicates",
            "skipped_outside_nyc",
            "skipped_not_cafe_like",
            "skipped_closed",
            "skipped_coffee_role_unmatched",
            "linked_refresh",
            "accept",
            "review",
            "new",
            "new_twin",
            "review_twin",
            "review_low_confidence",
            "cafe_updates",
            "new_cafes",
            "source_rows",
            "review_queue",
        ),
        0,
    )
    stats["input"] = len(candidates)
    unique, stats["duplicates"] = _dedupe(candidates)

    index = GridIndex(existing)
    by_id = {cafe.id: cafe for cafe in existing}
    source_rows: list[SourceRow] = []
    reviews: list[Review] = []
    fills: dict[int, dict[str, str]] = {}
    new_pool: list[CafeCandidate] = []

    for c in unique:
        if c.borough is None:
            stats["skipped_outside_nyc"] += 1
            continue
        link_only = links_by_coffee_role(c)
        if not is_cafe_like(c) and not link_only:
            stats["skipped_not_cafe_like"] += 1
            continue
        bkey = _borough_key(c.borough)
        stats[bkey] = stats.get(bkey, 0) + 1
        k = (c.source, c.source_id)
        if k in already_linked:
            stats["linked_refresh"] += 1
            source_rows.append(_source_row(c, already_linked[k]))
            continue
        decision = match(c, index)
        if link_only and decision.kind != "accept":
            stats["skipped_coffee_role_unmatched"] += 1
            continue
        if decision.kind == "new" and c.operating_status in CLOSED_STATUSES:
            stats["skipped_closed"] += 1
            continue
        if decision.kind == "accept":
            assert decision.cafe_id is not None
            stats["accept"] += 1
            source_rows.append(_source_row(c, decision.cafe_id))
            cafe = by_id.get(decision.cafe_id)
            fill = fills.setdefault(decision.cafe_id, {})
            if c.website and cafe is not None and cafe.website is None:
                fill.setdefault("website", c.website)
            if c.opening_hours:
                # ExistingCafe carries no opening_hours; the SQL fills it only if null.
                fill.setdefault("opening_hours", c.opening_hours)
        elif decision.kind == "review":
            stats["review"] += 1
            source_rows.append(_source_row(c, None))
            reasons = dict(decision.reasons)
            for cafe_id in _review_ids(decision):
                reviews.append(Review(c.source, c.source_id, cafe_id, decision.score, reasons))
        elif qualifies_as_new_cafe(c):
            new_pool.append(c)
        else:
            stats["review_low_confidence"] += 1
            source_rows.append(_source_row(c, None))
            reasons = {**decision.reasons, "rule": "review_low_confidence"}
            reviews.append(Review(c.source, c.source_id, None, decision.score, reasons))

    groups, held = _group_new(new_pool)
    new_cafes = sorted((_new_cafe(g) for g in groups), key=lambda n: (n.source, n.source_id))
    stats["new"] = len(new_cafes)
    stats["new_twin"] = sum(len(g) - 1 for g in groups)
    for c, decision, (twin_source, twin_id) in held:
        stats["review_twin"] += 1
        source_rows.append(_source_row(c, None))
        reasons = {**decision.reasons, "rule": "review_new_twin", "twin_of": [twin_source, twin_id]}
        reasons.pop("other_review_ids", None)
        reasons.pop("ambiguous_ids", None)
        reviews.append(Review(c.source, c.source_id, None, decision.score, reasons))

    updates = tuple(
        CafeUpdate(cafe_id, dict(sorted(values.items())))
        for cafe_id, values in sorted(fills.items())
        if values
    )
    source_rows.sort(key=lambda r: (r.source, r.source_id))
    reviews.sort(
        key=lambda r: (
            r.source,
            r.source_id,
            -1 if r.candidate_cafe_id is None else r.candidate_cafe_id,
        )
    )
    stats["cafe_updates"] = len(updates)
    stats["new_cafes"] = len(new_cafes)
    stats["source_rows"] = len(source_rows) + sum(len(n.sources) for n in new_cafes)
    stats["review_queue"] = len(reviews)
    return LoadPlan(
        source_rows=tuple(source_rows),
        new_cafes=tuple(new_cafes),
        reviews=tuple(reviews),
        cafe_updates=updates,
        stats=dict(sorted(stats.items())),
    )


__all__ = [
    "CafeUpdate",
    "LoadPlan",
    "NewCafe",
    "Review",
    "SourceKey",
    "SourceRow",
    "build_plan",
]
