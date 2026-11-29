"""Plan-level regression tests for task 43: a second plan on the first plan's result adds nothing.

Run 1 plans the candidates; run 2 plans them again with run 1's new cafes inserted
exactly as ``NewCafe`` describes them (merged fields) and every key run 1 wrote
already in ``cafe_sources``. Run 2 must only refresh: no new cafes, no new source
rows, no reviews and no fills. This pins that closed or coffee-role places are
matched against the new cafes as they will be inserted (not against the group head
alone), and that such places never donate fields.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.places.candidate import CafeCandidate
from pipeline.places.overture import from_overture
from pipeline.places.plan import LoadPlan, SourceKey
from pipeline.places.prepare import check_candidate
from tests import refresh_harness as h
from tests.load_prep_support import build_plan, cafe, cand

FIRST_NEW_ID = 100_000


def _two_runs(
    candidates: Sequence[CafeCandidate], existing: Sequence[ExistingCafe]
) -> tuple[Any, Any]:
    first: LoadPlan = build_plan(candidates, existing, {})
    after = list(existing)
    linked: dict[SourceKey, int | None] = {
        (r.source, r.source_id): r.cafe_id for r in first.source_rows
    }
    for i, n in enumerate(first.new_cafes):
        cafe_id = FIRST_NEW_ID + i
        after.append(
            ExistingCafe(
                id=cafe_id,
                name=n.name,
                address=n.address,
                phone=n.phone,
                website=n.website,
                latitude=n.latitude,
                longitude=n.longitude,
                opening_hours=n.opening_hours,
            )
        )
        for k in n.source_keys:
            linked[k] = cafe_id
    # Fills of run 1 landed.
    by_id = {c.id: c for c in after}
    for u in first.cafe_updates:
        c = by_id[u.cafe_id]
        by_id[u.cafe_id] = ExistingCafe(
            id=c.id,
            name=c.name,
            address=c.address,
            phone=c.phone,
            website=c.website or u.values.get("website"),
            latitude=c.latitude,
            longitude=c.longitude,
            opening_hours=c.opening_hours or u.values.get("opening_hours"),
        )
    second = build_plan(candidates, list(by_id.values()), linked)
    return first, second


def _assert_settled(first: Any, second: Any) -> None:
    written = {(r.source, r.source_id) for r in first.source_rows} | {
        k for n in first.new_cafes for k in n.source_keys
    }
    assert second.new_cafes == ()
    assert {(r.source, r.source_id) for r in second.source_rows} <= written
    assert second.stats["linked_refresh"] == len(second.source_rows)
    assert second.reviews == ()
    assert second.cafe_updates == ()


def test_task43_closed_place_is_matched_against_the_merged_new_cafe() -> None:
    # The head has no phone; its twin supplies one; a closed place 300 m away with
    # another name shares that phone. Run 2 sees the merged phone, so run 1 must too.
    candidates = [
        cand("a-head", "Cafe Lumen", north_m=0, confidence=0.95),
        cand("b-twin", "Cafe Lumen", north_m=5, confidence=0.90, phone="+12125550101"),
        cand(
            "c-closed",
            "Gotham Bagels",
            north_m=300,
            confidence=0.9,
            phone="+12125550101",
            status="permanently_closed",
        ),
    ]
    first, second = _two_runs(candidates, [cafe(1, "Far Away", north_m=50_000)])
    assert [n.phone for n in first.new_cafes] == ["+12125550101"]
    _assert_settled(first, second)


def test_task43_closed_and_coffee_role_twins_donate_no_fields() -> None:
    candidates = [
        cand("a-open", "Corner Coffee", north_m=0, confidence=0.95),
        cand(
            "b-closed",
            "Corner Coffee",
            north_m=2,
            confidence=0.9,
            status="permanently_closed",
            phone="+12125550199",
            website="closed.example",
            address="1 Closed St",
            opening_hours="Mo-Fr 08:00-12:00",
        ),
        cand(
            "c-bar",
            "Corner Coffee",
            north_m=3,
            confidence=0.9,
            category="bar",
            alternates=("cafe",),
            website="bar.example",
        ),
    ]
    first, second = _two_runs(candidates, [])
    (new,) = first.new_cafes
    assert set(new.source_keys) == {
        ("overture", "a-open"),
        ("overture", "b-closed"),
        ("overture", "c-bar"),
    }
    assert (new.phone, new.website, new.address, new.opening_hours) == (None, None, None, None)
    _assert_settled(first, second)


def test_task43_recorded_input_second_plan_adds_nothing() -> None:
    candidates = []
    for record in h.recorded_places():
        c = from_overture(record)
        if c is None:
            continue
        try:
            check_candidate(c)
        except ValueError:
            continue
        candidates.append(c)
    existing = [
        ExistingCafe(
            id=r["id"],
            name=r["name"],
            address=r["address"],
            phone=r["phone"],
            website=r["website"],
            latitude=r["latitude"],
            longitude=r["longitude"],
        )
        for r in h.recorded_cafe_rows()
    ]
    first, second = _two_runs(candidates, existing)
    assert first.new_cafes and first.reviews
    _assert_settled(first, second)
