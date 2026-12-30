"""Build the cafes from the landed place records and the hand-kept state (task 468).

``build_cafes`` is pure: no client, no clock, and it never reads ``cafes`` or
``cafe_sources``. Equal inputs, in any order, give an identical ``BuildOutput``.

Order of work:

1. Every ``cafe_id`` in ``identity`` is one fixed cafe and its keys are its members.
   A pinned key is never matched, and decisions about it are ignored (the pin wins).
2. A key with a ``new`` decision becomes its own cafe.
3. Unpinned DOHMH records, in ``camis`` order, are matched (the matcher ``build_plan``
   uses) against the pinned cafes that have no DOHMH key: ``accept`` links, ``review``
   leaves the record unlinked with pending reviews, anything else is a new cafe. A
   second record accepted by the same cafe is held for review.
4. The other ``overture``/``osm`` records go through ``build_plan`` against the cafes
   so far. Then each key with a ``rejected`` decision goes through it alone, without
   the cafes it was rejected for.
5. ``merged`` keys whose target is the id of a cafe at this point ("direct") are linked.
6. ``rejected`` decisions are checked again, because a key linked late can change a new
   cafe's id. A linked key that was rejected for its cafe is taken out and held with a
   null-candidate ``decision_conflict`` review, matched keys before ``merged`` ones and
   the lowest key first, one at a time until none is left. The key a cafe was made from
   always stays: what it rejected is taken out instead. A ``merged`` key whose target
   left the cafe is held too.
7. The other ``merged`` keys ("chained") name an id a new cafe may have only because of
   another ``merged`` key. This step only adds: the lowest waiting key whose target is in
   a new cafe and whose joining leaves that cafe with no conflict (as judged in step 6)
   is linked, until none can be. A key that could not join is tried again once its cafe
   has grown, as a new lowest key changes the final id. A key left over is held with a
   null-candidate review: ``decision_conflict`` if its target is in a cafe, else
   ``merged_target_missing``.
8. Reviews against a rejected cafe are dropped.
9. Each kept hold (below) gets its stored reviews, then its landed record is matched
   against the unpinned cafes only: ``accept`` or ``review`` adds a pending review per
   candidate. The key is never linked here and no stored review is dropped.

Held keys. A ``Hold`` is an unlinked ``overture``/``osm`` key waiting for a person, with
the record it was held on and its reviews. A kept hold's key is left out of steps 1-8:
it stays unlinked and its stored reviews are emitted unchanged. A hold ends, and the key
is treated as if it had none, for the first of these that applies (``split_holds``):
``pinned`` (the key is in ``identity``), ``decided`` (it has any decision),
``not_landed`` (no readable landed record), ``changed`` (the landed record differs from
the held one in what matching uses, or the held one could not be read), ``cafe_gone`` (a
stored review names a cafe that is not pinned). The build never makes a hold. A person resolves
a held key with a ``match_decisions`` row; a review's status is not read.

Values. A cafe with a DOHMH record takes name, address, borough, ZIP, phone and
coordinates from it (lowest ``camis``), nulls included, and website and opening hours
from the other records: its own members in key order, then records linked by this
build. A cafe without one takes name, borough and coordinates from its first record
(one that may create a cafe, then one that donates, then by confidence and key) and the
rest from the first donating record that has a value. Overrides are applied last, and
before the cafe is matched against.

A new cafe's id comes from its lowest key (``dohmh`` < ``overture`` < ``osm``, then
``source_id``). A decision may name a new cafe by the id of any of its keys, so it
still applies after a lower key joins the cafe and changes its id. The same goes for an
override. This holds only while the cafe is new: once its keys are pinned to, or matched
with, a pinned cafe, the old id is not recognised (a ``merged`` naming it is held as
``merged_target_missing``, a ``rejected`` or an override naming it has no effect).

Choices where the spec is silent (all conservative):

- ``rejected`` with a null candidate: the key may still link to a cafe or be reviewed
  against one, but never creates a cafe and gets no null-candidate review. With nothing
  left, it has no output row. ``new`` wins over any ``rejected`` for the same key,
  except one for the id its own cafe would get: that key is held for review.
- ``merged`` with the id a cafe has without its ``merged`` keys wins over a ``rejected``
  for another key's id in that cafe (its own or that of the key the cafe was made
  from), but never over one for the cafe's final id.
- A rejection holds a chained key. If it and another key of the cafe are at odds (either
  one ``rejected`` the other's id), the chained key is held, even when its target is the
  cafe's final id; a key already linked is never taken out for it. One exception follows
  from the rule above: when the other key is merged with the id the cafe has without its
  ``merged`` keys, its ``rejected`` for the chained key's id does not hold the chained
  key, unless that id is the cafe's final one.
- Of two chained keys at odds, the lower of those that can join first stays; the largest
  possible set of keys is not searched for.
- A cycle of ``merged`` decisions (a key naming its own id included) reaches no cafe:
  every key of the cycle, and every key that leads into it, is held with a
  null-candidate ``merged_target_missing`` review.
- An override for a ``cafe_id`` the build does not make is ignored.
- A pinned cafe with no landed record left keeps its id and links. Its values are null
  (``name`` too) unless overridden; ``stats["cafes_without_record"]`` counts these, and
  a writer must not copy their nulls over a live cafe. A pinned key with no record has
  a source row with no name and an empty ``raw``.
- Two ``merged`` targets, or ``merged`` and ``new``, leave the key unlinked with a
  pending review per target. A ``merged`` target that no cafe has leaves it unlinked
  with a null-candidate review.
- Two different records for one key, two different decisions for one
  ``(key, candidate)``, two values for one override, a ``merged`` with no candidate,
  an unknown decision or override field, a null ``name`` override and two cafes with
  one id all raise ``ValueError``. So do two holds for one key, a hold with no reviews,
  a review that is not an object and two different reviews of one hold for one candidate.
- ``harvest_request_ids`` supplies each field source's request id.
"""

from __future__ import annotations

import hashlib
import heapq
import math
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import cast

from pipeline.matching.cafe_match import ExistingCafe, match
from pipeline.matching.geo import GridIndex, haversine_m
from pipeline.places.candidate import CafeCandidate, normalize_phone
from pipeline.places.plan import (
    SourceKey,
    _check_finite,
    _donates,
    _first_value,
    _rank,
    _review_ids,
    build_plan,
)
from pipeline.places.policy import (
    CLOSED_STATUSES,
    is_cafe_like,
    links_by_coffee_role,
    qualifies_as_new_cafe,
)
from pipeline.places.provenance import FIELDS

DOHMH = "dohmh"
DOHMH_CAFE_SOURCE = "nyc_dohmh_inspections"
LANDED_SOURCES = ("overture", "osm")
SOURCE_RANK = {DOHMH: 0, "overture": 1, "osm": 2}
DECISIONS = frozenset({"merged", "new", "rejected"})
OWNED_FIELDS = (*FIELDS, "zipcode")
COORDINATES = frozenset({"latitude", "longitude"})
DOHMH_FIELDS = ("name", "address", "borough", "zipcode", "phone", "latitude", "longitude")
NEW_ID_BASE = 10**12
NEW_ID_RANGE = 9 * 10**14
# A held record that moved further than this has changed.
HOLD_MOVE_M = 25.0


@dataclass(frozen=True)
class MatchDecisionRow:
    """One ``match_decisions`` row."""

    source: str
    source_id: str
    candidate_cafe_id: int | None
    decision: str


@dataclass(frozen=True)
class Override:
    """One ``cafe_overrides`` row; ``value`` is text, as in the table."""

    cafe_id: int
    field: str
    value: str | None


@dataclass(frozen=True)
class Hold:
    """One ``cafe_match_holds`` row.

    ``record`` is the held ``raw`` mapped to a candidate, None when it cannot be mapped.
    ``reviews`` are objects with ``candidate_cafe_id``, ``score`` and ``reasons``.
    """

    source: str
    source_id: str
    record: CafeCandidate | None
    reviews: Sequence[Mapping[str, object]]


@dataclass(frozen=True)
class DohmhRecord:
    """One ``dohmh_places`` record; its source id is ``camis``."""

    camis: str
    name: str
    address: str | None
    borough: str | None
    zipcode: str | None
    phone: str | None
    latitude: float | None
    longitude: float | None
    neighborhood_code: str | None
    last_inspection_date: str | None


@dataclass(frozen=True)
class BuiltCafe:
    """One ``places_build_cafes`` row (``build_id`` is added by the writer)."""

    id: int
    camis: str | None
    source: str
    name: str | None
    address: str | None
    borough: str | None
    zipcode: str | None
    phone: str | None
    website: str | None
    latitude: float | None
    longitude: float | None
    opening_hours: str | None
    neighborhood_code: str | None
    last_inspection_date: str | None


@dataclass(frozen=True)
class BuiltSource:
    """One ``places_build_sources`` row; ``cafe_id`` None means pending review."""

    source: str
    source_id: str
    cafe_id: int | None
    name: str | None
    confidence: float | None
    raw: Mapping[str, object]


@dataclass(frozen=True)
class BuiltFieldSource:
    """One ``places_build_field_sources`` row."""

    cafe_id: int
    field: str
    value: str
    source: str
    source_record_id: str
    harvest_request_id: int | None


@dataclass(frozen=True)
class BuiltReview:
    """One pending ``places_build_reviews`` row."""

    source: str
    source_id: str
    candidate_cafe_id: int | None
    score: float | None
    reasons: Mapping[str, object]
    status: str = "pending"


@dataclass(frozen=True)
class BuildOutput:
    """Everything one build produces, sorted."""

    cafes: tuple[BuiltCafe, ...]
    sources: tuple[BuiltSource, ...]
    field_sources: tuple[BuiltFieldSource, ...]
    reviews: tuple[BuiltReview, ...]
    stats: Mapping[str, int]


@dataclass
class _Group:
    """One cafe being built; ``pool_id`` is its id while records are matched."""

    pool_id: int
    pinned: bool
    members: list[SourceKey]
    attached: list[SourceKey] = field(default_factory=list)

    @property
    def keys(self) -> list[SourceKey]:
        return [*self.members, *self.attached]


@dataclass(frozen=True)
class _Values:
    """A group's cafe values and, per landed value, the key that supplied it."""

    values: Mapping[str, object]
    donors: Mapping[str, SourceKey]
    source: str
    last_inspection_date: str | None


@dataclass
class _Decided:
    rejected: set[int | None] = field(default_factory=set)
    merged: set[int] = field(default_factory=set)
    new: bool = False


def _order(key: SourceKey) -> tuple[int, str]:
    return (SOURCE_RANK.get(key[0], len(SOURCE_RANK)), key[1])


def _new_id(key: SourceKey) -> int:
    digest = hashlib.sha256(f"{key[0]}:{key[1]}".encode()).digest()
    return NEW_ID_BASE + int.from_bytes(digest[:6], "big") % NEW_ID_RANGE


def _landed_records(
    landed: Mapping[str, Sequence[CafeCandidate]],
) -> dict[SourceKey, CafeCandidate]:
    records: dict[SourceKey, CafeCandidate] = {}
    for source, rows in landed.items():
        for c in rows:
            if c.source != source or source not in LANDED_SOURCES:
                raise ValueError(f"unexpected {c.source} record under {source}")
            _check_finite(c)
            key = (c.source, c.source_id)
            seen = records.setdefault(key, c)
            if seen != c or seen.raw != c.raw:
                raise ValueError(f"two different records for {c.source}:{c.source_id}")
    return dict(sorted(records.items()))


def _dohmh_records(dohmh: Sequence[DohmhRecord]) -> dict[SourceKey, DohmhRecord]:
    records: dict[SourceKey, DohmhRecord] = {}
    for r in dohmh:
        if any(v is not None and not math.isfinite(v) for v in (r.latitude, r.longitude)):
            raise ValueError(f"coordinates of dohmh:{r.camis} are not finite")
        if records.setdefault((DOHMH, r.camis), r) != r:
            raise ValueError(f"two different records for dohmh:{r.camis}")
    return dict(sorted(records.items()))


def _decided(decisions: Sequence[MatchDecisionRow]) -> dict[SourceKey, _Decided]:
    rows: dict[tuple[str, str, int | None], str] = {}
    out: dict[SourceKey, _Decided] = {}
    for d in decisions:
        if d.decision not in DECISIONS:
            raise ValueError(f"unknown decision {d.decision!r}")
        if rows.setdefault((d.source, d.source_id, d.candidate_cafe_id), d.decision) != d.decision:
            raise ValueError(f"two decisions for {d.source}:{d.source_id}")
        entry = out.setdefault((d.source, d.source_id), _Decided())
        if d.decision == "rejected":
            entry.rejected.add(d.candidate_cafe_id)
        elif d.decision == "new":
            entry.new = True
        elif d.candidate_cafe_id is None:
            raise ValueError(f"merged without a cafe for {d.source}:{d.source_id}")
        else:
            entry.merged.add(d.candidate_cafe_id)
    return out


def _override_value(o: Override) -> str | float | None:
    if o.field not in OWNED_FIELDS:
        raise ValueError(f"the build does not own the field {o.field!r}")
    if o.value is None:
        if o.field == "name":
            raise ValueError(f"cafe {o.cafe_id}: name cannot be overridden with null")
        return None
    if o.field not in COORDINATES:
        return o.value
    number = float(o.value)
    if not math.isfinite(number):
        raise ValueError(f"cafe {o.cafe_id}: {o.field} is not finite")
    return number


def _overridden(overrides: Sequence[Override]) -> dict[int, dict[str, str | float | None]]:
    out: dict[int, dict[str, str | float | None]] = {}
    for o in overrides:
        value = _override_value(o)
        if out.setdefault(o.cafe_id, {}).setdefault(o.field, value) != value:
            raise ValueError(f"two overrides for cafe {o.cafe_id}, {o.field}")
    return out


def _matched_on(c: CafeCandidate) -> tuple[object, ...]:
    """What matching uses of a record, apart from its point."""
    return (
        c.name,
        c.address,
        normalize_phone(c.phone),
        c.borough,
        is_cafe_like(c),
        links_by_coffee_role(c),
        qualifies_as_new_cafe(c),
        c.operating_status in CLOSED_STATUSES,
    )


def _changed(held: CafeCandidate | None, landed: CafeCandidate) -> bool:
    if held is None or _matched_on(held) != _matched_on(landed):
        return True
    moved = haversine_m(held.latitude, held.longitude, landed.latitude, landed.longitude)
    return moved > HOLD_MOVE_M


def split_holds(
    landed: Mapping[str, Sequence[CafeCandidate]],
    identity: Mapping[SourceKey, int],
    decisions: Sequence[MatchDecisionRow],
    holds: Sequence[Hold],
) -> tuple[dict[SourceKey, Hold], dict[str, int]]:
    """The kept holds by key, and how many ended for each reason."""
    records = _landed_records(landed)
    decided = {(d.source, d.source_id) for d in decisions}
    pinned_cafes = set(identity.values())
    kept: dict[SourceKey, Hold] = {}
    ended: Counter[str] = Counter()
    seen: set[SourceKey] = set()
    for hold in sorted(holds, key=lambda h: (h.source, h.source_id)):
        key = (hold.source, hold.source_id)
        if key in seen:
            raise ValueError(f"two holds for {hold.source}:{hold.source_id}")
        seen.add(key)
        if not hold.reviews or not all(isinstance(r, Mapping) for r in hold.reviews):
            raise ValueError(f"no list of reviews for {hold.source}:{hold.source_id}")
        if key in identity:
            ended["pinned"] += 1
        elif key in decided:
            ended["decided"] += 1
        elif key not in records:
            ended["not_landed"] += 1
        elif _changed(hold.record, records[key]):
            ended["changed"] += 1
        elif any(
            r.get("candidate_cafe_id") is not None
            and r.get("candidate_cafe_id") not in pinned_cafes
            for r in hold.reviews
        ):
            ended["cafe_gone"] += 1
        else:
            kept[key] = hold
    return kept, dict(ended)


class _Build:
    def __init__(
        self,
        records: Mapping[SourceKey, CafeCandidate],
        dohmh: Mapping[SourceKey, DohmhRecord],
        decided: Mapping[SourceKey, _Decided],
        overrides: Mapping[int, Mapping[str, str | float | None]],
    ) -> None:
        self.records = records
        self.dohmh = dohmh
        self.decided = decided
        self.overrides = overrides
        self.groups: dict[int, _Group] = {}  # by pool id
        self.unlinked: set[SourceKey] = set()
        # (key, pool id of the candidate) -> (score, reasons)
        self.reviews: dict[
            tuple[SourceKey, int | None], tuple[float | None, dict[str, object]]
        ] = {}

    # --- cafes -------------------------------------------------------------------------

    def add_group(self, pool_id: int, members: Iterable[SourceKey], pinned: bool) -> None:
        if pool_id in self.groups:
            raise ValueError(f"two cafes have the id {pool_id}")
        self.groups[pool_id] = _Group(pool_id, pinned, sorted(members, key=_order))

    def add_new(self, members: Sequence[SourceKey]) -> None:
        self.add_group(_new_id(min(members, key=_order)), members, pinned=False)

    def final_id(self, group: _Group) -> int:
        return group.pool_id if group.pinned else _new_id(min(group.keys, key=_order))

    def overrides_of(self, group: _Group) -> dict[str, str | float | None]:
        """The overrides of every id the group goes by; its final id wins."""
        ids = [group.pool_id]
        if not group.pinned:
            ids = [*sorted(_new_id(k) for k in group.keys), self.final_id(group)]
        found: dict[str, str | float | None] = {}
        for cafe_id in ids:
            found.update(self.overrides.get(cafe_id, {}))
        return found

    def values(self, group: _Group) -> _Values:
        """The group's cafe values: donor and fill rules, then overrides."""
        keys = group.keys
        values: dict[str, object] = dict.fromkeys((*OWNED_FIELDS, "camis", "neighborhood_code"))
        donors: dict[str, SourceKey] = {}
        permits = sorted((k for k in keys if k[0] == DOHMH), key=_order)
        inspected = next((self.dohmh[k] for k in permits if k in self.dohmh), None)

        # Members first, then the records this build linked.
        ordered: list[CafeCandidate] = []
        for part, linked in ((group.members, False), (group.attached, True)):
            found = [self.records[k] for k in part if k in self.records]
            if inspected is not None:
                found.sort(key=lambda c: (c.source, c.source_id))
            elif linked:
                found.sort(key=lambda c: (not _donates(c), c.source, c.source_id))
            else:
                found.sort(key=lambda c: (not qualifies_as_new_cafe(c), not _donates(c), _rank(c)))
            ordered.extend(found)

        filled: tuple[str, ...] = ("website", "opening_hours")
        if inspected is not None:
            key = (DOHMH, inspected.camis)
            for name in DOHMH_FIELDS:
                value = getattr(inspected, name)
                values[name] = None if value == "" else value
                donors[name] = key
            values["neighborhood_code"] = inspected.neighborhood_code
        elif ordered:
            head = ordered[0]
            for name in ("name", "borough", "latitude", "longitude"):
                values[name] = getattr(head, name)
                donors[name] = (head.source, head.source_id)
            filled = ("address", "zipcode", "phone", *filled)
        for name in filled:
            values[name] = _first_value(ordered, name)
            for c in ordered:
                if _donates(c) and getattr(c, name):
                    donors[name] = (c.source, c.source_id)
                    break
        if permits:
            values["camis"] = inspected.camis if inspected else permits[0][1]
        for name, value in self.overrides_of(group).items():
            values[name] = value
            donors.pop(name, None)
        if permits:
            source = DOHMH_CAFE_SOURCE
        else:
            source = ordered[0].source if ordered else min(keys, key=_order)[0]
        last_inspection_date = inspected.last_inspection_date if inspected else None
        return _Values(values, donors, source, last_inspection_date)

    def existing(self, group: _Group) -> ExistingCafe | None:
        """``group`` as the matcher sees it; None when it has nothing to match on."""
        v = self.values(group).values
        name, address, phone = v["name"], v["address"], v["phone"]
        website, hours = v["website"], v["opening_hours"]
        lat, lon = v["latitude"], v["longitude"]
        if not isinstance(name, str):
            return None
        return ExistingCafe(
            id=group.pool_id,
            name=name,
            address=address if isinstance(address, str) else None,
            phone=phone if isinstance(phone, str) else None,
            website=website if isinstance(website, str) else None,
            latitude=lat if isinstance(lat, float | int) else None,
            longitude=lon if isinstance(lon, float | int) else None,
            opening_hours=hours if isinstance(hours, str) else None,
        )

    def pool(self, groups: Iterable[_Group]) -> list[ExistingCafe]:
        found = (self.existing(g) for g in sorted(groups, key=lambda g: g.pool_id))
        return [cafe for cafe in found if cafe is not None]

    def blocked(self, key: SourceKey, group: _Group) -> bool:
        """True when ``key``, in ``group`` or joining it, was rejected for that cafe.

        A new cafe goes by the id of each of its other keys and by its final id.
        """
        entry = self.decided.get(key)
        if entry is None or not entry.rejected:
            return False
        if group.pinned:
            return group.pool_id in entry.rejected
        others = [k for k in group.keys if k != key]
        if {self.final_id(group), _new_id(min([*others, key], key=_order))} & entry.rejected:
            return True
        if self.names_cafe(key, group):
            return False
        return any(_new_id(k) in entry.rejected for k in others)

    def names_cafe(self, key: SourceKey, group: _Group) -> bool:
        """True when ``key`` is merged with the id ``group`` has without merged keys."""
        lowest = min((k for k in group.keys if not self.is_merged(k)), key=_order)
        return self.is_merged(key) and _new_id(lowest) in self.decided[key].merged

    def is_merged(self, key: SourceKey) -> bool:
        return key in self.decided and bool(self.decided[key].merged)

    # --- unlinked rows -----------------------------------------------------------------

    def review(
        self,
        key: SourceKey,
        candidate: int | None,
        score: float | None,
        reasons: Mapping[str, object],
    ) -> None:
        """Hold ``key`` for review, unless it may not be a new cafe and none is named.

        ``settle_reviews`` drops the reviews against a cafe the key was rejected for.
        """
        if candidate is None and key in self.decided and None in self.decided[key].rejected:
            return
        self.unlinked.add(key)
        self.reviews.setdefault((key, candidate), (score, dict(reasons)))

    def may_create(self, key: SourceKey) -> bool:
        """False, holding the key for review if need be, when it may not be a new cafe."""
        rejected = self.decided[key].rejected if key in self.decided else set()
        if None in rejected:
            return False
        if _new_id(key) in rejected:
            self.review(key, None, None, {"rule": "rejected_own_cafe"})
            return False
        return True

    # --- matching ----------------------------------------------------------------------

    def match_dohmh(self, keys: Sequence[SourceKey]) -> None:
        targets = [
            g for g in self.groups.values() if g.pinned and all(k[0] != DOHMH for k in g.members)
        ]
        cafes = self.pool(targets)
        index = GridIndex(cafes)
        for key in keys:
            r = self.dohmh[key]
            decision = None
            if r.latitude is not None and r.longitude is not None:
                near = index
                if key in self.decided:
                    near = GridIndex([c for c in cafes if not self.blocked(key, self.groups[c.id])])
                candidate = CafeCandidate(
                    source=DOHMH,
                    source_id=r.camis,
                    name=r.name,
                    address=r.address,
                    zipcode=r.zipcode,
                    borough=r.borough,
                    phone=r.phone,
                    website=None,
                    latitude=r.latitude,
                    longitude=r.longitude,
                    primary_category=None,
                    alternate_categories=(),
                    confidence=None,
                    operating_status=None,
                    brand=None,
                    opening_hours=None,
                    raw={},
                )
                decision = match(candidate, near)
            if decision is None or decision.kind == "new":
                if self.may_create(key):
                    self.add_new([key])
                continue
            assert decision.cafe_id is not None
            group = self.groups[decision.cafe_id]
            if decision.kind == "accept" and all(k[0] != DOHMH for k in group.attached):
                group.attached.append(key)
                continue
            for cafe_id in _review_ids(decision):
                self.review(key, cafe_id, decision.score, decision.reasons)

    def plan(self, keys: Sequence[SourceKey], cafes: Sequence[ExistingCafe], alone: bool) -> None:
        """Run ``build_plan`` for ``keys`` against ``cafes`` and take over its result.

        ``alone`` is a single key with rejections, which may not be allowed a new cafe.
        """
        plan = build_plan([self.records[k] for k in keys], cafes, {})
        for new in plan.new_cafes:
            if not alone or self.may_create(new.source_keys[0]):
                self.add_new(new.source_keys)
        for row in plan.source_rows:
            if row.cafe_id is not None:
                self.groups[row.cafe_id].attached.append((row.source, row.source_id))
        for r in plan.reviews:
            key = (r.source, r.source_id)
            twin = r.reasons.get("twin_of")
            # A null-candidate twin review stays null: the twin is named in its reasons.
            reasons = dict(r.reasons)
            if isinstance(twin, list):
                reasons["twin_of"] = list(twin)
            self.review(key, r.candidate_cafe_id, r.score, reasons)

    def groups_by_id(self) -> dict[int, _Group]:
        """The cafe of every id a ``merged`` decision may name, as linked so far."""
        by_id: dict[int, _Group] = {}
        for group in self.groups.values():
            if not group.pinned:
                by_id.update({_new_id(k): group for k in group.keys})
        by_id.update({self.final_id(g): g for g in self.groups.values()})
        return by_id

    def link_merged(self, keys: Sequence[SourceKey]) -> tuple[list[SourceKey], list[SourceKey]]:
        """Link the direct ``merged`` keys; return the chained ones and those never linkable."""
        by_id = self.groups_by_id()
        chained: list[SourceKey] = []
        unlinkable: list[SourceKey] = []
        # ``by_id`` is not updated while linking, so the order of keys cannot matter.
        for key in keys:
            entry = self.decided[key]
            if len(entry.merged) != 1 or entry.new:
                unlinkable.append(key)
            elif (group := by_id.get(min(entry.merged))) is not None:
                group.attached.append(key)
            else:
                chained.append(key)
        return chained, unlinkable

    def link_chained(self, chained: Sequence[SourceKey], unlinkable: Sequence[SourceKey]) -> None:
        """Link the chained keys that fit, then hold the other ``merged`` keys.

        A key joins only if its cafe then has no conflict, and none is ever taken out.
        """
        waiting: dict[int, list[SourceKey]] = {}  # by target id
        for key in chained:
            waiting.setdefault(min(self.decided[key].merged), []).append(key)
        # Keys whose target is in a new cafe, lowest first.
        ready: list[tuple[tuple[int, str], SourceKey, _Group]] = []
        # By pool id: the keys that did not fit, and whether any key of the cafe rejected.
        refused: dict[int, list[SourceKey]] = {}
        rejecting: set[int] = set()

        def reach(member: SourceKey, group: _Group) -> None:
            if member in self.decided and self.decided[member].rejected:
                rejecting.add(group.pool_id)
            for key in waiting.pop(_new_id(member), []):
                heapq.heappush(ready, (_order(key), key, group))

        for group in self.groups.values():
            if not group.pinned:  # a pinned cafe goes by its pinned id only
                for member in group.keys:
                    reach(member, group)

        while ready:
            _, key, group = heapq.heappop(ready)
            group.attached.append(key)
            # Without a rejection there can be no conflict, and long chains stay cheap.
            suspect = group.pool_id in rejecting or bool(self.decided[key].rejected)
            if suspect and self.misplaced(group) is not None:
                group.attached.pop()
                refused.setdefault(group.pool_id, []).append(key)
                continue
            for other in refused.pop(group.pool_id, []):
                heapq.heappush(ready, (_order(other), other, group))
            reach(key, group)

        by_id = self.groups_by_id()
        held = [k for keys in refused.values() for k in keys]
        held += [k for keys in waiting.values() for k in keys]
        for key in sorted(held, key=_order):
            found = min(self.decided[key].merged) in by_id
            rule = "decision_conflict" if found else "merged_target_missing"
            self.review(key, None, None, {"rule": rule})
        for key in unlinkable:
            for cafe_id in sorted(self.decided[key].merged):
                target = by_id.get(cafe_id)
                if target is None:
                    self.review(key, None, None, {"rule": "merged_target_missing"})
                else:
                    self.review(key, target.pool_id, None, {"rule": "merged_conflict"})

    # --- held keys ---------------------------------------------------------------------

    def review_held(self, holds: Mapping[SourceKey, Hold]) -> None:
        """Emit the stored reviews, and add one per new cafe a held key now matches.

        Call this last: the new cafes are matched with their settled ids and values.
        """
        pool_ids: dict[int, int] = {}  # final id -> pool id
        cafes: list[ExistingCafe] = []
        for group in self.groups.values():
            if not group.pinned and (cafe := self.existing(group)) is not None:
                pool_ids[self.final_id(group)] = group.pool_id
                cafes.append(replace(cafe, id=self.final_id(group)))
        index = GridIndex(sorted(cafes, key=lambda c: c.id))
        for key, hold in holds.items():
            for row in sorted(hold.reviews, key=repr):
                candidate = cast("int | None", row.get("candidate_cafe_id"))
                score = _float_or_none(row.get("score"))
                reasons = dict(cast("Mapping[str, object]", row.get("reasons") or {}))
                self.review(key, candidate, score, reasons)
                if self.reviews[key, candidate] != (score, reasons):
                    raise ValueError(f"two reviews of one cafe for {key[0]}:{key[1]}")
            decision = match(self.records[key], index)
            if decision.kind != "new":
                for cafe_id in _review_ids(decision):
                    self.review(key, pool_ids[cafe_id], decision.score, decision.reasons)

    # --- rejections against the final ids ----------------------------------------------

    def misplaced(self, group: _Group) -> tuple[SourceKey, str] | None:
        """The next key to take out of ``group`` and the rule for its review, if any.

        Matched keys come before merged ones: taking one out can settle a merged key's
        conflict, never the other way round. Lowest first, as the lowest sets the id.
        """
        attached = sorted(group.attached, key=lambda k: (self.is_merged(k), _order(k)))
        ids = {_new_id(k) for k in group.keys}
        for key in attached:
            if self.is_merged(key) and not self.decided[key].merged & ids:
                return key, "merged_target_missing"
        for key in attached:
            if self.blocked(key, group) or self.unwanted(key, group):
                return key, "decision_conflict"
        return None

    def unwanted(self, key: SourceKey, group: _Group) -> bool:
        """True when a key ``group`` was made from was rejected for the cafe of ``key``."""
        own_id = _new_id(key)
        if not any(k in self.decided and own_id in self.decided[k].rejected for k in group.members):
            return False
        return own_id == self.final_id(group) or not self.names_cafe(key, group)

    def settle_links(self) -> None:
        """Take out keys until every link agrees with the decisions.

        Each round removes one key and none is ever added, so this ends. Cafes do not
        affect each other here, and within one the order is fixed by the keys.
        """
        for group in self.groups.values():
            if group.pinned:  # its id never changes, so the checks made earlier hold
                continue
            while (found := self.misplaced(group)) is not None:
                key, rule = found
                group.attached.remove(key)
                self.review(key, None, None, {"rule": rule})

    def settle_reviews(self) -> None:
        """Drop reviews against a rejected cafe; a key left with none gets a null one."""
        dropped = [
            (key, candidate)
            for key, candidate in self.reviews
            if candidate is not None and self.blocked(key, self.groups[candidate])
        ]
        for row in dropped:
            del self.reviews[row]
        reviewed = {key for key, _ in self.reviews}
        for key in sorted({key for key, _ in dropped} - reviewed):
            self.unlinked.discard(key)
            self.review(key, None, None, {"rule": "decision_conflict"})


def build_cafes(
    landed: Mapping[str, Sequence[CafeCandidate]],
    identity: Mapping[SourceKey, int],
    decisions: Sequence[MatchDecisionRow],
    overrides: Sequence[Override],
    dohmh: Sequence[DohmhRecord],
    *,
    harvest_request_ids: Mapping[SourceKey, int | None],
    holds: Sequence[Hold] = (),
) -> BuildOutput:
    """Return the cafes, links, field sources and pending reviews; see the module docstring."""
    records = _landed_records(landed)
    permits = _dohmh_records(dohmh)
    decided = _decided(decisions)
    build = _Build(records, permits, decided, _overridden(overrides))

    pinned: dict[int, list[SourceKey]] = {}
    for key, cafe_id in identity.items():
        pinned.setdefault(cafe_id, []).append(key)
    for cafe_id, members in sorted(pinned.items()):
        build.add_group(cafe_id, members, pinned=True)

    kept, _ = split_holds(landed, identity, decisions, holds)
    free = sorted(
        (k for k in (*permits, *records) if k not in identity and k not in kept), key=_order
    )
    merged: list[SourceKey] = []
    undecided: list[SourceKey] = []
    for key in free:
        entry = decided.get(key)
        if entry is not None and entry.merged:
            merged.append(key)
        elif entry is not None and entry.new:
            if _new_id(key) in entry.rejected:
                build.review(key, None, None, {"rule": "decision_conflict"})
            else:
                build.add_new([key])
        else:
            undecided.append(key)

    build.match_dohmh([k for k in undecided if k[0] == DOHMH])
    places = [k for k in undecided if k[0] != DOHMH]
    constrained = [k for k in places if k in decided and decided[k].rejected]
    held = set(constrained)
    build.plan([k for k in places if k not in held], build.pool(build.groups.values()), False)
    for key in sorted(constrained, key=lambda k: _rank(records[k])):
        allowed = [g for g in build.groups.values() if not build.blocked(key, g)]
        build.plan([key], build.pool(allowed), True)
    chained, unlinkable = build.link_merged(merged)
    build.settle_links()
    build.link_chained(chained, unlinkable)
    build.settle_reviews()
    build.review_held(kept)

    return _output(build, harvest_request_ids)


def _text_or_none(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _float_or_none(value: object) -> float | None:
    return float(value) if isinstance(value, float | int) else None


def _output(build: _Build, request_ids: Mapping[SourceKey, int | None]) -> BuildOutput:
    final: dict[int, int] = {}
    taken: set[int] = set()
    for pool_id, group in build.groups.items():
        cafe_id = build.final_id(group)
        if cafe_id in taken:
            raise ValueError(f"two cafes have the id {cafe_id}")
        taken.add(cafe_id)
        final[pool_id] = cafe_id

    cafes: list[BuiltCafe] = []
    field_sources: list[BuiltFieldSource] = []
    links: dict[SourceKey, int | None] = dict.fromkeys(build.unlinked)
    without_record = 0
    for pool_id, group in build.groups.items():
        cafe_id = final[pool_id]
        keys = group.keys
        links.update(dict.fromkeys(keys, cafe_id))
        built = build.values(group)
        v = built.values
        if not any(k in build.records or k in build.dohmh for k in keys):
            without_record += 1
        cafes.append(
            BuiltCafe(
                id=cafe_id,
                camis=_text_or_none(v["camis"]),
                source=built.source,
                name=_text_or_none(v["name"]),
                address=_text_or_none(v["address"]),
                borough=_text_or_none(v["borough"]),
                zipcode=_text_or_none(v["zipcode"]),
                phone=_text_or_none(v["phone"]),
                website=_text_or_none(v["website"]),
                latitude=_float_or_none(v["latitude"]),
                longitude=_float_or_none(v["longitude"]),
                opening_hours=_text_or_none(v["opening_hours"]),
                neighborhood_code=_text_or_none(v["neighborhood_code"]),
                last_inspection_date=built.last_inspection_date,
            )
        )
        for name in FIELDS:
            value, donor = v[name], built.donors.get(name)
            if value is None or donor is None:
                continue
            field_sources.append(
                BuiltFieldSource(
                    cafe_id, name, str(value), donor[0], donor[1], request_ids.get(donor)
                )
            )

    sources: list[BuiltSource] = []
    for key, linked_id in sorted(links.items()):
        record = build.records.get(key)
        permit = build.dohmh.get(key)
        label = record.name if record else permit.name if permit else None
        confidence = record.confidence if record else None
        raw = dict(record.raw) if record else {}
        sources.append(BuiltSource(key[0], key[1], linked_id, label, confidence, raw))

    reviews = [
        BuiltReview(key[0], key[1], None if candidate is None else final[candidate], score, reasons)
        for (key, candidate), (score, reasons) in build.reviews.items()
    ]
    reviews.sort(
        key=lambda r: (
            r.source,
            r.source_id,
            -1 if r.candidate_cafe_id is None else r.candidate_cafe_id,
        )
    )
    cafes.sort(key=lambda c: c.id)
    field_sources.sort(key=lambda f: (f.cafe_id, f.field))
    stats = {
        "cafes": len(cafes),
        "cafes_without_record": without_record,
        "field_sources": len(field_sources),
        "new_cafes": sum(not g.pinned for g in build.groups.values()),
        "reviews": len(reviews),
        "sources": len(sources),
        "unlinked": len(build.unlinked),
    }
    return BuildOutput(tuple(cafes), tuple(sources), tuple(field_sources), tuple(reviews), stats)


__all__ = [
    "BuildOutput",
    "BuiltCafe",
    "BuiltFieldSource",
    "BuiltReview",
    "BuiltSource",
    "DohmhRecord",
    "Hold",
    "MatchDecisionRow",
    "Override",
    "build_cafes",
    "split_holds",
]
