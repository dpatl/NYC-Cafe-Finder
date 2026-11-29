"""Task 33 third review: an address hit only counts in a borough the hint names,
address hits need the sort ratio too, and more neighbourhood fixes (Manhattan Beach,
Brighton Beach, East Flatbush, "<area> Bridge" / "<area> River").

The four out-of-borough Starbucks rows copy real ``cafes`` rows (id, name, address,
borough, coordinates rounded); no live data is read.
"""

from __future__ import annotations

from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.mention_match import (
    RULE_ADDRESS,
    RULE_ADDRESS_OTHER_BOROUGH,
    build_index,
    match_mention,
)
from pipeline.matching.neighborhoods import Neighborhood, resolve_all, resolve_hint
from tests.mention_load_support import mention


def _cafe(id_: int, name: str, lat: float, lon: float, address: str, borough: str) -> ExistingCafe:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


SB_BROOKLYN_BROADWAY = _cafe(
    1746, "STARBUCKS COFFEE #50622", 40.7002, -73.9410, "774 BROADWAY", "Brooklyn"
)
SB_BRONX_BROADWAY = _cafe(1681, "STARBUCKS", 40.8774, -73.9059, "5520 BROADWAY", "Bronx")
SB_ASTORIA = _cafe(1855, "STARBUCKS", 40.7619, -73.9253, "31-01 BROADWAY", "Queens")
SB_BENSONHURST = _cafe(1657, "STARBUCKS", 40.6195, -73.9897, "6423 18 AVENUE", "Brooklyn")
# Illustrative branches inside the hinted neighbourhoods (ids made up), so the hint
# has a local chain branch as real data does.
SB_NOHO = _cafe(1700, "STARBUCKS", 40.7290, -73.9930, "13 ASTOR PLACE", "Manhattan")
SB_WASH_HEIGHTS = _cafe(1701, "STARBUCKS", 40.8420, -73.9390, "3938 BROADWAY", "Manhattan")
SB_PARK_SLOPE = _cafe(1702, "STARBUCKS", 40.6725, -73.9775, "164 7 AVENUE", "Brooklyn")
SB_FIDI = _cafe(1703, "STARBUCKS", 40.7070, -74.0090, "55 BROAD STREET", "Manhattan")

STARBUCKS = [
    SB_BROOKLYN_BROADWAY,
    SB_BRONX_BROADWAY,
    SB_ASTORIA,
    SB_BENSONHURST,
    SB_NOHO,
    SB_WASH_HEIGHTS,
    SB_PARK_SLOPE,
    SB_FIDI,
]


def _match(name: str, hint: str | None, borough: str | None, address: str | None) -> Any:
    m = mention(name, hint, borough=borough, address_hint=address)
    return match_mention(m, build_index(STARBUCKS))


@pytest.mark.parametrize(
    ("hint", "borough", "address", "elsewhere"),
    [
        ("NoHo", "Manhattan", "774 Broadway", SB_BROOKLYN_BROADWAY),
        ("Washington Heights", "Manhattan", "5520 Broadway", SB_BRONX_BROADWAY),
        ("Park Slope", "Brooklyn", "31-01 Broadway", SB_ASTORIA),
        ("Financial District", "Manhattan", "6423 18 Avenue", SB_BENSONHURST),
        ("Greenwich Village", None, "774 Broadway", SB_BROOKLYN_BROADWAY),
    ],
)
def test_review3_same_address_in_another_borough_does_not_auto_match(
    hint: str, borough: str | None, address: str, elsewhere: ExistingCafe
) -> None:
    result = _match("Starbucks", hint, borough, address)
    assert result.needs_review is True
    assert result.cafe_id is None
    assert result.reasons["rule"] == RULE_ADDRESS_OTHER_BOROUGH
    assert result.cafe_id != elsewhere.id


def test_review3_same_address_in_the_hinted_borough_still_auto_matches() -> None:
    result = _match("Starbucks", "Bushwick", "Brooklyn", "774 Broadway")
    assert result.cafe_id == SB_BROOKLYN_BROADWAY.id
    assert result.needs_review is False
    assert result.reasons["rule"] == RULE_ADDRESS


def test_review3_address_hit_with_only_a_borough_hint() -> None:
    result = _match("Starbucks", None, "Queens", "31-01 Broadway")
    assert result.cafe_id == SB_ASTORIA.id
    assert result.reasons["rule"] == RULE_ADDRESS
    other = _match("Starbucks", None, "Manhattan", "31-01 Broadway")
    assert other.needs_review is True and other.cafe_id is None


def test_review3_no_hint_with_an_address_still_needs_review() -> None:
    result = _match("Starbucks", None, None, "31-01 Broadway")
    assert result.needs_review is True


def test_review3_subset_name_is_not_an_address_hit() -> None:
    """ "Joe" vs "Joe & The Juice": token_set 100 but token_sort far below 92."""
    juice = _cafe(601, "JOE & THE JUICE", 40.7358, -74.0036, "67 8 AVENUE", "Manhattan")
    m = mention("Joe", "West Village", borough="Manhattan", address_hint="67 8th Ave")
    result = match_mention(m, build_index([juice]))
    assert result.reasons["rule"] != RULE_ADDRESS
    assert result.needs_review is True


# --- Neighbourhoods -------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "name", "borough"),
    [
        ("Manhattan Beach", "Manhattan Beach", "Brooklyn"),
        ("Brighton Beach", "Brighton Beach", "Brooklyn"),
        ("East Flatbush", "East Flatbush", "Brooklyn"),
        ("Williamsburg Bridge, LES", "Lower East Side", "Manhattan"),
    ],
)
def test_review3_neighbourhood_fixes(text: str, name: str, borough: str) -> None:
    area = resolve_hint(text)
    assert isinstance(area, Neighborhood)
    assert (area.name, area.borough) == (name, borough)
    assert [a.name for a in resolve_all(text)] == [name]


@pytest.mark.parametrize("text", ["Williamsburg Bridge", "Harlem River", "near the Harlem River"])
def test_review3_bridges_and_rivers_are_not_areas(text: str) -> None:
    assert resolve_hint(text) is None
    assert resolve_all(text) == []
