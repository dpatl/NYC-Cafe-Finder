"""Acceptance tests for task 272 (viewer select-only access), executed on a real Postgres.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
Each test gets a fresh schema built from the committed migrations the task 54 harness uses
plus ``cafe_profiles`` and ``cafe_profiles_work_friendly``. The factory tables, which have
no committed ``create table``, are created as one-column stubs with RLS on, so the
migration's ``revoke`` on each of them has a table to act on.

As on Supabase, the roles ``anon``, ``authenticated`` and ``service_role`` exist and the
schema's default privileges grant ALL on new tables to them, so before the migration anon
can insert, update, delete and truncate everything (the live state on 2026-12-28). The
migration is then run as committed, with ``public.`` and ``'public'`` pointed at the test
schema. Seeded ids start at 272001.

Checked: criterion 2 (policies), 3 (anon counts equal the owner's), 4 (writes fail with
42501), 5 (no write privilege on any base table, as a sweep), 6 (service-only tables read
0 rows or are denied; cafe_profiles still shows its linked rows), 7 (hidden columns
denied, granted columns readable, as a sweep over every column), 8 (owner row counts
unchanged), the extra criterion (no policy on cafe_sources), service_role privileges
unchanged, re-applying is a no-op, and a failed apply leaves nothing behind.
"""

from __future__ import annotations

import importlib
import re
import uuid
from collections.abc import Iterator
from typing import Any

import pytest

from tests.test_migrations_viewer_policies import (
    ALL_BASE_TABLES,
    DOCUMENT_COLUMNS,
    DOCUMENT_HIDDEN,
    FACTORY_TABLES,
    MIGRATION_NAME,
    REVIEW_COLUMNS,
    REVIEW_HIDDEN,
    SERVICE_ONLY_TABLES,
    VIEWER_TABLES,
)
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

SUPABASE_ROLES = ("anon", "authenticated", "service_role")
CLIENT_ROLES = ("anon", "authenticated")
WRITE_PRIVILEGES = ("INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER")
INSUFFICIENT_PRIVILEGE = "42501"
PROFILE_MIGRATIONS = ("cafe_profiles", "cafe_profiles_work_friendly")


def _one(name: str) -> str:
    found = sorted(p.name for p in MIGRATIONS.glob(f"*_{name}.sql"))
    assert len(found) == 1, f"expected one *_{name}.sql migration, found {found}"
    return found[0]


_PUBLIC_PATH = re.compile(r"(set\s+search_path\s*(?:=|to)\s*)public\b", re.IGNORECASE)


def _in_schema(sql: str, schema: str) -> str:
    sql = _PUBLIC_PATH.sub(lambda m: m.group(1) + schema, sql)
    sql = re.sub(r'\b(?:"public"|public)\.', f"{schema}.", sql, flags=re.IGNORECASE)
    return re.sub(r"'public'", f"'{schema}'", sql)


def _viewer_sql(schema: str) -> str:
    return _in_schema((MIGRATIONS / _one(MIGRATION_NAME)).read_text(encoding="utf-8"), schema)


def _seed(conn: Any) -> None:
    ex = conn.execute
    for i in range(3):
        ex(
            "insert into cafes (id, name) overriding system value values (%s, %s)",
            (272001 + i, f"T272 Cafe {i}"),
        )
    ex(
        "insert into content_creators (id, name) overriding system value"
        " values (272001, 'T272 creator'), (272002, 'Créatrice ☕')"
    )
    for i in range(4):
        ex(
            "insert into documents (id, source_type, source_name, url, body, raw_meta,"
            " creator_id) overriding system value values (%s, 'reddit', 'reddit', %s,"
            " 'T272-SECRET-BODY', '{\"k\": \"T272-SECRET-META\"}'::jsonb, 272001)",
            (272001 + i, f"https://www.reddit.com/r/nyc/comments/t272{i}/"),
        )
    for i in range(5):
        ex(
            "insert into cafe_mentions (id, document_id, cafe_id, raw_name, needs_review)"
            " overriding system value values (%s, %s, %s, %s, false)",
            (272001 + i, 272001 + i % 4, 272001 + i % 3, f"T272 raw {i}"),
        )
    ex(
        "insert into cafe_sources (id, cafe_id, source, source_id, name) overriding system"
        " value values (272001, 272001, 'osm', 'node/272001', 'T272'),"
        " (272002, null, 'overture', 't272-ov', 'T272 ov')"
    )
    ex(
        "insert into cafe_match_reviews (id, source, source_id, candidate_cafe_id, score,"
        " status) overriding system value values (272001, 'overture', 't272-ov', 272001,"
        " 0.8, 'pending'), (272002, 'overture', 't272-ov', null, null, 'rejected')"
    )
    ex("insert into harvest_requests (provider) values ('reddit_json')")
    ex(
        "insert into cafe_field_sources (cafe_id, field, value, source)"
        " values (272001, 'name', 'T272', 'dohmh')"
    )
    ex("insert into _cafes_raw (payload) values ('{}'::jsonb)")
    for name in FACTORY_TABLES:
        ex(f"insert into {name} (id) values (1)")
    ex("select refresh_cafe_profiles()")


@pytest.fixture()
def built() -> Iterator[tuple[Any, str]]:
    """A schema in the pre-migration state (everything granted to the client roles)."""
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t272_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        for role in SUPABASE_ROLES:
            conn.execute(
                "do $$ begin if not exists (select 1 from pg_roles where rolname = '"
                + role
                + "') then create role "
                + role
                + " nologin; end if; end $$"
            )
        conn.execute(f"create schema {schema}")
        conn.execute(f"set search_path to {schema}")
        roles = ", ".join(SUPABASE_ROLES)
        conn.execute(f"grant usage on schema {schema} to {roles}")
        conn.execute(f"alter default privileges in schema {schema} grant all on tables to {roles}")
        conn.execute(
            f"alter default privileges in schema {schema} grant all on functions to {roles}"
        )
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        for name in PROFILE_MIGRATIONS:
            sql = (MIGRATIONS / _one(name)).read_text(encoding="utf-8")
            conn.execute(_in_schema(sql, schema))
        for name in FACTORY_TABLES:
            conn.execute(f"create table if not exists {name} (id bigint primary key)")
            conn.execute(f"alter table {name} enable row level security")
        # cafe_profiles revoked its own grants; every other table holds ALL for the clients.
        _seed(conn)
        yield conn, schema
    finally:
        conn.execute("reset role")
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


@pytest.fixture()
def migrated(built: tuple[Any, str]) -> tuple[Any, str]:
    conn, schema = built
    conn.execute(_viewer_sql(schema))
    return conn, schema


def _scalar(conn: Any, sql: str, params: tuple[Any, ...] = ()) -> Any:
    row = conn.execute(sql, params).fetchone()
    assert row is not None
    return row[0]


def _counts(conn: Any, tables: tuple[str, ...]) -> dict[str, int]:
    return {t: _scalar(conn, f"select count(*) from {t}") for t in tables}


def _as(conn: Any, role: str, sql: str) -> tuple[str, Any]:
    """Run ``sql`` as ``role`` in a rolled-back transaction: ("ok", rows) or ("error", sqlstate)."""
    psycopg = importlib.import_module("psycopg")
    conn.execute("begin")
    try:
        conn.execute(f"set local role {role}")
        cur = conn.execute(sql)
        rows = cur.fetchall() if cur.description else cur.rowcount
        return "ok", rows
    except psycopg.Error as exc:
        return "error", exc.sqlstate
    finally:
        conn.execute("rollback")


def _base_tables(conn: Any) -> list[str]:
    return [
        r[0]
        for r in conn.execute(
            "select relname from pg_class where relnamespace = current_schema()::regnamespace"
            " and relkind in ('r', 'p') order by 1"
        ).fetchall()
    ]


def _policies(conn: Any) -> list[tuple[str, str, str, list[str], str]]:
    return [
        (r[0], r[1], r[2], sorted(r[3]), r[4])
        for r in conn.execute(
            "select tablename, policyname, cmd, roles::text[], qual from pg_policies"
            " where schemaname = current_schema() order by 1, 2"
        ).fetchall()
    ]


def _privileges(conn: Any, role: str) -> set[tuple[str, str]]:
    return {
        (t, p)
        for t in _base_tables(conn)
        for p in ("SELECT", *WRITE_PRIVILEGES)
        if _scalar(conn, "select has_table_privilege(%s, %s, %s)", (role, t, p))
    }


# --- harness sanity: the starting state is the live one ------------------------------


def test_task272_harness_builds_every_live_base_table(built: tuple[Any, str]) -> None:
    conn, _ = built
    assert set(_base_tables(conn)) == set(ALL_BASE_TABLES)


def test_task272_harness_anon_can_write_before_the_migration(built: tuple[Any, str]) -> None:
    conn, _ = built
    assert _scalar(conn, "select has_table_privilege('anon', 'cafes', 'TRUNCATE')")
    outcome, _ = _as(conn, "anon", "truncate cafe_sources cascade")
    assert outcome == "ok", "TRUNCATE ignores RLS: this is the hole the task closes"


# --- criterion 2 and the extra criterion ---------------------------------------------


def test_task272_criterion_2_exactly_the_five_select_policies(migrated: tuple[Any, str]) -> None:
    conn, _ = migrated
    policies = _policies(conn)
    viewer = [p for p in policies if p[0] != "cafe_profiles"]
    assert viewer == [
        (t, f"{t}_viewer_select", "SELECT", ["anon", "authenticated"], "true")
        for t in sorted(VIEWER_TABLES)
    ]
    assert not [p for p in policies if p[2] in ("INSERT", "UPDATE", "DELETE", "ALL")]


def test_task272_criterion_2_cafe_profiles_policy_unchanged(built: tuple[Any, str]) -> None:
    conn, schema = built
    before = [p for p in _policies(conn) if p[0] == "cafe_profiles"]
    conn.execute(_viewer_sql(schema))
    after = [p for p in _policies(conn) if p[0] == "cafe_profiles"]
    assert before == after
    assert [p[1] for p in after] == ["cafe_profiles_read_linked"]


def test_task272_extra_criterion_no_policy_on_cafe_sources(migrated: tuple[Any, str]) -> None:
    conn, _ = migrated
    assert not [p for p in _policies(conn) if p[0] == "cafe_sources"]
    assert _scalar(conn, "select relrowsecurity from pg_class where oid = 'cafe_sources'::regclass")


# --- criterion 3 and 8 -----------------------------------------------------------------


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task272_criterion_3_client_counts_equal_owner_counts(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    owner = _counts(conn, VIEWER_TABLES)
    assert all(n > 0 for n in owner.values()), owner
    for table, n in owner.items():
        outcome, rows = _as(conn, role, f"select count(*) from {table}")
        assert outcome == "ok", (table, rows)
        assert rows == [(n,)], (table, rows, n)


def test_task272_criterion_8_owner_row_counts_unchanged(built: tuple[Any, str]) -> None:
    conn, schema = built
    before = _counts(conn, ALL_BASE_TABLES)
    conn.execute(_viewer_sql(schema))
    assert _counts(conn, ALL_BASE_TABLES) == before


# --- criterion 4 -----------------------------------------------------------------------

_WRITES = [
    ("insert_cafes", "insert into cafes (name) values ('x')"),
    (
        "update_mentions",
        "update cafe_mentions set sentiment = sentiment"
        " where id = (select min(id) from cafe_mentions)",
    ),
    ("update_cafes_all", "update cafes set name = name"),
    ("delete_documents", "delete from documents"),
    ("insert_creator", "insert into content_creators (name) values ('x')"),
    ("update_reviews", "update cafe_match_reviews set status = 'merged'"),
    *[(f"truncate_{t}", f"truncate {t} cascade") for t in ALL_BASE_TABLES],
    ("insert_cafe_sources", "insert into cafe_sources (source, source_id) values ('osm', 'x')"),
    ("insert_factory_runs", "insert into factory_runs (id) values (2)"),
]


@pytest.mark.parametrize("role", CLIENT_ROLES)
@pytest.mark.parametrize(("label", "sql"), _WRITES, ids=[w[0] for w in _WRITES])
def test_task272_criterion_4_client_writes_fail_with_42501(
    migrated: tuple[Any, str], role: str, label: str, sql: str
) -> None:
    conn, _ = migrated
    before = _counts(conn, ALL_BASE_TABLES)
    outcome, detail = _as(conn, role, sql)
    assert (outcome, detail) == ("error", INSUFFICIENT_PRIVILEGE), (label, outcome, detail)
    assert _counts(conn, ALL_BASE_TABLES) == before


# --- criterion 5 (sweep) ---------------------------------------------------------------


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task272_criterion_5_no_write_privilege_on_any_base_table(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    held = {(t, p) for t, p in _privileges(conn, role) if p != "SELECT"}
    assert held == set(), sorted(held)


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task272_spec_table_level_select_only_where_granted(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    selects = {t for t, p in _privileges(conn, role) if p == "SELECT"}
    assert selects == {"cafes", "cafe_mentions", "content_creators", "cafe_profiles"}


def test_task272_spec_service_role_privileges_unchanged(built: tuple[Any, str]) -> None:
    conn, schema = built
    before = _privileges(conn, "service_role")
    conn.execute(_viewer_sql(schema))
    assert _privileges(conn, "service_role") == before


# --- criterion 6 -----------------------------------------------------------------------


@pytest.mark.parametrize("role", CLIENT_ROLES)
@pytest.mark.parametrize("table", SERVICE_ONLY_TABLES)
def test_task272_criterion_6_service_only_tables_read_nothing(
    migrated: tuple[Any, str], role: str, table: str
) -> None:
    conn, _ = migrated
    assert _scalar(conn, f"select count(*) from {table}") > 0, "seed rows exist"
    outcome, detail = _as(conn, role, f"select count(*) from {table}")
    # The spec's criterion says "returns 0"; with every grant revoked Postgres answers 42501.
    assert (outcome, detail) in (("ok", [(0,)]), ("error", INSUFFICIENT_PRIVILEGE)), detail
    outcome, detail = _as(conn, role, f"select * from {table}")
    assert (outcome, detail) in (("ok", []), ("error", INSUFFICIENT_PRIVILEGE)), detail


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task272_criterion_6_cafe_profiles_still_shows_linked_rows(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    linked = _scalar(conn, "select count(*) from cafe_profiles where linked")
    assert linked > 0
    assert _as(conn, role, "select count(*) from cafe_profiles") == ("ok", [(linked,)])


# --- criterion 7 -----------------------------------------------------------------------


@pytest.mark.parametrize("role", CLIENT_ROLES)
@pytest.mark.parametrize(
    ("table", "column"),
    [
        *(("documents", c) for c in DOCUMENT_HIDDEN),
        *(("cafe_match_reviews", c) for c in REVIEW_HIDDEN),
    ],
)
def test_task272_criterion_7_hidden_columns_denied(
    migrated: tuple[Any, str], role: str, table: str, column: str
) -> None:
    conn, _ = migrated
    assert _as(conn, role, f"select {column} from {table} limit 1") == (
        "error",
        INSUFFICIENT_PRIVILEGE,
    )


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task272_criterion_7_select_star_on_documents_denied(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    assert _as(conn, role, "select * from documents") == ("error", INSUFFICIENT_PRIVILEGE)
    # Nor can a filter or ordering on a hidden column probe its contents.
    probe = "select id from documents where body like 'T272-SECRET%'"
    assert _as(conn, role, probe) == ("error", INSUFFICIENT_PRIVILEGE)


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task272_criterion_7_viewer_queries_succeed(migrated: tuple[Any, str], role: str) -> None:
    """The exact column lists and filters the viewer's ``supabase-source.ts`` sends."""
    conn, _ = migrated
    doc_cols = ", ".join(sorted(DOCUMENT_COLUMNS))
    outcome, rows = _as(conn, role, f"select {doc_cols} from documents order by id")
    assert outcome == "ok" and len(rows) == 4, rows
    assert "T272-SECRET" not in repr(rows)
    review_cols = ", ".join(sorted(REVIEW_COLUMNS))
    outcome, rows = _as(
        conn,
        role,
        f"select {review_cols} from cafe_match_reviews where status = 'pending'"
        " and candidate_cafe_id is not null order by id",
    )
    assert outcome == "ok" and len(rows) == 1, rows
    for sql in (
        "select * from cafes order by id",
        "select * from content_creators order by id",
        "select * from cafe_mentions where superseded_at is null order by id",
    ):
        outcome, rows = _as(conn, role, sql)
        assert outcome == "ok" and rows, (sql, rows)


@pytest.mark.parametrize("role", CLIENT_ROLES)
@pytest.mark.parametrize(
    ("table", "allowed"),
    [("documents", DOCUMENT_COLUMNS), ("cafe_match_reviews", REVIEW_COLUMNS)],
)
def test_task272_criterion_7_column_privilege_sweep(
    migrated: tuple[Any, str], role: str, table: str, allowed: frozenset[str]
) -> None:
    conn, _ = migrated
    columns = [
        r[0]
        for r in conn.execute(
            "select column_name from information_schema.columns"
            " where table_schema = current_schema() and table_name = %s",
            (table,),
        ).fetchall()
    ]
    assert allowed <= set(columns)
    readable = {
        c
        for c in columns
        if _scalar(conn, "select has_column_privilege(%s, %s, %s, 'SELECT')", (role, table, c))
    }
    assert readable == set(allowed), (sorted(readable - allowed), sorted(allowed - readable))
    for c in columns:
        for priv in ("INSERT", "UPDATE", "REFERENCES"):
            assert not _scalar(
                conn, "select has_column_privilege(%s, %s, %s, %s)", (role, table, c, priv)
            ), (table, c, priv)


# --- re-runnable, and atomic -----------------------------------------------------------


def test_task272_spec_reapplying_changes_nothing(migrated: tuple[Any, str]) -> None:
    conn, schema = migrated
    state = (_policies(conn), _privileges(conn, "anon"), _privileges(conn, "authenticated"))
    counts = _counts(conn, ALL_BASE_TABLES)
    conn.execute(_viewer_sql(schema))
    assert (_policies(conn), _privileges(conn, "anon"), _privileges(conn, "authenticated")) == state
    assert _counts(conn, ALL_BASE_TABLES) == counts


def test_task272_spec_failed_apply_leaves_nothing_half_written(built: tuple[Any, str]) -> None:
    """apply_migration runs the file in one transaction; a failure after it rolls all back."""
    psycopg = importlib.import_module("psycopg")
    conn, schema = built
    state = (_policies(conn), _privileges(conn, "anon"), _privileges(conn, "authenticated"))
    conn.execute("begin")
    try:
        conn.execute(_viewer_sql(schema))
        with pytest.raises(psycopg.errors.DivisionByZero):
            conn.execute("select 1 / 0")
    finally:
        conn.execute("rollback")
    assert (_policies(conn), _privileges(conn, "anon"), _privileges(conn, "authenticated")) == state
