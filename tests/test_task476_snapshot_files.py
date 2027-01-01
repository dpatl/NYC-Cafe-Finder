"""Acceptance tests for task 476, spec items 1 and 3: the committed snapshot and comparison files.

No database here; ``tests/test_task476_cutover_postgres.py`` runs the same files. The names and
shapes are pinned in ``tests/task476_support.py``.
"""

from __future__ import annotations

import re

import pytest

from tests.task476_support import (
    COMPARE_CHECK,
    LIVE_SOURCES,
    LOAD_GLOB,
    LOADS,
    MIGRATION_NAME,
    MIGRATIONS,
    SNAPSHOT,
    code_only,
    one_file,
    split_sql,
)
from tests.test_migrations import FILENAME_RE
from tests.test_task206_criteria_queries import write_problems

SNAPSHOT_TABLES = tuple(SNAPSHOT)
TYPES = {
    "id": "bigint",
    "cafe_id": "bigint",
    "candidate_cafe_id": "bigint",
    "harvest_request_id": "bigint",
    "work_friendly": "boolean",
}
NAME = r"[a-z_][a-z0-9_]*"


def _migration() -> str:
    path = one_file(MIGRATIONS, f"*_{MIGRATION_NAME}.sql")
    assert FILENAME_RE.match(path.name), f"{path.name} is not <14 digits>_<name>.sql"
    return path.read_text(encoding="utf-8")


def _load() -> str:
    return one_file(LOADS, LOAD_GLOB).read_text(encoding="utf-8")


def _compare() -> str:
    assert COMPARE_CHECK.is_file(), f"commit {COMPARE_CHECK.name} under supabase/checks/"
    return COMPARE_CHECK.read_text(encoding="utf-8")


def _create_body(code: str, table: str) -> str:
    m = re.search(rf"create table if not exists {table} \((.*?)\) ?(?:;|$)", code)
    assert m, f"the migration has no `create table if not exists {table} (...)`"
    return m.group(1)


# --- migration ---------------------------------------------------------------------------


def test_task476_spec_1_migration_creates_exactly_the_five_snapshot_tables() -> None:
    code = code_only(_migration())
    created = set(re.findall(rf"create table (?:if not exists )?({NAME})", code))
    assert created == set(SNAPSHOT_TABLES), f"created {sorted(created)}"
    assert all(f"create table if not exists {t}" in code for t in SNAPSHOT_TABLES), (
        "use `create table if not exists` so the migration is re-runnable"
    )


@pytest.mark.parametrize("table", SNAPSHOT_TABLES)
def test_task476_spec_1_snapshot_table_has_the_pinned_columns(table: str) -> None:
    body = _create_body(code_only(_migration()), table)
    for column in SNAPSHOT[table][1]:
        kind = TYPES.get(column, "text")
        assert re.search(rf"(?:^|[(,]) ?{column} {kind}\b", body), (
            f"{table} has no column `{column} {kind}` (the live type)"
        )


@pytest.mark.parametrize("table", SNAPSHOT_TABLES)
def test_task476_snapshot_table_is_service_only(table: str) -> None:
    code = code_only(_migration())
    assert re.search(rf"alter table {table} enable row level security", code), (
        f"{table}: enable row level security"
    )
    assert re.search(rf"revoke all on (?:table )?{table} from anon, authenticated", code), (
        f"{table}: revoke all from anon, authenticated"
    )


def test_task476_snapshot_migration_has_no_policy_no_grant_no_foreign_key() -> None:
    code = code_only(_migration())
    assert "create policy" not in code
    assert not re.search(r"\bgrant\b", code), "no grant: the tables are service only"
    # A live row may go after the snapshot (and a deleted cafe must not take its rows along).
    assert not re.search(r"\breferences\b", code), "snapshot tables take no foreign key"


def test_task476_snapshot_migration_writes_no_row_and_changes_no_live_table() -> None:
    code = code_only(_migration())
    for verb in (
        r"\binsert\b",
        r"\bupdate\b",
        r"\bdelete\b",
        r"\btruncate\b",
        r"\bdrop\b",
        r"\bcopy\b",
    ):
        assert not re.search(verb, code), f"the migration has {verb}: it only creates tables"
    altered = set(re.findall(rf"alter table (?:if exists )?(?:only )?({NAME})", code))
    assert altered <= set(SNAPSHOT_TABLES), f"alters live tables {sorted(altered)}"


# --- load --------------------------------------------------------------------------------


def _targets(code: str) -> set[str]:
    return set(re.findall(rf"\binsert into ({NAME})", code))


def _reads(code: str) -> set[str]:
    # Table names after from/join; not `is distinct from x`, qualified columns or functions.
    found = re.findall(rf"(?<!distinct )\b(?:from|join)(?: lateral)? ({NAME})\b(?! ?[.(])", code)
    return set(found) - {"select", "lateral", "values", "unnest"}


def test_task476_spec_1_load_inserts_into_exactly_the_five_snapshot_tables() -> None:
    assert _targets(code_only(_load())) == set(SNAPSHOT_TABLES)


def test_task476_spec_1_load_reads_only_the_five_live_tables_and_the_snapshot() -> None:
    reads = _reads(code_only(_load()))
    assert set(LIVE_SOURCES) <= reads, f"the load does not read {set(LIVE_SOURCES) - reads}"
    allowed = set(LIVE_SOURCES) | set(SNAPSHOT_TABLES)
    assert reads <= allowed, f"the load reads {sorted(reads - allowed)}"


@pytest.mark.parametrize(
    "word",
    [
        "update",
        "delete",
        "truncate",
        "drop",
        "alter",
        "create",
        "grant",
        "revoke",
        "copy",
        "merge",
        "do update",
        "set cafe_id",
    ],
)
def test_task476_spec_1_load_has_no_write_but_the_snapshot_inserts(word: str) -> None:
    code = code_only(_load())
    assert not re.search(rf"\b{word}\b", code), f"the snapshot load contains `{word}`"


def test_task476_spec_1_load_is_one_transaction() -> None:
    text = _load()
    assert not re.search(r"\$[A-Za-z_]*\$", code_only_keep_dollars(text)), (
        "no dollar-quoted block: the loads sweep of task 471 cannot read one"
    )
    stmts = [code_only(s).strip() for s in split_sql(text)]
    assert re.fullmatch(r"(begin|start transaction)( transaction| work)?", stmts[0]), (
        f"the load starts with {stmts[0][:40]!r}, not begin"
    )
    assert re.fullmatch(r"commit( transaction| work)?", stmts[-1]), "the load ends without commit"
    middle = stmts[1:-1]
    assert middle, "nothing between begin and commit"
    for s in middle:
        assert not re.match(r"(begin|start|commit|end|rollback|savepoint|release|do)\b", s), (
            f"a transaction boundary or block inside the load: {s[:40]!r}"
        )


def code_only_keep_dollars(sql: str) -> str:
    """Without comments and single-quoted literals, dollar quotes kept."""
    text = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    text = re.sub(r"--[^\n]*", " ", text)
    return re.sub(r"'(?:[^']|'')*'", "''", text)


def test_task476_spec_1_load_computes_its_rows_from_the_tables() -> None:
    code = code_only(_load())
    assert not re.search(r"\bvalues\s*\(", code), "no pasted rows: select from the live tables"
    for count in ("4648", "5703", "4868", "30508", "1067", "10316", "1994"):
        assert count not in re.sub(r"\D+", " ", code).split(), f"hard-coded count {count}"


# --- comparison --------------------------------------------------------------------------


def test_task476_spec_3_compare_check_is_read_only() -> None:
    assert write_problems(_compare()) == []


def test_task476_spec_3_compare_check_reads_snapshot_and_live_only() -> None:
    code = code_only(_compare())
    reads = _reads(code)
    # CTE names are fine; drop those defined in the file.
    ctes = set(re.findall(rf"\b({NAME}) as (?:materialized |not materialized )?\(", code))
    tables = reads - ctes
    allowed = set(LIVE_SOURCES) | set(SNAPSHOT_TABLES)
    assert tables <= allowed, f"the comparison reads {sorted(tables - allowed)}"
    assert set(SNAPSHOT_TABLES) <= tables, f"it never reads {set(SNAPSHOT_TABLES) - tables}"
    assert set(LIVE_SOURCES) <= tables, f"it never reads {set(LIVE_SOURCES) - tables}"


def test_task476_spec_3_compare_check_has_no_do_block() -> None:
    code = code_only(_compare())
    assert not re.search(r"(^|; )do\b", code), "the check is plain selects"
