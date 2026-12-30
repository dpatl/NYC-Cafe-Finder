"""Map one DOHMH inspection record (``_cafes_raw.payload``) to a ``CafeCandidate``.

Pure, offline code for the places build. ``source_id`` is ``camis``, ``name`` is ``dba``,
``address`` is ``<building> <street>`` with runs of spaces made one (the street alone when
there is no building; None without a street), ``borough`` is ``boro`` when it names one of
the five boroughs, ``phone`` is normalised to 10 digits and ``raw`` is the input record.
``0, 0`` is the extract's "unknown" point, so such a record gives no candidate.
"""

from __future__ import annotations

import math
from collections.abc import Mapping

from pipeline.places.candidate import CafeCandidate, normalize_phone
from pipeline.places.policy import NYC_BOROUGHS


def _str(value: object) -> str | None:
    """``value`` stripped if it is a non-blank string, else None."""
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def _coordinate(value: object, limit: float) -> float | None:
    """``value`` (number or numeric text) as a float within ``-limit..limit``, else None."""
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        return None
    try:
        number = float(value)
    except (ValueError, OverflowError):
        return None
    return number if math.isfinite(number) and -limit <= number <= limit else None


def from_dohmh(record: object) -> CafeCandidate | None:
    """Return the candidate for ``record``, or None if camis, dba or the point is unusable.

    Never raises on malformed input.
    """
    if not isinstance(record, Mapping):
        return None
    source_id = _str(record.get("camis"))
    name = _str(record.get("dba"))
    lat = _coordinate(record.get("latitude"), 90.0)
    lon = _coordinate(record.get("longitude"), 180.0)
    if source_id is None or name is None or lat is None or lon is None or lat == lon == 0:
        return None
    street = _str(record.get("street"))
    address = None
    if street is not None:
        address = " ".join(f"{_str(record.get('building')) or ''} {street}".split())
    boro = _str(record.get("boro"))
    return CafeCandidate(
        source="dohmh",
        source_id=source_id,
        name=name,
        address=address,
        zipcode=_str(record.get("zipcode")),
        borough=boro if boro in NYC_BOROUGHS else None,
        phone=normalize_phone(_str(record.get("phone"))),
        website=None,
        latitude=lat,
        longitude=lon,
        primary_category=None,
        alternate_categories=(),
        confidence=None,
        operating_status=None,
        brand=None,
        opening_hours=None,
        raw=record,
    )
