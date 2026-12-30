"""Fake client and recorded inputs for the ``places_build`` step tests (task 469).

Not a test module. ``FakeClient`` stands in for ``supabase.Client`` over the seven input
tables and the four shadow tables of the ``places_build_tables`` migration, and is strict
where the real service is:

- a select, order or filter naming a column the table lacks fails (none of these tables
  has ``id``);
- a response never holds more than ``cap`` rows (PostgREST: 1000), and rows come back in the
  opposite order on every other request except as far as ``order`` fixes it, so paging by a
  key that is not unique loses and repeats rows;
- a delete without a filter fails (Supabase's safeupdate), and so does a ``build_id``
  filter or value that is not a uuid;
- an insert is checked against the table's columns, types and not-null constraints, must be
  strict JSON, and lands whole or not at all.

Every ``table``/``from_``/``rpc`` name is recorded in ``named`` before anything can fail,
so a step that swallows exceptions cannot hide a call. No network, no database.
"""

from __future__ import annotations

import copy
import json
import uuid
from collections import Counter
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

FIXTURES = Path(__file__).resolve().parent / "fixtures"

_LANDING = ("source_id", "name", "raw", "harvest_request_id", "first_seen_at", "last_seen_at")
INPUT_COLUMNS: dict[str, tuple[str, ...]] = {
    "dohmh_places": _LANDING,
    "overture_places": _LANDING,
    "osm_places": _LANDING,
    "cafe_identity": ("source", "source_id", "cafe_id", "pinned_by", "pinned_at"),
    "match_decisions": (
        "source",
        "source_id",
        "candidate_cafe_id",
        "decision",
        "decided_by",
        "decided_at",
        "notes",
    ),
    "cafe_overrides": ("cafe_id", "field", "value", "reason", "created_at"),
    # Task 511.
    "cafe_match_holds": ("source", "source_id", "record", "reviews", "held_by", "held_at"),
}
# column -> (type, not null)
SHADOW_COLUMNS: dict[str, dict[str, tuple[str, bool]]] = {
    "places_build_cafes": {
        "build_id": ("uuid", True),
        "id": ("int", True),
        "camis": ("text", False),
        "name": ("text", True),
        "address": ("text", False),
        "borough": ("text", False),
        "zipcode": ("text", False),
        "phone": ("text", False),
        "website": ("text", False),
        "latitude": ("float", False),
        "longitude": ("float", False),
        "opening_hours": ("text", False),
        "source": ("text", False),
        "last_inspection_date": ("date", False),
        "neighborhood_code": ("text", False),
    },
    "places_build_sources": {
        "build_id": ("uuid", True),
        "cafe_id": ("int", False),
        "source": ("text", True),
        "source_id": ("text", True),
        "name": ("text", False),
        "confidence": ("float", False),
        "raw": ("json", True),
    },
    "places_build_field_sources": {
        "build_id": ("uuid", True),
        "cafe_id": ("int", True),
        "field": ("text", True),
        "value": ("text", False),
        "source": ("text", True),
        "source_record_id": ("text", False),
        "fetched_at": ("text", False),
        "harvest_request_id": ("int", False),
        "notes": ("text", False),
    },
    "places_build_reviews": {
        "build_id": ("uuid", True),
        "source": ("text", True),
        "source_id": ("text", True),
        "candidate_cafe_id": ("int", False),
        "score": ("float", False),
        "reasons": ("json", True),
        "status": ("text", True),
    },
}
DEFAULTS: dict[str, dict[str, Any]] = {
    "places_build_sources": {"raw": {}},
    "places_build_reviews": {"reasons": {}, "status": "pending"},
}
INPUTS = tuple(INPUT_COLUMNS)
SHADOW = tuple(SHADOW_COLUMNS)

Row = dict[str, Any]


class FakeApiError(Exception):
    """A refused or failed request; its text must never reach a step's result."""


@dataclass
class Call:
    table: str
    method: str
    rows: list[Row] = field(default_factory=list)


@dataclass
class Response:
    data: list[Row]
    count: int | None = None


# (the call, "before" or "after" it took effect) -> error to raise, or None
FailRule = Callable[[Call, str], Exception | None]


def _check_uuid(value: object) -> None:
    try:
        uuid.UUID(str(value))
    except ValueError as exc:
        raise FakeApiError("22P02 invalid input syntax for type uuid") from exc


def _check_value(column: str, kind: str, value: object) -> None:
    number = isinstance(value, int | float) and not isinstance(value, bool)
    good = {
        "text": isinstance(value, str),
        "int": number and isinstance(value, int),
        "float": number,
        "json": isinstance(value, dict),
        "date": isinstance(value, str),
        "uuid": isinstance(value, str),
    }[kind]
    if not good:
        raise FakeApiError(f"{column}: {type(value).__name__} is not {kind}")
    if kind == "uuid":
        _check_uuid(value)


class Query:
    def __init__(self, client: FakeClient, table: str) -> None:
        self.client = client
        self.name = table
        self.method = ""
        self.columns = "*"
        self.payload: list[Row] = []
        self.filters: list[tuple[str, str, Any]] = []
        self.orders: list[tuple[str, bool]] = []
        self.window: tuple[int, int] | None = None
        self.negate = False

    # verbs
    def select(self, *columns: str, **_: Any) -> Query:
        self.method, self.columns = "select", ",".join(columns) or "*"
        return self

    def insert(self, json: Any, **_: Any) -> Query:
        self.method = "insert"
        self.payload = [dict(json)] if isinstance(json, Mapping) else [dict(r) for r in json]
        return self

    def delete(self, **_: Any) -> Query:
        self.method = "delete"
        return self

    def upsert(self, *_: Any, **__: Any) -> Query:
        self.client.calls.append(Call(self.name, "upsert"))
        raise FakeApiError("42P10 the shadow tables have no key to upsert on")

    def update(self, *_: Any, **__: Any) -> Query:
        self.client.calls.append(Call(self.name, "update"))
        raise FakeApiError("the build replaces rows, it never updates one")

    # filters
    def _filter(self, op: str, column: str, value: Any) -> Query:
        self.filters.append((("not." if self.negate else "") + op, column, value))
        self.negate = False
        return self

    @property
    def not_(self) -> Query:
        self.negate = True
        return self

    def eq(self, column: str, value: Any) -> Query:
        return self._filter("eq", column, value)

    def neq(self, column: str, value: Any) -> Query:
        return self._filter("neq", column, value)

    def gt(self, column: str, value: Any) -> Query:
        return self._filter("gt", column, value)

    def gte(self, column: str, value: Any) -> Query:
        return self._filter("gte", column, value)

    def is_(self, column: str, value: Any) -> Query:
        return self._filter("is", column, value)

    def in_(self, column: str, values: Iterable[Any]) -> Query:
        return self._filter("in", column, list(values))

    # modifiers
    def order(self, column: str, *, desc: bool = False, **_: Any) -> Query:
        self.orders += [(c.strip(), desc) for c in column.split(",")]
        return self

    def range(self, start: int, end: int) -> Query:
        self.window = (start, end)
        return self

    def limit(self, size: int, **_: Any) -> Query:
        start = self.window[0] if self.window else 0
        self.window = (start, start + size - 1)
        return self

    def _known(self, columns: Iterable[str]) -> None:
        have = INPUT_COLUMNS.get(self.name) or tuple(SHADOW_COLUMNS[self.name])
        for column in columns:
            if column not in have:
                raise FakeApiError(f"42703 column {self.name}.{column} does not exist")

    def matches(self, row: Mapping[str, Any]) -> bool:
        for op, column, value in self.filters:
            got = row.get(column)
            name = op.removeprefix("not.")
            if name == "is":
                hit = got is None
            elif got is None:
                return False  # a comparison with null is never true, negated or not
            elif name == "eq":
                hit = got == value
            elif name == "neq":
                hit = got != value
            elif name == "gt":
                hit = got > value
            elif name == "gte":
                hit = got >= value
            else:
                hit = got in value
            if hit == op.startswith("not."):
                return False
        return True

    def execute(self) -> Response:
        client = self.client
        assert self.method, f"no verb on {self.name}"
        call = Call(self.name, self.method, copy.deepcopy(self.payload))
        client.calls.append(call)
        client.maybe_fail(call, "before")
        self._known([c for _, c, _ in self.filters] + [c for c, _ in self.orders])
        for _, column, value in self.filters:
            if column == "build_id" and value not in (None, "null"):
                for v in value if isinstance(value, list) else [value]:
                    _check_uuid(v)
        rows = client.tables[self.name]
        if self.method == "select":
            data = self._select(rows)
        elif self.method == "insert":
            data = self._insert(rows)
        else:
            if not self.filters:
                raise FakeApiError("21000 DELETE requires a WHERE clause")
            data = [r for r in rows if self.matches(r)]
            client.tables[self.name] = [r for r in rows if not self.matches(r)]
        client.maybe_fail(call, "after")
        return Response(copy.deepcopy(data[: client.cap]))

    def _select(self, rows: list[Row]) -> list[Row]:
        found = [r for r in rows if self.matches(r)]
        if len(self.client.calls) % 2:
            found.reverse()  # ties turn around on every request
        for column, desc in reversed(self.orders):
            present = [r for r in found if r[column] is not None]
            present.sort(key=lambda r, c=column: r[c], reverse=desc)  # type: ignore[misc]
            absent = [r for r in found if r[column] is None]
            found = absent + present if desc else present + absent
        if self.window is not None:
            found = found[self.window[0] : self.window[1] + 1]
        if self.columns.strip() == "*":
            return found
        columns = [c.strip() for c in self.columns.split(",")]
        self._known(columns)
        return [{c: r[c] for c in columns} for r in found]

    def _insert(self, rows: list[Row]) -> list[Row]:
        columns = SHADOW_COLUMNS.get(self.name)
        if columns is None:
            raise FakeApiError(f"{self.name} is an input of the build")
        added: list[Row] = []
        for row in self.payload:
            try:
                json.dumps(row, allow_nan=False)
            except (TypeError, ValueError) as exc:
                raise FakeApiError("payload is not strict JSON") from exc
            self._known(row)
            full = {**dict.fromkeys(columns), **DEFAULTS.get(self.name, {}), **row}
            for column, (kind, required) in columns.items():
                if full[column] is not None:
                    _check_value(column, kind, full[column])
                elif required:
                    raise FakeApiError(f"23502 null value in column {column}")
            if full.get("last_inspection_date"):
                full["last_inspection_date"] = full["last_inspection_date"][:10]  # cast to date
            added.append(copy.deepcopy(full))
        rows.extend(added)
        return added


class FakeClient:
    def __init__(self, inputs: Mapping[str, Iterable[Row]] | None = None, cap: int = 1000) -> None:
        self.tables: dict[str, list[Row]] = {name: [] for name in (*INPUTS, *SHADOW)}
        for name, rows in (inputs or {}).items():
            assert name in INPUTS
            self.tables[name] = [
                {**dict.fromkeys(INPUT_COLUMNS[name]), **copy.deepcopy(dict(r))} for r in rows
            ]
        self.cap = cap
        self.calls: list[Call] = []
        self.named: list[tuple[str, str]] = []
        self.fail: FailRule | None = None

    def table(self, name: str) -> Query:
        self.named.append(("table", name))
        if name not in self.tables:
            raise FakeApiError(f"the build has no business with {name}")
        return Query(self, name)

    from_ = table

    def rpc(self, name: str, *_: Any, **__: Any) -> Any:
        self.named.append(("rpc", name))
        raise FakeApiError("the build calls no function")

    def maybe_fail(self, call: Call, when: str) -> None:
        if self.fail is not None and (error := self.fail(call, when)) is not None:
            raise error

    # views for assertions
    @property
    def reads(self) -> set[str]:
        return {c.table for c in self.calls if c.method == "select"}

    @property
    def writes(self) -> list[Call]:
        return [c for c in self.calls if c.method != "select"]

    def shadow(self) -> dict[str, list[Row]]:
        return copy.deepcopy({name: self.tables[name] for name in SHADOW})

    def build_ids(self) -> set[str]:
        return {str(r["build_id"]) for name in SHADOW for r in self.tables[name]}


def content(shadow: Mapping[str, Iterable[Row]], build_id: str | None = None) -> dict[str, Any]:
    """Each table as a multiset of rows without ``build_id`` (of one build, if given)."""
    return {
        name: Counter(
            json.dumps({k: v for k, v in r.items() if k != "build_id"}, sort_keys=True)
            for r in rows
            if build_id is None or r["build_id"] == build_id
        )
        for name, rows in shadow.items()
    }


# --- recorded inputs -------------------------------------------------------------------


def load(*parts: str) -> Any:
    return json.loads(FIXTURES.joinpath(*parts).read_text(encoding="utf-8"))


def dohmh_live() -> list[tuple[Row, Row]]:
    """(record as delivered, the values of its live ``cafes`` row)."""
    data = load("task469", "dohmh_live_2026-12-30.json")
    return [
        (r["raw"], dict(zip(data["live_columns"], r["live"], strict=True))) for r in data["rows"]
    ]


def landed(source_id: str, name: str, raw: Any, request_id: int | None = None) -> Row:
    return {
        "source_id": source_id,
        "name": name,
        "raw": raw,
        "harvest_request_id": request_id,
        "first_seen_at": "2026-12-30T00:00:00+00:00",
        "last_seen_at": "2026-12-30T00:00:00+00:00",
    }


def dohmh_row(raw: Row, request_id: int | None = None) -> Row:
    return landed(raw["camis"], raw["dba"], raw, request_id)


def overture_row(raw: Row, request_id: int | None = None) -> Row:
    return landed(raw["id"], raw["names"]["primary"], raw, request_id)


def osm_row(raw: Row, request_id: int | None = None) -> Row:
    return landed(f"{raw['type']}/{raw['id']}", raw["tags"].get("name", ""), raw, request_id)


def pin(source: str, source_id: str, cafe_id: int) -> Row:
    return {"source": source, "source_id": source_id, "cafe_id": cafe_id, "pinned_by": "backfill"}


def decision(source: str, source_id: str, candidate: int | None, what: str) -> Row:
    return {
        "source": source,
        "source_id": source_id,
        "candidate_cafe_id": candidate,
        "decision": what,
    }


def override(cafe_id: int, name: str, value: str | None) -> Row:
    return {"cafe_id": cafe_id, "field": name, "value": value, "reason": "test"}


def hold(source: str, source_id: str, record: Any, reviews: list[Row]) -> Row:
    """One ``cafe_match_holds`` row (task 511); ``record`` is the ``raw`` it was held on."""
    return {"source": source, "source_id": source_id, "record": record, "reviews": reviews}


def place(source_id: str, name: str, lat: float, lon: float = -73.98, **over: Any) -> Row:
    """An invented Overture record, in the shape of the 2026-11 release."""
    return {
        "id": source_id,
        "names": {"primary": name},
        "latitude": lat,
        "longitude": lon,
        "basic_category": "coffee_shop",
        "taxonomy": {
            "primary": "coffee_shop",
            "hierarchy": ["food_and_drink", "coffee_shop"],
            "alternates": None,
        },
        "addresses": [{"freeform": None, "postcode": "10003"}],
        "confidence": 0.95,
        "operating_status": "open",
        "brand": None,
        "phones": None,
        "websites": None,
        **over,
    }


def east_village_dohmh() -> list[tuple[Row, Row]]:
    """The 38 recorded East Village cafes in the shape of ``dohmh_live`` (invented camis).

    They sit among the recorded Overture places, so the build finds matches and reviews.
    """
    rows: list[tuple[Row, Row]] = []
    for cafe_id, name, address, phone, lat, lon in load("overture_recorded", "existing_cafes.json"):
        raw = {
            "camis": str(80000000 + cafe_id),
            "dba": name,
            "street": address,
            "boro": "Manhattan",
            "phone": phone,
            "latitude": str(lat),
            "longitude": str(lon),
        }
        live = {
            "id": cafe_id,
            "name": name,
            "address": address,
            "borough": "Manhattan",
            "zipcode": None,
            "latitude": lat,
            "longitude": lon,
            "neighborhood_code": None,
            "last_inspection_date": None,
        }
        rows.append((raw, live))
    return rows
