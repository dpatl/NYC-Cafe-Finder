"""Acceptance tests for task 46: refresh stats follow-ups from the task 43 review.

1. A deferred (closed) place reviewed against one of the plan's own new cafes
   (``review_new_twin``) is counted in ``stats["review_twin"]``, not ``stats["review"]``.
2. ``apply_plan``'s returned dict has a ``relinked`` count equal to the relink
   updates it made (existing unlinked ``cafe_sources`` rows linked to a new cafe).

Offline: plans are pure, writes go to the in-memory ``FakeDB``.
"""

from __future__ import annotations

from pipeline.places.plan import LoadPlan, NewCafe, SourceRow
from pipeline.places.writer import apply_plan
from tests.load_prep_support import build_plan, cafe, cand
from tests.overture_support import FakeDB

PHONE = "+12125550101"


def _closed_twin_plan() -> LoadPlan:
    # The new cafe and a closed place 300 m away with another name share a phone:
    # the closed place is deferred, then reviewed against the new cafe.
    plan: LoadPlan = build_plan(
        [
            cand("a-head", "Cafe Lumen", north_m=0, confidence=0.95, phone=PHONE),
            cand(
                "c-closed",
                "Gotham Bagels",
                north_m=300,
                confidence=0.9,
                phone=PHONE,
                status="permanently_closed",
            ),
        ]
    )
    return plan


def test_task46_c1_deferred_review_new_twin_counts_in_review_twin() -> None:
    plan = _closed_twin_plan()
    (twin_review,) = [r for r in plan.reviews if r.source_id == "c-closed"]
    assert twin_review.candidate_cafe_id is None
    assert twin_review.reasons["rule"] == "review_new_twin"
    assert plan.stats["review_twin"] == 1
    assert plan.stats["review"] == 0


def test_task46_c1_deferred_review_of_existing_cafe_stays_in_review() -> None:
    # Guard: the same closed place against an existing cafe is a plain review.
    plan: LoadPlan = build_plan(
        [
            cand(
                "c-closed",
                "Gotham Bagels",
                north_m=300,
                confidence=0.9,
                phone=PHONE,
                status="permanently_closed",
            )
        ],
        [cafe(1, "Cafe Lumen", north_m=0, phone=PHONE)],
    )
    assert [r.candidate_cafe_id for r in plan.reviews] == [1]
    assert plan.stats["review"] == 1
    assert plan.stats["review_twin"] == 0


def _row(source_id: str) -> SourceRow:
    return SourceRow("overture", source_id, None, "Cafe Lumen", 0.9, {"id": source_id})


def _relink_db_and_plan() -> tuple[FakeDB, LoadPlan]:
    db = FakeDB()
    db.next_ids["cafes"] = 500
    # Debris of an earlier failed run: unlinked rows, no review.
    db.seed(
        "cafe_sources",
        [
            {
                "id": i,
                "source": "overture",
                "source_id": sid,
                "cafe_id": None,
                "name": "Cafe Lumen",
                "confidence": None,
                "raw": {},
            }
            for i, sid in enumerate(("ov-a", "ov-b"), start=1)
        ],
    )
    db.next_ids["cafe_sources"] = 3
    sources = (_row("ov-a"), _row("ov-b"), _row("ov-c"))
    new = NewCafe(
        source="overture",
        source_id="ov-a",
        name="Cafe Lumen",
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
    plan = LoadPlan(
        source_rows=(),
        new_cafes=(new,),
        reviews=(),
        cafe_updates=(),
        stats={},
        relink=(("overture", "ov-a"), ("overture", "ov-b")),
    )
    return db, plan


def test_task46_c2_apply_plan_reports_relinked_count() -> None:
    db, plan = _relink_db_and_plan()
    written = apply_plan(db, plan)
    linked = {r["source_id"]: r["cafe_id"] for r in db.rows("cafe_sources")}
    assert linked["ov-a"] is not None and linked["ov-a"] == linked["ov-b"] == linked["ov-c"]
    updates = [c for c in db.writes("cafe_sources") if c.method == "update"]
    assert len(updates) == 2
    assert "relinked" in written
    assert written["relinked"] == len(updates) == 2


def test_task46_c2_relinked_is_zero_without_relink_keys() -> None:
    db = FakeDB()
    plan = LoadPlan(source_rows=(), new_cafes=(), reviews=(), cafe_updates=(), stats={})
    written = apply_plan(db, plan)
    assert written["relinked"] == 0
