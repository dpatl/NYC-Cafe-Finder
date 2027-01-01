"""Task 476 on a real Postgres: the snapshot load and the before/after comparison.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase. The
committed migration, load and check (names in ``tests/task476_support.py``) run on a fresh
schema holding the live tables, with rows shaped on a read-only sample of live.

Criteria 1 and 2 are about the live numbers (4,648 cafes, 5,703 linked keys, 4,868 reviews,
30,508 field sources, 1,067 mentions, 148 match_exclude, 1,338 chains, cafe 3474's name); here the
same check is held to report each of those measures right on small worlds, so the numbers it
prints live can be trusted. What live says is ``tests/test_task476_docs.py``'s business.
"""

from __future__ import annotations

import json
import random
import re
import unicodedata
from collections import Counter
from collections.abc import Iterable
from typing import Any

import pytest

from tests.task476_support import (
    COMPARE_CHECK,
    KINDS,
    LOAD_GLOB,
    LOADS,
    LONE_CAFE,
    MEASURES,
    MIGRATION_NAME,
    ORDER_OF_INSERT,
    REQUESTS,
    SNAPSHOT,
    Row,
    World,
    base_counts,
    base_world,
    one_file,
    split_sql,
)
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    _as,
    _in_schema,
    built,
    migrated,
)
from tests.test_task473_places_publish_postgres import _apply

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

SUMMARY_COLUMNS = ("measure", "snapshot", "same")
DIFF_COLUMNS = ("kind", "key", "field", "snapshot", "live")


# --- harness -------------------------------------------------------------------------------


def _psycopg() -> Any:
    import importlib

    return importlib.import_module("psycopg")


def insert(conn: Any, table: str, rows: Iterable[Row]) -> None:
    for row in rows:
        values = [json.dumps(v) if isinstance(v, dict | list) else v for v in row.values()]
        marks = ", ".join(["%s"] * len(row))
        always = " overriding system value" if "id" in row else ""
        conn.execute(f"insert into {table} ({', '.join(row)}){always} values ({marks})", values)


def seed(conn: Any, world: World) -> None:
    for table in ORDER_OF_INSERT:
        insert(conn, table, world.get(table, []))


@pytest.fixture()
def schema(migrated: tuple[Any, str]) -> tuple[Any, str]:  # noqa: F811
    """The live tables and the committed snapshot migration, with no cafe."""
    conn, name = migrated
    conn.execute("delete from cafes")  # the fixture's own T275 cafe
    _apply(conn, name, MIGRATION_NAME)
    return conn, name


@pytest.fixture()
def db(schema: tuple[Any, str]) -> tuple[Any, str]:
    seed(schema[0], base_world())
    return schema


def run_load(conn: Any, name: str) -> None:
    text = one_file(LOADS, LOAD_GLOB).read_text(encoding="utf-8")
    conn.execute(_in_schema(text, name))


def try_load(conn: Any, name: str) -> str | None:
    """Run the load; the sqlstate if it raised (the transaction is then rolled back)."""
    try:
        run_load(conn, name)
    except _psycopg().Error as exc:
        conn.execute("rollback")
        return str(exc.sqlstate)
    return None


def snapshot_rows(conn: Any) -> dict[str, Counter[tuple[Any, ...]]]:
    out = {}
    for table, (_, cols) in SNAPSHOT.items():
        rows = conn.execute(f"select {', '.join(cols)} from {table}").fetchall()
        out[table] = Counter(tuple(r) for r in rows)
    return out


def live_rows(conn: Any) -> dict[str, Counter[tuple[Any, ...]]]:
    out = {}
    for table, (live, cols) in SNAPSHOT.items():
        rows = conn.execute(f"select {', '.join(cols)} from {live}").fetchall()
        out[table] = Counter(tuple(r) for r in rows)
    return out


def compare(conn: Any, name: str) -> tuple[dict[str, tuple[int, int]], list[Row]]:
    """Run every statement of the check: (measure -> (snapshot, same), difference rows)."""
    text = _in_schema(COMPARE_CHECK.read_text(encoding="utf-8"), name)
    summaries, diffs = [], []
    for stmt in split_sql(text):
        cur = conn.execute(stmt)
        if cur.description is None:
            continue
        cols = [d.name for d in cur.description]
        rows = [dict(zip(cols, r, strict=True)) for r in cur.fetchall()]
        if set(SUMMARY_COLUMNS) <= set(cols):
            summaries.append(rows)
        elif set(DIFF_COLUMNS) <= set(cols):
            diffs.append(rows)
    assert len(summaries) == 1, (
        f"expected one statement with {SUMMARY_COLUMNS}, got {len(summaries)}"
    )
    assert len(diffs) == 1, f"expected one statement with {DIFF_COLUMNS}, got {len(diffs)}"
    summary: dict[str, tuple[int, int]] = {}
    for row in summaries[0]:
        measure = str(row["measure"])
        assert measure not in summary, f"measure {measure} twice"
        summary[measure] = (int(row["snapshot"]), int(row["same"]))
    assert set(summary) == set(MEASURES), f"measures {sorted(summary)}; expected {sorted(MEASURES)}"
    for d in diffs[0]:
        assert d["kind"] in KINDS, f"unknown kind {d['kind']!r}"
        for col in DIFF_COLUMNS:
            assert d[col] is None or isinstance(d[col], str), f"{col} is not text: {d[col]!r}"
    return summary, diffs[0]


def untouched(counts: dict[str, int]) -> dict[str, tuple[int, int]]:
    return {m: (n, n) for m, n in counts.items()}


def minus(counts: dict[str, int], **lost: int) -> dict[str, tuple[int, int]]:
    return {m: (n, n - lost.get(m, 0)) for m, n in counts.items()}


def _has(key: str | None, token: str) -> bool:
    return (
        key is not None
        and re.search(rf"(?<![0-9A-Za-z]){re.escape(token)}(?![0-9A-Za-z])", key) is not None
    )


def only(diffs: list[Row], kind: str, token: str, field: str | None = None) -> Row:
    assert [d["kind"] for d in diffs] == [kind], f"expected one {kind}, got {diffs}"
    (d,) = diffs
    assert _has(d["key"], token), f"key {d['key']!r} does not name {token}"
    if field is not None:
        assert d["field"] == field
    return d


# --- snapshot: criterion 1 and 2 inputs -----------------------------------------------------


def test_task476_spec_1_snapshot_copies_every_live_row_exactly(db: tuple[Any, str]) -> None:
    conn, name = db
    run_load(conn, name)
    assert snapshot_rows(conn) == live_rows(conn)


def test_task476_spec_1_snapshot_keeps_unlinked_keys_null_candidates_and_null_requests(
    db: tuple[Any, str],
) -> None:
    conn, name = db
    run_load(conn, name)
    snap = snapshot_rows(conn)
    assert any(r[2] is None for r in snap["places_cutover_cafe_sources"]), "unlinked keys lost"
    assert any(r[2] is None for r in snap["places_cutover_match_reviews"]), "null candidates lost"
    assert any(r[3] is None for r in snap["places_cutover_field_sources"]), "null request lost"
    assert any(r[1] is None for r in snap["places_cutover_mentions"]), "unlinked mentions lost"


def test_task476_spec_1_snapshot_keeps_names_byte_for_byte(db: tuple[Any, str]) -> None:
    conn, name = db
    run_load(conn, name)
    names = dict(conn.execute("select id, name from places_cutover_cafes").fetchall())
    assert names[3474] == "Caonabo Caf\u00e9"  # precomposed, not NFD
    assert names[9002].endswith(" "), "trailing space trimmed"
    assert "  " in names[4609], "double space collapsed"
    wf = dict(conn.execute("select id, work_friendly from places_cutover_cafes").fetchall())
    assert (wf[41], wf[20], wf[17]) == (False, True, None), "work_friendly null/false mixed up"


def test_task476_spec_1_snapshot_of_empty_tables_is_empty(schema: tuple[Any, str]) -> None:
    conn, name = schema
    run_load(conn, name)
    assert all(not rows for rows in snapshot_rows(conn).values())


def test_task476_spec_1_second_run_without_changes_keeps_the_same_rows(
    db: tuple[Any, str],
) -> None:
    conn, name = db
    run_load(conn, name)
    first = snapshot_rows(conn)
    try_load(conn, name)
    assert snapshot_rows(conn) == first, "a second run duplicated or changed the snapshot"


def test_task476_spec_1_second_run_after_live_changed_does_not_touch_the_snapshot(
    db: tuple[Any, str],
) -> None:
    conn, name = db
    run_load(conn, name)
    first = snapshot_rows(conn)
    # What a publish does: new cafe, a key linked, new review and field source, a flag edit.
    insert(conn, "cafes", [{"id": 9100, "name": "New Cafe"}])
    conn.execute("update cafe_sources set cafe_id = 9100 where source_id like '3424a4e0%'")
    insert(
        conn,
        "cafe_field_sources",
        [{"cafe_id": 9100, "field": "name", "source": "overture", "harvest_request_id": 114}],
    )
    conn.execute("update cafes set work_friendly = true where id = 17")
    try_load(conn, name)
    assert snapshot_rows(conn) == first, "a second run rewrote the snapshot after live changed"


@pytest.mark.parametrize("table", list(SNAPSHOT))
def test_task476_spec_1_a_failure_part_way_leaves_no_snapshot_row(
    db: tuple[Any, str], table: str
) -> None:
    conn, name = db
    conn.execute(
        "create function t476_fail() returns trigger language plpgsql as"
        " $$ begin raise exception 't476 injected failure'; end $$"
    )
    conn.execute(
        f"create trigger t476_fail before insert on {table}"
        " for each row execute function t476_fail()"
    )
    assert try_load(conn, name) is not None, "the injected failure did not stop the load"
    left = {t: sum(rows.values()) for t, rows in snapshot_rows(conn).items()}
    assert all(n == 0 for n in left.values()), f"half a snapshot after a failure: {left}"
    conn.execute(f"drop trigger t476_fail on {table}")
    run_load(conn, name)
    assert snapshot_rows(conn) == live_rows(conn), "the load cannot be re-run after a failure"


def test_task476_spec_1_live_rows_can_still_go_after_the_snapshot(db: tuple[Any, str]) -> None:
    conn, name = db
    run_load(conn, name)
    # No foreign key from the snapshot: a live cafe nothing refers to can still be removed.
    conn.execute(f"delete from cafes where id = {LONE_CAFE}")
    conn.execute("delete from cafe_match_reviews where candidate_cafe_id = 21")


def test_task476_spec_1_the_load_writes_no_live_table(db: tuple[Any, str]) -> None:
    conn, name = db
    before = live_rows(conn)
    run_load(conn, name)
    assert live_rows(conn) == before


@pytest.mark.parametrize("role", ["anon", "authenticated"])
@pytest.mark.parametrize("table", list(SNAPSHOT))
def test_task476_snapshot_tables_are_closed_to_clients(
    db: tuple[Any, str], role: str, table: str
) -> None:
    conn, name = db
    run_load(conn, name)
    outcome, detail = _as(conn, role, f"select * from {name}.{table}")
    assert (outcome, detail) == ("error", "42501"), f"{role} reads {table}: {outcome} {detail}"


def test_task476_snapshot_migration_is_re_runnable(schema: tuple[Any, str]) -> None:
    conn, name = schema
    _apply(conn, name, MIGRATION_NAME)


@pytest.mark.parametrize("table", list(SNAPSHOT))
def test_task476_snapshot_columns_have_the_live_types(schema: tuple[Any, str], table: str) -> None:
    conn, name = schema
    live, cols = SNAPSHOT[table]

    def types(t: str) -> dict[str, str]:
        rows = conn.execute(
            "select column_name, data_type from information_schema.columns"
            " where table_schema = %s and table_name = %s",
            (name, t),
        ).fetchall()
        return dict(rows)

    snap, src = types(table), types(live)
    for col in cols:
        assert snap.get(col) == src[col], f"{table}.{col} is {snap.get(col)}, live {src[col]}"


# --- comparison: criteria 1 and 2 -----------------------------------------------------------


@pytest.fixture()
def taken(db: tuple[Any, str]) -> tuple[Any, str]:
    run_load(db[0], db[1])
    return db


def test_task476_criterion_1_unchanged_live_is_all_same_and_no_difference(
    taken: tuple[Any, str],
) -> None:
    summary, diffs = compare(*taken)
    assert summary == untouched(base_counts())
    assert diffs == []


def test_task476_criterion_1_what_a_publish_adds_is_not_a_difference(
    taken: tuple[Any, str],
) -> None:
    conn, name = taken
    insert(conn, "cafes", [{"id": 9100, "name": "New Cafe", "work_friendly": None}])
    # A key unlinked at the snapshot is linked now: places_publish fills a null cafe_id.
    conn.execute("update cafe_sources set cafe_id = 9100 where source_id like '3424a4e0%'")
    insert(
        conn,
        "cafe_sources",
        [{"source": "osm", "source_id": "node/42", "cafe_id": 9100, "name": "s"}],
    )
    insert(
        conn,
        "cafe_match_reviews",
        [{"source": "osm", "source_id": "node/42", "candidate_cafe_id": 20, "status": "pending"}],
    )
    insert(
        conn,
        "cafe_field_sources",
        [{"cafe_id": 9100, "field": "name", "source": "osm", "harvest_request_id": 735}],
    )
    insert(conn, "cafe_mentions", [{"id": 6, "document_id": 2, "cafe_id": 9100, "raw_name": "new"}])
    summary, diffs = compare(conn, name)
    assert summary == untouched(base_counts())
    assert diffs == []


def test_task476_criterion_1_a_moved_link_is_reported(taken: tuple[Any, str]) -> None:
    conn, name = taken
    key = "4241f13b-a4b2-49d5-a560-84c3c782ba74"
    conn.execute("update cafe_sources set cafe_id = 20 where source_id = %s", (key,))
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), linked_keys=1)
    d = only(diffs, "relinked_key", key)
    assert (d["snapshot"], d["live"]) == ("21", "20")


def test_task476_criterion_1_a_key_unlinked_live_is_a_moved_link(taken: tuple[Any, str]) -> None:
    conn, name = taken
    conn.execute("update cafe_sources set cafe_id = null where source_id = '41000041'")
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), linked_keys=1)
    d = only(diffs, "relinked_key", "41000041")
    assert (d["snapshot"], d["live"]) == ("41", None)


def test_task476_criterion_1_a_link_whose_row_is_gone_is_a_moved_link(
    taken: tuple[Any, str],
) -> None:
    conn, name = taken
    conn.execute("delete from cafe_field_sources where cafe_id = 41")
    conn.execute("delete from cafe_sources where source_id = '41000041'")
    summary, diffs = compare(conn, name)
    # The field source of cafe 41 went too: that is its own difference.
    assert summary == minus(base_counts(), linked_keys=1, field_sources=1)
    kinds = Counter(d["kind"] for d in diffs)
    assert kinds == Counter({"relinked_key": 1, "missing_field_source": 1}), diffs
    (d,) = [d for d in diffs if d["kind"] == "relinked_key"]
    assert _has(d["key"], "41000041") and d["snapshot"] == "41" and d["live"] is None


def test_task476_criterion_1_same_camis_under_another_source_is_not_the_same_key(
    taken: tuple[Any, str],
) -> None:
    conn, name = taken
    # An osm row with the camis as its id, on cafe 21, does not stand in for the dohmh key.
    conn.execute("update cafe_sources set cafe_id = null where source_id = '50095342'")
    insert(
        conn,
        "cafe_sources",
        [{"source": "osm", "source_id": "50095342", "cafe_id": 20, "name": "s"}],
    )
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), linked_keys=1)
    only(diffs, "relinked_key", "50095342")


def test_task476_criterion_1_a_changed_review_status_is_reported(taken: tuple[Any, str]) -> None:
    conn, name = taken
    key = "505dd7e6-35aa-40fe-a3cf-e52a42094bb2"
    conn.execute(
        "update cafe_match_reviews set status = 'rejected'"
        " where source_id = %s and candidate_cafe_id = 21",
        (key,),
    )
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), reviews=1)
    d = only(diffs, "changed_review", key)
    assert (d["snapshot"], d["live"]) == ("pending", "rejected")


def test_task476_criterion_1_a_missing_null_candidate_review_is_reported(
    taken: tuple[Any, str],
) -> None:
    conn, name = taken
    key = "505dd7e6-35aa-40fe-a3cf-e52a42094bb2"
    # The null-candidate review goes; the two with candidates stay. A null = null join would
    # miss every one of the 3,529 null-candidate reviews live.
    conn.execute(
        "delete from cafe_match_reviews where source_id = %s and candidate_cafe_id is null", (key,)
    )
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), reviews=1)
    only(diffs, "missing_review", key)


def test_task476_criterion_1_a_review_moved_to_another_candidate_is_missing(
    taken: tuple[Any, str],
) -> None:
    conn, name = taken
    key = "5d01a1f5-3aec-4c0a-b860-2080c4b36ea2"
    conn.execute(
        "update cafe_match_reviews set candidate_cafe_id = 21 where source_id = %s", (key,)
    )
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), reviews=1)
    only(diffs, "missing_review", key)


def test_task476_criterion_1_a_changed_field_source_request_is_reported(
    taken: tuple[Any, str],
) -> None:
    conn, name = taken
    conn.execute("update cafe_field_sources set harvest_request_id = 735 where id = 150")
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), field_sources=1)
    d = only(diffs, "field_source_request", "150")
    assert (d["snapshot"], d["live"]) == ("113", "735")


@pytest.mark.parametrize(("before", "after"), [(None, 114), (114, None)])
def test_task476_criterion_1_a_field_source_request_to_or_from_null_is_reported(
    taken: tuple[Any, str], before: int | None, after: int | None
) -> None:
    conn, name = taken
    fs = 162 if before is None else 160
    conn.execute("update cafe_field_sources set harvest_request_id = %s where id = %s", (after, fs))
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), field_sources=1)
    d = only(diffs, "field_source_request", str(fs))
    assert d["live"] == (None if after is None else str(after))


def test_task476_criterion_1_a_missing_field_source_is_reported(taken: tuple[Any, str]) -> None:
    conn, name = taken
    conn.execute("delete from cafe_field_sources where id = 153")
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), field_sources=1)
    only(diffs, "missing_field_source", "153")


@pytest.mark.parametrize("to", [21, None])
def test_task476_criterion_1_a_mention_on_another_cafe_is_reported(
    taken: tuple[Any, str], to: int | None
) -> None:
    conn, name = taken
    conn.execute("update cafe_mentions set cafe_id = %s where id = 4", (to,))
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), mentions=1)
    d = only(diffs, "mention_cafe", "4")
    assert (d["snapshot"], d["live"]) == ("20", None if to is None else str(to))


def test_task476_criterion_1_a_missing_cafe_is_reported_once(taken: tuple[Any, str]) -> None:
    conn, name = taken
    conn.execute(f"delete from cafes where id = {LONE_CAFE}")
    summary, diffs = compare(conn, name)
    # Not present, so not the same on any value measure either; no `value` rows for it.
    assert summary == minus(
        base_counts(), cafes=1, name=1, chain=1, match_exclude=1, work_friendly=1
    )
    only(diffs, "missing_cafe", str(LONE_CAFE))


@pytest.mark.parametrize(
    ("cafe", "sql", "field", "was", "now", "lost"),
    [
        # match_exclude: cleared, switched, newly set.
        (
            37,
            "match_exclude = null, match_exclude_reason = null",
            "match_exclude",
            "generic_name",
            None,
            {"match_exclude_set": 1},
        ),
        (
            3934,
            "match_exclude = 'generic_name'",
            "match_exclude",
            "not_a_cafe",
            "generic_name",
            {"match_exclude_set": 1},
        ),
        (
            17,
            "match_exclude = 'not_a_cafe', match_exclude_reason = 'x'",
            "match_exclude",
            None,
            "not_a_cafe",
            {},
        ),
        # chain: cleared, case changed, newly set.
        (20, "chain = null", "chain", "787 Coffee", None, {"chain_set": 1}),
        (21, "chain = '787 coffee'", "chain", "787 Coffee", "787 coffee", {"chain_set": 1}),
        (18, "chain = '7 Grams Caffe'", "chain", None, "7 Grams Caffe", {}),
        # work_friendly: null and false are different values.
        (17, "work_friendly = false", "work_friendly", None, "false", {}),
        (41, "work_friendly = null", "work_friendly", "false", None, {}),
        (20, "work_friendly = false", "work_friendly", "true", "false", {}),
    ],
)
def test_task476_criterion_2_a_changed_flag_is_reported(
    taken: tuple[Any, str],
    cafe: int,
    sql: str,
    field: str,
    was: str | None,
    now: str | None,
    lost: dict[str, int],
) -> None:
    conn, name = taken
    conn.execute(f"update cafes set {sql} where id = {cafe}")
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), **{field: 1}, **lost)
    d = only(diffs, "value", str(cafe), field)
    assert (d["snapshot"], d["live"]) == (was, now)


@pytest.mark.parametrize(
    ("cafe", "now"),
    [
        (3474, unicodedata.normalize("NFD", "Caonabo Caf\u00e9")),  # looks equal, is not
        (3474, "Caonabo Caf\u00c3\u00a9"),  # the double-encoded name task 136 repaired
        (3474, "Caonabo Caf\u00e9 "),
        (3474, "caonabo caf\u00e9"),
        (3474, "Caonabo\u200b Caf\u00e9"),  # zero-width space
        (9002, "Espresso \u2615 Bar"),  # trailing space trimmed
        (4609, "NYC Manhattan Chinatown - \u7d10\u7d04 \u83ef\u57e0 \u5510\u4eba\u8857"),
        (17, "7 GRAMS CAFFE 2"),  # one of two equal names changes
    ],
)
def test_task476_criterion_2_any_name_change_is_reported_byte_for_byte(
    taken: tuple[Any, str], cafe: int, now: str
) -> None:
    conn, name = taken
    was = conn.execute("select name from cafes where id = %s", (cafe,)).fetchone()[0]
    conn.execute("update cafes set name = %s where id = %s", (now, cafe))
    summary, diffs = compare(conn, name)
    assert summary == minus(base_counts(), name=1)
    d = only(diffs, "value", str(cafe), "name")
    assert (d["snapshot"], d["live"]) == (was, now)


def test_task476_criterion_2_a_column_the_snapshot_does_not_hold_is_not_compared(
    taken: tuple[Any, str],
) -> None:
    conn, name = taken
    conn.execute("update cafes set phone = '212-555-0100', website = 'x.test' where id = 20")
    summary, diffs = compare(conn, name)
    assert summary == untouched(base_counts())
    assert diffs == []


def test_task476_the_check_writes_nothing(taken: tuple[Any, str]) -> None:
    conn, name = taken
    conn.execute("update cafes set chain = null where id = 20")
    before, snap = live_rows(conn), snapshot_rows(conn)
    compare(conn, name)
    assert (live_rows(conn), snapshot_rows(conn)) == (before, snap)


# --- sweep: many changes at once, each reported once, nothing else -------------------------

NAMES = (
    "Caf\u00e9 Grumpy",
    "CAFE GRUMPY",
    "Cafe\u0301 Grumpy",
    "Joe Coffee",
    "Joe  Coffee",
    "\u73c8\u7432\u9928",
    "Bean \u2615",
    "Ma\u00f1ana",
    "NA",
    "AON",
    "Blue Bottle Coffee",
    "Blue Bottle Coffee ",
)
CHAINS = ("Blue Bottle", "Starbucks", "Joe Coffee", "787 Coffee")


def sweep_world(rng: random.Random, n: int = 240) -> World:
    world: World = {t: [] for t in ORDER_OF_INSERT}
    world["harvest_requests"] = [dict(r) for r in REQUESTS]
    world["documents"] = [{"id": 1, "source_type": "blog", "url": "https://example.test/t476s"}]
    fs_id, men_id = 500000, 700000
    for i in range(n):
        cid = 10000 + i
        mex = rng.choice([None] * 18 + ["not_a_cafe", "generic_name"])
        world["cafes"].append(
            {
                "id": cid,
                "name": rng.choice(NAMES),
                "chain": rng.choice([None, None, *CHAINS]),
                "match_exclude": mex,
                "match_exclude_reason": "t476" if mex else None,
                "work_friendly": rng.choice([None, None, None, True, False]),
            }
        )
        if i % 12 == 11:
            continue  # a cafe nothing refers to (may be removed)
        world["cafe_sources"].append(
            {"source": "dohmh", "source_id": str(60000000 + i), "cafe_id": cid, "name": "s"}
        )
        if rng.random() < 0.5:
            world["cafe_sources"].append(
                {
                    "source": "overture",
                    "source_id": f"ov-{i:05d}-linked",
                    "cafe_id": cid,
                    "name": "s",
                }
            )
        world["cafe_field_sources"].append(
            {
                "id": fs_id,
                "cafe_id": cid,
                "field": "name",
                "source": "dohmh",
                "harvest_request_id": 113,
            }
        )
        fs_id += 1
        if rng.random() < 0.5:
            world["cafe_field_sources"].append(
                {
                    "id": fs_id,
                    "cafe_id": cid,
                    "field": "website",
                    "source": "overture",
                    "harvest_request_id": rng.choice([114, 114, None]),
                }
            )
            fs_id += 1
    linked_ids = [10000 + i for i in range(n) if i % 12 != 11]
    for k in range(90):
        key = f"ov-{k:05d}-free"
        world["cafe_sources"].append(
            {"source": "overture", "source_id": key, "cafe_id": None, "name": "s"}
        )
        candidates: list[Any] = [None, *rng.sample(linked_ids, 3)]
        for cand in candidates[: rng.randint(1, 4)]:
            world["cafe_match_reviews"].append(
                {
                    "source": "overture",
                    "source_id": key,
                    "candidate_cafe_id": cand,
                    "status": "pending",
                }
            )
    for _ in range(300):
        world["cafe_mentions"].append(
            {
                "id": men_id,
                "document_id": 1,
                "raw_name": "m",
                "cafe_id": rng.choice(linked_ids) if rng.random() < 0.6 else None,
            }
        )
        men_id += 1
    return world


def counts_of(world: World) -> dict[str, int]:
    cafes = world["cafes"]
    return {
        "cafes": len(cafes),
        "linked_keys": sum(1 for s in world["cafe_sources"] if s["cafe_id"] is not None),
        "reviews": len(world["cafe_match_reviews"]),
        "field_sources": len(world["cafe_field_sources"]),
        "mentions": sum(1 for m in world["cafe_mentions"] if m["cafe_id"] is not None),
        "name": len(cafes),
        "chain": len(cafes),
        "match_exclude": len(cafes),
        "work_friendly": len(cafes),
        "chain_set": sum(1 for c in cafes if c["chain"] is not None),
        "match_exclude_set": sum(1 for c in cafes if c["match_exclude"] is not None),
    }


@pytest.mark.parametrize("seed_value", [476, 2027, 11])
def test_task476_criteria_1_and_2_sweep_every_change_reported_once_and_counted(
    schema: tuple[Any, str], seed_value: int
) -> None:
    conn, name = schema
    rng = random.Random(seed_value)
    world = sweep_world(rng)
    seed(conn, world)
    run_load(conn, name)
    counts = counts_of(world)
    lost: Counter[str] = Counter()
    expected: list[tuple[str, str, str | None]] = []  # (kind, token, field)
    cafes = {c["id"]: c for c in world["cafes"]}
    used: set[Any] = set()

    def pick(pool: list[Any], k: int) -> list[Any]:
        free = [p for p in pool if p not in used]
        chosen = rng.sample(free, k)
        used.update(chosen)
        return chosen

    referenced = (
        {s["cafe_id"] for s in world["cafe_sources"]}
        | {r["candidate_cafe_id"] for r in world["cafe_match_reviews"]}
        | {m["cafe_id"] for m in world["cafe_mentions"]}
        | {f["cafe_id"] for f in world["cafe_field_sources"]}
    )
    lone = [c for c in cafes if c not in referenced]
    for cid in pick(lone, 3):
        conn.execute("delete from cafes where id = %s", (cid,))
        expected.append(("missing_cafe", str(cid), None))
        lost.update(["cafes", "name", "chain", "match_exclude", "work_friendly"])
        lost.update(["chain_set"] * (cafes[cid]["chain"] is not None))
        lost.update(["match_exclude_set"] * (cafes[cid]["match_exclude"] is not None))
    # value changes, one field per cafe
    for cid in pick([c for c in cafes if c in referenced], 4):
        new = cafes[cid]["name"] + "\u200b"
        conn.execute("update cafes set name = %s where id = %s", (new, cid))
        expected.append(("value", str(cid), "name"))
        lost["name"] += 1
    for cid in pick([c for c in cafes if c in referenced], 4):
        was = cafes[cid]["chain"]
        conn.execute(
            "update cafes set chain = %s where id = %s", (None if was else "Starbucks", cid)
        )
        expected.append(("value", str(cid), "chain"))
        lost.update(["chain"] + ["chain_set"] * (was is not None))
    for cid in pick([c for c in cafes if c in referenced], 4):
        was = cafes[cid]["match_exclude"]
        if was:
            conn.execute(
                "update cafes set match_exclude = null, match_exclude_reason = null where id = %s",
                (cid,),
            )
        else:
            conn.execute(
                "update cafes set match_exclude = 'not_a_cafe', match_exclude_reason"
                " = 'x' where id = %s",
                (cid,),
            )
        expected.append(("value", str(cid), "match_exclude"))
        lost.update(["match_exclude"] + ["match_exclude_set"] * (was is not None))
    for cid in pick([c for c in cafes if c in referenced], 4):
        was = cafes[cid]["work_friendly"]
        now = {None: False, False: True, True: None}[was]
        conn.execute("update cafes set work_friendly = %s where id = %s", (now, cid))
        expected.append(("value", str(cid), "work_friendly"))
        lost["work_friendly"] += 1
    # links
    linked = [s["source_id"] for s in world["cafe_sources"] if s["cafe_id"] is not None]
    other = next(iter(c for c in cafes if c in referenced))
    for key in pick(linked, 5):
        conn.execute(
            "update cafe_sources set cafe_id = case when cafe_id = %s then %s"
            " else %s end where source_id = %s",
            (other, other + 1, other, key),
        )
        expected.append(("relinked_key", key, None))
        lost["linked_keys"] += 1
    # reviews: distinct keys so each token names one review
    by_key: dict[str, list[Row]] = {}
    for r in world["cafe_match_reviews"]:
        by_key.setdefault(str(r["source_id"]), []).append(r)
    keys = pick(sorted(by_key), 6)
    for key in keys[:3]:
        r = rng.choice(by_key[key])
        conn.execute(
            "update cafe_match_reviews set status = 'merged' where source_id = %s and"
            " candidate_cafe_id is not distinct from %s",
            (key, r["candidate_cafe_id"]),
        )
        expected.append(("changed_review", key, None))
        lost["reviews"] += 1
    for key in keys[3:]:
        r = rng.choice(by_key[key])
        conn.execute(
            "delete from cafe_match_reviews where source_id = %s and"
            " candidate_cafe_id is not distinct from %s",
            (key, r["candidate_cafe_id"]),
        )
        expected.append(("missing_review", key, None))
        lost["reviews"] += 1
    # field sources
    fs_ids = [f["id"] for f in world["cafe_field_sources"]]
    for fid in pick(fs_ids, 4):
        conn.execute(
            "update cafe_field_sources set harvest_request_id = case when"
            " harvest_request_id = 735 then 113 else 735 end where id = %s",
            (fid,),
        )
        expected.append(("field_source_request", str(fid), None))
        lost["field_sources"] += 1
    for fid in pick(fs_ids, 2):
        conn.execute("delete from cafe_field_sources where id = %s", (fid,))
        expected.append(("missing_field_source", str(fid), None))
        lost["field_sources"] += 1
    # mentions
    linked_mentions = [m["id"] for m in world["cafe_mentions"] if m["cafe_id"] is not None]
    for mid in pick(linked_mentions, 4):
        conn.execute("update cafe_mentions set cafe_id = null where id = %s", (mid,))
        expected.append(("mention_cafe", str(mid), None))
        lost["mentions"] += 1
    # and what a publish adds, which is no difference
    insert(conn, "cafes", [{"id": 99999, "name": "Added"}])
    conn.execute("update cafe_sources set cafe_id = 99999 where source_id = 'ov-00000-free'")
    insert(
        conn,
        "cafe_field_sources",
        [{"cafe_id": 99999, "field": "name", "source": "overture", "harvest_request_id": 114}],
    )

    summary, diffs = compare(conn, name)
    assert summary == minus(counts, **lost)
    assert len(diffs) == len(expected), (
        f"{len(diffs)} differences for {len(expected)} changes: "
        f"{Counter(d['kind'] for d in diffs)} vs {Counter(e[0] for e in expected)}"
    )
    for kind, token, field in expected:
        hits = [
            d
            for d in diffs
            if d["kind"] == kind
            and _has(d["key"], token)
            and (field is None or d["field"] == field)
        ]
        assert len(hits) == 1, f"{kind} {token} {field}: reported {len(hits)} times"
