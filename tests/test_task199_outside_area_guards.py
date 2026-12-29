"""Guard tests for ``review_outside_area`` (task 199, review round 1).

The rule: a neighbourhood hint finds no candidate, so a single near-exact name in the
same borough is suggested with ``needs_review`` true. Every case below must give no
``cafe_id`` except the positive controls. The repros run on the committed whole-table
``cafes_snapshot.json``. The guard cases use small fixtures: Queens cafes in Astoria,
about 8 km from the Flushing centroid, matched against a Flushing hint. Each fixture
is built so that only one guard stands between it and a suggestion.
"""

from __future__ import annotations

import functools
import json
from pathlib import Path

import pytest

from pipeline.extract.mentions import ValidMention
from pipeline.extract.rematch import read_cafe_export
from pipeline.matching import mention_match
from pipeline.matching.cafe_match import ExistingCafe
from tests.mention_load_support import mention

SNAPSHOT = Path(__file__).parent / "fixtures" / "match_labels" / "cafes_snapshot.json"

ASTORIA = (40.7644, -73.9235)  # Queens, far outside the Flushing circle
BROOKLYN = (40.6720, -73.9770)  # Park Slope
MANHATTAN = (40.7265, -73.9815)  # East Village


@functools.cache
def _snapshot_index() -> mention_match.MentionIndex:
    data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    return mention_match.build_index(read_cafe_export(data["cafes"]))


def _on_snapshot(m: ValidMention) -> mention_match.MentionMatch:
    return mention_match.match_mention(m, _snapshot_index())


def _cafe(
    id_: int,
    name: str,
    at: tuple[float, float] = ASTORIA,
    borough: str = "Queens",
    address: str | None = None,
    k: int = 0,
) -> ExistingCafe:
    return ExistingCafe(
        id=id_,
        name=name,
        address=address,
        phone=None,
        website=None,
        latitude=at[0] + 0.001 * k,
        longitude=at[1],
        borough=borough,
    )


def _match(m: ValidMention, cafes: list[ExistingCafe]) -> mention_match.MentionMatch:
    return mention_match.match_mention(m, mention_match.build_index(cafes))


def _flushing(name: str, address_hint: str | None = None) -> ValidMention:
    return mention(name, "Flushing", borough="Queens", address_hint=address_hint)


# --- Reviewer repros (snapshot): no cafe_id ---------------------------------------


def test_repro_1_here_hinted_bushwick_does_not_suggest_cafe_here_in_red_hook() -> None:
    """893 HERE BK (26 Bushwick Ave) is the cafe meant; 363 CAFE HERE is in Red Hook."""
    result = _on_snapshot(
        mention("Here", "Bushwick", borough="Brooklyn", address_hint="Bushwick Ave & Grand St")
    )
    assert result.cafe_id is None, (result.cafe_id, result.reasons["rule"])


def test_repro_2_demitasse_hinted_upper_west_side_does_not_suggest_the_les_cafe() -> None:
    """2281 "Demitasse Coffee and Tea" (949 Columbus Ave) is meant; 2677 is on Forsyth St."""
    result = _on_snapshot(mention("Demitasse", "Upper West Side", borough="Manhattan"))
    assert result.cafe_id is None, (result.cafe_id, result.reasons["rule"])


def test_repro_3_cafe_maud_with_a_cross_street_hint_does_not_suggest_132_2nd_ave() -> None:
    result = _on_snapshot(
        mention(
            "Cafe Maud",
            "Upper East Side",
            borough="Manhattan",
            address_hint="2nd Ave & 85th St",
        )
    )
    assert result.cafe_id is None, (result.cafe_id, result.reasons["rule"])


def test_repro_4_sipsteria_at_amsterdam_and_98th_does_not_suggest_1264_amsterdam() -> None:
    """Live mentions 1037, 1050, 1240: Upper West Side, Manhattan, Amsterdam Ave & 98th St."""
    result = _on_snapshot(
        mention(
            "Sipsteria",
            "Upper West Side",
            borough="Manhattan",
            address_hint="Amsterdam Ave & 98th St",
        )
    )
    assert result.cafe_id is None, (result.cafe_id, result.reasons["rule"])


# --- Guard: two matching names in the borough -------------------------------------


def test_guard_two_exact_names_in_the_borough_give_no_suggestion() -> None:
    """Two branches (not a chain: under CHAIN_MIN_CAFES), both outside Flushing."""
    cafes = [_cafe(1, "Zephyr Coffee"), _cafe(2, "ZEPHYR", k=5)]
    result = _match(_flushing("Zephyr"), cafes)
    assert result.cafe_id is None, (result.cafe_id, result.reasons["rule"])


@pytest.mark.parametrize("other", ["Zephyr Tea House", "Zephyr Roasting Lab", "Cafe Zephyr Nord"])
def test_guard_an_exact_name_and_a_longer_name_in_the_borough_give_no_suggestion(
    other: str,
) -> None:
    """A subset or longer name elsewhere in the borough may be the one meant."""
    cafes = [_cafe(1, "ZEPHYR"), _cafe(2, other, k=5)]
    result = _match(_flushing("Zephyr"), cafes)
    assert result.cafe_id is None, (other, result.cafe_id, result.reasons["rule"])


# --- Guard: chains ----------------------------------------------------------------


def test_guard_a_chain_with_one_branch_in_the_borough_gives_no_suggestion() -> None:
    cafes = [
        _cafe(1, "Zephyr Coffee"),
        _cafe(2, "Zephyr Coffee", BROOKLYN, "Brooklyn"),
        _cafe(3, "Zephyr Coffee", MANHATTAN, "Manhattan"),
    ]
    result = _match(_flushing("Zephyr Coffee"), cafes)
    assert result.cafe_id is None, (result.cafe_id, result.reasons["rule"])


# --- Guard: address hints ---------------------------------------------------------


def test_guard_a_differing_address_gives_no_suggestion() -> None:
    cafes = [_cafe(1, "Zephyr", address="30-01 Steinway St")]
    result = _match(_flushing("Zephyr", "136-20 Roosevelt Ave"), cafes)
    assert result.cafe_id is None, (result.cafe_id, result.reasons["rule"])


@pytest.mark.parametrize(
    "address_hint",
    [
        "Main St & Roosevelt Ave",
        "Main St and 39th Ave",
        "136-20 Roosevelt Ave",
        "near the 7 train",
    ],
)
def test_guard_any_address_hint_that_does_not_agree_gives_no_suggestion(
    address_hint: str,
) -> None:
    """The cafe has no address, so nothing confirms the hint: skip the rule."""
    cafes = [_cafe(1, "Zephyr")]
    result = _match(_flushing("Zephyr", address_hint), cafes)
    assert result.cafe_id is None, (address_hint, result.cafe_id, result.reasons["rule"])


@pytest.mark.parametrize("address_hint", ["Steinway St & 30th Ave", "30th Ave and Steinway St"])
def test_guard_an_intersection_hint_gives_no_suggestion(address_hint: str) -> None:
    cafes = [_cafe(1, "Zephyr", address="30-01 Steinway St")]
    result = _match(_flushing("Zephyr", address_hint), cafes)
    assert result.cafe_id is None, (address_hint, result.cafe_id, result.reasons["rule"])


# --- Guard: generic, descriptive and neighbourhood names --------------------------


@pytest.mark.parametrize("name", ["Roast", "Grind", "Coffee", "Corner Cafe", "The Bean"])
def test_guard_generic_or_descriptive_names_give_no_suggestion(name: str) -> None:
    cafes = [_cafe(1, name.upper())]
    result = _match(_flushing(name), cafes)
    assert result.cafe_id is None, (name, result.cafe_id, result.reasons["rule"])


@pytest.mark.parametrize(
    ("name", "location", "borough"),
    [
        ("Harlem Coffee", "Chelsea", "Manhattan"),
        ("Astoria Coffee", "Flushing", "Queens"),
    ],
)
def test_guard_a_neighbourhood_word_and_a_generic_word_give_no_suggestion_on_the_snapshot(
    name: str, location: str, borough: str
) -> None:
    result = _on_snapshot(mention(name, location, borough=borough))
    assert result.cafe_id is None, (name, result.cafe_id, result.reasons["rule"])


@pytest.mark.parametrize("name", ["Astoria Coffee", "Astoria Cafe", "Astoria Espresso Bar"])
def test_guard_a_neighbourhood_word_name_gives_no_suggestion_on_a_fixture(name: str) -> None:
    cafes = [_cafe(1, "ASTORIA COFFEE SHOP")]
    result = _match(_flushing(name), cafes)
    assert result.cafe_id is None, (name, result.cafe_id, result.reasons["rule"])


# --- Positive controls ------------------------------------------------------------


def test_control_18_5_gram_coffee_hinted_flushing_still_suggests_cafe_4() -> None:
    result = _on_snapshot(mention("18.5 gram coffee", "Flushing", borough="Queens"))
    assert result.cafe_id == 4, result.reasons["rule"]
    assert result.needs_review is True


def test_control_off_grids_commons_hinted_flushing_is_1390_or_none_and_reviewed() -> None:
    result = _on_snapshot(mention("Off Grids Commons", "Flushing", borough="Queens"))
    assert result.cafe_id in (None, 1390)
    assert result.needs_review is True


def test_control_a_single_distinctive_name_on_a_fixture_is_suggested() -> None:
    """The rule still fires when every guard is clear."""
    result = _match(_flushing("Zephyr"), [_cafe(1, "ZEPHYR")])
    assert result.cafe_id == 1, result.reasons["rule"]
    assert result.needs_review is True
