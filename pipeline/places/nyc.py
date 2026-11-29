"""NYC bounding box, query tiles and the borough lookup.

``borough_for`` takes the borough from the ZIP code when the ZIP names one; a ZIP
starting with 0 (out of state) gives None; otherwise the borough comes from the
coordinates (``boroughs.borough_at``, the NYC Open Data borough polygons). A point
outside ``NYC_BBOX`` is never in NYC. ``borough_for_zip`` is the ZIP-only lookup, for
callers with no real coordinates.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from pipeline.places.boroughs import borough_at


@dataclass(frozen=True)
class BBox:
    """A latitude/longitude box, edges inclusive. ``name`` labels a tile."""

    min_lat: float
    max_lat: float
    min_lon: float
    max_lon: float
    name: str = ""

    def contains(self, lat: float, lon: float) -> bool:
        """True when the point lies inside the box or on its edge."""
        return self.min_lat <= lat <= self.max_lat and self.min_lon <= lon <= self.max_lon


NYC_BBOX = BBox(min_lat=40.49, max_lat=40.92, min_lon=-74.27, max_lon=-73.68, name="nyc")

# Tile edges. Each tile is under 15 km a side (the Alexandria box limit is 100 km)
# so a dense tile pages through a few hundred cafes. Edges are shared exactly, so
# tiles meet only on their borders.
_LAT_EDGES = (40.49, 40.60, 40.71, 40.82, 40.92)
_LON_EDGES = (-74.27, -74.12, -73.97, -73.82, -73.68)

NYC_TILES: tuple[BBox, ...] = tuple(
    BBox(
        min_lat=_LAT_EDGES[i],
        max_lat=_LAT_EDGES[i + 1],
        min_lon=_LON_EDGES[j],
        max_lon=_LON_EDGES[j + 1],
        name=f"nyc-r{i + 1}c{j + 1}",
    )
    for i in range(len(_LAT_EDGES) - 1)
    for j in range(len(_LON_EDGES) - 1)
)

# ZIP to borough. Source: USPS three-digit ZIP prefixes for the New York City
# sectional centers (100-102 New York/Manhattan, 103 Staten Island, 104 Bronx,
# 112 Brooklyn, 111/113/114/116 Queens), checked against the NYC Department of
# Health "ZIP Code Tabulation Areas by borough" list on NYC Open Data. Prefix 110
# is shared with Nassau County (11001 Floral Park, 11003 Elmont, 11010 Franklin
# Square, ...), so only its Queens ZIPs are listed one by one. ZIPs that straddle
# the Queens/Nassau line (11001, 11040) are left out: most of their area is in
# Nassau. Marble Hill (10463, a Bronx ZIP) counts as Bronx.
_PREFIX_BOROUGH = {
    "100": "Manhattan",
    "101": "Manhattan",
    "102": "Manhattan",
    "103": "Staten Island",
    "104": "Bronx",
    "112": "Brooklyn",
    "111": "Queens",
    "113": "Queens",
    "114": "Queens",
    "116": "Queens",
}
_ZIP_BOROUGH = {
    "11004": "Queens",  # Glen Oaks
    "11005": "Queens",  # Floral Park (Queens side)
}


_ZIP5 = re.compile(r"(?<!\d)(\d{5})(?:-?\d{4})?(?!\d)")


def _zip5(zipcode: str | None) -> str | None:
    """The first ZIP of ``zipcode``: a run of exactly 5 digits, or a ZIP+4 (9 digits, or
    5-4 with a hyphen), as its first five (``NY 10009``, ``100091234`` -> ``10009``).
    """
    if zipcode is None:
        return None
    m = _ZIP5.search(zipcode)
    return m.group(1) if m else None


def borough_for_zip(zipcode: str | None) -> str | None:
    """Borough named by an NYC ZIP code alone, or None (no ZIP, or not an NYC ZIP)."""
    z = _zip5(zipcode)
    if z is None:
        return None
    return _ZIP_BOROUGH.get(z) or _PREFIX_BOROUGH.get(z[:3])


def borough_for(zipcode: str | None, lat: float, lon: float) -> str | None:
    """Borough name for a place, or None when it is not (provably) in NYC.

    An NYC ZIP decides; a ZIP starting with 0 (New Jersey, Connecticut, ...) gives None;
    without either (missing, unparseable, or a non-NYC New York ZIP such as Floral Park
    11001) the point's borough polygon does. Spelling matches ``cafes.borough``:
    Manhattan, Brooklyn, Queens, Bronx, Staten Island.
    """
    if not NYC_BBOX.contains(lat, lon):
        return None
    z = _zip5(zipcode)
    if z is not None and z.startswith("0"):
        return None
    return borough_for_zip(z) or borough_at(lat, lon)
