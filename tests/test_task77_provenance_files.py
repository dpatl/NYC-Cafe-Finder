"""Acceptance tests for task 77 (file side): the provenance migration and the backfill loads.

These read only committed files; the live checks (migration applied byte for byte,
coverage numbers, row counts, grants, advisors) are the validator's.

Pinned for the implementer:

- Migration ``supabase/migrations/<14-digit version>_provenance_schema.sql`` (the version
  is what ``list_migrations`` reports after ``apply_migration``). It creates
  ``harvest_requests`` and ``cafe_field_sources``, adds ``documents.harvest_request_id``,
  ``documents.account_handle`` and ``documents.account_url``, and creates the views
  ``attribute_evidence`` and ``cafe_field_provenance`` and the function ``trace_cafe``.
  Like every migration it adds columns and objects only (``tests/test_migrations.py``):
  the backfills are loads, not migration statements. It never names a ``factory_*``
  table (those are not in the committed schema, so the postgres harness could not
  build it), so ``factory_task_id`` / ``factory_run_id`` are plain ids.
- Loads under ``supabase/loads/``, named ``2026-12-03_task77_*``:
  ``2026-12-03_task77_harvest_requests_backfill.sql`` (harvest_requests rows and
  ``documents.harvest_request_id`` / ``account_handle`` / ``account_url``, ending with the
  explicit legacy_unknown fallback), ``2026-12-03_task77_attribute_locators.sql``
  (``attributes.<attr>.locator`` on active mentions),
  ``2026-12-03_task77_cafe_field_sources_backfill.sql``, and the manifest
  ``2026-12-03_task77_manifest.json`` with the coverage the criteria ask to report.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from tests.test_migrations import normalise, statements

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS = ROOT / "supabase" / "migrations"
LOADS = ROOT / "supabase" / "loads"
LOAD_PREFIX = "2026-12-03_task77_"
HARVEST_LOAD = LOADS / f"{LOAD_PREFIX}harvest_requests_backfill.sql"
LOCATOR_LOAD = LOADS / f"{LOAD_PREFIX}attribute_locators.sql"
FIELDS_LOAD = LOADS / f"{LOAD_PREFIX}cafe_field_sources_backfill.sql"
MANIFEST = LOADS / f"{LOAD_PREFIX}manifest.json"
SQL_LOADS = (HARVEST_LOAD, LOCATOR_LOAD, FIELDS_LOAD)

PROVIDERS = (
    "firecrawl",
    "scrapecreators",
    "reddit_json",
    "blog_fetch",
    "overpass",
    "overture",
    "places",
    "dohmh",
)
FIELDS = ("name", "address", "borough", "phone", "website", "opening_hours")
EVIDENCE_COLUMNS = (
    "cafe_id",
    "cafe_name",
    "attribute",
    "value",
    "quote",
    "locator",
    "document_url",
    "source_type",
    "platform",
    "account_handle",
    "account_url",
    "creator_name",
    "published_at",
    "collected_at",
    "harvest_provider",
    "harvest_capability",
    "harvest_query",
    "external_request_id",
    "mention_id",
    "match_rule",
    "needs_review",
)


def _migration_path() -> Path:
    matches = sorted(MIGRATIONS.glob("*_provenance_schema.sql"))
    assert len(matches) == 1, f"expected one *_provenance_schema.sql, found {matches}"
    assert re.fullmatch(r"\d{14}_provenance_schema\.sql", matches[0].name)
    return matches[0]


def _migration() -> str:
    return normalise(_migration_path().read_text(encoding="utf-8"))


def _create_table(sql: str, table: str) -> str:
    match = re.search(rf"create table if not exists {table} ?\((.*?)\)\s*;", sql, re.DOTALL)
    assert match is not None, f"no `create table if not exists {table} (...)`"
    return match.group(1)


def _task77_files() -> list[Path]:
    files = sorted(LOADS.glob(f"{LOAD_PREFIX}*"))
    assert files, f"no supabase/loads/{LOAD_PREFIX}* files"
    return files


def _code(sql: str) -> str:
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    return re.sub(r"--[^\n]*", " ", sql)


# --- criterion 1: migration committed with the tables and columns -------------------------


def test_task77_criterion_1_migration_committed_after_existing_ones() -> None:
    path = _migration_path()
    # Later tasks' migrations (task 83: ``*_section_request_view.sql``, task 182: the monid
    # provider check, task 204: ``*_cafe_profiles.sql``, task 205:
    # ``*_cafe_profiles_work_friendly.sql``, task 272: ``*_viewer_select_policies.sql``) come
    # after it.
    later = (
        "_section_request_view.sql",
        "_harvest_requests_provider_monid.sql",
        "_cafe_profiles.sql",
        "_cafe_profiles_work_friendly.sql",
        "_viewer_select_policies.sql",
        # Task 275: default privileges, view and trace_cafe grants only.
        "_default_privileges.sql",
        # Task 372: creator handle indexes and link_creator_documents().
        "_creator_handles_unique.sql",
        # Task 374: the service-only creator_candidates table.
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
    others = [
        p.name
        for p in MIGRATIONS.glob("*.sql")
        if p != path and not p.name.endswith(later) and "_factory_" not in p.name
    ]
    assert all(path.name > other for other in others), "must be the newest migration"


@pytest.mark.parametrize(
    "column",
    [
        r"id bigint generated (always|by default) as identity primary key",
        r"provider text not null",
        r"capability text",
        r"query_or_params jsonb not null default '\{\}'(::jsonb)?",
        r"external_request_id text",
        r"fetched_at (timestamptz|timestamp with time zone)",
        r"credits (numeric|real|integer|int|bigint|double precision)",
        r"factory_task_id bigint",
        r"factory_run_id bigint",
        r"notes text",
    ],
)
def test_task77_criterion_1_harvest_requests_columns(column: str) -> None:
    body = _create_table(_migration(), "harvest_requests")
    assert re.search(rf"(^|, ){column}", body), f"harvest_requests: no column matching {column!r}"


def test_task77_criterion_1_harvest_requests_provider_values() -> None:
    body = re.sub(r"::text|\s", "", _create_table(_migration(), "harvest_requests"))
    for provider in PROVIDERS:
        assert f"'{provider}'" in body, f"provider check should allow {provider!r}"


@pytest.mark.parametrize(
    "pattern",
    [
        r"add column if not exists harvest_request_id bigint references harvest_requests ?\(id\)",
        r"add column if not exists account_handle text",
        r"add column if not exists account_url text",
    ],
)
def test_task77_criterion_1_documents_provenance_columns(pattern: str) -> None:
    assert re.search(rf"alter table (only )?documents\b[^;]*{pattern}", _migration()), pattern


@pytest.mark.parametrize(
    "column",
    [
        r"cafe_id bigint not null references cafes ?\(id\)",
        r"field text not null",
        r"value text",
        r"source text not null",
        r"source_record_id text",
        r"fetched_at (timestamptz|timestamp with time zone)",
        r"harvest_request_id bigint references harvest_requests ?\(id\)",
    ],
)
def test_task77_criterion_1_cafe_field_sources_columns(column: str) -> None:
    body = _create_table(_migration(), "cafe_field_sources")
    assert re.search(rf"(^|, ){column}", body), f"cafe_field_sources: no column {column!r}"


def test_task77_criterion_1_harvest_requests_created_before_its_references() -> None:
    sql = _migration()
    first = sql.index("create table if not exists harvest_requests")
    assert first < sql.index("references harvest_requests")


@pytest.mark.parametrize("table", ["harvest_requests", "cafe_field_sources"])
def test_task77_criterion_1_new_tables_enable_rls_like_existing_ones(table: str) -> None:
    assert f"alter table {table} enable row level security" in _migration()


def test_task77_criterion_1_migration_never_names_factory_tables() -> None:
    assert "factory_runs" not in _migration() and "factory_events" not in _migration()
    assert not re.search(r"\bfactory_(tasks|opportunities|task_deps)\b", _migration())


def test_task77_criterion_1_migration_adds_no_backfill_statements() -> None:
    for stmt in statements(_migration_path().read_text(encoding="utf-8")):
        assert not re.match(r"(update|delete|insert into documents|insert into cafe_)", stmt), (
            f"backfills belong in supabase/loads, not the migration: {stmt[:80]}"
        )


# --- criterion 5: the views and the function exist ----------------------------------------


@pytest.mark.parametrize("view", ["attribute_evidence", "cafe_field_provenance"])
def test_task77_criterion_5_view_created(view: str) -> None:
    assert re.search(rf"create (or replace )?view {view}\b", _migration()), f"no view {view}"


@pytest.mark.parametrize("view", ["attribute_evidence", "cafe_field_provenance"])
def test_task77_criterion_1_views_respect_rls_of_their_tables(view: str) -> None:
    """A view runs as its owner unless ``security_invoker`` is set, which would let the
    API roles read tables whose RLS has no policies (consistent grants, criterion 1)."""
    match = re.search(rf"create (or replace )?view {view} with \(([^)]*)\)", _migration())
    assert match is not None and re.search(r"security_invoker ?= ?(true|on)", match.group(2)), (
        f"{view} must be created with (security_invoker = true)"
    )


def test_task77_criterion_5_trace_cafe_function_created() -> None:
    match = re.search(r"create (or replace )?function trace_cafe ?\(([^)]*)\)", _migration())
    assert match is not None, "no function trace_cafe(...)"
    args = match.group(2)
    assert re.search(r"\bbigint\b", args), "trace_cafe takes the cafe id as bigint"
    assert re.search(r"\btext (default|=) null\b", args), "the attribute argument defaults to null"


def test_task77_criterion_1_trace_cafe_is_not_security_definer() -> None:
    assert "security definer" not in _migration()


@pytest.mark.parametrize("column", EVIDENCE_COLUMNS)
def test_task77_criterion_5_attribute_evidence_names_column(column: str) -> None:
    match = re.search(r"create (or replace )?view attribute_evidence\b(.*?);", _migration())
    assert match is not None
    assert re.search(rf"\b{column}\b", match.group(2)), f"attribute_evidence lacks {column}"


def test_task77_criterion_5_attribute_evidence_reads_only_active_mentions() -> None:
    match = re.search(r"create (or replace )?view attribute_evidence\b(.*?);", _migration())
    assert match is not None
    assert "superseded_at is null" in match.group(2)


# --- criterion 3: no secrets, signed urls or emails anywhere task 77 commits --------------

SECRET_PATTERNS = {
    "jwt": re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    "firecrawl key": re.compile(r"\bfc-[0-9a-f]{20,}\b"),
    "api key": re.compile(r"\b(sk|pk|rk)[-_](live|test|proj)?[-_]?[A-Za-z0-9]{16,}"),
    "bearer": re.compile(r"\bbearer\s+[A-Za-z0-9._-]{12,}", re.I),
    "apikey param": re.compile(r"(api[_-]?key|access[_-]?token|secret)\s*[=:]\s*\S{8,}", re.I),
    "aws signature": re.compile(r"x-amz-(signature|credential|security-token)", re.I),
    "signed url": re.compile(r"[?&](signature|sig|x-signature|token|expires|x-expires)=", re.I),
    "expiring cdn": re.compile(r"(tiktokcdn|cdninstagram|fbcdn|muscdn|byteoversea)\.", re.I),
    "email": re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"),
}


def _task77_texts() -> list[tuple[str, str]]:
    texts = [(p.name, p.read_text(encoding="utf-8")) for p in _task77_files()]
    return [*texts, (_migration_path().name, _migration_path().read_text(encoding="utf-8"))]


@pytest.mark.parametrize("label", list(SECRET_PATTERNS))
def test_task77_criterion_3_no_secrets_signed_urls_or_emails(label: str) -> None:
    pattern = SECRET_PATTERNS[label]
    for name, text in _task77_texts():
        hit = pattern.search(text)
        assert hit is None, f"{name}: {label} pattern at offset {hit.start() if hit else -1}"


def test_task77_criterion_3_secret_scan_catches_planted_values() -> None:
    planted = {
        "jwt": "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.x",
        "firecrawl key": "fc-0123456789abcdef0123456789abcdef",
        "signed url": "https://p16.example.com/obj?x-expires=1795727656&x-signature=abc",
        "expiring cdn": "https://p16-sign-va.tiktokcdn.com/obj.webp",
        "email": "someone.real@example.org",
        "apikey param": "api_key=abcd1234efgh5678",
    }
    for label, value in planted.items():
        assert SECRET_PATTERNS[label].search(value), label
    # Social urls with @handles are not emails.
    assert not SECRET_PATTERNS["email"].search(
        "https://www.tiktok.com/@stamped.by.ana/video/7711842107731774734"
    )


# --- loads: present, guarded, never deleting ----------------------------------------------


@pytest.mark.parametrize("path", SQL_LOADS, ids=lambda p: p.name)
def test_task77_criteria_2_3_4_load_files_committed(path: Path) -> None:
    assert path.is_file(), f"missing {path.relative_to(ROOT)}"


@pytest.mark.parametrize("path", SQL_LOADS, ids=lambda p: p.name)
def test_task77_loads_never_delete_truncate_or_drop(path: Path) -> None:
    code = _code(path.read_text(encoding="utf-8")).lower()
    for word in ("delete", "truncate", "drop"):
        assert not re.search(rf"\b{word}\b", code), f"{path.name}: a load must never {word}"


def _split(sql: str) -> list[str]:
    """Statements of a load, split on semicolons outside quotes (E'' and '' escapes)."""
    parts: list[str] = []
    current: list[str] = []
    in_quote = False
    for ch in _code(sql):
        if ch == "'":
            in_quote = not in_quote
        if ch == ";" and not in_quote:
            parts.append("".join(current).strip())
            current = []
        else:
            current.append(ch)
    if "".join(current).strip():
        parts.append("".join(current).strip())
    return [re.sub(r"\s+", " ", p).lower() for p in parts if p]


@pytest.mark.parametrize("path", SQL_LOADS, ids=lambda p: p.name)
def test_task77_loads_are_guarded_and_re_runnable(path: Path) -> None:
    stmts = _split(path.read_text(encoding="utf-8"))
    assert stmts, f"{path.name} has no statements"
    for stmt in stmts:
        if re.match(r"(with .*?\) )?update ", stmt):
            assert " where " in stmt, f"{path.name}: unguarded update: {stmt[:100]}"
        if re.search(r"\binsert into\b", stmt):
            assert "on conflict" in stmt or "not exists" in stmt, (
                f"{path.name}: insert without on conflict / not exists: {stmt[:100]}"
            )


def test_task77_criterion_2_locator_load_only_adds_locators_to_active_mentions() -> None:
    stmts = _split(LOCATOR_LOAD.read_text(encoding="utf-8"))
    updates = [s for s in stmts if re.search(r"\bupdate (only )?cafe_mentions\b", s)]
    assert updates, "the locator load never updates cafe_mentions"
    for stmt in updates:
        assert "superseded_at is null" in stmt, "only active mentions get locators"
        assert "locator" in stmt
        sets = re.search(r"\bset (.*?) (from|where) ", stmt)
        assert sets is not None
        assert not re.search(
            r"\b(evidence|cafe_id|match_reasons|needs_review)\s*=", sets.group(1)
        ), "the locator load changes nothing but attributes"
    for stmt in stmts:
        assert not re.search(r"\bupdate (only )?(documents|cafes)\b", stmt)


def test_task77_criterion_3_harvest_load_links_legacy_unknown_explicitly() -> None:
    code = _code(HARVEST_LOAD.read_text(encoding="utf-8")).lower()
    assert "legacy_unknown" in code, "unrecoverable provenance must link to legacy_unknown"
    assert re.search(r"\bupdate (only )?documents\b", code), "documents must be linked"
    assert "harvest_request_id is null" in code, (
        "the fallback links only documents that still have no request"
    )


def test_task77_criterion_4_fields_load_writes_cafe_field_sources_only() -> None:
    stmts = _split(FIELDS_LOAD.read_text(encoding="utf-8"))
    assert any(s.startswith(("insert into cafe_field_sources", "with ")) for s in stmts)
    for stmt in stmts:
        assert not re.search(r"\bupdate (only )?cafes\b", stmt), "never rewrite cafes rows"


# --- manifest: the coverage the criteria ask to report ------------------------------------


def _manifest() -> dict[str, Any]:
    assert MANIFEST.is_file(), f"missing {MANIFEST.relative_to(ROOT)}"
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def test_task77_manifest_names_task() -> None:
    assert _manifest().get("task_id") == 77


def test_task77_criterion_2_manifest_reports_locator_coverage() -> None:
    coverage = _manifest().get("locator_coverage")
    assert isinstance(coverage, dict) and coverage, "locator_coverage missing"
    reddit = _manifest().get("reddit_permalink_coverage")
    assert isinstance(reddit, dict) and reddit, "reddit_permalink_coverage missing"


def test_task77_criterion_3_manifest_reports_requests_by_provider() -> None:
    by_provider = _manifest().get("harvest_requests_by_provider")
    assert isinstance(by_provider, dict) and by_provider
    assert all(isinstance(v, int) for v in by_provider.values())
    docs = _manifest().get("documents_by_provider")
    assert isinstance(docs, dict) and docs, "documents_by_provider missing"


def test_task77_criterion_4_manifest_reports_field_coverage() -> None:
    coverage = _manifest().get("cafe_field_sources_coverage")
    assert isinstance(coverage, dict)
    for field in (*FIELDS, "latitude", "longitude"):
        assert field in coverage, f"cafe_field_sources_coverage lacks {field}"
