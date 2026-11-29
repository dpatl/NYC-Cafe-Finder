"""Acceptance tests for task 25: ``pipeline.matching.geo``.

Covers criterion 1 (``haversine_m``) and criterion 9 (``GridIndex.within`` equals brute
force). Assumed interface: ``GridIndex(cafes)`` takes an iterable of ``ExistingCafe``
and ``within(lat, lon, radius_m)`` returns the cafes (with coordinates) whose
``haversine_m`` distance is at most ``radius_m``.
"""

from __future__ import annotations

import importlib
import random
from collections.abc import Iterable
from typing import Any

import pytest


def _geo() -> Any:
    return importlib.import_module("pipeline.matching.geo")


def _cafe_match() -> Any:
    return importlib.import_module("pipeline.matching.cafe_match")


def _cafe(cid: int, lat: float | None, lon: float | None) -> Any:
    return _cafe_match().ExistingCafe(
        id=cid,
        name=f"Cafe {cid}",
        address=None,
        phone=None,
        website=None,
        latitude=lat,
        longitude=lon,
    )


def _ids(items: Iterable[Any]) -> set[int]:
    """Ids of what ``within`` returned; tolerates ``(cafe, distance)`` pairs."""
    out: set[int] = set()
    for item in items:
        cafe = item[0] if isinstance(item, tuple) else item
        out.add(cafe.id)
    return out


# Criterion 1: haversine distances.


def test_task25_criterion_1_haversine_same_point_is_zero() -> None:
    assert _geo().haversine_m(40.7265, -73.9866, 40.7265, -73.9866) == 0


def test_task25_criterion_1_times_square_to_empire_state() -> None:
    d = _geo().haversine_m(40.7580, -73.9855, 40.7484, -73.9857)
    assert d == pytest.approx(1067, abs=10)


def test_spec_haversine_is_symmetric() -> None:
    h = _geo().haversine_m
    assert h(40.7580, -73.9855, 40.7484, -73.9857) == pytest.approx(
        h(40.7484, -73.9857, 40.7580, -73.9855)
    )


# Criterion 9: GridIndex.within matches brute force (seeded).


def _random_cafes(rng: random.Random, n: int) -> list[Any]:
    # A box around lower Manhattan and north Brooklyn, about 4.5 km by 4.2 km, so a
    # 200 m radius usually finds several cafes and crosses cell borders.
    return [
        _cafe(i, rng.uniform(40.70, 40.74), rng.uniform(-74.01, -73.96)) for i in range(1, n + 1)
    ]


@pytest.mark.parametrize("radius", [200.0])
def test_task25_criterion_9_grid_within_equals_brute_force(radius: float) -> None:
    geo = _geo()
    rng = random.Random(25)
    cafes = _random_cafes(rng, 300)
    index = geo.GridIndex(cafes)
    nonempty = 0
    for _ in range(500):
        lat, lon = rng.uniform(40.70, 40.74), rng.uniform(-74.01, -73.96)
        expected = {
            c.id for c in cafes if geo.haversine_m(lat, lon, c.latitude, c.longitude) <= radius
        }
        got = _ids(index.within(lat, lon, radius))
        assert got == expected, (lat, lon)
        nonempty += bool(expected)
    assert nonempty > 50  # the fixture really exercises non-empty neighbourhoods


def test_spec_grid_within_radius_larger_than_a_cell() -> None:
    geo = _geo()
    rng = random.Random(2025)
    cafes = _random_cafes(rng, 300)
    index = geo.GridIndex(cafes)
    for _ in range(100):
        lat, lon = rng.uniform(40.70, 40.74), rng.uniform(-74.01, -73.96)
        expected = {
            c.id for c in cafes if geo.haversine_m(lat, lon, c.latitude, c.longitude) <= 700
        }
        assert _ids(index.within(lat, lon, 700)) == expected


def test_spec_grid_within_skips_cafes_without_coordinates() -> None:
    geo = _geo()
    index = geo.GridIndex([_cafe(1, 40.7270, -73.9862), _cafe(2, None, None)])
    assert _ids(index.within(40.7270, -73.9862, 200)) == {1}
