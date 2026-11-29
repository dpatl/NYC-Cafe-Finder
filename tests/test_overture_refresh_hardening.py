"""Task 28 review fixes: link safety in ``apply_plan`` and review healing in the step.

- An unlinked ``SourceRow`` or a new cafe's link row never changes an existing
  ``cafe_sources.cafe_id`` (the SQL path's ``coalesce`` / ``do nothing``).
- A returned insert row that does not match what was sent leaves the batch unlinked.
- Upserts ask for ``returning=minimal``.
- The step heals unlinked keys that have no review, reports ``unreviewed_healed``
  (since task 43 such a key is first matched again and gets the plan's own review),
  leaves resolved decisions alone, and a failed link batch heals on the next run
  without extra cafes.
- ``_fetch_all`` pages until an empty page, so a server cap below ``PAGE_SIZE``
  still reads everything.

Uses the stateful ``FakeDB`` and the local parquet fixture of
``tests/test_overture_refresh_step.py``; no network.
"""

from __future__ import annotations

from typing import Any

import pytest
from postgrest.types import ReturnMethod

import tests.overture_support as support
from pipeline.places import writer
from pipeline.places.plan import LoadPlan, NewCafe, Review, SourceRow
from pipeline.places.writer import HEAL_RULE, apply_plan
from pipeline.steps import overture_refresh
from tests.overture_support import (
    IN_BBOX_CAFE_IDS,
    NEW_CAFE_IDS,
    REVIEW_ID,
    Call,
    FakeDB,
    FakeForeignKeyError,
    FakeWriteError,
    existing_cafe_row,
)
from tests.test_overture_refresh_step import (  # noqa: F401 - fixtures
    _offline,
    _run,
    local_source,
)


def _source_row(source_id: str, cafe_id: int | None, name: str = "Renamed") -> SourceRow:
    return SourceRow("overture", source_id, cafe_id, name, 0.9, {"id": source_id})


def _new_cafe(name: str, sources: tuple[SourceRow, ...]) -> NewCafe:
    head = sources[0]
    return NewCafe(
        source=head.source,
        source_id=head.source_id,
        name=name,
        address=None,
        borough="Manhattan",
        zipcode="10003",
        phone=None,
        website=None,
        latitude=40.73,
        longitude=-73.99,
        opening_hours=None,
        sources=sources,
    )


def _plan(source_rows: tuple[SourceRow, ...] = (), new_cafes: tuple[NewCafe, ...] = ()) -> LoadPlan:
    return LoadPlan(
        source_rows=source_rows, new_cafes=new_cafes, reviews=(), cafe_updates=(), stats={}
    )


def _linked_db() -> FakeDB:
    db = FakeDB()
    db.seed("cafes", [existing_cafe_row(7, "Abraco", 40.727, -73.9862)])
    db.seed(
        "cafe_sources",
        [
            {
                "id": 1,
                "source": "overture",
                "source_id": "ov-linked",
                "cafe_id": 7,
                "name": "Abraco",
                "confidence": 0.9,
                "raw": {},
            }
        ],
    )
    db.next_ids["cafe_sources"] = 2
    return db


def _row(db: FakeDB, source_id: str) -> dict[str, Any]:
    return next(r for r in db.rows("cafe_sources") if r["source_id"] == source_id)


# Link safety in the writer.


def test_task28_unlinked_source_row_keeps_an_existing_link() -> None:
    db = _linked_db()
    errors: list[str] = []
    apply_plan(db, _plan(source_rows=(_source_row("ov-linked", None),)), errors)
    assert errors == []
    row = _row(db, "ov-linked")
    assert row["cafe_id"] == 7
    assert row["name"] == "Renamed"  # still refreshed


def test_task28_new_cafe_link_never_moves_an_existing_key() -> None:
    db = _linked_db()
    sources = (_source_row("ov-fresh", None, "Fresh Cafe"), _source_row("ov-linked", None))
    plan = _plan(
        source_rows=(_source_row("ov-linked", None),),
        new_cafes=(_new_cafe("Fresh Cafe", sources),),
    )
    errors: list[str] = []
    counts = apply_plan(db, plan, errors)
    assert errors == []
    assert counts["new_cafes"] == 1
    new_id = next(r["id"] for r in db.rows("cafes") if r["name"] == "Fresh Cafe")
    assert _row(db, "ov-linked")["cafe_id"] == 7
    assert _row(db, "ov-fresh")["cafe_id"] == new_id


def test_task28_new_unlinked_key_is_created_with_a_null_link() -> None:
    db = FakeDB()
    apply_plan(db, _plan(source_rows=(_source_row("ov-new", None),)))
    assert _row(db, "ov-new")["cafe_id"] is None


def test_task28_upserts_ask_for_minimal_returning() -> None:
    db = _linked_db()
    sources = (_source_row("ov-fresh", None, "Fresh Cafe"),)
    plan = LoadPlan(
        source_rows=(_source_row("ov-linked", 7), _source_row("ov-other", None)),
        new_cafes=(_new_cafe("Fresh Cafe", sources),),
        reviews=(),
        cafe_updates=(),
        stats={},
    )
    apply_plan(db, plan)
    upserts = [c for c in db.calls if c.method == "upsert"]
    assert upserts
    assert all(c.kwargs.get("returning") == ReturnMethod.minimal for c in upserts)


class _ShuffledInsertDB(FakeDB):
    """Returns inserted ``cafes`` rows in reverse order, as a misbehaving server might."""

    def do_insert(self, name: str, rows: Any) -> list[dict[str, Any]]:
        written = super().do_insert(name, rows)
        return list(reversed(written)) if name == "cafes" else written


def test_task28_mismatched_insert_response_is_recorded_and_not_linked() -> None:
    db = _ShuffledInsertDB()
    plan = _plan(
        new_cafes=(
            _new_cafe("Alpha Cafe", (_source_row("ov-a", None, "Alpha Cafe"),)),
            _new_cafe("Beta Cafe", (_source_row("ov-b", None, "Beta Cafe"),)),
        )
    )
    errors: list[str] = []
    counts = apply_plan(db, plan, errors)
    assert errors == ["cafes: UnexpectedInsertResponse"]
    assert counts["new_cafes"] == 0
    assert counts["failed_batches"] == 1
    assert db.rows("cafe_sources") == []


# Review healing in the step.


@pytest.mark.usefixtures("local_source")
def test_task43_failed_review_batch_is_rematched_on_the_next_run() -> None:
    db = FakeDB()

    def fail_reviews(call: Call) -> Exception | None:
        if call.table == "cafe_match_reviews" and call.method != "select":
            return FakeWriteError("nope")
        return None

    db.fail_rules.append(fail_reviews)
    first = _run(db)
    assert first.ok is False
    assert first.data["unreviewed_remaining"] == 1
    assert db.rows("cafe_match_reviews") == []

    # Task 43: the unreviewed key is matched again and gets the plan's own review
    # (real reasons), not a review_missing_healed placeholder.
    db.fail_rules.clear()
    second = _run(db)
    assert second.ok, second.summary
    assert second.data["unreviewed_healed"] == 0
    assert second.data["unreviewed_remaining"] == 0
    reviews = db.rows("cafe_match_reviews")
    assert [(r["source_id"], r["candidate_cafe_id"], r["status"]) for r in reviews] == [
        (REVIEW_ID, None, "pending")
    ]
    assert reviews[0]["reasons"].get("rule") == "review_low_confidence"
    assert reviews[0]["reasons"].get("rule") != HEAL_RULE

    third = _run(db)
    assert third.ok and third.data["unreviewed_healed"] == 0
    assert len(db.rows("cafe_match_reviews")) == 1


@pytest.mark.usefixtures("local_source")
def test_task28_clean_run_heals_nothing() -> None:
    result = _run(FakeDB())
    assert result.ok, result.summary
    assert result.data["unreviewed_healed"] == 0
    assert result.data["unreviewed_remaining"] == 0


@pytest.mark.usefixtures("local_source")
def test_task28_resolved_review_is_not_requeued() -> None:
    db = FakeDB()
    assert _run(db).ok
    for review in db.rows("cafe_match_reviews"):
        review["status"] = "rejected"
    result = _run(db)
    assert result.ok, result.summary
    assert result.data["unreviewed_healed"] == 0
    assert [r["status"] for r in db.rows("cafe_match_reviews")] == ["rejected"]


@pytest.mark.usefixtures("local_source")
def test_task28_failed_link_batch_heals_without_extra_cafes() -> None:
    db = FakeDB()

    def fail_links(call: Call) -> Exception | None:
        if call.table == "cafe_sources" and call.source_ids() & NEW_CAFE_IDS:
            return FakeWriteError("link failed")
        return None

    db.fail_rules.append(fail_links)
    first = _run(db)
    assert first.ok is False
    assert len(db.rows("cafes")) == 4
    assert not {r["source_id"] for r in db.rows("cafe_sources")} & NEW_CAFE_IDS

    db.fail_rules.clear()
    second = _run(db)
    assert second.ok, second.summary
    assert len(db.rows("cafes")) == 4, "the re-run must link, not create"
    assert second.data["stats"]["new_cafes"] == 0
    linked = {r["source_id"]: r["cafe_id"] for r in db.rows("cafe_sources")}
    assert set(linked) == IN_BBOX_CAFE_IDS
    assert {linked[i] for i in NEW_CAFE_IDS} == {r["id"] for r in db.rows("cafes")}


@pytest.mark.usefixtures("local_source")
def test_task28_fetch_pages_until_empty_under_a_lower_server_cap(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(support, "MAX_ROWS_PER_RESPONSE", 300)
    db = FakeDB()
    db.seed(
        "cafes",
        [existing_cafe_row(i, f"Filler Deli {i}", 40.50 + i * 1e-5, -74.25) for i in range(1, 701)],
    )
    db.seed("cafes", [existing_cafe_row(800, "Abraco", 40.7270, -73.9862)])
    result = _run(db)
    assert result.ok, result.summary
    assert _row(db, "ov-abraco")["cafe_id"] == 800


# Second review: plan reviews survive a failed batch; a failed source batch only
# skips its own keys' reviews; the fake enforces the real foreign keys.


def _fail_first(table: str) -> Any:
    """A fail rule that fails only the first write to ``table``."""
    state = {"failed": False}

    def rule(call: Call) -> Exception | None:
        if call.table == table and call.method != "select" and not state["failed"]:
            state["failed"] = True
            return FakeWriteError("once")
        return None

    return rule


def test_task28_same_run_heal_keeps_the_plan_candidate_and_reasons() -> None:
    db = _linked_db()
    plan = LoadPlan(
        source_rows=(_source_row("ov-r", None),),
        new_cafes=(),
        reviews=(Review("overture", "ov-r", 7, 0.8, {"rule": "review", "name": 0.9}),),
        cafe_updates=(),
        stats={},
    )
    db.fail_rules.append(_fail_first("cafe_match_reviews"))
    errors: list[str] = []
    counts = apply_plan(db, plan, errors)
    assert counts["reviews"] == 0
    assert db.rows("cafe_match_reviews") == []

    healed, remaining = overture_refresh._heal_unreviewed(db, plan.reviews, errors)
    assert (healed, remaining) == (1, 0)
    (review,) = db.rows("cafe_match_reviews")
    assert review["candidate_cafe_id"] == 7
    assert review["score"] == pytest.approx(0.8)
    assert review["reasons"] == {"rule": "review", "name": 0.9}


@pytest.mark.usefixtures("local_source")
def test_task28_step_heals_a_failed_review_batch_with_the_plan_reviews() -> None:
    db = FakeDB()
    db.fail_rules.append(_fail_first("cafe_match_reviews"))
    result = _run(db)
    assert result.ok is False  # the failed batch is still reported
    assert result.data["unreviewed_healed"] == 1
    assert result.data["unreviewed_remaining"] == 0
    (review,) = db.rows("cafe_match_reviews")
    assert review["source_id"] == REVIEW_ID
    assert review["reasons"].get("rule") != HEAL_RULE


def test_task28_failed_source_batch_skips_only_its_own_reviews(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(writer, "BATCH_SIZE", 2)
    db = _linked_db()
    db.seed("cafes", [existing_cafe_row(8, "Other", 40.73, -73.99)])
    plan = LoadPlan(
        source_rows=tuple(_source_row(f"ov-{i}", None) for i in (1, 2, 3)),
        new_cafes=(),
        reviews=(
            Review("overture", "ov-1", 7, 0.8, {}),
            Review("overture", "ov-2", 7, 0.8, {}),
            Review("overture", "ov-2", 8, 0.7, {}),
            Review("overture", "ov-3", 7, 0.8, {}),
        ),
        cafe_updates=(),
        stats={},
    )

    def fail_ov3(call: Call) -> Exception | None:
        if call.table == "cafe_sources" and "ov-3" in call.source_ids():
            return FakeWriteError("boom")
        return None

    db.fail_rules.append(fail_ov3)
    errors: list[str] = []
    counts = apply_plan(db, plan, errors)
    assert counts["reviews_skipped_source_failed"] == 1
    assert counts["reviews"] == 3
    landed = sorted((r["source_id"], r["candidate_cafe_id"]) for r in db.rows("cafe_match_reviews"))
    assert landed == [("ov-1", 7), ("ov-2", 7), ("ov-2", 8)]
    assert errors == ["cafe_sources: FakeWriteError"]


def test_task28_fake_enforces_foreign_keys() -> None:
    db = FakeDB()
    review = {"source": "overture", "source_id": "nope", "candidate_cafe_id": None}
    with pytest.raises(FakeForeignKeyError):
        db.table("cafe_match_reviews").insert(review).execute()
    link = {"source": "overture", "source_id": "x", "cafe_id": 99, "name": "X"}
    with pytest.raises(FakeForeignKeyError):
        db.table("cafe_sources").upsert(link, on_conflict="source,source_id").execute()
    assert db.rows("cafe_match_reviews") == [] and db.rows("cafe_sources") == []
