"""Acceptance tests for task 43: the Overture refresh converges after partial failures.

Criteria covered:

1. After a whole-run fill failure, the next run fills every website the no-failure
   run fills.
2. After a whole-run review outage, the next run writes reviews with the real
   candidate ids (no ``review_missing_healed`` for keys the plan can match); an
   unlinked key with no review that now comes out new links its existing row.
3. Two consecutive no-failure runs on the same input: the second adds 0 cafes,
   0 cafe_sources and 0 reviews (permanently closed places are matched against the
   plan's own new cafes in the same run).
4. The partial-failure test covers every write stage: a failure is injected at each
   stage of ``tests.refresh_harness.WRITE_STAGES`` (once, every other call, whole
   run) on the recorded East Village input, then one clean run must reach the
   no-failure state, and a further run must add nothing.

The step reads the recorded records through a replaced ``query_places``; the client
is the stateful ``FakeDB``. No network.
"""

from __future__ import annotations

import copy
from typing import Any

import pytest

from pipeline.places import writer
from pipeline.places.writer import HEAL_RULE
from tests import refresh_harness as h
from tests.overture_support import FakeDB, existing_cafe_row
from tests.test_overture_refresh_step import _offline  # noqa: F401 - autouse fixture


@pytest.fixture
def recorded(monkeypatch: pytest.MonkeyPatch) -> None:
    h.use_recorded_places(monkeypatch)
    monkeypatch.setattr(writer, "BATCH_SIZE", h.SMALL_BATCH)


@pytest.fixture(scope="module")
def baseline_state() -> h.Snapshot:
    """The state after one no-failure run of the recorded input (computed once)."""
    mp = pytest.MonkeyPatch()
    try:
        h.use_recorded_places(mp)
        mp.setattr(writer, "BATCH_SIZE", h.SMALL_BATCH)
        db = h.seed_recorded_db()
        result = h.run_step(db)
        assert result.ok, result.summary
        return h.snapshot(db)
    finally:
        mp.undo()


def _websites(db: FakeDB) -> dict[int, str | None]:
    """Website per recorded (pre-existing) cafe id."""
    existing = {r["id"] for r in h.recorded_cafe_rows()}
    return {int(c["id"]): c.get("website") for c in db.rows("cafes") if c["id"] in existing}


# Synthetic records in the recorded shape, for focused cases.

_TEMPLATE: dict[str, Any] = {
    "brand": None,
    "phones": None,
    "websites": None,
    "taxonomy": {
        "primary": "coffee_shop",
        "hierarchy": ["food_and_drink", "non_alcoholic_beverage_venue", "coffee_shop"],
        "alternates": None,
    },
    "basic_category": "coffee_shop",
}


def _record(
    place_id: str,
    name: str,
    lat: float,
    lon: float,
    status: str | None = "open",
    confidence: float = 0.97,
    address: str = "200 E 10th St",
) -> dict[str, Any]:
    rec = copy.deepcopy(_TEMPLATE)
    rec.update(
        id=place_id,
        names={"primary": name},
        confidence=confidence,
        operating_status=status,
        latitude=lat,
        longitude=lon,
        addresses=[
            {
                "freeform": address,
                "locality": "New York",
                "postcode": "10003",
                "region": "US-NY",
                "country": "US",
            }
        ],
    )
    return rec


# ---------------------------------------------------------------------------
# Criterion 1: fills are retried after a whole-run fill failure
# ---------------------------------------------------------------------------


@pytest.mark.usefixtures("recorded")
def test_task43_criterion_1_next_run_fills_every_website_after_whole_run_fill_failure() -> None:
    clean = h.seed_recorded_db()
    assert h.run_step(clean).ok
    want = _websites(clean)
    assert sum(1 for w in want.values() if w), "the recorded input must fill some websites"

    db = h.seed_recorded_db()
    rule, hits = h.fail_stage("fills", "whole_run")
    db.fail_rules.append(rule)
    first = h.run_step(db)
    assert first.ok is False
    assert hits["failed"] > 0
    assert not any(_websites(db).values())

    db.fail_rules.clear()
    second = h.run_step(db)
    assert second.ok, second.summary
    missing = sorted(i for i, w in want.items() if w and _websites(db)[i] != w)
    assert missing == [], f"websites not filled on the retry run for cafe ids {missing}"


@pytest.mark.usefixtures("recorded")
def test_task43_criterion_1_fill_retry_never_overwrites_a_value() -> None:
    db = h.seed_recorded_db()
    rule, _ = h.fail_stage("fills", "whole_run")
    db.fail_rules.append(rule)
    h.run_step(db)
    db.fail_rules.clear()
    target = next(c for c in db.rows("cafes") if c["name"] == "ABRACO")
    target["website"] = "https://owner-set.example/"
    assert h.run_step(db).ok
    assert target["website"] == "https://owner-set.example/"


# ---------------------------------------------------------------------------
# Criterion 2: real candidates after a review outage
# ---------------------------------------------------------------------------


@pytest.mark.usefixtures("recorded")
def test_task43_criterion_2_review_outage_next_run_writes_real_candidate_ids(
    baseline_state: h.Snapshot,
) -> None:
    db = h.seed_recorded_db()
    rule, hits = h.fail_stage("reviews", "whole_run")
    db.fail_rules.append(rule)
    first = h.run_step(db)
    assert first.ok is False and hits["failed"] > 0
    assert db.rows("cafe_match_reviews") == []

    db.fail_rules.clear()
    second = h.run_step(db)
    assert second.ok, second.summary
    got = h.snapshot(db)
    assert got.healed_keys == frozenset(), (
        f"{len(got.healed_keys)} key(s) got {HEAL_RULE} though the plan can match them"
    )
    lost = sorted(
        k
        for k, cands in baseline_state.review_candidates.items()
        if not (cands - {None}) <= got.review_candidates.get(k, set())
    )
    assert lost == [], f"{len(lost)} key(s) lost their real candidate, e.g. {lost[:3]}"
    assert got.unreviewed_unlinked == frozenset()


def test_task43_criterion_2_unreviewed_key_that_comes_out_new_links_its_existing_row(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h.use_places(monkeypatch, [_record("ov-corner", "Corner Coffee", 40.7300, -73.9900)])
    db = FakeDB()
    db.seed(
        "cafe_sources",
        [
            {
                "id": 1,
                "source": "overture",
                "source_id": "ov-corner",
                "cafe_id": None,
                "name": "Corner Coffee",
                "confidence": 0.97,
                "raw": {},
            }
        ],
    )
    db.next_ids["cafe_sources"] = 2
    result = h.run_step(db)
    assert result.ok, result.summary
    cafes = [c for c in db.rows("cafes") if c["name"] == "Corner Coffee"]
    assert len(cafes) == 1, "the key re-matched as new must create its cafe"
    (row,) = [r for r in db.rows("cafe_sources") if r["source_id"] == "ov-corner"]
    assert row["cafe_id"] == cafes[0]["id"], "the existing unlinked row must be linked"
    assert [r for r in db.rows("cafe_match_reviews") if r["reasons"].get("rule") == HEAL_RULE] == []


def test_task43_criterion_2_unreviewed_key_matching_an_existing_cafe_gets_its_candidate(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h.use_places(
        monkeypatch, [_record("ov-abraco", "Abraco", 40.72726, -73.98641, address="81 E 7th St")]
    )
    db = FakeDB()
    db.seed(
        "cafes",
        [existing_cafe_row(41, "ABRACO", 40.72725795, -73.98640889, address="81 EAST 7 STREET")],
    )
    db.seed(
        "cafe_sources",
        [
            {
                "id": 1,
                "source": "overture",
                "source_id": "ov-abraco",
                "cafe_id": None,
                "name": "Abraco",
                "confidence": 0.97,
                "raw": {},
            }
        ],
    )
    db.next_ids["cafe_sources"] = 2
    result = h.run_step(db)
    assert result.ok, result.summary
    (row,) = [r for r in db.rows("cafe_sources") if r["source_id"] == "ov-abraco"]
    reviews = db.rows("cafe_match_reviews")
    # Re-matched: same name, same address, 0.3 m apart is an accept, so the existing
    # unlinked row is linked to cafe 41 and no review (healed or other) is queued.
    assert row["cafe_id"] == 41
    assert reviews == []
    assert result.data["stats"]["accept"] == 1
    assert result.data["unreviewed_healed"] == 0
    assert len(db.rows("cafes")) == 1


# ---------------------------------------------------------------------------
# Criterion 3: a second no-failure run adds nothing
# ---------------------------------------------------------------------------


@pytest.mark.usefixtures("recorded")
def test_task43_criterion_3_second_clean_run_adds_no_cafes_sources_or_reviews() -> None:
    db = h.seed_recorded_db()
    first = h.run_step(db)
    assert first.ok, first.summary
    before = h.row_counts(db)
    second = h.run_step(db)
    assert second.ok, second.summary
    assert h.row_counts(db) == before
    assert second.data["written"]["new_cafes"] == 0
    assert second.data["written"]["reviews"] == 0


def test_task43_criterion_3_closed_place_is_matched_against_the_plans_new_cafes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    records = [
        _record("ov-open", "Corner Coffee", 40.73000, -73.99000),
        _record("ov-closed", "Corner Coffee", 40.73001, -73.99001, "permanently_closed", 0.90),
    ]
    h.use_places(monkeypatch, records)
    db = FakeDB()
    first = h.run_step(db)
    assert first.ok, first.summary
    assert [c["name"] for c in db.rows("cafes")] == ["Corner Coffee"]
    before = h.row_counts(db)
    second = h.run_step(db)
    assert second.ok, second.summary
    assert h.row_counts(db) == before, "the closed twin must be settled in the first run"


# ---------------------------------------------------------------------------
# Criterion 4: partial-failure harness over every write stage
# ---------------------------------------------------------------------------


@pytest.mark.usefixtures("recorded")
def test_task43_criterion_4_harness_stages_cover_every_write_call() -> None:
    db = h.seed_recorded_db()
    assert h.run_step(db).ok
    db.fail_rules.clear()
    h.run_step(db)  # a re-run exercises the linked-refresh path too
    writes = [c for c in db.calls if c.method != "select"]
    unclassified = [(c.table, c.method, c.kwargs) for c in writes if len(h.stages_of(c)) != 1]
    assert unclassified == [], "every write must belong to exactly one harness stage"
    hit = {s for c in writes for s in h.stages_of(c)}
    required = {s.name for s in h.WRITE_STAGES if s.required}
    assert required <= hit, f"stages never exercised by the recorded input: {required - hit}"


@pytest.mark.usefixtures("recorded")
@pytest.mark.parametrize("mode", h.FAIL_MODES)
@pytest.mark.parametrize("stage", [s.name for s in h.WRITE_STAGES])
def test_task43_criterion_4_partial_failure_at_each_stage_converges(
    stage: str, mode: str, baseline_state: h.Snapshot
) -> None:
    db = h.seed_recorded_db()
    rule, hits = h.fail_stage(stage, mode)
    db.fail_rules.append(rule)
    first = h.run_step(db)
    if not h.STAGES_BY_NAME[stage].required and hits["seen"] == 0:
        pytest.skip(f"stage {stage} is not used by this implementation")
    assert hits["failed"] > 0, f"no {stage} write was attempted"
    assert first.ok is False, "an injected failure must be reported"

    db.fail_rules.clear()
    second = h.run_step(db)
    assert second.ok, second.summary
    problems = h.compare(h.snapshot(db), baseline_state)
    assert problems == [], f"{stage}/{mode}: " + " | ".join(problems)

    before = h.row_counts(db)
    third = h.run_step(db)
    assert third.ok, third.summary
    assert h.row_counts(db) == before, f"{stage}/{mode}: a converged run still adds rows"


class _BadInsertResponseDB(FakeDB):
    """Returns the first ``cafes`` insert's rows reversed, as a misbehaving server might."""

    bad_left = 1

    def do_insert(self, name: str, rows: Any) -> list[dict[str, Any]]:
        written = super().do_insert(name, rows)
        if name == "cafes" and self.bad_left and len(written) > 1:
            self.bad_left -= 1
            return list(reversed(written))
        return written


@pytest.mark.usefixtures("recorded")
def test_task43_criterion_4_unexpected_insert_response_converges(
    baseline_state: h.Snapshot,
) -> None:
    db = _BadInsertResponseDB()
    db.seed("cafes", h.recorded_cafe_rows())
    db.next_ids["cafes"] = 10000
    first = h.run_step(db)
    assert first.ok is False
    assert "cafes: UnexpectedInsertResponse" in first.data["errors"]
    second = h.run_step(db)
    assert second.ok, second.summary
    problems = h.compare(h.snapshot(db), baseline_state)
    assert problems == [], " | ".join(problems)
    before = h.row_counts(db)
    assert h.run_step(db).ok
    assert h.row_counts(db) == before
