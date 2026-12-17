"""Acceptance tests for task 83, criteria 1 and 4: the committed migration file.

Offline (reads files only). Pinned:
``supabase/migrations/<14-digit version>_section_request_view.sql``, newer than the task 77
provenance migration, listed last in the postgres harness
(``tests.test_task54_postgres.SCHEMA_MIGRATIONS``). It redefines ``attribute_evidence``
with ``security_invoker = true`` and a ``harvest_source`` column, reads
``locator ->> 'request_key'``, keeps ``trace_cafe`` ``security invoker`` and never makes
anything ``security definer``. Like every migration it drops no table and deletes nothing.
Whether it was applied with ``apply_migration`` (and the copy is byte-equal) is a
validator check against ``list_migrations``.
"""

from __future__ import annotations

import re
from pathlib import Path

from tests.test_migrations import FILENAME_RE, normalise
from tests.test_task54_postgres import SCHEMA_MIGRATIONS

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "supabase" / "migrations"


def _migration() -> Path:
    found = sorted(MIGRATIONS.glob("*_section_request_view.sql"))
    assert len(found) == 1, f"expected one *_section_request_view.sql, found {found}"
    return found[0]


def _sql() -> str:
    return normalise(_migration().read_text(encoding="utf-8"))


def test_criterion_4_migration_is_committed_with_a_versioned_name() -> None:
    path = _migration()
    match = FILENAME_RE.match(path.name)
    assert match, path.name
    provenance = sorted(MIGRATIONS.glob("*_provenance_schema.sql"))
    assert provenance and match.group(1) > provenance[-1].name[:14], "must sort after task 77"


def test_criterion_4_migration_is_last_in_the_postgres_harness() -> None:
    # Task 182 adds a later migration (the monid provider check) after this one.
    names = list(SCHEMA_MIGRATIONS)
    assert _migration().name in names
    provenance = [n for n in names if n.endswith("_provenance_schema.sql")]
    assert provenance and names.index(_migration().name) > names.index(provenance[0])


def test_criterion_1_migration_redefines_the_view_as_security_invoker() -> None:
    sql = _sql()
    assert re.search(
        r"create (or replace )?view attribute_evidence with \(security_invoker\s*=\s*(true|on)\)",
        sql,
    ), "attribute_evidence must stay security_invoker"
    assert "harvest_source" in sql
    assert "'section'" in sql and "'document'" in sql
    assert re.search(r"->>\s*'request_key'", sql), "must join on locator ->> 'request_key'"


def test_criterion_1_trace_cafe_is_never_security_definer() -> None:
    sql = _sql()
    assert "security definer" not in sql
    if "function trace_cafe" in sql:
        assert "security invoker" in sql


def test_criterion_4_migration_is_non_destructive() -> None:
    sql = _sql()
    for pattern in (r"\bdrop\s+table\b", r"\btruncate\b", r"\bdelete\s+from\b"):
        assert not re.search(pattern, sql), pattern
