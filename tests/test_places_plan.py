"""Acceptance tests for task 26: ``pipeline.places.plan`` (``build_plan``, ``LoadPlan``).

Covers criteria 1 to 4 and 9 plus the review notes appended to the spec (audit
invariant, task 39 guard, review-queue size in the stats).

Assumed interface (spec plus the minimum the criteria need):

- ``build_plan(candidates, existing, already_linked) -> LoadPlan`` (frozen dataclass).
- ``LoadPlan.source_rows``: items with ``source``, ``source_id``, ``cafe_id``, ``name``,
  ``confidence``, ``raw``.
- ``LoadPlan.new_cafes``: items with ``source``, ``source_id``, ``name``, ``address``,
  ``borough``, ``zipcode``, ``phone``, ``website``, ``latitude``, ``longitude`` and
  ``source_keys`` (every ``(source, source_id)`` the new cafe links to; includes its own).
- ``LoadPlan.reviews``: items with ``source``, ``source_id``, ``candidate_cafe_id``.
- ``LoadPlan.cafe_updates``: items with ``cafe_id`` and ``values`` (column -> new value),
  only for columns that are null on the existing cafe.
- ``LoadPlan.stats``: a mapping with flat integer keys ``accept``, ``review``, ``new``,
  ``review_low_confidence``, ``skipped_outside_nyc``, ``duplicates`` and
  ``review_queue`` (= ``len(reviews)``); other keys (per borough, ...) are free.
"""

from __future__ import annotations

import dataclasses
import socket
from typing import Any

import pytest

from tests.load_prep_support import (
    HOBOKEN_LAT,
    HOBOKEN_LON,
    build_plan,
    cafe,
    cand,
    key,
)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 9: these tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _mixed_fixture() -> tuple[list[Any], list[Any]]:
    """One of each case from criterion 1."""
    existing = [
        cafe(101, "Abraco", north_m=0),
        cafe(102, "Ninth Street Espresso", north_m=5000),
    ]
    candidates = [
        cand("ovt-accept", "Abraco", north_m=10, confidence=0.95),
        cand("ovt-accept", "Abraco", north_m=12, confidence=0.80),  # duplicate id
        cand("ovt-review", "Ninth Street Espresso Bar", north_m=5150),
        cand("ovt-new", "Brand New Roasters", north_m=10_000),
        cand("ovt-low", "Tiny Beans", north_m=15_000, confidence=0.5),
        cand("ovt-out", "Hoboken Grind", lat=HOBOKEN_LAT, lon=HOBOKEN_LON, zipcode="07030"),
    ]
    return candidates, existing


def _source_row(plan: Any, source_id: str) -> Any:
    rows = [r for r in plan.source_rows if r.source_id == source_id]
    assert len(rows) == 1, f"expected one source row for {source_id}, got {len(rows)}"
    return rows[0]


def _all_keys(plan: Any) -> set[tuple[str, str]]:
    keys = {key(r) for r in plan.source_rows}
    for c in plan.new_cafes:
        keys |= set(c.source_keys)
    return keys


# Criterion 1: the mixed fixture yields the exact decision and skip counts.


def test_task26_criterion_1_mixed_fixture_stats() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    expected = {
        "accept": 1,
        "review": 1,
        "new": 1,
        "review_low_confidence": 1,
        "skipped_outside_nyc": 1,
        "duplicates": 1,
    }
    assert {k: plan.stats.get(k) for k in expected} == expected


def test_task26_criterion_1_accept_links_to_existing_cafe_and_keeps_best_duplicate() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    row = _source_row(plan, "ovt-accept")
    assert row.cafe_id == 101
    assert row.confidence == pytest.approx(0.95)


def test_task26_criterion_1_review_case_has_pending_review_against_nearby_cafe() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    assert _source_row(plan, "ovt-review").cafe_id is None
    reviews = [r for r in plan.reviews if r.source_id == "ovt-review"]
    assert [r.candidate_cafe_id for r in reviews] == [102]


def test_task26_criterion_1_low_confidence_place_is_review_with_null_candidate() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    reviews = [r for r in plan.reviews if r.source_id == "ovt-low"]
    assert [r.candidate_cafe_id for r in reviews] == [None]
    assert all(c.source_id != "ovt-low" for c in plan.new_cafes)
    # The review row's FK needs a cafe_sources row, unlinked.
    assert _source_row(plan, "ovt-low").cafe_id is None


def test_task26_criterion_1_qualifying_new_place_becomes_one_new_cafe() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    assert len(plan.new_cafes) == 1
    new = plan.new_cafes[0]
    assert (new.source, new.source_id) == ("overture", "ovt-new")
    assert new.name == "Brand New Roasters"
    assert new.borough == "Manhattan"
    assert new.zipcode == "10003"
    assert ("overture", "ovt-new") in set(new.source_keys)
    assert all(r.source_id != "ovt-new" for r in plan.reviews)


def test_task26_criterion_1_outside_nyc_is_dropped_everywhere() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    assert ("overture", "ovt-out") not in _all_keys(plan)
    assert all(r.source_id != "ovt-out" for r in plan.reviews)


def test_task26_criterion_1_load_plan_is_frozen() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    with pytest.raises(dataclasses.FrozenInstanceError):
        plan.stats = {}


def test_task26_spec_manifest_reports_review_queue_size() -> None:
    candidates, existing = _mixed_fixture()
    plan = build_plan(candidates, existing, {})
    assert plan.stats["review_queue"] == len(plan.reviews) == 2


def test_task26_spec_not_cafe_like_is_skipped() -> None:
    plan = build_plan([cand("ovt-pizza", "Joe's Pizza", category="pizza_restaurant")], [], {})
    assert _all_keys(plan) == set()
    assert list(plan.reviews) == []


def test_task26_spec_task39_guard_restaurant_with_coffee_hierarchy_never_new() -> None:
    c = cand(
        "ovt-rest",
        "Corner Bistro Coffee",
        category="restaurant",
        hierarchy=("food_and_drink", "restaurant", "coffee_shop"),
        alternates=("coffee_shop",),
        confidence=0.99,
    )
    bar = cand(
        "ovt-bar",
        "Night Owl Espresso Bar",
        north_m=3000,
        category="bar",
        hierarchy=("food_and_drink", "bar", "coffee_shop"),
        confidence=0.99,
    )
    plan = build_plan([c, bar], [], {})
    assert list(plan.new_cafes) == []


# Spec note (c): a cafe_sources row with null cafe_id always has a pending review.


def test_task26_spec_audit_every_unlinked_source_row_has_a_review() -> None:
    candidates, existing = _mixed_fixture()
    extra = [
        cand("ovt-twin-a", "Little Wing", north_m=20_000, confidence=0.9),
        cand("ovt-twin-b", "Little Wing", north_m=20_010, confidence=0.85),
    ]
    plan = build_plan(candidates + extra, existing, {})
    reviewed = {key(r) for r in plan.reviews}
    for row in plan.source_rows:
        if row.cafe_id is None:
            assert key(row) in reviewed, f"{key(row)} unlinked without a review"
    # And every review points at a key that will exist in cafe_sources.
    assert reviewed <= _all_keys(plan)


# Criterion 2: an already-linked (source, source_id) is only refreshed.


@pytest.mark.parametrize("linked_cafe_id", [7, None])
def test_task26_criterion_2_already_linked_only_refreshes_source_row(
    linked_cafe_id: int | None,
) -> None:
    existing = [cafe(7, "Abraco", north_m=0), cafe(8, "Ninth Street Espresso", north_m=5000)]
    candidates = [
        # Would be a qualifying new cafe if not linked.
        cand("ovt-linked-new", "Brand New Roasters", north_m=10_000, confidence=0.97),
        # Would be a review case if not linked.
        cand("ovt-linked-review", "Ninth Street Espresso Bar", north_m=5150),
    ]
    linked = {
        ("overture", "ovt-linked-new"): linked_cafe_id,
        ("overture", "ovt-linked-review"): linked_cafe_id,
    }
    plan = build_plan(candidates, existing, linked)
    assert list(plan.new_cafes) == []
    assert list(plan.reviews) == []
    assert list(getattr(plan, "cafe_updates", [])) == []
    assert len(plan.source_rows) == 2
    row = _source_row(plan, "ovt-linked-new")
    assert row.cafe_id == linked_cafe_id
    assert row.name == "Brand New Roasters"
    assert row.confidence == pytest.approx(0.97)


def test_task43_criterion_1_linked_refresh_fills_null_website_without_an_accept() -> None:
    # Task 43 reverses task 26 here: a linked key refreshes its row and re-emits a
    # null-only fill for its cafe, so a fill that failed in an earlier run is retried.
    existing = [cafe(7, "Abraco", north_m=0)]
    candidates = [cand("ovt-a", "Abraco", north_m=5, website="abraconyc.com")]
    plan = build_plan(candidates, existing, {("overture", "ovt-a"): 7})
    assert [(u.cafe_id, dict(u.values)) for u in plan.cafe_updates] == [
        (7, {"website": "abraconyc.com"})
    ]
    assert plan.stats.get("accept", 0) == 0


# Criterion 3: fill null cafe columns only; never overwrite DOHMH values.


def test_task26_criterion_3_accept_fills_website_only_never_phone() -> None:
    existing = [cafe(201, "Joe Coffee Company", phone="2125550100", website=None)]
    candidates = [
        cand(
            "ovt-joe",
            "Joe Coffee Company",
            north_m=5,
            phone="2125550199",
            website="joecoffeecompany.com",
        )
    ]
    plan = build_plan(candidates, existing, {})
    assert _source_row(plan, "ovt-joe").cafe_id == 201
    updates = list(plan.cafe_updates)
    assert len(updates) == 1
    assert updates[0].cafe_id == 201
    assert dict(updates[0].values) == {"website": "joecoffeecompany.com"}


def test_task26_criterion_3_no_update_when_cafe_already_has_values() -> None:
    existing = [cafe(201, "Joe Coffee Company", phone="2125550100", website="joecoffee.com")]
    candidates = [
        cand(
            "ovt-joe",
            "Joe Coffee Company",
            north_m=5,
            phone="2125550199",
            website="joecoffeecompany.com",
        )
    ]
    plan = build_plan(candidates, existing, {})
    assert _source_row(plan, "ovt-joe").cafe_id == 201
    assert list(plan.cafe_updates) == []


# Criterion 4: two records for one place 10 m apart -> one new cafe, two linked sources.


def test_task26_criterion_4_same_place_twice_makes_one_cafe_two_sources() -> None:
    candidates = [
        cand("ovt-twin-a", "Little Wing", north_m=0, confidence=0.9),
        cand("ovt-twin-b", "Little Wing", north_m=10, confidence=0.85),
    ]
    plan = build_plan(candidates, [], {})
    assert len(plan.new_cafes) == 1
    assert set(plan.new_cafes[0].source_keys) == {
        ("overture", "ovt-twin-a"),
        ("overture", "ovt-twin-b"),
    }
    assert list(plan.reviews) == []
    # Neither key may be left as an unlinked source row (it would block the link).
    for row in plan.source_rows:
        assert not (row.source_id.startswith("ovt-twin") and row.cafe_id is None)


def test_task26_criterion_4_input_order_does_not_change_the_new_cafe() -> None:
    a = cand("ovt-twin-a", "Little Wing", north_m=0, confidence=0.9)
    b = cand("ovt-twin-b", "Little Wing", north_m=10, confidence=0.85)
    p1 = build_plan([a, b], [], {})
    p2 = build_plan([b, a], [], {})
    assert len(p1.new_cafes) == len(p2.new_cafes) == 1
    assert p1.new_cafes[0].source_id == p2.new_cafes[0].source_id
    assert set(p1.new_cafes[0].source_keys) == set(p2.new_cafes[0].source_keys)


def test_task26_spec_build_plan_is_deterministic() -> None:
    candidates, existing = _mixed_fixture()
    assert build_plan(candidates, existing, {}) == build_plan(candidates, existing, {})
