"""Acceptance tests for task 473 on a real Postgres: ``places_publish`` and its step.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.

Harness: task 275's Supabase-like schema plus the ``places_build_tables`` and
``places_publish`` migrations, run as the owner stand-in. ``cafes.id`` stays ``generated
always``, as live. The function is called as ``service_role`` with the spec's argument names.

Live rows are the ones sampled for task 467 (2026-12-30). ``mirror`` reads them back as a
build that equals the live tables, so publishing it unchanged is a no-op and each test says
only what its build changes. The sweep publishes the ``places_build`` output of 221 DOHMH
records, 67 Overture places and the OSM sample.

Pinned beyond the interface listed in ``tests/test_task473_places_publish_step.py``:

- a build that is not whole is refused by the function itself, with an exception (a result
  with counts would read as success), and changes nothing. Not whole: no built cafe under that
  ``build_id``; a built cafe with no source row; a source row that carries a name and links to
  a cafe that is not built (a cafe with a named record always has a name, so its row is lost);
- an unnamed cafe (``places_build`` leaves it out) has only source rows without a name. They
  are published when that cafe is live; when it is not, no cafe and no conflict appears;
- a conflict does not stop the rest of the build, not even when the key is a DOHMH one, whose
  ``camis`` is unique in ``cafes``;
- open: whether a live link whose build row has no cafe counts as a conflict (the link stays),
  and whether a non-empty new ``raw`` replaces a live one.
"""

from __future__ import annotations

import importlib
import json
import re
from collections.abc import Callable, Iterable
from typing import Any

import pytest

from tests.places_build_step_support import SHADOW_COLUMNS, Response
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    _as,
    _in_schema,
    _one,
    _scalar,
    _stand_ins,
    built,
    migrated,
)
from tests.test_task467_migration_file import (
    COLUMNS,
    LIVE_TABLES,
    NEW_TABLES,
    NOT_BUILD_OWNED,
    SHADOW,
)
from tests.test_task467_places_build_tables_postgres import LIVE, NEW_CAFE_ID
from tests.test_task469_places_build_step import _cached
from tests.test_task473_places_publish_step import COUNT_KEYS, DRY, run_step

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

Row = dict[str, Any]
Counts = dict[str, dict[str, int]]

BUILD_ID = "00000000-0000-4000-8000-000000000473"
OTHER_BUILD = "ffffffff-ffff-4fff-bfff-fffffffff473"
OWNED = tuple(c for c in COLUMNS["places_build_cafes"] if c not in ("build_id", "id"))
SIGNATURE = "places_publish(uuid, boolean)"
DENIED = "42501"
# Keys of the sampled rows.
BIRCH, CAONABO, STARBUCKS, FOSTER = 161, 3474, 4143, 1
BIRCH_KEY = ("dohmh", "50012309")
FOSTER_KEY = ("dohmh", "40639261")
CAONABO_KEY = ("overture", "880dcd91-b06e-419c-916b-caab12b38b9a")
STARBUCKS_KEY = ("overture", "t473-starbucks")
PENDING_KEY = ("overture", "505dd7e6-35aa-40fe-a3cf-e52a42094bb2")  # unlinked, 9 reviews
NEW_KEY = ("osm", "node/473")
OWNER_SET: Row = {
    "chain": "X",
    "match_exclude": "generic_name",
    "match_exclude_reason": "the whole name is a generic phrase",
    "work_friendly": True,
    "category": "coffee",
    "location_count": 7,
    "is_airport": True,
    "not_yet_inspected": True,
}


# --- harness ----------------------------------------------------------------------------


def insert(conn: Any, table: str, rows: Iterable[Row]) -> None:
    for row in rows:
        values = [json.dumps(v) if isinstance(v, dict | list) else v for v in row.values()]
        marks = ", ".join(["%s"] * len(row))
        always = " overriding system value" if "id" in row else ""
        conn.execute(f"insert into {table} ({', '.join(row)}){always} values ({marks})", values)


def _apply(conn: Any, schema: str, name: str) -> None:
    text = (MIGRATIONS / _one(name)).read_text(encoding="utf-8")
    conn.execute(_stand_ins(_in_schema(text, schema)))


@pytest.fixture()
def empty(migrated: tuple[Any, str]) -> Any:  # noqa: F811
    """The live schema with the function, and no cafe."""
    conn, schema = migrated
    _apply(conn, schema, "places_build_tables")
    _apply(conn, schema, "places_publish")
    insert(conn, "harvest_requests", [{"id": 11, "provider": "dohmh", "request_key": "t473"}])
    return conn


@pytest.fixture()
def db(empty: Any) -> Any:
    """The sampled live rows; Birch has every column the build does not own set by hand."""
    conn = empty
    cafes = [{**c, **(OWNER_SET if c["id"] == BIRCH else {})} for c in LIVE["cafes"]]
    sources = [dict(s, raw={"kept": s["name"]}) for s in LIVE["sources"]]
    sources += [
        {"source": k[0], "source_id": k[1], "cafe_id": i, "name": "s", "raw": {"kept": 1}}
        for k, i in ((FOSTER_KEY, FOSTER), (STARBUCKS_KEY, STARBUCKS), (("dohmh", "50045966"), 163))
    ]
    known = {c["id"] for c in cafes}
    linked = {s["cafe_id"] for s in sources} | {r["candidate_cafe_id"] for r in LIVE["reviews"]}
    for cafe_id in sorted(linked - known - {None}):
        cafes.append({"id": cafe_id, "name": f"cafe {cafe_id}", "source": "overture"})
    held = {(s["source"], s["source_id"]) for s in sources}
    for r in LIVE["reviews"]:
        pair = (r["source"], r["source_id"])
        if pair not in held:
            held.add(pair)
            sources.append({"source": pair[0], "source_id": pair[1], "raw": {"kept": 1}})
    insert(conn, "cafes", cafes)
    insert(conn, "cafe_sources", sources)
    insert(conn, "cafe_field_sources", LIVE["field_sources"])
    insert(conn, "cafe_match_reviews", LIVE["reviews"])
    conn.execute(  # as live: every cafe has a source row
        "insert into cafe_sources (cafe_id, source, source_id, name, raw)"
        " select id, 'overture', 't473-' || id, name, '{\"kept\": 1}' from cafes c"
        " where not exists (select 1 from cafe_sources s where s.cafe_id = c.id)"
    )
    # An old timestamp, so that any touched row shows.
    conn.execute("update cafes set updated_at = '2026-01-01'")
    conn.execute("update cafe_sources set updated_at = '2026-01-01'")
    return conn


class Build:
    """The rows of one build, still to be written to the shadow tables."""

    def __init__(self) -> None:
        self.rows: dict[str, list[Row]] = {name: [] for name in SHADOW}

    def cafe(self, cafe_id: int) -> Row:
        return next(r for r in self.rows["places_build_cafes"] if r["id"] == cafe_id)

    def source(self, key: tuple[str, str]) -> Row:
        rows = self.rows["places_build_sources"]
        return next(r for r in rows if (r["source"], r["source_id"]) == key)

    def drop(self, table: str, test: Callable[[Row], bool]) -> None:
        kept = [r for r in self.rows[table] if not test(r)]
        assert len(kept) < len(self.rows[table]), "nothing to drop"
        self.rows[table] = kept

    def add_cafe(self, cafe_id: int, key: tuple[str, str], **over: Any) -> None:
        blank = dict.fromkeys(("id", *OWNED))
        cafe = {**blank, "id": cafe_id, "name": "New", "source": key[0], **over}
        self.rows["places_build_cafes"].append(cafe)
        self.add_source(key, cafe_id)

    def add_source(self, key: tuple[str, str], cafe_id: int | None, **over: Any) -> None:
        self.rows["places_build_sources"].append(
            {
                "source": key[0],
                "source_id": key[1],
                "cafe_id": cafe_id,
                "name": "New",
                "raw": {"new": 1},
                **over,
            }
        )

    def add_field(self, cafe_id: int, name: str, value: str, source: str = "osm") -> None:
        row = {"cafe_id": cafe_id, "field": name, "value": value, "source": source}
        self.rows["places_build_field_sources"].append(
            {**row, "source_record_id": "node/473", "harvest_request_id": 11}
        )

    def add_review(self, key: tuple[str, str], candidate: int | None, **over: Any) -> None:
        row = {"source": key[0], "source_id": key[1], "candidate_cafe_id": candidate}
        self.rows["places_build_reviews"].append(
            {**row, "score": 75, "reasons": {"rule": "t473"}, "status": "pending", **over}
        )

    def write(self, conn: Any, build_id: str = BUILD_ID) -> None:
        for table, rows in self.rows.items():
            insert(conn, table, [{"build_id": build_id, **r} for r in rows])


def mirror(conn: Any) -> Build:
    """A build that says exactly what the live tables hold."""
    build = Build()
    for shadow, live in zip(SHADOW, LIVE_TABLES, strict=True):
        columns = [c for c in SHADOW_COLUMNS[shadow] if c != "build_id"]
        rows = conn.execute(f"select {', '.join(columns)} from {live} order by id").fetchall()
        build.rows[shadow] = [dict(zip(columns, r, strict=True)) for r in rows]
    return build


def snapshot(conn: Any) -> dict[str, dict[str, Row]]:
    """Every row of every table the publish could reach, timestamps included."""
    out: dict[str, dict[str, Row]] = {}
    for table in (*LIVE_TABLES, *NEW_TABLES, "harvest_requests"):
        key = "id" if table in (*LIVE_TABLES, "harvest_requests") else "ctid"
        rows = conn.execute(f"select {key}::text, to_jsonb(t) from {table} t").fetchall()
        out[table] = dict(rows)
    return out


def _psycopg() -> Any:
    return importlib.import_module("psycopg")


def call(conn: Any, build_id: str | None = BUILD_ID, dry_run: bool = False) -> Row:
    """``places_publish`` as ``service_role``; an exception rolls back, as an rpc does."""
    conn.execute("begin")
    try:
        conn.execute("set local role service_role")
        sql = "select places_publish(build_id => %s::uuid, dry_run => %s)"
        result = _scalar(conn, sql, (build_id, dry_run))
    except BaseException:
        conn.execute("rollback")
        raise
    conn.execute("commit")
    assert set(result["counts"]) == set(LIVE_TABLES)
    for table, counts in result["counts"].items():
        assert tuple(sorted(counts)) == tuple(sorted(COUNT_KEYS)), table
        assert all(type(n) is int for n in counts.values()), counts
        assert counts["deleted"] == 0
    listed = result["id_conflicts"]
    assert sum(c["id_conflicts"] for c in result["counts"].values()) == len(listed)
    assert result["counts"]["cafe_sources"]["id_conflicts"] == len(listed)
    return dict(result)


def counts_of(**tables: dict[str, int]) -> Counts:
    """All-zero counts but for the ones given."""
    return {t: {**dict.fromkeys(COUNT_KEYS, 0), **tables.get(t, {})} for t in LIVE_TABLES}


def moved(result: Row) -> dict[str, tuple[int, int, int]]:
    return {t: (c["inserted"], c["updated"], c["deleted"]) for t, c in result["counts"].items()}


NOTHING_MOVED = {t: (0, 0, 0) for t in LIVE_TABLES}


def cafe(conn: Any, cafe_id: int) -> Row:
    row = conn.execute("select to_jsonb(c) from cafes c where id = %s", (cafe_id,)).fetchone()
    assert row is not None, f"no cafe {cafe_id}"
    return dict(row[0])


def source(conn: Any, key: tuple[str, str]) -> Row | None:
    row = conn.execute(
        "select to_jsonb(s) from cafe_sources s where (source, source_id) = (%s, %s)", key
    ).fetchone()
    return None if row is None else dict(row[0])


def conflict(key: tuple[str, str], live: int, build: int) -> Row:
    return {
        "source": key[0],
        "source_id": key[1],
        "live_cafe_id": live,
        "build_cafe_id": build,
    }


def by_key(conflicts: list[Row]) -> list[Row]:
    return sorted(conflicts, key=lambda c: (c["source"], c["source_id"]))


# --- the step against the real function ---------------------------------------------------


class _Query:
    """A PostgREST-like select on a shadow table, never more than ``cap`` rows."""

    def __init__(self, client: PgClient, table: str) -> None:
        self.client, self.table = client, table
        self.columns, self.where, self.orders = "*", "", ""
        self.params: list[Any] = []
        self.window: tuple[int, int] = (0, client.cap)

    def select(self, *columns: str, **_: Any) -> _Query:
        self.columns = ", ".join(columns) or "*"
        return self

    def _filter(self, test: str, value: Any) -> _Query:
        self.where += (" and " if self.where else " where ") + test
        self.params.append(value)
        return self

    def eq(self, column: str, value: Any) -> _Query:
        return self._filter(f"{column} = %s", value)

    def neq(self, column: str, value: Any) -> _Query:
        return self._filter(f"{column} <> %s", value)

    def gt(self, column: str, value: Any) -> _Query:
        return self._filter(f"{column} > %s", value)

    def order(self, column: str, *, desc: bool = False, **_: Any) -> _Query:
        self.orders += (", " if self.orders else " order by ") + column + (" desc" if desc else "")
        return self

    def range(self, start: int, end: int) -> _Query:
        self.window = (start, min(end - start + 1, self.client.cap))
        return self

    def limit(self, size: int, **_: Any) -> _Query:
        self.window = (self.window[0], min(size, self.client.cap))
        return self

    def execute(self) -> Response:
        inner = f"select {self.columns} from {self.table}{self.where}{self.orders}"
        sql = f"select to_jsonb(q) from ({inner} offset {self.window[0]} limit {self.window[1]}) q"
        return Response([r[0] for r in self.client.conn.execute(sql, self.params).fetchall()])


class _Rpc:
    def __init__(self, conn: Any, name: str, params: Row) -> None:
        self.conn, self.name, self.params = conn, name, params

    def execute(self) -> Response:
        named = ", ".join(f"{k} => %s{'::uuid' if k == 'build_id' else ''}" for k in self.params)
        self.conn.execute("begin")
        try:
            self.conn.execute("set local role service_role")
            data = _scalar(self.conn, f"select {self.name}({named})", tuple(self.params.values()))
        except BaseException:
            self.conn.execute("rollback")
            raise
        self.conn.execute("commit")
        return Response(data)


class PgClient:
    def __init__(self, conn: Any, cap: int = 1000) -> None:
        self.conn, self.cap = conn, cap

    def table(self, name: str) -> _Query:
        assert name in SHADOW, f"the step has no business with {name}"
        return _Query(self, name)

    def rpc(self, name: str, params: Row | None = None, **_: Any) -> _Rpc:
        return _Rpc(self.conn, name, dict(params or {}))


@pytest.fixture(autouse=True)
def _clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(DRY, raising=False)


# --- the builds ---------------------------------------------------------------------------


def changed(conn: Any) -> Build:
    """One change of every kind the function makes."""
    build = mirror(conn)
    build.cafe(BIRCH)["name"] = "Birch Coffee"
    build.source(PENDING_KEY)["cafe_id"] = CAONABO  # its live cafe_id is null
    build.add_cafe(NEW_CAFE_ID, NEW_KEY, name="Möge Tee 愿茶 ☕", latitude=40.7)
    build.add_source(("osm", "way/9"), None)
    build.add_field(NEW_CAFE_ID, "name", "Möge Tee 愿茶 ☕")
    build.add_field(CAONABO, "phone", "+1 555 0100")
    build.add_review(("osm", "way/9"), NEW_CAFE_ID)
    build.add_review(("osm", "way/9"), None)
    return build


CHANGED_COUNTS = counts_of(
    cafes={"inserted": 1, "updated": 1},
    cafe_sources={"inserted": 2, "updated": 1},
    cafe_field_sources={"inserted": 2},
    cafe_match_reviews={"inserted": 2},
)


def conflicting(conn: Any) -> Build:
    """``changed`` with a live-linked key on another cafe."""
    build = changed(conn)
    build.source(CAONABO_KEY)["cafe_id"] = STARBUCKS
    # Caonabo keeps a source row of its own, so the build is whole.
    build.source(PENDING_KEY)["cafe_id"] = CAONABO
    return build


# --- criterion 1: publishing twice ---------------------------------------------------------


def test_task473_criterion_1_a_build_equal_to_live_changes_nothing(db: Any) -> None:
    mirror(db).write(db)
    before = snapshot(db)
    result = call(db)
    assert result["counts"] == counts_of()
    assert result["id_conflicts"] == []
    assert snapshot(db) == before


def test_task473_criterion_1_second_publish_changes_nothing(db: Any) -> None:
    changed(db).write(db)
    first = call(db)
    assert first["counts"] == CHANGED_COUNTS
    assert first["id_conflicts"] == []
    after = snapshot(db)
    assert call(db)["counts"] == counts_of()
    assert snapshot(db) == after, "timestamps included"


def test_task473_criterion_1_what_the_first_publish_wrote(db: Any) -> None:
    before = snapshot(db)
    changed(db).write(db)
    call(db)
    new = cafe(db, NEW_CAFE_ID)
    assert (new["name"], new["latitude"], new["source"]) == ("Möge Tee 愿茶 ☕", 40.7, "osm")
    assert {c: new[c] for c in NOT_BUILD_OWNED} == {
        **dict.fromkeys(NOT_BUILD_OWNED),
        "is_airport": False,
        "not_yet_inspected": False,
    }
    linked = source(db, NEW_KEY)
    assert linked is not None and (linked["cafe_id"], linked["raw"]) == (NEW_CAFE_ID, {"new": 1})
    pending = source(db, PENDING_KEY)
    assert pending is not None and pending["cafe_id"] == CAONABO
    fields = db.execute(
        "select cafe_id, field, value, source_record_id, harvest_request_id"
        " from cafe_field_sources where source = 'osm' order by 1"
    ).fetchall()
    assert fields == [
        (CAONABO, "phone", "+1 555 0100", "node/473", 11),
        (NEW_CAFE_ID, "name", "Möge Tee 愿茶 ☕", "node/473", 11),
    ]
    # Every earlier row is still there; only Birch's name and the one empty link moved.
    after = snapshot(db)
    for table in LIVE_TABLES:
        assert set(before[table]) <= set(after[table]), f"{table} lost a row"
    differ = {
        (table, column)
        for table in LIVE_TABLES
        for key, row in before[table].items()
        for column in row
        if row[column] != after[table][key][column]
    }
    assert differ - {("cafes", "updated_at"), ("cafe_sources", "updated_at")} == {
        ("cafes", "name"),
        ("cafe_sources", "cafe_id"),
    }


def test_task473_cafes_and_rows_the_build_does_not_know_stay(db: Any) -> None:
    """A live cafe, link, field source or review missing from the build is never removed."""
    build = mirror(db)
    build.drop("places_build_cafes", lambda r: r["id"] == FOSTER)
    build.drop("places_build_sources", lambda r: r["cafe_id"] == FOSTER)
    build.rows["places_build_field_sources"] = []
    build.rows["places_build_reviews"] = []
    build.write(db)
    before = snapshot(db)
    assert call(db)["counts"] == counts_of()
    assert snapshot(db) == before


# --- criterion 2: id conflicts --------------------------------------------------------------


def _conflict_case(conn: Any, case: str) -> tuple[Build, list[Row]]:
    build = changed(conn)
    other = NEW_CAFE_ID - 1
    if case == "another-live-cafe":
        build.source(CAONABO_KEY)["cafe_id"] = STARBUCKS
        return build, [conflict(CAONABO_KEY, CAONABO, STARBUCKS)]
    if case == "a-new-cafe":
        build.source(CAONABO_KEY)["cafe_id"] = other
        build.add_cafe(other, ("osm", "node/474"))
        return build, [conflict(CAONABO_KEY, CAONABO, other)]
    if case == "dohmh-key-on-a-new-cafe":
        # The new cafe carries the camis that its live cafe holds (unique in cafes).
        moved_row = build.cafe(FOSTER)
        build.drop("places_build_cafes", lambda r: r["id"] == FOSTER)
        build.rows["places_build_cafes"].append({**moved_row, "id": other})
        build.source(FOSTER_KEY)["cafe_id"] = other
        return build, [conflict(FOSTER_KEY, FOSTER, other)]
    if case == "dohmh-key-on-a-live-cafe-without-camis":
        # Foster stays in the build through another key, and the build takes its camis away.
        build.add_source(("overture", "f2"), FOSTER)
        build.source(FOSTER_KEY)["cafe_id"] = CAONABO
        build.cafe(CAONABO)["camis"] = build.cafe(FOSTER)["camis"]
        build.cafe(FOSTER)["camis"] = None
        return build, [conflict(FOSTER_KEY, FOSTER, CAONABO)]
    if case == "dohmh-key-on-a-new-cafe-while-the-old-one-stays":
        build.add_source(("overture", "f2"), FOSTER)
        build.source(FOSTER_KEY)["cafe_id"] = other
        build.rows["places_build_cafes"].append({**build.cafe(FOSTER), "id": other})
        build.cafe(FOSTER)["camis"] = None
        return build, [conflict(FOSTER_KEY, FOSTER, other)]
    assert case == "two-dohmh-keys-swapped"
    one, two = build.cafe(FOSTER), build.cafe(BIRCH)
    one["camis"], two["camis"] = two["camis"], one["camis"]
    build.source(FOSTER_KEY)["cafe_id"] = BIRCH
    build.source(BIRCH_KEY)["cafe_id"] = FOSTER
    return build, [conflict(FOSTER_KEY, FOSTER, BIRCH), conflict(BIRCH_KEY, BIRCH, FOSTER)]


CONFLICT_CASES = (
    "another-live-cafe",
    "a-new-cafe",
    "dohmh-key-on-a-new-cafe",
    "two-dohmh-keys-swapped",
    "dohmh-key-on-a-live-cafe-without-camis",
    "dohmh-key-on-a-new-cafe-while-the-old-one-stays",
)


@pytest.mark.parametrize("case", CONFLICT_CASES)
def test_task473_criterion_2_a_live_link_is_never_moved(db: Any, case: str) -> None:
    build, expected = _conflict_case(db, case)
    build.write(db)
    keys = [(c["source"], c["source_id"]) for c in expected]
    before = [source(db, k) for k in keys]
    camis = {i: cafe(db, i)["camis"] for i in (FOSTER, BIRCH, CAONABO)}

    result = call(db)
    assert by_key(result["id_conflicts"]) == by_key(expected)
    assert [source(db, k) for k in keys] == before, "the whole live row stays"
    assert {i: cafe(db, i)["camis"] for i in (FOSTER, BIRCH, CAONABO)} == camis

    # The rest of the build is published, and a second run only repeats the conflicts.
    assert cafe(db, BIRCH)["name"] == "Birch Coffee"
    assert cafe(db, NEW_CAFE_ID)["name"] == "Möge Tee 愿茶 ☕"
    after = snapshot(db)
    again = call(db)
    assert moved(again) == NOTHING_MOVED
    assert by_key(again["id_conflicts"]) == by_key(expected)
    assert snapshot(db) == after


def test_task473_criterion_1_a_camis_whose_live_row_is_unlinked_moves_in_one_publish(
    db: Any,
) -> None:
    """No link holds it on Foster, so the build decides, and a second publish has nothing left."""
    build = changed(db)
    build.add_source(("overture", "f2"), FOSTER)
    build.source(FOSTER_KEY)["cafe_id"] = CAONABO
    build.cafe(CAONABO)["camis"] = build.cafe(FOSTER)["camis"]
    build.cafe(FOSTER)["camis"] = None
    build.write(db)
    db.execute(
        "update cafe_sources set cafe_id = null where (source, source_id) = (%s, %s)", FOSTER_KEY
    )
    first = call(db)
    assert first["id_conflicts"] == []
    assert first["counts"]["cafes"]["updated"] == 3  # Birch's name, Foster and Caonabo
    assert (cafe(db, FOSTER)["camis"], cafe(db, CAONABO)["camis"]) == (None, FOSTER_KEY[1])
    after = snapshot(db)
    assert call(db)["counts"] == counts_of()
    assert snapshot(db) == after


def test_task473_criterion_2_the_step_is_not_ok_on_a_conflict(db: Any) -> None:
    conflicting(db).write(db)
    result = run_step(PgClient(db))
    assert result.ok is False
    assert result.data["id_conflicts"] == [conflict(CAONABO_KEY, CAONABO, STARBUCKS)]
    linked = source(db, CAONABO_KEY)
    assert linked is not None and linked["cafe_id"] == CAONABO


def test_task473_a_link_the_build_no_longer_makes_stays(db: Any) -> None:
    """The key is held for review in this build; its live link is not emptied."""
    build = mirror(db)
    build.add_source(("osm", "way/10"), STARBUCKS)  # Starbucks keeps a source row
    build.source(STARBUCKS_KEY)["cafe_id"] = None
    build.write(db)
    call(db)
    linked = source(db, STARBUCKS_KEY)
    assert linked is not None and linked["cafe_id"] == STARBUCKS


# --- criterion 3: columns the build owns, and the others ------------------------------------


def test_task473_criterion_3_owner_set_columns_survive_a_name_change(db: Any) -> None:
    build = mirror(db)
    build.cafe(BIRCH)["name"] = "Birch Coffee"
    build.write(db)
    assert call(db)["counts"] == counts_of(cafes={"updated": 1})
    row = cafe(db, BIRCH)
    assert row["name"] == "Birch Coffee"
    assert (row["chain"], row["match_exclude"], row["work_friendly"]) == ("X", "generic_name", True)
    assert {c: row[c] for c in OWNER_SET} == OWNER_SET


@pytest.mark.parametrize("column", OWNED)
def test_task473_criterion_3_each_build_owned_column_follows_the_build(
    db: Any, column: str
) -> None:
    """Also to a value where live is null, and to null where live has a value."""
    kind = COLUMNS["places_build_cafes"][column]
    value: Any = {"double precision": 40.123456789, "date": "2026-12-29"}.get(kind, "Tëst 茶 'q'")
    if column != "name":  # never null
        db.execute(f"update cafes set {column} = null where id = %s", (CAONABO,))
    build = mirror(db)
    build.cafe(CAONABO)[column] = value
    build.write(db)
    before = cafe(db, CAONABO)
    assert call(db)["counts"] == counts_of(cafes={"updated": 1})
    after = cafe(db, CAONABO)
    assert after.pop(column) == value
    before.pop(column)
    assert {**after, "updated_at": 0} == {**before, "updated_at": 0}, "another column moved"
    if column == "name":
        return
    db.execute("update places_build_cafes set " + column + " = null where id = %s", (CAONABO,))
    assert call(db)["counts"] == counts_of(cafes={"updated": 1})
    assert cafe(db, CAONABO)[column] is None
    assert call(db)["counts"] == counts_of()


# --- criterion 4: dry run -------------------------------------------------------------------


@pytest.mark.parametrize("make", [mirror, changed, conflicting])
def test_task473_criterion_4_dry_run_counts_as_a_real_run_and_writes_nothing(
    db: Any, make: Callable[[Any], Build]
) -> None:
    make(db).write(db)
    before = snapshot(db)
    dry = call(db, dry_run=True)
    assert snapshot(db) == before
    real = call(db)
    assert dry["counts"] == real["counts"]
    assert by_key(dry["id_conflicts"]) == by_key(real["id_conflicts"])
    assert (snapshot(db) == before) is (make is mirror)


def test_task473_criterion_4_the_step_dry_run(db: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    changed(db).write(db)
    before = snapshot(db)
    monkeypatch.setenv(DRY, "1")
    dry = run_step(PgClient(db))
    assert dry.ok, dry.summary
    assert dry.data["counts"] == CHANGED_COUNTS
    assert snapshot(db) == before
    monkeypatch.delenv(DRY)
    real = run_step(PgClient(db))
    assert real.ok, real.summary
    assert real.data["counts"] == CHANGED_COUNTS
    assert cafe(db, BIRCH)["name"] == "Birch Coffee"
    again = run_step(PgClient(db))
    assert again.ok, again.summary
    assert again.data["counts"] == counts_of()


# --- criterion 5: who may call it, and no DELETE --------------------------------------------


@pytest.mark.parametrize("role", ["anon", "authenticated"])
@pytest.mark.parametrize("dry_run", ["true", "false"])
def test_task473_criterion_5_clients_get_permission_denied(
    db: Any, role: str, dry_run: str
) -> None:
    changed(db).write(db)
    before = snapshot(db)
    sql = f"select places_publish('{BUILD_ID}'::uuid, {dry_run})"
    assert _as(db, role, sql) == ("error", DENIED)
    assert snapshot(db) == before
    assert _as(db, "service_role", sql)[0] == "ok"


def test_task473_criterion_5_execute_privileges_and_definition(db: Any) -> None:
    allowed = {
        role
        for role in ("anon", "authenticated", "service_role")
        if _scalar(db, "select has_function_privilege(%s, %s, 'EXECUTE')", (role, SIGNATURE))
    }
    assert allowed == {"service_role"}
    public = "select count(*) from pg_proc p, aclexplode(p.proacl) a where p.oid = %s::regprocedure"
    assert _scalar(db, public + " and a.grantee = 0", (SIGNATURE,)) == 0
    definer, config, returns = db.execute(
        "select prosecdef, proconfig, prorettype::regtype::text from pg_proc"
        " where oid = %s::regprocedure",
        (SIGNATURE,),
    ).fetchone()
    assert definer is True
    assert returns == "jsonb"
    # A security definer function must not resolve names through the caller's path.
    assert any(c.startswith("search_path=") for c in config or [])


def test_task473_criterion_5_no_delete_in_the_function_source(db: Any) -> None:
    text = _scalar(db, "select prosrc from pg_proc where oid = %s::regprocedure", (SIGNATURE,))
    code = re.sub(r"--[^\n]*|/\*.*?\*/", " ", text, flags=re.DOTALL)
    assert code.strip()
    assert re.findall(r"\b(?:delete|truncate|drop)\b", code, flags=re.IGNORECASE) == []


# --- task 469 note 1: raw is never overwritten by {} ----------------------------------------


def test_task473_a_live_raw_is_never_overwritten_by_an_empty_one(db: Any) -> None:
    """On a linked key, on a link that is filled, and on a pinned key with no record."""
    build = mirror(db)
    for row in build.rows["places_build_sources"]:
        row["raw"] = {}
    build.source(PENDING_KEY)["cafe_id"] = CAONABO
    build.write(db)
    raws = "select source, source_id, raw from cafe_sources order by 1, 2"
    before = db.execute(raws).fetchall()
    assert all(raw for _, _, raw in before)
    assert call(db)["counts"] == counts_of(cafe_sources={"updated": 1})
    assert db.execute(raws).fetchall() == before


def test_task473_a_new_key_may_have_an_empty_raw(db: Any) -> None:
    build = mirror(db)
    build.add_cafe(NEW_CAFE_ID, ("dohmh", "99999999"), camis="99999999")
    build.source(("dohmh", "99999999"))["raw"] = {}
    build.write(db)
    call(db)
    row = source(db, ("dohmh", "99999999"))
    assert row is not None and (row["cafe_id"], row["raw"]) == (NEW_CAFE_ID, {})


# --- task 469 note 2: an incomplete build is refused ----------------------------------------


def _incomplete(conn: Any, case: str) -> Build:
    build = changed(conn)
    if case == "every-source-row-missing":
        build.rows["places_build_sources"] = []
        build.rows["places_build_reviews"] = []
    elif case == "one-new-cafe-without-source-rows":
        build.drop("places_build_sources", lambda r: r["cafe_id"] == NEW_CAFE_ID)
    elif case == "one-live-cafe-without-source-rows":
        build.drop("places_build_sources", lambda r: r["cafe_id"] == BIRCH)
    elif case == "no-cafe-row":
        build.rows["places_build_cafes"] = []
    elif case == "a-new-cafe-row-missing":
        build.drop("places_build_cafes", lambda r: r["id"] == NEW_CAFE_ID)
        build.rows["places_build_field_sources"] = []
        build.rows["places_build_reviews"] = []
    else:
        assert case == "a-live-cafe-row-missing"
        build.drop("places_build_cafes", lambda r: r["id"] == BIRCH)
    return build


@pytest.mark.parametrize("dry_run", [False, True])
@pytest.mark.parametrize(
    "case",
    [
        "every-source-row-missing",
        "one-new-cafe-without-source-rows",
        "one-live-cafe-without-source-rows",
        "no-cafe-row",
        "a-new-cafe-row-missing",
        "a-live-cafe-row-missing",
    ],
)
def test_task473_an_incomplete_build_is_refused(db: Any, case: str, dry_run: bool) -> None:
    _incomplete(db, case).write(db)
    before = snapshot(db)
    with pytest.raises(_psycopg().Error):
        call(db, dry_run=dry_run)
    assert snapshot(db) == before
    assert run_step(PgClient(db)).ok is False
    assert snapshot(db) == before


def test_task473_source_rows_of_another_build_do_not_make_a_build_whole(db: Any) -> None:
    build = changed(db)
    build.drop("places_build_sources", lambda r: r["cafe_id"] == NEW_CAFE_ID)
    build.write(db)
    other = Build()
    other.add_source(NEW_KEY, NEW_CAFE_ID)
    other.write(db, OTHER_BUILD)
    before = snapshot(db)
    with pytest.raises(_psycopg().Error):
        call(db)
    assert snapshot(db) == before


@pytest.mark.parametrize("build_id", [OTHER_BUILD, None])
def test_task473_an_unknown_build_is_refused(db: Any, build_id: str | None) -> None:
    changed(db).write(db)
    before = snapshot(db)
    with pytest.raises(_psycopg().Error):
        call(db, build_id)
    assert snapshot(db) == before


@pytest.mark.parametrize("ids", [(BUILD_ID, OTHER_BUILD), (OTHER_BUILD, BUILD_ID)])
def test_task473_the_step_refuses_two_builds(db: Any, ids: tuple[str, str]) -> None:
    """Which one is the latest is unknown. The other id is past the first capped page."""
    changed(db).write(db, ids[0])
    second = Build()
    second.add_cafe(BIRCH, BIRCH_KEY)
    second.write(db, ids[1])
    before = snapshot(db)
    assert run_step(PgClient(db, cap=2)).ok is False
    assert snapshot(db) == before


def test_task473_the_step_with_no_build_is_not_ok(db: Any) -> None:
    before = snapshot(db)
    assert run_step(PgClient(db)).ok is False
    assert snapshot(db) == before


# --- task 469 note 3: a cafe without a name -------------------------------------------------


def _unnamed(build: Build, key: tuple[str, str], cafe_id: int) -> None:
    """What ``places_build`` leaves of a pinned cafe with no record: a bare source row."""
    build.add_source(key, cafe_id, name=None, raw={})


def test_task473_an_unnamed_live_cafe_keeps_its_rows(db: Any) -> None:
    build = mirror(db)
    build.drop("places_build_cafes", lambda r: r["id"] == STARBUCKS)
    build.source(STARBUCKS_KEY).update(name=None, raw={})
    _unnamed(build, ("overture", "t473-gone"), STARBUCKS)
    build.write(db)
    before = snapshot(db)
    result = call(db)
    assert result["counts"] == counts_of(cafe_sources={"inserted": 1})
    assert result["id_conflicts"] == []
    after = snapshot(db)
    assert after["cafes"] == before["cafes"]
    assert before["cafe_sources"].items() <= after["cafe_sources"].items()
    added = source(db, ("overture", "t473-gone"))
    assert added is not None and added["cafe_id"] == STARBUCKS
    assert call(db)["counts"] == counts_of()


@pytest.mark.parametrize("live_row", [False, True], ids=["key-not-live", "key-live-unlinked"])
def test_task473_an_unnamed_cafe_that_is_not_live_is_no_error_and_no_new_cafe(
    db: Any, live_row: bool
) -> None:
    """Pinned by hand before it was ever published, so its id cannot be linked yet."""
    build = changed(db)
    key = ("overture", "t473-gone")
    if live_row:
        row = {"source": key[0], "source_id": key[1], "raw": {"kept": 1}}
        insert(db, "cafe_sources", [row])
    _unnamed(build, key, NEW_CAFE_ID - 5)
    build.write(db)
    result = call(db)
    assert result["id_conflicts"] == []
    assert result["counts"]["cafes"] == CHANGED_COUNTS["cafes"]
    assert _scalar(db, "select count(*) from cafes where id = %s", (NEW_CAFE_ID - 5,)) == 0
    row_after = source(db, key)
    assert (row_after or {}).get("cafe_id") is None
    if live_row:
        assert row_after is not None and row_after["raw"] == {"kept": 1}
    after = snapshot(db)
    assert call(db)["counts"] == counts_of()
    assert snapshot(db) == after
    assert run_step(PgClient(db)).ok is True


# --- field sources and reviews are only added -----------------------------------------------


def test_task473_a_field_source_is_never_updated(db: Any) -> None:
    build = mirror(db)
    for row in build.rows["places_build_field_sources"]:
        row.update(value="other", source_record_id="other", notes="other", harvest_request_id=11)
    build.add_field(FOSTER, "name", "another source of the same field")
    build.write(db)
    before = snapshot(db)["cafe_field_sources"]
    assert call(db)["counts"] == counts_of(cafe_field_sources={"inserted": 1})
    after = snapshot(db)["cafe_field_sources"]
    assert before.items() <= after.items()
    assert len(after) == len(before) + 1


def test_task473_a_review_is_never_reopened_changed_or_repeated(db: Any) -> None:
    """Reviews settled by hand stay settled; a null candidate counts as a value."""
    pending = "(source, source_id) = (%s, %s)"
    for status, candidate in (("rejected", 489), ("merged", 573), ("new", 904)):
        db.execute(
            f"update cafe_match_reviews set status = %s, resolved_at = '2026-12-01' where {pending}"
            " and candidate_cafe_id = %s",
            (status, *PENDING_KEY, candidate),
        )
    build = mirror(db)
    for row in build.rows["places_build_reviews"]:
        row.update(status="pending", score=1, reasons={"rule": "other"})
    assert any(r["candidate_cafe_id"] is None for r in build.rows["places_build_reviews"])
    build.add_review(PENDING_KEY, None)  # a new candidate value for a known key
    build.write(db)
    before = snapshot(db)["cafe_match_reviews"]
    assert call(db)["counts"] == counts_of(cafe_match_reviews={"inserted": 1})
    after = snapshot(db)["cafe_match_reviews"]
    assert before.items() <= after.items()
    assert len(after) == len(before) + 1
    assert call(db)["counts"] == counts_of()


# --- a failure part-way ----------------------------------------------------------------------


@pytest.mark.parametrize("table", LIVE_TABLES)
def test_task473_a_failure_part_way_leaves_nothing_half_written(db: Any, table: str) -> None:
    """Every insert into one live table fails, whichever is written last."""
    changed(db).write(db)
    db.execute(
        "create function t473_refuse() returns trigger language plpgsql as"
        " $$ begin raise exception 'sb_secret_do_not_print'; end $$"
    )
    db.execute(
        f"create trigger t473 before insert on {table} for each row execute function t473_refuse()"
    )
    before = snapshot(db)
    with pytest.raises(_psycopg().Error):
        call(db)
    assert snapshot(db) == before
    assert run_step(PgClient(db)).ok is False  # run_step refuses the secret in its text
    assert snapshot(db) == before
    db.execute(f"drop trigger t473 on {table}")
    assert call(db)["counts"] == CHANGED_COUNTS


# --- sweep: the build of the recorded sources ------------------------------------------------


def _seed_recorded(conn: Any) -> tuple[Build, list[Row], int]:
    """The recorded build, and live tables as they were before it: the pinned cafes with some
    older values and owner-set columns, their links, some links empty and three elsewhere.

    Returns the build, the planted conflicts and the number of empty links.
    """
    recorded = _cached(60)
    build = Build()
    build.rows = recorded.expected()
    unnamed = {r["id"] for r in build.rows["places_build_cafes"] if r["name"] is None}
    build.rows["places_build_cafes"] = [
        r for r in build.rows["places_build_cafes"] if r["id"] not in unnamed
    ]
    requests = {r["harvest_request_id"] for r in build.rows["places_build_field_sources"]}
    insert(
        conn,
        "harvest_requests",
        [
            {"id": i, "provider": "overture", "request_key": f"t473-{i}"}
            for i in sorted(requests - {None, 11})
        ],
    )
    pins = {(p["source"], p["source_id"]): p["cafe_id"] for p in recorded.inputs["cafe_identity"]}
    live_ids = sorted(set(pins.values()))
    made = {r["id"]: r for r in build.rows["places_build_cafes"]}
    cafes = []
    for i, cafe_id in enumerate(live_ids):
        row = {"id": cafe_id, "name": f"cafe {cafe_id}", **made.get(cafe_id, {})}
        if i % 5 == 0:
            row |= {"name": "OLD NAME", "address": None, "last_inspection_date": "2020-01-01"}
        if i % 3 == 0:
            row |= OWNER_SET
        cafes.append(row)
    insert(conn, "cafes", cafes)
    conflicts, fills, sources = [], 0, []
    for i, (key, cafe_id) in enumerate(sorted(pins.items())):
        row = dict(build.source(key))
        row["raw"] = row["raw"] or {"kept": 1}
        if i in (4, 40, 80):
            row["cafe_id"] = next(c for c in live_ids if c != cafe_id)
            conflicts.append(conflict(key, row["cafe_id"], cafe_id))
        elif i % 7 == 0:
            row["cafe_id"], fills = None, fills + 1
        sources.append(row)
    insert(conn, "cafe_sources", sources)
    return build, conflicts, fills


def test_task473_sweep_the_recorded_build_publishes_as_computed(empty: Any) -> None:
    conn = empty
    build, conflicts, fills = _seed_recorded(conn)
    build.write(conn)
    owned = ", ".join(f"b.{c}" for c in OWNED), ", ".join(f"c.{c}" for c in OWNED)
    differing = (
        "select count(*) from places_build_cafes b join cafes c on c.id = b.id"
        f" where ({owned[0]}) is distinct from ({owned[1]})"
    )
    before = snapshot(conn)
    old, links = before["cafes"], before["cafe_sources"]
    stale = _scalar(conn, differing)
    new_cafes = {r["id"] for r in build.rows["places_build_cafes"]} - {int(i) for i in old}
    assert stale > 30 and new_cafes and fills > 20 and len(conflicts) == 3

    dry = call(conn, dry_run=True)
    assert snapshot(conn) == before
    real = call(conn)
    assert (
        dry["counts"]
        == real["counts"]
        == counts_of(
            cafes={"inserted": len(new_cafes), "updated": stale},
            cafe_sources={
                "inserted": len(build.rows["places_build_sources"]) - len(links),
                "updated": fills,
                "id_conflicts": 3,
            },
            cafe_field_sources={"inserted": len(build.rows["places_build_field_sources"])},
            cafe_match_reviews={"inserted": len(build.rows["places_build_reviews"])},
        )
    )
    assert by_key(dry["id_conflicts"]) == by_key(real["id_conflicts"]) == by_key(conflicts)

    # Every built cafe is live as built; nothing the build does not own moved.
    after = snapshot(conn)
    assert _scalar(conn, differing) == 0
    assert {int(i) for i in after["cafes"]} == {int(i) for i in old} | new_cafes
    kept = (*NOT_BUILD_OWNED, "created_at")
    for cafe_id, row in old.items():
        assert {c: after["cafes"][cafe_id][c] for c in kept} == {c: row[c] for c in kept}
    for row_id, row in links.items():
        now = after["cafe_sources"][row_id]
        assert now["raw"] == row["raw"]
        assert row["cafe_id"] in (None, now["cafe_id"]), "a live link was moved"
    linked = {(r["source"], r["source_id"]): r["cafe_id"] for r in after["cafe_sources"].values()}
    wanted = {
        (r["source"], r["source_id"]): r["cafe_id"] for r in build.rows["places_build_sources"]
    }
    wanted |= {(c["source"], c["source_id"]): c["live_cafe_id"] for c in conflicts}
    assert linked == wanted

    again = call(conn)
    assert moved(again) == NOTHING_MOVED
    assert by_key(again["id_conflicts"]) == by_key(conflicts)
    assert snapshot(conn) == after
