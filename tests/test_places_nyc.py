"""Acceptance tests for task 23: ``pipeline.places.nyc``.

Covers criteria 3 (``borough_for``) and 4 (``NYC_TILES`` covers ``NYC_BBOX``).

Assumed bbox shape: ``NYC_BBOX`` and each entry of ``NYC_TILES`` expose
``min_lat``, ``max_lat``, ``min_lon``, ``max_lon`` (as attributes or mapping keys),
and each tile also has a ``name``. Modules are imported at call time with
``importlib`` so the suite collects before they exist.
"""

from __future__ import annotations

import importlib
import socket
from collections.abc import Mapping
from typing import Any

import pytest

BOROUGHS = ("Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island")


def _nyc() -> Any:
    return importlib.import_module("pipeline.places.nyc")


def _get(box: Any, key: str) -> Any:
    if isinstance(box, Mapping):
        return box[key]
    return getattr(box, key)


def _bounds(box: Any) -> tuple[float, float, float, float]:
    """Return (min_lat, max_lat, min_lon, max_lon)."""
    return (
        float(_get(box, "min_lat")),
        float(_get(box, "max_lat")),
        float(_get(box, "min_lon")),
        float(_get(box, "max_lon")),
    )


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 7: these tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# Criterion 3: borough_for.

KNOWN_POINTS = [
    ("10003", 40.7265, -73.9866, "Manhattan"),
    ("11211", 40.7128, -73.9573, "Brooklyn"),
    ("11101", 40.7447, -73.9485, "Queens"),
    ("10451", 40.8200, -73.9235, "Bronx"),
    ("10301", 40.6430, -74.0770, "Staten Island"),
]


@pytest.mark.parametrize(("zipcode", "lat", "lon", "expected"), KNOWN_POINTS)
def test_task23_criterion_3_borough_for_known_point(
    zipcode: str, lat: float, lon: float, expected: str
) -> None:
    assert _nyc().borough_for(zipcode, lat, lon) == expected


def test_task23_criterion_3_every_borough_covered() -> None:
    assert {p[3] for p in KNOWN_POINTS} == set(BOROUGHS)


def test_task23_criterion_3_hoboken_is_none() -> None:
    assert _nyc().borough_for("07030", 40.744, -74.032) is None


def test_task23_criterion_3_nyc_zip_outside_bbox_is_none() -> None:
    # 10003 is Manhattan, but the point is near Philadelphia.
    assert _nyc().borough_for("10003", 40.0, -75.1) is None


def test_task23_criterion_3_no_zip_outside_bbox_is_none() -> None:
    assert _nyc().borough_for(None, 41.5, -72.5) is None


def test_spec_borough_for_elmont_zip_in_bbox_is_none() -> None:
    # 11003 (Elmont, Nassau County) starts with 110 but is not in NYC.
    assert _nyc().borough_for("11003", 40.700, -73.705) is None


def test_spec_nyc_bbox_approximate_bounds() -> None:
    min_lat, max_lat, min_lon, max_lon = _bounds(_nyc().NYC_BBOX)
    assert min_lat == pytest.approx(40.49, abs=0.02)
    assert max_lat == pytest.approx(40.92, abs=0.02)
    assert min_lon == pytest.approx(-74.27, abs=0.02)
    assert max_lon == pytest.approx(-73.68, abs=0.02)


# Criterion 4: NYC_TILES covers NYC_BBOX without overlapping interiors.

GRID = 50


def _grid() -> list[tuple[float, float]]:
    min_lat, max_lat, min_lon, max_lon = _bounds(_nyc().NYC_BBOX)
    points = []
    for i in range(GRID):
        lat = min_lat + (max_lat - min_lat) * i / (GRID - 1)
        for j in range(GRID):
            lon = min_lon + (max_lon - min_lon) * j / (GRID - 1)
            points.append((lat, lon))
    return points


def test_task23_criterion_4_tiles_are_named_and_nonempty() -> None:
    tiles = list(_nyc().NYC_TILES)
    assert tiles
    names = [str(_get(t, "name")) for t in tiles]
    assert all(n.strip() for n in names)
    assert len(set(names)) == len(names)


def test_task23_criterion_4_tiles_cover_grid() -> None:
    tiles = [_bounds(t) for t in _nyc().NYC_TILES]
    uncovered = [
        (lat, lon)
        for lat, lon in _grid()
        if not any(a <= lat <= b and c <= lon <= d for a, b, c, d in tiles)
    ]
    assert uncovered == []


def test_task23_criterion_4_no_point_strictly_inside_two_tiles() -> None:
    tiles = [_bounds(t) for t in _nyc().NYC_TILES]
    doubled = [
        (lat, lon)
        for lat, lon in _grid()
        if sum(1 for a, b, c, d in tiles if a < lat < b and c < lon < d) > 1
    ]
    assert doubled == []
