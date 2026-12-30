"""Acceptance tests for task 470 on a real Postgres: the ``dohmh_land`` upsert.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
Task 467's harness (committed migrations and live rows) with the sampled payload in
``_cafes_raw``. The step's requests run as the SQL PostgREST would send, so defaults,
column types, the foreign key and ``on conflict`` are the real ones.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from tests.task470_support import (
    LANDED,
    REQUESTS,
    FakeClient,
    Postgres,
    fetched_at,
    full_size,
    run_step,
    sample,
)
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    _scalar,
    built,
    migrated,
)
from tests.test_task467_places_build_tables_postgres import before, db  # noqa: F401 - fixtures

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]


def _stage(conn: Any, records: list[dict[str, Any]]) -> None:
    conn.execute("delete from _cafes_raw")
    conn.execute(
        "insert into _cafes_raw (payload, fetched_at) values (%s::jsonb, %s)",
        (json.dumps(records), fetched_at()),
    )


def _run_ok(conn: Any) -> None:
    result = run_step(FakeClient(Postgres(conn)))
    assert result.ok, result.summary


def _first_seen(conn: Any) -> dict[str, Any]:
    return dict(conn.execute("select source_id, first_seen_at from dohmh_places").fetchall())


def _others(conn: Any) -> dict[str, Any]:
    """The content of every table of the schema except the two the step writes."""
    names = [
        r[0]
        for r in conn.execute(
            "select table_name from information_schema.tables"
            " where table_schema = current_schema() and table_type = 'BASE TABLE'"
        ).fetchall()
    ]
    return {
        n: conn.execute(f"select to_jsonb(t) from {n} t order by to_jsonb(t)::text").fetchall()
        for n in names
        if n not in (LANDED, REQUESTS)
    }


def test_task470_criterion_1_postgres_lands_the_payload(db: tuple[Any, str]) -> None:  # noqa: F811
    conn, _ = db
    _stage(conn, sample())
    others = _others(conn)
    requests = _scalar(conn, "select count(*) from harvest_requests")
    _run_ok(conn)
    rows = conn.execute("select source_id, name, raw from dohmh_places").fetchall()
    assert sorted(rows) == sorted((r["camis"], r["dba"], r) for r in sample())
    assert _scalar(conn, "select count(*) from harvest_requests") == requests + 1
    assert (
        _scalar(
            conn,
            "select count(*) from dohmh_places p join harvest_requests h"
            " on h.id = p.harvest_request_id join _cafes_raw r on r.fetched_at = h.fetched_at"
            " where h.provider = 'dohmh'",
        )
        == 15
    )
    assert _others(conn) == others


def test_task470_criterion_2_postgres_second_run_keeps_first_seen_at(
    db: tuple[Any, str],  # noqa: F811
) -> None:
    conn, _ = db
    _stage(conn, full_size())
    _run_ok(conn)
    assert _scalar(conn, "select count(*) from dohmh_places") == 2209
    conn.execute(
        "update dohmh_places set first_seen_at = timestamptz '2026-12-01'"
        " + source_id::bigint % 1000 * interval '1 second'"
    )
    seen = _first_seen(conn)
    requests = _scalar(conn, "select count(*) from harvest_requests")

    _run_ok(conn)
    assert _first_seen(conn) == seen
    assert len(seen) == 2209
    assert _scalar(conn, "select count(*) from harvest_requests") <= requests + 1


def test_task470_criterion_2_postgres_a_place_not_in_the_payload_is_untouched(
    db: tuple[Any, str],  # noqa: F811
) -> None:
    conn, _ = db
    conn.execute(
        "insert into dohmh_places (source_id, name, raw, first_seen_at, last_seen_at)"
        " values ('49999999', 'CLOSED CAFE', '{}', '2026-12-01', '2026-12-01')"
    )
    row = "select to_jsonb(p) from dohmh_places p where source_id = '49999999'"
    before_run = _scalar(conn, row)
    _stage(conn, sample())
    _run_ok(conn)
    assert _scalar(conn, row) == before_run
