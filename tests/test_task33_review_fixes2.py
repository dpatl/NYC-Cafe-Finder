"""Task 33 second review: address conflicts, street-name aliases, fuzzy chains, the
candidate's own borough, other branches in the same borough, and six more
neighbourhoods.

Fixture cafes copy the shape of real ``cafes`` rows the reviewer found (names,
addresses and boroughs as stored, coordinates rounded from public maps); no live
data is read.
"""

from __future__ import annotations

from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.mention_match import (
    RULE_ADDRESS,
    RULE_ADDRESS_CONFLICT,
    RULE_BOROUGH_MISMATCH,
    RULE_OTHER_BRANCH,
    build_index,
    match_mention,
)
from pipeline.matching.neighborhoods import Neighborhood, resolve_all, resolve_hint
from tests.mention_load_support import mention


def _cafe(id_: int, name: str, lat: float, lon: float, address: str, borough: str) -> ExistingCafe:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


COFFEE_LAND_FRANKLIN = _cafe(
    507, "COFFEE LAND", 40.6738, -73.9570, "718 FRANKLIN AVENUE", "Brooklyn"
)
COFFEE_LAND_GRAND = _cafe(508, "COFFEE LAND", 40.6830, -73.9628, "450 GRAND AVENUE", "Brooklyn")
SWEETBEE_FULTON = _cafe(
    1944, "SWEETBEE COFFEE", 40.6826, -73.9590, "1039A FULTON STREET", "Brooklyn"
)
SWEETBEE_DEAN = _cafe(1945, "SWEETBEE COFFEE", 40.6800, -73.9690, "634 DEAN STREET", "Brooklyn")
CHASHNI_CONEY = _cafe(
    449, "CHASHNI BUBBLE TEA", 40.6300, -73.9660, "1061 CONEY ISLAND AVENUE", "Brooklyn"
)
CHASHNI_AVE_N = _cafe(450, "CHASHNI BUBBLE TEA", 40.6175, -73.9230, "5814 AVENUE N", "Brooklyn")
MOGE = [
    _cafe(1295, "MOGE TEE", 40.7205, -73.8445, "70-15 AUSTIN STREET", "Queens"),
    _cafe(1296, "MOGE TEE", 40.7570, -73.8300, "42-35 MAIN STREET", "Queens"),
    _cafe(1297, "MOGE TEA", 40.7614, -73.7700, "43-19 BELL BOULEVARD", "Queens"),
    _cafe(1298, "MOGEE TEA", 40.7390, -73.7860, "61-12 182 STREET", "Queens"),
    _cafe(1299, "MOGE TEE", 40.7175, -73.9585, "76 NORTH 4 STREET", "Brooklyn"),
]
KUNG_FU = [
    _cafe(1059, "KUNG FU TEA", 40.6095, -73.9205, "5100 KINGS PLAZA", "Brooklyn"),
    _cafe(1066, "KUNGFU TEA", 40.6265, -74.1300, "1267 FOREST AVENUE", "Staten Island"),
    _cafe(1077, "KUNGFU TEA", 40.7610, -73.7695, "42-21 BELL BOULEVARD", "Queens"),
]
BROOKLYN_PERK = _cafe(294, "BROOKLYN PERK", 40.6600, -73.9600, "605 FLATBUSH AVENUE", "Brooklyn")
BROOKLYN_PERK_PARKSIDE = _cafe(
    295, "BROOKLYN PERK COFFEE", 40.6545, -73.9620, "206 PARKSIDE AVENUE", "Brooklyn"
)
MILK_AND_PULL_BK = _cafe(
    1272, "MILK & PULL", 40.6810, -73.9380, "348 MALCOLM X BOULEVARD", "Brooklyn"
)
MILK_AND_PULL_QNS = _cafe(1273, "MILK & PULL", 40.7030, -73.9070, "778 SENECA AVENUE", "Queens")

ALL = [
    COFFEE_LAND_FRANKLIN,
    COFFEE_LAND_GRAND,
    SWEETBEE_FULTON,
    SWEETBEE_DEAN,
    CHASHNI_CONEY,
    CHASHNI_AVE_N,
    *MOGE,
    *KUNG_FU,
    BROOKLYN_PERK,
    BROOKLYN_PERK_PARKSIDE,
    MILK_AND_PULL_BK,
    MILK_AND_PULL_QNS,
]


def _match(
    name: str,
    hint: str | None,
    borough: str | None = None,
    address: str | None = None,
    cafes: list[ExistingCafe] | None = None,
) -> Any:
    m = mention(name, hint, borough=borough, address_hint=address)
    return match_mention(m, build_index(ALL if cafes is None else cafes))


# --- 1. Address hints ----------------------------------------------------------


@pytest.mark.parametrize(
    ("name", "hint", "borough", "address", "expected"),
    [
        ("Coffee Land", "Prospect Heights", "Brooklyn", "718 Franklin Ave", 507),
        ("Sweetbee", "Prospect Heights", None, "1039 Fulton St", 1944),
        ("Chashni Bubble Tea", "Midwood", "Brooklyn", "5814 Avenue N", 450),
        ("Mogee Tea", "Bayside", "Queens", "61-12 182 St", 1298),
    ],
)
def test_review2_address_hint_picks_the_addressed_branch(
    name: str, hint: str, borough: str | None, address: str, expected: int
) -> None:
    result = _match(name, hint, borough, address)
    assert result.cafe_id == expected
    assert result.needs_review is False
    assert result.reasons["rule"] == RULE_ADDRESS


def test_review2_address_branch_outside_the_circle_is_still_found() -> None:
    """718 Franklin Ave lies outside the Prospect Heights circle; 450 Grand Ave inside."""
    result = _match("Coffee Land", "Prospect Heights", None, "718 Franklin Ave")
    assert 507 in {c["cafe_id"] for c in result.candidates}


def test_review2_differing_address_blocks_the_name_match() -> None:
    """Only the Dean St branch is indexed; the hint says 1039 Fulton St."""
    result = _match("Sweetbee", "Prospect Heights", None, "1039 Fulton St", [SWEETBEE_DEAN])
    assert result.needs_review is True
    assert result.cafe_id is None
    assert result.reasons["rule"] == RULE_ADDRESS_CONFLICT


# --- Other branch in the same borough ----------------------------------------


@pytest.mark.parametrize(
    ("name", "hint"),
    [
        ("Coffee Land", "Prospect Heights"),
        ("Sweetbee Coffee", "Prospect Heights"),
        ("Chashni Bubble Tea", "Midwood"),
        ("Brooklyn Perk", "Flatbush"),
    ],
)
def test_review2_two_branches_in_one_borough_need_review_without_address(
    name: str, hint: str
) -> None:
    result = _match(name, hint)
    assert result.needs_review is True
    assert result.reasons["rule"] == RULE_OTHER_BRANCH


# --- 2. Street names are not neighbourhoods ------------------------------------


@pytest.mark.parametrize(
    "text", ["Flatbush Ave", "on Flatbush Ave near the park", "Rockaway Beach Blvd", "Queens Blvd"]
)
def test_review2_street_names_do_not_resolve(text: str) -> None:
    assert resolve_hint(text) is None
    assert resolve_all(text) == []


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Bedford Ave, Bed-Stuy", "Bedford-Stuyvesant"),
        ("Queens Blvd, Forest Hills", "Forest Hills"),
        ("Greenpoint Ave, Sunnyside", "Sunnyside"),
        ("Flatbush", "Flatbush"),
        ("Rockaway", "Rockaway"),
    ],
)
def test_review2_street_then_neighbourhood_resolves_to_the_neighbourhood(
    text: str, expected: str
) -> None:
    area = resolve_hint(text)
    assert isinstance(area, Neighborhood) and area.name == expected
    assert [a.name for a in resolve_all(text)] == [expected]


def test_review2_brooklyn_perk_on_flatbush_ave_does_not_auto_match_parkside() -> None:
    for hint, borough in (("Flatbush Ave", None), ("on Flatbush Ave near the park", "Brooklyn")):
        result = _match("Brooklyn Perk", hint, borough)
        assert result.needs_review is True


# --- Fuzzy chains --------------------------------------------------------------


def test_review2_spelling_variants_form_one_chain() -> None:
    result = _match("Mogee Tea", "Bayside")
    assert result.reasons["chain"] is True
    assert result.needs_review is True
    result = _match("Kung Fu Tea", "Bayside", cafes=KUNG_FU)
    assert result.reasons["chain"] is True
    assert result.needs_review is True


def test_review2_distinct_names_are_not_grouped() -> None:
    assert _match("Coffee Land", "Prospect Heights").reasons["chain"] is False


# --- Candidate's own borough ---------------------------------------------------


def test_review2_cafe_in_another_borough_inside_the_circle_needs_review() -> None:
    """778 Seneca Ave is Ridgewood, Queens, but inside the rough Bushwick circle."""
    result = _match("Milk & Pull", "Bushwick")
    assert result.needs_review is True
    assert result.reasons["rule"] == RULE_BOROUGH_MISMATCH


def test_review2_cafe_in_its_own_neighbourhood_still_auto_matches() -> None:
    result = _match("Milk and Pull", "Ridgewood", "Queens")
    assert result.cafe_id == MILK_AND_PULL_QNS.id
    assert result.needs_review is False


# --- New neighbourhoods --------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "borough"),
    [
        ("Midwood", "Brooklyn"),
        ("Sheepshead Bay", "Brooklyn"),
        ("Bensonhurst", "Brooklyn"),
        ("Cypress Hills", "Brooklyn"),
        ("Fresh Meadows", "Queens"),
        ("Morris Park", "Bronx"),
    ],
)
def test_review2_new_neighbourhoods(text: str, borough: str) -> None:
    area = resolve_hint(text)
    assert isinstance(area, Neighborhood)
    assert area.name == text and area.borough == borough
