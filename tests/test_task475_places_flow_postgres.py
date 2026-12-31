"""Task 475 on a real Postgres: refresh, build and publish keep the old flow's guarantees.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.

Before task 475 the refresh steps wrote the live tables themselves, and tasks 28, 43, 78 and 79
tested what a repeated or half-failed run leaves there. The same is asked here of the steps
that took over: ``overture_refresh`` and ``osm_refresh`` (task 470's client, whose requests run
as the SQL PostgREST sends), then ``places_build`` and ``places_publish`` on the committed
schema and function.

Live rows at the start: the 38 recorded East Village cafes and Tompkins with their DOHMH
source rows, plus ``RELINK_SEED``, three unlinked Overture rows without a review.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

import pytest

from pipeline.places.writer import HEAL_RULE
from tests.osm_support import fixture_bytes
from tests.places_build_step_support import Response, east_village_dohmh
from tests.refresh_harness import RELINK_SEED, recorded_places, use_recorded_places
from tests.task470_support import Postgres
from tests.task475_support import (
    OSM,
    OVERTURE,
    SOURCES,
    TOMPKINS,
    TOMPKINS_ID,
    dohmh_inputs,
    osm_elements,
    refresh,
    serve,
    valid,
)
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    _scalar,
    built,
    migrated,
)
from tests.test_task467_migration_file import LIVE_TABLES
from tests.test_task473_places_publish_postgres import (  # noqa: F401 - fixtures
    _apply,
    _Query,
    _Rpc,
    empty,
    insert,
)

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

Row = dict[str, Any]


class _WriteQuery(_Query):
    """``_Query`` with the insert and the filtered delete ``places_build`` uses."""

    verb = "select"
    rows: Iterable[Row] = ()

    def insert(self, rows: list[Row], **_: Any) -> _WriteQuery:
        self.verb, self.rows = "insert", rows
        return self

    def delete(self, **_: Any) -> _WriteQuery:
        self.verb = "delete"
        return self

    def execute(self) -> Response:
        if self.verb == "select":
            return super().execute()
        if self.verb == "insert":
            insert(self.client.conn, self.table, json.loads(json.dumps(list(self.rows))))
        else:
            assert self.where, "a delete needs a filter"
            self.client.conn.execute(f"delete from {self.table}{self.where}", self.params)
        return Response([])


class _Client:
    def __init__(self, conn: Any) -> None:
        self.conn, self.cap = conn, 1000

    def table(self, name: str) -> _WriteQuery:
        assert name not in LIVE_TABLES, f"only the SQL function touches {name}"
        client: Any = self
        return _WriteQuery(client, name)

    def rpc(self, name: str, params: Row) -> _Rpc:
        return _Rpc(self.conn, name, params)


@pytest.fixture(autouse=True)
def _inputs(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("PLACES_BUILD_DRY_RUN", "PLACES_PUBLISH_DRY_RUN", "OVERTURE_RELEASE"):
        monkeypatch.delenv(name, raising=False)
    use_recorded_places(monkeypatch)
    serve(monkeypatch, [(200, fixture_bytes())])


@pytest.fixture()
def db(empty: Any, migrated: tuple[Any, str]) -> Any:  # noqa: F811
    conn = empty
    _apply(conn, migrated[1], "cafe_match_holds")
    east_village = east_village_dohmh()
    live = [cafe for _, cafe in east_village]
    live.append({"id": TOMPKINS_ID, "name": TOMPKINS["dba"], "borough": "Manhattan"})
    raws = [raw for raw, _ in east_village] + [TOMPKINS]
    insert(
        conn,
        "cafes",
        [{**c, "source": "dohmh", "camis": r["camis"]} for c, r in zip(live, raws, strict=True)],
    )
    insert(
        conn,
        "cafe_sources",
        [
            {
                "source": "dohmh",
                "source_id": r["camis"],
                "cafe_id": c["id"],
                "name": c["name"],
                "raw": r,
            }
            for c, r in zip(live, raws, strict=True)
        ],
    )
    insert(
        conn,
        "cafe_sources",
        [{"source": "overture", "source_id": k, "name": n, "raw": {}} for k, n in RELINK_SEED],
    )
    for table, rows in dohmh_inputs().items():
        insert(conn, table, rows)
    return conn


def _step(conn: Any, name: str) -> Any:
    from pipeline.settings import Settings
    from pipeline.steps import STEPS, StepContext, discover_steps

    discover_steps()
    client: Any = _Client(conn)
    settings = Settings(supabase_url="https://example.supabase.co", supabase_service_key="k")
    result = STEPS[name](StepContext(settings=settings, client=client))
    assert result.ok, result.summary
    return result


def _flow(conn: Any) -> Any:
    """Both refreshes, the build and the publish; every step must be ok."""
    for source in SOURCES:
        refresh(Postgres(conn), source)
    _step(conn, "places_build")
    return _step(conn, "places_publish")


def _rows(conn: Any, table: str) -> dict[int, Row]:
    return dict(conn.execute(f"select id, to_jsonb(t) from {table} t").fetchall())


def _live(conn: Any) -> dict[str, dict[int, Row]]:
    return {table: _rows(conn, table) for table in LIVE_TABLES}


def _content(conn: Any, table: str) -> list[str]:
    """The rows of ``table`` without row ids, run ids and timestamps."""
    drop = {"id", "harvest_request_id", "created_at", "updated_at", "fetched_at"}
    rows = _rows(conn, table).values()
    return sorted(json.dumps({k: v for k, v in r.items() if k not in drop}) for r in rows)


def _everything_else(conn: Any) -> dict[str, list[Any]]:
    """Every row of every table a refresh has no business with, timestamps included."""
    own = {"harvest_requests", *(source.table for source in SOURCES)}
    names = conn.execute(
        "select table_name from information_schema.tables"
        " where table_schema = current_schema() and table_type = 'BASE TABLE'"
    ).fetchall()
    return {
        name: conn.execute(f"select to_jsonb(t) from {name} t order by 1").fetchall()
        for (name,) in names
        if name not in own
    }


def test_task475_criterion_2_a_refresh_changes_only_its_two_tables(db: Any) -> None:
    before = _everything_else(db)
    assert before["cafes"] and before["cafe_sources"]
    for source, records in ((OVERTURE, recorded_places()), (OSM, osm_elements())):
        refresh(Postgres(db), source)
        rows = db.execute(f"select source_id, name, raw from {source.table}").fetchall()
        want = valid(source, records)
        assert {k: (n, r) for k, n, r in rows} == {k: (c.name, c.raw) for k, c in want.items()}
    assert _everything_else(db) == before


def test_task475_criterion_3_first_seen_at_survives_a_second_run(db: Any) -> None:
    for source in SOURCES:
        refresh(Postgres(db), source)
        seen = f"select source_id, first_seen_at, last_seen_at from {source.table}"
        first = {k: (a, b) for k, a, b in db.execute(seen).fetchall()}
        refresh(Postgres(db), source)
        second = {k: (a, b) for k, a, b in db.execute(seen).fetchall()}
        assert first and {k: a for k, (a, _) in second.items()} == {
            k: a for k, (a, _) in first.items()
        }
        assert all(second[k][1] > first[k][1] for k in first)


def test_task475_one_flow_links_creates_and_reviews(db: Any) -> None:
    before = _live(db)
    _flow(db)
    after = _live(db)
    assert set(after["cafes"]) > set(before["cafes"]), "no new cafe"
    for cafe_id, cafe in before["cafes"].items():
        assert after["cafes"][cafe_id]["name"] == cafe["name"]
    links = {(r["source"], r["source_id"]): r["cafe_id"] for r in after["cafe_sources"].values()}
    assert links["osm", "node/123"] == TOMPKINS_ID
    # The unlinked rows of a failed run of the old flow now hold their new cafe.
    for source_id, name in RELINK_SEED:
        cafe_id = links["overture", source_id]
        assert cafe_id is not None and cafe_id not in before["cafes"]
        assert after["cafes"][cafe_id]["name"] == name
    reviews = after["cafe_match_reviews"].values()
    reviewed = {(r["source"], r["source_id"]) for r in reviews}
    assert reviewed == {k for k, cafe_id in links.items() if cafe_id is None}
    assert any(r["candidate_cafe_id"] in before["cafes"] for r in reviews)
    assert all(r["reasons"].get("rule") != HEAL_RULE for r in reviews)
    # Each new cafe names the source and the run of its values.
    requests = {r["id"]: r["provider"] for r in _rows(db, "harvest_requests").values()}
    fields = after["cafe_field_sources"].values()
    named = {r["cafe_id"] for r in fields if r["field"] == "name"}
    assert named >= set(after["cafes"]) - set(before["cafes"])
    providers = {OVERTURE.name: OVERTURE.provider, OSM.name: OSM.provider}
    for r in fields:
        if r["source"] in providers:
            assert requests[r["harvest_request_id"]] == providers[r["source"]]


def test_task475_a_second_flow_changes_no_live_row(db: Any) -> None:
    """No new cafe, no second review of a key and cafe, and a resolved review stays resolved."""
    _flow(db)
    db.execute(
        "update cafe_match_reviews set status = 'rejected'"
        " where id = (select min(id) from cafe_match_reviews)"
    )
    before = _live(db)
    result = _flow(db)
    assert _live(db) == before
    assert not any(n for c in result.data["counts"].values() for n in c.values())
    repeated = (
        "select count(*) from (select 1 from cafe_match_reviews"
        " group by source, source_id, candidate_cafe_id having count(*) > 1) r"
    )
    assert _scalar(db, repeated) == 0
    assert _scalar(db, "select count(*) from harvest_requests where provider = 'overture'") == 2


@pytest.mark.parametrize("table", ["cafe_field_sources", "cafe_match_reviews"])
@pytest.mark.parametrize("lost", ["all", "half"])
def test_task475_rows_lost_from_a_live_table_come_back(db: Any, table: str, lost: str) -> None:
    """What the heal passes of tasks 28 and 79 did, with the real candidates and values."""
    _flow(db)
    want = _content(db, table)
    assert want
    where = " where id % 2 = 0" if lost == "half" else ""
    db.execute(f"delete from {table}{where}")
    assert len(_content(db, table)) < len(want)
    _flow(db)
    assert _content(db, table) == want
