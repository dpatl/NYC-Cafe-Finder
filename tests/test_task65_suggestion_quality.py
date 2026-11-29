"""Acceptance tests for task 65: matcher suggestion quality.

Task 63's re-match found 4 of 19 changed suggestions worse (rows 39, 109, 653, 671,
all ``needs_review``). The rule changes this task drives:

(a) with an address or street hint, a candidate on that street is preferred as the
    suggestion over a higher fuzzy score;
(b) no suggestion from a fuzzy name score below 90 unless the mention's distinctive
    token is an exact token of the cafe name (names of 4 characters or fewer need an
    exact token match);
(c) the strict-subset cap is softened for generic suffixes ("& goods", "& bakery",
    "& bar", "cafe", "coffee" and similar);
(d) ``review_other_branch`` may keep a suggestion when that branch is inside the
    resolved neighbourhood.

Criteria:
1. rows 39, 109, 653 and 671 get the correct suggestion (653: none, or the museum's
   own cafe, which is in cafes as The Trie Cafe);
2. the task 44 leave-one-out sweeps still show 0 avoidable wrong auto-matches (guarded
   by ``tests/test_task44_*``, unchanged here);
3. suggestion precision on the labelled set is reported and is at least the baseline
   measured on main 336038e and recorded in the fixture;
4. all checks pass.

The labelled set is ``tests/fixtures/suggestion_labels_task65.json``: real
needs_review rows (names and hints only) with their true cafe, against the subset of
cafes that reproduces main's match for every entry. Offline: no table is read or
written. Fixture cafe ids are renumbered, so cafes are looked up by name and address.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.mention_match import (
    RULE_OTHER_BRANCH,
    MentionIndex,
    MentionMatch,
    build_index,
    match_mention,
)
from tests.mention_load_support import mention

FIXTURE = Path(__file__).parent / "fixtures" / "suggestion_labels_task65.json"
NAMED_ROWS = (39, 109, 653, 671)
MIN_CERTAIN_ENTRIES = 24


# --- Fixture ------------------------------------------------------------------------


@cache
def _data() -> dict[str, Any]:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def _cafes() -> list[ExistingCafe]:
    return [
        ExistingCafe(
            int(r["id"]),
            str(r["name"]),
            r["address"],
            None,
            None,
            r["latitude"],
            r["longitude"],
            r["borough"],
        )
        for r in _data()["cafes"]
    ]


@cache
def _index() -> MentionIndex:
    return build_index(_cafes())


@cache
def _by_id() -> dict[int, ExistingCafe]:
    return {c.id: c for c in _cafes()}


def _entries() -> list[dict[str, Any]]:
    entries = _data()["mentions"]
    assert isinstance(entries, list)
    return entries


def _entry(row: int) -> dict[str, Any]:
    found = [e for e in _entries() if row in e["rows"]]
    assert len(found) == 1, row
    return found[0]


def _cafe(name: str, address: str) -> ExistingCafe:
    found = [c for c in _cafes() if c.name == name and c.address == address]
    assert len(found) == 1, (name, address)
    return found[0]


def _match(entry: dict[str, Any]) -> MentionMatch:
    """What ``pipeline.extract.rematch`` would compute for the entry's rows."""
    m = mention(
        entry["raw_name"],
        entry["location_hint"],
        borough=entry["borough"],
        address_hint=entry["address_hint"],
    )
    return match_mention(m, _index())


def _describe(cafe_id: int | None) -> str:
    if cafe_id is None:
        return "no suggestion"
    c = _by_id()[cafe_id]
    return f"{c.name} @ {c.address}"


def _label_id(entry: dict[str, Any]) -> int | None:
    """The fixture id of the labelled cafe; None for 'absent' or an unknown branch."""
    label = entry["label"]
    if not isinstance(label, dict):
        return None
    return _cafe(label["name"], label["address"]).id


def _gated() -> list[dict[str, Any]]:
    return [e for e in _entries() if not e["uncertain"]]


def _precision() -> tuple[int, int, list[str]]:
    """``(correct, suggested, wrong)`` over the certain entries, counted per row.

    A row is suggested when the matcher gives it a ``cafe_id`` (a needs_review
    suggestion, or an auto-match a stored negation keeps in review); it is correct
    when that cafe is the label. An 'absent' label makes every suggestion wrong.
    """
    correct = suggested = 0
    wrong: list[str] = []
    for entry in _gated():
        got = _match(entry).cafe_id
        if got is None:
            continue
        n = len(entry["rows"])
        suggested += n
        if got == _label_id(entry):
            correct += n
        else:
            wrong.append(
                f"rows {entry['rows']} {entry['raw_name']!r}: {_describe(got)}"
                f" (label {_describe(_label_id(entry))})"
            )
    return correct, suggested, wrong


def test_fixture_is_anonymised_and_large_enough() -> None:
    data = _data()
    assert set(data) == {"description", "baseline", "cafes", "mentions"}
    for row in data["cafes"]:
        assert set(row) == {"id", "name", "address", "borough", "latitude", "longitude"}
        for key in ("latitude", "longitude"):
            if row[key] is not None:
                assert len(str(row[key]).split(".")[-1]) <= 4
    allowed = {
        "rows",
        "raw_name",
        "location_hint",
        "borough",
        "address_hint",
        "uncertain",
        "label",
        "note",
        "no_suggestion_ok",
    }
    for entry in _entries():
        assert set(entry) <= allowed, set(entry) - allowed
        assert isinstance(entry["uncertain"], bool)
        assert (
            entry["label"] == "absent"
            or entry["label"] is None
            or set(entry["label"])
            == {
                "name",
                "address",
            }
        )
        if entry["label"] is None:
            assert entry["uncertain"], entry  # an unknown branch is never gated
        _label_id(entry)  # every labelled cafe is in the fixture, exactly once
    gated = _gated()
    assert len(gated) >= MIN_CERTAIN_ENTRIES
    for row in NAMED_ROWS:
        assert not _entry(row)["uncertain"]


# --- Criterion 1: the four rows task 63 made worse ---------------------------------


def test_criterion_1_row_39_anew_cafe_on_hudson_suggests_anew_cafe_and_goods() -> None:
    """(a) + (c): "anew cafe" with a Hudson St hint means ANEW CAFE & GOODS, 526
    Hudson Street, not CAFE NEW on W 12th St."""
    want = _cafe("ANEW CAFE & GOODS", "526 HUDSON STREET")
    result = _match(_entry(39))
    assert result.cafe_id == want.id, _describe(result.cafe_id)
    assert result.needs_review is True


def test_criterion_1_row_109_urban_backyard_hudson_square_suggests_6th_ave_branch() -> None:
    """(d): the 161 6th Ave branch is inside Hudson Square; the Mulberry St branch is
    not, so review_other_branch keeps the suggestion."""
    want = _cafe("URBAN BACKYARD", "161 6 AVENUE")
    result = _match(_entry(109))
    assert result.cafe_id == want.id, (result.reasons["rule"], _describe(result.cafe_id))
    assert result.needs_review is True


def test_criterion_1_row_653_the_cloisters_does_not_suggest_the_cloister_cafe() -> None:
    """The Cloisters is the museum; its cafe is The Trie Cafe (99 Margaret Corbin
    Drive), which is in cafes. No suggestion, or that cafe, is correct."""
    trie = _cafe("The Trie Café", "99 Margaret Corbin Drive")
    result = _match(_entry(653))
    assert result.cafe_id in (None, trie.id), _describe(result.cafe_id)
    assert result.needs_review is True


def test_criterion_1_row_671_mud_coffee_on_east_9th_suggests_mud_spot() -> None:
    """(a) + (b): MUD SPOT is on the hinted E 9th St; Cafe Maud (2nd Ave) shares no
    exact token with "Mud"."""
    want = _cafe("MUD SPOT", "307 E 9th St")
    result = _match(_entry(671))
    assert result.cafe_id == want.id, _describe(result.cafe_id)
    assert result.needs_review is True


@pytest.mark.parametrize("row", NAMED_ROWS)
def test_criterion_1_named_rows_are_labelled_as_the_task_says(row: int) -> None:
    labels = {
        39: ("ANEW CAFE & GOODS", "526 HUDSON STREET"),
        109: ("URBAN BACKYARD", "161 6 AVENUE"),
        653: ("The Trie Café", "99 Margaret Corbin Drive"),
        671: ("MUD SPOT", "307 E 9th St"),
    }
    entry = _entry(row)
    assert (entry["label"]["name"], entry["label"]["address"]) == labels[row]
    assert entry.get("no_suggestion_ok", False) is (row == 653)


# --- Criterion 3: suggestion precision on the labelled set -------------------------


def test_criterion_3_suggestion_precision_is_reported_and_at_least_the_baseline(
    capsys: pytest.CaptureFixture[str],
) -> None:
    baseline = _data()["baseline"]
    assert isinstance(baseline, dict), "baseline not recorded in the fixture"
    correct, suggested, wrong = _precision()
    precision = correct / suggested if suggested else 0.0
    with capsys.disabled():
        print(
            f"\nsuggestion precision: {correct}/{suggested} = {precision:.4f}"
            f" (baseline {baseline['correct']}/{baseline['suggested']}"
            f" = {baseline['precision']:.4f} on {baseline['measured_on']})"
        )
        for line in wrong:
            print(f"  wrong: {line}")
    assert suggested > 0
    assert precision >= baseline["precision"], "\n".join(wrong)


def test_criterion_3_baseline_is_consistent() -> None:
    baseline = _data()["baseline"]
    assert isinstance(baseline, dict), "baseline not recorded in the fixture"
    assert baseline["correct"] <= baseline["suggested"]
    assert baseline["precision"] == pytest.approx(baseline["correct"] / baseline["suggested"])
    assert baseline["gated_entries"] == len(_gated())
    assert baseline["gated_rows"] == sum(len(e["rows"]) for e in _gated())
    assert baseline["min_correct"] == baseline["correct"] == len(baseline["correct_rows_on_main"])
    gated_rows = {r for e in _gated() for r in e["rows"]}
    assert set(baseline["correct_rows_on_main"]) <= gated_rows


def test_criterion_3_coverage_correct_suggestions_stay_at_least_the_baseline(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Precision alone would pass if (b) blanked correct suggestions (Bcup -> B-CUP
    CAFE): the number of correctly suggested certain rows must not drop below the
    baseline. Rows that lose a correct suggestion are printed."""
    baseline = _data()["baseline"]
    assert isinstance(baseline, dict), "baseline not recorded in the fixture"
    correct_now: set[int] = set()
    lost: list[str] = []
    was_correct = set(baseline["correct_rows_on_main"])
    for entry in _gated():
        got = _match(entry).cafe_id
        if got is not None and got == _label_id(entry):
            correct_now.update(entry["rows"])
        elif was_correct & set(entry["rows"]):
            lost.append(
                f"rows {entry['rows']} {entry['raw_name']!r}: now {_describe(got)}"
                f" (label {_describe(_label_id(entry))})"
            )
    with capsys.disabled():
        print(
            f"\ncorrect suggestions: {len(correct_now)} (minimum {baseline['min_correct']});"
            f" {len(lost)} entr{'y' if len(lost) == 1 else 'ies'} lost a correct suggestion"
        )
        for line in lost:
            print(f"  lost: {line}")
    assert len(correct_now) >= baseline["min_correct"], "\n".join(lost)


def test_criterion_3_no_named_row_is_a_wrong_suggestion() -> None:
    """The four named rows count in the gate; none may stay a wrong suggestion."""
    for row in NAMED_ROWS:
        entry = _entry(row)
        got = _match(entry).cafe_id
        ok = got == _label_id(entry) or (got is None and entry.get("no_suggestion_ok", False))
        assert ok, (row, _describe(got))


# --- Guards -------------------------------------------------------------------------


def _invented(id_: int, name: str, address: str, lat: float, lon: float, borough: str) -> Any:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


def _run(cafes: list[ExistingCafe], name: str, hint: str | None = None, **kw: Any) -> Any:
    return match_mention(mention(name, hint, **kw), build_index(cafes))


@pytest.mark.parametrize(
    ("row", "name", "address"),
    [
        (193, "SOLID STATE COFFEE", "104 WEST 71 STREET"),
        (378, "Lion's Milk", "104 Roebling St"),
        (380, "ODD FOX COFFEE", "984 MANHATTAN AVENUE"),
        (349, "FOR THE RECORD", "1107 MANHATTAN AVENUE"),
        (168, "Cafe-Flor", "218 8th Ave"),
    ],
)
def test_guard_exact_name_in_the_neighbourhood_still_auto_matches(
    row: int, name: str, address: str
) -> None:
    """These rows are in review only for a stored negation; the match itself must stay
    an auto-match by name in the neighbourhood."""
    result = _match(_entry(row))
    assert result.cafe_id == _cafe(name, address).id, _describe(result.cafe_id)
    assert result.needs_review is False, result.reasons["rule"]


def test_guard_b_keeps_cafe_grumpy_for_cafe_grumpy_chelsea() -> None:
    """A branch name that only adds the hinted neighbourhood ("CAFE GRUMPY CHELSEA")
    is still the right suggestion for "Cafe Grumpy" in Chelsea; (b) and (c) must not
    leave it unsuggested."""
    cafes = [
        _invented(1, "CAFE GRUMPY CHELSEA", "224 W 20th St", 40.7428, -73.9982, "Manhattan"),
        _invented(2, "CAFE GRUMPY", "193 MESEROLE AVENUE", 40.7284, -73.9486, "Brooklyn"),
        _invented(3, "GRUMPY BEAN", "10 W 19th St", 40.7400, -73.9930, "Manhattan"),
        _invented(4, "BLUE BOTTLE COFFEE", "450 W 15th St", 40.7425, -74.0060, "Manhattan"),
    ]
    result = _run(cafes, "Cafe Grumpy", "Chelsea")
    assert result.cafe_id == 1, (result.reasons["rule"], result.candidates)


@pytest.mark.parametrize(
    ("said", "hint", "name", "address"),
    [
        # fuzzy 86.96 < 90, but "madame" is an exact token of the cafe name
        ("Madame Sou Sou", "Astoria", "Madame Sousou Cafe", "31-05 33rd St"),
        # fuzzy >= 90 plurals and spellings keep their suggestion
        ("Grumpys", "Greenpoint", "CAFE GRUMPY", "193 MESEROLE AVENUE"),
        ("Plowshare", None, "PLOWSHARES COFFEE ROASTERS", "1351 AMSTERDAM AVENUE"),
    ],
)
def test_guard_b_keeps_correct_fuzzy_suggestions_with_a_shared_distinctive_token(
    said: str, hint: str | None, name: str, address: str
) -> None:
    entry = next(e for e in _entries() if e["raw_name"] == said and e["location_hint"] == hint)
    result = _match(entry)
    assert result.cafe_id == _cafe(name, address).id, _describe(result.cafe_id)


def test_guard_b_madame_sousou_stays_suggested_in_isolation() -> None:
    cafes = [
        _invented(1, "Madame Sousou Cafe", "31-05 33rd St", 40.7640, -73.9180, "Queens"),
        _invented(2, "ASTORIA COFFEE", "30-04 30th St", 40.7660, -73.9200, "Queens"),
    ]
    result = _run(cafes, "Madame Sou Sou", "Astoria")
    assert result.cafe_id == 1, result.candidates


def test_guard_b_no_suggestion_below_90_without_an_exact_distinctive_token() -> None:
    """ "Mud coffee" scores 85.71 against "Cafe Maud" but shares no exact token: with no
    better candidate, no suggestion at all."""
    cafes = [
        _invented(1, "Café Maud", "132 2nd Ave", 40.7287, -73.9874, "Manhattan"),
        _invented(2, "BLUE BOTTLE COFFEE", "1 Rockefeller Plaza", 40.7590, -73.9790, "Manhattan"),
    ]
    result = _run(cafes, "Mud coffee", None, borough="Manhattan", address_hint="E 9th St")
    assert result.cafe_id is None, result.candidates
    assert result.needs_review is True


def test_guard_b_short_name_needs_an_exact_token() -> None:
    """A name of 4 characters or fewer ("Moka") is not suggested for a near spelling
    ("MOA COFFEE") that lacks the token."""
    cafes = [
        _invented(1, "MOA COFFEE", "31-86 37 STREET", 40.7570, -73.9220, "Queens"),
        _invented(2, "ASTORIA BEAN", "30-04 30th St", 40.7660, -73.9200, "Queens"),
    ]
    result = _run(cafes, "Moka", "Astoria")
    assert result.cafe_id is None, result.candidates


def test_guard_a_street_preference_keeps_the_exact_name_on_the_street() -> None:
    """A street hint prefers the on-street candidate, but never over the exact name on
    that same street."""
    cafes = [
        _invented(1, "THAYER", "99 AVENUE B", 40.7240, -73.9810, "Manhattan"),
        _invented(2, "B-CUP CAFE", "204 AVENUE B", 40.7280, -73.9790, "Manhattan"),
        _invented(3, "THAYER STREET CAFE", "10 W 4th St", 40.7300, -73.9970, "Manhattan"),
    ]
    result = _run(cafes, "Thayer", None, borough="Manhattan", address_hint="Avenue B")
    assert result.cafe_id == 1, result.candidates


def test_guard_a_street_hint_never_suggests_an_unrelated_name_on_the_street() -> None:
    cafes = [
        _invented(1, "THIRD RAIL COFFEE", "240 E 3rd St", 40.7230, -73.9810, "Manhattan"),
        _invented(2, "MOTHER COFFEE", "1 W 3rd St", 40.7290, -73.9970, "Manhattan"),
    ]
    result = _run(cafes, "Book Club", None, borough="Manhattan", address_hint="E 3rd St")
    assert result.cafe_id is None, result.candidates


def _wv_cafes() -> list[ExistingCafe]:
    return [
        _invented(1, "COFFEE & BAKERY", "100 Bleecker St", 40.7330, -74.0040, "Manhattan"),
        _invented(2, "ROAST CAFE", "80 Perry St", 40.7350, -74.0040, "Manhattan"),
        _invented(3, "ANEW CAFE & GOODS", "526 HUDSON STREET", 40.7340, -74.0062, "Manhattan"),
        _invented(4, "PRINCE COFFEE HOUSE", "40 Carmine St", 40.7300, -74.0030, "Manhattan"),
    ]


@pytest.mark.parametrize("said", ["Coffee", "The Coffee", "Cafe"])
def test_guard_c_coffee_alone_never_auto_matches_or_is_suggested(said: str) -> None:
    result = _run(_wv_cafes(), said, "West Village")
    assert result.needs_review is True
    assert result.cafe_id is None, result.candidates


def test_guard_c_one_word_descriptive_name_never_auto_matches() -> None:
    result = _run(_wv_cafes(), "Roast", "West Village")
    assert result.needs_review is True, result.reasons["rule"]


def test_guard_c_a_missing_distinctive_token_is_still_capped() -> None:
    """Only generic suffixes are softened: "Prince Tea House" is not "PRINCE COFFEE
    HOUSE"."""
    result = _run(_wv_cafes(), "Prince Tea House", "West Village")
    assert result.cafe_id is None, result.candidates


def test_guard_c_generic_suffix_does_not_hide_the_distinctive_name() -> None:
    """ "Anew Cafe" in the West Village means ANEW CAFE & GOODS (rule c)."""
    result = _run(_wv_cafes(), "Anew Cafe", "West Village")
    assert result.cafe_id == 3, result.candidates


def _two_branch_cafes() -> list[ExistingCafe]:
    return [
        _invented(1, "URBAN BACKYARD", "161 6 AVENUE", 40.7257, -74.0040, "Manhattan"),
        _invented(2, "URBAN BACKYARD", "180 MULBERRY STREET", 40.7207, -73.9967, "Manhattan"),
    ]


def test_guard_d_other_branch_keeps_the_suggestion_inside_the_neighbourhood() -> None:
    result = _run(_two_branch_cafes(), "Urban Backyard", "Hudson Square")
    assert result.reasons["rule"] == RULE_OTHER_BRANCH
    assert result.needs_review is True
    assert result.cafe_id == 1


def test_guard_d_other_branch_is_never_an_auto_match_and_needs_one_inside() -> None:
    """Two branches inside the hinted area: no suggestion; a borough-only hint: no
    suggestion either."""
    cafes = [
        *_two_branch_cafes(),
        _invented(3, "URBAN BACKYARD", "200 Varick St", 40.7280, -74.0050, "Manhattan"),
    ]
    both = _run(cafes, "Urban Backyard", "Hudson Square")
    assert both.needs_review is True
    assert both.cafe_id is None, both.candidates
    borough = _run(_two_branch_cafes(), "Urban Backyard", "Manhattan")
    assert borough.needs_review is True
    assert borough.cafe_id is None


def test_guard_c_soft_subsets_score_exactly_91() -> None:
    """Rule (c) pins a soft subset (one name plus a generic suffix such as "bar") at
    91, not at least 91: a long name with an extra "bar" must not tie the exact name
    and take its suggestion away."""
    cafes = [
        _invented(
            1, "STUMPTOWN COFFEE GREENWICH VILLAGE", "30 W 8th St", 40.7337, -73.9990, "Manhattan"
        ),
        _invented(
            2,
            "STUMPTOWN COFFEE GREENWICH VILLAGE BAR",
            "18 W 29th St",
            40.7460,
            -73.9880,
            "Manhattan",
        ),
        _invented(3, "BLUE BOTTLE", "1 Rockefeller Plaza", 40.7590, -73.9790, "Manhattan"),
    ]
    result = _run(cafes, "Stumptown Coffee Greenwich Village", "Manhattan")
    assert result.cafe_id == 1, (result.reasons["rule"], result.candidates)
    soft = next(c for c in result.candidates if c["cafe_id"] == 2)
    assert soft["name_score"] == 91.0, result.candidates
    # The soft subset stays below the auto-match score (92); the row's own score is
    # the exact name's 100, so "match_score below 92" applies to the soft candidate.
    assert float(soft["name_score"]) < 92
    assert result.score == 100.0, result.score
