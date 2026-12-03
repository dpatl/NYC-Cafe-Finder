"""Shared fixtures for the task 28 tests (Overture parquet refresh step).

Not a test module (no ``test_`` prefix). Holds:

- ``write_places_parquet``: writes a tiny Overture places parquet file with DuckDB,
  in the pre-September-2026 schema (``categories``) or the later one
  (``basic_category`` + ``taxonomy``). DuckDB is imported at call time (it is the
  dependency task 28 adds), so a missing module fails each test clearly.
- ``offline_duckdb``: patches ``duckdb.connect`` so every connection made in a test
  can neither auto-install nor auto-load extensions (no ``httpfs``, no S3) and any
  explicit ``INSTALL`` points at an unreachable local repository.
- ``FakeDB``: a stateful, hand-written fake of the part of ``supabase.Client`` a
  writer uses (``table(name).select/insert/upsert/update`` + filters + ``execute``).
  It keeps rows per table, enforces the real unique keys and foreign keys (a write
  that breaks one is undone and raises), rejects payloads that are not strict JSON,
  records every call in order and can be told to fail chosen calls.

No network, no database.
"""

from __future__ import annotations

import copy
import importlib
import json
import struct
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

# ---------------------------------------------------------------------------
# Parquet fixture
# ---------------------------------------------------------------------------

# Eight rows: five in-bbox cafe-like places (the expected ids), one coffee shop
# outside NYC (Boston), and two in-bbox places that are not cafes.
IN_BBOX_CAFE_IDS = frozenset(
    {"ov-abraco", "ov-brooklyn-cafe", "ov-queens-bakery", "ov-tea", "ov-boba"}
)
OUTSIDE_ID = "ov-boston-coffee"
NON_CAFE_IDS = frozenset({"ov-pizza", "ov-hardware"})

# Expected outcome of planning the fixture against an empty database: four new
# cafes and one bakery without a coffee role, which goes to review.
NEW_CAFE_IDS = frozenset({"ov-abraco", "ov-brooklyn-cafe", "ov-tea", "ov-boba"})
REVIEW_ID = "ov-queens-bakery"


@dataclass(frozen=True)
class Place:
    id: str
    name: str
    lat: float
    lon: float
    category: str
    alternates: tuple[str, ...]
    hierarchy: tuple[str, ...]
    postcode: str | None
    freeform: str | None
    confidence: float
    status: str
    phone: str | None = None
    website: str | None = None


PLACES: tuple[Place, ...] = (
    Place(
        "ov-abraco",
        "Abraco",
        40.7270,
        -73.9862,
        "coffee_shop",
        ("cafe",),
        ("food_and_drink", "beverage", "coffee_shop"),
        "10003",
        "81 E 7th St",
        0.95,
        "open",
        "+1 212-388-9731",
        "https://abraconyc.com/",
    ),
    Place(
        "ov-brooklyn-cafe",
        "Sunset Park Cafe",
        40.6450,
        -74.0120,
        "cafe",
        (),
        ("food_and_drink", "cafe"),
        "11220",
        "500 5th Ave",
        0.90,
        "open",
    ),
    Place(
        "ov-queens-bakery",
        "Astoria Bread Co",
        40.7640,
        -73.9230,
        "bakery",
        (),
        ("food_and_drink", "bakery"),
        "11103",
        "30-01 Steinway St",
        0.88,
        "open",
    ),
    Place(
        "ov-tea",
        "Harlem Tea Room",
        40.8110,
        -73.9460,
        "tea_room",
        (),
        ("food_and_drink", "tea_room"),
        "10027",
        "2 W 125th St",
        0.92,
        "open",
    ),
    Place(
        "ov-boba",
        "Flushing Boba",
        40.7590,
        -73.8300,
        "bubble_tea_shop",
        (),
        ("food_and_drink", "bubble_tea_shop"),
        "11354",
        "39-01 Main St",
        0.91,
        "open",
    ),
    Place(
        "ov-boston-coffee",
        "Boston Beans",
        42.3550,
        -71.0600,
        "coffee_shop",
        (),
        ("food_and_drink", "coffee_shop"),
        "02108",
        "1 Beacon St",
        0.97,
        "open",
    ),
    Place(
        "ov-pizza",
        "Village Pizza",
        40.7300,
        -73.9990,
        "pizza_restaurant",
        ("restaurant",),
        ("food_and_drink", "restaurant", "pizza_restaurant"),
        "10012",
        "1 Bleecker St",
        0.93,
        "open",
    ),
    Place(
        "ov-hardware",
        "Bushwick Hardware",
        40.6940,
        -73.9210,
        "hardware_store",
        (),
        ("retail", "hardware_store"),
        "11221",
        "1 Broadway",
        0.90,
        "open",
    ),
)

_COMMON_COLUMNS = {
    "id": "VARCHAR",
    "geometry": "BLOB",
    "bbox": "STRUCT(xmin FLOAT, xmax FLOAT, ymin FLOAT, ymax FLOAT)",
    "version": "INTEGER",
    "sources": (
        "STRUCT(property VARCHAR, dataset VARCHAR, record_id VARCHAR,"
        " update_time VARCHAR, confidence DOUBLE)[]"
    ),
    "names": (
        'STRUCT("primary" VARCHAR, common MAP(VARCHAR, VARCHAR),'
        " rules STRUCT(variant VARCHAR, language VARCHAR, value VARCHAR)[])"
    ),
    "confidence": "DOUBLE",
    "websites": "VARCHAR[]",
    "socials": "VARCHAR[]",
    "emails": "VARCHAR[]",
    "phones": "VARCHAR[]",
    "brand": 'STRUCT(wikidata VARCHAR, names STRUCT("primary" VARCHAR))',
    "addresses": (
        "STRUCT(freeform VARCHAR, locality VARCHAR, postcode VARCHAR,"
        " region VARCHAR, country VARCHAR)[]"
    ),
    "operating_status": "VARCHAR",
}
OLD_COLUMNS = {**_COMMON_COLUMNS, "categories": 'STRUCT("primary" VARCHAR, alternate VARCHAR[])'}
NEW_COLUMNS = {
    **_COMMON_COLUMNS,
    "basic_category": "VARCHAR",
    "taxonomy": 'STRUCT("primary" VARCHAR, hierarchy VARCHAR[], alternates VARCHAR[])',
}


def duckdb_module() -> Any:
    return importlib.import_module("duckdb")


def _wkb_point(lon: float, lat: float) -> bytes:
    """Little-endian WKB for POINT(lon lat), as Overture stores ``geometry``."""
    return struct.pack("<BIdd", 1, 1, lon, lat)


def _row(p: Place, schema: str) -> dict[str, Any]:
    row: dict[str, Any] = {
        "id": p.id,
        "bbox": {"xmin": p.lon, "xmax": p.lon, "ymin": p.lat, "ymax": p.lat},
        "version": 1,
        "sources": [
            {
                "property": "",
                "dataset": "meta",
                "record_id": p.id + "-src",
                "update_time": "2026-10-01T00:00:00Z",
                "confidence": p.confidence,
            }
        ],
        "names": {"primary": p.name, "common": None, "rules": None},
        "confidence": p.confidence,
        "websites": [p.website] if p.website else None,
        "socials": None,
        "emails": None,
        "phones": [p.phone] if p.phone else None,
        "brand": None,
        "addresses": [
            {
                "freeform": p.freeform,
                "locality": "New York" if p.postcode and p.postcode[0] == "1" else "Boston",
                "postcode": p.postcode,
                "region": "NY" if p.postcode and p.postcode[0] == "1" else "MA",
                "country": "US",
            }
        ],
        "operating_status": p.status,
    }
    if schema == "old":
        row["categories"] = {"primary": p.category, "alternate": list(p.alternates) or None}
    else:
        row["basic_category"] = p.category
        row["taxonomy"] = {
            "primary": p.category,
            "hierarchy": list(p.hierarchy),
            "alternates": list(p.alternates) or None,
        }
    return row


def write_places_parquet(
    directory: Path,
    schema: str = "old",
    places: Sequence[Place] = PLACES,
    filename: str = "part-00000.parquet",
) -> Path:
    """Write ``places`` as one Overture parquet file under ``directory``; return its path.

    ``schema`` is ``"old"`` (``categories``, before September 2026) or ``"new"``
    (``basic_category`` + ``taxonomy``).
    """
    if schema not in ("old", "new"):
        raise ValueError(schema)
    duckdb = duckdb_module()
    columns = OLD_COLUMNS if schema == "old" else NEW_COLUMNS
    directory.mkdir(parents=True, exist_ok=True)
    json_path = directory / (filename + ".json")
    out_path = directory / filename
    json_path.write_text(
        "\n".join(json.dumps({k: v for k, v in _row(p, schema).items()}) for p in places),
        encoding="utf-8",
    )
    con = duckdb.connect()
    try:
        spec = "{" + ", ".join(f"'{k}': '{v}'" for k, v in columns.items() if k != "geometry") + "}"
        con.execute(
            f"create table places as select * from read_json('{json_path}',"
            f" format='newline_delimited', columns={spec})"
        )
        con.execute("alter table places add column geometry BLOB")
        for p in places:
            con.execute(
                "update places set geometry = ? where id = ?", [_wkb_point(p.lon, p.lat), p.id]
            )
        ordered = ", ".join(columns)
        con.execute(
            f"copy (select {ordered} from places order by id) to '{out_path}' (format parquet)"
        )
    finally:
        con.close()
    json_path.unlink()
    return out_path


def offline_duckdb(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Make every ``duckdb.connect`` in the test unable to fetch or load extensions."""
    try:
        duckdb = duckdb_module()
    except ModuleNotFoundError:
        return  # the test itself fails on the missing dependency
    real_connect = duckdb.connect
    ext_dir = tmp_path / "_duckdb_extensions"
    ext_dir.mkdir(exist_ok=True)

    def _connect(*args: Any, **kwargs: Any) -> Any:
        con = real_connect(*args, **kwargs)
        con.execute("set autoinstall_known_extensions = false")
        con.execute("set autoload_known_extensions = false")
        con.execute("set custom_extension_repository = 'http://127.0.0.1:9/no-network'")
        con.execute(f"set extension_directory = '{ext_dir}'")
        return con

    monkeypatch.setattr(duckdb, "connect", _connect)


# ---------------------------------------------------------------------------
# Fake Supabase client
# ---------------------------------------------------------------------------

UNIQUE_KEYS: dict[str, tuple[str, ...]] = {
    "cafes": ("id",),
    "cafe_sources": ("source", "source_id"),
    # Real constraint is ``unique nulls not distinct``: None equals None here too.
    "cafe_match_reviews": ("source", "source_id", "candidate_cafe_id"),
    # Task 77 provenance tables (task 78: the refresh steps record their fetch there).
    "harvest_requests": ("request_key",),
    "cafe_field_sources": ("cafe_id", "field", "source"),
}
# ``id`` is ``generated always as identity`` in these tables: a client may not send it.
IDENTITY_ALWAYS = frozenset(
    {"cafe_sources", "cafe_match_reviews", "harvest_requests", "cafe_field_sources"}
)


MAX_ROWS_PER_RESPONSE = 1000


class FakeWriteError(Exception):
    """Raised by the fake to simulate a failed request (its text must never leak)."""


class FakeConflictError(Exception):
    """Raised like Postgres 23505 when an insert violates a unique key."""


class FakeForeignKeyError(Exception):
    """Raised like Postgres 23503 when a written row references a missing row."""


# The real foreign keys: (table, columns) -> (referenced table, columns). A key with a
# null column is not checked, as in Postgres.
FOREIGN_KEYS: tuple[tuple[str, tuple[str, ...], str, tuple[str, ...]], ...] = (
    ("cafe_sources", ("cafe_id",), "cafes", ("id",)),
    ("cafe_match_reviews", ("source", "source_id"), "cafe_sources", ("source", "source_id")),
    ("cafe_match_reviews", ("candidate_cafe_id",), "cafes", ("id",)),
    ("cafe_field_sources", ("cafe_id",), "cafes", ("id",)),
    ("cafe_field_sources", ("harvest_request_id",), "harvest_requests", ("id",)),
)


@dataclass
class FakeResponse:
    data: list[dict[str, Any]]
    count: int | None = None


@dataclass
class Call:
    """One executed request: ``method`` is select, insert, upsert or update."""

    table: str
    method: str
    rows: list[dict[str, Any]]
    kwargs: dict[str, Any]
    filters: list[tuple[str, str, Any]]

    def source_ids(self) -> set[str]:
        return {str(r["source_id"]) for r in self.rows if "source_id" in r}


FailRule = Callable[[Call], Exception | None]


@dataclass
class FakeQuery:
    db: FakeDB
    name: str
    method: str = "select"
    columns: str = "*"
    payload: list[dict[str, Any]] = field(default_factory=list)
    kwargs: dict[str, Any] = field(default_factory=dict)
    filters: list[tuple[str, str, Any]] = field(default_factory=list)
    start: int | None = None
    end: int | None = None
    max_rows: int | None = None

    # -- verbs ---------------------------------------------------------------
    def select(self, *columns: str, **kwargs: Any) -> FakeQuery:
        self.method = "select"
        self.columns = ",".join(columns) if columns else "*"
        self.kwargs = dict(kwargs)
        return self

    def _set_payload(self, method: str, json: Any, kwargs: dict[str, Any]) -> FakeQuery:
        self.method = method
        rows = [json] if isinstance(json, Mapping) else list(json)
        self.payload = [dict(r) for r in rows]
        self.kwargs = dict(kwargs)
        return self

    def insert(self, json: Any, **kwargs: Any) -> FakeQuery:
        return self._set_payload("insert", json, kwargs)

    def upsert(self, json: Any, **kwargs: Any) -> FakeQuery:
        return self._set_payload("upsert", json, kwargs)

    def update(self, json: Any, **kwargs: Any) -> FakeQuery:
        return self._set_payload("update", json, kwargs)

    def delete(self, **_: Any) -> FakeQuery:
        raise AssertionError(f"tests never expect a delete (table {self.name})")

    # -- filters and modifiers ----------------------------------------------
    def eq(self, column: str, value: Any) -> FakeQuery:
        self.filters.append(("eq", column, value))
        return self

    def neq(self, column: str, value: Any) -> FakeQuery:
        self.filters.append(("neq", column, value))
        return self

    def is_(self, column: str, value: Any) -> FakeQuery:
        self.filters.append(("is", column, value))
        return self

    def in_(self, column: str, values: Iterable[Any]) -> FakeQuery:
        self.filters.append(("in", column, list(values)))
        return self

    def order(self, *_: Any, **__: Any) -> FakeQuery:
        return self

    def range(self, start: int, end: int) -> FakeQuery:
        self.start, self.end = start, end
        return self

    def limit(self, size: int, **_: Any) -> FakeQuery:
        self.max_rows = size
        return self

    def _matches(self, row: Mapping[str, Any]) -> bool:
        for op, column, value in self.filters:
            got = row.get(column)
            if op == "eq" and got != value:
                return False
            if op == "neq" and got == value:
                return False
            if op == "is" and str(value).lower() in ("null", "none") and got is not None:
                return False
            if op == "in" and got not in value:
                return False
        return True

    def execute(self) -> FakeResponse:
        call = Call(
            self.name,
            self.method,
            copy.deepcopy(self.payload),
            dict(self.kwargs),
            list(self.filters),
        )
        self.db.calls.append(call)
        for rule in self.db.fail_rules:
            error = rule(call)
            if error is not None:
                raise error
        if self.method == "select":
            return self.db.do_select(self)
        # The real client JSON-encodes the body; anything not strict JSON fails there.
        json.dumps(self.payload, allow_nan=False)
        if self.method == "insert":
            return FakeResponse(self.db.do_insert(self.name, self.payload))
        if self.method == "upsert":
            return FakeResponse(self.db.do_upsert(self.name, self.payload, self.kwargs))
        if self.method == "update":
            return FakeResponse(self.db.do_update(self))
        raise AssertionError(f"unexpected method {self.method}")


@dataclass
class FakeDB:
    """In-memory tables behind a fake ``supabase.Client``."""

    tables: dict[str, list[dict[str, Any]]] = field(
        default_factory=lambda: {
            "cafes": [],
            "cafe_sources": [],
            "cafe_match_reviews": [],
            "harvest_requests": [],
            "cafe_field_sources": [],
        }
    )
    calls: list[Call] = field(default_factory=list)
    fail_rules: list[FailRule] = field(default_factory=list)
    next_ids: dict[str, int] = field(default_factory=dict)

    def table(self, name: str) -> FakeQuery:
        if name not in self.tables:
            raise AssertionError(f"unexpected table {name!r}")
        return FakeQuery(self, name)

    def from_(self, name: str) -> FakeQuery:
        return self.table(name)

    def rpc(self, *_: Any, **__: Any) -> Any:
        raise AssertionError("no RPC function exists for this step")

    # -- helpers --------------------------------------------------------------
    def _new_id(self, name: str) -> int:
        current = self.next_ids.get(name)
        if current is None:
            current = max((int(r["id"]) for r in self.tables[name] if "id" in r), default=0) + 1
        self.next_ids[name] = current + 1
        return current

    @staticmethod
    def _key(name: str, row: Mapping[str, Any], cols: Sequence[str]) -> tuple[Any, ...]:
        return tuple(row.get(c) for c in cols)

    def seed(self, name: str, rows: Iterable[Mapping[str, Any]]) -> None:
        for row in rows:
            self.tables[name].append(dict(row))

    def do_select(self, q: FakeQuery) -> FakeResponse:
        matching = [r for r in self.tables[q.name] if q._matches(r)]
        total = len(matching)
        if q.start is not None and q.end is not None:
            matching = matching[q.start : q.end + 1]
        if q.max_rows is not None:
            matching = matching[: q.max_rows]
        # PostgREST caps every response (Supabase default db-max-rows = 1000).
        matching = matching[:MAX_ROWS_PER_RESPONSE]
        if q.columns.strip() not in ("", "*"):
            cols = [c.strip() for c in q.columns.split(",") if c.strip()]
            matching = [{c: r.get(c) for c in cols} for r in matching]
        data = [] if q.kwargs.get("head") else copy.deepcopy(matching)
        count = total if q.kwargs.get("count") is not None else None
        return FakeResponse(data, count)

    def _check_identity(self, name: str, rows: Sequence[Mapping[str, Any]]) -> None:
        if name in IDENTITY_ALWAYS and any("id" in r for r in rows):
            raise FakeWriteError(f"cannot insert a non-DEFAULT value into column id of {name}")

    def _check_foreign_keys(self, name: str, written: Sequence[Mapping[str, Any]]) -> None:
        for table, cols, ref_table, ref_cols in FOREIGN_KEYS:
            if table != name:
                continue
            present = {tuple(r.get(c) for c in ref_cols) for r in self.tables[ref_table]}
            for row in written:
                key = tuple(row.get(c) for c in cols)
                if any(v is None for v in key):
                    continue
                if key not in present:
                    raise FakeForeignKeyError(f"{name}{cols} -> {ref_table}: {key} missing")

    def _atomic(self, name: str, write: Callable[[], list[dict[str, Any]]]) -> list[dict[str, Any]]:
        """Run ``write``; undo it and raise if a written row breaks a foreign key."""
        # Writes only replace top-level values (never mutate nested ones), so
        # shallow row copies are enough to undo them.
        saved = [dict(r) for r in self.tables[name]]
        saved_ids = dict(self.next_ids)
        written = write()
        try:
            self._check_foreign_keys(name, written)
        except FakeForeignKeyError:
            self.tables[name] = saved
            self.next_ids = saved_ids
            raise
        return written

    def do_insert(self, name: str, rows: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
        return self._atomic(name, lambda: self._do_insert(name, rows))

    def do_upsert(
        self, name: str, rows: Sequence[Mapping[str, Any]], kwargs: Mapping[str, Any]
    ) -> list[dict[str, Any]]:
        return self._atomic(name, lambda: self._do_upsert(name, rows, kwargs))

    def _do_insert(self, name: str, rows: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
        self._check_identity(name, rows)
        cols = UNIQUE_KEYS[name]
        existing = {self._key(name, r, cols) for r in self.tables[name]}
        if cols != ("id",):
            seen: set[tuple[Any, ...]] = set()
            for r in rows:
                k = self._key(name, r, cols)
                if k in existing or k in seen:
                    raise FakeConflictError(f"duplicate key value violates unique constraint {k}")
                seen.add(k)
        written = []
        for r in rows:
            row = dict(r)
            if "id" not in row:
                row["id"] = self._new_id(name)
            self.tables[name].append(row)
            written.append(copy.deepcopy(row))
        return written

    def _do_upsert(
        self, name: str, rows: Sequence[Mapping[str, Any]], kwargs: Mapping[str, Any]
    ) -> list[dict[str, Any]]:
        self._check_identity(name, rows)
        on_conflict = kwargs.get("on_conflict")
        cols = (
            tuple(c.strip() for c in str(on_conflict).split(","))
            if on_conflict
            else UNIQUE_KEYS[name]
        )
        ignore = bool(kwargs.get("ignore_duplicates"))
        written = []
        for r in rows:
            k = self._key(name, r, cols)
            hit = next((row for row in self.tables[name] if self._key(name, row, cols) == k), None)
            if hit is not None:
                if ignore:
                    continue
                hit.update(dict(r))
                written.append(copy.deepcopy(hit))
            else:
                row = dict(r)
                if "id" not in row:
                    row["id"] = self._new_id(name)
                self.tables[name].append(row)
                written.append(copy.deepcopy(row))
        return written

    def do_update(self, q: FakeQuery) -> list[dict[str, Any]]:
        values = q.payload[0] if q.payload else {}
        written = []
        for row in self.tables[q.name]:
            if q._matches(row):
                row.update(values)
                written.append(copy.deepcopy(row))
        return written

    # -- views for assertions ---------------------------------------------------
    def writes(self, table: str | None = None) -> list[Call]:
        return [
            c for c in self.calls if c.method != "select" and (table is None or c.table == table)
        ]

    def rows(self, table: str) -> list[dict[str, Any]]:
        return self.tables[table]


def fail_reviews_with(message: str) -> FailRule:
    """A rule that fails every write to ``cafe_match_reviews`` with ``message`` in the text."""

    def rule(call: Call) -> Exception | None:
        if call.table == "cafe_match_reviews" and call.method != "select":
            return FakeWriteError(message)
        return None

    return rule


def existing_cafe_row(
    cafe_id: int, name: str, lat: float, lon: float, **extra: Any
) -> dict[str, Any]:
    """A ``cafes`` row as the step would read it (dohmh-sourced)."""
    row: dict[str, Any] = {
        "id": cafe_id,
        "source": "dohmh",
        "camis": f"{50000000 + cafe_id}",
        "name": name,
        "address": None,
        "borough": "Manhattan",
        "zipcode": None,
        "phone": None,
        "website": None,
        "latitude": lat,
        "longitude": lon,
        "opening_hours": None,
    }
    row.update(extra)
    return row
