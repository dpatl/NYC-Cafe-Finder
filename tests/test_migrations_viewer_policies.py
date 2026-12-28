"""Acceptance tests for task 272 (file side): select-only access for the viewer roles.

The migration ``supabase/migrations/<version>_viewer_select_policies.sql`` is read as text;
the database is never touched. Criteria that need the live database (list_migrations
version, pg_policies, row counts as anon, SQLSTATE of writes, healthcheck) are checked by
the validator with ``supabase/checks/viewer_select_policies_live_check.sql`` and, on a local
Postgres, by ``tests/test_task272_viewer_postgres.py``.

Pinned by the spec and the owner's decisions (2026-12-28, D1 = D2 = (b)):

- one ``drop policy if exists <t>_viewer_select on <t>`` then ``create policy
  <t>_viewer_select on <t> for select to anon, authenticated using (true)`` for each of the
  five viewer tables, and no other policy;
- ``revoke all on <t> from anon, authenticated`` for every public base table, before any
  grant on it;
- grants to anon/authenticated are ``select`` only: table-level on cafes, cafe_mentions,
  content_creators and cafe_profiles; column-level on documents (the 11 columns of
  ``web/src/lib/data/schema.ts`` ``documentSchema``) and cafe_match_reviews (the 7 columns
  of ``matchReviewSchema``);
- no grant and no policy on cafe_sources (the healthcheck canary), factory_*,
  harvest_requests, _cafes_raw or cafe_field_sources;
- no row changes, no service_role / postgres grant changes.

The checker ``viewer_problems`` is exercised on mutated SQL as well, so each rule is shown
to catch the mistake it exists for.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from tests.test_migrations import FILENAME_RE, MIGRATIONS_DIR, migration_problems, normalise

MIGRATION_NAME = "viewer_select_policies"
# Latest migration committed before this task (cafe_profiles_work_friendly).
PREVIOUS_VERSION = "20261228025243"

VIEWER_TABLES = ("cafes", "cafe_mentions", "documents", "content_creators", "cafe_match_reviews")
FULL_SELECT_TABLES = ("cafes", "cafe_mentions", "content_creators", "cafe_profiles")
DOCUMENT_COLUMNS = frozenset(
    {
        "id",
        "source_type",
        "source_name",
        "url",
        "creator_id",
        "title",
        "published_at",
        "collected_at",
        "media_kind",
        "account_handle",
        "account_url",
    }
)
DOCUMENT_HIDDEN = ("body", "raw_meta", "content_hash", "harvest_request_id", "processed_at")
REVIEW_COLUMNS = frozenset(
    {"id", "source", "source_id", "candidate_cafe_id", "score", "reasons", "status"}
)
REVIEW_HIDDEN = ("created_at", "resolved_at")
FACTORY_TABLES = (
    "factory_events",
    "factory_opportunities",
    "factory_plan_reports",
    "factory_runs",
    "factory_task_deps",
    "factory_tasks",
)
SERVICE_ONLY_TABLES = (
    "cafe_sources",
    "_cafes_raw",
    "cafe_field_sources",
    "harvest_requests",
    *FACTORY_TABLES,
)
# Every public base table on 2026-12-28 (pg_class relkind 'r', schema public): 16 tables.
ALL_BASE_TABLES = (*VIEWER_TABLES, "cafe_profiles", *SERVICE_ONLY_TABLES)
CLIENT_ROLES = frozenset({"anon", "authenticated"})

_ROLES_RE = r"(?:anon, authenticated|authenticated, anon)"
_IDENT = r"[a-z_][a-z0-9_]*"


# ---------------------------------------------------------------------------
# Parsing helpers (over ``normalise``d SQL: lower case, no comments, no ``public.``).
# ---------------------------------------------------------------------------


def _statements(sql: str) -> list[str]:
    return [s.strip() for s in normalise(sql).split(";") if s.strip()]


def _names(text: str) -> list[str]:
    return [n.strip() for n in text.split(",") if n.strip()]


def _roles(text: str) -> set[str]:
    return {r.strip() for r in text.split(",") if r.strip()}


_REVOKE = re.compile(
    rf"^revoke (?P<privs>.+?) on (?:table )?(?P<tables>{_IDENT}(?:, {_IDENT})*)"
    r" from (?P<roles>[a-z_, ]+?)(?: cascade| restrict)?$"
)
_GRANT = re.compile(
    rf"^grant (?P<privs>.+?) on (?:table )?(?P<tables>{_IDENT}(?:, {_IDENT})*)"
    r" to (?P<roles>[a-z_, ]+?)(?P<option> with grant option)?$"
)
_CREATE_POLICY = re.compile(
    rf"^create policy (?P<name>{_IDENT}) on (?P<table>{_IDENT})\b(?P<rest>.*)$"
)
_DROP_POLICY = re.compile(
    rf"^drop policy (?P<if>if exists )?(?P<name>{_IDENT}) on (?P<table>{_IDENT})$"
)
_GRANT_COLUMNS = re.compile(r"^select ?\((?P<cols>[a-z0-9_, ]+)\)$")


def viewer_problems(sql: str) -> list[str]:
    """Every rule of task 272 the SQL breaks; an empty list means it is clean."""
    problems: list[str] = []
    stmts = _statements(sql)
    revoked_at: dict[str, int] = {}
    table_grants: dict[str, int] = {}
    column_grants: dict[str, set[str]] = {}
    policies: dict[str, list[str]] = {}
    dropped_at: dict[str, int] = {}

    for i, stmt in enumerate(stmts):
        if re.match(r"^(insert|update|delete|merge|copy|truncate)\b", stmt) or re.search(
            r"\b(insert into|delete from|truncate)\b", stmt
        ):
            problems.append(f"data change: {stmt[:80]}")
            continue
        if re.match(r"^(begin|commit|rollback|start transaction|end)\b", stmt):
            problems.append(f"transaction control in a migration: {stmt[:40]}")
            continue
        if stmt.startswith("alter default privileges"):
            problems.append("default privileges are out of scope")
            continue
        if re.search(r"\b(service_role|postgres|public)\b", stmt) and re.match(
            r"^(grant|revoke)\b", stmt
        ):
            problems.append(f"touches a role other than anon/authenticated: {stmt[:80]}")
            continue
        if re.match(r"^(create|alter|drop) (table|view|function|index|schema)\b", stmt):
            problems.append(f"schema change out of scope: {stmt[:80]}")
            continue
        if re.match(r"^alter table\b", stmt):
            problems.append(f"alter table out of scope: {stmt[:80]}")
            continue
        if re.match(r"^alter policy\b", stmt):
            problems.append(f"alter policy out of scope: {stmt[:80]}")
            continue

        if m := _DROP_POLICY.match(stmt):
            if not m.group("if"):
                problems.append(f"drop policy without if exists: {m.group('name')}")
            if m.group("table") not in VIEWER_TABLES:
                problems.append(f"drops a policy on {m.group('table')}")
            dropped_at[m.group("name")] = i
            continue
        if m := _CREATE_POLICY.match(stmt):
            table, name, rest = m.group("table"), m.group("name"), m.group("rest").strip()
            policies.setdefault(table, []).append(name)
            if table not in VIEWER_TABLES:
                problems.append(f"policy on a non-viewer table: {table}")
                continue
            if name != f"{table}_viewer_select":
                problems.append(f"{table}: policy named {name}, expected {table}_viewer_select")
            if not re.fullmatch(
                rf"(?:as permissive )?for select to {_ROLES_RE} using \(true\)", rest
            ):
                problems.append(
                    f"{table}: policy is not `for select to anon, authenticated using (true)`"
                )
            if dropped_at.get(name) is None:
                problems.append(
                    f"{table}: create policy {name} not preceded by drop policy if exists"
                )
            continue
        if m := _REVOKE.match(stmt):
            if not re.fullmatch(r"all(?: privileges)?", m.group("privs")):
                problems.append(f"revoke is not `revoke all`: {stmt[:80]}")
            roles = _roles(m.group("roles"))
            if roles != CLIENT_ROLES:
                problems.append(f"revoke roles {sorted(roles)} are not anon, authenticated")
            for table in _names(m.group("tables")):
                if table not in ALL_BASE_TABLES:
                    problems.append(f"revoke on unknown table {table}")
                revoked_at.setdefault(table, i)
            continue
        if m := _GRANT.match(stmt):
            roles = _roles(m.group("roles"))
            if not roles <= CLIENT_ROLES:
                problems.append(f"grant to {sorted(roles - CLIENT_ROLES)}")
            if m.group("option"):
                problems.append("grant with grant option")
            privs = m.group("privs").strip()
            tables = _names(m.group("tables"))
            cols = _GRANT_COLUMNS.match(privs)
            if privs != "select" and cols is None:
                problems.append(f"grant other than select: {privs}")
                continue
            for table in tables:
                if table not in revoked_at:
                    problems.append(f"grant on {table} before its revoke all")
                if table in SERVICE_ONLY_TABLES or table not in ALL_BASE_TABLES:
                    problems.append(f"grant on service-only or unknown table {table}")
                    continue
                if cols is None:
                    table_grants[table] = i
                else:
                    column_grants.setdefault(table, set()).update(_names(cols.group("cols")))
            continue
        problems.append(f"unexpected statement: {stmt[:80]}")

    for table in VIEWER_TABLES:
        if policies.get(table) != [f"{table}_viewer_select"]:
            problems.append(f"{table}: expected exactly one {table}_viewer_select policy")
    for table in ALL_BASE_TABLES:
        if table not in revoked_at:
            problems.append(f"no revoke all on {table} from anon, authenticated")
    for table in FULL_SELECT_TABLES:
        if table not in table_grants:
            problems.append(f"no grant select on {table}")
    for table in ("documents", "cafe_match_reviews"):
        if table in table_grants:
            problems.append(f"{table}: table-level select grant (D1/D2 say column-level)")
    expected_cols = {"documents": DOCUMENT_COLUMNS, "cafe_match_reviews": REVIEW_COLUMNS}
    for table, want in expected_cols.items():
        got = column_grants.get(table, set())
        if got != want:
            problems.append(
                f"{table}: column grant missing {sorted(want - got)}, extra {sorted(got - want)}"
            )
    for table in column_grants:
        if table not in expected_cols:
            problems.append(f"unexpected column grant on {table}")
    return problems


# ---------------------------------------------------------------------------
# The committed file.
# ---------------------------------------------------------------------------


def _viewer_files() -> list[Path]:
    return sorted(MIGRATIONS_DIR.glob(f"*_{MIGRATION_NAME}.sql"))


def _viewer_sql() -> str:
    files = _viewer_files()
    assert len(files) == 1, (
        f"expected exactly one supabase/migrations/*_{MIGRATION_NAME}.sql, "
        f"found {[p.name for p in files]}"
    )
    return files[0].read_text(encoding="utf-8")


def test_task272_criterion_1_migration_file_committed_with_version() -> None:
    files = _viewer_files()
    assert len(files) == 1, f"found {[p.name for p in files]}"
    match = FILENAME_RE.match(files[0].name)
    assert match is not None, files[0].name
    assert match.group(2) == MIGRATION_NAME
    assert match.group(1) > PREVIOUS_VERSION, "version must be the one apply_migration assigns"


def test_task272_criterion_9_viewer_file_breaks_no_rule() -> None:
    assert viewer_problems(_viewer_sql()) == []


@pytest.mark.parametrize("table", VIEWER_TABLES)
def test_task272_criterion_2_one_select_policy_per_viewer_table(table: str) -> None:
    stmts = _statements(_viewer_sql())
    name = f"{table}_viewer_select"
    creates = [i for i, s in enumerate(stmts) if s.startswith(f"create policy {name} on {table} ")]
    assert len(creates) == 1, f"expected one create policy {name} on {table}"
    assert re.fullmatch(
        rf"create policy {name} on {table} (?:as permissive )?for select to {_ROLES_RE}"
        r" using \(true\)",
        stmts[creates[0]],
    ), stmts[creates[0]]
    drops = [i for i, s in enumerate(stmts) if s == f"drop policy if exists {name} on {table}"]
    assert drops and drops[0] < creates[0], f"drop policy if exists {name} must come first"


def test_task272_criterion_2_no_write_or_all_policies() -> None:
    sql = normalise(_viewer_sql())
    assert not re.search(r"\bfor (insert|update|delete|all)\b", sql)
    assert len(re.findall(r"\bcreate policy\b", sql)) == len(VIEWER_TABLES)
    assert "alter policy" not in sql
    assert "cafe_profiles_read_linked" not in sql, "leave the cafe_profiles policy as it is"


def test_task272_criterion_extra_no_policy_on_cafe_sources() -> None:
    # Added after the task 271 review: the healthcheck canary relies on cafe_sources having
    # RLS on and no policy, so only a key that bypasses RLS reads it.
    sql = normalise(_viewer_sql())
    assert not re.search(r"\b(create|alter) policy \w+ on cafe_sources\b", sql)
    assert not re.search(r"\bgrant [^;]*\bon (table )?([a-z_, ]*\b)?cafe_sources\b", sql)


@pytest.mark.parametrize("table", ALL_BASE_TABLES)
def test_task272_criterion_9_revoke_all_from_client_roles(table: str) -> None:
    revoked = False
    for stmt in _statements(_viewer_sql()):
        m = _REVOKE.match(stmt)
        if m and table in _names(m.group("tables")):
            assert re.fullmatch(r"all(?: privileges)?", m.group("privs")), stmt
            assert _roles(m.group("roles")) == CLIENT_ROLES, stmt
            revoked = True
    assert revoked, f"no `revoke all on {table} from anon, authenticated`"


def test_task272_criterion_9_only_select_is_granted_to_client_roles() -> None:
    grants = [s for s in _statements(_viewer_sql()) if s.startswith("grant ")]
    assert grants, "the migration must grant select back"
    for stmt in grants:
        m = _GRANT.match(stmt)
        assert m is not None, f"unparsed grant: {stmt}"
        assert _roles(m.group("roles")) <= CLIENT_ROLES, stmt
        privs = m.group("privs").strip()
        assert privs == "select" or _GRANT_COLUMNS.match(privs), stmt
        assert not m.group("option"), stmt


@pytest.mark.parametrize("table", FULL_SELECT_TABLES)
def test_task272_spec_table_select_granted_back(table: str) -> None:
    stmts = _statements(_viewer_sql())
    grant = [
        i
        for i, s in enumerate(stmts)
        if (m := _GRANT.match(s))
        and m.group("privs") == "select"
        and table in _names(m.group("tables"))
        and _roles(m.group("roles")) == CLIENT_ROLES
    ]
    revoke = [
        i
        for i, s in enumerate(stmts)
        if (m := _REVOKE.match(s)) and table in _names(m.group("tables"))
    ]
    assert grant, f"no `grant select on {table} to anon, authenticated`"
    assert revoke and revoke[0] < grant[0], f"revoke all on {table} must precede its grant"


def _column_grant(table: str) -> set[str]:
    cols: set[str] = set()
    for stmt in _statements(_viewer_sql()):
        m = _GRANT.match(stmt)
        if m and table in _names(m.group("tables")):
            c = _GRANT_COLUMNS.match(m.group("privs").strip())
            assert c is not None, f"{table} must get a column-level grant only: {stmt}"
            assert _roles(m.group("roles")) == CLIENT_ROLES, stmt
            cols.update(_names(c.group("cols")))
    return cols


def test_task272_criterion_7_documents_column_grant_is_the_11_viewer_columns() -> None:
    cols = _column_grant("documents")
    assert cols == DOCUMENT_COLUMNS, (
        f"missing {sorted(DOCUMENT_COLUMNS - cols)}, extra {sorted(cols - DOCUMENT_COLUMNS)}"
    )
    for hidden in DOCUMENT_HIDDEN:
        assert hidden not in cols


def test_task272_criterion_7_cafe_match_reviews_column_grant_is_the_7_columns() -> None:
    cols = _column_grant("cafe_match_reviews")
    assert cols == REVIEW_COLUMNS, (
        f"missing {sorted(REVIEW_COLUMNS - cols)}, extra {sorted(cols - REVIEW_COLUMNS)}"
    )
    for hidden in REVIEW_HIDDEN:
        assert hidden not in cols


@pytest.mark.parametrize("table", SERVICE_ONLY_TABLES)
def test_task272_spec_service_only_tables_get_no_grant_or_policy(table: str) -> None:
    for stmt in _statements(_viewer_sql()):
        if m := _GRANT.match(stmt):
            assert table not in _names(m.group("tables")), stmt
        if m := _CREATE_POLICY.match(stmt):
            assert m.group("table") != table, stmt


def test_task272_criterion_8_no_data_changes() -> None:
    for stmt in _statements(_viewer_sql()):
        assert not re.match(r"^(insert|update|delete|merge|copy)\b", stmt), stmt
        assert not re.search(r"\b(insert into|delete from|truncate)\b", stmt), stmt
        assert not re.match(r"^(begin|commit|rollback)\b", stmt), stmt


def test_task272_spec_service_role_and_postgres_grants_untouched() -> None:
    for stmt in _statements(_viewer_sql()):
        if re.match(r"^(grant|revoke)\b", stmt):
            assert not re.search(r"\b(service_role|postgres|public)\b", stmt), stmt
    assert "alter default privileges" not in normalise(_viewer_sql()), "out of scope"


def test_task272_criterion_9_migration_checker_stays_clean() -> None:
    _viewer_sql()  # the file exists
    assert migration_problems(MIGRATIONS_DIR) == []
    assert "truncate" not in normalise(_viewer_sql())


def test_task272_sweep_every_table_named_is_a_known_base_table() -> None:
    """Catches typos (``cafe_mention``) that would leave a real table with ALL granted."""
    named: set[str] = set()
    for stmt in _statements(_viewer_sql()):
        for rx in (_GRANT, _REVOKE):
            if m := rx.match(stmt):
                named.update(_names(m.group("tables")))
        if m := (_CREATE_POLICY.match(stmt) or _DROP_POLICY.match(stmt)):
            named.add(m.group("table"))
    assert named, "no table statements parsed"
    assert named <= set(ALL_BASE_TABLES), sorted(named - set(ALL_BASE_TABLES))
    assert set(ALL_BASE_TABLES) <= named, sorted(set(ALL_BASE_TABLES) - named)


# ---------------------------------------------------------------------------
# The checker itself, on a reference SQL and on mutations of it (passes today).
# ---------------------------------------------------------------------------

_POLICIES = "".join(
    f"drop policy if exists {t}_viewer_select on public.{t};\n"
    f"create policy {t}_viewer_select on public.{t}\n"
    "    for select to anon, authenticated using (true);\n"
    for t in VIEWER_TABLES
)
_REVOKES = "".join(f"revoke all on public.{t} from anon, authenticated;\n" for t in ALL_BASE_TABLES)
_GRANTS = (
    "grant select on public.cafes, public.cafe_mentions, public.content_creators,"
    " public.cafe_profiles to anon, authenticated;\n"
    f"grant select ({', '.join(sorted(DOCUMENT_COLUMNS))}) on public.documents"
    " to anon, authenticated;\n"
    f"grant select ({', '.join(sorted(REVIEW_COLUMNS))}) on public.cafe_match_reviews"
    " to anon, authenticated;\n"
)
REFERENCE_SQL = (
    "-- Task 272: viewer select policies. The word in this comment is ignored: truncate.\n"
    + _POLICIES
    + _REVOKES
    + _GRANTS
)


def test_task272_checker_accepts_reference_sql() -> None:
    assert viewer_problems(REFERENCE_SQL) == []


def test_task272_checker_accepts_upper_case_and_quoted_identifiers() -> None:
    sql = REFERENCE_SQL.upper().replace("PUBLIC.CAFES,", 'PUBLIC."cafes",')
    assert viewer_problems(sql) == []


def test_task272_checker_accepts_combined_revoke() -> None:
    sql = REFERENCE_SQL.replace(
        _REVOKES,
        f"revoke all privileges on table {', '.join(ALL_BASE_TABLES)} from authenticated, anon;\n",
    )
    assert viewer_problems(sql) == []


_MUTATIONS: list[tuple[str, str, str, str]] = [
    ("using_linked", "using (true);\n", "using (linked);\n", "using (true)"),
    (
        "for_all",
        "for select to anon, authenticated using (true);\n",
        "for all to anon, authenticated using (true);\n",
        "using (true)",
    ),
    (
        "anon_only",
        "for select to anon, authenticated using (true);\n",
        "for select to anon using (true);\n",
        "using (true)",
    ),
    (
        "to_public",
        "for select to anon, authenticated using (true);\n",
        "for select to public using (true);\n",
        "using (true)",
    ),
    (
        "no_drop_first",
        "drop policy if exists cafes_viewer_select on public.cafes;\n",
        "",
        "not preceded",
    ),
    (
        "drop_without_if_exists",
        "drop policy if exists cafes_viewer_select",
        "drop policy cafes_viewer_select",
        "without if exists",
    ),
    (
        "body_granted",
        "grant select (account_handle,",
        "grant select (account_handle, body,",
        "documents: column grant",
    ),
    (
        "raw_meta_granted",
        "grant select (account_handle,",
        "grant select (account_handle, raw_meta,",
        "documents: column grant",
    ),
    (
        "created_at_granted",
        "grant select (candidate_cafe_id,",
        "grant select (candidate_cafe_id, created_at,",
        "cafe_match_reviews: column grant",
    ),
    (
        "column_missing",
        "url) on public.documents",
        ") on public.documents",
        "documents: column grant",
    ),
    (
        "documents_full_select",
        f"grant select ({', '.join(sorted(DOCUMENT_COLUMNS))}) on public.documents",
        "grant select on public.documents",
        "table-level",
    ),
    (
        "grant_insert",
        "grant select on public.cafes,",
        "grant select, insert on public.cafes,",
        "other than select",
    ),
    (
        "grant_all",
        "grant select on public.cafes,",
        "grant all on public.cafes,",
        "other than select",
    ),
    (
        "grant_option",
        "public.cafe_profiles to anon, authenticated;",
        "public.cafe_profiles to anon, authenticated with grant option;",
        "grant option",
    ),
    (
        "revoke_truncate_only",
        "revoke all on public.cafes from",
        "revoke truncate on public.cafes from",
        "no revoke all on cafes",
    ),
    (
        "missing_revoke_factory",
        "revoke all on public.factory_tasks from anon, authenticated;\n",
        "",
        "factory_tasks",
    ),
    (
        "missing_revoke_cafe_sources",
        "revoke all on public.cafe_sources from anon, authenticated;\n",
        "",
        "cafe_sources",
    ),
    (
        "revoke_anon_only",
        "revoke all on public.cafes from anon, authenticated;",
        "revoke all on public.cafes from anon;",
        "revoke roles",
    ),
    (
        "typo_table",
        "revoke all on public.cafe_mentions from",
        "revoke all on public.cafe_mention from",
        "unknown table",
    ),
]


def _mutate(old: str, new: str) -> str:
    assert old in REFERENCE_SQL, old
    return REFERENCE_SQL.replace(old, new, 1)


@pytest.mark.parametrize(
    ("label", "old", "new", "expect"), _MUTATIONS, ids=[m[0] for m in _MUTATIONS]
)
def test_task272_checker_rejects_mutation(label: str, old: str, new: str, expect: str) -> None:
    problems = viewer_problems(_mutate(old, new))
    assert any(expect in p for p in problems), (label, problems)


@pytest.mark.parametrize(
    ("label", "extra", "expect"),
    [
        (
            "policy_on_cafe_sources",
            "create policy cs on cafe_sources for select to anon using (true);",
            "non-viewer",
        ),
        ("grant_on_cafe_sources", "grant select on cafe_sources to anon;", "service-only"),
        (
            "grant_on_factory",
            "grant select on factory_runs to anon, authenticated;",
            "service-only",
        ),
        ("grant_to_service_role", "grant select on cafes to service_role;", "other than anon"),
        ("revoke_from_service_role", "revoke all on cafes from service_role;", "other than anon"),
        (
            "data_insert",
            "insert into cafes (name) values ('x') on conflict do nothing;",
            "data change",
        ),
        ("data_update", "update cafes set name = name;", "data change"),
        ("data_delete", "delete from cafe_sources where false;", "data change"),
        ("truncate", "truncate harvest_requests;", "data change"),
        ("commit", "commit;", "transaction control"),
        (
            "default_privileges",
            "alter default privileges in schema public revoke all on tables from anon;",
            "default privileges",
        ),
        ("disable_rls", "alter table cafe_sources disable row level security;", "alter table"),
        (
            "touch_profiles_policy",
            "alter policy cafe_profiles_read_linked on cafe_profiles using (true);",
            "alter policy",
        ),
        ("grant_before_revoke", "", "before its revoke"),
    ],
    ids=lambda v: v if isinstance(v, str) and " " not in v else None,
)
def test_task272_checker_rejects_extra_statement(label: str, extra: str, expect: str) -> None:
    if label == "grant_before_revoke":
        sql = _POLICIES + _GRANTS + _REVOKES
    else:
        sql = REFERENCE_SQL + extra + "\n"
    problems = viewer_problems(sql)
    assert any(expect in p for p in problems), (label, problems)


def test_task272_checker_rejects_empty_and_whitespace_sql() -> None:
    for sql in ("", "   \n\t", "-- only a comment\n"):
        problems = viewer_problems(sql)
        assert any("expected exactly one" in p for p in problems)
        assert any("no revoke all" in p for p in problems)


def test_task272_checker_rejects_zero_width_in_table_name() -> None:
    sql = REFERENCE_SQL.replace(
        "revoke all on public.cafes from", "revoke all on public.ca\u200bfes from", 1
    )
    assert viewer_problems(sql), "a zero-width character must not pass as cafes"
