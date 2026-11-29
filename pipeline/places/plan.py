"""Decide what loading a batch of place candidates means for the database.

``build_plan`` is pure: it takes candidates, the existing cafes and the
``(source, source_id)`` keys already in ``cafe_sources``, and returns a frozen
``LoadPlan`` that ``pipeline.places.sql.render_sql`` turns into SQL.

Per candidate, after deduplication by ``(source, source_id)`` (highest confidence
wins) and dropping places outside NYC or not cafe-like (a place whose alternates or
hierarchy hold ``coffee_shop``/``cafe`` is kept, see ``links_by_coffee_role``).
A candidate with no borough is dropped: as ``skipped_outside_nyc`` when its point is
outside every borough polygon (``boroughs.borough_at`` is None), else as
``skipped_no_borough`` (a source that set no borough for a point inside NYC). Both
counts are always reported and never overlap:

- key already in ``cafe_sources``: refresh that row only (name, confidence, raw);
  when it is linked to an existing cafe, also fill ``website``/``opening_hours``
  where the cafe's value is null (so a fill that failed in an earlier run is retried);
- ``accept``: a ``cafe_sources`` row linked to the cafe, plus a fill of
  ``website``/``opening_hours`` where the cafe's value is null. ``phone`` is never
  written: it belongs to DOHMH;
- ``review``: an unlinked ``cafe_sources`` row and one pending review per candidate
  cafe id;
- a ``links_by_coffee_role`` place that is not ``accept``: skipped
  (``skipped_coffee_role_unmatched``); it never creates a cafe or a review;
- ``new`` and closed (``CLOSED_STATUSES``), or a ``links_by_coffee_role`` place that
  is not ``accept``: matched again against the existing cafes plus this plan's own new
  cafes, so the next run (when those cafes exist) has nothing left to add. An
  ``accept`` of a new cafe links the key to it (counted in ``new_twin``); an
  ``accept`` of an existing cafe is a normal accept; a closed place that is
  ``review`` gets an unlinked row and reviews (real candidate ids, or a null
  candidate with ``review_new_twin`` for a new cafe); anything else is skipped
  (``skipped_closed`` / ``skipped_coffee_role_unmatched``);
- only open, cafe-like records supply cafe fields (a new cafe's merged phone,
  address, website, opening hours, and fills); a closed or coffee-role record may be
  linked but never donates, so linking it now or in a later run gives the same cafe;
- ``new``: a new cafe if ``qualifies_as_new_cafe``, otherwise an unlinked row and a
  pending review with a null candidate cafe. New cafes in one plan are matched
  against each other (best confidence first), so two records for one place make one
  cafe linked to both keys; a ``review`` between two new places holds the later one
  for review.

``relink_keys`` are keys that already exist in ``cafe_sources`` unlinked (the caller
dropped them from ``already_linked`` because they have no review, so they are matched
again). A new cafe's key among them is listed in ``LoadPlan.relink``: its existing row
must be linked to the new cafe, which an ``ignore_duplicates`` link upsert cannot do.

Invariant: every unlinked ``cafe_sources`` row the plan writes has a pending review.
"""

from __future__ import annotations

import math
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from pipeline.matching.cafe_match import ExistingCafe, MatchDecision, match
from pipeline.matching.geo import GridIndex
from pipeline.places.boroughs import borough_at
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
    # Keys of new cafes whose unlinked ``cafe_sources`` row already exists.
    relink: tuple[SourceKey, ...] = field(default=())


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


def _donates(c: CafeCandidate) -> bool:
    """True when ``c`` may supply cafe fields: open and cafe-like.

    A closed or coffee-role-only record may be linked to a cafe, but never gives it a
    phone, address, website or opening hours (neither on insert nor as a fill), so
    whether it is linked in the same run or a later one, the cafe ends up the same.
    """
    return c.operating_status not in CLOSED_STATUSES and is_cafe_like(c)


def _first_value(group: Sequence[CafeCandidate], field: str) -> str | None:
    for c in group:
        if not _donates(c):
            continue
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


def _inserted_as_pseudo(ordinal: int, group: Sequence[CafeCandidate]) -> ExistingCafe:
    """The cafe ``_new_cafe(group)`` inserts, as an ``ExistingCafe`` with a negative id."""
    n = _new_cafe(group)
    return ExistingCafe(
        id=-(ordinal + 1),
        name=n.name,
        address=n.address,
        phone=n.phone,
        website=n.website,
        latitude=n.latitude,
        longitude=n.longitude,
        opening_hours=n.opening_hours,
    )


def _add_fill(
    fills: dict[int, dict[str, str]], cafe_id: int, cafe: ExistingCafe | None, c: CafeCandidate
) -> None:
    """Fill ``website``/``opening_hours`` of ``cafe_id`` from ``c`` where null.

    Only a donating candidate (``_donates``) fills; the writer also filters on null.
    """
    fill = fills.setdefault(cafe_id, {})
    if not _donates(c):
        return
    if c.website and cafe is not None and cafe.website is None:
        fill.setdefault("website", c.website)
    if c.opening_hours and (cafe is None or cafe.opening_hours is None):
        fill.setdefault("opening_hours", c.opening_hours)


def _borough_key(borough: str) -> str:
    return "borough_" + borough.lower().replace(" ", "_")


def build_plan(
    candidates: Sequence[CafeCandidate],
    existing: Sequence[ExistingCafe],
    already_linked: Mapping[SourceKey, int | None],
    relink_keys: Collection[SourceKey] = frozenset(),
) -> LoadPlan:
    """Return the ``LoadPlan`` for loading ``candidates``; raises ValueError on NaN/inf."""
    for c in candidates:
        _check_finite(c)
    stats: dict[str, int] = dict.fromkeys(
        (
            "input",
            "duplicates",
            "skipped_outside_nyc",
            "skipped_no_borough",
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
    # Closed or coffee-role places that are not accept against the existing cafes.
    deferred: list[CafeCandidate] = []

    for c in unique:
        if c.borough is None:
            inside = borough_at(c.latitude, c.longitude) is not None
            stats["skipped_no_borough" if inside else "skipped_outside_nyc"] += 1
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
            linked_id = already_linked[k]
            source_rows.append(_source_row(c, linked_id))
            if linked_id is not None and linked_id in by_id:
                _add_fill(fills, linked_id, by_id[linked_id], c)
            continue
        decision = match(c, index)
        if (link_only and decision.kind != "accept") or (
            decision.kind == "new" and c.operating_status in CLOSED_STATUSES
        ):
            deferred.append(c)
            continue
        if decision.kind == "accept":
            assert decision.cafe_id is not None
            stats["accept"] += 1
            source_rows.append(_source_row(c, decision.cafe_id))
            _add_fill(fills, decision.cafe_id, by_id.get(decision.cafe_id), c)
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
    # Each new cafe as it will be inserted (merged fields). Deferred records never
    # donate fields (``_donates``), so appending them below leaves these unchanged.
    heads = [_inserted_as_pseudo(i, g) for i, g in enumerate(groups)]
    combined = GridIndex([*existing, *heads])
    for c in sorted(deferred, key=_rank):
        decision = match(c, combined)
        if decision.kind == "accept" and decision.cafe_id is not None and decision.cafe_id < 0:
            groups[-decision.cafe_id - 1].append(c)
        elif decision.kind == "accept":
            assert decision.cafe_id is not None
            stats["accept"] += 1
            source_rows.append(_source_row(c, decision.cafe_id))
            _add_fill(fills, decision.cafe_id, by_id.get(decision.cafe_id), c)
        elif links_by_coffee_role(c):
            stats["skipped_coffee_role_unmatched"] += 1
        elif decision.kind == "review":
            source_rows.append(_source_row(c, None))
            ids = _review_ids(decision)
            reasons = dict(decision.reasons)
            for cafe_id in (i for i in ids if i > 0):
                reviews.append(Review(c.source, c.source_id, cafe_id, decision.score, reasons))
            twins = [i for i in ids if i < 0]
            # Counted once: as a plain review if any existing cafe is a candidate,
            # else as a twin of one of this plan's new cafes.
            stats["review_twin" if twins and len(twins) == len(ids) else "review"] += 1
            if twins:
                head = groups[-twins[0] - 1][0]
                twin_reasons = {
                    **reasons,
                    "rule": "review_new_twin",
                    "twin_of": [head.source, head.source_id],
                }
                twin_reasons.pop("other_review_ids", None)
                twin_reasons.pop("ambiguous_ids", None)
                reviews.append(Review(c.source, c.source_id, None, decision.score, twin_reasons))
        else:
            stats["skipped_closed"] += 1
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
        relink=tuple(sorted(k for n in new_cafes for k in n.source_keys if k in relink_keys)),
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
