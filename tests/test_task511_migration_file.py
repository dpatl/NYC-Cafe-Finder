"""Acceptance tests for task 511 (file side): the ``cafe_match_holds`` migration.

Read as text, so these run without a database. The behaviour is checked on a local Postgres by
``tests/test_task511_match_holds_postgres.py``. Pinned here: one migration file named
``cafe_match_holds``, in the plain statements of task 467 (``create table if not exists``,
``enable row level security``, ``revoke all ... from anon, authenticated``).
"""

from __future__ import annotations

import re

from tests.test_migrations import (
    FILENAME_RE,
    MIGRATIONS_DIR,
    _table_items,
    migration_problems,
    normalise,
)
from tests.test_migrations_default_privileges import split_statements
from tests.test_task467_migration_file import JSONB, TEXT, TS, _names, _revoked

TABLE = "cafe_match_holds"
MIGRATION_NAME = "cafe_match_holds"
# Newest migration before this task: task 473's places_publish.
PREVIOUS_VERSION = "20261230190626"
COLUMNS = {
    "source": TEXT,
    "source_id": TEXT,
    "record": JSONB,
    "reviews": JSONB,
    "held_by": TEXT,
    "held_at": TS,
}
_ITEM_KEYWORDS = {"constraint", "primary", "unique", "check", "foreign", "exclude"}


def _sql() -> str:
    files = sorted(MIGRATIONS_DIR.glob(f"*_{MIGRATION_NAME}.sql"))
    assert len(files) == 1, f"expected one *_{MIGRATION_NAME}.sql migration, found {files}"
    match = FILENAME_RE.match(files[0].name)
    assert match is not None and match.group(1) > PREVIOUS_VERSION, files[0].name
    return files[0].read_text(encoding="utf-8")


def test_task511_criterion_7_migration_is_committed_and_re_runnable() -> None:
    _sql()
    assert migration_problems(MIGRATIONS_DIR) == []


def test_task511_criterion_7_table_has_the_spec_columns() -> None:
    items = _table_items(normalise(_sql()), TABLE)
    assert {re.split(r"[ (]", i, maxsplit=1)[0] for i in items} - _ITEM_KEYWORDS == set(COLUMNS)


def test_task511_criterion_7_rls_enabled_clients_revoked_and_no_policy() -> None:
    stmts = split_statements(_sql())
    enable = rf"alter table (only )?{TABLE} enable row level security"
    assert any(re.fullmatch(enable, s) for s in stmts)
    assert {"anon", "authenticated"} <= _revoked(_sql()).get(TABLE, set())
    for stmt in stmts:
        assert not re.match(r"(create|alter) policy\b", stmt), stmt
        if stmt.startswith("grant "):
            roles = _names(stmt.rsplit(" to ", 1)[-1])
            assert not roles & {"anon", "authenticated", "public"}, stmt


def test_task511_criterion_7_only_touches_the_new_table() -> None:
    """No row is written (task 474 seeds the table) and no other table is altered."""
    allowed = (
        rf"create table if not exists {TABLE} ?\(",
        rf"alter table (only )?{TABLE} enable row level security$",
        rf"comment on table {TABLE} is ",
        rf"comment on column {TABLE}\.\w+ is ",
        rf"(grant|revoke) .+ on (table )?{TABLE} (to|from) ",
    )
    for stmt in split_statements(_sql()):
        assert any(re.match(p, stmt) for p in allowed), f"out of scope: {stmt[:90]}"
