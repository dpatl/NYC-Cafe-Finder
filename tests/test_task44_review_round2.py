"""Task 44 review round 2: regression tests for the reviewer's findings.

1. Numeric-token guard: number words read as digits must not turn different numbers
   into near-matches ("Twelve Chairs" is not "Two Chairs"), in the mention matcher and
   in ``cafe_match``.
2. ``street_match`` respects the neighbourhood: a street hint never auto-matches a
   same-name branch far outside the hinted neighbourhood.
3. A bare street hint (no house number) that contradicts the chosen cafe's street
   blocks the auto-match; a numbered cross street ("125th St") is no contradiction
   for an avenue cafe. Includes a street-only leave-one-out sweep with no exemption.
4. One-word streets ("Broadway", "Bowery") and "Avenue N" are read by ``street_name``.

Offline: hand-made cafes plus the committed task 44 snapshot fixture.
"""

from __future__ import annotations

from functools import cache
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe, match
from pipeline.matching.geo import GridIndex
from pipeline.matching.mention_match import build_index, match_mention
from pipeline.matching.normalize import street_name
from pipeline.places.candidate import CafeCandidate
from tests.mention_load_support import mention
from tests.test_task44_matcher_hardening import _place, home_hint, snap, snapshot

BEDFORD_LAT, BEDFORD_LON = 40.7175, -73.9590  # 10 Bedford Ave, Williamsburg
M_PER_DEG_LAT = 111_195.0


def cafe(
    id_: int, name: str, address: str | None, lat: float, lon: float, borough: str
) -> ExistingCafe:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


def run(cafes: list[ExistingCafe], name: str, hint: str | None = None, **kw: Any) -> Any:
    return match_mention(mention(name, hint, **kw), build_index(cafes))


def candidate_ids(result: Any) -> list[int]:
    return [int(c["cafe_id"]) for c in result.candidates]


# --- 1. Numeric-token guard ---------------------------------------------------------

# (the name the mention says, the only cafe present with a different number)
NUMBER_COLLISIONS = [
    ("Twelve Chairs", "Two Chairs"),
    ("12 Chairs", "2 Chairs"),
    ("Twelve Chairs", "2 Chairs"),
    ("Ten Corso", "One Corso"),
    ("One Hotel", "Eleven Hotel"),
    ("Eleven Hotel", "One Hotel"),
    ("15 Flies", "5 Flies"),
    ("5 Flies", "15 Flies"),
]


@pytest.mark.parametrize(("said", "present"), NUMBER_COLLISIONS)
def test_r2_1_different_number_never_auto_matches_in_the_neighbourhood(
    said: str, present: str
) -> None:
    cafes = [cafe(1, present, "10 Bedford Ave", BEDFORD_LAT, BEDFORD_LON, "Brooklyn")]
    result = run(cafes, said, "Williamsburg")
    assert result.needs_review is True, (said, present, result.reasons["rule"])
    assert result.cafe_id is None, (said, present, "must not be suggested")


@pytest.mark.parametrize(("said", "present"), NUMBER_COLLISIONS)
def test_r2_1_different_number_is_not_suggested_without_a_hint(said: str, present: str) -> None:
    cafes = [cafe(1, present, "10 Bedford Ave", BEDFORD_LAT, BEDFORD_LON, "Brooklyn")]
    result = run(cafes, said)
    assert result.cafe_id is None, (said, present)


def test_r2_1_different_number_is_not_suggested_at_the_cafes_own_address() -> None:
    cafes = [cafe(1, "Two Chairs", "10 Bedford Ave", BEDFORD_LAT, BEDFORD_LON, "Brooklyn")]
    result = run(cafes, "Twelve Chairs", "Williamsburg", address_hint="10 Bedford Ave")
    assert result.needs_review is True
    assert result.cafe_id is None


# Guards: the same number in digit and word form still matches.
@pytest.mark.parametrize(
    ("said", "present"),
    [
        ("5 Flies Coffee", "Five Flies"),
        ("Two Chairs", "2 Chairs"),
        ("2 Chairs", "Two Chairs"),
        ("Twelve Chairs", "12 Chairs"),
        ("One Hotel", "1 Hotel"),
    ],
)
def test_r2_1_guard_same_number_in_digit_and_word_form_still_auto_matches(
    said: str, present: str
) -> None:
    cafes = [cafe(1, present, "10 Bedford Ave", BEDFORD_LAT, BEDFORD_LON, "Brooklyn")]
    result = run(cafes, said, "Williamsburg")
    assert result.cafe_id == 1
    assert result.needs_review is False


def test_r2_1_guard_five_flies_digit_form_still_suggested_from_the_snapshot() -> None:
    flies = snap("Five Flies", "554 W 158th St")
    assert run(snapshot(), "5 Flies Coffee").cafe_id == flies.id


def _place_candidate(name: str) -> CafeCandidate:
    return CafeCandidate(
        source="overture",
        source_id=f"ovt-{name.lower().replace(' ', '-')}",
        name=name,
        address=None,
        zipcode="11249",
        borough="Brooklyn",
        phone=None,
        website=None,
        latitude=BEDFORD_LAT,
        longitude=BEDFORD_LON,
        primary_category="coffee_shop",
        alternate_categories=(),
        confidence=0.9,
        operating_status="open",
        brand=None,
        opening_hours=None,
        raw={},
    )


def _existing_nearby(name: str, metres: float = 40.0) -> ExistingCafe:
    return cafe(1, name, None, BEDFORD_LAT + metres / M_PER_DEG_LAT, BEDFORD_LON, "Brooklyn")


@pytest.mark.parametrize(
    ("place", "existing"),
    [
        ("Twelve Chairs", "Two Chairs"),
        ("12 Chairs", "2 Chairs"),
        ("Ten Corso", "One Corso"),
        ("One Hotel", "Eleven Hotel"),
        ("15 Flies", "5 Flies"),
    ],
)
def test_r2_1_cafe_match_different_numbers_within_75m_are_not_accepted(
    place: str, existing: str
) -> None:
    decision = match(_place_candidate(place), GridIndex([_existing_nearby(existing)]))
    assert decision.kind != "accept", (place, existing, decision.reasons)


@pytest.mark.parametrize(
    ("place", "existing"), [("Five Flies", "5 Flies Coffee"), ("Two Chairs", "2 Chairs")]
)
def test_r2_1_guard_cafe_match_same_number_in_both_forms_is_accepted(
    place: str, existing: str
) -> None:
    decision = match(_place_candidate(place), GridIndex([_existing_nearby(existing)]))
    assert decision.kind == "accept", decision.reasons
    assert decision.cafe_id == 1


# --- 2. street_match respects the neighbourhood -------------------------------------

SEY_WB = cafe(1, "Sey Coffee", "18 Grattan St", 40.7050, -73.9330, "Brooklyn")
SEY_FAR = cafe(2, "Sey Coffee", "2500 Bedford Ave", 40.6420, -73.9550, "Brooklyn")


@pytest.mark.parametrize(
    ("hint", "address"),
    [("Williamsburg", "Bedford Ave"), ("Bedford Ave, Williamsburg", None)],
)
@pytest.mark.parametrize("present", ["both", "far_only"])
def test_r2_2_street_hint_never_auto_matches_a_far_branch(
    hint: str, address: str | None, present: str
) -> None:
    cafes = [SEY_WB, SEY_FAR] if present == "both" else [SEY_FAR]
    result = run(cafes, "Sey Coffee", hint, address_hint=address)
    assert result.cafe_id != SEY_FAR.id, (hint, address, present, result.reasons["rule"])


@pytest.mark.parametrize(
    ("hint", "address"),
    [("Williamsburg", "Bedford Ave"), ("Bedford Ave, Williamsburg", None)],
)
def test_r2_2_in_area_branch_off_the_street_is_review_or_suggestion(
    hint: str, address: str | None
) -> None:
    """A strong same-name candidate is inside the area but not on the hinted street:
    no auto-match; at most the in-neighbourhood branch is suggested."""
    result = run([SEY_WB, SEY_FAR], "Sey Coffee", hint, address_hint=address)
    assert result.needs_review is True, result.reasons["rule"]
    assert result.cafe_id in (None, SEY_WB.id)


def test_r2_2_guard_street_hint_still_auto_matches_inside_the_neighbourhood() -> None:
    """Grizzly Coffee on Coney Island Ave: the hinted street area holds the cafe."""
    grizzly = snap("Grizzly Coffee", "992 Coney Island Ave")
    result = run(snapshot(), "Grizzly coffee", "Coney Island Ave")
    assert result.cafe_id == grizzly.id
    assert result.needs_review is False


# --- 3. A contradicting bare street hint blocks the auto-match ----------------------


@pytest.mark.parametrize(
    ("removed_name", "removed_address", "street"),
    [
        ("7 GRAMS CAFFE", "76 MADISON AVENUE", "Madison Ave"),
        ("MANHATTANVILLE COFFEE", "142 EDGECOMBE AVENUE", "Edgecombe Ave"),
        ("MANHATTANVILLE COFFEE", "1850 AMSTERDAM AVENUE", "Amsterdam Ave"),
    ],
)
def test_r2_3_contradicting_street_hint_blocks_the_twin_auto_match(
    removed_name: str, removed_address: str, street: str
) -> None:
    removed = snap(removed_name, removed_address)
    cafes = [c for c in snapshot() if c.id != removed.id]
    result = run(cafes, removed.name, home_hint(removed), address_hint=street)
    assert result.needs_review is True, (street, result.reasons["rule"], result.cafe_id)


@cache
def _street_only_sweep() -> tuple[int, list[str]]:
    """Leave-one-out with the removed cafe's own street and no house number."""
    cafes = snapshot()
    checked = 0
    wrong: list[str] = []
    for removed in cafes:
        street = street_name(removed.address)
        if street is None:
            continue
        checked += 1
        index = build_index([c for c in cafes if c.id != removed.id])
        hint = home_hint(removed)
        result = match_mention(mention(removed.name, hint, address_hint=street.title()), index)
        if result.needs_review or result.cafe_id is None:
            continue
        if _place(result.cafe_id) == _place(removed.id):
            continue
        hit = next(c for c in cafes if c.id == result.cafe_id)
        wrong.append(
            f"{removed.name} @ {removed.address} (hint {hint}, street {street}) "
            f"auto-matched {hit.name} @ {hit.address} ({result.reasons['rule']})"
        )
    return checked, wrong


def test_r2_3_street_only_sweep_has_no_wrong_auto_match() -> None:
    """No exemption and no approval list applies to this variant."""
    checked, wrong = _street_only_sweep()
    assert checked >= 100
    assert wrong == [], "\n".join(wrong)


def test_r2_3_guard_numbered_cross_street_does_not_block_an_avenue_cafe() -> None:
    """PLOWSHARES COFFEE ROASTERS is on Amsterdam Ave at 125th St: "125th St" is a
    cross street, not a contradiction."""
    roasters = snap("PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE")
    cafes = [c for c in snapshot() if not c.name.startswith("PLOWSHARES COFFEE") or c == roasters]
    hint = home_hint(roasters)
    plain = run(cafes, "Plowshares Coffee Roasters", hint)
    crossed = run(cafes, "Plowshares Coffee Roasters", hint, address_hint="125th St")
    assert crossed.cafe_id == roasters.id
    assert crossed.needs_review is plain.needs_review


def test_r2_3_guard_cross_street_still_picks_the_amsterdam_branch() -> None:
    roasters = snap("PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE")
    result = run(snapshot(), "Plowshare", None, borough="Manhattan", address_hint="125th St")
    assert result.cafe_id == roasters.id


# --- 4. One-word streets ------------------------------------------------------------


@pytest.mark.parametrize(
    ("bare", "address"),
    [
        ("Broadway", "2730 BROADWAY"),
        ("Bowery", "134 Bowery"),
        ("Avenue N", "5814 AVENUE N"),
        ("Avenue of the Americas", "1271 Avenue of the Americas"),
    ],
)
def test_r2_4_street_name_reads_one_word_and_lettered_streets(bare: str, address: str) -> None:
    name = street_name(bare)
    assert name is not None, bare
    assert street_name(address) == name, (address, street_name(address), name)


def test_r2_4_lettered_avenues_differ() -> None:
    assert street_name("Avenue N") != street_name("Avenue M")
    assert street_name("Broadway") != street_name("Bowery")


def test_r2_4_guard_avenue_of_the_americas_is_sixth_avenue() -> None:
    assert street_name("Avenue of the Americas") == street_name("6th Ave")


def test_r2_4_broadway_hint_picks_the_broadway_branch() -> None:
    broadway = snap("PLOWSHARES COFFEE", "2730 BROADWAY")
    result = run(snapshot(), "Plowshare", None, borough="Manhattan", address_hint="Broadway")
    ids = candidate_ids(result)
    assert ids and ids[0] == broadway.id, ids
    assert result.cafe_id == broadway.id
