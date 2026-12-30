"""Acceptance tests for task 471 on a real Postgres: the committed load file is executed.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase. The
harness is task 275's Supabase-like schema plus the task 467 migration. The shape of the file
and of the manifest is pinned in ``tests/test_task471_load_files.py``.

Seed (``_seed``): 183 live DOHMH records, 346 recorded Overture records (a third of them made
cafes of their own, some linked to a DOHMH cafe, the rest unlinked), the odd live rows of tasks
467 and 471 (longest, shortest, non-ASCII, mis-encoded, trimmed and duplicate names, three
keys on one cafe), and invented rows: an OSM link, one source id used by two sources, empty and
non-object ``raw``, and ``raw`` naming a known, an unknown and a null release.
"""

from __future__ import annotations

import importlib
import json
from typing import Any

import pytest

from tests import places_build_step_support as build_support
from tests.refresh_harness import recorded_places
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    _in_schema,
    _scalar,
    built,
    migrated,
)
from tests.test_task467_places_build_tables_postgres import LIVE, _insert, _migration
from tests.test_task469_places_build_step import _ok as run_build
from tests.test_task471_load_files import LIVE_CHECK, TARGETS, load_sql, manifest

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

Db = tuple[Any, str]
RELEASE = "2026-11-18.0"  # harvest_requests 114, the only live Overture request
# Everything the load must leave alone: the four live tables and the other places tables.
UNTOUCHED = (
    "cafes",
    "cafe_sources",
    "cafe_field_sources",
    "cafe_match_reviews",
    "harvest_requests",
    "dohmh_places",
    "osm_places",
    "match_decisions",
    "places_build_cafes",
    "places_build_sources",
)
FETCHED = (
    "2026-11-29T02:05:55.53579+00:00",
    "2026-11-29T02:06:01.341682+00:00",
    "2026-11-29T02:12:15.266855+00:00",
)
ADVERSARIAL: list[dict[str, Any]] = [
    # One source id under two sources, on two cafes.
    {"source": "dohmh", "source_id": "50012345", "cafe_id": 6001, "name": "TWIN", "raw": {}},
    {"source": "overture", "source_id": "50012345", "cafe_id": 6002, "name": "Twin", "raw": {}},
    {"source": "osm", "source_id": "node/1", "cafe_id": 6003, "name": "Osm Cafe", "raw": {}},
    {"source": "osm", "source_id": "way/2", "cafe_id": None, "name": "Osm Other", "raw": {}},
    {"source": "dohmh", "source_id": "50099999", "cafe_id": None, "name": "UNLINKED", "raw": {}},
    {"source": "overture", "source_id": "raw-list", "cafe_id": None, "name": "x", "raw": []},
    {"source": "overture", "source_id": "blank", "cafe_id": None, "name": " ", "raw": {}},
    {
        "source": "overture",
        "source_id": "O'Brien; -- \\ 100%",
        "cafe_id": None,
        "name": "O'Brien's \"Café\" ☕ 100% \\",
        "raw": {"id": "x", "names": {"primary": "O'Brien's \"Café\" ☕"}},
    },
    {
        "source": "overture",
        "source_id": "known-release",
        "cafe_id": 6004,
        "name": "Known",
        "raw": {"release": RELEASE},
    },
    {
        "source": "overture",
        "source_id": "unknown-release",
        "cafe_id": 6005,
        "name": "Unknown",
        "raw": {"release": "2025-01-22.0"},
    },
    {
        "source": "overture",
        "source_id": "null-release",
        "cafe_id": 6006,
        "name": "Null",
        "raw": {"release": None},
    },
]


# --- seed -------------------------------------------------------------------------------


def _source_rows() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    dohmh = build_support.dohmh_live()
    for raw, live in dohmh:
        row = {"source": "dohmh", "source_id": raw["camis"], "cafe_id": live["id"]}
        rows.append({**row, "name": live["name"], "raw": {}})
    for i, raw in enumerate(recorded_places()):
        cafe_id = None
        if i % 3 == 0:
            cafe_id = 5000 + i
        elif i % 3 == 1 and i < 150:
            cafe_id = dohmh[i % 50][1]["id"]  # so a cafe may have several Overture keys
        row = {"source": "overture", "source_id": raw["id"], "cafe_id": cafe_id}
        rows.append({**row, "name": raw["names"]["primary"].strip(), "raw": raw})
    for source in LIVE["sources"]:
        raw = {"id": source["source_id"], "names": {"primary": source["name"]}}
        if source["cafe_id"] == 3474:
            raw = LIVE["raw"]["overture"]
        rows.append({**source, "raw": raw if source["source"] == "overture" else {}})
    odd = build_support.load("task471", "live_overture_rows_2026-12-30.json")["rows"]
    for r in odd:
        raw = {"id": r["source_id"], "names": {"primary": r["primary"]}}
        row = {"source": "overture", "source_id": r["source_id"], "cafe_id": r["cafe_id"]}
        rows.append({**row, "name": r["name"], "raw": raw})
    rows += ADVERSARIAL
    unique = {(r["source"], r["source_id"]): r for r in rows}
    return [{**r, "fetched_at": FETCHED[i % 3]} for i, r in enumerate(unique.values())]


def _request(conn: Any, key: str, provider: str, params: dict[str, Any], fetched: str) -> int:
    row = {"request_key": key, "provider": provider, "query_or_params": params}
    _insert(conn, "harvest_requests", {**row, "fetched_at": fetched})
    return int(_scalar(conn, "select id from harvest_requests where request_key = %s", (key,)))


def _seed(conn: Any) -> None:
    conn.execute("alter table cafes alter column id set generated by default")
    conn.execute("delete from cafes")  # the harness's own cafe, which has no source
    # Decoys on both sides of the real request: no release, another provider, a later release.
    _request(conn, "t471:none", "overture", {}, "2026-11-28T00:00:00Z")
    _request(conn, "t471:osm", "overpass", {"release": RELEASE}, FETCHED[0])
    _request(conn, "t471:overture", "overture", {"release": RELEASE, "bbox": "NYC"}, FETCHED[0])
    _request(conn, "t471:osm2", "overpass", {"release": RELEASE}, FETCHED[2])
    _request(conn, "t471:later", "overture", {"release": "2026-12-16.0"}, "2026-12-20T00:00:00Z")
    _request(conn, "t471:dohmh", "dohmh", {"rows": 2209}, "2026-11-27T00:37:49Z")

    rows = _source_rows()
    cafes: dict[int, dict[str, Any]] = {}
    for r in rows:
        if r["cafe_id"] is not None:
            cafes.setdefault(r["cafe_id"], {"id": r["cafe_id"], "name": r["name"], "chain": "X"})
    cafes[3474]["name"] = "Caonabo Café"
    for cafe in cafes.values():
        _insert(conn, "cafes", cafe)
    for r in rows:
        _insert(conn, "cafe_sources", {**r, "raw": json.dumps(r["raw"])})
    recorded = {"cafe_id": 3474, "field": "name", "value": "Caonabo CafÃ©", "source": "overture"}
    for r in [recorded, *(r for r in LIVE["field_sources"] if r["cafe_id"] in cafes)]:
        _insert(conn, "cafe_field_sources", r, "on conflict do nothing")
    keys = {(r["source"], r["source_id"]) for r in rows}
    for r in LIVE["reviews"]:
        if (r["source"], r["source_id"]) in keys and r["candidate_cafe_id"] in {None, *cafes}:
            _insert(conn, "cafe_match_reviews", r)
    assert _scalar(conn, "select count(*) from cafe_match_reviews") > 0
    for raw, _ in build_support.dohmh_live():
        row = {"source_id": raw["camis"], "name": raw["dba"], "raw": json.dumps(raw)}
        _insert(conn, "dohmh_places", row)


@pytest.fixture()
def db(migrated: Db) -> Db:  # noqa: F811
    conn, schema = migrated
    conn.execute(_migration(schema))
    _seed(conn)
    return conn, schema


def _load(db: Db) -> list[str]:
    """Run the file in one call, as ``execute_sql`` does; the insert command tags."""
    conn, schema = db
    cur = conn.execute(_in_schema(load_sql(), schema))
    tags = [cur.statusmessage]
    while cur.nextset():
        tags.append(cur.statusmessage)
    return [t for t in tags if t and t.startswith("INSERT")]


def _state(conn: Any, tables: tuple[str, ...]) -> dict[str, list[Any]]:
    """Every row whole, ``xmin`` included, so a rewrite with equal values shows too."""
    return {
        t: conn.execute(f"select t.xmin::text, to_jsonb(t) from {t} t order by 2").fetchall()
        for t in tables
    }


def _count(conn: Any, what: str) -> int:
    return int(_scalar(conn, f"select count(*) from {what}"))


# --- criterion 1: landed records and pins -------------------------------------------------


def test_task471_criterion_1_every_overture_row_is_landed_as_stored(db: Db) -> None:
    conn, _ = db
    _load(db)
    assert _count(conn, "overture_places") == _count(conn, "cafe_sources where source='overture'")
    landed = "select source_id, name, raw, first_seen_at, last_seen_at from overture_places"
    stored = (
        "select source_id, name, raw, fetched_at, fetched_at from cafe_sources"
        " where source = 'overture'"
    )
    assert conn.execute(f"({stored}) except ({landed})").fetchall() == []
    # Explicitly: the trimmed name with the raw text untouched, and no repair of a name.
    sql = "select name, raw->'names'->>'primary' from overture_places where source_id = %s"
    perk_up = conn.execute(sql, ("34ed0225-b551-46a8-914d-504cce9fa4a1",)).fetchone()
    assert perk_up == ("Perk Up Coffeehouse", "Perk Up Coffeehouse ")
    caonabo = conn.execute(sql, ("880dcd91-b06e-419c-916b-caab12b38b9a",)).fetchone()
    assert caonabo == ("Caonabo CafÃ©", "Caonabo CafÃ©")


def test_task471_criterion_1_identity_equals_the_live_links(db: Db) -> None:
    conn, _ = db
    _load(db)
    links = conn.execute(
        "select source, source_id, cafe_id from cafe_sources where cafe_id is not null order by 1,2"
    ).fetchall()
    pins = conn.execute("select source, source_id, cafe_id from cafe_identity order by 1, 2")
    assert pins.fetchall() == links
    assert {source for source, _, _ in links} == {"dohmh", "overture", "osm"}
    who = conn.execute("select distinct pinned_by, pinned_at is null from cafe_identity")
    assert who.fetchall() == [("backfill", False)]


def test_task471_criterion_1_harvest_request_matches_the_release_or_is_null(db: Db) -> None:
    conn, _ = db
    _load(db)
    rows = conn.execute(
        "select p.source_id, h.request_key from overture_places p"
        " left join harvest_requests h on h.id = p.harvest_request_id"
    ).fetchall()
    found = dict(rows)
    assert found.pop("known-release") == "t471:overture"
    assert found.pop("unknown-release") is None
    assert set(found.values()) <= {None, "t471:overture"}
    # The rows as stored live name no release: all null, or all on the real request.
    invented = {r["source_id"] for r in ADVERSARIAL}
    as_live = {key for source_id, key in found.items() if source_id not in invented}
    assert len(as_live) == 1
    counted = manifest()["overture_harvest_requests"]
    unmatched = 8107 if as_live == {None} else 0
    assert counted == {"matched": 8107 - unmatched, "unmatched": unmatched}


def test_task471_criterion_1_two_requests_of_one_release_do_not_break_the_load(db: Db) -> None:
    conn, _ = db
    _request(conn, "t471:again", "overture", {"release": RELEASE}, FETCHED[2])
    _load(db)
    assert _count(conn, "overture_places") == _count(conn, "cafe_sources where source='overture'")
    key = _scalar(
        conn,
        "select h.request_key from overture_places p join harvest_requests h"
        " on h.id = p.harvest_request_id where p.source_id = 'known-release'",
    )
    assert key in ("t471:overture", "t471:again")


# --- criteria 2 and 3 ---------------------------------------------------------------------


def test_task471_criterion_2_every_cafe_is_pinned(db: Db) -> None:
    conn, _ = db
    _load(db)
    missing = "cafes c where not exists (select 1 from cafe_identity i where i.cafe_id = c.id)"
    assert _count(conn, missing) == 0
    assert _count(conn, "cafe_identity where cafe_id = 198") == 3


def test_task471_criterion_3_overrides_are_the_manifest_ones(db: Db) -> None:
    conn, _ = db
    listed = manifest()["overrides"]
    for o in listed:
        blank = {"id": o["cafe_id"], "name": f"cafe {o['cafe_id']}"}
        _insert(conn, "cafes", blank, "on conflict do nothing")
        column = _scalar(
            conn,
            "select format_type(atttypid, atttypmod) from pg_attribute"
            " where attrelid = 'cafes'::regclass and attname = %s",
            (o["field"],),
        )
        conn.execute(
            f"update cafes set {o['field']} = %s::text::{column} where id = %s",
            (o["value"], o["cafe_id"]),
        )
    _load(db)
    stored = conn.execute("select cafe_id, field, value, reason from cafe_overrides").fetchall()
    assert sorted(stored) == sorted(
        (o["cafe_id"], o["field"], o["value"], o["reason"]) for o in listed
    )
    name = _scalar(conn, "select value from cafe_overrides where cafe_id=3474 and field='name'")
    assert name == _scalar(conn, "select name from cafes where id = 3474") == "Caonabo Café"


@pytest.mark.parametrize("name", ["Caonabo Coffee & Café", None])
def test_task471_criterion_3_override_never_differs_from_the_live_name(
    db: Db, name: str | None
) -> None:
    """The cafe was renamed, or is absent (None): no stale and no null name override."""
    conn, _ = db
    if name is None:
        conn.execute("delete from cafe_field_sources where cafe_id = 3474")
        conn.execute("delete from cafe_match_reviews where candidate_cafe_id = 3474")
        conn.execute("delete from cafe_sources where cafe_id = 3474")
        conn.execute("delete from cafes where id = 3474")
    else:
        conn.execute("update cafes set name = %s where id = 3474", (name,))
    _load(db)
    rows = conn.execute(
        "select value from cafe_overrides where cafe_id = 3474 and field = 'name'"
    ).fetchall()
    assert (None,) not in rows
    if name is not None:
        assert rows in ([], [(name,)])


# --- criterion 4: re-runs, rows already there, failures -------------------------------------


def test_task471_criterion_4_second_run_inserts_nothing(db: Db) -> None:
    conn, _ = db
    _load(db)
    first = _state(conn, TARGETS)
    assert all(first.values())
    assert set(_load(db)) <= {"INSERT 0 0"}
    assert _state(conn, TARGETS) == first


def test_task471_criterion_4_rows_already_there_are_kept(db: Db) -> None:
    """A newer landing, two pins made by hand (one for a key with no source row) and an
    owner's override all win over the backfill; everything else is still loaded."""
    conn, _ = db
    key = recorded_places()[0]["id"]
    _insert(conn, "overture_places", {"source_id": key, "name": "Newer", "raw": {"v": 2}})
    pin = {"cafe_id": 161, "pinned_by": "owner"}
    _insert(conn, "cafe_identity", {"source": "overture", "source_id": key, **pin})
    _insert(conn, "cafe_identity", {"source": "osm", "source_id": "node/hand", **pin})
    override = {"cafe_id": 3474, "field": "name", "value": "Caonabo", "reason": "owner"}
    _insert(conn, "cafe_overrides", override)
    before = _state(conn, TARGETS)
    _load(db)
    after = _state(conn, TARGETS)
    for table in TARGETS:
        assert all(row in after[table] for row in before[table]), table
    assert _count(conn, "overture_places") == _count(conn, "cafe_sources where source='overture'")
    links = _count(conn, "cafe_sources where cafe_id is not null")
    assert _count(conn, "cafe_identity") == links + 1


def test_task471_criterion_4_a_rerun_fills_only_what_is_missing(db: Db) -> None:
    conn, _ = db
    _load(db)
    want = {t: [row for _, row in rows] for t, rows in _state(conn, TARGETS).items()}
    conn.execute("delete from overture_places where source_id < '8'")
    conn.execute("delete from cafe_identity where source = 'dohmh'")
    conn.execute("delete from cafe_overrides")
    kept = _state(conn, TARGETS)
    _load(db)
    after = _state(conn, TARGETS)
    assert all(row in after[t] for t in TARGETS for row in kept[t])
    volatile = {"pinned_at", "created_at"}
    for table in TARGETS:
        got = [{k: v for k, v in row.items() if k not in volatile} for _, row in after[table]]
        expected = [{k: v for k, v in row.items() if k not in volatile} for row in want[table]]
        assert sorted(map(json.dumps, got)) == sorted(map(json.dumps, expected)), table


@pytest.mark.parametrize("table", TARGETS)
def test_task471_a_failure_part_way_writes_nothing(db: Db, table: str) -> None:
    conn, _ = db
    psycopg = importlib.import_module("psycopg")
    sql = load_sql()
    assert sql
    before = _state(conn, UNTOUCHED)
    conn.execute(
        "create function t471_fail() returns trigger language plpgsql as"
        " $$ begin raise exception 't471 stop'; end $$"
    )
    conn.execute(
        f"create trigger t471 after insert on {table} for each row execute function t471_fail()"
    )
    with pytest.raises(psycopg.Error, match="t471 stop"):
        _load(db)
    conn.execute("rollback")  # ends the block if the file opened one; else only a warning
    assert {t: _count(conn, t) for t in TARGETS} == dict.fromkeys(TARGETS, 0)
    assert _state(conn, UNTOUCHED) == before


def test_task471_a_source_row_without_a_name_is_all_or_nothing(db: Db) -> None:
    """``cafe_sources.name`` is nullable, ``overture_places.name`` is not (no live row is
    null today): the load either skips that record or fails and writes nothing."""
    conn, _ = db
    psycopg = importlib.import_module("psycopg")
    assert load_sql()
    _insert(conn, "cafe_sources", {"source": "overture", "source_id": "no-name"})
    try:
        _load(db)
    except psycopg.Error:
        conn.execute("rollback")
        assert {t: _count(conn, t) for t in TARGETS} == dict.fromkeys(TARGETS, 0)
    else:
        named = _count(conn, "cafe_sources where source = 'overture' and name is not null")
        assert _count(conn, "overture_places where source_id <> 'no-name'") == named


# --- criterion 5: nothing else changes ------------------------------------------------------


def test_task471_criterion_5_live_tables_are_untouched(db: Db) -> None:
    conn, _ = db
    before = _state(conn, UNTOUCHED)
    assert all(before[t] for t in UNTOUCHED[:4])
    _load(db)
    _load(db)
    assert _state(conn, UNTOUCHED) == before
    # In particular no decision is made up from pending reviews, and no OSM record is landed.
    assert before["match_decisions"] == before["osm_places"] == []


# --- the live check, and the build on the backfilled state -----------------------------------


def _problems(db: Db) -> set[str]:
    conn, schema = db
    text = _in_schema(LIVE_CHECK.read_text(encoding="utf-8"), schema)
    block = text.split("\n-- 2. ")[1].split("\n-- 3. ")[0]
    return {row[0] for row in conn.execute("-- " + block).fetchall()}


def test_task471_live_check_finds_every_gap_and_then_none(db: Db) -> None:
    assert _problems(db) == {
        "overture record missing or different",
        "link missing or different in cafe_identity",
        "cafe with no pin",
        "cafe 3474 has no name override with its current name",
    }
    _load(db)
    assert _problems(db) == set()


def test_task471_places_build_keeps_every_live_link(db: Db) -> None:
    conn, _ = db
    _load(db)
    inputs = {
        table: [r[0] for r in conn.execute(f"select to_jsonb(t) from {table} t").fetchall()]
        for table in ("dohmh_places", "overture_places", "cafe_identity", "cafe_overrides")
    }
    client = build_support.FakeClient(inputs)
    run_build(client)
    shadow = client.shadow()
    built_links = {
        (r["source"], r["source_id"]): r["cafe_id"] for r in shadow["places_build_sources"]
    }
    links = conn.execute(
        "select source, source_id, cafe_id from cafe_sources where cafe_id is not null"
    ).fetchall()
    assert {(s, k): built_links.get((s, k)) for s, k, _ in links} == {
        (s, k): cafe_id for s, k, cafe_id in links
    }
    names = {r["id"]: r["name"] for r in shadow["places_build_cafes"]}
    assert names[3474] == "Caonabo Café"
