"""Shared fakes for the landing steps (task 470 ``dohmh_land``; task 475 the two refreshes).

Not a test module. ``FakeClient`` is a strict stand-in for the part of ``supabase.Client``
a step uses (``table(name).select/insert/upsert(...).execute()``). It logs every request and
hands it to a backend:

- ``Memory``: rows in dicts, with the real columns, not-null columns, unique keys, foreign
  key and defaults of the tables the step may use: ``harvest_requests``, its landing table
  (``landed=``) and, for ``dohmh_land``, ``_cafes_raw``. Any other table is refused.
- ``Postgres``: the same request as SQL, built as PostgREST builds it
  (``jsonb_populate_recordset`` and ``on conflict ... do update set <sent columns>``), for
  the local Postgres tests. Any table of the schema can be reached there, so a stray write
  shows up as a changed row.

As live: ``_cafes_raw`` has no ``id`` column (ordering or selecting by one fails), a bulk
write sends the union of its rows' keys, one upsert naming a key twice fails, and a write
with ``returning=minimal`` or a skipped duplicate returns no row.
"""

from __future__ import annotations

import copy
import importlib
import json
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pipeline.settings import Settings

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "task470" / "cafes_raw_sample.json"
STEP = "dohmh_land"
SERVICE_KEY = "task470-service-key"
RAW, LANDED, REQUESTS = "_cafes_raw", "dohmh_places", "harvest_requests"
LANDINGS = (LANDED, "overture_places", "osm_places")  # one shape, one step each
MAX_ROWS = 1000

# table -> columns; the first is the primary key where there is one.
COLUMNS: dict[str, tuple[str, ...]] = {
    RAW: ("payload", "fetched_at"),
    **dict.fromkeys(
        LANDINGS,
        ("source_id", "name", "raw", "harvest_request_id", "first_seen_at", "last_seen_at"),
    ),
    REQUESTS: (
        "id",
        "provider",
        "capability",
        "query_or_params",
        "external_request_id",
        "fetched_at",
        "credits",
        "factory_task_id",
        "factory_run_id",
        "notes",
        "request_key",
        "created_at",
    ),
}
NOT_NULL = {
    **dict.fromkeys(LANDINGS, ("source_id", "name", "raw", "first_seen_at", "last_seen_at")),
    REQUESTS: ("provider", "query_or_params", "created_at"),
}
UNIQUE = {**dict.fromkeys(LANDINGS, ("source_id",)), REQUESTS: ("id", "request_key")}
PRIMARY = {**dict.fromkeys(LANDINGS, "source_id"), REQUESTS: "id"}

# The harvest_requests row of the seed load, as live (id 113 there).
SEED_REQUEST: dict[str, Any] = {
    "provider": "dohmh",
    "capability": "NYC Open Data DOHMH restaurant inspections (coffee/tea seed)",
    "query_or_params": {"rows": 2209, "staged_in": "_cafes_raw"},
    "fetched_at": "2026-11-27T00:37:49.352354+00:00",
    "request_key": "dohmh:cafes_seed:2026-11-27",
}


class ApiError(Exception):
    """A refused request. Its text stands for a response body and must never leak."""


def sample() -> list[dict[str, Any]]:
    """The fixture's records (a fresh copy)."""
    records = json.loads(FIXTURE.read_text(encoding="utf-8"))["payload"]
    assert isinstance(records, list)
    return records


def fetched_at() -> str:
    return str(json.loads(FIXTURE.read_text(encoding="utf-8"))["fetched_at"])


def full_size(count: int = 2209) -> list[dict[str, Any]]:
    """``count`` records with distinct camis, cycling through the sample's shapes."""
    base = sample()
    return [{**base[i % len(base)], "camis": str(60_000_000 + i)} for i in range(count)]


@dataclass(frozen=True)
class Call:
    table: str
    method: str
    rows: tuple[dict[str, Any], ...] = ()
    on_conflict: str = ""
    ignore_duplicates: bool = False
    minimal: bool = False
    default_to_null: bool = True
    columns: str = "*"
    order: tuple[tuple[str, bool], ...] = ()
    first: int = 0
    size: int = MAX_ROWS


@dataclass
class Response:
    data: Any
    count: int | None = None


Backend = Callable[[Call], list[dict[str, Any]]]
FailRule = Callable[[Call], bool]


class Query:
    def __init__(self, client: FakeClient, table: str) -> None:
        self._client = client
        self._args: dict[str, Any] = {"table": table, "method": ""}
        self._single = ""

    def select(self, *columns: str) -> Query:
        self._args |= {"method": "select", "columns": ",".join(columns) or "*"}
        return self

    def _write(self, method: str, rows: Any, returning: Any, default_to_null: bool) -> Query:
        listed = [rows] if isinstance(rows, Mapping) else list(rows)
        self._args |= {
            "method": method,
            # The real client sends strict JSON: NaN or a datetime fails here too.
            "rows": tuple(json.loads(json.dumps(listed, allow_nan=False))),
            "minimal": str(getattr(returning, "value", returning)) == "minimal",
            "default_to_null": default_to_null,
        }
        return self

    def insert(
        self, json: Any, *, returning: Any = "representation", default_to_null: bool = True
    ) -> Query:
        return self._write("insert", json, returning, default_to_null)

    def upsert(
        self,
        json: Any,
        *,
        returning: Any = "representation",
        ignore_duplicates: bool = False,
        on_conflict: str = "",
        default_to_null: bool = True,
    ) -> Query:
        self._args |= {"ignore_duplicates": ignore_duplicates, "on_conflict": on_conflict}
        return self._write("upsert", json, returning, default_to_null)

    def order(self, column: str, *, desc: bool = False, **_: Any) -> Query:
        self._args["order"] = (*self._args.get("order", ()), (column, desc))
        return self

    def limit(self, size: int) -> Query:
        self._args["size"] = min(size, MAX_ROWS)
        return self

    def range(self, start: int, end: int) -> Query:
        self._args |= {"first": start, "size": min(end - start + 1, MAX_ROWS)}
        return self

    def single(self) -> Query:
        self._single = "one"
        return self

    def maybe_single(self) -> Query:
        self._single = "maybe"
        return self

    def execute(self) -> Response | None:
        rows = self._client.request(Call(**self._args))
        if not self._single:
            return Response(rows)
        if len(rows) == 1:
            return Response(rows[0])
        if self._single == "maybe" and not rows:
            return None  # as postgrest-py
        raise ApiError(f"{len(rows)} rows where one was asked for")


@dataclass
class FakeClient:
    backend: Backend
    fail: FailRule = lambda _: False
    calls: list[Call] = field(default_factory=list)
    refused: list[str] = field(default_factory=list)

    def table(self, name: str) -> Query:
        return Query(self, name)

    from_ = table

    def rpc(self, name: str, *_: Any, **__: Any) -> Any:
        self.refused.append(f"rpc {name}")
        raise ApiError("no rpc belongs to this step")

    def request(self, call: Call) -> list[dict[str, Any]]:
        self.calls.append(call)
        if self.fail(call):
            raise ApiError(f"SECRET-BODY {SERVICE_KEY}")
        return self.backend(call)

    def touched(self) -> tuple[set[str], set[str]]:
        """(tables read, tables written) by every request so far."""
        reads = {c.table for c in self.calls if c.method == "select"}
        return reads, {c.table for c in self.calls if c.method != "select"}


def _sent_columns(call: Call) -> list[str]:
    return list(dict.fromkeys(key for row in call.rows for key in row))


class Memory:
    """The step's own tables in memory, with their constraints."""

    def __init__(
        self, payload: Any = None, fetched: str | None = None, *, landed: str = LANDED
    ) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {landed: [], REQUESTS: []}
        if landed == LANDED:
            self.tables[RAW] = []
        if payload is not None:
            row = {"payload": copy.deepcopy(payload), "fetched_at": fetched or fetched_at()}
            self.tables[RAW].append(row)
        self._next_id = 114

    def seed_request(self) -> dict[str, Any]:
        row = dict.fromkeys(COLUMNS[REQUESTS]) | copy.deepcopy(SEED_REQUEST)
        row |= {"id": 113, "created_at": "2026-12-03T00:00:00+00:00"}
        self.tables[REQUESTS].append(row)
        return copy.deepcopy(row)

    def __call__(self, call: Call) -> list[dict[str, Any]]:
        if call.table not in self.tables:
            raise ApiError(f"table {call.table} is not this step's")
        return copy.deepcopy(self._select(call) if call.method == "select" else self._write(call))

    def _check_columns(self, table: str, names: Sequence[str]) -> None:
        for name in names:
            if name not in COLUMNS[table]:
                raise ApiError(f"column {table}.{name} does not exist")

    def _select(self, call: Call) -> list[dict[str, Any]]:
        names = [c.strip() for c in call.columns.split(",")]
        wanted = list(COLUMNS[call.table]) if names == ["*"] else names
        self._check_columns(call.table, [*wanted, *(c for c, _ in call.order)])
        rows = list(self.tables[call.table])
        for column, desc in reversed(call.order):
            rows.sort(key=lambda r: str(r[column]), reverse=desc)
        return [{c: r[c] for c in wanted} for r in rows[call.first : call.first + call.size]]

    def _write(self, call: Call) -> list[dict[str, Any]]:
        table, sent = call.table, _sent_columns(call)
        if table == RAW:
            raise ApiError("the raw payload is read only")
        self._check_columns(table, sent)
        if table == REQUESTS and "id" in sent:
            raise ApiError("cannot insert a non-DEFAULT value into column id")
        conflict = call.on_conflict or PRIMARY[table]
        if call.method == "upsert" and conflict not in UNIQUE[table]:
            raise ApiError(f"no unique constraint on {conflict}")
        rows = copy.deepcopy(self.tables[table])  # one request is one transaction
        written: list[dict[str, Any]] = []
        seen: set[Any] = set()
        for record in call.rows:
            values = {c: record.get(c) for c in sent if call.default_to_null or c in record}
            key = values.get(conflict)
            old = next((r for r in rows if key is not None and r[conflict] == key), None)
            if call.method == "upsert" and old is not None:
                if call.ignore_duplicates:
                    continue
                if key in seen:
                    raise ApiError("ON CONFLICT DO UPDATE cannot affect row a second time")
                old |= values
                row = old
            else:
                row = self._defaults(table) | values
                rows.append(row)
            seen.add(key)
            self._check_row(table, row, rows)
            written.append(row)
        self.tables[table] = rows
        return [] if call.minimal else written

    def _defaults(self, table: str) -> dict[str, Any]:
        row: dict[str, Any] = dict.fromkeys(COLUMNS[table])
        now = datetime.now(UTC).isoformat()
        if table in LANDINGS:
            return row | {"first_seen_at": now, "last_seen_at": now}
        self._next_id += 1
        return row | {"id": self._next_id, "query_or_params": {}, "created_at": now}

    def _check_row(self, table: str, row: dict[str, Any], rows: list[dict[str, Any]]) -> None:
        for column in NOT_NULL[table]:
            if row[column] is None:
                raise ApiError(f"null value in column {column}")
        for column in UNIQUE[table]:
            if row[column] is not None and sum(r[column] == row[column] for r in rows) > 1:
                raise ApiError(f"duplicate key {column}")
        request_id = row.get("harvest_request_id")
        if request_id is not None and all(r["id"] != request_id for r in self.tables[REQUESTS]):
            raise ApiError("harvest_request_id is not a harvest request")


class Postgres:
    """The same requests on a real connection whose search_path is the test schema."""

    def __init__(self, conn: Any) -> None:
        self.conn = conn
        self.psycopg = importlib.import_module("psycopg")

    def __call__(self, call: Call) -> list[dict[str, Any]]:
        try:
            rows = self.conn.execute(*self._sql(call)).fetchall()
        except self.psycopg.Error as exc:
            raise ApiError(str(exc)) from exc
        return [] if call.minimal else [r[0] for r in rows]

    def _sql(self, call: Call) -> tuple[str, list[Any]]:
        if call.method == "select":
            order = ", ".join(f'"{c}"{" desc" if desc else ""}' for c, desc in call.order)
            order = f" order by {order}" if order else ""
            return (
                f"select to_jsonb(t) from (select {call.columns} from {call.table}{order}"
                f" limit {call.size} offset {call.first}) t",
                [],
            )
        sent = _sent_columns(call)
        names = ", ".join(f'"{c}"' for c in sent)
        sql = (
            f"insert into {call.table} as t ({names}) select {names}"
            f" from jsonb_populate_recordset(null::{call.table}, %s::jsonb)"
        )
        if call.method == "upsert":
            sql += f" on conflict ({call.on_conflict or PRIMARY.get(call.table, 'id')}) do "
            updates = ", ".join(f'"{c}" = excluded."{c}"' for c in sent)
            sql += "nothing" if call.ignore_duplicates else f"update set {updates}"
        return sql + " returning to_jsonb(t)", [json.dumps(call.rows)]


def run_step(client: FakeClient, step: str = STEP) -> Any:
    """Run the registered step; its result must be a JSON-serialisable ``StepResult``."""
    from pipeline.steps import STEPS, StepContext, StepResult, discover_steps

    discover_steps()
    assert step in STEPS, f"step {step!r} is not registered"
    settings = Settings(
        supabase_url="https://example.supabase.co", supabase_service_key=SERVICE_KEY
    )
    fake: Any = client
    result = STEPS[step](StepContext(settings=settings, client=fake))
    assert isinstance(result, StepResult)
    text = result.summary + json.dumps(result.data)
    assert "SECRET-BODY" not in text and SERVICE_KEY not in text
    return result


def from_dohmh(record: Any) -> Any:
    """``pipeline.places.dohmh.from_dohmh``, looked up per call so each test fails alone."""
    return importlib.import_module("pipeline.places.dohmh").from_dohmh(record)
