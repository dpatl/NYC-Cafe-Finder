"""Task 206: ``docs/profiles/criteria_queries.sql`` runs on the task 54 harness schema with
tasks 204 and 205 applied, inside a read-only transaction, and changes nothing.

The queries are written for the live database (unqualified names or ``public.``); here
``public.`` is pointed at the throwaway schema and the file's own ``begin`` / ``rollback``
/ ``commit`` are dropped so each criterion's section runs inside this test's
``begin transaction read only ... rollback``. A write of any kind therefore errors.

Only product tables exist in the harness (``cafes``, ``documents``, ``cafe_mentions``,
``cafe_profiles`` ...); the criteria queries must not need ``factory_*`` tables or
``trace_cafe``.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
Seeded ids start at 862001.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Iterator
from typing import Any

import pytest

from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task205_work_friendly_postgres import (
    _build,
    _cafe,
    _connect,
    _lf,
    _mention,
    _refresh,
    _snapshot,
)
from tests.test_task206_criteria_queries import DONE_CRITERIA, QUERIES, sections, statements

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

YES, SEED_KEPT, NO, POLICY, UNLINKED_DOC = 862001, 862002, 862003, 862004, 862005
_TXN = re.compile(r"^\s*(begin|start\s+transaction|rollback|abort|commit|end)\b", re.I)


@pytest.fixture()
def db() -> Iterator[tuple[Any, str]]:
    conn = _connect()
    schema = f"t206_{uuid.uuid4().hex[:12]}"
    try:
        _build(conn, schema)
        _seed(conn)
        yield conn, schema
    finally:
        conn.execute("reset role")
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


def _seed(conn: Any) -> None:
    """A small world covering each criterion, then the refresh the live run did."""
    _lf(conn, 862001, YES, "yes")
    _lf(conn, 862002, YES, "yes")
    _cafe(conn, SEED_KEPT, seed=True)
    _mention(conn, 862003, SEED_KEPT, {"wifi": "yes"})
    _lf(conn, 862004, NO, "no")
    _mention(conn, 862005, POLICY, {"laptop_policy": "no_laptops"})
    _cafe(conn, 862006, seed=True)  # seed-true, no mentions: never touched
    _lf(conn, 862007, None, "yes")  # unlinked mention
    _refresh(conn)
    _refresh(conn)


def _section_statements(schema: str, n: int) -> list[str]:
    text = QUERIES.read_text(encoding="utf-8")
    secs = sections(text)
    assert ("done", n) in secs
    out = []
    for stmt in _raw_statements(secs[("done", n)]):
        if _TXN.match(stmt):
            continue
        out.append(re.sub(r"\bpublic\.", f"{schema}.", stmt, flags=re.I))
    assert out
    return out


def _raw_statements(sql: str) -> list[str]:
    """Split on ``;`` like the checker, but keep literal text for execution."""
    parts: list[str] = []
    buf: list[str] = []
    i, n, quote = 0, len(sql), False
    while i < n:
        ch = sql[i]
        if not quote and sql.startswith("--", i):
            j = sql.find("\n", i)
            i = n if j < 0 else j
            continue
        if not quote and sql.startswith("/*", i):
            i = sql.find("*/", i) + 2
            continue
        if ch == "'":
            quote = not quote
        if ch == ";" and not quote:
            parts.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
        i += 1
    parts.append("".join(buf).strip())
    kept = [p for p in parts if p]
    assert len(kept) == len(statements(sql))
    return kept


def _run_section(conn: Any, schema: str, n: int) -> list[list[Any]]:
    results: list[list[Any]] = []
    conn.execute("begin transaction read only")
    try:
        conn.execute(f"set local search_path to {schema}")
        for stmt in _section_statements(schema, n):
            cur = conn.execute(stmt)
            if cur.description is not None:
                results.append(cur.fetchall())
    finally:
        conn.execute("rollback")
        conn.execute("reset role")
        conn.execute(f"set search_path to {schema}")
    return results


@pytest.mark.parametrize("n", DONE_CRITERIA)
def test_task206_done_criterion_query_runs_read_only_on_harness(
    db: tuple[Any, str], n: int
) -> None:
    conn, schema = db
    before = _snapshot(conn)
    results = _run_section(conn, schema, n)
    assert results, f"done criterion {n} returned no result set"
    assert _snapshot(conn) == before


@pytest.mark.parametrize("n", DONE_CRITERIA)
def test_task206_done_criterion_query_is_repeatable(db: tuple[Any, str], n: int) -> None:
    conn, schema = db
    assert _run_section(conn, schema, n) == _run_section(conn, schema, n)


def test_task206_all_criteria_queries_leave_data_unchanged(db: tuple[Any, str]) -> None:
    conn, schema = db
    before = _snapshot(conn)
    for n in DONE_CRITERIA:
        _run_section(conn, schema, n)
    assert _snapshot(conn) == before
    assert _refresh(conn)["inserted"] == 0
