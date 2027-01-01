"""Acceptance tests for task 374 (file side): the ``creator_candidates`` migration.

The migration ``supabase/migrations/<version>_creator_candidates.sql`` is read as text; no
database is touched. What needs a database is checked on a local Postgres by
``tests/test_task374_creator_candidates_postgres.py`` and, after ``apply_migration``, by the
validator with ``supabase/checks/creator_candidates_live_check.sql``.

Pinned by the spec:

- ``create table if not exists creator_candidates`` with ``id`` identity; ``platform`` text
  checked to 'tiktok' / 'instagram' / 'youtube'; ``handle`` text not null; ``display_name``
  text; ``score numeric(4,3) not null`` checked to 0..1; ``score_parts jsonb not null``;
  ``sources text[] not null``; ``evidence text not null``; ``evidence_urls jsonb not null
  default '[]'``; ``status text not null default 'candidate'`` checked to 'candidate' /
  'promoted' / 'rejected'; ``creator_id bigint references content_creators(id)``;
  ``first_seen_at`` and ``last_scored_at`` timestamptz default now(); ``unique (platform,
  handle)``;
- RLS enabled, no policy, nothing granted to anon / authenticated / public (task 275's
  defaults already give them nothing; a ``revoke`` from them is allowed);
- re-runnable, no drop / delete / truncate, no transaction control, no rows written, no
  function (the promote logic lives in the rendered ``promote.sql``, not in the schema).

``candidate_problems`` is exercised on a reference SQL and on mutations of it, so each rule is
shown to catch the mistake it exists for.
"""

from __future__ import annotations

import re

import pytest

from tests.test_migrations import FILENAME_RE, MIGRATIONS_DIR, migration_problems, normalise
from tests.test_migrations_default_privileges import split_statements

MIGRATION_NAME = "creator_candidates"
# Newest migration before this task: task 372's creator_handles_unique (applied 2026-12-29).
PREVIOUS_VERSION = "20261229081318"
TABLE = "creator_candidates"
PLATFORMS = ("instagram", "tiktok", "youtube")
STATUSES = ("candidate", "promoted", "rejected")
CLIENT_ROLES = frozenset({"public", "anon", "authenticated"})
COLUMNS = (
    "id",
    "platform",
    "handle",
    "display_name",
    "score",
    "score_parts",
    "sources",
    "evidence",
    "evidence_urls",
    "status",
    "creator_id",
    "first_seen_at",
    "last_scored_at",
)
NOT_NULL = ("platform", "handle", "score", "score_parts", "sources", "evidence", "evidence_urls")


# ---------------------------------------------------------------------------
# The checker.
# ---------------------------------------------------------------------------

_CREATE = re.compile(rf"^create table if not exists {TABLE} \((?P<body>.*)\)$")
_RLS = re.compile(rf"^alter table (?:only )?{TABLE} enable row level security$")
_PRIV = re.compile(
    r"^(?P<action>grant|revoke) (?P<privs>.+?) on (?:table )?(?P<obj>[a-z_.]+)"
    r" (?:from|to) (?P<roles>[a-z_, ]+?)(?: cascade| restrict)?$"
)


def _split_top_level(body: str) -> list[str]:
    parts: list[str] = []
    depth = 0
    current: list[str] = []
    for ch in body:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append("".join(current).strip())
            current = []
            continue
        current.append(ch)
    if "".join(current).strip():
        parts.append("".join(current).strip())
    return parts


def _quoted_set(text: str) -> set[str]:
    return set(re.findall(r"'([^']*)'", text))


def _checks(items: list[str]) -> list[str]:
    """Every ``check (...)`` text in the column and table items."""
    return [m.group(0) for item in items for m in re.finditer(r"check \(.*\)", item)]


def _columns(items: list[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for item in items:
        head = item.split(" ", 1)[0]
        if head in ("constraint", "unique", "primary", "check", "foreign", "exclude"):
            continue
        out[head] = item
    return out


def _roles(text: str) -> set[str]:
    return {r.strip() for r in text.split(",") if r.strip()}


def _score_bounded(checks: list[str]) -> bool:
    """A check that keeps score within 0..1 (between, or >= 0 and <= 1, in any order)."""
    for check in checks:
        if not re.search(r"\bscore\b", check):
            continue
        if re.search(r"\bscore between 0(?:\.0+)? and 1(?:\.0+)?\b", check):
            return True
        low = re.search(r"\bscore >= 0(?:\.0+)?\b|\b0(?:\.0+)? <= score\b", check)
        high = re.search(r"\bscore <= 1(?:\.0+)?\b|\b1(?:\.0+)? >= score\b", check)
        if low and high:
            return True
    return False


def candidate_problems(sql: str) -> list[str]:
    """Every rule of the task 374 spec that ``sql`` breaks; empty means it is clean."""
    problems: list[str] = []
    stmts = split_statements(sql)
    if not stmts:
        return ["no statements"]
    creates: list[str] = []
    rls = False
    for stmt in stmts:
        if stmt in ("begin", "commit", "rollback", "end") or stmt.startswith(
            ("begin ", "commit ", "rollback ", "start transaction")
        ):
            problems.append(f"transaction control: {stmt[:40]}")
            continue
        if stmt.startswith("create table"):
            m = _CREATE.match(stmt)
            if m is None:
                problems.append(f"not `create table if not exists {TABLE} (...)`: {stmt[:80]}")
                continue
            creates.append(m.group("body"))
            continue
        if stmt.startswith("alter table"):
            if _RLS.match(stmt):
                rls = True
            else:
                problems.append(f"unexpected alter table: {stmt[:80]}")
            continue
        if stmt.startswith(("create policy", "alter policy")):
            problems.append("a policy is added: the table is service only")
            continue
        if stmt.startswith(("grant ", "revoke ")):
            m = _PRIV.match(stmt)
            if m is None:
                problems.append(f"grant/revoke not understood: {stmt[:80]}")
                continue
            if m.group("action") == "grant" and _roles(m.group("roles")) & CLIENT_ROLES:
                problems.append(f"grants to a client role: {stmt[:80]}")
            continue
        if stmt.startswith(("create index", "create unique index", "comment on ")):
            continue
        if re.match(
            r"^(create (or replace )?function|create (or replace )?view|create trigger)", stmt
        ):
            problems.append(f"out of scope (no function, view or trigger): {stmt[:60]}")
            continue
        problems.append(f"statement out of scope: {stmt[:80]}")

    if len(creates) != 1:
        problems.append(f"expected one create table {TABLE}, found {len(creates)}")
        return problems
    if not rls:
        problems.append("row level security not enabled")

    items = _split_top_level(creates[0])
    cols = _columns(items)
    for wanted in COLUMNS:
        if wanted not in cols:
            problems.append(f"column {wanted} missing")
    for found in cols:
        if found not in COLUMNS:
            problems.append(f"unexpected column {found}")
    checks = _checks(items)

    def col(name: str) -> str:
        return cols.get(name, "")

    if not re.search(r"\bgenerated (always|by default) as identity\b", col("id")):
        problems.append("id is not an identity column")
    if not re.match(r"^id bigint\b", col("id")):
        problems.append("id is not bigint")
    if not any("primary key" in i for i in items):
        problems.append("no primary key")
    for name in NOT_NULL:
        if name in cols and "not null" not in col(name) and "primary key" not in col(name):
            problems.append(f"{name} is not `not null`")
    if col("status") and "not null" not in col("status"):
        problems.append("status is not `not null`")
    for name, typ in (
        ("platform", "text"),
        ("handle", "text"),
        ("display_name", "text"),
        ("evidence", "text"),
        ("status", "text"),
        ("score_parts", "jsonb"),
        ("evidence_urls", "jsonb"),
        ("sources", "text\\[\\]"),
        ("creator_id", "bigint"),
        ("first_seen_at", "(timestamptz|timestamp with time zone)"),
        ("last_scored_at", "(timestamptz|timestamp with time zone)"),
    ):
        if name in cols and not re.match(rf"^{name} {typ}(\s|$)", col(name)):
            problems.append(f"{name} is not {typ}")
    if col("score") and not re.match(r"^score numeric\(4, ?3\)", col("score")):
        problems.append("score is not numeric(4,3)")
    if not _score_bounded(checks):
        problems.append("no check keeping score within 0..1")
    platform_checks = [c for c in checks if "platform" in c]
    if not platform_checks or _quoted_set(" ".join(platform_checks)) != set(PLATFORMS):
        problems.append(f"platform check is not exactly {PLATFORMS}")
    status_checks = [c for c in checks if "status" in c]
    if not status_checks or _quoted_set(" ".join(status_checks)) != set(STATUSES):
        problems.append(f"status check is not exactly {STATUSES}")
    if col("status") and not re.search(r"\bdefault 'candidate'", col("status")):
        problems.append("status default is not 'candidate'")
    if col("evidence_urls") and not re.search(r"\bdefault '\[\]'(::jsonb)?", col("evidence_urls")):
        problems.append("evidence_urls default is not '[]'")
    for name in ("first_seen_at", "last_scored_at"):
        if name in cols and not re.search(r"\bdefault (now\(\)|current_timestamp)", col(name)):
            problems.append(f"{name} has no default now()")
    fk = col("creator_id")
    if fk and not re.search(r"\breferences content_creators ?\(id\)", fk):
        if not any(
            re.search(r"foreign key \(creator_id\) references content_creators ?\(id\)", i)
            for i in items
        ):
            problems.append("creator_id does not reference content_creators(id)")
    if re.search(r"\bon delete cascade\b", " ".join(items)):
        problems.append("on delete cascade would remove candidates with a creator")
    if not any(re.search(r"\bunique \(platform, handle\)", i) for i in items):
        problems.append("no unique (platform, handle)")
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


def test_task374_spec_migration_committed_with_apply_migration_version() -> None:
    files = _files()
    assert len(files) == 1, f"found {files}"
    match = FILENAME_RE.match(files[0])
    assert match is not None, files[0]
    assert match.group(2) == MIGRATION_NAME
    assert match.group(1) > PREVIOUS_VERSION, "version must be the one apply_migration assigns"


def test_task374_spec_is_the_newest_migration() -> None:
    files = _files()
    assert files, f"no *_{MIGRATION_NAME}.sql"
    name = files[0]
    # Task 467's ``*_places_build_tables.sql`` (service-only places tables) comes after it.
    # So does task 473's ``*_places_publish.sql`` (service-only function).
    # And task 511's ``*_cafe_match_holds.sql`` (service-only table).
    # And task 476's ``*_places_cutover_snapshot.sql`` (service-only snapshot tables).
    later = (
        "_places_build_tables.sql",
        "_places_publish.sql",
        "_cafe_match_holds.sql",
        "_places_cutover_snapshot.sql",
    )
    others = [
        p.name
        for p in MIGRATIONS_DIR.glob("*.sql")
        if p.name != name and not p.name.endswith(later)
    ]
    assert all(o[:14] < name[:14] for o in others), others


def test_task374_criterion_1_migration_checker_stays_clean() -> None:
    """Re-runnable, no drop / delete / truncate (tests/test_migrations.py rules)."""
    _sql()
    assert migration_problems(MIGRATIONS_DIR) == []


def test_task374_all_criteria_file_breaks_no_rule() -> None:
    assert candidate_problems(_sql()) == []


def test_task374_criterion_1_no_policy_and_no_client_grant() -> None:
    sql = normalise(_sql())
    assert "create policy" not in sql
    for stmt in split_statements(_sql()):
        if stmt.startswith("grant "):
            assert not re.search(r"\b(anon|authenticated|public)\b\s*$", stmt), stmt


def test_task374_spec_migration_writes_no_rows() -> None:
    """The migration only creates the table: no insert, update, delete or truncate."""
    sql = normalise(_sql())
    assert not re.search(r"\b(insert into|update|delete from|truncate)\b", sql)
    assert "content_creators" in sql, "creator_id must reference content_creators"
    assert not re.search(r"\balter table (only )?content_creators\b", sql)


# ---------------------------------------------------------------------------
# The checker on a reference SQL and on mutations of it.
# ---------------------------------------------------------------------------

REFERENCE_SQL = """
-- Task 374 reference.
create table if not exists public.creator_candidates (
    id bigint generated by default as identity primary key,
    platform text not null check (platform in ('tiktok', 'instagram', 'youtube')),
    handle text not null,
    display_name text,
    score numeric(4, 3) not null check (score >= 0 and score <= 1),
    score_parts jsonb not null,
    sources text[] not null,
    evidence text not null,
    evidence_urls jsonb not null default '[]'::jsonb,
    status text not null default 'candidate'
        check (status in ('candidate', 'promoted', 'rejected')),
    creator_id bigint references public.content_creators (id),
    first_seen_at timestamptz not null default now(),
    last_scored_at timestamptz not null default now(),
    unique (platform, handle)
);

alter table public.creator_candidates enable row level security;
"""


def test_task374_checker_accepts_reference_sql() -> None:
    assert candidate_problems(REFERENCE_SQL) == []


def test_task374_checker_accepts_upper_case_named_constraints_and_a_revoke() -> None:
    sql = REFERENCE_SQL.upper().replace("'TIKTOK'", "'tiktok'")
    sql = sql.replace("'INSTAGRAM'", "'instagram'").replace("'YOUTUBE'", "'youtube'")
    sql = sql.replace("'CANDIDATE'", "'candidate'").replace("'PROMOTED'", "'promoted'")
    sql = sql.replace("'REJECTED'", "'rejected'").replace("'[]'", "'[]'")
    sql = sql.replace(
        "UNIQUE (PLATFORM, HANDLE)",
        "CONSTRAINT creator_candidates_platform_handle_key UNIQUE (PLATFORM, HANDLE)",
    )
    sql = sql.replace("CHECK (SCORE >= 0 AND SCORE <= 1)", "CHECK (SCORE BETWEEN 0 AND 1)")
    sql += "\nREVOKE ALL ON TABLE public.creator_candidates FROM anon, authenticated;\n"
    assert candidate_problems(sql) == []


def test_task374_checker_accepts_timestamp_with_time_zone_and_current_timestamp() -> None:
    sql = REFERENCE_SQL.replace(
        "first_seen_at timestamptz not null default now()",
        "first_seen_at timestamp with time zone default current_timestamp",
    )
    assert candidate_problems(sql) == []


MUTATIONS = [
    ("no if not exists", "create table if not exists", "create table", "create table"),
    ("no rls", "alter table public.creator_candidates enable row level security;", "", "row level"),
    ("twitter allowed", "'youtube')", "'youtube', 'twitter')", "platform check"),
    ("youtube missing", ", 'youtube')", ")", "platform check"),
    ("score unbounded", "check (score >= 0 and score <= 1)", "", "score within"),
    ("score only >= 0", "score >= 0 and score <= 1", "score >= 0", "score within"),
    ("score up to 10", "score <= 1", "score <= 10", "score within"),
    ("score numeric(5,2)", "numeric(4, 3)", "numeric(5, 2)", "numeric(4,3)"),
    ("score nullable", "numeric(4, 3) not null", "numeric(4, 3)", "score is not"),
    ("handle nullable", "handle text not null", "handle text", "handle is not"),
    ("sources not array", "sources text[] not null", "sources text not null", "sources is not"),
    ("evidence nullable", "evidence text not null", "evidence text", "evidence is not"),
    ("no evidence_urls default", " default '[]'::jsonb", "", "evidence_urls default"),
    ("status default", "default 'candidate'", "default 'promoted'", "status default"),
    ("status extra value", "'rejected'))", "'rejected', 'deleted'))", "status check"),
    ("no unique", ",\n    unique (platform, handle)", "", "unique (platform, handle)"),
    ("unique handle only", "unique (platform, handle)", "unique (handle)", "unique (platform"),
    ("no fk", "references public.content_creators (id)", "", "reference content_creators"),
    (
        "fk cascade",
        "references public.content_creators (id)",
        "references public.content_creators (id) on delete cascade",
        "cascade",
    ),
    ("no identity", "generated by default as identity ", "", "identity"),
    ("score_parts missing", "    score_parts jsonb not null,\n", "", "score_parts missing"),
    ("extra column", "display_name text,", "display_name text, owner_note text,", "unexpected"),
    (
        "no first_seen default",
        "first_seen_at timestamptz not null default now()",
        "first_seen_at timestamptz",
        "first_seen_at has no default",
    ),
]


@pytest.mark.parametrize(
    ("label", "old", "new", "expect"), MUTATIONS, ids=[m[0] for m in MUTATIONS]
)
def test_task374_checker_rejects_mutation(label: str, old: str, new: str, expect: str) -> None:
    assert old in REFERENCE_SQL, label
    problems = candidate_problems(REFERENCE_SQL.replace(old, new, 1))
    assert any(expect in p for p in problems), (label, problems)


EXTRAS = [
    ("anon select", "grant select on creator_candidates to anon;", "client role"),
    ("authenticated all", "grant all on table creator_candidates to authenticated;", "client role"),
    ("public select", "grant select on public.creator_candidates to public;", "client role"),
    ("policy", "create policy p on creator_candidates for select to anon using (true);", "policy"),
    ("transaction", "begin;", "transaction"),
    ("drop", "drop table if exists creator_candidates_old;", "out of scope"),
    ("delete", "delete from creator_candidates;", "out of scope"),
    ("truncate", "truncate creator_candidates;", "out of scope"),
    ("seed rows", "insert into creator_candidates (platform) values ('tiktok');", "out of scope"),
    (
        "touch creators",
        "alter table content_creators add column if not exists x text;",
        "alter table",
    ),
    (
        "promote function",
        "create or replace function promote_candidates() returns void"
        " language sql as $$ select 1 $$;",
        "no function",
    ),
]


@pytest.mark.parametrize(("label", "extra", "expect"), EXTRAS, ids=[e[0] for e in EXTRAS])
def test_task374_checker_rejects_extra_statement(label: str, extra: str, expect: str) -> None:
    problems = candidate_problems(REFERENCE_SQL + "\n" + extra + "\n")
    assert any(expect in p for p in problems), (label, problems)


@pytest.mark.parametrize("sql", ["", "   \n\t", "-- only a comment\n"])
def test_task374_checker_rejects_empty_and_whitespace_sql(sql: str) -> None:
    assert candidate_problems(sql) != []


def test_task374_checker_rejects_two_create_tables() -> None:
    assert any("found 2" in p for p in candidate_problems(REFERENCE_SQL + REFERENCE_SQL))
