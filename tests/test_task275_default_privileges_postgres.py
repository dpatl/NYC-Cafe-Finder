"""Acceptance tests for task 275 (default privileges, views, trace_cafe) on a real Postgres.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.

The harness mirrors the live roles of 2026-12-29 (``tests/fixtures/task275/``):

- ``anon``, ``authenticated``, ``service_role`` as in the task 272 suite;
- ``t275_postgres`` stands in for ``postgres``: NOT a superuser and NOT a member of
  ``t275_supabase_admin``, which stands in for ``supabase_admin``. Both have the live
  default ACLs in the test schema (ALL on tables, ALL on sequences, ALL on functions to the
  client roles and service_role);
- ``t275_postgres`` owns the schema and builds it from the committed migrations (task 54
  harness, cafe_profiles, task 272's viewer_select_policies), plus stub factory tables and the
  eight factory views, so every one of the ten live public views exists.

The migration is then run as ``t275_postgres`` (as apply_migration runs as postgres), with
``public`` pointed at the test schema and ``postgres`` / ``supabase_admin`` pointed at the
stand-ins. A statement postgres may not run live fails here too.

Checked: criterion 1 (pg_default_acl), 2 (a table, sequence and view created in a rolled-back
transaction), 5 (view sweep, SELECT unchanged), 6 (trace_cafe), and the spec: service_role
and the owner unchanged, base-table grants of task 272 unchanged, re-applying is a no-op, a
failed apply leaves nothing behind, and what postgres cannot change (supabase_admin's
defaults) is left as it was rather than faked.
"""

from __future__ import annotations

import importlib
import re
import uuid
from collections.abc import Iterator
from typing import Any

import pytest

from tests.test_migrations_default_privileges import (
    MIGRATION_NAME,
    PUBLIC_SEQUENCES,
    PUBLIC_VIEWS,
)
from tests.test_migrations_viewer_policies import FACTORY_TABLES
from tests.test_migrations_viewer_policies import MIGRATION_NAME as VIEWER_MIGRATION
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

OWNER = "t275_postgres"
ADMIN = "t275_supabase_admin"
SUPABASE_ROLES = ("anon", "authenticated", "service_role")
CLIENT_ROLES = ("anon", "authenticated")
# Criterion 2 names the first four; criterion 5's write list adds REFERENCES and TRIGGER.
CRITERION_2 = ("INSERT", "UPDATE", "DELETE", "TRUNCATE")
WRITE_PRIVILEGES = (*CRITERION_2, "REFERENCES", "TRIGGER")
ACL_WRITES = frozenset("awdD")  # criterion 1: insert, update, delete, truncate
INSUFFICIENT_PRIVILEGE = "42501"
PROFILE_MIGRATIONS = ("cafe_profiles", "cafe_profiles_work_friendly")
FACTORY_VIEWS = tuple(v for v in PUBLIC_VIEWS if v.startswith("factory_"))


def _one(name: str) -> str:
    found = sorted(p.name for p in MIGRATIONS.glob(f"*_{name}.sql"))
    assert len(found) == 1, f"expected one *_{name}.sql migration, found {found}"
    return found[0]


_PUBLIC_PATH = re.compile(r"(set\s+search_path\s*(?:=|to)\s*)public\b", re.IGNORECASE)


def _in_schema(sql: str, schema: str) -> str:
    sql = _PUBLIC_PATH.sub(lambda m: m.group(1) + schema, sql)
    sql = re.sub(r'\b(?:"public"|public)\.', f"{schema}.", sql, flags=re.IGNORECASE)
    sql = re.sub(r"\bin\s+schema\s+(?:\"public\"|public)\b", f"in schema {schema}", sql, flags=re.I)
    return re.sub(r"'public'", f"'{schema}'", sql)


def _stand_ins(sql: str) -> str:
    sql = re.sub(r"\bsupabase_admin\b", ADMIN, sql, flags=re.IGNORECASE)
    sql = re.sub(
        r"\b(for\s+(?:role|user)\s+)(?:\"postgres\"|postgres)\b", rf"\g<1>{OWNER}", sql, flags=re.I
    )
    return re.sub(r"'postgres'", f"'{OWNER}'", sql)


def _task_sql(schema: str) -> str:
    text = (MIGRATIONS / _one(MIGRATION_NAME)).read_text(encoding="utf-8")
    return _stand_ins(_in_schema(text, schema))


def _ensure_role(conn: Any, role: str) -> None:
    conn.execute(
        "do $$ begin if not exists (select 1 from pg_roles where rolname = '"
        + role
        + "') then create role "
        + role
        + " nologin; end if; end $$"
    )


@pytest.fixture()
def built() -> Iterator[tuple[Any, str]]:
    """A schema in the live pre-migration state, owned by the postgres stand-in."""
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t275_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        for role in (*SUPABASE_ROLES, OWNER, ADMIN):
            _ensure_role(conn, role)
        conn.execute(f"alter role {OWNER} nosuperuser")
        conn.execute("alter role service_role bypassrls")  # as live
        conn.execute(f"revoke {ADMIN} from {OWNER}")
        conn.execute(f"create schema {schema} authorization {OWNER}")
        roles = ", ".join(SUPABASE_ROLES)
        conn.execute(f"grant usage on schema {schema} to {roles}")
        for owner in (OWNER, ADMIN):
            grantees = roles if owner == OWNER else f"{OWNER}, {roles}"
            for kind in ("tables", "sequences", "functions"):
                conn.execute(
                    f"alter default privileges for role {owner} in schema {schema}"
                    f" grant all on {kind} to {grantees}"
                )
        conn.execute(f"set role {OWNER}")
        conn.execute(f"set search_path to {schema}")
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        for name in PROFILE_MIGRATIONS:
            conn.execute(_in_schema((MIGRATIONS / _one(name)).read_text("utf-8"), schema))
        for name in FACTORY_TABLES:
            # Live, these five have an id sequence (criterion 7 counts all 13 sequences).
            ident = (
                " generated by default as identity" if f"{name}_id_seq" in PUBLIC_SEQUENCES else ""
            )
            conn.execute(f"create table if not exists {name} (id bigint{ident} primary key)")
            conn.execute(f"alter table {name} enable row level security")
        conn.execute(_in_schema((MIGRATIONS / _one(VIEWER_MIGRATION)).read_text("utf-8"), schema))
        for view in FACTORY_VIEWS:
            conn.execute(
                f"create view {view} with (security_invoker = true) as select id from factory_runs"
            )
        conn.execute(
            "insert into cafes (id, name) overriding system value values (275001, 'T275 Cafe')"
        )
        yield conn, schema
    finally:
        conn.execute("reset role")
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


@pytest.fixture()
def migrated(built: tuple[Any, str]) -> tuple[Any, str]:
    conn, schema = built
    conn.execute(_task_sql(schema))
    return conn, schema


def _scalar(conn: Any, sql: str, params: tuple[Any, ...] = ()) -> Any:
    row = conn.execute(sql, params).fetchone()
    assert row is not None
    return row[0]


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


def _default_acl(conn: Any, owner: str) -> dict[tuple[str, str], str]:
    """(object type, grantee) -> privilege letters, from pg_default_acl in the test schema."""
    rows = conn.execute(
        "select d.defaclobjtype::text, coalesce(g.rolname, 'PUBLIC'), a.privilege_type"
        " from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a"
        " left join pg_roles g on g.oid = a.grantee"
        " where d.defaclrole = %s::regrole and d.defaclnamespace = current_schema()::regnamespace",
        (owner,),
    ).fetchall()
    letters = {
        "INSERT": "a",
        "SELECT": "r",
        "UPDATE": "w",
        "DELETE": "d",
        "TRUNCATE": "D",
        "REFERENCES": "x",
        "TRIGGER": "t",
        "MAINTAIN": "m",
        "EXECUTE": "X",
        "USAGE": "U",
        "CREATE": "C",
    }
    out: dict[tuple[str, str], str] = {}
    for kind, grantee, priv in rows:
        out[(kind, grantee)] = "".join(sorted(out.get((kind, grantee), "") + letters[priv]))
    return out


def _views(conn: Any) -> list[str]:
    return [
        r[0]
        for r in conn.execute(
            "select relname from pg_class where relnamespace = current_schema()::regnamespace"
            " and relkind = 'v' order by 1"
        ).fetchall()
    ]


def _rel_privileges(conn: Any, role: str, kinds: str) -> set[tuple[str, str]]:
    rels = [
        r[0]
        for r in conn.execute(
            "select relname from pg_class where relnamespace = current_schema()::regnamespace"
            " and relkind::text = any(%s) order by 1",
            (list(kinds),),
        ).fetchall()
    ]
    return {
        (t, p)
        for t in rels
        for p in ("SELECT", *WRITE_PRIVILEGES)
        if _scalar(conn, "select has_table_privilege(%s, %s, %s)", (role, t, p))
    }


def _pg17(conn: Any) -> bool:
    return int(_scalar(conn, "show server_version_num")) >= 170000


# --- harness sanity: the starting state is the live one -------------------------------


def test_task275_harness_owner_is_not_superuser_nor_admin_member(built: tuple[Any, str]) -> None:
    conn, _ = built
    assert not _scalar(conn, "select rolsuper from pg_roles where rolname = %s", (OWNER,))
    assert not _scalar(conn, "select pg_has_role(%s, %s, 'MEMBER')", (OWNER, ADMIN))


def test_task275_harness_has_every_live_view(built: tuple[Any, str]) -> None:
    conn, _ = built
    assert _views(conn) == sorted(PUBLIC_VIEWS)


def test_task275_harness_live_holes_exist_before_the_migration(built: tuple[Any, str]) -> None:
    conn, _ = built
    acl = _default_acl(conn, OWNER)
    assert ACL_WRITES <= set(acl[("r", "anon")]), acl
    assert "w" in acl[("S", "anon")], acl
    assert _scalar(conn, "select has_table_privilege('anon', 'attribute_evidence', 'INSERT')")
    assert _scalar(
        conn, "select has_function_privilege('anon', 'trace_cafe(bigint, text)', 'EXECUTE')"
    )


# --- criterion 1 -----------------------------------------------------------------------


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_1_postgres_default_acl_has_no_writes(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    acl = _default_acl(conn, OWNER)
    held = {
        kind: set(privs) & ACL_WRITES for (kind, grantee), privs in acl.items() if grantee == role
    }
    assert all(not v for v in held.values()), held


def test_task275_criterion_1_migration_runs_as_postgres_without_admin_membership(
    built: tuple[Any, str],
) -> None:
    """The migration must apply as postgres is live; what it cannot change it leaves alone."""
    conn, schema = built
    before = _default_acl(conn, ADMIN)
    conn.execute(_task_sql(schema))  # raises 42501 if it alters supabase_admin unguarded
    assert _default_acl(conn, ADMIN) == before, "postgres cannot change these live: not faked"


def test_task275_criterion_1_supabase_admin_cleaned_where_permitted(
    built: tuple[Any, str],
) -> None:
    conn, schema = built
    if not re.search(r"supabase_admin", (MIGRATIONS / _one(MIGRATION_NAME)).read_text("utf-8")):
        pytest.skip("migration leaves supabase_admin to the live check report")
    conn.execute("reset role")
    conn.execute(f"grant {ADMIN} to {OWNER}")
    try:
        conn.execute(f"set role {OWNER}")
        conn.execute(_task_sql(schema))
        acl = _default_acl(conn, ADMIN)
        for role in CLIENT_ROLES:
            for kind in ("r", "S"):
                assert not set(acl.get((kind, role), "")) & ACL_WRITES, (kind, role, acl)
    finally:
        conn.execute("reset role")
        conn.execute(f"revoke {ADMIN} from {OWNER}")
        conn.execute(f"set role {OWNER}")


# --- criterion 2 -----------------------------------------------------------------------


def _new_objects_privileges(conn: Any) -> dict[tuple[str, str], set[str]]:
    """Create a table (identity column), a view and a function as the owner, read the client
    roles' privileges on them, and roll it all back."""
    conn.execute("begin")
    try:
        conn.execute(
            "create table t275_new (id bigint generated always as identity primary key, x text)"
        )
        conn.execute(
            "create view t275_new_v with (security_invoker = true) as select * from t275_new"
        )
        seq = _scalar(conn, "select pg_get_serial_sequence('t275_new', 'id')")
        privs = ["SELECT", *WRITE_PRIVILEGES] + (["MAINTAIN"] if _pg17(conn) else [])
        out: dict[tuple[str, str], set[str]] = {}
        for role in (*CLIENT_ROLES, "service_role"):
            for rel in ("t275_new", "t275_new_v"):
                out[(role, rel)] = {
                    p
                    for p in privs
                    if _scalar(conn, "select has_table_privilege(%s, %s, %s)", (role, rel, p))
                }
            out[(role, "seq")] = {
                p
                for p in ("USAGE", "SELECT", "UPDATE")
                if _scalar(conn, "select has_sequence_privilege(%s, %s, %s)", (role, seq, p))
            }
        return out
    finally:
        conn.execute("rollback")


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_2_new_table_gives_no_insert_update_delete_truncate(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    got = _new_objects_privileges(conn)
    assert not got[(role, "t275_new")] & set(CRITERION_2), got[(role, "t275_new")]
    assert _scalar(conn, "select to_regclass('t275_new')") is None, "rolled back"


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_2_new_table_gives_no_references_trigger_or_maintain(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    got = _new_objects_privileges(conn)[(role, "t275_new")]
    assert not got & {"REFERENCES", "TRIGGER", "MAINTAIN"}, got


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_2_new_view_and_sequence_give_no_writes(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    got = _new_objects_privileges(conn)
    assert not got[(role, "t275_new_v")] - {"SELECT"}, got[(role, "t275_new_v")]
    assert "UPDATE" not in got[(role, "seq")], got[(role, "seq")]


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_2_insert_into_new_table_fails_with_42501(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    conn.execute("begin")
    try:
        conn.execute("create table t275_open (id bigint generated always as identity, x text)")
        conn.execute(f"set local role {role}")
        psycopg = importlib.import_module("psycopg")
        for sql in (
            "insert into t275_open (x) values ('x')",
            "truncate t275_open",
            "select setval(pg_get_serial_sequence('t275_open', 'id'), 9)",
        ):
            conn.execute("savepoint s")
            with pytest.raises(psycopg.Error) as exc:
                conn.execute(sql)
            assert exc.value.sqlstate == INSUFFICIENT_PRIVILEGE, (sql, exc.value.sqlstate)
            conn.execute("rollback to savepoint s")
    finally:
        conn.execute("rollback")


def test_task275_spec_service_role_keeps_everything_on_new_objects(
    migrated: tuple[Any, str],
) -> None:
    conn, _ = migrated
    got = _new_objects_privileges(conn)
    assert {"SELECT", *WRITE_PRIVILEGES} <= got[("service_role", "t275_new")]
    assert {"USAGE", "SELECT", "UPDATE"} <= got[("service_role", "seq")]


def test_task275_spec_service_role_and_owner_default_acl_unchanged(built: tuple[Any, str]) -> None:
    conn, schema = built
    before = {k: v for k, v in _default_acl(conn, OWNER).items() if k[1] not in CLIENT_ROLES}
    conn.execute(_task_sql(schema))
    after = {k: v for k, v in _default_acl(conn, OWNER).items() if k[1] not in CLIENT_ROLES}
    # The owner's own entry may disappear from the explicit list only if it equals the
    # built-in owner default; service_role must keep exactly what it had.
    assert {k: v for k, v in after.items() if k[1] == "service_role"} == {
        k: v for k, v in before.items() if k[1] == "service_role"
    }


# --- criterion 5 -----------------------------------------------------------------------


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_5_no_write_privilege_on_any_view(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    held = {(v, p) for v, p in _rel_privileges(conn, role, "v") if p != "SELECT"}
    assert held == set(), sorted(held)
    if _pg17(conn):
        maintain = [
            v
            for v in _views(conn)
            if _scalar(conn, "select has_table_privilege(%s, %s, 'MAINTAIN')", (role, v))
        ]
        assert maintain == [], maintain


@pytest.mark.parametrize("role", (*CLIENT_ROLES, "service_role"))
def test_task275_criterion_5_select_on_views_unchanged(built: tuple[Any, str], role: str) -> None:
    conn, schema = built
    before = {v for v, p in _rel_privileges(conn, role, "v") if p == "SELECT"}
    assert before == set(PUBLIC_VIEWS), "every view is selectable before"
    conn.execute(_task_sql(schema))
    assert {v for v, p in _rel_privileges(conn, role, "v") if p == "SELECT"} == before


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_5_views_still_readable(migrated: tuple[Any, str], role: str) -> None:
    conn, _ = migrated
    for view in ("attribute_evidence", "cafe_field_provenance"):
        outcome, detail = _as(conn, role, f"select count(*) from {view}")
        # security_invoker: the base tables decide; 42501 from a base table is expected for
        # service-only ones, but never because the view itself lost SELECT.
        assert outcome == "ok" or detail == INSUFFICIENT_PRIVILEGE, (view, detail)
        assert _scalar(conn, "select has_table_privilege(%s, %s, 'SELECT')", (role, view))


def test_task275_spec_service_role_view_privileges_unchanged(built: tuple[Any, str]) -> None:
    conn, schema = built
    before = _rel_privileges(conn, "service_role", "vrpS")
    conn.execute(_task_sql(schema))
    assert _rel_privileges(conn, "service_role", "vrpS") == before


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_spec_base_table_privileges_of_task_272_unchanged(
    built: tuple[Any, str], role: str
) -> None:
    conn, schema = built
    before = _rel_privileges(conn, role, "rp")
    conn.execute(_task_sql(schema))
    assert _rel_privileges(conn, role, "rp") == before


# --- criterion 7 -----------------------------------------------------------------------

SEQUENCE_PRIVILEGES = ("USAGE", "SELECT", "UPDATE")


def _sequences(conn: Any) -> list[str]:
    return [
        r[0]
        for r in conn.execute(
            "select relname from pg_class where relnamespace = current_schema()::regnamespace"
            " and relkind = 'S' order by 1"
        ).fetchall()
    ]


def _sequence_privileges(conn: Any, role: str) -> set[tuple[str, str]]:
    return {
        (q, p)
        for q in _sequences(conn)
        for p in SEQUENCE_PRIVILEGES
        if _scalar(conn, "select has_sequence_privilege(%s, %s, %s)", (role, q, p))
    }


def test_task275_harness_has_every_live_sequence_and_identity_ones(
    built: tuple[Any, str],
) -> None:
    conn, _ = built
    assert _sequences(conn) == sorted(PUBLIC_SEQUENCES)
    identity = _scalar(
        conn,
        "select count(*) from pg_depend d join pg_class c on c.oid = d.objid"
        " where c.relkind = 'S' and c.relnamespace = current_schema()::regnamespace"
        " and d.deptype = 'i'",
    )
    assert identity > 0, "identity sequences must be part of the sweep"
    for role in CLIENT_ROLES:
        assert _sequence_privileges(conn, role) == {
            (q, p) for q in PUBLIC_SEQUENCES for p in SEQUENCE_PRIVILEGES
        }, "live: every sequence gives the clients rwU"


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_7_existing_sequences_give_clients_nothing(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    held = _sequence_privileges(conn, role)
    assert held == set(), sorted(held)


@pytest.mark.parametrize("role", CLIENT_ROLES)
@pytest.mark.parametrize(
    "sql",
    [
        "select setval('cafes_id_seq', 999999)",
        "select nextval('cafes_id_seq')",
        "select last_value from cafes_id_seq",
        "select setval('factory_runs_id_seq', 1)",
        "select setval(pg_get_serial_sequence('cafes', 'id'), 999999)",
    ],
)
def test_task275_criterion_7_client_sequence_calls_fail_with_42501(
    migrated: tuple[Any, str], role: str, sql: str
) -> None:
    conn, _ = migrated
    before = _scalar(conn, "select last_value from cafes_id_seq")
    assert _as(conn, role, sql) == ("error", INSUFFICIENT_PRIVILEGE)
    assert _scalar(conn, "select last_value from cafes_id_seq") == before


def test_task275_criterion_7_service_role_sequence_privileges_unchanged(
    built: tuple[Any, str],
) -> None:
    conn, schema = built
    before = _sequence_privileges(conn, "service_role")
    assert before == {(q, p) for q in PUBLIC_SEQUENCES for p in SEQUENCE_PRIVILEGES}
    conn.execute(_task_sql(schema))
    assert _sequence_privileges(conn, "service_role") == before


def test_task275_criterion_7_service_role_still_uses_sequences(migrated: tuple[Any, str]) -> None:
    conn, _ = migrated
    for sql in (
        "select nextval('cafes_id_seq')",
        "select setval('cafes_id_seq', (select max(id) from cafes))",
        "insert into cafes (name) values ('T275 service') returning id",
        "insert into factory_runs default values returning id",
    ):
        outcome, detail = _as(conn, "service_role", sql)
        assert outcome == "ok", (sql, detail)


# --- criterion 6 -----------------------------------------------------------------------

TRACE = "trace_cafe(bigint, text)"


@pytest.mark.parametrize(
    ("role", "expected"), [("anon", False), ("authenticated", False), ("service_role", True)]
)
def test_task275_criterion_6_trace_cafe_execute(
    migrated: tuple[Any, str], role: str, expected: bool
) -> None:
    conn, _ = migrated
    assert (
        _scalar(conn, "select has_function_privilege(%s, %s, 'EXECUTE')", (role, TRACE)) is expected
    )


def test_task275_criterion_6_public_no_longer_holds_execute(migrated: tuple[Any, str]) -> None:
    conn, _ = migrated
    grantees = {
        r[0]
        for r in conn.execute(
            "select coalesce(g.rolname, 'PUBLIC') from pg_proc p"
            " cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a"
            " left join pg_roles g on g.oid = a.grantee"
            " where p.oid = %s::regprocedure",
            (TRACE,),
        ).fetchall()
    }
    assert "PUBLIC" not in grantees and not grantees & set(CLIENT_ROLES), grantees
    assert "service_role" in grantees


@pytest.mark.parametrize("role", CLIENT_ROLES)
def test_task275_criterion_6_client_call_fails_with_42501(
    migrated: tuple[Any, str], role: str
) -> None:
    conn, _ = migrated
    assert _as(conn, role, "select * from trace_cafe(275001)") == ("error", INSUFFICIENT_PRIVILEGE)


def test_task275_criterion_6_service_role_call_still_works(migrated: tuple[Any, str]) -> None:
    conn, _ = migrated
    outcome, detail = _as(conn, "service_role", "select * from trace_cafe(275001)")
    assert outcome == "ok", detail
    outcome, detail = _as(conn, "service_role", "select * from trace_cafe(275001, 'wifi')")
    assert outcome == "ok", detail


def test_task275_spec_refresh_cafe_profiles_unchanged(built: tuple[Any, str]) -> None:
    conn, schema = built

    def state() -> list[bool]:
        return [
            _scalar(
                conn,
                "select has_function_privilege(%s, 'refresh_cafe_profiles()', 'EXECUTE')",
                (r,),
            )
            for r in (*CLIENT_ROLES, "service_role")
        ]

    before = state()
    assert before == [False, False, True]
    conn.execute(_task_sql(schema))
    assert state() == before


# --- re-runnable, and atomic -----------------------------------------------------------


def _snapshot(conn: Any) -> tuple[Any, ...]:
    return (
        _default_acl(conn, OWNER),
        _default_acl(conn, ADMIN),
        *(_sequence_privileges(conn, r) for r in (*CLIENT_ROLES, "service_role")),
        *(_rel_privileges(conn, r, "rpvS") for r in (*CLIENT_ROLES, "service_role")),
        [
            _scalar(conn, "select has_function_privilege(%s, %s, 'EXECUTE')", (r, TRACE))
            for r in (*CLIENT_ROLES, "service_role")
        ],
    )


def test_task275_spec_reapplying_changes_nothing(migrated: tuple[Any, str]) -> None:
    conn, schema = migrated
    state = _snapshot(conn)
    count = _scalar(conn, "select count(*) from cafes")
    conn.execute(_task_sql(schema))
    assert _snapshot(conn) == state
    assert _scalar(conn, "select count(*) from cafes") == count


def test_task275_spec_failed_apply_leaves_nothing_half_written(built: tuple[Any, str]) -> None:
    """apply_migration runs the file in one transaction; a failure after it rolls all back."""
    psycopg = importlib.import_module("psycopg")
    conn, schema = built
    state = _snapshot(conn)
    conn.execute("begin")
    try:
        conn.execute(_task_sql(schema))
        with pytest.raises(psycopg.errors.DivisionByZero):
            conn.execute("select 1 / 0")
    finally:
        conn.execute("rollback")
    assert _snapshot(conn) == state
