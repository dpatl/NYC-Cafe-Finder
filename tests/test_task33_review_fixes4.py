"""Task 33 fourth review: generic names, branches with an unknown borough, landmark
words after an area name, neighbourhood names found in several boroughs, and numeric
branch suffixes in chain groups.

Fixture rows copy the shape of real ``cafes`` rows the reviewer found (id, name,
address, borough, coordinates rounded); the FOO BAR rows are the reviewer's synthetic
repro. No live data is read.
"""

from __future__ import annotations

from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.mention_match import (
    RULE_ADDRESS,
    RULE_GENERIC_NAME,
    RULE_NAME_IN_NEIGHBORHOOD,
    RULE_OTHER_BRANCH,
    build_index,
    match_mention,
)
from pipeline.matching.neighborhoods import Neighborhood, resolve_all, resolve_hint
from pipeline.matching.normalize import is_generic_name
from tests.mention_load_support import mention


def _cafe(
    id_: int,
    name: str,
    lat: float | None,
    lon: float | None,
    address: str,
    borough: str | None,
) -> ExistingCafe:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


def _match(cafes: list[ExistingCafe], name: str, hint: str | None, **kw: Any) -> Any:
    return match_mention(mention(name, hint, **kw), build_index(cafes))


# --- 1. Generic names ----------------------------------------------------------

COLON_THREE = _cafe(12, ":3COFFEE", 40.7660, -73.9870, "359 WEST 54 STREET", "Manhattan")
PLAIN_COFFEE = _cafe(13, "COFFEE", 40.7560, -73.9860, "1 PENN PLAZA", "Manhattan")


@pytest.mark.parametrize("name", ["Coffee", "COFFEE #70726", "The Cafe", "coffee shop"])
def test_review4_generic_name_never_auto_matches_on_name(name: str) -> None:
    result = _match([COLON_THREE], name, "Midtown")
    assert result.needs_review is True
    assert result.cafe_id is None
    assert result.reasons["rule"] == RULE_GENERIC_NAME


def test_review4_generic_name_can_match_its_exact_name_at_the_address() -> None:
    cafes = [COLON_THREE, PLAIN_COFFEE]
    result = _match(cafes, "Coffee", "Midtown", address_hint="1 Penn Plaza")
    assert result.cafe_id == PLAIN_COFFEE.id
    assert result.needs_review is False
    assert result.reasons["rule"] == RULE_ADDRESS
    # ":3COFFEE" is not the exact normalised name "coffee", even at its own address.
    result = _match(cafes, "Coffee", "Midtown", address_hint="359 W 54th St")
    assert result.needs_review is True
    assert result.reasons["rule"] == RULE_GENERIC_NAME


def test_review4_is_generic_name() -> None:
    assert is_generic_name("Coffee")
    assert is_generic_name("The Coffee Shop")
    assert not is_generic_name(":3COFFEE")
    assert not is_generic_name("Abraço")


def test_review4_real_name_with_a_stop_word_still_auto_matches() -> None:
    result = _match([COLON_THREE], ":3 Coffee", "Midtown")
    assert result.reasons["rule"] != RULE_GENERIC_NAME


# --- 2. Branch with an unknown borough -----------------------------------------

FOO_BAR_UWS = _cafe(1, "FOO BAR", 40.7870, -73.9800, "2090 BROADWAY", "Manhattan")
FOO_BAR_UNKNOWN = _cafe(2, "FOO BAR", None, None, "555 COLUMBUS AVENUE", None)


def test_review4_branch_with_unknown_borough_forces_review() -> None:
    result = _match([FOO_BAR_UWS, FOO_BAR_UNKNOWN], "Foo Bar", "Upper West Side")
    assert result.needs_review is True
    assert result.reasons["rule"] == RULE_OTHER_BRANCH


def test_review4_single_branch_still_auto_matches() -> None:
    result = _match([FOO_BAR_UWS], "Foo Bar", "Upper West Side")
    assert result.cafe_id == FOO_BAR_UWS.id
    assert result.reasons["rule"] == RULE_NAME_IN_NEIGHBORHOOD


# --- 3. Landmark words -----------------------------------------------------------


@pytest.mark.parametrize(
    "text",
    [
        "Grand Central Terminal dining concourse",
        "Fordham Lincoln Center",
        "Jamaica Bay",
        "Concourse",
    ],
)
def test_review4_landmarks_do_not_resolve(text: str) -> None:
    assert resolve_hint(text) is None
    assert resolve_all(text) == []


@pytest.mark.parametrize(
    ("text", "name"),
    [
        ("Grand Concourse", "Grand Concourse"),
        ("Fordham", "Fordham"),
        ("Jamaica", "Jamaica"),
        ("Sheepshead Bay", "Sheepshead Bay"),
    ],
)
def test_review4_area_names_still_resolve(text: str, name: str) -> None:
    area = resolve_hint(text)
    assert isinstance(area, Neighborhood) and area.name == name


# --- 4. Neighbourhood names in several boroughs --------------------------------

TEN_REN_MOTT = _cafe(501, "TEN REN TEA", 40.7163, -73.9980, "75 MOTT STREET", "Manhattan")
TEN_REN_FLUSHING = _cafe(502, "TEN REN TEA", 40.7590, -73.8296, "135-18 ROOSEVELT AVENUE", "Queens")


def test_review4_chinatown_with_a_branch_in_another_borough_needs_review() -> None:
    result = _match([TEN_REN_MOTT, TEN_REN_FLUSHING], "Ten Ren Tea", "Chinatown")
    assert result.needs_review is True
    assert result.reasons["rule"] == RULE_OTHER_BRANCH


def test_review4_ordinary_neighbourhood_ignores_other_borough_branches() -> None:
    lic = _cafe(503, "TEN REN TEA", 40.7447, -73.9485, "1 JACKSON AVENUE", "Queens")
    result = _match([TEN_REN_MOTT, lic], "Ten Ren Tea", "Long Island City")
    assert result.cafe_id == lic.id
    assert result.needs_review is False


# --- 5. Numeric branch suffixes --------------------------------------------------

FRISSON = _cafe(770, "FRISSON ESPRESSO", 40.7610, -73.9880, "326 WEST 47 STREET", "Manhattan")
FRISSON_44 = _cafe(771, "FRISSON ESPRESSO 44", 40.7605, -73.9930, "405 WEST 44 STREET", "Manhattan")


def test_review4_numbered_branch_is_the_same_group() -> None:
    index = build_index([FRISSON, FRISSON_44])
    assert index.branches_of(FRISSON.id) == [FRISSON_44.id]


def test_review4_typo_of_a_numbered_branch_does_not_auto_match_the_other() -> None:
    result = _match([FRISSON, FRISSON_44], "FRISSON ESPRESSO44", "Midtown", borough="Manhattan")
    assert result.needs_review is True
    assert result.reasons["rule"] != RULE_NAME_IN_NEIGHBORHOOD
