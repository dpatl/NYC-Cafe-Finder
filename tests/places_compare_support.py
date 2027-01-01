"""Fake client and small worlds for the ``places-compare`` tests (task 474). Not a test module.

``CompareClient`` is task 469's strict fake (page cap, unstable order unless ``order`` fixes it,
unknown columns refused, every call recorded) with the live tables added. A ``World`` holds
equal live and shadow rows, which a test then changes on one side.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Iterable, Mapping
from typing import Any

from pipeline.cli import main
from tests import places_build_step_support as build_support
from tests.places_build_step_support import FakeClient, Query, Response, Row

URL = "https://example.supabase.co"
SECRET = 'sb_secret_t474"compare\\0123456789'
BUILD_ID = "11111111-1111-4111-8111-111111111111"
OTHER_BUILD_ID = "22222222-2222-4222-8222-222222222222"

LIVE_COLUMNS: dict[str, tuple[str, ...]] = {
    "cafes": tuple(
        "id camis name chain location_count category is_airport work_friendly address borough"
        " zipcode phone latitude longitude neighborhood_code last_inspection_date"
        " not_yet_inspected source created_at updated_at website opening_hours match_exclude"
        " match_exclude_reason".split()
    ),
    "cafe_sources": tuple(
        "id cafe_id source source_id name confidence raw fetched_at updated_at".split()
    ),
    "cafe_field_sources": tuple(
        "id cafe_id field value source source_record_id fetched_at harvest_request_id notes"
        " created_at".split()
    ),
    "cafe_match_reviews": tuple(
        "id source source_id candidate_cafe_id score reasons status created_at resolved_at".split()
    ),
    "cafe_mentions": tuple(
        "id document_id cafe_id raw_name location_hint attributes sentiment evidence match_score"
        " needs_review created_at extractor_version mention_key match_reasons match_candidates"
        " superseded_at superseded_by updated_at".split()
    ),
}
COLUMNS: dict[str, tuple[str, ...]] = {
    **LIVE_COLUMNS,
    **build_support.INPUT_COLUMNS,
    **{table: tuple(columns) for table, columns in build_support.SHADOW_COLUMNS.items()},
}
# The columns of places_build_cafes besides build_id and id: what the build owns on cafes.
OWNED = tuple(c for c in build_support.SHADOW_COLUMNS["places_build_cafes"] if c != "build_id")[1:]
# cafe_field_sources names these; ZIP and the DOHMH-only columns have no field source.
SOURCED = tuple("name address borough phone website opening_hours latitude longitude".split())
REQUESTS = {"dohmh": 113, "overture": 114}


class CompareQuery(Query):
    counting = False

    def select(self, *columns: str, count: object = None, **options: Any) -> Query:
        self.counting = count is not None
        return super().select(*columns, **options)

    def _known(self, columns: Iterable[str]) -> None:
        for column in columns:
            if column not in COLUMNS[self.name]:
                error = f"42703 column {self.name}.{column} does not exist"
                raise build_support.FakeApiError(error)

    def execute(self) -> Response:
        response = super().execute()
        if self.counting:
            response.count = sum(self.matches(r) for r in self.client.tables[self.name])
        return response


class CompareClient(FakeClient):
    """Every table the comparison may look at."""

    def __init__(self, tables: Mapping[str, Iterable[Row]], cap: int = 1000) -> None:
        super().__init__(cap=cap)
        self.tables = {name: [] for name in COLUMNS}
        for name, rows in tables.items():
            for row in rows:
                assert set(row) <= set(COLUMNS[name]), (name, set(row) - set(COLUMNS[name]))
                self.tables[name].append(
                    {**dict.fromkeys(COLUMNS[name]), **copy.deepcopy(dict(row))}
                )

    def table(self, name: str) -> Query:
        self.named.append(("table", name))
        if name not in self.tables:
            raise build_support.FakeApiError(f"PGRST205 no table {name}")
        return CompareQuery(self, name)

    from_ = table


class World:
    """Live and shadow rows, equal until a test changes one side."""

    def __init__(self) -> None:
        self.tables: dict[str, list[Row]] = {name: [] for name in COLUMNS}

    # --- adding rows on both sides ----

    def cafe(self, cafe_id: int, **values: Any) -> None:
        owned = {k: v for k, v in values.items() if k in OWNED}
        self.tables["cafes"].append({"id": cafe_id, **values})
        self.tables["places_build_cafes"].append({"build_id": BUILD_ID, "id": cafe_id, **owned})

    def source(self, source: str, source_id: str, cafe_id: int | None, name: str | None) -> None:
        row = {"source": source, "source_id": source_id, "cafe_id": cafe_id, "name": name}
        self.tables["cafe_sources"].append({"id": self._next("cafe_sources"), **row, "raw": {}})
        self.tables["places_build_sources"].append({"build_id": BUILD_ID, **row, "raw": {}})

    def field_source(self, cafe_id: int, field: str, value: object, source: str) -> None:
        row = {"cafe_id": cafe_id, "field": field, "value": str(value), "source": source}
        row["harvest_request_id"] = REQUESTS[source]
        self.tables["cafe_field_sources"].append({"id": self._next("cafe_field_sources"), **row})
        self.tables["places_build_field_sources"].append({"build_id": BUILD_ID, **row})

    def review(self, source: str, source_id: str, candidate: int | None, score: float) -> None:
        row: Row = {"source": source, "source_id": source_id, "candidate_cafe_id": candidate}
        row |= {"score": score, "reasons": {}, "status": "pending"}
        self.tables["cafe_match_reviews"].append({"id": self._next("cafe_match_reviews"), **row})
        self.tables["places_build_reviews"].append({"build_id": BUILD_ID, **row})

    # --- adding rows only the build has ----

    def extra_cafe(self, cafe_id: int, name: str = "Only Built") -> None:
        self.tables["places_build_cafes"].append(
            {"build_id": BUILD_ID, "id": cafe_id, "name": name, "source": "overture"}
        )

    def extra_review(self, source: str, source_id: str, candidate: int | None) -> None:
        row: Row = {"source": source, "source_id": source_id, "candidate_cafe_id": candidate}
        row |= {"score": 71.4286, "reasons": {"rule": "review_name"}, "status": "pending"}
        self.tables["places_build_reviews"].append({"build_id": BUILD_ID, **row})

    def mention(self, mention_id: int, cafe_id: int | None, superseded: bool = False) -> None:
        when = "2026-12-02T00:00:00+00:00" if superseded else None
        row = {"id": mention_id, "cafe_id": cafe_id, "raw_name": "x", "superseded_at": when}
        self.tables["cafe_mentions"].append(row)

    def _next(self, table: str) -> int:
        return len(self.tables[table]) + 1

    # --- looking up and changing ----

    def find(self, table: str, **where: Any) -> Row:
        found = [r for r in self.tables[table] if all(r.get(k) == v for k, v in where.items())]
        assert len(found) == 1, (table, where, len(found))
        return found[0]

    def drop(self, table: str, **where: Any) -> None:
        self.tables[table].remove(self.find(table, **where))

    def built(self, cafe_id: int) -> Row:
        return self.find("places_build_cafes", id=cafe_id)

    def live(self, cafe_id: int) -> Row:
        return self.find("cafes", id=cafe_id)

    def client(self, cap: int = 1000) -> CompareClient:
        return CompareClient(self.tables, cap)


def live_world() -> World:
    """27 live cafes with their keys, 16 reviews and 15 mentions; the build agrees with all.

    Address, phone and website are invented.
    """
    data = build_support.load("task474", "live_rows_2026-12-30.json")
    world = World()
    for row in data["cafes"]:
        cafe = dict(zip(data["cafe_columns"], row, strict=True))
        cafe_id = cafe.pop("id")
        cafe |= {"address": f"{cafe_id} INVENTED ST", "phone": f"212555{cafe_id:04d}"}
        cafe["website"] = f"https://cafe-{cafe_id}.example/"
        world.cafe(cafe_id, **cafe)
        origin = "dohmh" if cafe["camis"] else "overture"
        for name in SOURCED:
            if cafe.get(name) is not None:
                world.field_source(
                    cafe_id, name, cafe[name], "overture" if name == "website" else origin
                )
    for source, source_id, cafe_id, name in data["sources"]:
        world.source(source, source_id, cafe_id, name)
    for source, source_id, candidate, score, _ in data["reviews"]:
        world.review(source, source_id, candidate, score)
        world.source(source, source_id, None, "held for review")
    for mention_id, cafe_id in data["mentions"]:
        world.mention(mention_id, cafe_id)
    return world


# --- running the tool -------------------------------------------------------------------


def run(client: CompareClient, *args: str) -> int:
    """``python -m pipeline places-compare <args>``; whatever happens it only selects."""

    def factory(_settings: Any) -> Any:
        return client

    env = {"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": SECRET}
    code = main(["places-compare", *args], env=env, client_factory=factory)
    assert {kind for kind, _ in client.named} <= {"table"}, client.named  # no rpc
    assert client.writes == [], client.writes
    return code


def differences(report: Mapping[str, Any], kind: str | None = None) -> list[Row]:
    """Every reported item (of one kind) with its group's kind and cause."""
    found = []
    for group in report["differences"]:
        if kind in (None, group["kind"]):
            found += [{**i, "kind": group["kind"], "cause": group["cause"]} for i in group["items"]]
    return found


def check_shape(report: Any) -> None:
    """The pinned JSON shape: see ``tests/test_task474_places_compare.py``."""
    assert isinstance(report, dict)
    assert set(report) >= {"build_id", "counts", "unnamed_cafes", "differences"}
    seen = set()
    for group in report["differences"]:
        assert set(group) >= {"kind", "cause", "count", "items"}, group
        for key in ("kind", "cause"):
            assert isinstance(group[key], str) and group[key].strip(), group
        assert (group["kind"], group["cause"]) not in seen, "one group per kind and cause"
        seen.add((group["kind"], group["cause"]))
        assert group["count"] == len(group["items"]) > 0, group
        if group["kind"] == "field_source_request":
            by_source: dict[str, int] = {}
            for item in group["items"]:
                by_source[item["source"]] = by_source.get(item["source"], 0) + 1
            assert group["by_source"] == by_source
    json.dumps(report, allow_nan=False)
