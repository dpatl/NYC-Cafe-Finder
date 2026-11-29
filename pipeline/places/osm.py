"""Map one OpenStreetMap Overpass element to a ``CafeCandidate``.

``OVERPASS_QUERY`` asks Overpass for every ``amenity=cafe`` and ``shop=coffee`` node,
way and relation in ``NYC_BBOX``, with tags and (for ways and relations) a ``center``.

| Candidate field | Source |
| --- | --- |
| ``source_id`` | ``"<type>/<id>"`` (``node/123``, ``way/456``, ``relation/321``) |
| ``name`` | ``tags.name`` (required, non-blank) |
| ``latitude`` / ``longitude`` | node ``lat``/``lon``, else ``center.lat``/``center.lon`` |
| ``address`` | ``"<addr:housenumber> <addr:street>"`` when both are present |
| ``zipcode`` | ``addr:postcode``; ``borough`` from ``nyc.borough_for`` |
| ``phone`` | ``phone``, else ``contact:phone``, normalised as for Overture |
| ``website`` | ``website``, else ``contact:website``, normalised as for Overture |
| ``opening_hours`` | ``opening_hours`` copied as is |
| ``operating_status`` | ``closed`` when ``opening_hours`` is ``closed``/``off``, else None |
| ``primary_category`` | ``policy.OSM_CATEGORIES`` (``cafe`` or ``coffee_shop``) |
| ``confidence`` | None (OSM has no confidence score) |
| ``raw`` | the element: ``type``, ``id``, coordinates and every tag under ``tags`` |

Attribute tags (``internet_access``, ``outdoor_seating``, ...) are only kept in
``raw``; nothing interprets them yet.
"""

from __future__ import annotations

import math
from collections.abc import Mapping

from pipeline.places.candidate import CafeCandidate, normalize_phone, normalize_website
from pipeline.places.nyc import NYC_BBOX, borough_for
from pipeline.places.policy import OSM_CATEGORIES, hours_mean_closed

_BBOX = f"{NYC_BBOX.min_lat},{NYC_BBOX.min_lon},{NYC_BBOX.max_lat},{NYC_BBOX.max_lon}"

OVERPASS_QUERY = (
    "[out:json][timeout:55];\n"
    "(\n"
    f'  nwr["amenity"="cafe"]({_BBOX});\n'
    f'  nwr["shop"="coffee"]({_BBOX});\n'
    ");\n"
    "out center tags;\n"
)

_TYPES = frozenset({"node", "way", "relation"})


def _str(value: object) -> str | None:
    """``value`` stripped if it is a non-blank string, else None."""
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def _float(value: object) -> float | None:
    """``value`` as a finite float if it is a real number (not a bool), else None."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    result = float(value)
    return result if math.isfinite(result) else None


def _coordinates(element: Mapping[str, object]) -> tuple[float, float] | None:
    """Node ``lat``/``lon``, else ``center``; None when missing or out of range."""
    lat, lon = _float(element.get("lat")), _float(element.get("lon"))
    if lat is None or lon is None:
        center = element.get("center")
        if not isinstance(center, Mapping):
            return None
        lat, lon = _float(center.get("lat")), _float(center.get("lon"))
    if lat is None or lon is None:
        return None
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return None
    return lat, lon


def _category(tags: Mapping[str, object]) -> str | None:
    for (key, value), category in OSM_CATEGORIES.items():
        if tags.get(key) == value:
            return category
    return None


def from_osm(element: object) -> CafeCandidate | None:
    """Return the candidate for ``element``, or None if id, name or coordinates are invalid.

    Never raises on malformed input.
    """
    if not isinstance(element, Mapping):
        return None
    kind = element.get("type")
    osm_id = element.get("id")
    tags = element.get("tags")
    if kind not in _TYPES or isinstance(osm_id, bool) or not isinstance(osm_id, int):
        return None
    if not isinstance(tags, Mapping):
        return None
    name = _str(tags.get("name"))
    coords = _coordinates(element)
    if name is None or coords is None:
        return None
    lat, lon = coords

    housenumber, street = _str(tags.get("addr:housenumber")), _str(tags.get("addr:street"))
    address = f"{housenumber} {street}" if housenumber and street else None
    zipcode = _str(tags.get("addr:postcode"))
    phone = _str(tags.get("phone")) or _str(tags.get("contact:phone"))
    website = _str(tags.get("website")) or _str(tags.get("contact:website"))
    opening_hours = _str(tags.get("opening_hours"))
    raw: dict[str, object] = {"type": kind, "id": osm_id, "tags": dict(tags)}
    for key in ("lat", "lon", "center"):
        if key in element:
            raw[key] = element[key]

    return CafeCandidate(
        source="osm",
        source_id=f"{kind}/{osm_id}",
        name=name,
        address=address,
        zipcode=zipcode,
        borough=borough_for(zipcode, lat, lon),
        phone=normalize_phone(phone),
        website=normalize_website(website),
        latitude=lat,
        longitude=lon,
        primary_category=_category(tags),
        alternate_categories=(),
        confidence=None,
        operating_status="closed" if hours_mean_closed(opening_hours) else None,
        brand=_str(tags.get("brand")),
        opening_hours=opening_hours,
        raw=raw,
    )
