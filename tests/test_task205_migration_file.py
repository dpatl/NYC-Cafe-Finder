"""Acceptance tests for task 205, criterion 9 and build items 1 and 4, reading files only.

Criterion 9: the committed ``supabase/migrations/<version>_cafe_profiles_work_friendly.sql``
passes the task 24 migration rules (``tests/test_migrations.py``), is the newest migration
and declares what the spec names. That the file equals the SQL applied live
(``list_migrations`` shows its version, byte for byte) needs the Supabase MCP and is left to
the validator. Behaviour is tested on Postgres in ``tests/test_task205_work_friendly_postgres.py``.

Build item 4: the "Cafe profiles" subsection of ``factory/CODEBASE.md`` states the rule and
the Decision outcome (option A).
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path

import pytest

from tests.test_migrations import migration_problems, normalise

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS = ROOT / "supabase" / "migrations"
CODEBASE = ROOT / "factory" / "CODEBASE.md"


def _migration() -> Path:
    found = sorted(MIGRATIONS.glob("*_cafe_profiles_work_friendly.sql"))
    assert len(found) == 1, f"expected one *_cafe_profiles_work_friendly.sql, found {found}"
    return found[0]


def _sql() -> str:
    return normalise(_migration().read_text(encoding="utf-8"))


def test_task205_criterion_9_migration_file_follows_the_rules(tmp_path: Path) -> None:
    path = _migration()
    assert re.fullmatch(r"\d{14}_cafe_profiles_work_friendly\.sql", path.name)
    shutil.copy(path, tmp_path / path.name)
    assert migration_problems(tmp_path) == []


def test_task205_criterion_9_whole_migrations_folder_still_clean() -> None:
    _migration()
    assert migration_problems(MIGRATIONS) == []


def test_task205_criterion_9_migration_is_the_newest() -> None:
    name = _migration().name
    # Task 272's ``*_viewer_select_policies.sql`` (grants and policies only) and task 275's
    # ``*_default_privileges.sql`` (grants only) come after it.
    # So does the factory's own ``*_factory_plan_reports.sql`` (factory state only).
    # Task 372's ``*_creator_handles_unique.sql`` (creator indexes, link function) too.
    # Task 374's ``*_creator_candidates.sql`` (the service-only candidates table) too.
    later = (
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
    others = [
        p.name for p in MIGRATIONS.glob("*.sql") if p.name != name and not p.name.endswith(later)
    ]
    assert all(o[:14] < name[:14] for o in others), others


@pytest.mark.parametrize(
    "fragment",
    [
        "add column if not exists work_friendly boolean",
        "add column if not exists work_friendly_source text",
        "add column if not exists work_friendly_evidence jsonb",
        "create or replace function refresh_cafe_profiles()",
        "returns jsonb",
        "security invoker",
        "'work_friendly_set_true'",
        "'work_friendly_set_false'",
        "'work_friendly_unchanged'",
        "'work_friendly_evidence_lost'",
        "'no_laptops'",
        "'mentions'",
        "'seed'",
        "'v1'",
    ],
)
def test_task205_criterion_9_migration_declares(fragment: str) -> None:
    assert normalise(fragment) in _sql(), fragment


def test_task205_criterion_9_function_is_never_security_definer() -> None:
    assert "security definer" not in _sql()


def test_task205_criterion_9_search_path_is_pinned() -> None:
    assert re.search(r"set search_path (=|to|from current)", _sql()), "search_path not pinned"


def test_task205_criterion_9_source_check_allows_only_mentions_and_seed() -> None:
    sql = _sql()
    check = re.search(r"check \(work_friendly_source in \(([^)]*)\)\)", sql) or re.search(
        r"check \(\(?work_friendly_source\)? = any \(array\[([^\]]*)\]", sql
    )
    assert check is not None, "no check constraint on work_friendly_source"
    assert sorted(re.findall(r"'([^']*)'", check.group(1))) == ["mentions", "seed"]


def test_task205_criterion_9_named_constraint_is_added_rerunnably() -> None:
    """``add constraint`` has no ``if not exists``: guard it or drop it first."""
    sql = _sql()
    if "add constraint" not in sql:
        return  # the check is inline in ``add column if not exists``
    guarded = (
        "drop constraint if exists" in sql
        or re.search(r"if not exists \(select [^;]*pg_constraint", sql) is not None
    )
    assert guarded, "add constraint is not re-runnable"


def test_task205_spec_no_cafe_field_sources_write_and_no_new_policy() -> None:
    """Out of scope: a cafe_field_sources row for work_friendly; no new read policy either."""
    sql = _sql()
    assert not re.search(r"(insert into|update) cafe_field_sources", sql)
    assert "create policy" not in sql


def test_task205_spec_cafes_update_sets_only_work_friendly() -> None:
    for stmt in re.findall(r"update cafes(?: as)?(?: \w+)? set (.*?) (?:from|where) ", _sql()):
        targets = {
            t.split("=")[0].strip().split(".")[-1] for t in re.split(r", (?![^()]*\))", stmt)
        }
        assert targets <= {"work_friendly", "updated_at"}, targets


def test_task205_spec_codebase_documents_the_rule_and_decision() -> None:
    text = CODEBASE.read_text(encoding="utf-8")
    match = re.search(
        r"^###[^\n]*Cafe profiles[^\n]*\n(.*?)(?=^##)", text, re.MULTILINE | re.DOTALL
    )
    assert match is not None, "no Cafe profiles subsection"
    section = match.group(1)
    for word in (
        "work_friendly_source",
        "work_friendly_evidence",
        "work_friendly_evidence_lost",
        "no_laptops",
        "limited",
        "seed",
    ):
        assert word in section, word
    assert re.search(r"option A|rule A", section, re.IGNORECASE), "Decision outcome not stated"
    assert "205" in section
