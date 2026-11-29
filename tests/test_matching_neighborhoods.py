"""Acceptance tests for task 33, criterion 1 and the spec for
``pipeline.matching.neighborhoods`` (``NEIGHBORHOODS`` and ``resolve_hint``).

Interfaces assumed are described in ``tests/mention_load_support.py``.
"""

from __future__ import annotations

from typing import Any

import pytest

from pipeline.matching.geo import haversine_m
from pipeline.places.nyc import NYC_BBOX
from tests.mention_load_support import (
    all_neighborhoods,
    area_name,
    centroid,
    fold,
    neighborhoods,
)

BOROUGHS = {"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"}


def _resolve(text: str) -> Any:
    return neighborhoods().resolve_hint(text)


def _is_neighborhood(area: object) -> bool:
    return isinstance(area, neighborhoods().Neighborhood)


def _borough_of(area: Any) -> str:
    if _is_neighborhood(area):
        return area_name(area.borough)
    return area_name(area)


# --- Criterion 1 -----------------------------------------------------------------


def test_criterion_1_les_aliases_resolve_to_the_same_neighborhood() -> None:
    les = _resolve("LES")
    assert les is not None and _is_neighborhood(les)
    assert _resolve("lower east side") == les
    assert _resolve("Lower East Side, Manhattan") == les
    assert fold(area_name(les)) == "lowereastside"
    assert _borough_of(les) == "Manhattan"


def test_criterion_1_bed_stuy_is_bedford_stuyvesant_in_brooklyn() -> None:
    area = _resolve("Bed-Stuy")
    assert area is not None and _is_neighborhood(area)
    assert fold(area_name(area)) == "bedfordstuyvesant"
    assert _borough_of(area) == "Brooklyn"


def test_criterion_1_unknown_text_is_none() -> None:
    assert _resolve("somewhere nice") is None


# --- Spec: aliases, normalisation, containment, ZIPs, boroughs ------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("BedStuy", "bedfordstuyvesant"),
        ("Bedford-Stuyvesant", "bedfordstuyvesant"),
        ("bed stuy", "bedfordstuyvesant"),
        ("Billyburg", "williamsburg"),
        ("Williamsburg", "williamsburg"),
        ("  lower   EAST side ", "lowereastside"),
        ("East Village", "eastvillage"),
        ("West Village", "westvillage"),
        ("the West Village, NYC", "westvillage"),
    ],
)
def test_spec_aliases_resolve_after_normalization(text: str, expected: str) -> None:
    area = _resolve(text)
    assert area is not None and _is_neighborhood(area), text
    assert fold(area_name(area)) == expected


def test_spec_east_and_west_village_are_different_neighborhoods() -> None:
    assert _resolve("East Village") != _resolve("West Village")


def test_spec_contained_alias_needs_word_boundaries() -> None:
    """``les`` inside ``tables`` is not the Lower East Side."""
    assert _resolve("great tables and vibes") is None


@pytest.mark.parametrize("text", ["", "   ", "a cafe", "near the river"])
def test_spec_non_place_text_is_none(text: str) -> None:
    assert _resolve(text) is None


@pytest.mark.parametrize(
    ("text", "borough"),
    [("Brooklyn", "Brooklyn"), ("queens", "Queens"), ("Staten Island", "Staten Island")],
)
def test_spec_borough_names_resolve_to_a_borough(text: str, borough: str) -> None:
    area = _resolve(text)
    assert area is not None
    assert not _is_neighborhood(area)
    assert area_name(area) == borough


@pytest.mark.parametrize(
    ("zipcode", "borough"),
    [("10003", "Manhattan"), ("11211", "Brooklyn"), ("11101", "Queens"), ("10451", "Bronx")],
)
def test_spec_zip_codes_resolve_via_places_nyc(zipcode: str, borough: str) -> None:
    area = _resolve(zipcode)
    assert area is not None
    assert _borough_of(area) == borough


def test_spec_non_nyc_zip_is_none() -> None:
    assert _resolve("07030") is None  # Hoboken, NJ


# --- Spec: the table itself -------------------------------------------------------


def test_spec_about_eighty_neighborhoods_across_all_five_boroughs() -> None:
    hoods = all_neighborhoods()
    assert 60 <= len(hoods) <= 120
    by_borough: dict[str, int] = {}
    for n in hoods:
        b = area_name(n.borough)
        by_borough[b] = by_borough.get(b, 0) + 1
    assert set(by_borough) == BOROUGHS
    # Detail where the cafes are: Manhattan, north/west Brooklyn, western Queens.
    assert by_borough["Manhattan"] >= 20
    assert by_borough["Brooklyn"] >= 12
    assert by_borough["Queens"] >= 6


def test_spec_every_neighborhood_has_a_plausible_centroid_radius_and_aliases() -> None:
    for n in all_neighborhoods():
        lat, lon = centroid(n)
        assert NYC_BBOX.contains(lat, lon), n
        assert 150 <= float(n.radius_m) <= 6000, n
        assert isinstance(n.name, str) and n.name
        assert all(isinstance(a, str) and a for a in n.aliases), n


def test_spec_no_alias_names_two_neighborhoods() -> None:
    seen: dict[str, str] = {}
    for n in all_neighborhoods():
        for alias in [n.name, *n.aliases]:
            key = fold(alias)
            assert seen.setdefault(key, n.name) == n.name, (alias, seen[key], n.name)


@pytest.mark.parametrize(
    ("hint", "lat", "lon", "borough"),
    [
        ("East Village", 40.7265, -73.9815, "Manhattan"),
        ("Williamsburg", 40.7081, -73.9571, "Brooklyn"),
        ("Astoria", 40.7644, -73.9235, "Queens"),
        ("Long Island City", 40.7447, -73.9485, "Queens"),
        ("Greenpoint", 40.7304, -73.9515, "Brooklyn"),
        ("Bushwick", 40.6944, -73.9213, "Brooklyn"),
    ],
)
def test_spec_known_neighborhoods_are_roughly_where_they_should_be(
    hint: str, lat: float, lon: float, borough: str
) -> None:
    area = _resolve(hint)
    assert area is not None and _is_neighborhood(area), hint
    c_lat, c_lon = centroid(area)
    assert haversine_m(c_lat, c_lon, lat, lon) <= 1500
    assert _borough_of(area) == borough


def test_spec_module_documents_coordinates_as_approximate() -> None:
    doc = neighborhoods().__doc__ or ""
    assert "approximate" in doc.lower()
