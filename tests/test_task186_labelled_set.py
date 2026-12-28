"""Task 186, criterion 2: the opportunity 15 labelled set does not regress.

Criterion 2: correct counts and precision may only go up, wrong counts only down, and
the existing matcher tests pass.

The baseline is the one task 199 measured on main and pinned in
``tests/test_task199_matcher_decimals.py`` (main d071aab has the same numbers):
auto-accept 107 correct / 1 wrong (n 111), suggested 64 correct / 1 wrong (n 68),
holdout auto-accept 54 / 1 and suggested 34 / 1, wrong by rule
``name_in_neighborhood`` 1 and ``review_chain`` 1, place accepts
``accept_name_distance`` 26 / 0 and ``accept_phone_name_distance`` 4 / 1, and place
false accepts one-token 1, multi-token 0. The report is computed once per session by
that module's cached ``_labelled``.

Moving a correct suggestion to a correct auto-accept (the expected effect of Lenox
Hill on m176) takes one correct away from ``suggested``, so ``suggested`` correct and
precision are judged with the auto-accepts (``linked``); wrong counts stay pinned per
total. Task 186 amended the task 199 test the same way.

On top of the totals, the labelled pairs whose hints name a task 186 area are pinned
one by one (``tests/fixtures/match_labels/mention_pairs.json``): m176 "java girl"
(Lenox Hill), labelled same as cafe 980 JAVA GIRL at 348 E 66th St, stored as a
``review_borough_only`` suggestion; m263 "Head Hi" (Brooklyn Navy Yard, Flushing Ave),
an auto ``street_match`` to cafe 886; m611 "Capital One Café" (Lincoln Square, 1843
Broadway), an auto ``address_match`` to cafe 417.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.matching import mention_match
from tests.mention_load_support import mention
from tests.test_task199_matcher_decimals import (
    EPS,
    MENTION_BASELINE,
    MENTION_HOLDOUT_BASELINE,
    MENTION_RULE_WRONG,
    PLACE_ACCEPT_BASELINE,
    PLACE_FALSE_ACCEPTS,
    _labelled,
    _snapshot_index,
    linked,
)

PAIRS = Path(__file__).resolve().parent / "fixtures" / "match_labels" / "mention_pairs.json"
NEW_AREA_WORDS = (
    "yorkville",
    "lincoln square",
    "lenox hill",
    "lennox hill",
    "sutton place",
    "bath beach",
    "eltingville",
    "great kills",
    "hunts point",
    "throggs neck",
    "throgs neck",
    "navy yard",
    "brooklyn bridge park",
    "south slope",
    "montrose",
)


def _pairs() -> list[dict[str, Any]]:
    data = json.loads(PAIRS.read_text(encoding="utf-8"))
    pairs: list[dict[str, Any]] = data["pairs"]
    return pairs


def _pair(pair_id: str) -> dict[str, Any]:
    (found,) = [p for p in _pairs() if p["pair_id"] == pair_id]
    return found


def _match(pair: dict[str, Any]) -> mention_match.MentionMatch:
    return mention_match.match_mention(
        mention(
            pair["raw_name"],
            pair["location_hint"],
            borough=pair["borough"],
            address_hint=pair["address_hint"],
        ),
        _snapshot_index(),
    )


def _resolved_name(result: mention_match.MentionMatch) -> object:
    area = result.reasons.get("resolved_area")
    return area.get("name") if isinstance(area, dict) else None


def _names_new_area(pair: dict[str, Any]) -> bool:
    text = " ".join(str(pair.get(k) or "") for k in ("location_hint", "address_hint")).lower()
    return any(word in text for word in NEW_AREA_WORDS)


# --- Criterion 2: totals ---------------------------------------------------------


def test_criterion_2_labelled_set_is_the_baseline_set() -> None:
    report = _labelled()["mentions"]
    assert report["mentions"] == 223
    assert report["with_same_pair"] == 190


def test_criterion_2_auto_accept_totals_do_not_regress() -> None:
    got = _labelled()["mentions"]["auto_accept"]
    base = MENTION_BASELINE["auto_accept"]
    assert got["correct"] >= base["correct"], got
    assert got["wrong"] <= base["wrong"], got
    assert got["precision"] >= base["precision"] - EPS, got
    assert got["recall"] >= base["recall"] - EPS, got


def test_criterion_2_suggestions_gain_no_wrong_and_linked_totals_do_not_regress() -> None:
    """A correct suggestion promoted to a correct auto-accept is no regression, so the
    suggested correct count is judged with the auto-accepts (``linked``, the rule the
    amended task 199 test uses); wrong suggestions may only go down."""
    mentions = _labelled()["mentions"]
    assert mentions["suggested"]["wrong"] <= MENTION_BASELINE["suggested"]["wrong"]
    got, base = linked(mentions), linked(MENTION_BASELINE)
    assert got["correct"] >= base["correct"], got
    assert got["wrong"] <= base["wrong"], got
    assert got["precision"] >= base["precision"] - EPS, got


def test_criterion_2_holdout_does_not_regress() -> None:
    mentions = _labelled()["mentions"]
    auto = mentions["auto_accept"]["holdout"]
    base = MENTION_HOLDOUT_BASELINE["auto_accept"]
    assert auto["correct"] >= base["correct"], auto
    assert auto["wrong"] <= base["wrong"], auto
    assert auto["precision"] >= base["precision"] - EPS, auto
    holdout = {k: mentions[k]["holdout"] for k in ("auto_accept", "suggested")}
    assert holdout["suggested"]["wrong"] <= MENTION_HOLDOUT_BASELINE["suggested"]["wrong"]
    assert linked(holdout)["correct"] >= linked(MENTION_HOLDOUT_BASELINE)["correct"]


def test_criterion_2_no_rule_gains_a_wrong_match() -> None:
    rules = _labelled()["mentions"]["rules"]
    over = {r: v["wrong"] for r, v in rules.items() if v["wrong"] > MENTION_RULE_WRONG.get(r, 0)}
    assert not over


def test_criterion_2_place_rules_do_not_regress() -> None:
    places = _labelled()["places"]
    for rule, base in PLACE_ACCEPT_BASELINE.items():
        got = places["rules"].get(rule, {"correct": 0, "wrong": 0})
        assert got["correct"] >= base["correct"], (rule, got)
        assert got["wrong"] <= base["wrong"], (rule, got)
    for kind, base_fa in PLACE_FALSE_ACCEPTS.items():
        assert places[kind]["false_accepts"] <= base_fa, (kind, places[kind])


# --- Criterion 2: the labelled pairs that name a new area -------------------------


def test_criterion_2_java_girl_in_lenox_hill_becomes_a_correct_auto_accept() -> None:
    """m176 is labelled same; with Lenox Hill known it is the one JAVA GIRL in the circle.
    This is the gain the task expects on the labelled set (auto-accept 107 -> 108)."""
    pair = _pair("m176-c980")
    assert pair["label"] == "same"
    result = _match(pair)
    assert _resolved_name(result) == "Lenox Hill"
    assert (result.cafe_id, result.needs_review) == (980, False), result.reasons["rule"]


def test_criterion_2_auto_accept_correct_count_rises_by_the_lenox_hill_pair() -> None:
    assert (
        _labelled()["mentions"]["auto_accept"]["correct"]
        >= MENTION_BASELINE["auto_accept"]["correct"] + 1
    )


@pytest.mark.parametrize(("pair_id", "cafe_id"), [("m263-c886", 886), ("m611-c417", 417)])
def test_criterion_2_existing_auto_links_with_a_new_area_hint_stay(
    pair_id: str, cafe_id: int
) -> None:
    pair = _pair(pair_id)
    result = _match(pair)
    assert (result.cafe_id, result.needs_review) == (cafe_id, False), result.reasons["rule"]


def test_sweep_labelled_pairs_naming_a_new_area_are_never_wrongly_confirmed() -> None:
    """Every labelled pair whose hint names a task 186 area: an auto-accept must be the
    pair's cafe when it is labelled same, and never the pair's cafe when it is labelled
    different."""
    checked = 0
    wrong = []
    for pair in _pairs():
        if not _names_new_area(pair) or pair["label"] not in ("same", "different"):
            continue
        checked += 1
        result = _match(pair)
        if result.needs_review or result.cafe_id is None:
            continue
        is_pair_cafe = result.cafe_id == pair["cafe"]["id"]
        if (pair["label"] == "same") != is_pair_cafe:
            wrong.append((pair["pair_id"], pair["label"], result.cafe_id))
    assert checked >= 3
    assert not wrong
