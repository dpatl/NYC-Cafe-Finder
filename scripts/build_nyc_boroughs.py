"""Build ``pipeline/places/data/nyc_boroughs.geojson`` from the NYC Open Data export.

Source: NYC Open Data, "Borough Boundaries (water areas included)", dataset
``wh2p-dxnf`` (NYC Open Data Terms of Use; attribution: NYC Department of City
Planning), GeoJSON export from
https://data.cityofnewyork.us/api/geospatial/wh2p-dxnf?method=export&format=GeoJSON

Usage::

    curl -o raw.geojson "<export URL above>"
    python scripts/build_nyc_boroughs.py raw.geojson pipeline/places/data/nyc_boroughs.geojson

The export is already small (about 140 KB), so no line simplification is applied
(tolerance 0). The script keeps only the ``boroname`` and ``borocode`` properties,
rounds coordinates to 5 decimals (about 1 m) and drops consecutive repeated points
that rounding creates. Standard library only.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

DECIMALS = 5
KEEP_PROPERTIES = ("boroname", "borocode")
BOROUGHS = {"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"}


def _ring(ring: list[list[float]]) -> list[list[float]]:
    out: list[list[float]] = []
    for lon, lat in (p[:2] for p in ring):
        point = [round(lon, DECIMALS), round(lat, DECIMALS)]
        if not out or out[-1] != point:
            out.append(point)
    if out[0] != out[-1]:
        out.append(out[0])
    if len(out) < 4:
        raise ValueError("a ring collapsed to fewer than four points")
    return out


def _polygon(rings: list[list[list[float]]]) -> list[list[list[float]]]:
    return [_ring(r) for r in rings]


def _geometry(geometry: dict[str, Any]) -> dict[str, Any]:
    kind = geometry["type"]
    if kind == "Polygon":
        return {"type": kind, "coordinates": _polygon(geometry["coordinates"])}
    if kind == "MultiPolygon":
        return {"type": kind, "coordinates": [_polygon(p) for p in geometry["coordinates"]]}
    raise ValueError(f"unexpected geometry type {kind}")


def build(raw: dict[str, Any]) -> dict[str, Any]:
    """The committed FeatureCollection for the raw export ``raw``."""
    features: list[dict[str, Any]] = []
    for f in raw["features"]:
        props = {k: f["properties"][k] for k in KEEP_PROPERTIES}
        if props["boroname"] not in BOROUGHS:
            raise ValueError(f"unexpected borough name {props['boroname']!r}")
        geometry = _geometry(f["geometry"])
        features.append({"type": "Feature", "properties": props, "geometry": geometry})
    features.sort(key=lambda f: f["properties"]["borocode"])
    if len(features) != 5:
        raise ValueError(f"expected 5 boroughs, got {len(features)}")
    return {
        "type": "FeatureCollection",
        "source": (
            "NYC Open Data, Borough Boundaries (water areas included), dataset wh2p-dxnf; "
            "NYC Open Data Terms of Use; attribution: NYC Department of City Planning; "
            "downloaded 2026-11-29; coordinates rounded to 5 decimals, no simplification"
        ),
        "features": features,
    }


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    raw = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
    out = build(raw)
    text = json.dumps(out, separators=(",", ":"))
    Path(argv[2]).write_text(text + "\n", encoding="utf-8")
    print(f"wrote {argv[2]}: {len(text)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
