"""Shared inputs and helpers for the land-only refresh steps (task 475).

Not a test module. The two steps are held to one contract, so most tests run on both
``SOURCES``. ``feed`` makes a step read given records (Overture through the replaced
``query_places``, OSM through a scripted ``urlopen``); the client is task 470's strict
``FakeClient`` over ``Memory``, which refuses every table but the step's own two.

``build_landed`` runs the ``places_build`` step on what a refresh landed, so an invariant of
the old one-step flow can be checked on the shadow tables. No network, no database.
"""

from __future__ import annotations

import copy
import json
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any

import pytest

from pipeline.places.candidate import CafeCandidate
from pipeline.places.osm import from_osm
from pipeline.places.overture import from_overture
from pipeline.places.prepare import check_candidate
from pipeline.settings import Settings
from tests import places_build_step_support as build_support
from tests.osm_support import FakeUrlopen, install_urlopen, load_overpass_fixture, overpass_module
from tests.refresh_harness import recorded_places, use_places
from tests.task470_support import REQUESTS, FakeClient, Memory, run_step

Row = dict[str, Any]

LONG_AGO = "2026-11-29T02:05:55+00:00"
# As the DOHMH extract writes the place that node/123 of the OSM fixture matches.
TOMPKINS_ID = 1600
TOMPKINS: Row = {
    "camis": "50001600",
    "dba": "TOMPKINS CORNER COFFEE",
    "building": "10",
    "street": "AVENUE A",
    "boro": "Manhattan",
    "zipcode": "10009",
    "latitude": "40.7265",
    "longitude": "-73.9830",
}


@dataclass(frozen=True)
class Source:
    name: str
    provider: str

    @property
    def step(self) -> str:
        return f"{self.name}_refresh"

    @property
    def table(self) -> str:
        return f"{self.name}_places"


OVERTURE = Source("overture", "overture")
OSM = Source("osm", "overpass")
SOURCES = (OVERTURE, OSM)


# --- inputs -----------------------------------------------------------------------------


def odd_overture() -> list[Row]:
    """Odd live Overture rows (see the fixture's note)."""
    data = build_support.load("task475", "overture_odd_live_2026-12-31.json")
    return [r["raw"] for r in data["rows"]]


def osm_elements() -> list[Row]:
    elements = load_overpass_fixture()["elements"]
    assert isinstance(elements, list)
    return elements


def recorded(source: Source) -> list[Row]:
    """The recorded fixtures: 346 East Village and 11 odd Overture places, 5 OSM elements."""
    return [*recorded_places(), *odd_overture()] if source is OVERTURE else osm_elements()


def record(source: Source, number: int, name: object = "Invented Beans", **over: Any) -> Row:
    """An invented record of ``source``; ``over`` replaces top-level keys."""
    if source is OVERTURE:
        raw = build_support.place(f"t475-{number}", "", 40.70 + number * 1e-4)
        return {**raw, "names": {"primary": name}, **over}
    return {
        "type": "node",
        "id": 475_000 + number,
        "lat": 40.70 + number * 1e-4,
        "lon": -73.98,
        "tags": {"amenity": "cafe", "name": name, "addr:postcode": "10003"},
        **over,
    }


def key_of(source: Source, raw: Row) -> str:
    return str(raw["id"]) if source is OVERTURE else f"{raw['type']}/{raw['id']}"


def mapped(source: Source, raw: Any) -> CafeCandidate | None:
    return from_overture(raw) if source is OVERTURE else from_osm(raw)


def valid(source: Source, records: Iterable[Row]) -> dict[str, CafeCandidate]:
    """Every valid candidate by its id: it maps, and Postgres can hold every value."""
    found: dict[str, CafeCandidate] = {}
    for raw in records:
        candidate = mapped(source, raw)
        if candidate is None:
            continue
        try:
            check_candidate(candidate)
        except ValueError:
            continue
        found[candidate.source_id] = candidate
    return found


def many(source: Source, count: int) -> list[Row]:
    """``count`` valid records with distinct ids, cycling through the recorded shapes."""
    base = [r for r in recorded(source) if valid(source, [r])]
    ids: Iterable[Any] = (
        f"t475-{i:05d}" if source is OVERTURE else 10**9 + i for i in range(count)
    )
    return [{**base[i % len(base)], "id": new_id} for i, new_id in enumerate(ids)]


def feed(
    monkeypatch: pytest.MonkeyPatch, source: Source, records: Sequence[Any]
) -> FakeUrlopen | None:
    """Make ``source``'s step fetch ``records``, however often it runs."""
    if source is OVERTURE:
        use_places(monkeypatch, list(records))
        return None
    return serve(monkeypatch, [(200, json.dumps({"elements": list(records)}).encode())])


def serve(monkeypatch: pytest.MonkeyPatch, responses: list[tuple[int, bytes]]) -> FakeUrlopen:
    overpass_module()  # bound before patching, or its ``urlopen`` stays the fake for good
    fake = FakeUrlopen(responses)
    install_urlopen(monkeypatch, fake)
    return fake


# --- running a refresh ------------------------------------------------------------------


def memory(source: Source) -> Memory:
    return Memory(landed=source.table)


def seed_landed(db: Memory, source: Source, rows: Iterable[Row]) -> None:
    """Rows of an earlier load, linked to an earlier request (id 113)."""
    if not db.tables[REQUESTS]:
        db.seed_request()
    for raw in rows:
        candidate = mapped(source, raw)
        assert candidate is not None
        db.tables[source.table].append(
            {
                "source_id": candidate.source_id,
                "name": candidate.name,
                "raw": copy.deepcopy(raw),
                "harvest_request_id": 113,
                "first_seen_at": LONG_AGO,
                "last_seen_at": LONG_AGO,
            }
        )


def refresh(db: Any, source: Source) -> Any:
    """Run the step on ``db``; it must succeed."""
    result = run_step(FakeClient(db), source.step)
    assert result.ok, result.summary
    return result


def landed(db: Memory, source: Source) -> dict[str, Row]:
    rows = db.tables[source.table]
    by_id = {r["source_id"]: r for r in rows}
    assert len(by_id) == len(rows)
    return by_id


# --- building what was landed ------------------------------------------------------------


def dohmh_inputs() -> dict[str, list[Row]]:
    """The 38 recorded East Village DOHMH cafes and Tompkins, landed and pinned."""
    live = [(raw, cafe["id"]) for raw, cafe in build_support.east_village_dohmh()]
    live.append((TOMPKINS, TOMPKINS_ID))
    return {
        "dohmh_places": [build_support.dohmh_row(raw) for raw, _ in live],
        "cafe_identity": [build_support.pin("dohmh", raw["camis"], i) for raw, i in live],
    }


def build_landed(
    monkeypatch: pytest.MonkeyPatch, *landings: tuple[Memory, Source], **inputs: list[Row]
) -> dict[str, list[Row]]:
    """The shadow tables ``places_build`` makes of these landing tables and ``inputs``."""
    from pipeline.steps import STEPS, StepContext, discover_steps

    monkeypatch.delenv("PLACES_BUILD_DRY_RUN", raising=False)
    discover_steps()
    client: Any = build_support.FakeClient(
        {**inputs, **{source.table: db.tables[source.table] for db, source in landings}}
    )
    settings = Settings(supabase_url="https://example.supabase.co", supabase_service_key="k")
    result = STEPS["places_build"](StepContext(settings=settings, client=client))
    assert result.ok, result.summary
    assert not any(result.data["unreadable"].values()), result.data  # type: ignore[attr-defined]
    shadow: dict[str, list[Row]] = client.shadow()
    return shadow


def cafes(shadow: dict[str, list[Row]]) -> dict[int, Row]:
    return {r["id"]: r for r in shadow["places_build_cafes"]}


def links(shadow: dict[str, list[Row]], source: str) -> dict[str, int | None]:
    rows = shadow["places_build_sources"]
    return {r["source_id"]: r["cafe_id"] for r in rows if r["source"] == source}


def reviews(shadow: dict[str, list[Row]]) -> Counter[tuple[str, str, int | None]]:
    rows = shadow["places_build_reviews"]
    return Counter((r["source"], r["source_id"], r["candidate_cafe_id"]) for r in rows)


def same_build(shadow: dict[str, list[Row]]) -> dict[str, Any]:
    """The build's content without the ids of the runs that made it."""
    return build_support.content(
        {
            name: [{k: v for k, v in r.items() if k != "harvest_request_id"} for r in rows]
            for name, rows in shadow.items()
        }
    )
