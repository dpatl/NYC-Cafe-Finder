"""Acceptance tests for task 475: the two refresh steps only land what they fetched.

Criterion 1 (declared and real table use) is in ``tests/test_places_lineage.py``. What the old
one-step flow guaranteed after landing (links, new cafes, reviews, field sources, convergence)
is tested on ``places_build`` in ``tests/test_overture_refresh_convergence.py`` and on
``places_publish`` in ``tests/test_task475_places_flow_postgres.py``.

Interface pinned for the implementer, the same for ``overture_refresh`` (``overture_places``)
and ``osm_refresh`` (``osm_places``), and the one ``dohmh_land`` has:

- a run writes one new ``harvest_requests`` row (provider ``overture`` / ``overpass``) and
  upserts one row per valid candidate on ``source_id``: ``name`` and ``raw`` of the candidate
  (what ``places_build`` maps back), ``harvest_request_id`` of this run and ``last_seen_at``.
  ``first_seen_at`` is never sent. Nothing is read, nothing is deleted;
- valid: ``from_overture`` / ``from_osm`` gives a candidate that ``check_candidate`` accepts.
  A place outside NYC is valid; leaving it out is the build's decision;
- ``data`` holds ``landed``, ``skipped`` and ``harvest_request_id`` (Overture also
  ``release``). Errors are named by exception type only;
- the Overture step module keeps the names ``release_url`` and ``query_places``.
"""

from __future__ import annotations

import ast
import copy
import json
import math
from collections.abc import Callable, Iterator
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

from tests import refresh_harness as h
from tests.osm_support import block_network, no_sleep
from tests.places_build_step_support import load
from tests.task470_support import REQUESTS, SERVICE_KEY, Call, FakeClient, run_step
from tests.task475_support import (
    LONG_AGO,
    OSM,
    OVERTURE,
    SOURCES,
    Source,
    feed,
    key_of,
    landed,
    many,
    mapped,
    memory,
    record,
    recorded,
    refresh,
    seed_landed,
    serve,
    valid,
)

STEPS_DIR = Path(__file__).resolve().parent.parent / "pipeline" / "steps"
LIVE = {"cafes", "cafe_sources", "cafe_field_sources", "cafe_match_reviews"}

both = pytest.mark.parametrize("source", SOURCES, ids=lambda s: s.step)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)
    no_sleep(monkeypatch)
    monkeypatch.delenv("OVERTURE_RELEASE", raising=False)


# --- criterion 2: every valid candidate lands, and nothing else is touched ----------------


@both
def test_task475_criterion_2_every_valid_candidate_of_the_fixtures_lands(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    records = recorded(source)
    want = valid(source, records)
    assert len(want) == {"overture": 357, "osm": 4}[source.name]
    feed(monkeypatch, source, records)
    db = memory(source)
    result = refresh(db, source)
    rows = landed(db, source)
    assert set(rows) == set(want)
    for source_id, candidate in want.items():
        row = rows[source_id]
        assert row["name"] == candidate.name
        assert row["raw"] == candidate.raw
        assert mapped(source, row["raw"]) == candidate, "the build must read the same candidate"
    assert result.data["landed"] == len(want)
    assert result.data["skipped"] == len(records) - len(want)


@both
def test_task475_criterion_2_no_call_on_a_live_table(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    feed(monkeypatch, source, recorded(source))
    client = FakeClient(memory(source))
    result = run_step(client, source.step)
    reads, writes = client.touched()
    assert not (reads | writes) & LIVE
    assert (reads, writes) == (set(), {source.table, REQUESTS})
    assert client.refused == []
    assert result.ok, result.summary


@both
def test_task475_criterion_2_one_request_row_is_the_provenance_of_every_place(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    feed(monkeypatch, source, recorded(source))
    db = memory(source)
    result = refresh(db, source)
    (request,) = db.tables[REQUESTS]
    assert request["provider"] == source.provider
    assert request["request_key"] and request["fetched_at"]
    assert result.data["harvest_request_id"] == request["id"]
    assert {r["harvest_request_id"] for r in landed(db, source).values()} == {request["id"]}
    assert SERVICE_KEY not in json.dumps(db.tables)


@both
def test_task475_criterion_2_sweep_a_large_fetch_lands_whole(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    records = many(source, 2101)  # past one response (1000 rows) and any batch size
    feed(monkeypatch, source, records)
    db = memory(source)
    result = refresh(db, source)
    assert set(landed(db, source)) == {key_of(source, r) for r in records}
    assert result.data["landed"] == len(records)
    assert len(db.tables[REQUESTS]) == 1


NAMES = [
    "Café Crème",
    "Cafe\u0301 Combining",
    "Zero\u200bWidth\u2060 Joiner\u200d",
    "愿茶 ☕ 🍞",
    "\u202eRight To Left",
    'O\'Brien "Quoted" \\ Back\\slash',
    "  padded  ",
    "MiXeD cAsE",
    "ß",
    "null",
    "'; drop table cafes; --",
]


@both
def test_task475_criterion_2_adversarial_names_land_as_the_candidate_has_them(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    records = [record(source, i, name) for i, name in enumerate(NAMES)]
    feed(monkeypatch, source, records)
    db = memory(source)
    refresh(db, source)
    rows = landed(db, source)
    assert [rows[key_of(source, r)]["name"] for r in records] == [n.strip() for n in NAMES]
    for raw in records:
        assert rows[key_of(source, raw)]["raw"] == raw


@pytest.mark.parametrize(
    ("first", "second"),
    [("t475-a", "T475-A"), ("t475-a", "t475-a1"), ("Caf\u00e9", "Cafe\u0301")],
    ids=["case", "prefix", "normalisation"],
)
def test_task475_criterion_2_ids_are_compared_exactly(
    monkeypatch: pytest.MonkeyPatch, first: str, second: str
) -> None:
    feed(monkeypatch, OVERTURE, [record(OVERTURE, i, id=k) for i, k in enumerate((first, second))])
    db = memory(OVERTURE)
    refresh(db, OVERTURE)
    assert set(landed(db, OVERTURE)) == {first, second}


def test_task475_criterion_2_one_osm_number_of_each_type_is_three_places(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    kinds = ("node", "way", "relation")
    feed(monkeypatch, OSM, [record(OSM, 1, type=kind) for kind in kinds])
    db = memory(OSM)
    refresh(db, OSM)
    assert set(landed(db, OSM)) == {f"{kind}/475001" for kind in kinds}


def _invalid(source: Source) -> list[Any]:
    lat = "latitude" if source is OVERTURE else "lat"
    lon = "longitude" if source is OVERTURE else "lon"
    bad: list[Any] = [
        record(source, i, name)
        for i, name in enumerate(
            [None, "", " \t\n", 7, ["x"], "nul \x00 inside", "lone \ud800 surrogate"], start=100
        )
    ]
    bad += [
        record(source, i, **{key: value})
        for i, (key, value) in enumerate(
            [
                (lat, None),
                (lat, "40.7"),
                (lat, True),
                (lat, math.nan),
                (lat, 90.0001),
                (lon, -180.0001),
                ("id", None),
            ],
            start=200,
        )
    ]
    # Valid but for one value deep inside ``raw``, which jsonb cannot hold.
    deep = record(source, 300)
    deep["taxonomy" if source is OVERTURE else "tags"]["note"] = "nul \x00"
    return [*bad, deep, "not a record", None, []]


@both
def test_task475_criterion_2_invalid_records_are_counted_and_never_stop_the_rest(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    bad = _invalid(source)
    assert valid(source, bad) == {}
    good = [record(source, i) for i in range(3)]
    mixed = [good[0], *bad[:8], good[1], *bad[8:], good[2]]
    feed(monkeypatch, source, mixed)
    db = memory(source)
    result = refresh(db, source)
    assert set(landed(db, source)) == {key_of(source, r) for r in good}
    assert (result.data["landed"], result.data["skipped"]) == (len(good), len(bad))


@both
@pytest.mark.parametrize("edge", [90.0, -90.0])
def test_task475_criterion_2_a_coordinate_on_the_limit_is_valid(
    monkeypatch: pytest.MonkeyPatch, source: Source, edge: float
) -> None:
    key = "latitude" if source is OVERTURE else "lat"
    feed(monkeypatch, source, [record(source, 1, **{key: edge})])
    db = memory(source)
    refresh(db, source)
    assert len(landed(db, source)) == 1


@both
def test_task475_criterion_2_a_place_outside_nyc_lands(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    hoboken = {"overture": {"latitude": 40.744, "longitude": -74.03}, "osm": {}}[source.name]
    raw = record(source, 1, **hoboken) if hoboken else recorded(OSM)[3]
    candidate = mapped(source, raw)
    assert candidate is not None
    feed(monkeypatch, source, [raw])
    db = memory(source)
    refresh(db, source)
    assert set(landed(db, source)) == {candidate.source_id}


@both
def test_task475_criterion_2_a_repeated_record_lands_once(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    """One upsert naming a key twice fails in Postgres (and in the fake)."""
    records = [record(source, i) for i in (1, 2, 1)]
    feed(monkeypatch, source, records)
    db = memory(source)
    refresh(db, source)
    assert set(landed(db, source)) == {key_of(source, r) for r in records}


@both
def test_task475_criterion_2_two_records_with_one_id_land_one_or_fail(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    names = ["First Name", "Second Name"]
    feed(monkeypatch, source, [record(source, 1, n) for n in names] + [record(source, 2)])
    db = memory(source)
    result = run_step(FakeClient(db), source.step)
    rows = landed(db, source)
    if result.ok:
        assert set(rows) == {key_of(source, record(source, i)) for i in (1, 2)}
        row = rows[key_of(source, record(source, 1))]
        assert row["name"] in names
        candidate = mapped(source, row["raw"])
        assert candidate is not None and candidate.name == row["name"], "name and raw of one record"
    else:
        assert rows == {}


# --- criterion 3: running twice -----------------------------------------------------------


@both
def test_task475_criterion_3_second_run_keeps_the_rows_and_first_seen_at(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    feed(monkeypatch, source, recorded(source))
    db = memory(source)
    refresh(db, source)
    first = copy.deepcopy(landed(db, source))
    refresh(db, source)
    second = landed(db, source)
    assert set(second) == set(first)
    for source_id, row in second.items():
        for column in ("name", "raw", "first_seen_at"):
            assert row[column] == first[source_id][column]
        assert datetime.fromisoformat(row["last_seen_at"]) >= datetime.fromisoformat(
            first[source_id]["last_seen_at"]
        )
    requests = [r["id"] for r in db.tables[REQUESTS]]
    assert len(requests) == 2, "each fetch is a request of its own"
    assert {r["harvest_request_id"] for r in second.values()} == {requests[1]}


@both
def test_task475_criterion_3_a_changed_place_is_refreshed_and_a_gone_one_is_kept(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    changed, gone, new = (record(source, i, "Old Name") for i in range(3))
    db = memory(source)
    seed_landed(db, source, [changed, gone])
    before = copy.deepcopy(landed(db, source))
    update = record(source, 0, "New Name")
    feed(monkeypatch, source, [update, new])
    refresh(db, source)
    rows = landed(db, source)
    assert set(rows) == {key_of(source, r) for r in (changed, gone, new)}
    row = rows[key_of(source, changed)]
    assert (row["name"], row["raw"]) == ("New Name", update)
    assert row["first_seen_at"] == LONG_AGO
    assert datetime.fromisoformat(row["last_seen_at"]) > datetime.fromisoformat(LONG_AGO)
    assert row["harvest_request_id"] != 113
    assert rows[key_of(source, gone)] == before[key_of(source, gone)]


def test_task475_criterion_3_first_seen_at_is_never_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    for source in SOURCES:
        feed(monkeypatch, source, recorded(source))
        client = FakeClient(memory(source))
        run_step(client, source.step)
        sent = [r for c in client.calls if c.table == source.table for r in c.rows]
        assert sent
        assert not any("first_seen_at" in r for r in sent)
        assert all(r.get("last_seen_at") for r in sent), "a conflict does not set the default"


# --- criterion 4: failures ----------------------------------------------------------------

BODY = "secret-response-text"


def _overture_fails(monkeypatch: pytest.MonkeyPatch, after: int) -> None:
    h.use_recorded_places(monkeypatch)

    def query(*_: Any) -> Iterator[dict[str, Any]]:
        yield from h.recorded_places()[:after]
        raise OSError(BODY)

    monkeypatch.setattr(f"{h.STEP_MODULE}.query_places", query)


def _bad_responses() -> dict[str, list[tuple[int, bytes]]]:
    body = BODY.encode()
    whole = load("osm_overpass.json")
    timed_out = {**whole, "remark": f"runtime error: Query timed out {BODY}"}
    return {
        "429-twice": [(429, body), (429, body)],
        "504-twice": [(504, body), (504, body)],
        "500": [(500, body)],
        "not-json": [(200, body)],
        "cut-off": [(200, json.dumps(whole).encode()[:-20])],
        "a-list": [(200, b"[]")],
        "no-elements": [(200, b'{"note": "secret-response-text"}')],
        "elements-not-a-list": [(200, b'{"elements": {"a": "secret-response-text"}}')],
        "runtime-error": [(200, json.dumps(timed_out).encode())],
    }


def _assert_fetch_failed(source: Source) -> None:
    db = memory(source)
    seed_landed(db, source, [record(source, 1)])
    before = copy.deepcopy(db.tables)
    client = FakeClient(db)
    result = run_step(client, source.step)
    assert result.ok is False
    assert client.calls == [], "a failed fetch reads and writes nothing"
    assert db.tables == before
    assert BODY not in result.summary + json.dumps(result.data)


@pytest.mark.parametrize("after", [0, 1, 346], ids=["at-once", "after-one", "after-the-last"])
def test_task475_criterion_4_failed_overture_read_writes_nothing(
    monkeypatch: pytest.MonkeyPatch, after: int
) -> None:
    _overture_fails(monkeypatch, after)
    _assert_fetch_failed(OVERTURE)


@pytest.mark.parametrize("case", list(_bad_responses()))
def test_task475_criterion_4_failed_overpass_fetch_writes_nothing(
    monkeypatch: pytest.MonkeyPatch, case: str
) -> None:
    serve(monkeypatch, _bad_responses()[case])
    _assert_fetch_failed(OSM)


@both
def test_task475_criterion_4_an_empty_fetch_leaves_the_landed_rows(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    """Whether an empty answer is ok or not is open; it never empties the table."""
    feed(monkeypatch, source, [])
    db = memory(source)
    seed_landed(db, source, [record(source, 1)])
    before = copy.deepcopy(landed(db, source))
    run_step(FakeClient(db), source.step)
    assert landed(db, source) == before


@both
def test_task475_spec_failed_request_row_lands_nothing(
    monkeypatch: pytest.MonkeyPatch, source: Source
) -> None:
    feed(monkeypatch, source, recorded(source))
    db = memory(source)
    result = run_step(FakeClient(db, fail=lambda c: c.table == REQUESTS), source.step)
    assert not result.ok
    assert "ApiError" in result.summary + json.dumps(result.data)
    assert landed(db, source) == {}


@both
@pytest.mark.parametrize("answer", [[], [{}], [{"id": None}], [{"id": True}], [{"id": "7"}]])
def test_task475_spec_request_without_an_id_lands_nothing(
    monkeypatch: pytest.MonkeyPatch, source: Source, answer: list[dict[str, Any]]
) -> None:
    feed(monkeypatch, source, recorded(source))
    db = memory(source)

    def backend(call: Call) -> list[dict[str, Any]]:
        return answer if call.table == REQUESTS else db(call)

    assert not run_step(FakeClient(backend), source.step).ok
    assert landed(db, source) == {}


def _nth_landing(source: Source, n: int) -> Callable[[Call], bool]:
    seen = 0

    def rule(call: Call) -> bool:
        nonlocal seen
        seen += call.table == source.table
        return call.table == source.table and seen == n

    return rule


@both
@pytest.mark.parametrize("nth", [1, 2])
def test_task475_spec_failed_batch_is_reported_and_the_next_run_completes(
    monkeypatch: pytest.MonkeyPatch, source: Source, nth: int
) -> None:
    records = many(source, 1201)
    feed(monkeypatch, source, records)
    db = memory(source)
    client = FakeClient(db, fail=_nth_landing(source, nth))
    result = run_step(client, source.step)
    if sum(c.table == source.table for c in client.calls) < nth:
        assert result.ok  # one request for all rows: there is no second batch to fail
        assert len(landed(db, source)) == len(records)
    else:
        assert not result.ok
        assert "ApiError" in result.summary + json.dumps(result.data)
        assert len(landed(db, source)) < len(records)
    before = {k: r["first_seen_at"] for k, r in landed(db, source).items()}

    refresh(db, source)
    rows = landed(db, source)
    assert set(rows) == {key_of(source, r) for r in records}
    assert {k: rows[k]["first_seen_at"] for k in before} == before


# --- criterion 5: the read-then-write path is gone ----------------------------------------

GONE = {"apply_plan", "heal_unreviewed", "heal_field_sources"}


def _names(source: str) -> set[str]:
    """Every name the code uses: called, imported, defined or passed on, aliased or not."""
    found: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Name):
            found.add(node.id)
        elif isinstance(node, ast.Attribute):
            found.add(node.attr)
        elif isinstance(node, ast.alias):
            found |= {node.name.rpartition(".")[2], node.asname or ""}
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            found.add(node.name)
    return found


def _uses(source: str, names: set[str]) -> set[str]:
    return {used for used in _names(source) if used.lstrip("_") in names}


def _step_files() -> list[Path]:
    files = sorted(STEPS_DIR.rglob("*.py"))
    assert {"overture_refresh.py", "osm_refresh.py", "places_build.py"} <= {f.name for f in files}
    return files


def test_task475_criterion_5_no_step_uses_the_old_write_path() -> None:
    found = {f.name: _uses(f.read_text(encoding="utf-8"), GONE) for f in _step_files()}
    assert {name: used for name, used in found.items() if used} == {}


def test_task475_criterion_5_the_refreshes_plan_nothing() -> None:
    planning = GONE | {"build_plan", "field_source_rows", "record_field_sources", "fetch_all"}
    for source in SOURCES:
        text = (STEPS_DIR / f"{source.step}.py").read_text(encoding="utf-8")
        assert _uses(text, planning) == set(), source.step


@pytest.mark.parametrize(
    "code",
    [
        "from pipeline.places.writer import apply_plan as write\nwrite(1)",
        "from pipeline.places import writer\nwriter.apply_plan(1)",
        "def _heal_unreviewed(): ...",
        "run = [heal_field_sources]",
    ],
)
def test_task475_criterion_5_the_check_sees_every_kind_of_use(code: str) -> None:
    assert _uses(code, GONE)
    assert not _uses('"""apply_plan is gone."""  # heal_unreviewed', GONE)


def test_task475_spec_no_shared_helper_is_left_without_a_caller() -> None:
    helpers = STEPS_DIR / "_places_refresh.py"
    if not helpers.exists():
        return
    tree = ast.parse(helpers.read_text(encoding="utf-8"))
    public = {n.name for n in tree.body if isinstance(n, ast.FunctionDef) and n.name[0] != "_"}
    used = {
        a.name
        for f in _step_files()
        for n in ast.walk(ast.parse(f.read_text(encoding="utf-8")))
        if isinstance(n, ast.ImportFrom) and n.module == "pipeline.steps._places_refresh"
        for a in n.names
    }
    assert public <= used, f"no step uses {sorted(public - used)}"
