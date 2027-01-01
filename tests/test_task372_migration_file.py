"""Acceptance tests for task 372 (file side): creator handles unique per platform, and
``link_creator_documents()``.

The migration ``supabase/migrations/<version>_creator_handles_unique.sql`` is read as text;
no database is touched. What needs a database is checked on a local Postgres by
``tests/test_task372_creator_links_postgres.py`` and, after ``apply_migration``, by the
validator with ``supabase/checks/creator_handles_unique_live_check.sql``.

Pinned by the spec:

- three partial unique indexes on ``content_creators``: ``lower(tiktok_handle)``,
  ``lower(instagram_handle)``, ``lower(youtube_handle)``, each ``where <col> is not null``,
  each ``create unique index if not exists`` (re-runnable, criterion 2);
- ``create or replace function link_creator_documents() returns integer``, not
  ``security definer``; its body maps ``source_name`` 'tiktok' / 'instagram' / 'youtube' to the
  creator column of that platform, strips leading '@' with ``ltrim(account_handle, '@')``
  and only fills a null ``creator_id``;
- ``revoke execute ... from public, anon, authenticated`` and ``grant execute ... to
  service_role`` (task 275: new functions are executable by the clients by default);
- no drop / delete / truncate, no rows inserted or updated by the migration itself (the
  only ``update documents`` is inside the function body: see the amended task 24 rule in
  ``tests/test_migrations.py``), no transaction control, nothing else re-granted.

``creator_link_problems`` is exercised on a reference SQL and on mutations of it, so each rule
is shown to catch the mistake it exists for.
"""

from __future__ import annotations

import re

import pytest

from tests.test_migrations import FILENAME_RE, MIGRATIONS_DIR, migration_problems, normalise
from tests.test_migrations_default_privileges import split_statements

MIGRATION_NAME = "creator_handles_unique"
# Newest migration before this task: task 275's default_privileges (applied 2026-12-29).
PREVIOUS_VERSION = "20261229013210"
FUNCTION = "link_creator_documents"
PLATFORM_COLUMNS = {
    "tiktok": "tiktok_handle",
    "instagram": "instagram_handle",
    "youtube": "youtube_handle",
}
CLIENT_ROLES = frozenset({"public", "anon", "authenticated"})


# ---------------------------------------------------------------------------
# The checker.
# ---------------------------------------------------------------------------

_INDEX = re.compile(
    r"^create unique index if not exists (?P<name>[a-z_][a-z0-9_]*) on (?:only )?content_creators"
    r"(?: using btree)? \(\(?lower\((?P<col>[a-z_]+)\)\)?\)"
    r" where \(?(?P<pred>[a-z_]+) is not null\)?$"
)
_FUNCTION = re.compile(
    rf"^create or replace function {FUNCTION}\(\) returns (?P<ret>[a-z0-9_]+)\b(?P<rest>.*)$"
)
_FN_PRIV = re.compile(
    rf"^(?P<action>grant|revoke) (?P<privs>execute|all(?: privileges)?) on function"
    rf" {FUNCTION}\(\) (?:from|to) (?P<roles>[a-z_, ]+?)(?: cascade| restrict)?$"
)
_DOCUMENTS_SET = re.compile(
    r"\bupdate (?:only )?documents(?: (?:as )?\w+)? set (.*?) (?=from |where |returning )"
)
_DOLLAR_BODY = re.compile(r"\bas (\$[a-z0-9_]*\$)(?P<body>.*?)\1")


def _roles(text: str) -> set[str]:
    return {r.strip() for r in text.split(",") if r.strip()}


def creator_link_problems(sql: str) -> list[str]:
    """Every rule of the task 372 spec that ``sql`` breaks; empty means it is clean."""
    problems: list[str] = []
    stmts = split_statements(sql)
    if not stmts:
        return ["no statements"]
    indexed: dict[str, str] = {}
    functions: list[re.Match[str]] = []
    revoked: set[str] = set()
    granted: set[str] = set()
    for stmt in stmts:
        if stmt in ("begin", "commit", "rollback", "end") or stmt.startswith(
            ("begin ", "commit ", "rollback ", "start transaction")
        ):
            problems.append(f"transaction control: {stmt[:40]}")
            continue
        if stmt.startswith("create unique index"):
            m = _INDEX.match(stmt)
            if m is None:
                problems.append(f"unique index not of the spec's shape: {stmt[:120]}")
                continue
            col = m.group("col")
            if m.group("pred") != col:
                problems.append(f"index on lower({col}) has predicate on {m.group('pred')}")
            if col not in PLATFORM_COLUMNS.values():
                problems.append(f"unique index on unexpected column {col}")
            indexed[col] = m.group("name")
            continue
        if stmt.startswith("create index"):
            problems.append(f"non-unique index: {stmt[:80]}")
            continue
        if stmt.startswith(("create or replace function", "create function")):
            m = _FUNCTION.match(stmt)
            if m is None:
                problems.append(f"function is not `create or replace function {FUNCTION}()`")
                continue
            functions.append(m)
            continue
        if stmt.startswith(("grant ", "revoke ")):
            m = _FN_PRIV.match(stmt)
            if m is None:
                problems.append(f"grant/revoke on something other than {FUNCTION}(): {stmt[:80]}")
                continue
            target = revoked if m.group("action") == "revoke" else granted
            target |= _roles(m.group("roles"))
            continue
        if stmt.startswith(("comment on ", "alter function ")):
            if stmt.startswith("alter function") and not re.match(
                rf"^alter function {FUNCTION}\(\) (security invoker|set search_path)", stmt
            ):
                problems.append(f"unexpected alter function: {stmt[:80]}")
            continue
        problems.append(f"statement out of scope: {stmt[:80]}")

    for col in PLATFORM_COLUMNS.values():
        if col not in indexed:
            problems.append(f"no partial unique index on lower({col})")
    if len(set(indexed.values())) != len(indexed):
        problems.append("two indexes share a name")

    if len(functions) != 1:
        problems.append(f"expected one {FUNCTION}() definition, found {len(functions)}")
    else:
        fn = functions[0]
        if fn.group("ret") not in ("integer", "int", "int4"):
            problems.append(f"{FUNCTION}() returns {fn.group('ret')}, not integer")
        rest = fn.group("rest")
        if "security definer" in rest:
            problems.append(f"{FUNCTION}() must be security invoker")
        if not re.search(r"\blanguage (plpgsql|sql)\b", rest):
            problems.append(f"{FUNCTION}() language must be plpgsql or sql")
        body_match = _DOLLAR_BODY.search(rest)
        body = body_match.group("body") if body_match else ""
        if not body:
            problems.append(f"{FUNCTION}() has no dollar-quoted body")
        if not re.search(r"\bupdate (?:only )?documents\b", body):
            problems.append(f"{FUNCTION}() does not update documents")
        if not re.search(r"\bset creator_id = ", body):
            problems.append(f"{FUNCTION}() does not set creator_id")
        for upd in _DOCUMENTS_SET.finditer(body):
            targets = {
                part.split("=")[0].strip().split(".")[-1]
                for part in re.split(r", (?![^()]*\))", upd.group(1))
            }
            if targets != {"creator_id"}:
                problems.append(f"{FUNCTION}() sets a column other than creator_id: {targets}")
        if not re.search(r"creator_id is null", body):
            problems.append(f"{FUNCTION}() must only fill a null creator_id")
        if not re.search(r"ltrim\((?:[a-z_]+\.)?account_handle, '@'\)", body):
            problems.append(f"{FUNCTION}() must compare ltrim(account_handle, '@')")
        if not re.search(r"lower\(ltrim\((?:[a-z_]+\.)?account_handle, '@'\)\)", body):
            problems.append(f"{FUNCTION}() must lower-case the document handle")
        for platform, col in PLATFORM_COLUMNS.items():
            if f"'{platform}'" not in body or col not in body:
                problems.append(f"{FUNCTION}() does not map '{platform}' to {col}")
        if re.search(r"\b(delete from|truncate|insert into|drop)\b", body):
            problems.append(f"{FUNCTION}() deletes, inserts or drops")

    missing = CLIENT_ROLES - revoked
    if missing:
        problems.append(f"execute not revoked from {sorted(missing)}")
    if "service_role" not in granted:
        problems.append("execute not granted to service_role")
    if granted & CLIENT_ROLES:
        problems.append(f"execute granted to {sorted(granted & CLIENT_ROLES)}")
    if "service_role" in revoked and "service_role" not in granted:
        problems.append("execute revoked from service_role")
    return problems


# ---------------------------------------------------------------------------
# The committed file.
# ---------------------------------------------------------------------------


def _files() -> list[str]:
    return sorted(p.name for p in MIGRATIONS_DIR.glob(f"*_{MIGRATION_NAME}.sql"))


def _sql() -> str:
    files = _files()
    assert len(files) == 1, f"expected one *_{MIGRATION_NAME}.sql migration, found {files}"
    return (MIGRATIONS_DIR / files[0]).read_text(encoding="utf-8")


def test_task372_spec_migration_committed_with_apply_migration_version() -> None:
    files = _files()
    assert len(files) == 1, f"found {files}"
    match = FILENAME_RE.match(files[0])
    assert match is not None, files[0]
    assert match.group(2) == MIGRATION_NAME
    assert match.group(1) > PREVIOUS_VERSION, "version must be the one apply_migration assigns"


def test_task372_spec_is_the_newest_migration() -> None:
    files = _files()
    assert files, f"no *_{MIGRATION_NAME}.sql"
    name = files[0]
    # Task 374's ``*_creator_candidates.sql`` (the service-only candidates table) comes after.
    # So does task 467's ``*_places_build_tables.sql`` (service-only places tables).
    # And task 473's ``*_places_publish.sql`` (service-only function).
    # And task 511's ``*_cafe_match_holds.sql`` (service-only table).
    later = (
        "_creator_candidates.sql",
        "_places_build_tables.sql",
        "_places_publish.sql",
        "_cafe_match_holds.sql",
        # Task 476: the service-only places_cutover_* snapshot tables.
        "_places_cutover_snapshot.sql",
    )
    others = [
        p.name
        for p in MIGRATIONS_DIR.glob("*.sql")
        if p.name != name and not p.name.endswith(later)
    ]
    assert all(o[:14] < name[:14] for o in others), others


def test_task372_criterion_2_migration_checker_stays_clean() -> None:
    """Re-runnable, no drop / delete / truncate (tests/test_migrations.py rules)."""
    _sql()
    assert migration_problems(MIGRATIONS_DIR) == []


def test_task372_all_criteria_file_breaks_no_rule() -> None:
    assert creator_link_problems(_sql()) == []


@pytest.mark.parametrize("col", sorted(PLATFORM_COLUMNS.values()))
def test_task372_criterion_1_partial_unique_index_on_lower_handle(col: str) -> None:
    found = [m for s in split_statements(_sql()) if (m := _INDEX.match(s)) and m["col"] == col]
    assert len(found) == 1, f"expected one unique index on lower({col}) where {col} is not null"
    assert found[0]["pred"] == col


def test_task372_criterion_5_execute_revoked_from_clients_granted_to_service_role() -> None:
    revoked: set[str] = set()
    granted: set[str] = set()
    for stmt in split_statements(_sql()):
        if m := _FN_PRIV.match(stmt):
            (revoked if m["action"] == "revoke" else granted).update(_roles(m["roles"]))
    assert CLIENT_ROLES <= revoked, f"revoked only from {sorted(revoked)}"
    assert "service_role" in granted
    assert not granted & CLIENT_ROLES


def test_task372_spec_function_is_security_invoker() -> None:
    stmts = [m for s in split_statements(_sql()) if (m := _FUNCTION.match(s))]
    assert len(stmts) == 1
    assert "security definer" not in stmts[0]["rest"]


def test_task372_spec_no_creator_rows_added_and_no_data_changes() -> None:
    """Out of scope: adding creator rows. The migration itself changes no rows."""
    sql = normalise(_sql())
    assert not re.search(r"\binsert into (only )?content_creators\b", sql)
    outside = _DOLLAR_BODY.sub(" ", sql)
    assert not re.search(r"\b(update|insert into|delete from|truncate)\b", outside), (
        "only the function body may write rows"
    )


def test_task372_spec_step_not_added_to_the_schedule() -> None:
    """Out of scope: adding creators_link to pipeline.yml's schedule."""
    workflow = MIGRATIONS_DIR.parents[1] / ".github" / "workflows" / "pipeline.yml"
    assert "creators_link" not in workflow.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# The checker on a reference SQL and on mutations of it.
# ---------------------------------------------------------------------------

REFERENCE_SQL = """
create unique index if not exists content_creators_tiktok_handle_lower_key
  on public.content_creators (lower(tiktok_handle)) where tiktok_handle is not null;
create unique index if not exists content_creators_instagram_handle_lower_key
  on public.content_creators (lower(instagram_handle)) where instagram_handle is not null;
create unique index if not exists content_creators_youtube_handle_lower_key
  on public.content_creators (lower(youtube_handle)) where youtube_handle is not null;

create or replace function public.link_creator_documents()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  n integer;
begin
  update public.documents d
     set creator_id = c.id
    from public.content_creators c
   where d.creator_id is null
     and lower(ltrim(d.account_handle, '@')) = lower(case d.source_name
           when 'tiktok' then c.tiktok_handle
           when 'instagram' then c.instagram_handle
           when 'youtube' then c.youtube_handle
         end);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.link_creator_documents() from public, anon, authenticated;
grant execute on function public.link_creator_documents() to service_role;
"""


def test_task372_checker_accepts_reference_sql() -> None:
    assert creator_link_problems(REFERENCE_SQL) == []


def test_task372_checker_accepts_upper_case_quoted_and_separate_revokes() -> None:
    sql = REFERENCE_SQL.upper().replace("'@'", "'@'")
    sql = sql.replace("'TIKTOK'", "'tiktok'").replace("'INSTAGRAM'", "'instagram'")
    sql = sql.replace("'YOUTUBE'", "'youtube'")
    sql = sql.replace(
        "FROM PUBLIC, ANON, AUTHENTICATED;",
        'FROM PUBLIC;\nREVOKE ALL ON FUNCTION "public"."link_creator_documents"() FROM anon;'
        "\nREVOKE EXECUTE ON FUNCTION link_creator_documents() FROM authenticated;",
    )
    assert creator_link_problems(sql) == []


def test_task372_checker_accepts_language_sql_with_a_cte() -> None:
    body = (
        "create or replace function link_creator_documents() returns integer language sql"
        " security invoker as $fn$ with linked as (update documents d set creator_id = c.id"
        " from content_creators c where d.creator_id is null and lower(ltrim(d.account_handle,"
        " '@')) = lower(case d.source_name when 'tiktok' then c.tiktok_handle when 'instagram'"
        " then c.instagram_handle when 'youtube' then c.youtube_handle end) returning 1)"
        " select count(*)::integer from linked $fn$;"
    )
    head, _, tail = REFERENCE_SQL.partition("create or replace function")
    tail = tail[tail.index("$$;") + 3 :]
    assert creator_link_problems(head + body + tail) == []


MUTATIONS: list[tuple[str, str, str, str]] = [
    (
        "index-without-lower",
        "(lower(tiktok_handle))",
        "(tiktok_handle)",
        "unique index not of the spec's shape",
    ),
    (
        "index-without-predicate",
        " where instagram_handle is not null;",
        ";",
        "unique index not of the spec's shape",
    ),
    (
        "index-predicate-on-other-column",
        "where youtube_handle is not null",
        "where tiktok_handle is not null",
        "has predicate on",
    ),
    (
        "missing-youtube-index",
        "create unique index if not exists content_creators_youtube_handle_lower_key\n"
        "  on public.content_creators (lower(youtube_handle)) where youtube_handle is not null;",
        "",
        "no partial unique index on lower(youtube_handle)",
    ),
    (
        "index-not-rerunnable",
        "create unique index if not exists content_creators_tiktok",
        "create unique index content_creators_tiktok",
        "unique index not of the spec's shape",
    ),
    ("returns-void", "returns integer", "returns void", "returns void, not integer"),
    ("security-definer", "security invoker", "security definer", "must be security invoker"),
    (
        "overwrites-linked-creator",
        "where d.creator_id is null\n     and",
        "where",
        "must only fill a null creator_id",
    ),
    (
        "no-at-strip",
        "lower(ltrim(d.account_handle, '@'))",
        "lower(d.account_handle)",
        "must compare ltrim(account_handle, '@')",
    ),
    (
        "case-sensitive-document-handle",
        "lower(ltrim(d.account_handle, '@'))",
        "ltrim(d.account_handle, '@')",
        "must lower-case the document handle",
    ),
    (
        "youtube-not-mapped",
        "           when 'youtube' then c.youtube_handle\n",
        "",
        "does not map 'youtube' to youtube_handle",
    ),
    (
        "touches-other-column",
        "set creator_id = c.id\n",
        "set creator_id = c.id, processed_at = null\n",
        "sets a column other than creator_id",
    ),
    (
        "anon-keeps-execute",
        "from public, anon, authenticated;",
        "from public, authenticated;",
        "execute not revoked from ['anon']",
    ),
    (
        "public-keeps-execute",
        "from public, anon, authenticated;",
        "from anon, authenticated;",
        "execute not revoked from ['public']",
    ),
    (
        "service-role-not-granted",
        "grant execute on function public.link_creator_documents() to service_role;",
        "",
        "execute not granted to service_role",
    ),
    (
        "granted-to-authenticated",
        "to service_role;",
        "to service_role, authenticated;",
        "execute granted to ['authenticated']",
    ),
]


@pytest.mark.parametrize(
    ("label", "old", "new", "expect"), MUTATIONS, ids=[m[0] for m in MUTATIONS]
)
def test_task372_checker_rejects_mutation(label: str, old: str, new: str, expect: str) -> None:
    assert old in REFERENCE_SQL, f"{label}: mutation does not apply"
    problems = creator_link_problems(REFERENCE_SQL.replace(old, new, 1))
    assert any(expect in p for p in problems), f"{label}: {problems}"


EXTRAS: list[tuple[str, str, str]] = [
    ("transaction", "begin;", "transaction control"),
    (
        "top-level-link",
        "update documents set creator_id = 12 where creator_id is null;",
        "out of scope",
    ),
    (
        "adds-creator-rows",
        "insert into content_creators (name, tiktok_handle) values ('x', 'y')"
        " on conflict do nothing;",
        "out of scope",
    ),
    ("dedupes-by-delete", "delete from content_creators where id > 20;", "out of scope"),
    (
        "all-functions",
        "revoke execute on all functions in schema public from anon;",
        "grant/revoke on something other than",
    ),
    (
        "default-privileges",
        "alter default privileges in schema public revoke execute on functions from anon;",
        "out of scope",
    ),
    (
        "second-definition",
        "create or replace function link_creator_documents() returns integer language sql"
        " as $$ select 0 $$;",
        "expected one link_creator_documents() definition",
    ),
]


@pytest.mark.parametrize(("label", "extra", "expect"), EXTRAS, ids=[e[0] for e in EXTRAS])
def test_task372_checker_rejects_extra_statement(label: str, extra: str, expect: str) -> None:
    problems = creator_link_problems(REFERENCE_SQL + "\n" + extra + "\n")
    assert any(expect in p for p in problems), f"{label}: {problems}"


@pytest.mark.parametrize("sql", ["", "   \n\t ", "-- only a comment\n"])
def test_task372_checker_rejects_empty_and_whitespace_sql(sql: str) -> None:
    assert creator_link_problems(sql) != []


def test_task372_checker_rejects_zero_width_in_column_name() -> None:
    sql = REFERENCE_SQL.replace("(lower(tiktok_handle))", "(lower(tiktok\u200b_handle))", 1)
    assert creator_link_problems(sql) != []
