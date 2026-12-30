"""Acceptance tests for task 511 on a real Postgres: the ``cafe_match_holds`` migration.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase. The
harness is task 467's: ``before`` is the live state with rows in the four live tables, and
``built`` a state where a new table gives the client roles ALL, so only this migration's own
``revoke`` can keep them out. Rows are real held keys (``tests/fixtures/task511/README.md``).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    _as,
    _in_schema,
    _one,
    _scalar,
    _stand_ins,
    built,
    migrated,
)
from tests.test_task467_places_build_tables_postgres import (  # noqa: F401 - fixtures
    CHECK,
    CLIENT_ROLES,
    DENIED,
    NOT_NULL,
    PRIVILEGES,
    UNIQUE,
    _count,
    _insert,
    _live_state,
    _refused,
    before,
)
from tests.test_task511_migration_file import COLUMNS, MIGRATION_NAME, TABLE

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

SAMPLE = Path(__file__).resolve().parent / "fixtures/task511/held_reviews_live_2026-12-30.json"
LIVE: list[dict[str, Any]] = json.loads(SAMPLE.read_text(encoding="utf-8"))["holds"]
# jsonb_array_length of something that is no array, should the check reach it.
NOT_AN_ARRAY = "22023"


def _migration(schema: str) -> str:
    text = (MIGRATIONS / _one(MIGRATION_NAME)).read_text(encoding="utf-8")
    return _stand_ins(_in_schema(text, schema))


@pytest.fixture()
def db(before: tuple[Any, str]) -> tuple[Any, str]:  # noqa: F811
    conn, schema = before
    conn.execute(_migration(schema))
    return before


def _hold(n: int = 0, **over: Any) -> dict[str, Any]:
    row = {"source": "overture", **LIVE[n]}
    return {**row, "held_by": "task 474", **over}


def test_task511_criterion_7_columns_types_and_defaults(db: tuple[Any, str]) -> None:
    conn, _ = db
    rows = conn.execute(
        "select column_name, data_type from information_schema.columns"
        " where table_schema = current_schema() and table_name = %s",
        (TABLE,),
    ).fetchall()
    assert dict(rows) == COLUMNS
    row = _hold()
    del row["held_by"]
    _insert(conn, TABLE, row)
    recent = "held_by is null and held_at > now() - interval '1 hour'"
    assert _scalar(conn, f"select {recent} from {TABLE}") is True


def test_task511_criterion_7_one_row_per_key(db: tuple[Any, str]) -> None:
    conn, _ = db
    _insert(conn, TABLE, _hold())
    assert _refused(conn, TABLE, _hold()) == UNIQUE
    assert _refused(conn, TABLE, _hold(reviews=LIVE[1]["reviews"], held_by=None)) == UNIQUE
    # The same id text in another source is another key; a key is compared exactly.
    assert _refused(conn, TABLE, _hold(source="osm")) is None
    assert _refused(conn, TABLE, _hold(source_id=LIVE[0]["source_id"] + " ")) is None
    assert _count(conn, TABLE) == 3


@pytest.mark.parametrize("source", ["dohmh", "", " ", "Overture", "OSM", "osm ", "places"])
def test_task511_criterion_7_other_sources_are_refused(db: tuple[Any, str], source: str) -> None:
    assert _refused(db[0], TABLE, _hold(source=source)) == CHECK


@pytest.mark.parametrize("reviews", ["[]", "{}", '{"0": {}}', '"[1]"', "1", "true", "null"])
def test_task511_criterion_7_reviews_must_be_a_non_empty_array(
    db: tuple[Any, str], reviews: str
) -> None:
    assert _refused(db[0], TABLE, _hold(reviews=reviews)) in (CHECK, NOT_AN_ARRAY)
    assert _count(db[0], TABLE) == 0


@pytest.mark.parametrize("column", ["source", "source_id", "record", "reviews"])
def test_task511_criterion_7_null_is_refused(db: tuple[Any, str], column: str) -> None:
    assert _refused(db[0], TABLE, _hold(0, **{column: None})) == NOT_NULL


def _client_access(conn: Any) -> list[str]:
    return [
        f"{role}:{priv}"
        for role in CLIENT_ROLES
        for priv in PRIVILEGES
        if _scalar(conn, "select has_table_privilege(%s, %s, %s)", (role, TABLE, priv))
    ]


def test_task511_criterion_7_clients_cannot_read_or_write(db: tuple[Any, str]) -> None:
    conn, _ = db
    _insert(conn, TABLE, _hold())
    for role in CLIENT_ROLES:
        assert _as(conn, role, f"select * from {TABLE}") == ("error", DENIED), role
        assert _as(conn, role, f"delete from {TABLE}") == ("error", DENIED), role
    assert _client_access(conn) == []
    rls = "select relrowsecurity from pg_class where oid = %s::regclass"
    assert _scalar(conn, rls, (TABLE,)) is True
    policies = "select count(*) from pg_policies where schemaname = current_schema()"
    assert _scalar(conn, f"{policies} and tablename = %s", (TABLE,)) == 0


def test_task511_criterion_7_the_migration_itself_revokes(
    built: tuple[Any, str],  # noqa: F811
) -> None:
    conn, schema = built
    conn.execute(_migration(schema))
    assert _client_access(conn) == []


def test_task511_criterion_7_service_role_can_read(db: tuple[Any, str]) -> None:
    conn, _ = db
    _insert(conn, TABLE, _hold())
    status, rows = _as(conn, "service_role", f"select source, source_id from {TABLE}")
    assert (status, rows) == ("ok", [("overture", LIVE[0]["source_id"])])


def test_task511_criterion_7_applying_changes_no_live_row_and_can_be_repeated(
    before: tuple[Any, str],  # noqa: F811
) -> None:
    conn, schema = before
    state = _live_state(conn)
    conn.execute(_migration(schema))
    assert _count(conn, TABLE) == 0
    assert _live_state(conn) == state
    _insert(conn, TABLE, _hold())
    conn.execute(_migration(schema))
    assert _count(conn, TABLE) == 1
    assert _live_state(conn) == state


def test_task511_sweep_real_held_keys_come_back_unchanged(db: tuple[Any, str]) -> None:
    conn, _ = db
    for n in range(len(LIVE)):
        _insert(conn, TABLE, _hold(n))
    rows = conn.execute(f"select source_id, record, reviews from {TABLE}").fetchall()
    assert {r[0]: r[1:] for r in rows} == {
        h["source_id"]: (h["record"], h["reviews"]) for h in LIVE
    }
