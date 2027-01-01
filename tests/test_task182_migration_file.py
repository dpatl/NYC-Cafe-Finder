"""Task 182, criterion 4: provider ``monid`` in the ``harvest_requests`` provider check.

The live check (read 2026-12-17, ``harvest_requests_provider_check``) allows firecrawl,
scrapecreators, reddit_json, blog_fetch, overpass, overture, places, dohmh and
legacy_unknown, so the migration is needed. Pinned:
``supabase/migrations/<14-digit version>_harvest_requests_provider_monid.sql``, newer than
every other migration, last in ``tests.test_task54_postgres.SCHEMA_MIGRATIONS``. It
replaces the check (``drop constraint if exists`` then ``add constraint``, so it is
re-runnable) with every existing value plus ``monid``, and is non-destructive. Python's
``pipeline.provenance.requests.PROVIDERS`` gains ``monid`` too. Whether it was applied
with ``apply_migration`` (byte-equal copy) is a validator check against
``list_migrations``.
"""

from __future__ import annotations

import re
from pathlib import Path

from tests.test_migrations import FILENAME_RE, normalise
from tests.test_task54_postgres import SCHEMA_MIGRATIONS

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "supabase" / "migrations"
NAME = "harvest_requests_provider_monid"
EXISTING = (
    "firecrawl",
    "scrapecreators",
    "reddit_json",
    "blog_fetch",
    "overpass",
    "overture",
    "places",
    "dohmh",
    "legacy_unknown",
)


def _migration() -> Path:
    found = sorted(MIGRATIONS.glob(f"*_{NAME}.sql"))
    assert len(found) == 1, f"expected one *_{NAME}.sql, found {found}"
    return found[0]


def _sql() -> str:
    return normalise(_migration().read_text(encoding="utf-8"))


def test_criterion_4_migration_committed_and_newest() -> None:
    path = _migration()
    assert FILENAME_RE.match(path.name), path.name
    # Factory-state migrations (``*_factory_*.sql``) are not pipeline schema; task 204's
    # ``*_cafe_profiles.sql`` and task 205's ``*_cafe_profiles_work_friendly.sql`` come
    # after this one, and so does task 272's ``*_viewer_select_policies.sql``.
    later = (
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
        if p != path and "_factory_" not in p.name and not p.name.endswith(later)
    ]
    assert all(path.name[:14] > other[:14] for other in others), "must be the newest migration"


def test_criterion_4_migration_is_last_in_the_postgres_harness() -> None:
    assert SCHEMA_MIGRATIONS[-1] == _migration().name


def test_criterion_4_check_replaced_with_monid_and_every_old_value() -> None:
    sql = _sql()
    assert re.search(
        r"alter table (only )?harvest_requests\b[^;]*drop constraint if exists "
        r"harvest_requests_provider_check",
        sql,
    ), "drop the old check with if exists (re-runnable)"
    match = re.search(
        r"add constraint harvest_requests_provider_check check \((.*?)\)(?: not valid)?\s*;",
        sql + ";",
    )
    assert match, "add the check back under the same name"
    values = set(re.findall(r"'([a-z_]+)'", match.group(1)))
    assert values == {*EXISTING, "monid"}


def test_criterion_4_migration_is_non_destructive() -> None:
    sql = _sql()
    for pattern in (r"\bdrop\s+table\b", r"\btruncate\b", r"\bdelete\s+from\b", r"\bupdate\s"):
        assert not re.search(pattern, sql), pattern


def test_criterion_4_python_providers_include_monid() -> None:
    from pipeline.provenance.requests import PROVIDERS

    assert "monid" in PROVIDERS
    assert "legacy_unknown" not in PROVIDERS
    assert set(EXISTING) - {"legacy_unknown"} <= PROVIDERS
