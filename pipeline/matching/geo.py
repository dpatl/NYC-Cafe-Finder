"""Great-circle distances and a grid index for finding nearby cafes."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable
from typing import Protocol

from pipeline.matching.normalize import street_key
from pipeline.places.candidate import normalize_phone

EARTH_RADIUS_M = 6_371_000.0
CELL_SIZE_M = 200.0
M_PER_DEG_LAT = EARTH_RADIUS_M * math.pi / 180.0
# Cells are sized for New York; any latitude still works, cells just get narrower.
REFERENCE_LAT = 40.7
_MIN_COS = 1e-6


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance in metres between two WGS84 points on a spherical earth."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


class Locatable(Protocol):
    """What ``GridIndex`` needs from a cafe record."""

    @property
    def phone(self) -> str | None: ...

    @property
    def address(self) -> str | None: ...

    @property
    def latitude(self) -> float | None: ...

    @property
    def longitude(self) -> float | None: ...


class GridIndex[T: Locatable]:
    """Cafes bucketed into ~200 m cells, plus lookups by phone and street key.

    Cafes without coordinates are kept for ``by_phone`` and ``by_street_key`` but are
    never returned by ``within``.
    """

    def __init__(self, cafes: Iterable[T]) -> None:
        self.cafes: tuple[T, ...] = tuple(cafes)
        self._dlat = CELL_SIZE_M / M_PER_DEG_LAT
        self._dlon = CELL_SIZE_M / (M_PER_DEG_LAT * math.cos(math.radians(REFERENCE_LAT)))
        self._cells: dict[tuple[int, int], list[T]] = defaultdict(list)
        self._by_phone: dict[str, list[T]] = defaultdict(list)
        self._by_street: dict[str, list[T]] = defaultdict(list)
        for cafe in self.cafes:
            if cafe.latitude is not None and cafe.longitude is not None:
                self._cells[self._cell(cafe.latitude, cafe.longitude)].append(cafe)
            phone = normalize_phone(cafe.phone)
            if phone is not None:
                self._by_phone[phone].append(cafe)
            key = street_key(cafe.address)
            if key is not None:
                self._by_street[key].append(cafe)

    def _cell(self, lat: float, lon: float) -> tuple[int, int]:
        return (math.floor(lat / self._dlat), math.floor(lon / self._dlon))

    def within(self, lat: float, lon: float, radius_m: float) -> list[tuple[T, float]]:
        """Cafes with coordinates at most ``radius_m`` away, as ``(cafe, distance_m)``.

        Sorted by distance. The cell scan uses a bounding box that always contains the
        circle; ``haversine_m`` then decides exactly.
        """
        dlat = radius_m / M_PER_DEG_LAT * 1.001
        edge = min(90.0, abs(lat) + dlat)
        cos_edge = max(math.cos(math.radians(edge)), _MIN_COS)
        dlon = min(180.0, dlat / cos_edge)
        lat_lo, lon_lo = self._cell(lat - dlat, lon - dlon)
        lat_hi, lon_hi = self._cell(lat + dlat, lon + dlon)
        found: list[tuple[T, float]] = []
        if (lat_hi - lat_lo + 1) * (lon_hi - lon_lo + 1) > len(self._cells):
            candidates: Iterable[T] = (c for cell in self._cells.values() for c in cell)
        else:
            candidates = (
                c
                for i in range(lat_lo, lat_hi + 1)
                for j in range(lon_lo, lon_hi + 1)
                for c in self._cells.get((i, j), ())
            )
        for cafe in candidates:
            assert cafe.latitude is not None and cafe.longitude is not None
            d = haversine_m(lat, lon, cafe.latitude, cafe.longitude)
            if d <= radius_m:
                found.append((cafe, d))
        found.sort(key=lambda pair: pair[1])
        return found

    def by_phone(self, phone: str | None) -> list[T]:
        """Cafes whose normalised phone equals ``normalize_phone(phone)``."""
        key = normalize_phone(phone)
        return list(self._by_phone.get(key, ())) if key is not None else []

    def phone_count(self, phone: str | None) -> int:
        """How many indexed cafes share ``normalize_phone(phone)`` (0 when it is invalid)."""
        key = normalize_phone(phone)
        return len(self._by_phone.get(key, ())) if key is not None else 0

    def by_street_key(self, address: str | None) -> list[T]:
        """Cafes whose ``street_key`` equals ``street_key(address)``."""
        key = street_key(address)
        return list(self._by_street.get(key, ())) if key is not None else []
