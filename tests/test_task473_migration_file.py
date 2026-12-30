"""Acceptance tests for task 473 (file side): the ``places_publish`` migration, read as text.

Behaviour is checked on a local Postgres by ``tests/test_task473_places_publish_postgres.py``.
"""

from __future__ import annotations

import re

from tests.test_migrations import (
    FILENAME_RE,
    MIGRATIONS_DIR,
    migration_problems,
    normalise,
)
from tests.test_migrations_default_privileges import split_statements

MIGRATION_NAME = "places_publish"
PREVIOUS_VERSION = "20261230110809"  # task 467's places_build_tables


def _sql() -> str:
    files = sorted(MIGRATIONS_DIR.glob(f"*_{MIGRATION_NAME}.sql"))
    assert len(files) == 1, f"expected one *_{MIGRATION_NAME}.sql migration, found {files}"
    match = FILENAME_RE.match(files[0].name)
    assert match is not None and match.group(1) > PREVIOUS_VERSION, files[0].name
    return files[0].read_text(encoding="utf-8")


def test_task473_migration_is_committed_and_passes_the_checker() -> None:
    _sql()
    assert migration_problems(MIGRATIONS_DIR) == []


def test_task473_criterion_5_no_delete_truncate_or_drop_in_the_migration() -> None:
    assert re.findall(r"\b(?:delete|truncate|drop table)\b", normalise(_sql())) == []


def test_task473_criterion_5_execute_is_for_service_role_only() -> None:
    stmts = split_statements(_sql())
    function = r"on function places_publish ?\((?:build_id )?uuid, (?:dry_run )?boolean\)"
    revoked: set[str] = set()
    for stmt in stmts:
        if m := re.fullmatch(rf"revoke (?:all|execute)(?: privileges)? {function} from (.+)", stmt):
            revoked |= {role.strip() for role in m.group(1).split(",")}
        if stmt.startswith("grant "):
            assert re.fullmatch(rf"grant execute {function} to service_role", stmt), stmt
    assert revoked >= {"public", "anon", "authenticated"}


def test_task473_migration_writes_no_row_and_alters_no_table_when_applied() -> None:
    """Applying it only defines the function; publishing is the cutover task's work."""
    for stmt in split_statements(_sql()):
        assert re.match(
            r"(create or replace function places_publish ?\(|comment on function places_publish"
            r"|(grant|revoke) .+ on function places_publish)",
            stmt,
        ), f"out of scope: {stmt[:90]}"
