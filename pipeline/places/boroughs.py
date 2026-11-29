"""Borough from coordinates: point in polygon against the committed NYC borough file.

Data: ``pipeline/places/data/nyc_boroughs.geojson``, built from NYC Open Data
"Borough Boundaries (water areas included)", dataset ``wh2p-dxnf``
(https://data.cityofnewyork.us/d/wh2p-dxnf; NYC Open Data Terms of Use; attribution:
NYC Department of City Planning), GeoJSON export downloaded 2026-11-29 from
https://data.cityofnewyork.us/api/geospatial/wh2p-dxnf?method=export&format=GeoJSON
by ``scripts/build_nyc_boroughs.py``: properties cut to ``boroname`` and ``borocode``,
coordinates rounded to 5 decimals, no simplification (tolerance 0; the export is
already about 140 KB). Five features, WGS84 ``[lon, lat]``, borough names spelled
as ``cafes.borough``.

The water-included boundaries extend each borough over part of its surrounding water,
so piers and waterfront points along the Manhattan side of the Hudson (Pier 57,
40.75,-74.01) come back as Manhattan, while the New Jersey shore (Hoboken, Fort Lee)
stays outside every borough. They do not follow the mid-Hudson state line everywhere,
so a point in the river is not reliably assigned to New York or New Jersey; and open
ocean or Jamaica Bay points south of Brooklyn and Queens can come back as Queens. That is
why an out-of-state ZIP decides before the polygons (``nyc.borough_for``).

Pure Python (ray casting), standard library only. The file is read once and each
feature carries a bounding box, so a lookup only tests the polygons whose box holds
the point.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any

DATA_FILE = Path(__file__).resolve().parent / "data" / "nyc_boroughs.geojson"
NAME_PROPERTY = "boroname"

Ring = Sequence[Sequence[float]]


def _in_ring(ring: Ring, lat: float, lon: float) -> bool:
    """Ray casting (even-odd) for one closed ring of ``[lon, lat]`` points."""
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _in_polygon(rings: Sequence[Ring], lat: float, lon: float) -> bool:
    """Inside the outer ring (the first) and outside every hole (the rest)."""
    if not rings or not _in_ring(rings[0], lat, lon):
        return False
    return not any(_in_ring(hole, lat, lon) for hole in rings[1:])


def _polygons(geometry: Mapping[str, Any]) -> list[Sequence[Ring]]:
    kind = geometry.get("type")
    coords = geometry.get("coordinates") or []
    if kind == "Polygon":
        return [coords]
    if kind == "MultiPolygon":
        return list(coords)
    raise ValueError(f"unsupported geometry type {kind!r}")


def point_in_geometry(geometry: Mapping[str, Any], lat: float, lon: float) -> bool:
    """True when the point lies inside a GeoJSON Polygon or MultiPolygon (holes excluded)."""
    return any(_in_polygon(rings, lat, lon) for rings in _polygons(geometry))


@dataclass(frozen=True)
class _Borough:
    name: str
    geometry: Mapping[str, Any]
    min_lat: float
    max_lat: float
    min_lon: float
    max_lon: float

    def contains(self, lat: float, lon: float) -> bool:
        if not (self.min_lat <= lat <= self.max_lat and self.min_lon <= lon <= self.max_lon):
            return False
        return point_in_geometry(self.geometry, lat, lon)


@cache
def _boroughs() -> tuple[_Borough, ...]:
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    out: list[_Borough] = []
    for feature in data["features"]:
        geometry = feature["geometry"]
        points = [p for rings in _polygons(geometry) for p in rings[0]]
        out.append(
            _Borough(
                name=feature["properties"][NAME_PROPERTY],
                geometry=geometry,
                min_lat=min(p[1] for p in points),
                max_lat=max(p[1] for p in points),
                min_lon=min(p[0] for p in points),
                max_lon=max(p[0] for p in points),
            )
        )
    return tuple(out)


def borough_at(lat: float, lon: float) -> str | None:
    """The borough whose polygon holds the point, spelled as ``cafes.borough``; else None."""
    for b in _boroughs():
        if b.contains(lat, lon):
            return b.name
    return None


__all__ = ["DATA_FILE", "borough_at", "point_in_geometry"]
