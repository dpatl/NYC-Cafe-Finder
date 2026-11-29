"""Acceptance tests for task 44: matcher hardening.

Items, as grouped in the task brief:

(a) leave-one-out regression over a committed, anonymised cafes snapshot
    (``tests/fixtures/cafes_snapshot_task44.json``): criteria 1 and 2;
(b) one ordinary descriptive word never auto-matches without an address hint;
(c) token-subset names (a distinctive token missing) never auto-match;
(d) a street hint equal to the cafe's address street is address evidence;
(e) a cross-street hint prefers the nearest same-name branch, and every same-name
    branch is a candidate;
(f) abbreviated hint aliases resolve;
(g) parenthetical branch hints in the mention name ("Plowshare (125th)") are read by
    the MATCHER as a location or address hint (choice: matcher, so stored mentions
    and any extractor output are handled the same way);
(h) review_other_branch DROPS the suggested cafe (choice: ``cafe_id`` is None),
    criterion 3;
(i) bare street or cross-street address hints with no house number rank or choose
    the nearest same-name branch (as (e));
(j) digit and word forms of a number in a name score alike ("5 Flies" = "Five Flies").

Everything runs offline against the snapshot fixture plus a few invented rows; no
live table is read or written. Snapshot ids are renumbered, so cafes are looked up
by name and address.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, replace
from functools import cache
from pathlib import Path
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.geo import haversine_m
from pipeline.matching.mention_match import (
    AUTO_MATCH_NAME_SCORE,
    HINT_SLACK_M,
    RULE_OTHER_BRANCH,
    build_index,
    match_mention,
)
from pipeline.matching.neighborhoods import (
    BROOKLYN,
    NEIGHBORHOODS,
    Borough,
    Neighborhood,
    area_borough,
    resolve_hint,
)
from pipeline.matching.normalize import normalize_name
from tests.mention_load_support import mention

FIXTURES = Path(__file__).parent / "fixtures"
SNAPSHOT = FIXTURES / "cafes_snapshot_task44.json"
APPROVED = FIXTURES / "leave_one_out_approved.json"


@cache
def _rows() -> tuple[dict[str, Any], ...]:
    data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    rows = data["cafes"]
    assert isinstance(rows, list)
    return tuple(rows)


def _to_cafe(row: dict[str, Any]) -> ExistingCafe:
    return ExistingCafe(
        int(row["id"]),
        str(row["name"]),
        row["address"],
        None,
        None,
        row["latitude"],
        row["longitude"],
        row["borough"],
    )


def snapshot() -> list[ExistingCafe]:
    return [_to_cafe(r) for r in _rows()]


def _place(cafe_id: int) -> int:
    return next(int(r["place"]) for r in _rows() if r["id"] == cafe_id)


def snap(name: str, address: str) -> ExistingCafe:
    """The snapshot cafe with exactly this name and address."""
    found = [c for c in snapshot() if c.name == name and c.address == address]
    assert len(found) == 1, (name, address)
    return found[0]


def invented(id_: int, name: str, address: str, lat: float, lon: float, borough: str) -> Any:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


def home_hint(cafe: ExistingCafe) -> str:
    """The listed neighbourhood whose circle holds ``cafe`` (nearest centroid, same
    borough), else the cafe's borough."""
    assert cafe.latitude is not None and cafe.longitude is not None
    lat, lon = cafe.latitude, cafe.longitude
    hoods = [
        h
        for h in NEIGHBORHOODS
        if h.borough == cafe.borough and haversine_m(h.lat, h.lon, lat, lon) <= h.radius_m
    ]
    if not hoods:
        assert cafe.borough is not None
        return cafe.borough
    return min(hoods, key=lambda h: haversine_m(h.lat, h.lon, lat, lon)).name


def run(cafes: list[ExistingCafe], name: str, hint: str | None = None, **kw: Any) -> Any:
    return match_mention(mention(name, hint, **kw), build_index(cafes))


def candidate_ids(result: Any) -> list[int]:
    return [int(c["cafe_id"]) for c in result.candidates]


def describe(cafe_id: int | None) -> str:
    if cafe_id is None:
        return "None"
    c = next(c for c in snapshot() if c.id == cafe_id)
    return f"{c.name} @ {c.address}"


# --- (a) Leave-one-out regression, criteria 1 and 2 --------------------------------


def _approved() -> set[tuple[str, str, str, str]]:
    data = json.loads(APPROVED.read_text(encoding="utf-8"))
    out: set[tuple[str, str, str, str]] = set()
    for entry in data["approved"]:
        assert str(entry.get("reason", "")).strip(), entry
        assert str(entry.get("approved_by", "")).strip(), entry
        assert str(entry.get("approved_on", "")).strip(), entry
        removed, matched = entry["removed"], entry["matched"]
        out.add((removed["name"], removed["address"], matched["name"], matched["address"]))
    return out


@dataclass(frozen=True)
class WrongMatch:
    """A leave-one-out auto-match to a cafe that is not the removed one's place."""

    removed: ExistingCafe
    hit: ExistingCafe
    hint: str
    address_hint: str | None

    def key(self) -> tuple[str, str, str, str]:
        assert self.removed.address is not None and self.hit.address is not None
        return (self.removed.name, self.removed.address, self.hit.name, self.hit.address)

    def __str__(self) -> str:
        where = f"hint {self.hint}" + (
            f", address {self.address_hint}" if self.address_hint else ""
        )
        return (
            f"{self.removed.name} @ {self.removed.address} ({where}) auto-matched "
            f"{self.hit.name} @ {self.hit.address}"
        )


def unavoidable(w: WrongMatch) -> bool:
    """A same-name twin in the hinted neighbourhood, for a mention with no address.

    Such a mention reads exactly like a correct mention of the twin, so with only the
    remaining cafes no matcher can refuse it. All three conditions must hold:
    - the hit has the same ``normalize_name`` as the removed cafe;
    - the hit is inside the hinted neighbourhood as the matcher draws it (radius plus
      ``HINT_SLACK_M``);
    - the mention carries no address hint.
    """
    if w.address_hint is not None:
        return False
    if normalize_name(w.hit.name) != normalize_name(w.removed.name):
        return False
    area = resolve_hint(w.hint)
    if not isinstance(area, Neighborhood):
        return False
    if w.hit.latitude is None or w.hit.longitude is None:
        return False
    distance = haversine_m(area.lat, area.lon, w.hit.latitude, w.hit.longitude)
    return distance <= area.radius_m + HINT_SLACK_M


# The neighbourhood-only sweep on the committed snapshot listed 6 unavoidable twins on
# 2026-11-29 (7 GRAMS CAFFE, Kijitora, MANHATTANVILLE COFFEE x2, Teleon Cafe x2). The
# upper bound keeps the limit visible: a looser name rule must not widen it.
MAX_UNAVOIDABLE = 6


@dataclass(frozen=True)
class Sweep:
    hood_only: list[WrongMatch]
    with_address: list[WrongMatch]
    branch_suggestions: list[tuple[str, str]]
    seconds: float


@cache
def _sweep() -> Sweep:
    """Remove each cafe, match mentions of it, and collect the wrong auto-matches.

    Each removed cafe is mentioned by its stored name with (1) the neighbourhood that
    holds it, no address (``hood_only``), and (2) that neighbourhood plus its own
    address (``with_address``). An auto-match to any cafe that is not the same place
    (a duplicate record) is wrong. Also collects the review_other_branch results that
    still carry a suggestion, for criterion 3.
    """
    started = time.perf_counter()
    cafes = snapshot()
    hood_only: list[WrongMatch] = []
    with_address: list[WrongMatch] = []
    branch_suggestions: list[tuple[str, str]] = []
    for removed in cafes:
        index = build_index([c for c in cafes if c.id != removed.id])
        hint = home_hint(removed)
        for address, bucket in ((None, hood_only), (removed.address, with_address)):
            result = match_mention(mention(removed.name, hint, address_hint=address), index)
            if result.reasons.get("rule") == RULE_OTHER_BRANCH and result.cafe_id is not None:
                branch_suggestions.append((f"{removed.name} @ {removed.address}", hint))
            if result.needs_review or result.cafe_id is None:
                continue
            if _place(result.cafe_id) == _place(removed.id):
                continue
            hit = next(c for c in cafes if c.id == result.cafe_id)
            bucket.append(WrongMatch(removed, hit, hint, address))
    return Sweep(hood_only, with_address, branch_suggestions, time.perf_counter() - started)


def test_a_snapshot_fixture_is_committed_anonymised_and_multi_branch() -> None:
    rows = _rows()
    assert 150 <= len(rows) <= 400
    for row in rows:
        assert set(row) == {"id", "name", "address", "borough", "latitude", "longitude", "place"}
        assert len(str(row["latitude"]).split(".")[-1]) <= 4
    names: dict[str, int] = {}
    for row in rows:
        key = "".join(ch for ch in row["name"].casefold() if ch.isalnum())
        names[key] = names.get(key, 0) + 1
    assert sum(1 for n in names.values() if n >= 2) >= 30


def test_a_criterion_1_leave_one_out_sweep_runs_fast() -> None:
    assert _sweep().seconds < 10


def test_a_criterion_2_neighbourhood_only_sweep_has_no_avoidable_wrong_auto_match() -> None:
    """Every wrong auto-match that is not an unavoidable same-name twin fails (a
    different name, or a hit outside the neighbourhood), unless the owner approved it."""
    approved = _approved()
    avoidable = [w for w in _sweep().hood_only if not unavoidable(w) and w.key() not in approved]
    assert avoidable == [], "\n".join(str(w) for w in avoidable)


def test_a_criterion_2_unavoidable_twins_are_listed_and_bounded(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """The exempt cases are printed and their count is bounded, so the limit stays
    visible (run with ``-s`` to see the list)."""
    twins = [w for w in _sweep().hood_only if unavoidable(w)]
    with capsys.disabled():
        print(f"\nleave-one-out: {len(twins)} unavoidable same-name twin(s), no address:")
        for w in twins:
            print(f"  {w}")
    assert 0 <= len(twins) <= MAX_UNAVOIDABLE, "\n".join(str(w) for w in twins)


def test_a_criterion_2_address_sweep_has_no_wrong_auto_match() -> None:
    """With the removed cafe's own address the twin's address differs: the matcher
    must refuse or pick right. No exemption and no approval applies."""
    wrong = _sweep().with_address
    assert wrong == [], "\n".join(str(w) for w in wrong)


def test_a_guard_the_address_sweep_never_needs_the_twin_exemption() -> None:
    sweep = _sweep()
    assert [w for w in sweep.with_address if unavoidable(w)] == []
    # The exemption itself refuses any mention that carries an address.
    for w in sweep.hood_only:
        assert not unavoidable(replace(w, address_hint=w.removed.address or "1 Main St"))


def test_a_guard_the_twin_exemption_rejects_other_names_and_far_hits() -> None:
    teleon_56 = snap("Teleon Cafe", "162 W 56th St")
    teleon_40 = snap("Teleon Cafe", "264 W 40th St")
    assert unavoidable(WrongMatch(teleon_56, teleon_40, "Midtown", None))
    corvo = snap("CORVO COFFEE", "270 WEST 39 STREET")
    assert not unavoidable(WrongMatch(teleon_56, corvo, "Midtown", None))
    assert not unavoidable(WrongMatch(teleon_56, teleon_40, "Harlem", None))
    assert not unavoidable(WrongMatch(teleon_56, teleon_40, "Manhattan", None))


def test_a_approved_exceptions_are_still_reproduced() -> None:
    """An approved exception that no longer happens must be removed from the list."""
    seen = {w.key() for w in _sweep().hood_only}
    assert _approved() <= seen


# --- (b) One ordinary descriptive word --------------------------------------------

BISTRO = invented(9001, "Bistro Cafe", "112 Smith St", 40.6880, -73.9895, BROOKLYN)
VILLAGE_CAFE = invented(9002, "Village Cafe", "190 Bleecker St", 40.7295, -74.0005, "Manhattan")

# (said, cafe name, cafe address, the descriptive word, the hint)
ONE_WORD_CASES = [
    ("Corner Cafe", "The Corner Cafe", "729 6th Ave", "corner", "Chelsea"),
    ("Roast", "ROAST", "250 EAST 40 STREET", "roast", "Murray Hill"),
    ("Grind", "GRIND NYC COFFEE SHOP", "602 9 AVENUE", "grind", "Hell's Kitchen"),
    ("Bean", "The Bean", "101 Bedford Ave", "bean", "Williamsburg"),
    ("Bistro", "Bistro Cafe", "112 Smith St", "bistro", "Boerum Hill"),
    ("Village Cafe", "Village Cafe", "190 Bleecker St", "village", "Greenwich Village"),
    ("West Cafe", "THE WEST", "379 UNION AVENUE", "west", "Williamsburg"),
]


def _one_word_cafes(word: str, keep: tuple[str, str]) -> list[ExistingCafe]:
    """Snapshot plus invented rows, with every other cafe whose name holds ``word``
    removed: the target is the only same-word cafe in the area (the meant cafe is
    absent)."""
    cafes = [*snapshot(), BISTRO, VILLAGE_CAFE]
    return [c for c in cafes if (c.name, c.address) == keep or word not in c.name.casefold()]


def _find(cafes: list[ExistingCafe], name: str, address: str) -> ExistingCafe:
    return next(c for c in cafes if c.name == name and c.address == address)


@pytest.mark.parametrize(("said", "name", "address", "word", "hint"), ONE_WORD_CASES)
def test_b_one_descriptive_word_never_auto_matches_without_an_address(
    said: str, name: str, address: str, word: str, hint: str
) -> None:
    cafes = _one_word_cafes(word, (name, address))
    target = _find(cafes, name, address)
    assert target.id in candidate_ids(run(cafes, name, hint)), "fixture: target is in the hint"
    result = run(cafes, said, hint)
    assert result.needs_review is True, (said, result.reasons)


def test_b_descriptive_word_still_auto_matches_at_its_own_address() -> None:
    roast = snap("ROAST", "250 EAST 40 STREET")
    cafes = _one_word_cafes("roast", ("ROAST", "250 EAST 40 STREET"))
    result = run(cafes, "Roast", "Murray Hill", address_hint="250 E 40th St")
    assert result.cafe_id == roast.id
    assert result.needs_review is False


def test_b_distinctive_one_word_name_still_auto_matches_in_its_neighbourhood() -> None:
    delectica = snap("Delectica", "564 3rd Ave")
    result = run(snapshot(), "Delectica", home_hint(delectica))
    assert result.cafe_id == delectica.id
    assert result.needs_review is False


# --- (c) Token-subset names ---------------------------------------------------------

SUBSET_CASES = [
    ("georgie's cafe & bar", "COFFEE BAR", "225 LIBERTY STREET"),
    ("Prince Tea House", "PRINCE COFFEE HOUSE", "2306 ARTHUR AVENUE"),
    ("frame cafe", "A-FRAME CAFE (ARC'TERYX)", "580 BROADWAY"),
    ("Coffee Cloud LLC", "CLOUD TEA", "787 SENECA AVENUE"),
]


@pytest.mark.parametrize(("said", "name", "address"), SUBSET_CASES)
def test_c_token_subset_name_never_auto_matches_or_scores_as_strong(
    said: str, name: str, address: str
) -> None:
    wrong = snap(name, address)
    result = run(snapshot(), said, home_hint(wrong))
    assert result.needs_review is True
    assert result.cafe_id != wrong.id, "a cafe missing a distinctive token is not suggested"
    for c in result.candidates:
        if c["cafe_id"] == wrong.id:
            assert float(c["name_score"]) < AUTO_MATCH_NAME_SCORE, c


@pytest.mark.parametrize(("said", "name", "address"), SUBSET_CASES)
def test_c_token_subset_name_never_auto_matches_with_a_borough_hint(
    said: str, name: str, address: str
) -> None:
    wrong = snap(name, address)
    result = run(snapshot(), said, home_hint(wrong), borough=wrong.borough)
    assert result.needs_review is True
    assert result.cafe_id != wrong.id


# --- (d) A street hint is address evidence ----------------------------------------

GRIZZLY = ("Grizzly Coffee", "992 Coney Island Ave")


def test_d_coney_island_ave_location_hint_auto_matches_the_only_grizzly_there() -> None:
    grizzly = snap(*GRIZZLY)
    result = run(snapshot(), "Grizzly coffee", "Coney Island Ave")
    assert result.cafe_id == grizzly.id
    assert result.needs_review is False


def test_d_coney_island_ave_address_hint_auto_matches_with_borough() -> None:
    grizzly = snap(*GRIZZLY)
    result = run(
        snapshot(), "Grizzly coffee", None, borough="Brooklyn", address_hint="Coney Island Ave"
    )
    assert result.cafe_id == grizzly.id
    assert result.needs_review is False


def test_d_street_hint_picks_the_branch_on_that_street() -> None:
    chashni = snap("CHASHNI BUBBLE TEA", "1061 CONEY ISLAND AVENUE")
    result = run(snapshot(), "Chashni Bubble Tea", "Coney Island Ave")
    assert result.cafe_id == chashni.id
    assert result.needs_review is False


def test_d_two_same_name_cafes_on_the_street_need_review() -> None:
    twin = invented(9003, "Grizzly Coffee", "1500 Coney Island Ave", 40.6190, -73.9640, BROOKLYN)
    result = run([*snapshot(), twin], "Grizzly coffee", "Coney Island Ave")
    assert result.needs_review is True


def test_d_street_hint_for_a_cafe_on_another_street_does_not_auto_match() -> None:
    result = run(snapshot(), "Konditori", "Coney Island Ave")
    assert result.needs_review is True


def test_d_street_hint_does_not_count_for_a_different_name_on_that_street() -> None:
    result = run(snapshot(), "Grizzly Grounds", "Coney Island Ave")
    assert result.needs_review is True


# --- (e) and (i) Cross-street hints prefer the nearest branch --------------------

CROSS_STREET_CASES = [
    # (said, location_hint, borough, address_hint, expected (name, address), branches)
    (
        "Plowshare",
        None,
        None,
        "125th St",
        ("PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE"),
        [("PLOWSHARES COFFEE", "2730 BROADWAY")],
    ),
    (
        "Plowshare",
        None,
        "Manhattan",
        "125th St",
        ("PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE"),
        [("PLOWSHARES COFFEE", "2730 BROADWAY")],
    ),
    (
        "Plowshare",
        None,
        "Manhattan",
        "105th St",
        ("PLOWSHARES COFFEE", "2730 BROADWAY"),
        [("PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE")],
    ),
    (
        "Oren's Daily Roast",
        None,
        "Manhattan",
        "82nd St",
        ("Oren's Daily Roast", "1574 1st Ave"),
        [("OREN'S DAILY ROAST", "2882 BROADWAY"), ("Oren's Daily Roast", "434 3rd Ave")],
    ),
    (
        "Oren's Daily Roast",
        None,
        "Manhattan",
        "113th St",
        ("OREN'S DAILY ROAST", "2882 BROADWAY"),
        [("Oren's Daily Roast", "1574 1st Ave"), ("Oren's Daily Roast", "434 3rd Ave")],
    ),
    (
        "Oren's Daily Roast",
        None,
        "Manhattan",
        "30th St",
        ("Oren's Daily Roast", "434 3rd Ave"),
        [("OREN'S DAILY ROAST", "2882 BROADWAY"), ("Oren's Daily Roast", "1574 1st Ave")],
    ),
    (
        "Charlotte Cafe",
        None,
        "Manhattan",
        "84th St",
        ("Charlotte Cafe", "2541 Broadway"),
        [("CHARLOTTE CAFE", "1158 2 AVENUE"), ("Charlotte Cafe", "605 2nd Ave")],
    ),
    (
        "Daily Provisions",
        None,
        "Manhattan",
        "78th St",
        ("Daily Provisions", "375 Amsterdam Ave"),
        [("Daily Provisions", "103 E 19th St"), ("Daily Provisions", "29 Bedford St")],
    ),
]


@pytest.mark.parametrize(
    ("said", "hint", "borough", "address", "expected", "others"), CROSS_STREET_CASES
)
def test_e_i_cross_street_hint_prefers_the_nearest_same_name_branch(
    said: str,
    hint: str | None,
    borough: str | None,
    address: str,
    expected: tuple[str, str],
    others: list[tuple[str, str]],
) -> None:
    want = snap(*expected)
    result = run(snapshot(), said, hint, borough=borough, address_hint=address)
    ids = candidate_ids(result)
    assert ids and ids[0] == want.id, [describe(i) for i in ids]
    assert result.cafe_id == want.id, describe(result.cafe_id)
    for other in others:
        assert snap(*other).id in ids, (other, [describe(i) for i in ids])


def test_e_every_same_name_branch_is_a_candidate_inside_a_neighbourhood_hint() -> None:
    """Mention 47 never had the 125th St branch as a candidate."""
    result = run(snapshot(), "Plowshare", "Morningside Heights", address_hint="125th St")
    ids = candidate_ids(result)
    roasters = snap("PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE")
    broadway = snap("PLOWSHARES COFFEE", "2730 BROADWAY")
    assert roasters.id in ids and broadway.id in ids, [describe(i) for i in ids]
    assert ids[0] == roasters.id
    assert result.cafe_id in (None, roasters.id)


def test_i_single_branch_with_a_bare_street_hint_is_still_suggested() -> None:
    """Madame Bonte "84th St": one branch, so no wrong auto-match is possible; the
    hint must not lose the suggestion."""
    bonte = snap("MADAME BONTE", "1834 2 AVENUE")
    result = run(snapshot(), "Madame Bonte", "Upper East Side", address_hint="84th St")
    assert result.cafe_id == bonte.id


def test_i_single_branch_on_the_hinted_street_is_suggested() -> None:
    flies = snap("Five Flies", "554 W 158th St")
    result = run(snapshot(), "Five Flies", None, borough="Manhattan", address_hint="158th St")
    assert result.cafe_id == flies.id


# --- (f) Abbreviated hint aliases ---------------------------------------------------


@pytest.mark.parametrize(
    ("hint", "expected"),
    [
        ("Union Sq", "Union Square"),
        ("Wall St", "Financial District"),
        ("Morningside", "Morningside Heights"),
        ("St. Marks Place", "East Village"),
        ("St Marks Pl", "East Village"),
        ("Arthur Ave", "Belmont"),
        ("Bedford stop", "Williamsburg"),
        ("off the Bedford L stop", "Williamsburg"),
    ],
)
def test_f_abbreviated_hint_alias_resolves(hint: str, expected: str) -> None:
    area = resolve_hint(hint)
    assert isinstance(area, Neighborhood), (hint, area)
    assert area.name == expected


def test_f_parkside_resolves_to_brooklyn_near_prospect_park() -> None:
    area = resolve_hint("Parkside")
    assert isinstance(area, Neighborhood), area
    assert area.borough == BROOKLYN
    assert area.name in {"Prospect Lefferts Gardens", "Flatbush"}


def test_f_coney_island_ave_resolves_to_brooklyn_not_the_coney_island_neighbourhood() -> None:
    area = resolve_hint("Coney Island Ave")
    assert isinstance(area, Neighborhood | Borough), area
    assert area_borough(area) == BROOKLYN
    assert not (isinstance(area, Neighborhood) and area.name == "Coney Island")


@pytest.mark.parametrize("hint", ["Flatbush Ave", "Williamsburg Bridge", "Jamaica Bay"])
def test_f_existing_street_and_landmark_hints_still_resolve_to_nothing(hint: str) -> None:
    assert resolve_hint(hint) is None


# --- (g) Parenthetical branch hints, read by the matcher ----------------------------


def test_g_parenthetical_cross_street_in_the_name_picks_that_branch() -> None:
    roasters = snap("PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE")
    broadway = snap("PLOWSHARES COFFEE", "2730 BROADWAY")
    result = run(snapshot(), "Plowshare (125th)")
    ids = candidate_ids(result)
    assert ids and ids[0] == roasters.id, [describe(i) for i in ids]
    assert broadway.id in ids
    assert result.cafe_id == roasters.id


def test_g_parenthetical_other_cross_street_picks_the_other_branch() -> None:
    broadway = snap("PLOWSHARES COFFEE", "2730 BROADWAY")
    result = run(snapshot(), "Plowshare (105th St)")
    assert result.cafe_id == broadway.id


def test_g_parenthetical_neighbourhood_acts_as_the_location_hint() -> None:
    panther = snap("Panther Coffee", "100 W 12th St")
    hood = home_hint(panther)
    explicit = run(snapshot(), "Panther Coffee", hood)
    assert explicit.cafe_id == panther.id and explicit.needs_review is False
    result = run(snapshot(), f"Panther Coffee ({hood})")
    assert result.cafe_id == panther.id
    assert result.needs_review is False
    resolved = result.reasons["resolved_area"]
    assert isinstance(resolved, dict) and resolved["name"] == hood


# --- (h) review_other_branch drops the suggestion, criterion 3 ----------------------


@pytest.mark.parametrize(
    ("name", "address"),
    [
        ("Drip Coffee Makers", "100 Henry St"),
        ("Austin's Cafe", "10 Park Ave"),
        ("TE COMPANY", "163 WEST 10 STREET"),
        ("PLANTSHED", "31 JANE STREET"),
    ],
)
def test_h_criterion_3_other_branch_review_carries_no_suggestion(name: str, address: str) -> None:
    """Another branch of the name exists in the borough: the review row must not
    suggest either branch (choice: drop the suggestion)."""
    cafe = snap(name, address)
    result = run(snapshot(), name.title(), home_hint(cafe))
    assert result.needs_review is True
    assert result.cafe_id is None, (result.reasons["rule"], describe(result.cafe_id))


def test_h_criterion_3_no_other_branch_suggestion_anywhere_in_the_sweep() -> None:
    assert _sweep().branch_suggestions == []


# --- (j) Digit and word numbers in names --------------------------------------------


def test_j_five_flies_digit_form_scores_as_the_word_form_and_is_suggested() -> None:
    flies = snap("Five Flies", "554 W 158th St")
    result = run(snapshot(), "5 Flies Coffee")
    assert result.cafe_id == flies.id, [describe(i) for i in candidate_ids(result)]
    score = next(float(c["name_score"]) for c in result.candidates if c["cafe_id"] == flies.id)
    assert score >= AUTO_MATCH_NAME_SCORE


def test_j_five_flies_digit_form_with_its_neighbourhood() -> None:
    flies = snap("Five Flies", "554 W 158th St")
    result = run(snapshot(), "5 Flies Coffee", home_hint(flies))
    assert result.cafe_id == flies.id


@pytest.mark.parametrize(
    ("said", "name", "address", "hint"),
    [
        ("2 Hands", "Two Hands", "262 Kent Ave", "Williamsburg"),
        ("1 Girl Cookies", "One Girl Cookies", "254 36th St Ste 106", None),
        ("Cafe One of a Kind", "Cafe 1 of a Kind", "255-13 Northern Blvd", None),
        ("Cafe 1", "Cafe One", "1619 Amsterdam Ave", None),
    ],
)
def test_j_one_and_two_digit_and_word_forms_match(
    said: str, name: str, address: str, hint: str | None
) -> None:
    want = snap(name, address)
    result = run(snapshot(), said, hint)
    assert result.cafe_id == want.id, [describe(i) for i in candidate_ids(result)]
    score = next(float(c["name_score"]) for c in result.candidates if c["cafe_id"] == want.id)
    assert score >= AUTO_MATCH_NAME_SCORE
