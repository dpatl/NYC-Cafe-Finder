"""Acceptance tests for task 467 (file side): the ``places_build_tables`` migration.

The migration is read as text, so these run without a database. The behaviour (constraints,
privileges, rows unchanged) is checked on a local Postgres by
``tests/test_task467_places_build_tables_postgres.py`` and, once applied, by the validator with
``supabase/checks/places_build_tables_live_check.sql``.

Pinned here: plain statements as in the earlier migrations (one ``create table if not exists``,
``enable row level security`` and a ``revoke ... from anon, authenticated`` for each table, no
``do`` block), and exactly the spec's columns. ``OPTIONAL`` holds the two mirrored timestamps
the spec leaves open ("minus generated ids/timestamps"): they may be present or absent.
"""

from __future__ import annotations

import re

import pytest

from tests.test_migrations import (
    FILENAME_RE,
    MIGRATIONS_DIR,
    _table_items,
    migration_problems,
    normalise,
)
from tests.test_migrations_default_privileges import split_statements

MIGRATION_NAME = "places_build_tables"
# Newest migration before this task: task 374's creator_candidates.
PREVIOUS_VERSION = "20261229142954"

BIGINT, TEXT, JSONB, REAL = "bigint", "text", "jsonb", "real"
DOUBLE, DATE, UUID, TS = "double precision", "date", "uuid", "timestamp with time zone"

_LANDING = {
    "source_id": TEXT,
    "name": TEXT,
    "raw": JSONB,
    "harvest_request_id": BIGINT,
    "first_seen_at": TS,
    "last_seen_at": TS,
}
LANDING = ("dohmh_places", "overture_places", "osm_places")
STATE = ("cafe_identity", "match_decisions", "cafe_overrides")
SHADOW = (
    "places_build_cafes",
    "places_build_sources",
    "places_build_field_sources",
    "places_build_reviews",
)
NEW_TABLES = (*LANDING, *STATE, *SHADOW)
LIVE_TABLES = ("cafes", "cafe_sources", "cafe_field_sources", "cafe_match_reviews")
OVERRIDE_FIELDS = (
    "name",
    "address",
    "borough",
    "zipcode",
    "phone",
    "website",
    "latitude",
    "longitude",
    "opening_hours",
)
# cafes columns the build never writes (spec of tasks 467 and 468).
NOT_BUILD_OWNED = (
    "chain",
    "match_exclude",
    "match_exclude_reason",
    "work_friendly",
    "category",
    "location_count",
    "is_airport",
    "not_yet_inspected",
)

# table -> column -> information_schema data_type.
COLUMNS: dict[str, dict[str, str]] = {
    **{table: _LANDING for table in LANDING},
    "cafe_identity": {
        "source": TEXT,
        "source_id": TEXT,
        "cafe_id": BIGINT,
        "pinned_by": TEXT,
        "pinned_at": TS,
    },
    "match_decisions": {
        "source": TEXT,
        "source_id": TEXT,
        "candidate_cafe_id": BIGINT,
        "decision": TEXT,
        "decided_by": TEXT,
        "decided_at": TS,
        "notes": TEXT,
    },
    "cafe_overrides": {
        "cafe_id": BIGINT,
        "field": TEXT,
        "value": TEXT,
        "reason": TEXT,
        "created_at": TS,
    },
    "places_build_cafes": {
        "build_id": UUID,
        "id": BIGINT,
        "camis": TEXT,
        "name": TEXT,
        "address": TEXT,
        "borough": TEXT,
        "zipcode": TEXT,
        "phone": TEXT,
        "website": TEXT,
        "latitude": DOUBLE,
        "longitude": DOUBLE,
        "opening_hours": TEXT,
        "source": TEXT,
        "last_inspection_date": DATE,
        "neighborhood_code": TEXT,
    },
    "places_build_sources": {
        "build_id": UUID,
        "cafe_id": BIGINT,
        "source": TEXT,
        "source_id": TEXT,
        "name": TEXT,
        "confidence": REAL,
        "raw": JSONB,
    },
    "places_build_field_sources": {
        "build_id": UUID,
        "cafe_id": BIGINT,
        "field": TEXT,
        "value": TEXT,
        "source": TEXT,
        "source_record_id": TEXT,
        "fetched_at": TS,
        "harvest_request_id": BIGINT,
        "notes": TEXT,
    },
    "places_build_reviews": {
        "build_id": UUID,
        "source": TEXT,
        "source_id": TEXT,
        "candidate_cafe_id": BIGINT,
        "score": REAL,
        "reasons": JSONB,
        "status": TEXT,
    },
}
OPTIONAL: dict[str, dict[str, str]] = {
    "places_build_sources": {"fetched_at": TS},
    "places_build_reviews": {"resolved_at": TS},
}

_ITEM_KEYWORDS = ("constraint", "primary", "unique", "check", "foreign", "exclude")


def _sql() -> str:
    files = sorted(MIGRATIONS_DIR.glob(f"*_{MIGRATION_NAME}.sql"))
    assert len(files) == 1, f"expected one *_{MIGRATION_NAME}.sql migration, found {files}"
    return files[0].read_text(encoding="utf-8")


def _names(text: str) -> set[str]:
    return {n.strip() for n in text.split(",") if n.strip()}


def _revoked(sql: str) -> dict[str, set[str]]:
    """table -> client roles that ``revoke all`` takes every privilege from."""
    out: dict[str, set[str]] = {}
    for stmt in split_statements(sql):
        m = re.match(r"^revoke all(?: privileges)? on (?:table )?([a-z_, ]+?) from (.+)$", stmt)
        if m:
            for table in _names(m.group(1)):
                out.setdefault(table, set()).update(_names(m.group(2)))
    return out


def test_task467_criterion_1_migration_committed_after_the_previous_one() -> None:
    _sql()
    name = next(MIGRATIONS_DIR.glob(f"*_{MIGRATION_NAME}.sql")).name
    match = FILENAME_RE.match(name)
    assert match is not None, name
    assert match.group(1) > PREVIOUS_VERSION


def test_task467_criterion_1_migration_checker_stays_clean() -> None:
    """Re-runnable, no drop / delete / truncate (tests/test_migrations.py rules)."""
    _sql()
    assert migration_problems(MIGRATIONS_DIR) == []


def test_task467_criterion_1_creates_exactly_the_ten_tables() -> None:
    created = re.findall(r"\bcreate table if not exists ([a-z_]+)", normalise(_sql()))
    assert sorted(created) == sorted(NEW_TABLES)


@pytest.mark.parametrize("table", NEW_TABLES)
def test_task467_criterion_1_table_has_the_spec_columns(table: str) -> None:
    items = _table_items(normalise(_sql()), table)
    found = {re.split(r"[ (]", i, maxsplit=1)[0] for i in items} - set(_ITEM_KEYWORDS)
    assert set(COLUMNS[table]) - found == set(), "missing columns"
    assert found - set(COLUMNS[table]) - set(OPTIONAL.get(table, {})) == set(), "extra columns"


@pytest.mark.parametrize("table", NEW_TABLES)
def test_task467_criterion_4_rls_enabled_and_clients_revoked(table: str) -> None:
    stmts = split_statements(_sql())
    assert any(
        re.fullmatch(rf"alter table (only )?{table} enable row level security", s) for s in stmts
    ), f"{table}: row level security not enabled"
    assert {"anon", "authenticated"} <= _revoked(_sql()).get(table, set()), (
        f"{table}: `revoke all ... from anon, authenticated` missing"
    )


def test_task467_criterion_4_no_policy_and_no_client_grant() -> None:
    for stmt in split_statements(_sql()):
        assert not re.match(r"(create|alter) policy\b", stmt), stmt
        if stmt.startswith("grant "):
            roles = _names(stmt.rsplit(" to ", 1)[-1])
            assert not roles & {"anon", "authenticated", "public"}, stmt


def test_task467_criterion_5_only_touches_the_new_tables() -> None:
    """Only table, index, comment, RLS and privilege statements, all on the new tables:
    no row written, no existing table altered, no transaction control."""
    stmts = split_statements(_sql())
    assert stmts
    table = "(" + "|".join(NEW_TABLES) + ")"
    allowed = (
        rf"create table if not exists {table} ?\(",
        rf"create (unique )?index if not exists \w+ on {table}\b",
        rf"alter table (only )?{table} enable row level security$",
        rf"comment on table {table} is ",
        rf"comment on column {table}\.\w+ is ",
        rf"(grant|revoke) .+ on (table )?{table}(, {table})* (to|from) ",
    )
    for stmt in stmts:
        assert any(re.match(p, stmt) for p in allowed), f"out of scope: {stmt[:90]}"
