"""Acceptance tests for task 30: the ``qualitative_harvest_schema`` migration.

These tests read only the SQL under ``supabase/migrations/`` and ``factory/CODEBASE.md``; they
never touch the database. They reuse the checker and normaliser from ``tests/test_migrations.py``
(task 24). Criteria that need the live database (``list_migrations`` byte equality, check and
unique violations in rolled-back transactions, row counts, re-apply in a rolled-back
transaction) are checked by the validator with SQL.

Expectations were taken from the live schema of project ``uxyvxepuscjnqdboptzg`` on 2026-11-29:
before this task ``documents`` and ``cafe_mentions`` have none of the new columns, the only
indexes on ``cafe_mentions`` are ``cafe_mentions_pkey``, ``cafe_mentions_cafe_id_idx`` and
``cafe_mentions_document_id_idx``, and ``documents_source_type_check`` allows
``reddit, blog, video, review, other``.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from tests.test_migrations import (
    CODEBASE_MD,
    FILENAME_RE,
    MIGRATIONS_DIR,
    _codebase_section_7,
    _migration,
    _split_top_level,
    _sql_files,
    _vals,
    migration_problems,
    normalise,
    statements,
)

MIGRATION_NAME = "qualitative_harvest_schema"
EARLIER_MIGRATIONS = ("baseline_product_tables", "cafe_sources_and_reviews")


def _raw() -> str:
    return _migration(MIGRATION_NAME).read_text(encoding="utf-8")


def _sql() -> str:
    return normalise(_raw())


def _added_columns(table: str) -> dict[str, str]:
    """Map column name -> its ``add column if not exists`` definition for ``table``."""
    found: dict[str, str] = {}
    for stmt in statements(_raw()):
        match = re.match(rf"alter table (if exists )?(only )?{re.escape(table)} (.*)$", stmt)
        if match is None:
            continue
        for clause in _split_top_level(match.group(3)):
            add = re.match(r"add column if not exists (\w+) (.*)$", clause)
            if add is not None:
                found[add.group(1)] = f"{add.group(1)} {add.group(2)}"
    return found


def _column(table: str, column: str) -> str:
    columns = _added_columns(table)
    assert column in columns, (
        f"{table}.{column} is not added with `alter table {table} add column if not exists`; "
        f"found {sorted(columns)}"
    )
    return columns[column]


TIMESTAMPTZ = r"(timestamptz|timestamp with time zone)"

# ---------------------------------------------------------------------------
# Criterion 1 (file side): one committed migration with a 14-digit version after task 24's.
# ---------------------------------------------------------------------------


def test_task30_criterion_1_migration_file_committed() -> None:
    path = _migration(MIGRATION_NAME)
    assert FILENAME_RE.match(path.name), f"{path.name} is not <14 digits>_<name>.sql"


def test_task30_criterion_1_version_after_earlier_migrations() -> None:
    new = _migration(MIGRATION_NAME).name[:14]
    for name in EARLIER_MIGRATIONS:
        assert _migration(name).name[:14] < new, f"{MIGRATION_NAME} must come after {name}"


def test_task30_criterion_1_versions_still_unique() -> None:
    versions = [p.name[:14] for p in _sql_files()]
    assert len(versions) == len(set(versions)), f"duplicate versions: {versions}"


def test_task30_criterion_1_earlier_migrations_still_present() -> None:
    for name in EARLIER_MIGRATIONS:
        _migration(name)


# ---------------------------------------------------------------------------
# Criterion 2 (file side): documents raw_meta, media_kind (+ check), content_hash.
# ---------------------------------------------------------------------------


def test_task30_criterion_2_documents_raw_meta_jsonb_not_null_default_empty_object() -> None:
    definition = _column("documents", "raw_meta")
    assert re.match(r"raw_meta jsonb\b", definition), definition
    assert "not null" in definition, f"documents.raw_meta must be not null: {definition!r}"
    assert re.search(r"\bdefault '\{\}'(::jsonb)?", definition), (
        f"documents.raw_meta must default to '{{}}': {definition!r}"
    )


def test_task30_criterion_2_documents_media_kind_text_nullable() -> None:
    definition = _column("documents", "media_kind")
    assert re.match(r"media_kind text\b", definition), definition
    assert "not null" not in definition, "documents.media_kind must allow null"
    assert " default " not in f" {definition} ", "documents.media_kind needs no default"


def test_task30_criterion_2_documents_content_hash_text() -> None:
    definition = _column("documents", "content_hash")
    assert re.match(r"content_hash text\b", definition), definition
    assert "not null" not in definition, "documents.content_hash must allow null (14 old rows)"


def test_task30_criterion_2_media_kind_check_values() -> None:
    compact = _vals(_sql())
    in_form = "media_kindin('video','photo','text')"
    any_form = "media_kind=any(array['video','photo','text'])"
    assert in_form in compact or any_form in compact, (
        "documents.media_kind must be checked against ('video','photo','text')"
    )
    assert "'audio'" not in _sql(), "'audio' must not be an allowed media_kind"


def test_task30_criterion_2_media_kind_check_is_rerunnable() -> None:
    """Postgres has no `add constraint if not exists`; a bare one fails on re-apply."""
    inline = "check" in _column("documents", "media_kind")
    sql = _sql()
    bare_add_constraint = re.search(r"\badd constraint\b", sql) is not None
    guarded = re.search(r"\bdo \$", sql) is not None and (
        "pg_constraint" in sql or "duplicate_object" in sql
    )
    assert inline or (bare_add_constraint and guarded), (
        "media_kind check must be inline in `add column if not exists` or added inside a "
        "do block guarded by pg_constraint / duplicate_object"
    )
    if bare_add_constraint:
        assert guarded, "`add constraint` must be guarded so re-applying the migration succeeds"


# ---------------------------------------------------------------------------
# Criterion 3 (file side): cafe_mentions versioning, match and supersede columns.
# ---------------------------------------------------------------------------

MENTION_COLUMNS: dict[str, str] = {
    "extractor_version": r"extractor_version text$",
    "mention_key": r"mention_key text$",
    "match_reasons": r"match_reasons jsonb not null default '\{\}'(::jsonb)?$",
    "match_candidates": r"match_candidates jsonb not null default '\[\]'(::jsonb)?$",
    "superseded_at": rf"superseded_at {TIMESTAMPTZ}$",
    "superseded_by": r"superseded_by bigint references cafe_mentions ?\(id\) on delete set null$",
    "updated_at": rf"updated_at {TIMESTAMPTZ} not null default now\(\)$",
}


@pytest.mark.parametrize("column", sorted(MENTION_COLUMNS))
def test_task30_criterion_3_cafe_mentions_column(column: str) -> None:
    definition = _column("cafe_mentions", column)
    assert re.match(MENTION_COLUMNS[column], definition), (
        f"cafe_mentions.{column} should match {MENTION_COLUMNS[column]!r}, got {definition!r}"
    )


def test_task30_criterion_3_no_unexpected_columns() -> None:
    assert set(_added_columns("documents")) == {"raw_meta", "media_kind", "content_hash"}
    assert set(_added_columns("cafe_mentions")) == set(MENTION_COLUMNS)


def test_task30_criterion_3_existing_columns_unchanged() -> None:
    sql = _sql()
    assert not re.search(r"\balter column\b", sql), "existing columns must not be altered"
    assert not re.search(r"\brename\b", sql), "nothing may be renamed"


# ---------------------------------------------------------------------------
# Criterion 4 (file side): partial unique index on (document_id, mention_key).
# ---------------------------------------------------------------------------


def test_task30_criterion_4_unique_doc_key_partial_index() -> None:
    pattern = (
        r"create unique index if not exists cafe_mentions_doc_key_uidx on cafe_mentions"
        r"( using btree)? ?\(document_id, mention_key\) where \(?mention_key is not null\)?"
    )
    assert re.search(pattern, _sql()), "cafe_mentions_doc_key_uidx (partial unique) missing"


def test_task30_criterion_4_no_full_unique_constraint_on_doc_key() -> None:
    """Only the partial unique index is wanted, not a table-level unique constraint."""
    assert not re.search(r"unique (nulls not distinct )?\(document_id, mention_key\)", _sql())


def test_task30_spec_active_mentions_cafe_id_partial_index() -> None:
    pattern = (
        r"create index if not exists \w+ on cafe_mentions( using btree)? ?\(cafe_id\) "
        r"where \(?superseded_at is null\)?"
    )
    assert re.search(pattern, _sql()), "index on cafe_mentions(cafe_id) where superseded_at is null"


def test_task30_spec_new_index_does_not_reuse_existing_cafe_id_idx_name() -> None:
    """`if not exists` with the existing name would silently skip the new partial index."""
    assert not re.search(r"create index if not exists cafe_mentions_cafe_id_idx\b", _sql())


# ---------------------------------------------------------------------------
# Criterion 5 (file side): no row changes, no deletes, source_type check kept.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "table",
    ["cafes", "content_creators", "documents", "cafe_mentions", "cafe_sources"],
)
def test_task30_criterion_5_no_row_changes(table: str) -> None:
    sql = _sql()
    assert not re.search(rf"\bupdate (only )?{table}\b", sql), f"must not update {table}"
    assert not re.search(rf"\bdelete from (only )?{table}\b", sql), f"must not delete {table}"
    assert not re.search(rf"\binsert into {table}\b", sql), f"must not insert into {table}"
    assert not re.search(rf"\btruncate (table )?(only )?{table}\b", sql)


def test_task30_criterion_5_no_drops() -> None:
    assert not re.search(r"\bdrop\b", _sql()), "the migration must not drop anything"


def test_task30_spec_source_type_check_unchanged() -> None:
    assert "source_type" not in _sql(), "documents_source_type_check must be left unchanged"


def test_task30_spec_out_of_scope_cafe_match_reviews_and_policies() -> None:
    sql = _sql()
    assert "cafe_match_reviews" not in sql, "cafe_match_reviews changes are out of scope"
    assert "create policy" not in sql, "read policies are out of scope"
    assert "create extension" not in sql


def test_task30_spec_only_documents_and_cafe_mentions_altered() -> None:
    altered = set(re.findall(r"alter table (?:if exists )?(?:only )?(\w+)", _sql()))
    assert altered <= {"documents", "cafe_mentions"}, f"unexpected tables altered: {altered}"
    assert {"documents", "cafe_mentions"} <= altered


def test_task30_spec_no_new_tables() -> None:
    assert "create table" not in _sql(), "no new tables in this migration"


# ---------------------------------------------------------------------------
# Criterion 6 (file side): re-runnable forms; the task 24 checker passes over the new file.
# ---------------------------------------------------------------------------


def test_task30_criterion_6_every_add_column_is_if_not_exists() -> None:
    sql = _sql()
    assert re.search(r"\badd column\b", sql), "expected add column statements"
    assert not re.search(r"\badd column\b(?! if not exists)", sql)
    assert not re.search(r"\badd (?!column\b|constraint\b)\w+ ", sql), (
        "use `add column if not exists`, not the bare `add <name>` form"
    )


def test_task30_criterion_6_every_create_index_is_if_not_exists() -> None:
    sql = _sql()
    assert not re.search(r"create (unique )?index (concurrently )?(?!if not exists)", sql)


def test_task30_criterion_6_checker_passes_over_all_migrations() -> None:
    _migration(MIGRATION_NAME)
    assert migration_problems(MIGRATIONS_DIR) == []


def test_task30_criterion_6_new_file_alone_passes_checker(tmp_path: Path) -> None:
    path = _migration(MIGRATION_NAME)
    (tmp_path / path.name).write_bytes(path.read_bytes())
    assert migration_problems(tmp_path) == []


# ---------------------------------------------------------------------------
# Spec: CODEBASE.md section 7 documents the new columns.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "name",
    [
        "raw_meta",
        "media_kind",
        "content_hash",
        "extractor_version",
        "mention_key",
        "match_reasons",
        "match_candidates",
        "superseded_at",
        "superseded_by",
        "qualitative_harvest_schema",
    ],
)
def test_task30_spec_codebase_section_7_mentions(name: str) -> None:
    assert CODEBASE_MD.is_file()
    assert name in _codebase_section_7(), f"CODEBASE.md section 7 should mention {name}"
