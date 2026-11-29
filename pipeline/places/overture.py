"""Map one Overture place record to a ``CafeCandidate``.

Three record shapes are accepted: Alexandria ``places_in_bbox``, the Overture
parquet release before September 2026 (``names``/``categories``), and the parquet
release from September 2026 (``categories`` replaced by ``basic_category`` and
``taxonomy``). For each field the sources are tried in the order listed.

| Candidate field | Sources, in order |
| --- | --- |
| ``source_id`` | ``id`` |
| ``name`` | ``name``, ``names.primary`` |
| ``primary_category`` | ``category``, ``categories.primary``, ``taxonomy.primary``, |
| | ``basic_category`` |
| ``alternate_categories`` | ``alternate_categories``, ``categories.alternate``, |
| | ``taxonomy.alternates``, then the hierarchy (``category_hierarchy`` or |
| | ``taxonomy.hierarchy``) without the primary category; else ``()`` |
| ``address`` / ``zipcode`` | ``addresses[0].freeform`` / ``addresses[0].postcode`` |
| ``phone`` / ``website`` | first of ``phones`` / ``websites``, normalised |
| ``latitude`` / ``longitude`` | top-level ``latitude`` / ``longitude`` (parquet: as |
| | selected by the DuckDB query); must be in -90..90 / -180..180 |
| ``confidence``, ``operating_status`` | same names |
| ``brand`` | ``brand.names.primary`` |
| ``opening_hours`` | ``opening_hours`` if a string (Overture has none today) |

``borough`` comes from ``nyc.borough_for(zipcode, lat, lon)`` and ``raw`` is the
input record. The hierarchy fallback lets the policy see that a place sits under
``coffee_shop``/``cafe`` when no explicit alternates exist; ``CafeCandidate`` has
no hierarchy field, so the hierarchy is folded into ``alternate_categories``.
"""

from __future__ import annotations

import math
from collections.abc import Mapping

from pipeline.places.candidate import CafeCandidate, normalize_phone, normalize_website
from pipeline.places.nyc import borough_for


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


def _mapping(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def _first(value: object) -> object:
    """The first element of a list or tuple, else None."""
    if isinstance(value, list | tuple) and value:
        return value[0]
    return None


def _str_tuple(value: object) -> tuple[str, ...]:
    if not isinstance(value, list | tuple):
        return ()
    return tuple(s for s in (_str(v) for v in value) if s is not None)


def from_overture(record: Mapping[str, object]) -> CafeCandidate | None:
    """Return the candidate for ``record``, or None if id, name or coordinates are invalid.

    Never raises on malformed input.
    """
    if not isinstance(record, Mapping):
        return None
    source_id = _str(record.get("id"))
    name = _str(record.get("name")) or _str(_mapping(record.get("names")).get("primary"))
    lat = _float(record.get("latitude"))
    lon = _float(record.get("longitude"))
    if source_id is None or name is None or lat is None or lon is None:
        return None
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return None

    categories = _mapping(record.get("categories"))
    taxonomy = _mapping(record.get("taxonomy"))
    primary_category = (
        _str(record.get("category"))
        or _str(categories.get("primary"))
        or _str(taxonomy.get("primary"))
        or _str(record.get("basic_category"))
    )
    hierarchy = _str_tuple(record.get("category_hierarchy")) or _str_tuple(
        taxonomy.get("hierarchy")
    )
    alternates = (
        _str_tuple(record.get("alternate_categories"))
        or _str_tuple(categories.get("alternate"))
        or _str_tuple(taxonomy.get("alternates"))
        or tuple(c for c in hierarchy if c != primary_category)
    )
    address = _mapping(_first(record.get("addresses")))
    zipcode = _str(address.get("postcode"))
    phone = _str(_first(record.get("phones")))
    website = _str(_first(record.get("websites")))
    brand = _str(_mapping(_mapping(record.get("brand")).get("names")).get("primary"))

    return CafeCandidate(
        source="overture",
        source_id=source_id,
        name=name,
        address=_str(address.get("freeform")),
        zipcode=zipcode,
        borough=borough_for(zipcode, lat, lon),
        phone=normalize_phone(phone),
        website=normalize_website(website),
        latitude=lat,
        longitude=lon,
        primary_category=primary_category,
        alternate_categories=alternates,
        confidence=_float(record.get("confidence")),
        operating_status=_str(record.get("operating_status")),
        brand=brand,
        opening_hours=_str(record.get("opening_hours")),
        raw=record,
    )
