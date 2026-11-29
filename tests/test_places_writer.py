"""Acceptance tests for task 28: ``pipeline.places.writer.apply_plan``.

Public interface assumed (from the task spec):

    apply_plan(client, plan: LoadPlan) -> dict[str, int]

It upserts ``cafe_sources`` with ``on_conflict="source,source_id"``, inserts new
``cafes`` and then links them (``cafe_sources`` rows carrying the new ids), then
writes ``cafe_match_reviews``, in that order. It returns counts; the tests read
``new_cafes`` (= ``len(plan.new_cafes)``), ``source_rows`` (= the plan's
``stats["source_rows"]``: every ``cafe_sources`` row, linked new-cafe rows
included) and ``reviews`` (= ``len(plan.reviews)``; ``review_queue`` is accepted
as the same count). A failed batch is collected by exception type, never raised,
and the other batches still run.

The client is ``tests.overture_support.FakeDB`` (stateful, no network). Plans are
built with the existing ``build_plan`` from ``tests.load_prep_support`` fixtures.
"""

from __future__ import annotations

import importlib
import json
import socket
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from tests.load_prep_support import BASE_LAT, BASE_LON, build_plan, cand
from tests.overture_support import Call, FakeDB, FakeWriteError, fail_reviews_with

EXISTING_ID = 7
NEW_IDS = ("ov-new-alpha", "ov-new-beta")


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _apply(client: Any, plan: Any) -> dict[str, int]:
    module = importlib.import_module("pipeline.places.writer")
    counts = module.apply_plan(client, plan)
    assert isinstance(counts, dict)
    assert all(isinstance(k, str) and isinstance(v, int) for k, v in counts.items()), counts
    return counts


def _plan() -> Any:
    """One accept, one low-confidence review, two new cafes far apart."""
    existing = [
        ExistingCafe(
            id=EXISTING_ID,
            name="Abraco",
            address=None,
            phone=None,
            website=None,
            latitude=BASE_LAT,
            longitude=BASE_LON,
        )
    ]
    candidates = [
        cand("ov-accept", "Abraco", north_m=5),
        cand("ov-review", "Corner Bread", north_m=1500, category="bakery"),
        cand(NEW_IDS[0], "Alpha Coffee", north_m=3000),
        cand(NEW_IDS[1], "Beta Tea House", north_m=6000, category="tea_room"),
    ]
    plan = build_plan(candidates, existing, {})
    assert len(plan.new_cafes) == 2
    assert len(plan.reviews) == 1
    assert [r.source_id for r in plan.source_rows] == ["ov-accept", "ov-review"]
    return plan


def _seeded_db() -> FakeDB:
    db = FakeDB()
    db.seed(
        "cafes",
        [
            {
                "id": EXISTING_ID,
                "source": "dohmh",
                "name": "Abraco",
                "latitude": BASE_LAT,
                "longitude": BASE_LON,
                "website": None,
                "opening_hours": None,
            }
        ],
    )
    return db


def _first_write_with(db: FakeDB, table: str, source_id: str) -> tuple[int, Call]:
    for i, call in enumerate(db.calls):
        if call.table == table and call.method != "select" and source_id in call.source_ids():
            return i, call
    raise AssertionError(f"no write to {table} carries {source_id}")


# Criterion 3: cafe_sources upserts use on_conflict, cafes come before their links,
# counts equal the plan's sizes.


def test_criterion_3_cafe_sources_writes_are_upserts_on_source_and_source_id() -> None:
    db = _seeded_db()
    _apply(db, _plan())
    writes = db.writes("cafe_sources")
    assert writes, "apply_plan wrote nothing to cafe_sources"
    for call in writes:
        assert call.method == "upsert", f"cafe_sources {call.method}: {call.rows}"
        assert call.kwargs.get("on_conflict") == "source,source_id", call.kwargs


def test_criterion_3_new_cafes_are_inserted_before_they_are_linked() -> None:
    db = _seeded_db()
    _apply(db, _plan())
    cafe_writes = [i for i, c in enumerate(db.calls) if c.table == "cafes" and c.method == "insert"]
    assert cafe_writes, "new cafes were not inserted"
    new_rows = {r["name"]: r for r in db.rows("cafes") if r["id"] != EXISTING_ID}
    assert set(new_rows) == {"Alpha Coffee", "Beta Tea House"}
    for name, source_id in (("Alpha Coffee", NEW_IDS[0]), ("Beta Tea House", NEW_IDS[1])):
        index, call = _first_write_with(db, "cafe_sources", source_id)
        assert index > min(cafe_writes), f"{source_id} linked before any cafe insert"
        row = next(r for r in call.rows if r["source_id"] == source_id)
        assert row["cafe_id"] == new_rows[name]["id"], (row, new_rows[name])


def test_criterion_3_new_cafe_rows_carry_the_plan_values() -> None:
    db = _seeded_db()
    plan = _plan()
    _apply(db, plan)
    by_name = {r["name"]: r for r in db.rows("cafes")}
    for new in plan.new_cafes:
        row = by_name[new.name]
        assert row["source"] == "overture"
        assert row["borough"] == new.borough
        assert row["latitude"] == pytest.approx(new.latitude)
        assert row["longitude"] == pytest.approx(new.longitude)
        assert row.get("phone") is None or row["phone"] == new.phone


def test_criterion_3_final_state_links_accepts_and_queues_reviews() -> None:
    db = _seeded_db()
    _apply(db, _plan())
    sources = {r["source_id"]: r for r in db.rows("cafe_sources")}
    assert set(sources) == {"ov-accept", "ov-review", *NEW_IDS}
    assert sources["ov-accept"]["cafe_id"] == EXISTING_ID
    assert sources["ov-review"].get("cafe_id") is None
    assert all(r["source"] == "overture" for r in sources.values())
    reviews = db.rows("cafe_match_reviews")
    assert [(r["source"], r["source_id"], r.get("candidate_cafe_id")) for r in reviews] == [
        ("overture", "ov-review", None)
    ]
    assert reviews[0].get("status", "pending") == "pending"


def test_criterion_3_reviews_are_written_after_cafes_and_sources() -> None:
    db = _seeded_db()
    _apply(db, _plan())
    review_at = min(i for i, c in enumerate(db.calls) if c.table == "cafe_match_reviews")
    other_writes = [
        i
        for i, c in enumerate(db.calls)
        if c.method != "select" and c.table in ("cafes", "cafe_sources")
    ]
    assert other_writes and max(other_writes) < review_at


def test_criterion_3_counts_equal_the_plan_sizes() -> None:
    db = _seeded_db()
    plan = _plan()
    counts = _apply(db, plan)
    assert counts["new_cafes"] == len(plan.new_cafes) == 2
    assert counts["source_rows"] == plan.stats["source_rows"] == 4
    reviews = counts["reviews"] if "reviews" in counts else counts["review_queue"]
    assert reviews == len(plan.reviews) == 1


def test_criterion_3_empty_plan_writes_nothing() -> None:
    db = FakeDB()
    plan = build_plan([], [], {})
    counts = _apply(db, plan)
    assert db.writes() == []
    assert counts.get("new_cafes", 0) == 0


# Criterion 4: a failing batch is collected by type; the other batches still apply.


def test_criterion_4_failing_review_batch_does_not_stop_other_writes() -> None:
    db = _seeded_db()
    db.fail_rules.append(fail_reviews_with("relation exploded: secret-response-text"))
    counts = _apply(db, _plan())  # must not raise
    assert len(db.rows("cafes")) == 3
    assert {r["source_id"] for r in db.rows("cafe_sources")} == {"ov-accept", "ov-review", *NEW_IDS}
    assert "secret-response-text" not in json.dumps(counts)


def test_criterion_4_failing_source_batch_still_inserts_and_links_new_cafes() -> None:
    db = _seeded_db()

    def fail_accept_batch(call: Call) -> Exception | None:
        if call.table == "cafe_sources" and "ov-accept" in call.source_ids():
            return FakeWriteError("boom: secret-response-text")
        return None

    db.fail_rules.append(fail_accept_batch)
    _apply(db, _plan())  # must not raise
    new_rows = [r for r in db.rows("cafes") if r["id"] != EXISTING_ID]
    assert len(new_rows) == 2
    linked = {r["source_id"]: r["cafe_id"] for r in db.rows("cafe_sources")}
    assert {linked.get(NEW_IDS[0]), linked.get(NEW_IDS[1])} == {r["id"] for r in new_rows}
    assert "ov-accept" not in linked
    assert db.rows("cafe_match_reviews"), "the review batch should still be written"
