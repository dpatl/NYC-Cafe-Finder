"""Acceptance tests for task 62, part 1: borough from coordinates and postcode parsing.

Covers acceptance criteria 1 (borough from coordinates, Hoboken still dropped) and 5
("NY 10009" parses), plus the spec's no-new-dependency rule.

Assumed interface (chosen by these tests; the spec leaves the names open):

- ``pipeline/places/boroughs.py``:
  - ``point_in_geometry(geometry, lat, lon) -> bool`` for a GeoJSON ``Polygon`` or
    ``MultiPolygon`` geometry mapping. Coordinates are GeoJSON order ``[lon, lat]``;
    the first ring of a polygon is its outer ring, later rings are holes.
  - ``borough_at(lat, lon) -> str | None``: the borough whose polygon in the committed
    file contains the point, spelled as ``cafes.borough``; None outside every polygon.
- ``pipeline/places/data/nyc_boroughs.geojson``: a ``FeatureCollection`` of exactly
  five features, one per borough, from NYC Open Data (public domain), in WGS84
  ``[lon, lat]``. These tests require the *water areas included* boundaries: the
  Hudson River point 40.75,-74.01 (New York state waters, west of the Manhattan
  piers) is Manhattan, so pier and waterfront cafes are not lost to coastline
  simplification. The New Jersey shore (Hoboken, Fort Lee) is still None because the
  state line runs down the middle of the river.
- ``nyc.borough_for(zipcode, lat, lon)``: unchanged when the postcode gives a
  borough; otherwise ``borough_at(lat, lon)``. Still None outside ``NYC_BBOX``.
- ``nyc._zip5`` takes the first five-digit group.

Everything here is offline: sockets and DNS are blocked for every test.
"""

from __future__ import annotations

import ast
import importlib
import json
import sys
import time
import tomllib
from pathlib import Path
from typing import Any

import pytest

from tests.osm_support import block_network

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = REPO_ROOT / "pipeline" / "places" / "data" / "nyc_boroughs.geojson"
BOROUGHS_MODULE = REPO_ROOT / "pipeline" / "places" / "boroughs.py"
MAX_DATA_BYTES = 1_500_000
BOROUGHS = frozenset({"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"})


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _boroughs() -> Any:
    return importlib.import_module("pipeline.places.boroughs")


def _nyc() -> Any:
    return importlib.import_module("pipeline.places.nyc")


def _polygon(*rings: list[tuple[float, float]]) -> dict[str, Any]:
    """A GeoJSON Polygon from rings of ``(lon, lat)`` corners (closed here)."""
    return {
        "type": "Polygon",
        "coordinates": [[list(p) for p in (*ring, ring[0])] for ring in rings],
    }


def _square(lon0: float, lat0: float, lon1: float, lat1: float) -> list[tuple[float, float]]:
    return [(lon0, lat0), (lon1, lat0), (lon1, lat1), (lon0, lat1)]


# Point in polygon, against invented geometry.

SQUARE = _polygon(_square(0.0, 0.0, 10.0, 10.0))
# Wider than tall, so swapped lat/lon gives a different answer.
WIDE = _polygon(_square(0.0, 0.0, 20.0, 10.0))
HOLED = _polygon(_square(0.0, 0.0, 10.0, 10.0), _square(4.0, 4.0, 6.0, 6.0))
# A U shape: the notch between the arms (lon 4..6, lat 3..10) is outside.
U_SHAPE = _polygon([(0, 0), (10, 0), (10, 10), (6, 10), (6, 3), (4, 3), (4, 10), (0, 10)])
MULTI = {
    "type": "MultiPolygon",
    "coordinates": [
        _polygon(_square(0.0, 0.0, 2.0, 2.0))["coordinates"],
        _polygon(_square(5.0, 5.0, 9.0, 9.0), _square(6.0, 6.0, 8.0, 8.0))["coordinates"],
    ],
}


@pytest.mark.parametrize(
    ("lat", "lon", "inside"),
    [(5.0, 5.0, True), (0.5, 9.5, True), (5.0, 15.0, False), (-1.0, 5.0, False)],
)
def test_criterion_1_point_in_polygon_square(lat: float, lon: float, inside: bool) -> None:
    assert _boroughs().point_in_geometry(SQUARE, lat, lon) is inside


def test_criterion_1_point_in_polygon_uses_geojson_lon_lat_order() -> None:
    pip = _boroughs().point_in_geometry
    assert pip(WIDE, 5.0, 15.0) is True  # lat 5, lon 15: inside the 20 x 10 box
    assert pip(WIDE, 15.0, 5.0) is False  # lat 15 is above it


@pytest.mark.parametrize(
    ("lat", "lon", "inside"),
    [(2.0, 2.0, True), (5.0, 5.0, False), (5.0, 8.0, True), (12.0, 5.0, False)],
)
def test_criterion_1_point_in_polygon_with_hole(lat: float, lon: float, inside: bool) -> None:
    assert _boroughs().point_in_geometry(HOLED, lat, lon) is inside


@pytest.mark.parametrize(
    ("lat", "lon", "inside"),
    [(1.0, 2.0, True), (5.0, 5.0, False), (1.0, 8.0, True), (1.0, 11.0, False)],
)
def test_criterion_1_point_in_concave_polygon(lat: float, lon: float, inside: bool) -> None:
    assert _boroughs().point_in_geometry(U_SHAPE, lat, lon) is inside


@pytest.mark.parametrize(
    ("lat", "lon", "inside"),
    [
        (1.0, 1.0, True),  # first part
        (5.5, 5.5, True),  # second part, outside its hole
        (7.0, 7.0, False),  # in the second part's hole
        (3.5, 3.5, False),  # between the parts
        (20.0, 20.0, False),
    ],
)
def test_criterion_1_point_in_multipolygon(lat: float, lon: float, inside: bool) -> None:
    assert _boroughs().point_in_geometry(MULTI, lat, lon) is inside


# The committed borough file.


def _data() -> dict[str, Any]:
    assert DATA_FILE.is_file(), f"missing committed borough file {DATA_FILE}"
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def _feature_borough(feature: dict[str, Any]) -> str:
    props = feature.get("properties") or {}
    names = {v for v in props.values() if isinstance(v, str) and v in BOROUGHS}
    assert len(names) == 1, f"feature properties name no single borough: {props}"
    return names.pop()


def _vertices(coords: Any) -> list[tuple[float, float]]:
    if (
        isinstance(coords, list)
        and len(coords) == 2
        and all(isinstance(v, int | float) for v in coords)
    ):
        return [(float(coords[0]), float(coords[1]))]
    assert isinstance(coords, list)
    return [v for part in coords for v in _vertices(part)]


def test_criterion_1_borough_file_is_small() -> None:
    assert DATA_FILE.is_file(), f"missing committed borough file {DATA_FILE}"
    assert DATA_FILE.stat().st_size < MAX_DATA_BYTES


def test_criterion_1_borough_file_has_exactly_five_named_boroughs() -> None:
    data = _data()
    assert data.get("type") == "FeatureCollection"
    features = data["features"]
    assert len(features) == 5
    assert {_feature_borough(f) for f in features} == BOROUGHS
    for f in features:
        assert f["geometry"]["type"] in {"Polygon", "MultiPolygon"}


def test_criterion_1_borough_file_is_wgs84_lon_lat_inside_the_nyc_area() -> None:
    for f in _data()["features"]:
        for lon, lat in _vertices(f["geometry"]["coordinates"]):
            assert -74.30 <= lon <= -73.65, (lon, lat)
            assert 40.45 <= lat <= 40.95, (lon, lat)


def test_criterion_1_borough_data_names_nyc_open_data_as_source() -> None:
    texts = [DATA_FILE.read_text(encoding="utf-8")]
    if BOROUGHS_MODULE.is_file():
        texts.append(BOROUGHS_MODULE.read_text(encoding="utf-8"))
    assert any("NYC Open Data" in t for t in texts)


KNOWN_POINTS = [
    ("union square", 40.7359, -73.9911, "Manhattan"),
    ("williamsburg", 40.7140, -73.9610, "Brooklyn"),
    ("astoria", 40.7644, -73.9235, "Queens"),
    ("fordham", 40.8615, -73.8900, "Bronx"),
    ("st george", 40.6437, -74.0736, "Staten Island"),
    ("hudson river, ny waters", 40.7500, -74.0100, "Manhattan"),
    ("pier 57", 40.7434, -74.0089, "Manhattan"),
    ("hoboken", 40.7440, -74.0324, None),
    ("fort lee", 40.8509, -73.9701, None),
    ("bayonne", 40.6687, -74.1143, None),
    ("elmont, nassau", 40.7000, -73.7050, None),
]


@pytest.mark.parametrize(
    ("place", "lat", "lon", "expected"), KNOWN_POINTS, ids=[p[0] for p in KNOWN_POINTS]
)
def test_criterion_1_borough_at_known_point(
    place: str, lat: float, lon: float, expected: str | None
) -> None:
    assert _boroughs().borough_at(lat, lon) == expected


def test_criterion_1_borough_at_outside_the_nyc_box_is_none() -> None:
    assert _boroughs().borough_at(40.0, -75.1) is None  # Philadelphia
    assert _boroughs().borough_at(0.0, 0.0) is None


def test_criterion_1_borough_at_is_fast_enough_for_a_refresh() -> None:
    borough_at = _boroughs().borough_at
    points = [(40.50 + i * 0.0002, -74.25 + i * 0.00028) for i in range(2000)]
    start = time.perf_counter()
    for lat, lon in points:
        borough_at(lat, lon)
    assert time.perf_counter() - start < 10.0


def test_criterion_1_no_new_dependency() -> None:
    project = tomllib.loads((REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    names = {
        d.split(">")[0].split("<")[0].split("=")[0].split("[")[0].strip().lower()
        for d in project["project"]["dependencies"]
    }
    assert names == {"duckdb", "postgrest", "rapidfuzz", "supabase"}


def test_criterion_1_boroughs_module_is_pure_python() -> None:
    assert BOROUGHS_MODULE.is_file(), f"missing {BOROUGHS_MODULE}"
    tree = ast.parse(BOROUGHS_MODULE.read_text(encoding="utf-8"))
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            imported.add(node.module.split(".")[0])
    allowed = set(sys.stdlib_module_names) | {"pipeline", "__future__"}
    assert imported <= allowed, imported - allowed


# borough_for: the postcode first, then the coordinates.


@pytest.mark.parametrize(
    ("place", "lat", "lon", "expected"), KNOWN_POINTS, ids=[p[0] for p in KNOWN_POINTS]
)
def test_criterion_1_borough_for_without_postcode_uses_coordinates(
    place: str, lat: float, lon: float, expected: str | None
) -> None:
    assert _nyc().borough_for(None, lat, lon) == expected


@pytest.mark.parametrize("zipcode", ["", "   ", "NY", "New York", "1000", "n/a"])
def test_criterion_1_unparseable_postcode_falls_back_to_coordinates(zipcode: str) -> None:
    assert _nyc().borough_for(zipcode, 40.7359, -73.9911) == "Manhattan"


def test_criterion_1_non_nyc_postcode_in_hoboken_is_still_none() -> None:
    assert _nyc().borough_for("07030", 40.7440, -74.0324) is None
    assert _nyc().borough_for(None, 40.7440, -74.0324) is None


def test_criterion_1_nyc_postcode_still_wins_over_coordinates() -> None:
    # A Brooklyn ZIP on a Union Square point: the postcode decides, as before.
    assert _nyc().borough_for("11211", 40.7359, -73.9911) == "Brooklyn"


def test_criterion_1_outside_the_nyc_box_is_still_none() -> None:
    assert _nyc().borough_for("10003", 40.0, -75.1) is None
    assert _nyc().borough_for(None, 41.5, -72.5) is None


@pytest.mark.parametrize("hint", ["Hoboken, NJ 07030", "07030", "Jersey City NJ 07302", "11003"])
def test_criterion_1_non_nyc_zip_in_a_hint_still_names_no_borough(hint: str) -> None:
    """``neighborhoods`` asks ``borough_for`` about a ZIP at a fixed Manhattan point.

    The coordinate fallback must not turn a non-NYC ZIP in a text hint into Manhattan.
    """
    from pipeline.matching.neighborhoods import resolve_all, resolve_hint

    assert resolve_hint(hint) is None
    assert resolve_all(hint) == []


def test_criterion_1_nyc_zip_in_a_hint_still_names_its_borough() -> None:
    from pipeline.matching.neighborhoods import Borough, resolve_hint

    assert resolve_hint("Brooklyn NY 11211") == Borough("Brooklyn")
    assert resolve_hint("zip 10454") == Borough("Bronx")


# Criterion 5: postcode parsing.


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("NY 10009", "10009"),
        ("New York, NY 10009", "10009"),
        ("NY10009", "10009"),
        ("10009-1234", "10009"),
        (" 10009 ", "10009"),
        ("10009", "10009"),
        ("10009 11211", "10009"),
        ("NY", None),
        ("1000", None),
        ("", None),
        (None, None),
    ],
)
def test_criterion_5_zip5_takes_first_five_digit_group(
    raw: str | None, expected: str | None
) -> None:
    assert _nyc()._zip5(raw) == expected


def test_criterion_5_ny_prefixed_postcode_gives_its_borough() -> None:
    # The coordinates say Brooklyn; the parsed "NY 10009" says Manhattan and wins.
    assert _nyc().borough_for("NY 10009", 40.7140, -73.9610) == "Manhattan"
    assert _nyc().borough_for("NY 11211", 40.7359, -73.9911) == "Brooklyn"
