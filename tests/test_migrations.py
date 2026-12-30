"""Acceptance tests for task 24: committed Supabase migrations.

These tests read only the SQL files under ``supabase/migrations/``; they never touch the
database. Criteria that need the live database (``list_migrations`` byte equality, row counts,
constraint violations, RLS state, re-apply in a rolled-back transaction) are checked by the
validator with SQL.

The expectations for the baseline migration were taken from the live schema of project
``uxyvxepuscjnqdboptzg`` on 2026-11-29 (``information_schema.columns``, ``pg_constraint``,
``pg_indexes``, ``pg_class.relrowsecurity``).
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS_DIR = REPO_ROOT / "supabase" / "migrations"
CODEBASE_MD = REPO_ROOT / "factory" / "CODEBASE.md"

FILENAME_RE = re.compile(r"^(\d{14})_([a-z0-9_]+)\.sql$")
PRODUCT_TABLES = ("cafes", "content_creators", "documents", "cafe_mentions")
BASELINE_TABLES = (*PRODUCT_TABLES, "_cafes_raw")
NEW_TABLES = ("cafe_sources", "cafe_match_reviews")
PROTECTED_TABLES = (*BASELINE_TABLES, *NEW_TABLES)

# ---------------------------------------------------------------------------
# Migration checker (the re-runnable / non-destructive rules from the spec).
# ---------------------------------------------------------------------------

_DESTRUCTIVE = (
    (re.compile(r"\bdrop\s+table\b"), "drop table"),
    # ``truncate`` as a statement, not as a privilege name in a grant/revoke list (task 275
    # revokes the TRUNCATE privilege: ``revoke insert, ..., truncate on tables from anon``).
    (re.compile(r"\btruncate\b(?!\s*(?:,|on\b|\)|'\s*\)))"), "truncate"),
    (re.compile(r"\bdelete\s+from\b"), "delete from"),
)


def strip_sql_comments(sql: str) -> str:
    """Remove ``--`` line comments and ``/* */`` block comments."""
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    return re.sub(r"--[^\n]*", " ", sql)


def normalise(sql: str) -> str:
    """Lowercase, drop comments and ``public.`` prefixes, collapse whitespace."""
    text = strip_sql_comments(sql).lower()
    text = re.sub(r'"([a-z_][a-z0-9_]*)"', r"\1", text)
    text = re.sub(r"\bpublic\.", "", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\(\s+", "(", text)
    text = re.sub(r"\s+\)", ")", text)
    return re.sub(r"\s*,\s*", ", ", text)


def statements(sql: str) -> list[str]:
    """Split normalised SQL on semicolons (good enough for plain DDL files)."""
    return [s.strip() for s in normalise(sql).split(";") if s.strip()]


def migration_problems(directory: Path) -> list[str]:
    """Return every rule violation in ``directory``; an empty list means it is clean."""
    problems: list[str] = []
    files = sorted(p for p in directory.iterdir() if p.is_file() and not p.name.startswith("."))
    if not any(p.suffix == ".sql" for p in files):
        problems.append("no .sql migration files")
    versions: dict[str, str] = {}
    for path in files:
        match = FILENAME_RE.match(path.name)
        if match is None:
            problems.append(f"{path.name}: name is not <14 digits>_<name>.sql")
            continue
        version = match.group(1)
        if version in versions:
            problems.append(f"{path.name}: version {version} also used by {versions[version]}")
        versions[version] = path.name
        text = normalise(path.read_text(encoding="utf-8"))
        for pattern, label in _DESTRUCTIVE:
            if pattern.search(text):
                problems.append(f"{path.name}: contains `{label}`")
        for stmt in statements(path.read_text(encoding="utf-8")):
            if re.match(r"create (unlogged )?table ", stmt) and not stmt.startswith(
                ("create table if not exists", "create unlogged table if not exists")
            ):
                problems.append(f"{path.name}: create table without if not exists")
            if re.match(r"create (unique )?index ", stmt) and not re.match(
                r"create (unique )?index (concurrently )?if not exists", stmt
            ):
                problems.append(f"{path.name}: create index without if not exists")
            for add in re.finditer(r"\badd column\b(?! if not exists)", stmt):
                problems.append(f"{path.name}: add column without if not exists at {add.start()}")
            if re.match(r"(with .*\))?\s*insert into ", stmt) and "on conflict" not in stmt:
                problems.append(f"{path.name}: insert without on conflict")
            if re.match(r"create (type|extension|schema|sequence) ", stmt) and (
                "if not exists" not in stmt
            ):
                problems.append(f"{path.name}: create without if not exists")
    return problems


# ---------------------------------------------------------------------------
# Helpers over the real migration files.
# ---------------------------------------------------------------------------


def _sql_files() -> list[Path]:
    assert MIGRATIONS_DIR.is_dir(), "supabase/migrations/ does not exist"
    return sorted(p for p in MIGRATIONS_DIR.glob("*.sql") if p.is_file())


def _migration(name: str) -> Path:
    matches = [p for p in _sql_files() if p.name.endswith(f"_{name}.sql")]
    assert len(matches) == 1, (
        f"expected exactly one *_{name}.sql, found {[p.name for p in matches]}"
    )
    return matches[0]


def _baseline() -> str:
    return normalise(_migration("baseline_product_tables").read_text(encoding="utf-8"))


def _sources() -> str:
    return normalise(_migration("cafe_sources_and_reviews").read_text(encoding="utf-8"))


def _split_top_level(body: str) -> list[str]:
    parts: list[str] = []
    depth = 0
    current: list[str] = []
    in_quote = False
    for ch in body:
        if ch == "'":
            in_quote = not in_quote
        elif not in_quote and ch == "(":
            depth += 1
        elif not in_quote and ch == ")":
            depth -= 1
        if ch == "," and depth == 0 and not in_quote:
            parts.append("".join(current).strip())
            current = []
        else:
            current.append(ch)
    if "".join(current).strip():
        parts.append("".join(current).strip())
    return parts


def _table_body(sql: str, table: str) -> str:
    match = re.search(
        rf"create table if not exists {re.escape(table)} ?\((.*?)\)\s*;", sql, flags=re.DOTALL
    )
    assert match is not None, f"no `create table if not exists {table} (...)`"
    return match.group(1)


def _table_items(sql: str, table: str) -> list[str]:
    return _split_top_level(_table_body(sql, table))


def _column_def(sql: str, table: str, column: str) -> str:
    for item in _table_items(sql, table):
        if re.match(rf"{re.escape(column)} ", item):
            return item
    raise AssertionError(f"{table}.{column} is not defined in its create table")


def _vals(text: str) -> str:
    """Normalise a check list such as ``in ('a', 'b')`` / ``= any (array['a'::text])``."""
    return re.sub(r"::text|\s", "", text)


# ---------------------------------------------------------------------------
# Spec item 1 / criterion 1 (file side): both migrations committed with ordered names.
# ---------------------------------------------------------------------------


def test_task24_criterion_1_both_migration_files_committed() -> None:
    _migration("baseline_product_tables")
    _migration("cafe_sources_and_reviews")


def test_task24_criterion_1_filenames_are_14_digit_versions() -> None:
    files = _sql_files()
    assert files, "no .sql files in supabase/migrations/"
    for path in files:
        assert FILENAME_RE.match(path.name), f"{path.name} is not <14 digits>_<name>.sql"


def test_task24_criterion_1_baseline_version_precedes_sources_version() -> None:
    base = FILENAME_RE.match(_migration("baseline_product_tables").name)
    new = FILENAME_RE.match(_migration("cafe_sources_and_reviews").name)
    assert base is not None and new is not None
    assert base.group(1) < new.group(1), "baseline must be applied before cafe_sources_and_reviews"


def test_task24_criterion_1_versions_are_unique() -> None:
    versions = [p.name[:14] for p in _sql_files()]
    assert len(versions) == len(set(versions)), f"duplicate versions: {versions}"


# ---------------------------------------------------------------------------
# Spec item 1: baseline matches the live product schema.
# ---------------------------------------------------------------------------

# column -> (type regex, not null?, default regex or None). From information_schema 2026-11-29.
LIVE_COLUMNS: dict[str, dict[str, tuple[str, bool, str | None]]] = {
    "cafes": {
        "id": (r"bigint( primary key)? generated always as identity", True, None),
        "camis": ("text", False, None),
        "name": ("text", True, None),
        "chain": ("text", False, None),
        "location_count": ("(integer|int|int4)", False, None),
        "category": ("text", False, None),
        "is_airport": ("(boolean|bool)", True, "false"),
        "work_friendly": ("(boolean|bool)", False, None),
        "address": ("text", False, None),
        "borough": ("text", False, None),
        "zipcode": ("text", False, None),
        "phone": ("text", False, None),
        "latitude": ("(double precision|float8)", False, None),
        "longitude": ("(double precision|float8)", False, None),
        "neighborhood_code": ("text", False, None),
        "last_inspection_date": ("date", False, None),
        "not_yet_inspected": ("(boolean|bool)", True, "false"),
        "source": ("text", False, None),
        "created_at": ("(timestamptz|timestamp with time zone)", True, r"now\(\)"),
        "updated_at": ("(timestamptz|timestamp with time zone)", True, r"now\(\)"),
    },
    "content_creators": {
        "id": (r"bigint( primary key)? generated always as identity", True, None),
        "name": ("text", True, None),
        "niche": ("text", False, None),
        "tiktok_handle": ("text", False, None),
        "instagram_handle": ("text", False, None),
        "youtube_handle": ("text", False, None),
        "created_at": ("(timestamptz|timestamp with time zone)", True, r"now\(\)"),
        "updated_at": ("(timestamptz|timestamp with time zone)", True, r"now\(\)"),
        "description": ("text", False, None),
    },
    "documents": {
        "id": (r"bigint( primary key)? generated always as identity", True, None),
        "source_type": ("text", True, None),
        "source_name": ("text", False, None),
        "url": ("text", True, None),
        "creator_id": ("bigint", False, None),
        "title": ("text", False, None),
        "body": ("text", False, None),
        "published_at": ("(timestamptz|timestamp with time zone)", False, None),
        "collected_at": ("(timestamptz|timestamp with time zone)", True, r"now\(\)"),
        "processed_at": ("(timestamptz|timestamp with time zone)", False, None),
    },
    "cafe_mentions": {
        "id": (r"bigint( primary key)? generated always as identity", True, None),
        "document_id": ("bigint", True, None),
        "cafe_id": ("bigint", False, None),
        "raw_name": ("text", True, None),
        "location_hint": ("text", False, None),
        "attributes": ("jsonb", True, r"'\{\}'(::jsonb)?"),
        "sentiment": ("text", False, None),
        "evidence": ("text", False, None),
        "match_score": ("(real|float4)", False, None),
        "needs_review": ("(boolean|bool)", True, "true"),
        "created_at": ("(timestamptz|timestamp with time zone)", True, r"now\(\)"),
    },
    "_cafes_raw": {
        "payload": ("jsonb", False, None),
        "fetched_at": ("(timestamptz|timestamp with time zone)", True, r"now\(\)"),
    },
}


@pytest.mark.parametrize("table", BASELINE_TABLES)
def test_task24_spec_baseline_creates_table_if_not_exists(table: str) -> None:
    _table_body(_baseline(), table)


def test_task24_spec_baseline_excludes_factory_tables() -> None:
    assert "factory_" not in _baseline(), "baseline must not include factory_* tables"


@pytest.mark.parametrize(
    ("table", "column"),
    [(t, c) for t, cols in LIVE_COLUMNS.items() for c in cols],
)
def test_task24_spec_baseline_column_matches_live(table: str, column: str) -> None:
    type_re, not_null, default_re = LIVE_COLUMNS[table][column]
    definition = _column_def(_baseline(), table, column)
    assert re.match(rf"{re.escape(column)} {type_re}\b", definition), (
        f"{table}.{column}: type should match {type_re!r}, got {definition!r}"
    )
    has_not_null = "not null" in definition or "primary key" in definition
    assert has_not_null == not_null, f"{table}.{column}: not null should be {not_null}"
    if default_re is None:
        assert " default " not in f" {definition} ", f"{table}.{column}: unexpected default"
    else:
        assert re.search(rf"\bdefault {default_re}", definition), (
            f"{table}.{column}: default should match {default_re!r}, got {definition!r}"
        )


@pytest.mark.parametrize("table", BASELINE_TABLES)
def test_task24_spec_baseline_has_no_extra_columns(table: str) -> None:
    keywords = ("constraint", "primary key", "unique", "check", "foreign key", "exclude")
    defined = {
        item.split(" ", 1)[0]
        for item in _table_items(_baseline(), table)
        if not item.startswith(keywords)
    }
    assert defined == set(LIVE_COLUMNS[table]), f"{table}: columns differ from live schema"


@pytest.mark.parametrize("table", ["cafes", "content_creators", "documents", "cafe_mentions"])
def test_task24_spec_baseline_primary_key_on_id(table: str) -> None:
    body = _table_body(_baseline(), table)
    assert "primary key" in _column_def(_baseline(), table, "id") or re.search(
        r"primary key ?\(id\)", body
    ), f"{table}: primary key (id) missing"


def test_task24_spec_baseline_cafes_camis_unique() -> None:
    body = _table_body(_baseline(), "cafes")
    assert "unique" in _column_def(_baseline(), "cafes", "camis") or re.search(
        r"unique ?\(camis\)", body
    ), "cafes.camis must be unique"


def test_task24_spec_baseline_documents_url_unique() -> None:
    body = _table_body(_baseline(), "documents")
    assert "unique" in _column_def(_baseline(), "documents", "url") or re.search(
        r"unique ?\(url\)", body
    ), "documents.url must be unique"


def test_task24_spec_baseline_documents_source_type_check() -> None:
    body = _vals(_table_body(_baseline(), "documents"))
    in_form = "source_typein('reddit','blog','video','review','other')"
    any_form = "source_type=any(array['reddit','blog','video','review','other'])"
    assert in_form in body or any_form in body, "documents.source_type check values differ"


@pytest.mark.parametrize(
    ("table", "column", "target", "action"),
    [
        ("documents", "creator_id", "content_creators", "set null"),
        ("cafe_mentions", "document_id", "documents", "cascade"),
        ("cafe_mentions", "cafe_id", "cafes", "set null"),
    ],
)
def test_task24_spec_baseline_foreign_keys(
    table: str, column: str, target: str, action: str
) -> None:
    body = _table_body(_baseline(), table)
    inline = _column_def(_baseline(), table, column)
    pattern = rf"references {target} ?\(id\) on delete {action}"
    assert re.search(pattern, inline) or re.search(rf"foreign key ?\({column}\) {pattern}", body), (
        f"{table}.{column} should reference {target}(id) on delete {action}"
    )


@pytest.mark.parametrize(
    ("index", "table", "columns"),
    [
        ("cafe_mentions_cafe_id_idx", "cafe_mentions", r"\(cafe_id\)"),
        ("cafe_mentions_document_id_idx", "cafe_mentions", r"\(document_id\)"),
        ("documents_creator_id_idx", "documents", r"\(creator_id\)"),
        (
            "documents_unprocessed_idx",
            "documents",
            r"\(collected_at\) where \(?processed_at is null\)?",
        ),
    ],
)
def test_task24_spec_baseline_secondary_indexes(index: str, table: str, columns: str) -> None:
    pattern = rf"create index if not exists {index} on {table}( using btree)? ?{columns}"
    assert re.search(pattern, _baseline()), f"missing index {index} on {table}"


@pytest.mark.parametrize("table", BASELINE_TABLES)
def test_task24_spec_baseline_enables_rls(table: str) -> None:
    assert f"alter table {table} enable row level security" in _baseline(), (
        f"{table}: enable row level security missing"
    )


# ---------------------------------------------------------------------------
# Spec item 2 / criteria 3-5 (file side): cafe_sources_and_reviews.
# ---------------------------------------------------------------------------


def test_task24_criterion_5_cafes_gets_website_and_opening_hours() -> None:
    sql = _sources()
    assert re.search(r"alter table (only )?cafes\b[^;]*add column if not exists website text", sql)
    assert re.search(
        r"alter table (only )?cafes\b[^;]*add column if not exists opening_hours text", sql
    )


def test_task24_criterion_4_cafe_sources_columns() -> None:
    sql = _sources()
    expected = {
        "id": r"id bigint generated always as identity primary key",
        "cafe_id": r"cafe_id bigint references cafes ?\(id\) on delete restrict",
        "source": r"source text not null",
        "source_id": r"source_id text not null",
        "name": r"name text",
        "confidence": r"confidence (real|float4)",
        "raw": r"raw jsonb not null default '\{\}'(::jsonb)?",
        "fetched_at": r"fetched_at (timestamptz|timestamp with time zone) not null default now\(\)",
        "updated_at": r"updated_at (timestamptz|timestamp with time zone) not null default now\(\)",
    }
    for column, pattern in expected.items():
        assert re.match(pattern, _column_def(sql, "cafe_sources", column)), (
            f"cafe_sources.{column} should match {pattern!r}"
        )
    assert "not null" not in _column_def(sql, "cafe_sources", "cafe_id"), (
        "cafe_sources.cafe_id must be nullable while a review is pending"
    )


def test_task24_criterion_4_cafe_sources_source_check() -> None:
    body = _vals(_table_body(_sources(), "cafe_sources"))
    in_form = "sourcein('dohmh','overture','osm')"
    any_form = "source=any(array['dohmh','overture','osm'])"
    assert in_form in body or any_form in body, (
        "cafe_sources.source must be checked against ('dohmh','overture','osm')"
    )


def test_task24_criterion_4_cafe_sources_unique_source_and_source_id() -> None:
    body = _table_body(_sources(), "cafe_sources")
    assert re.search(r"unique ?\(source, source_id\)", body), "unique (source, source_id) missing"


def test_task24_spec_cafe_sources_cafe_id_index() -> None:
    assert re.search(
        r"create index if not exists \w+ on cafe_sources( using btree)? ?\(cafe_id\)", _sources()
    ), "index on cafe_sources(cafe_id) missing"


def test_task24_spec_cafe_match_reviews_columns() -> None:
    sql = _sources()
    expected = {
        "id": r"id bigint generated always as identity primary key",
        "source": r"source text not null",
        "source_id": r"source_id text not null",
        "candidate_cafe_id": (
            r"candidate_cafe_id bigint references cafes ?\(id\) on delete set null"
        ),
        "score": r"score (real|float4)",
        "reasons": r"reasons jsonb not null default '\{\}'(::jsonb)?",
        "status": r"status text not null default 'pending'",
        "created_at": r"created_at (timestamptz|timestamp with time zone) not null default now\(\)",
        "resolved_at": r"resolved_at (timestamptz|timestamp with time zone)",
    }
    for column, pattern in expected.items():
        assert re.match(pattern, _column_def(sql, "cafe_match_reviews", column)), (
            f"cafe_match_reviews.{column} should match {pattern!r}"
        )


def test_task24_spec_cafe_match_reviews_status_check() -> None:
    body = _vals(_table_body(_sources(), "cafe_match_reviews"))
    in_form = "statusin('pending','merged','new','rejected')"
    any_form = "status=any(array['pending','merged','new','rejected'])"
    assert in_form in body or any_form in body, "cafe_match_reviews.status check values differ"


def test_task24_spec_cafe_match_reviews_unique_nulls_not_distinct() -> None:
    body = _table_body(_sources(), "cafe_match_reviews")
    assert re.search(r"unique nulls not distinct ?\(source, source_id, candidate_cafe_id\)", body)


def test_task24_spec_cafe_match_reviews_fk_to_cafe_sources() -> None:
    body = _table_body(_sources(), "cafe_match_reviews")
    assert re.search(
        r"foreign key ?\(source, source_id\) references cafe_sources ?\(source, source_id\)", body
    ), "foreign key (source, source_id) -> cafe_sources missing"


def test_task24_spec_cafe_sources_created_before_reviews() -> None:
    sql = _sources()
    assert sql.index("create table if not exists cafe_sources") < sql.index(
        "create table if not exists cafe_match_reviews"
    )


@pytest.mark.parametrize("table", NEW_TABLES)
def test_task24_criterion_5_new_tables_enable_rls(table: str) -> None:
    assert f"alter table {table} enable row level security" in _sources()


def test_task24_spec_no_policies_added() -> None:
    # Task 204 adds the first read policy (cafe_profiles, anon select of linked rows) and task
    # 272 the viewer select policies (checked in tests/test_migrations_viewer_policies.py); the
    # no-policy rule still holds for every other migration.
    for path in _sql_files():
        if path.name.endswith(("_cafe_profiles.sql", "_viewer_select_policies.sql")):
            continue
        assert "create policy" not in normalise(path.read_text(encoding="utf-8")), (
            f"{path.name}: no policies are in scope for task 24"
        )


def test_task24_criterion_3_backfills_dohmh_rows_idempotently() -> None:
    inserts = [
        s
        for s in statements(_migration("cafe_sources_and_reviews").read_text())
        if s.startswith("insert into cafe_sources")
    ]
    assert len(inserts) == 1, "expected one backfill insert into cafe_sources"
    stmt = inserts[0]
    assert re.search(r"insert into cafe_sources ?\(cafe_id, source, source_id, name\)", stmt)
    assert re.search(
        r"select (cafes\.)?id, 'dohmh', (cafes\.)?camis, (cafes\.)?name from cafes", stmt
    )
    assert re.search(r"where (cafes\.)?camis is not null", stmt)
    assert re.search(r"on conflict ?\(source, source_id\) do nothing", stmt)


def test_task24_spec_backfill_after_cafe_sources_created() -> None:
    sql = _sources()
    assert sql.index("create table if not exists cafe_sources") < sql.index(
        "insert into cafe_sources"
    )


# ---------------------------------------------------------------------------
# Criterion 2 / out of scope (file side): no product rows deleted or updated.
# ---------------------------------------------------------------------------


# Task 205: ``refresh_cafe_profiles()`` sets ``cafes.work_friendly`` from confirmed laptop
# evidence when the function runs; applying the migration changes no rows. Only in that file,
# only inside that function's body, and only an ``update cafes`` whose ``set`` targets are
# exactly ``work_friendly`` and/or ``updated_at`` is exempt.
_WORK_FRIENDLY_FILE = "_cafe_profiles_work_friendly.sql"
_FUNCTION_BODY = re.compile(
    r"(create or replace function refresh_cafe_profiles\(\) [^$]*? as \$\$)(.*?)(\$\$)"
)
_CAFES_UPDATE = re.compile(r"\bupdate cafes(?: (?:as )?\w+)? set (.*?) (?=from |where )")


def _without_work_friendly_update(name: str, sql: str) -> str:
    """``sql`` with task 205's exempt ``update cafes`` statements removed (that file only)."""
    if not name.endswith(_WORK_FRIENDLY_FILE):
        return sql

    def body(match: re.Match[str]) -> str:
        def update(stmt: re.Match[str]) -> str:
            targets = {
                part.split("=")[0].strip().split(".")[-1]
                for part in re.split(r", (?![^()]*\))", stmt.group(1))
            }
            return "" if targets and targets <= {"work_friendly", "updated_at"} else stmt.group(0)

        return match.group(1) + _CAFES_UPDATE.sub(update, match.group(2)) + match.group(3)

    return _FUNCTION_BODY.sub(body, sql)


# Task 372: ``link_creator_documents()`` sets ``documents.creator_id`` where it is null when the
# function runs (step ``creators_link``); applying the migration changes no rows. Only in that
# file, only inside that function's body, and only an ``update documents`` whose ``set``
# target is exactly ``creator_id`` is exempt.
_CREATOR_LINK_FILE = "_creator_handles_unique.sql"
_LINK_FUNCTION_BODY = re.compile(
    r"(create or replace function link_creator_documents\(\) [^$]*? as (\$[a-z0-9_]*\$))(.*?)(\2)"
)
_DOCUMENTS_UPDATE = re.compile(
    r"\bupdate (?:only )?documents(?: (?:as )?\w+)? set (.*?) (?=from |where |returning )"
)


def _without_creator_link_update(name: str, sql: str) -> str:
    """``sql`` with task 372's exempt ``update documents`` statements removed (that file only)."""
    if not name.endswith(_CREATOR_LINK_FILE):
        return sql

    def body(match: re.Match[str]) -> str:
        def update(stmt: re.Match[str]) -> str:
            targets = {
                part.split("=")[0].strip().split(".")[-1]
                for part in re.split(r", (?![^()]*\))", stmt.group(1))
            }
            return "" if targets == {"creator_id"} else stmt.group(0)

        return match.group(1) + _DOCUMENTS_UPDATE.sub(update, match.group(3)) + match.group(4)

    return _LINK_FUNCTION_BODY.sub(body, sql)


# Task 473: ``places_publish(build_id, dry_run)`` updates the build-owned columns of ``cafes`` and
# fills links in ``cafe_sources`` when the function runs (step ``places_publish``); applying the
# migration changes no rows. Only in that file, only inside that function's body, and only when
# every ``set`` target is listed here.
_PUBLISH_FILE = "_places_publish.sql"
_PUBLISH_FUNCTION_BODY = re.compile(
    r"(create or replace function places_publish ?\([^$]*? as (\$[a-z0-9_]*\$))(.*?)(\2)"
)
_PUBLISH_UPDATE = re.compile(r"\bupdate (cafes|cafe_sources)(?: (?:as )?\w+)? set ")
_PUBLISH_TARGETS = {
    "cafes": frozenset(
        "camis name address borough zipcode phone website latitude longitude opening_hours"
        " source last_inspection_date neighborhood_code updated_at".split()
    ),
    "cafe_sources": frozenset(("cafe_id", "updated_at")),
}


def _set_list(sql: str, start: int) -> tuple[list[str], int] | None:
    """The assignments from ``start`` to the first ``from``/``where``/``returning`` outside
    parentheses, and where they end; None (never exempt) if that cannot be read safely."""
    parts, depth, begin = [], 0, start
    for token in re.finditer(r"[(),;']|(?<!distinct )\b(?:from|where|returning)\b", sql[start:]):
        at, text = start + token.start(), token.group()
        if text in (";", "'"):
            return None
        if text == "(":
            depth += 1
        elif text == ")":
            depth -= 1
            if depth < 0:
                return None
        elif depth == 0:
            parts.append(sql[begin:at])
            if text != ",":
                return parts, at
            begin = at + 1
    return None


def _without_places_publish_updates(name: str, sql: str) -> str:
    """``sql`` with task 473's exempt updates removed (that file only)."""
    if not name.endswith(_PUBLISH_FILE):
        return sql

    def body(function: re.Match[str]) -> str:
        text, kept, done = function.group(3), "", 0
        for stmt in _PUBLISH_UPDATE.finditer(text):
            if (assignments := _set_list(text, stmt.end())) is None:
                continue
            parts, end = assignments
            columns = ",".join(part.split("=")[0].strip(" ()") for part in parts)
            targets = {c.strip().split(".")[-1] for c in columns.split(",")}
            if targets <= _PUBLISH_TARGETS[stmt.group(1)]:
                kept, done = kept + text[done : stmt.start()], end
        return function.group(1) + kept + text[done:] + function.group(4)

    return _PUBLISH_FUNCTION_BODY.sub(body, sql)


@pytest.mark.parametrize(
    ("statement", "exempt"),
    [
        ("update cafes c set name = b.name, updated_at = now() from places_build_cafes b", True),
        ("update cafes c set (name, phone) = (b.name, b.phone) from places_build_cafes b", True),
        ("update cafe_sources s set cafe_id = b.cafe_id from places_build_sources b", True),
        ("update cafes c set name = b.name, chain = null from places_build_cafes b", False),
        ("update cafes c set work_friendly = coalesce(null, true) where true", False),
        ("update cafe_sources s set source_id = 'x' where true", False),
        ("update cafe_sources l set raw = '{}' where true", False),
        ("update cafe_sources l set raw = b.raw from places_build_sources b", False),
        (
            "update cafes c set name = (select b.name from t b where b.id=c.id), chain = null"
            " where true",
            False,
        ),
        ("update cafes c set name = (select b.name from t b where b.id=c.id) where true", True),
        ("update cafes c set name = (a is distinct from b), chain = null where true", False),
        ("update cafes c set name = a is distinct from b, chain = null where true", False),
        ("update cafes c set name = '(', chain = ')' where true", False),
    ],
)
def test_task473_only_build_owned_updates_inside_places_publish_are_exempt(
    statement: str, exempt: bool
) -> None:
    head = "create or replace function places_publish(build_id uuid, dry_run boolean) as $$ "
    inside = normalise(f"{head} begin {statement}; end $$;")
    outside = normalise(f"{head} begin end $$; {statement};")
    name = "20261231000000_places_publish.sql"
    assert ("update cafe" not in _without_places_publish_updates(name, inside)) is exempt
    assert _without_places_publish_updates(name, outside) == outside
    assert _without_places_publish_updates("20261231000000_other.sql", inside) == inside


@pytest.mark.parametrize("table", PROTECTED_TABLES)
def test_task24_criterion_2_no_update_or_delete_of_product_rows(table: str) -> None:
    for path in _sql_files():
        sql = normalise(path.read_text(encoding="utf-8"))
        updates = _without_creator_link_update(
            path.name, _without_work_friendly_update(path.name, sql)
        )
        updates = _without_places_publish_updates(path.name, updates)
        assert not re.search(rf"\bupdate (only )?{table}\b", updates), (
            f"{path.name} updates {table}"
        )
        assert not re.search(rf"\bdelete from (only )?{table}\b", sql), (
            f"{path.name} deletes from {table}"
        )
        assert not re.search(rf"\btruncate (table )?(only )?{table}\b", sql)


_LINK_HEAD = (
    "create or replace function public.link_creator_documents() returns integer"
    " language plpgsql security invoker as $fn$ begin "
)


@pytest.mark.parametrize(
    "body",
    [
        "update public.documents d set creator_id = c.id from content_creators c"
        " where d.creator_id is null;",
        "update documents as d set creator_id = c.id from content_creators c where true;",
        "with u as (update documents set creator_id = 1 where creator_id is null returning 1)"
        " select 1;",
    ],
)
def test_task372_amends_task24_link_function_may_set_creator_id_only(body: str) -> None:
    """Task 372: inside ``link_creator_documents()`` an update of creator_id alone is allowed."""
    sql = normalise(_LINK_HEAD + body + " return 0; end; $fn$;")
    left = _without_creator_link_update("20261229120000_creator_handles_unique.sql", sql)
    assert not re.search(r"\bupdate (only )?documents\b", left), left


@pytest.mark.parametrize(
    ("name", "sql"),
    [
        # Another column is set next to creator_id.
        (
            "20261229120000_creator_handles_unique.sql",
            _LINK_HEAD + "update documents set creator_id = 1, title = 'x' where true;"
            " return 0; end; $fn$;",
        ),
        # Only another column.
        (
            "20261229120000_creator_handles_unique.sql",
            _LINK_HEAD + "update documents set account_handle = lower(account_handle) where true;"
            " return 0; end; $fn$;",
        ),
        # Outside the function body: the migration itself would change rows.
        (
            "20261229120000_creator_handles_unique.sql",
            "update documents set creator_id = 12 where creator_id is null;",
        ),
        # The same function body in any other migration file.
        (
            "20261229120000_something_else.sql",
            _LINK_HEAD + "update documents set creator_id = 1 where true; return 0; end; $fn$;",
        ),
        # Another function in the task 372 file.
        (
            "20261229120000_creator_handles_unique.sql",
            "create or replace function public.relink() returns integer language plpgsql as $fn$"
            " begin update documents set creator_id = 1 where true; return 0; end; $fn$;",
        ),
    ],
)
def test_task372_amends_task24_other_document_updates_still_rejected(name: str, sql: str) -> None:
    left = _without_creator_link_update(name, normalise(sql))
    assert re.search(r"\bupdate (only )?documents\b", left), left


def test_task24_criterion_2_no_drop_column_or_alter_type() -> None:
    for path in _sql_files():
        sql = normalise(path.read_text(encoding="utf-8"))
        # Widening a check on the factory's own tracing tables (factory_*) needs
        # drop + add constraint; product tables stay strictly protected.
        product_sql = re.sub(r"alter table factory_\w+ drop constraint if exists \w+", "", sql)
        # Task 182: widening the harvest_requests provider check (provider 'monid') also
        # needs drop + add; only that one named check on that provenance table.
        product_sql = re.sub(
            r"alter table (only )?harvest_requests drop constraint if exists "
            r"harvest_requests_provider_check\b",
            "",
            product_sql,
        )
        assert not re.search(r"\bdrop (column|schema|constraint)\b", product_sql), path.name
        assert not re.search(r"\balter column \w+ (set data )?type\b", sql), path.name


def test_task24_spec_no_extensions_added() -> None:
    for path in _sql_files():
        sql = normalise(path.read_text(encoding="utf-8"))
        assert "create extension" not in sql, f"{path.name}: pg_trgm/postgis are out of scope"


# ---------------------------------------------------------------------------
# Criterion 6 (file side) and 7: the checker passes the real files and catches bad ones.
# ---------------------------------------------------------------------------


def test_task24_criterion_7_real_migrations_pass_checker() -> None:
    assert len(_sql_files()) >= 2, "expected the baseline and cafe_sources_and_reviews migrations"
    assert migration_problems(MIGRATIONS_DIR) == []


GOOD_SQL = (
    "create table if not exists t (id bigint generated always as identity primary key);\n"
    "create index if not exists t_id_idx on t (id);\n"
    "alter table t add column if not exists x text;\n"
    "insert into t (x) select 'a' on conflict do nothing;\n"
)

BAD_CASES: list[tuple[str, str, str]] = [
    ("bad.sql", GOOD_SQL, "name is not"),
    ("20261129000000.sql", GOOD_SQL, "name is not"),
    ("2026112900000_short.sql", GOOD_SQL, "name is not"),
    ("20261129000000_Bad-Name.sql", GOOD_SQL, "name is not"),
    ("20261129000000_drop.sql", "drop table cafes;", "drop table"),
    ("20261129000000_drop_upper.sql", "DROP TABLE IF EXISTS cafes;", "drop table"),
    ("20261129000000_trunc.sql", "truncate cafes;", "truncate"),
    ("20261129000000_trunc_table.sql", "TRUNCATE TABLE ONLY cafes;", "truncate"),
    ("20261129000000_trunc_list.sql", "truncate cafes, documents;", "truncate"),
    ("20261129000000_del.sql", "delete from cafes where id = 1;", "delete from"),
    ("20261129000000_create.sql", "create table t (id int);", "create table without"),
    ("20261129000000_index.sql", "create index t_idx on t (id);", "create index without"),
    ("20261129000000_col.sql", "alter table t add column x text;", "add column without"),
    ("20261129000000_ins.sql", "insert into t (x) values ('a');", "insert without on conflict"),
]


def test_task24_criterion_7_checker_accepts_good_tmp_dir(tmp_path: Path) -> None:
    (tmp_path / "20261129000000_good.sql").write_text(GOOD_SQL, encoding="utf-8")
    (tmp_path / ".gitkeep").write_text("", encoding="utf-8")
    assert migration_problems(tmp_path) == []


@pytest.mark.parametrize(("filename", "content", "expected"), BAD_CASES)
def test_task24_criterion_7_checker_rejects_bad_file(
    tmp_path: Path, filename: str, content: str, expected: str
) -> None:
    (tmp_path / "20261129000000_good.sql").write_text(GOOD_SQL, encoding="utf-8")
    (tmp_path / filename).write_text(content, encoding="utf-8")
    problems = migration_problems(tmp_path)
    assert any(expected in p for p in problems), f"{filename}: expected {expected!r} in {problems}"


@pytest.mark.parametrize(
    "sql",
    [
        "revoke truncate on cafes from anon;",
        "revoke insert, update, delete, truncate, references, trigger on attribute_evidence"
        " from anon, authenticated;",
        "alter default privileges in schema public revoke insert, update, delete, truncate"
        " on tables from anon, authenticated;",
        "select has_table_privilege('anon', 'cafes', 'truncate');",
    ],
)
def test_task275_amends_task24_checker_allows_truncate_privilege_name(
    tmp_path: Path, sql: str
) -> None:
    """Task 275 revokes the TRUNCATE privilege; naming it is not a destructive statement."""
    (tmp_path / "20261129000000_good.sql").write_text(GOOD_SQL + sql + "\n", encoding="utf-8")
    assert migration_problems(tmp_path) == []


def test_task24_criterion_7_checker_rejects_duplicate_versions(tmp_path: Path) -> None:
    (tmp_path / "20261129000000_a.sql").write_text(GOOD_SQL, encoding="utf-8")
    (tmp_path / "20261129000000_b.sql").write_text(GOOD_SQL, encoding="utf-8")
    assert any("also used by" in p for p in migration_problems(tmp_path))


def test_task24_criterion_7_checker_ignores_comments(tmp_path: Path) -> None:
    sql = "-- never drop table cafes or truncate it\n/* delete from cafes */\n" + GOOD_SQL
    (tmp_path / "20261129000000_good.sql").write_text(sql, encoding="utf-8")
    assert migration_problems(tmp_path) == []


@pytest.mark.parametrize("filename", ["bad.sql", "20261129000000_drop.sql"])
def test_task24_criterion_7_adding_bad_file_to_real_set_fails(
    tmp_path: Path, filename: str
) -> None:
    for path in _sql_files():
        (tmp_path / path.name).write_bytes(path.read_bytes())
    assert migration_problems(tmp_path) == []
    (tmp_path / filename).write_text("drop table cafes;", encoding="utf-8")
    assert migration_problems(tmp_path) != []


# ---------------------------------------------------------------------------
# Spec item 4: CODEBASE.md section 7 documents the new tables.
# ---------------------------------------------------------------------------


def _codebase_section_7() -> str:
    text = CODEBASE_MD.read_text(encoding="utf-8")
    match = re.search(r"^## 7\..*?(?=^## \d+\.)", text, flags=re.DOTALL | re.MULTILINE)
    assert match is not None, "CODEBASE.md has no section 7"
    return match.group(0)


@pytest.mark.parametrize("name", [*NEW_TABLES, "website", "opening_hours"])
def test_task24_spec_codebase_section_7_mentions(name: str) -> None:
    assert name in _codebase_section_7(), f"CODEBASE.md section 7 should mention {name}"


def test_task24_spec_codebase_no_longer_says_no_migrations() -> None:
    text = CODEBASE_MD.read_text(encoding="utf-8")
    assert "None of these tables has committed SQL" not in text
