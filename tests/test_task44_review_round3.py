"""Task 44 review round 3: regression tests for the reviewer's findings on ecfd964.

1. The cross-street exemption works both ways: an avenue or other named-street hint
   is no conflict for a cafe on a numbered street ("8th Ave" for a cafe on W 47th St),
   just as a numbered-street hint is none for an avenue cafe. Two avenues, or two
   numbered streets, still conflict.
2. The number guard applies only when both names carry a number: "Brooklyn Standard"
   at the address of "Brooklyn Standard 2" is an address match; different numbers
   ("Twelve Chairs" / "Two Chairs") stay blocked.
3. Intersections are not streets: ``street_name`` returns None for "47th & 8th" and
   "47th St and 8th Ave", so they never cause a conflict; a leading "on " is read.

Offline: hand-made cafes plus the committed task 44 snapshot fixture.
"""

from __future__ import annotations

from functools import cache
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe, match
from pipeline.matching.geo import GridIndex
from pipeline.matching.mention_match import RULE_ADDRESS, build_index, match_mention
from pipeline.matching.normalize import numbered_street, street_name
from tests.mention_load_support import mention
from tests.test_task44_matcher_hardening import home_hint, snap, snapshot
from tests.test_task44_review_round2 import _place_candidate, _street_only_sweep

FRISSON = ExistingCafe(
    1, "Frisson Espresso", "326 W 47th St", None, None, 40.7605, -73.9880, "Manhattan"
)


def cafe(
    id_: int, name: str, address: str | None, lat: float, lon: float, borough: str
) -> ExistingCafe:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


def run(cafes: list[ExistingCafe], name: str, hint: str | None = None, **kw: Any) -> Any:
    return match_mention(mention(name, hint, **kw), build_index(cafes))


def outcome(result: Any) -> tuple[int | None, bool]:
    return result.cafe_id, result.needs_review


# --- 1. Cross-street exemption both ways --------------------------------------------


def test_r3_1_guard_frisson_auto_matches_with_no_street_hint() -> None:
    result = run([FRISSON], "Frisson Espresso", "Hell's Kitchen")
    assert outcome(result) == (1, False)


@pytest.mark.parametrize("avenue", ["8th Ave", "Eighth Avenue", "Broadway", "9th Ave"])
def test_r3_1_avenue_hint_is_no_conflict_for_a_numbered_street_cafe(avenue: str) -> None:
    result = run([FRISSON], "Frisson Espresso", "Hell's Kitchen", address_hint=avenue)
    assert outcome(result) == (1, False), (avenue, result.reasons["rule"])


def test_r3_1_avenue_in_the_location_hint_is_no_conflict() -> None:
    result = run([FRISSON], "Frisson Espresso", "8th Ave, Hell's Kitchen")
    assert outcome(result) == (1, False), result.reasons["rule"]


def test_r3_1_broadway_hint_is_no_conflict_for_a_cafe_on_w_47th_st() -> None:
    cafes = [cafe(1, "Bluestone Lane", "150 W 47th St", 40.7588, -73.9830, "Manhattan")]
    plain = run(cafes, "Bluestone Lane", "Midtown")
    hinted = run(cafes, "Bluestone Lane", "Midtown", address_hint="Broadway")
    assert outcome(plain) == (1, False)
    assert outcome(hinted) == outcome(plain), hinted.reasons["rule"]


def _numbered_manhattan() -> list[ExistingCafe]:
    out = []
    for c in snapshot():
        if c.borough == "Manhattan" and numbered_street(street_name(c.address)) is not None:
            out.append(c)
    return out


@cache
def _avenue_sweep() -> tuple[int, list[str]]:
    """Full snapshot; each Manhattan cafe on a numbered street, mentioned in its own
    neighbourhood with and without an "8th Ave" hint: the auto-match status (and the
    auto-matched cafe) must not change."""
    index = build_index(snapshot())
    cafes = _numbered_manhattan()
    changed: list[str] = []
    for c in cafes:
        hint = home_hint(c)
        plain = match_mention(mention(c.name, hint), index)
        hinted = match_mention(mention(c.name, hint, address_hint="8th Ave"), index)
        # The auto-match status must not change (review suggestions may move).
        same = plain.needs_review == hinted.needs_review and (
            plain.needs_review or plain.cafe_id == hinted.cafe_id
        )
        if not same:
            changed.append(
                f"{c.name} @ {c.address} ({hint}): no street {outcome(plain)} "
                f"vs 8th Ave {outcome(hinted)} ({hinted.reasons['rule']})"
            )
    return len(cafes), changed


def test_r3_1_sweep_avenue_hint_never_changes_a_numbered_street_cafes_outcome() -> None:
    checked, changed = _avenue_sweep()
    assert checked >= 20
    assert changed == [], "\n".join(changed)


def test_r3_1_sweep_covers_cafes_that_auto_match_without_a_street_hint() -> None:
    """The sweep is only meaningful if some of its cafes auto-match plainly."""
    index = build_index(snapshot())
    autos = [
        c
        for c in _numbered_manhattan()
        if not match_mention(mention(c.name, home_hint(c)), index).needs_review
    ]
    assert len(autos) >= 5


@pytest.mark.parametrize(
    ("removed_name", "removed_address", "street"),
    [
        ("7 GRAMS CAFFE", "76 MADISON AVENUE", "Madison Ave"),
        ("MANHATTANVILLE COFFEE", "142 EDGECOMBE AVENUE", "Edgecombe Ave"),
        ("MANHATTANVILLE COFFEE", "1850 AMSTERDAM AVENUE", "Amsterdam Ave"),
    ],
)
def test_r3_1_guard_two_different_avenues_still_conflict(
    removed_name: str, removed_address: str, street: str
) -> None:
    removed = snap(removed_name, removed_address)
    cafes = [c for c in snapshot() if c.id != removed.id]
    result = run(cafes, removed.name, home_hint(removed), address_hint=street)
    assert result.needs_review is True, (street, result.reasons["rule"])


def test_r3_1_guard_two_different_numbered_streets_still_conflict() -> None:
    teleon_40 = snap("Teleon Cafe", "264 W 40th St")
    teleon_56 = snap("Teleon Cafe", "162 W 56th St")
    cafes = [c for c in snapshot() if c.id != teleon_56.id]
    result = run(cafes, "Teleon Cafe", home_hint(teleon_40), address_hint="W 56th St")
    assert result.needs_review is True, result.reasons["rule"]
    alone = [cafe(1, "Teleon Cafe", "264 W 40th St", 40.7559, -73.9903, "Manhattan")]
    assert run(alone, "Teleon Cafe", "Midtown", address_hint="W 56th St").needs_review is True


def test_r3_1_guard_street_only_leave_one_out_stays_at_zero() -> None:
    checked, wrong = _street_only_sweep()
    assert checked >= 100
    assert wrong == [], "\n".join(wrong)


# --- 2. Number guard only when both names carry digits ------------------------------

STANDARD = cafe(1, "Brooklyn Standard 2", "188 Nassau Ave", 40.7240, -73.9440, "Brooklyn")


def test_r3_2_unnumbered_name_at_the_numbered_branch_address_is_an_address_match() -> None:
    result = run([STANDARD], "Brooklyn Standard", "Greenpoint", address_hint="188 Nassau Ave")
    assert outcome(result) == (1, False), result.reasons["rule"]
    assert result.reasons["rule"] == RULE_ADDRESS


def test_r3_2_unnumbered_name_with_borough_and_address_is_an_address_match() -> None:
    result = run(
        [STANDARD], "Brooklyn Standard", None, borough="Brooklyn", address_hint="188 Nassau Ave"
    )
    assert outcome(result) == (1, False), result.reasons["rule"]


@pytest.mark.parametrize(
    ("said", "present"),
    [("Twelve Chairs", "Two Chairs"), ("12 Chairs", "2 Chairs"), ("Ten Corso", "One Corso")],
)
def test_r3_2_guard_different_numbers_still_blocked(said: str, present: str) -> None:
    cafes = [cafe(1, present, "10 Bedford Ave", 40.7175, -73.9590, "Brooklyn")]
    result = run(cafes, said, "Williamsburg")
    assert outcome(result) == (None, True), result.reasons["rule"]
    at_address = run(cafes, said, "Williamsburg", address_hint="10 Bedford Ave")
    assert outcome(at_address) == (None, True), at_address.reasons["rule"]


@pytest.mark.parametrize(
    ("said", "present"),
    [("Room", "ROOM 205"), ("Bar", "Bar 747"), ("Espresso", "Espresso 77")],
)
def test_r3_2_guard_bare_word_at_a_numbered_names_address_stays_review(
    said: str, present: str
) -> None:
    cafes = [cafe(1, present, "1 Main St", 40.7175, -73.9590, "Brooklyn")]
    result = run(cafes, said, "Williamsburg", address_hint="1 Main St")
    assert result.needs_review is True, (said, result.reasons["rule"])


def test_r3_2_guard_cafe_match_number_against_no_number_is_still_refused() -> None:
    existing = cafe(1, "Brooklyn Standard 2", None, 40.7175 + 40 / 111_195.0, -73.9590, "Brooklyn")
    decision = match(_place_candidate("Brooklyn Standard"), GridIndex([existing]))
    assert decision.kind != "accept", decision.reasons


# --- 3. Intersections are not streets; "on <street>" is read -----------------------


@pytest.mark.parametrize(
    "text",
    [
        "47th & 8th",
        "47th St & 8th Ave",
        "47th St and 8th Ave",
        "8th Ave & 47th St",
        "8th Ave and W 47th St",
        "Broadway & Houston",
    ],
)
def test_r3_3_intersection_is_not_a_street(text: str) -> None:
    assert street_name(text) is None, (text, street_name(text))


@pytest.mark.parametrize("hint", ["47th & 8th", "8th Ave and W 47th St", "8th Ave & 46th St"])
def test_r3_3_intersection_hint_never_causes_a_conflict(hint: str) -> None:
    result = run([FRISSON], "Frisson Espresso", "Hell's Kitchen", address_hint=hint)
    assert outcome(result) == (1, False), (hint, result.reasons["rule"])


@pytest.mark.parametrize(
    ("text", "plain"),
    [("on Broadway", "Broadway"), ("on Bedford Ave", "Bedford Ave"), ("On W 47th St", "W 47th St")],
)
def test_r3_3_leading_on_is_read(text: str, plain: str) -> None:
    assert street_name(plain) is not None
    assert street_name(text) == street_name(plain)
