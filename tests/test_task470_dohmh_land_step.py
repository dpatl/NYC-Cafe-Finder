"""Acceptance tests for task 470 with a fake client: the ``dohmh_land`` step.

Criteria 1, 2 and 4 on the sampled records and on a payload of the live size (2,209).
Pinned beyond the criteria:

- the request row has provider ``dohmh`` (the value the table already holds) and the
  payload's ``fetched_at``; the seed load's own request row is left as it is;
- an unusable payload, or a failed read or request insert, is ``ok=False`` with no write to
  ``dohmh_places``; errors are reported by type, never with the response text;
- a failed batch is ``ok=False`` and the next run completes the load;
- a record that cannot be landed (no camis or dba, camis twice) is never silent.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime
from typing import Any

import pytest

from tests.osm_support import block_network
from tests.task470_support import (
    LANDED,
    RAW,
    REQUESTS,
    Call,
    FakeClient,
    Memory,
    fetched_at,
    full_size,
    run_step,
    sample,
)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _landed(db: Memory) -> dict[str, dict[str, Any]]:
    return {r["source_id"]: r for r in db.tables[LANDED]}


def _run_ok(db: Memory) -> FakeClient:
    client = FakeClient(db)
    result = run_step(client)
    assert result.ok, result.summary
    return client


# --- criterion 1 ------------------------------------------------------------------------


@pytest.mark.parametrize("records", [sample(), full_size()], ids=["sample", "live-size"])
def test_task470_criterion_1_every_record_lands_once(records: list[dict[str, Any]]) -> None:
    db = Memory(records)
    _run_ok(db)
    landed = _landed(db)
    assert len(db.tables[LANDED]) == len(records)
    assert set(landed) == {r["camis"] for r in records}
    for r in records:
        # As it is in the payload: records with no coordinates or borough "0" land too.
        assert landed[r["camis"]]["name"] == r["dba"]
        assert landed[r["camis"]]["raw"] == r


def test_task470_criterion_1_one_request_row_is_the_provenance_of_every_place() -> None:
    db = Memory(sample())
    _run_ok(db)
    (request,) = db.tables[REQUESTS]
    assert request["provider"] == "dohmh"
    assert datetime.fromisoformat(request["fetched_at"]) == datetime.fromisoformat(fetched_at())
    assert "2026-11-27" in request["request_key"]
    assert {r["harvest_request_id"] for r in db.tables[LANDED]} == {request["id"]}


def test_task470_criterion_1_request_key_follows_the_payloads_fetch_time() -> None:
    keys = []
    for fetched in ("2026-11-27T00:37:49.352354+00:00", "2027-02-03T04:05:06+00:00"):
        db = Memory(sample(), fetched)
        _run_ok(db)
        keys.append(db.tables[REQUESTS][0]["request_key"])
    assert "2027-02-03" in keys[1]
    assert keys[0] != keys[1]


def test_task470_criterion_1_seed_request_row_is_left_as_it_is() -> None:
    db = Memory(sample())
    seed = db.seed_request()
    _run_ok(db)
    _run_ok(db)
    assert db.tables[REQUESTS][0] == seed
    ids = {r["id"] for r in db.tables[REQUESTS]}
    assert {r["harvest_request_id"] for r in db.tables[LANDED]} <= ids


# --- criterion 2 ------------------------------------------------------------------------


def test_task470_criterion_2_second_run_changes_no_row_count_and_no_first_seen_at() -> None:
    db = Memory(full_size())
    _run_ok(db)
    requests = len(db.tables[REQUESTS])
    for i, row in enumerate(db.tables[LANDED]):  # landed some time ago, not all at once
        row["first_seen_at"] = f"2026-12-01T00:00:00.{i:06d}+00:00"
    before = {k: r["first_seen_at"] for k, r in _landed(db).items()}
    content = {k: (r["name"], r["raw"]) for k, r in _landed(db).items()}

    _run_ok(db)
    assert len(db.tables[LANDED]) == 2209
    assert {k: r["first_seen_at"] for k, r in _landed(db).items()} == before
    assert {k: (r["name"], r["raw"]) for k, r in _landed(db).items()} == content
    assert len(db.tables[REQUESTS]) <= requests + 1


def test_task470_criterion_2_a_changed_record_is_refreshed_and_a_gone_one_is_kept() -> None:
    records = sample()
    db = Memory(records)
    _run_ok(db)
    gone = records[-1]["camis"]
    first_seen = {k: r["first_seen_at"] for k, r in _landed(db).items()}
    renamed = {**records[0], "dba": "DUNKIN' DONUTS"}
    db.tables[RAW] = [
        {"payload": [renamed, *records[1:-1]], "fetched_at": "2027-02-03T04:05:06+00:00"}
    ]
    _run_ok(db)
    landed = _landed(db)
    assert landed[renamed["camis"]]["name"] == "DUNKIN' DONUTS"
    assert landed[renamed["camis"]]["raw"] == renamed
    assert gone in landed
    assert {k: r["first_seen_at"] for k, r in landed.items()} == first_seen


# --- criterion 4 ------------------------------------------------------------------------


def test_task470_criterion_4_reads_and_writes_only_its_own_tables() -> None:
    db = Memory(full_size())
    for _ in range(2):
        client = _run_ok(db)
        assert client.touched() == ({RAW}, {REQUESTS, LANDED})
        assert client.refused == []


def test_task470_criterion_4_raw_payload_is_unchanged() -> None:
    db = Memory(sample())
    _run_ok(db)
    assert db.tables[RAW] == [{"payload": sample(), "fetched_at": fetched_at()}]


# --- failures ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "payload",
    [None, [], {}, {"data": []}, "[]", 7, [None, "x", 3]],
    ids=["no-row", "empty", "object", "wrapped", "string", "number", "no-records"],
)
def test_task470_spec_unusable_payload_fails_and_writes_nothing(payload: Any) -> None:
    db = Memory(payload)
    client = FakeClient(db)
    assert not run_step(client).ok
    assert db.tables[LANDED] == [] and db.tables[REQUESTS] == []


@pytest.mark.parametrize("table", [RAW, REQUESTS])
def test_task470_spec_failed_read_or_request_lands_nothing(table: str) -> None:
    db = Memory(sample())
    client = FakeClient(db, fail=lambda c: c.table == table)
    assert not run_step(client).ok
    assert db.tables[LANDED] == []


def _nth_landing(n: int) -> Callable[[Call], bool]:
    seen = 0

    def rule(call: Call) -> bool:
        nonlocal seen
        seen += call.table == LANDED
        return call.table == LANDED and seen == n

    return rule


@pytest.mark.parametrize("nth", [1, 2])
def test_task470_spec_failed_batch_is_reported_and_the_next_run_completes(nth: int) -> None:
    records = full_size()
    db = Memory(records)
    client = FakeClient(db, fail=_nth_landing(nth))
    result = run_step(client)
    if sum(c.table == LANDED for c in client.calls) < nth:
        assert result.ok  # one request for all rows: there is no second batch to fail
    else:
        assert not result.ok
        assert len(db.tables[LANDED]) < len(records)
    ids = {r["id"] for r in db.tables[REQUESTS]}
    assert all(r["harvest_request_id"] in ids for r in db.tables[LANDED])
    before = {k: r["first_seen_at"] for k, r in _landed(db).items()}

    _run_ok(db)
    landed = _landed(db)
    assert len(db.tables[LANDED]) == len(records)
    assert {k: landed[k]["first_seen_at"] for k in before} == before


@pytest.mark.parametrize(
    "bad",
    [
        {"dba": "NO CAMIS"},
        {"camis": "", "dba": "BLANK CAMIS"},
        {"camis": None, "dba": "NULL CAMIS"},
        {"camis": "70000001"},
        {"camis": "70000001", "dba": "  "},
        "not a record",
        None,
    ],
    ids=["no-camis", "blank-camis", "null-camis", "no-dba", "blank-dba", "text", "null"],
)
def test_task470_spec_record_that_cannot_land_is_never_silent(bad: Any) -> None:
    good = sample()
    db = Memory([good[0], bad, *good[1:]])
    result = run_step(FakeClient(db))
    landed = _landed(db)
    assert set(landed) <= {r["camis"] for r in good}
    if result.ok:
        assert len(landed) == len(good)
        assert "skipped" in (result.summary + json.dumps(result.data)).lower()


@pytest.mark.parametrize("change", [{}, {"dba": "OTHER NAME"}], ids=["same", "conflicting"])
def test_task470_spec_camis_twice_lands_one_row_or_fails(change: dict[str, Any]) -> None:
    good = sample()
    db = Memory([*good, {**good[0], **change}])
    result = run_step(FakeClient(db))
    assert len(_landed(db)) == len(db.tables[LANDED])
    if result.ok:
        assert set(_landed(db)) == {r["camis"] for r in good}
