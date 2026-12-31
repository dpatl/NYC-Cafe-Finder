"""The places load converges after partial failures (task 43; task 475).

Task 43 asked this of the old ``overture_refresh``, which planned and wrote the cafes itself.
Since task 475 the step only lands places, so the same guarantees are checked on
``overture_refresh`` followed by ``places_build``:

1. and 2. after a failed run, one clean run gives every website and every review with its real
   candidate, none lost and none a placeholder;
3. two clean runs give the same build, with no key reviewed twice against one cafe, and a
   closed place is settled against the cafes of its own build;
4. a failure at each write of the refresh (once, every other, all) converges to the state of a
   run without failures.

The build decides from the landed rows alone, so what an outage of the live tables does is
``places_publish``'s side: ``tests/test_task475_places_flow_postgres.py``. No network.
"""

from __future__ import annotations

import copy
from typing import Any

import pytest

from pipeline.places.writer import HEAL_RULE
from tests import refresh_harness as h
from tests.osm_support import block_network
from tests.task470_support import REQUESTS, Call, FakeClient, Memory, run_step
from tests.task475_support import (
    OVERTURE,
    Row,
    build_landed,
    cafes,
    dohmh_inputs,
    feed,
    landed,
    links,
    many,
    memory,
    recorded,
    refresh,
    reviews,
    same_build,
)

EXISTING = {cafe["id"] for cafe in h.recorded_cafe_rows()}


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _build(monkeypatch: pytest.MonkeyPatch, db: Memory) -> dict[str, list[Row]]:
    return build_landed(monkeypatch, (db, OVERTURE), **dohmh_inputs())


def _clean(monkeypatch: pytest.MonkeyPatch) -> dict[str, list[Row]]:
    """The build after one run without failures."""
    db = memory(OVERTURE)
    refresh(db, OVERTURE)
    return _build(monkeypatch, db)


# --- criteria 1 and 2: what a clean run makes of the recorded places ----------------------


def test_task43_criterion_1_and_2_a_clean_run_fills_and_reviews(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h.use_recorded_places(monkeypatch)
    shadow = _clean(monkeypatch)
    built = cafes(shadow)
    assert sum(1 for i in EXISTING if built[i]["website"]) > 5, "no website was filled"
    assert set(built) > EXISTING, "no new cafe"
    found = reviews(shadow)
    assert any(candidate in EXISTING for _, _, candidate in found), "no real candidate"
    assert all(r["reasons"].get("rule") != HEAL_RULE for r in shadow["places_build_reviews"])
    reviewed = {source_id for _, source_id, _ in found}
    unlinked = {k for k, cafe_id in links(shadow, "overture").items() if cafe_id is None}
    assert unlinked and unlinked <= reviewed, "an unlinked place without a review"


def test_task78_criterion_1_field_sources_name_the_refresh_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Every field a landed place supplies names its record and the run that fetched it."""
    h.use_recorded_places(monkeypatch)
    db = memory(OVERTURE)
    refresh(db, OVERTURE)
    shadow = _build(monkeypatch, db)
    (request,) = db.tables[REQUESTS]
    linked = links(shadow, "overture")
    rows = [r for r in shadow["places_build_field_sources"] if r["source"] == "overture"]
    assert rows
    for row in rows:
        assert row["harvest_request_id"] == request["id"]
        assert linked[row["source_record_id"]] == row["cafe_id"]
    supplied = {(r["cafe_id"], r["field"]): r["value"] for r in rows}
    for cafe_id, cafe in cafes(shadow).items():
        if cafe_id in EXISTING or cafe["source"] != "overture":
            continue
        for field in ("name", "address", "phone", "website", "opening_hours"):
            if cafe[field] is not None:
                assert supplied[cafe_id, field] == cafe[field]


# --- criterion 3: a second run adds nothing -----------------------------------------------


def test_task43_criterion_3_second_clean_run_builds_the_same(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h.use_recorded_places(monkeypatch)
    db = memory(OVERTURE)
    refresh(db, OVERTURE)
    first = _build(monkeypatch, db)
    refresh(db, OVERTURE)
    second = _build(monkeypatch, db)
    assert same_build(second) == same_build(first)
    assert max(reviews(second).values()) == 1, "a key is reviewed twice against one cafe"


def test_task43_criterion_3_closed_place_is_matched_against_the_builds_new_cafes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    (template,) = many(OVERTURE, 1)
    twin: dict[str, Any] = {**template, "names": {"primary": "Corner Coffee"}}
    closed = {**twin, "id": "t475-closed", "operating_status": "permanently_closed"}
    feed(monkeypatch, OVERTURE, [closed, {**twin, "confidence": 0.97}])
    db = memory(OVERTURE)
    refresh(db, OVERTURE)
    shadow = build_landed(monkeypatch, (db, OVERTURE))
    ((cafe_id, cafe),) = cafes(shadow).items()
    assert cafe["name"] == "Corner Coffee"
    assert links(shadow, "overture") == {twin["id"]: cafe_id, "t475-closed": cafe_id}
    assert not reviews(shadow)


# --- criterion 4: a failure at every write -------------------------------------------------


def _failing(table: str, mode: str) -> tuple[Any, list[int]]:
    """Fail the writes of ``table``: the first, every other one, or all."""
    seen = [0]

    def rule(call: Call) -> bool:
        if call.table != table:
            return False
        seen[0] += 1
        return mode == "all" or (seen[0] == 1 if mode == "once" else seen[0] % 2 == 1)

    return rule, seen


@pytest.mark.parametrize("mode", ["once", "every-other", "all"])
@pytest.mark.parametrize("table", [REQUESTS, OVERTURE.table])
def test_task43_criterion_4_a_failure_at_each_write_converges(
    monkeypatch: pytest.MonkeyPatch, table: str, mode: str
) -> None:
    # The recorded places and enough others for several batches.
    feed(monkeypatch, OVERTURE, [*recorded(OVERTURE), *many(OVERTURE, 700)])
    want = memory(OVERTURE)
    refresh(want, OVERTURE)

    db = memory(OVERTURE)
    rule, seen = _failing(table, mode)
    result = run_step(FakeClient(db, fail=rule), OVERTURE.step)
    assert seen[0] > 0, f"no write to {table}"
    assert result.ok is False, "an injected failure must be reported"
    half = copy.deepcopy(landed(db, OVERTURE))
    assert len(half) < len(landed(want, OVERTURE))

    refresh(db, OVERTURE)
    got, wanted = landed(db, OVERTURE), landed(want, OVERTURE)
    assert {k: (r["name"], r["raw"]) for k, r in got.items()} == {
        k: (r["name"], r["raw"]) for k, r in wanted.items()
    }
    assert {k: got[k]["first_seen_at"] for k in half} == {
        k: r["first_seen_at"] for k, r in half.items()
    }


def test_task43_criterion_4_the_build_after_a_failed_run_and_a_retry_is_the_clean_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h.use_recorded_places(monkeypatch)
    clean = _clean(monkeypatch)
    db = memory(OVERTURE)
    # Half the places landed, as a failed batch leaves them; the build of that half differs.
    refresh(db, OVERTURE)
    db.tables[OVERTURE.table] = db.tables[OVERTURE.table][::2]
    assert same_build(_build(monkeypatch, db)) != same_build(clean)
    refresh(db, OVERTURE)
    assert same_build(_build(monkeypatch, db)) == same_build(clean)
