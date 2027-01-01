"""Acceptance tests for task 206: ``docs/profiles/criteria_queries.sql``.

Task 206 measures opportunity 6's four done criteria on live data. Its queries are kept in
``docs/profiles/criteria_queries.sql`` as read-only selects so anyone can re-run them.

Pinned for the implementer:

- Each done criterion has a label comment on its own line, ``-- done criterion N`` (N = 1
  to 4; text after the number is free, e.g. ``-- done criterion 2: violators``). Each label
  appears exactly once and is followed by at least one statement before the next label.
  No statement comes before the first label. Extra labels (``-- acceptance criterion N``)
  are allowed; their statements are checked for read-only too.
- Read-only means: every statement is a ``select``, ``with ... select``, ``values``,
  ``table`` or ``explain`` (without ``analyze``), or one of the transaction wrappers
  ``begin``, ``rollback``, ``set local role ...``, ``reset role`` (for the anon read,
  done criterion 4). No ``commit``. No insert, update, delete, merge, truncate, DDL,
  grant/revoke, copy, call, do, lock, ``for update``/``for share``, sequence calls, and no
  call of ``refresh_cafe_profiles``. Keywords inside comments and string literals do not
  count; ``updated_at`` and the like are not ``update``.
- If ``begin`` is used, ``rollback`` closes it.

The checker's own behaviour is pinned by ``test_task206_checker_*`` (these pass already).
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
QUERIES = ROOT / "docs" / "profiles" / "criteria_queries.sql"
DONE_CRITERIA = (1, 2, 3, 4)

LABEL = re.compile(r"^\s*--\s*(done|acceptance)\s+criterion\s+(\d+)\b", re.IGNORECASE)

FORBIDDEN_WORDS = {
    "insert",
    "update",
    "delete",
    "merge",
    "upsert",
    "truncate",
    "create",
    "alter",
    "drop",
    "grant",
    "revoke",
    "copy",
    "call",
    "do",
    "lock",
    "vacuum",
    "analyze",
    "cluster",
    "reindex",
    "refresh",
    "comment",
    "security",
    "commit",
    "listen",
    "notify",
    "prepare",
    "execute",
    "discard",
    "into",
    "import",
    "nextval",
    "setval",
    "refresh_cafe_profiles",
    "pg_advisory_lock",
    "pg_advisory_xact_lock",
    "lo_import",
    "pg_read_file",
    "dblink",
    "dblink_exec",
}
READ_STARTS = {"select", "with", "values", "table", "explain", "("}
WRAPPERS = (
    re.compile(
        r"^begin(\s+(transaction|work))?(\s+(read\s+only|isolation\s+level\s+\w+(\s+\w+)?))*$"
    ),
    re.compile(r"^start\s+transaction(\s+read\s+only)?$"),
    re.compile(r"^rollback(\s+(transaction|work))?$"),
    re.compile(r"^abort$"),
    re.compile(r"^set\s+local\s+role\s+\w+$"),
    re.compile(r"^set\s+transaction\s+read\s+only$"),
    re.compile(r"^reset\s+role$"),
)


def strip_sql(sql: str) -> str:
    """Remove comments and the contents of string literals; reject dollar quoting."""
    out: list[str] = []
    i, n = 0, len(sql)
    while i < n:
        two = sql[i : i + 2]
        ch = sql[i]
        if two == "--":
            j = sql.find("\n", i)
            i = n if j < 0 else j
        elif two == "/*":
            j = sql.find("*/", i + 2)
            if j < 0:
                raise ValueError("unterminated block comment")
            i = j + 2
            out.append(" ")
        elif ch == "'":
            j = i + 1
            while True:
                k = sql.find("'", j)
                if k < 0:
                    raise ValueError("unterminated string literal")
                if sql[k + 1 : k + 2] == "'":
                    j = k + 2
                    continue
                break
            out.append("''")
            i = k + 1
        elif ch == "$" and re.match(r"\$\w*\$", sql[i:]) and (i == 0 or not sql[i - 1].isalnum()):
            raise ValueError("dollar-quoted text is not allowed in criteria queries")
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def statements(sql: str) -> list[str]:
    return [s.strip() for s in strip_sql(sql).split(";") if s.strip()]


def write_problems(sql: str) -> list[str]:
    """Every reason a chunk of SQL is not read-only; [] when it is."""
    try:
        stmts = statements(sql)
    except ValueError as exc:
        return [str(exc)]
    problems: list[str] = []
    began = False
    for stmt in stmts:
        norm = re.sub(r"\s+", " ", stmt.lower()).strip()
        if any(w.fullmatch(norm) for w in WRAPPERS):
            if norm.startswith(("begin", "start")):
                began = True
            elif norm.startswith(("rollback", "abort")):
                began = False
            continue
        words = re.findall(r"[a-z_][a-z0-9_$]*", norm)
        first = "(" if norm.startswith("(") else (words[0] if words else "")
        if first not in READ_STARTS:
            problems.append(f"not a read statement: {norm[:60]!r}")
        bad = sorted(set(words) & FORBIDDEN_WORDS)
        # ``explain analyze`` executes the statement; plain ``analyze`` is maintenance.
        if bad:
            problems.append(f"forbidden {bad} in {norm[:60]!r}")
        if re.search(r"\bfor\s+(no\s+key\s+)?(update|share|key\s+share)\b", norm):
            problems.append(f"row lock in {norm[:60]!r}")
    if began:
        problems.append("begin without rollback")
    return problems


def sections(sql: str) -> dict[tuple[str, int], str]:
    """Label -> SQL text up to the next label. Raises on duplicate labels."""
    found: dict[tuple[str, int], str] = {}
    current: tuple[str, int] | None = None
    preamble: list[str] = []
    body: dict[tuple[str, int], list[str]] = {}
    for line in sql.splitlines():
        m = LABEL.match(line)
        if m:
            key = (m.group(1).lower(), int(m.group(2)))
            if key in body:
                raise AssertionError(f"label {key} appears more than once")
            body[key] = []
            current = key
            continue
        (body[current] if current else preamble).append(line)
    if statements("\n".join(preamble)):
        raise AssertionError("statements before the first criterion label")
    for key, lines in body.items():
        found[key] = "\n".join(lines)
    return found


def _text() -> str:
    assert QUERIES.is_file(), f"{QUERIES.relative_to(ROOT)} is missing"
    return QUERIES.read_text(encoding="utf-8")


# --- the deliverable --------------------------------------------------------------------


def test_task206_criteria_queries_file_exists() -> None:
    assert _text().strip()


@pytest.mark.parametrize("n", DONE_CRITERIA)
def test_task206_criteria_queries_one_labelled_query_per_done_criterion(n: int) -> None:
    secs = sections(_text())
    assert ("done", n) in secs, f"no '-- done criterion {n}' label; labels: {sorted(secs)}"
    reads = [
        s
        for s in statements(secs[("done", n)])
        if not any(w.fullmatch(re.sub(r"\s+", " ", s.lower())) for w in WRAPPERS)
    ]
    assert reads, f"done criterion {n} has no query"


def test_task206_criteria_queries_no_unknown_done_labels() -> None:
    extra = [k for k in sections(_text()) if k[0] == "done" and k[1] not in DONE_CRITERIA]
    assert extra == [], f"opportunity 6 has done criteria 1-4 only: {extra}"


def test_task206_criteria_queries_whole_file_is_read_only() -> None:
    assert write_problems(_text()) == []


@pytest.mark.parametrize("n", DONE_CRITERIA)
def test_task206_criteria_queries_each_section_is_read_only(n: int) -> None:
    secs = sections(_text())
    assert ("done", n) in secs
    assert write_problems(secs[("done", n)]) == []


def test_task206_criteria_queries_never_call_refresh() -> None:
    assert "refresh_cafe_profiles" not in strip_sql(_text()).lower()


def test_task206_criteria_queries_use_only_harness_tables() -> None:
    """The queries measure product data; factory_* tables are not part of the criteria."""
    assert not re.search(r"\bfactory_\w+", strip_sql(_text()).lower())


def test_task206_criterion_4_anon_read_is_rolled_back() -> None:
    """Done criterion 4 (anon read): any role switch happens inside begin ... rollback."""
    secs = sections(_text())
    assert ("done", 4) in secs
    norm = [re.sub(r"\s+", " ", s.lower()) for s in statements(secs[("done", 4)])]
    if any(s.startswith("set local role") for s in norm):
        first_set = next(i for i, s in enumerate(norm) if s.startswith("set local role"))
        assert any(s.startswith(("begin", "start")) for s in norm[:first_set])
        assert any(s.startswith(("rollback", "abort")) for s in norm[first_set:])
    assert "anon" in " ".join(norm), "done criterion 4 needs the anon read"


def test_task206_no_new_migration() -> None:
    """Task 206 adds no migration: task 205's stays newest, so the newest guards hold.

    Task 272's ``*_viewer_select_policies.sql`` (grants and policies only) comes after it.
    """
    migrations = sorted(
        p.name
        for p in (ROOT / "supabase" / "migrations").glob("*.sql")
        # Task 275's ``*_default_privileges.sql`` (grants only) comes after it too.
        # The factory's own ``*_factory_plan_reports.sql`` (factory state only) is left out too.
        # Task 372's ``*_creator_handles_unique.sql`` (creator indexes, link function) too.
        # Task 374's ``*_creator_candidates.sql`` (the service-only candidates table) too.
        if not p.name.endswith(
            (
                "_viewer_select_policies.sql",
                "_default_privileges.sql",
                "_factory_plan_reports.sql",
                "_creator_handles_unique.sql",
                "_creator_candidates.sql",
                # Task 467: the service-only places landing, state and shadow tables.
                "_places_build_tables.sql",
                # Task 473: the service-only places_publish() function.
                "_places_publish.sql",
                # Task 511: the service-only cafe_match_holds table.
                "_cafe_match_holds.sql",
                # Task 476: the service-only places_cutover_* snapshot tables.
                "_places_cutover_snapshot.sql",
            )
        )
    )
    assert migrations[-1].endswith("_cafe_profiles_work_friendly.sql"), migrations[-1]


# --- the checker itself (adversarial; pass now) -----------------------------------------


@pytest.mark.parametrize(
    "sql",
    [
        "select count(*) from cafes where work_friendly is null;",
        "select max(updated_at), count(*) filter (where deleted_at is null) from cafe_profiles",
        "with t as (select 1 as x) select * from t;",
        "-- delete from cafes\nselect 1;",
        "/* drop table cafes; */ select 1;",
        "select 'insert into cafes; refresh_cafe_profiles()' as note;",
        "select 'it''s; delete' as s;",
        "begin; set local role anon; select count(*) from cafe_profiles; rollback;",
        "begin read only; select 1; rollback;",
        "values (1), (2);",
        "explain select 1;",
        "(select 1) union all (select 2);",
        "SELECT Count(*) FROM Cafes;",
        "select 'caf\u00e9 \u2615 \u200b' as s;",
        "",
        "   \n\t ",
    ],
)
def test_task206_checker_accepts_read_only(sql: str) -> None:
    assert write_problems(sql) == []


@pytest.mark.parametrize(
    "sql",
    [
        "select refresh_cafe_profiles();",
        "SELECT Refresh_Cafe_Profiles()",
        "select * from public.refresh_cafe_profiles();",
        "update cafes set work_friendly = true;",
        "insert into cafes (name) values ('x');",
        "delete from cafe_profiles;",
        "with d as (delete from cafes returning id) select count(*) from d;",
        "with u as (update cafes set name = name returning id) select 1;",
        "select * into tmp_x from cafes;",
        "select * from cafes for update;",
        "select * from cafes for no key update;",
        "create temp table t as select 1;",
        "drop view v;",
        "truncate cafe_profiles;",
        "do $$ begin perform 1; end $$;",
        "select $q$x$q$;",
        "explain analyze delete from cafes;",
        "begin; select 1; commit;",
        "begin; set local role anon; select 1;",
        "set role anon; select 1;",
        "grant select on cafes to anon;",
        "select nextval('cafes_id_seq');",
        "select 1; /* unterminated",
        "select 'unterminated;",
        "copy cafes to stdout;",
        "call something();",
        "lock table cafes;",
    ],
)
def test_task206_checker_rejects_writes(sql: str) -> None:
    assert write_problems(sql) != []


def test_task206_checker_sections_reject_duplicate_and_preamble() -> None:
    with pytest.raises(AssertionError):
        sections("-- done criterion 1\nselect 1;\n-- done criterion 1\nselect 2;")
    with pytest.raises(AssertionError):
        sections("select 0;\n-- done criterion 1\nselect 1;")
    secs = sections("-- header only\n-- Done Criterion 2: violators\nselect 2;\n")
    assert list(secs) == [("done", 2)]
    # "criterion 10" is not "criterion 1"
    assert ("done", 10) in sections("-- done criterion 10\nselect 1;")
