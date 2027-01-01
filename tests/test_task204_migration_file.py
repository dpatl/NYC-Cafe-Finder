"""Acceptance tests for task 204, criteria 9 and 11 (and build item 5), reading files only.

Criterion 9: the committed ``supabase/migrations/<version>_cafe_profiles.sql`` passes the
task 24 migration rules (``tests/test_migrations.py``) and holds the objects the spec names.
That the file equals the SQL applied live (``list_migrations`` shows its version) needs the
Supabase MCP and is left to the validator.

Criterion 11: the function's constant array of free-text attribute names equals the
``Kind.TEXT`` attribute names of vocabulary v2. The array is found as the one
``array[...]`` or ``'{...}'::text[]`` literal in the file that names a text attribute.
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path

import pytest

from pipeline.extract.vocab import VOCABULARIES, Kind
from tests.test_migrations import migration_problems, normalise

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS = ROOT / "supabase" / "migrations"
CODEBASE = ROOT / "factory" / "CODEBASE.md"

TEXT_NAMES = sorted(name for name, spec in VOCABULARIES["v2"].items() if spec.kind == Kind.TEXT)


def _migration() -> Path:
    found = sorted(MIGRATIONS.glob("*_cafe_profiles.sql"))
    assert len(found) == 1, f"expected one *_cafe_profiles.sql, found {[p.name for p in found]}"
    return found[0]


def _sql() -> str:
    return normalise(_migration().read_text(encoding="utf-8"))


def test_task204_criterion_9_migration_file_follows_the_rules(tmp_path: Path) -> None:
    path = _migration()
    assert re.fullmatch(r"\d{14}_cafe_profiles\.sql", path.name)
    shutil.copy(path, tmp_path / path.name)
    assert migration_problems(tmp_path) == []


def test_task204_criterion_9_whole_migrations_folder_still_clean() -> None:
    _migration()
    assert migration_problems(MIGRATIONS) == []


def test_task204_criterion_9_migration_is_newest_product_migration() -> None:
    """Its version sorts after every migration already on main (it is applied last).

    Task 205's ``*_cafe_profiles_work_friendly.sql`` extends this table and comes after it,
    and so does task 272's ``*_viewer_select_policies.sql``.
    """
    name = _migration().name
    # Task 275's ``*_default_privileges.sql`` (grants only) comes after it too.
    later = (
        "_cafe_profiles_work_friendly.sql",
        "_viewer_select_policies.sql",
        "_default_privileges.sql",
        # The factory's own ``*_factory_plan_reports.sql`` (factory state only, no product table).
        "_factory_plan_reports.sql",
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
        p.name for p in MIGRATIONS.glob("*.sql") if p.name != name and not p.name.endswith(later)
    ]
    assert all(o < name for o in others), others


@pytest.mark.parametrize(
    "fragment",
    [
        "create table if not exists cafe_profiles",
        "cafe_id bigint primary key references cafes",
        "linked boolean not null",
        "attributes jsonb not null default '{}'",
        "profile_version text not null",
        "updated_at timestamptz not null default now()",
        "alter table cafe_profiles enable row level security",
        "for select to anon, authenticated using (linked)",
        "create or replace function refresh_cafe_profiles()",
        "returns jsonb",
        "language plpgsql",
        "security invoker",
        "grant execute on function refresh_cafe_profiles() to service_role",
    ],
)
def test_task204_criterion_9_migration_declares(fragment: str) -> None:
    assert normalise(fragment) in _sql(), fragment


def test_task204_criterion_9_function_is_never_security_definer() -> None:
    assert "security definer" not in _sql()


def test_task204_criterion_9_revokes_client_writes_and_execute() -> None:
    sql = _sql()
    write = re.search(r"revoke ([a-z, ]+) on (table )?cafe_profiles from ([a-z, ]+)", sql)
    assert write is not None, "no revoke on cafe_profiles"
    privileges = {p.strip() for p in write.group(1).split(",")}
    assert {"insert", "update", "delete", "truncate"} <= privileges or "all" in privileges
    assert {"anon", "authenticated"} <= {r.strip() for r in write.group(3).split(",")}
    execute = re.search(
        r"revoke (all|execute) on function refresh_cafe_profiles\(\) from ([a-z, ]+)", sql
    )
    assert execute is not None, "execute not revoked"
    assert {"public", "anon", "authenticated"} <= {r.strip() for r in execute.group(2).split(",")}


def test_task204_criterion_9_policy_is_created_rerunnably() -> None:
    """``create policy`` has no ``if not exists``: it must be guarded or preceded by a drop."""
    sql = _sql()
    assert "create policy" in sql
    guarded = (
        "drop policy if exists" in sql
        or re.search(r"if not exists \(select [^;]*pg_polic", sql) is not None
    )
    assert guarded, "create policy is not re-runnable"


# --- criterion 11 ----------------------------------------------------------------------


def _string_arrays(sql: str) -> list[list[str]]:
    arrays: list[list[str]] = []
    for body in re.findall(r"array\s*\[([^\]]*)\]", sql):
        arrays.append(re.findall(r"'([^']*)'", body))
    for body in re.findall(r"'\{([^}]*)\}'\s*::\s*text\s*\[\s*\]", sql):
        arrays.append([s.strip().strip('"') for s in body.split(",") if s.strip()])
    return arrays


def test_task204_criterion_11_text_attribute_array_equals_vocab_v2() -> None:
    assert TEXT_NAMES == ["best_times"]  # v2 today; vibe is enum_list, not text
    sql = _sql()
    candidates = [a for a in _string_arrays(sql) if set(a) & set(TEXT_NAMES)]
    assert len(candidates) == 1, f"expected one text-attribute array, found {candidates}"
    assert sorted(candidates[0]) == TEXT_NAMES
    assert len(candidates[0]) == len(set(candidates[0]))


def test_task204_criterion_11_no_list_or_scalar_attribute_is_called_text() -> None:
    """vibe (enum_list) and what_to_order (text_list) must not be in the text array."""
    sql = _sql()
    for array in _string_arrays(sql):
        if set(array) & set(TEXT_NAMES):
            assert not {"vibe", "what_to_order", "seating_types", "wifi"} & set(array)


# --- build item 5: CODEBASE.md ----------------------------------------------------------


def test_task204_spec_codebase_documents_cafe_profiles() -> None:
    text = CODEBASE.read_text(encoding="utf-8")
    section7 = text.split("## 7.", 1)[1].split("\n## 8.", 1)[0]
    assert "`cafe_profiles`" in section7, "section 7 table has no cafe_profiles row"
    assert re.search(r"^###.*Cafe profiles", text, re.MULTILINE), "no Cafe profiles subsection"
    assert "refresh_cafe_profiles" in text
    assert "profiles_refresh" in text
