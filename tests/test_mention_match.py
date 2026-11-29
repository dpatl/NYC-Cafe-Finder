"""Acceptance tests for task 33, criteria 2 to 6 and 8 (the matcher part), and the
spec rules for ``pipeline.matching.mention_match.match_mention``.

Cafes are placed at the module's own neighbourhood centroids (see
``tests/mention_load_support.py``), so the tests do not depend on the exact
hand-entered coordinates. Matching runs against the current ``cafes`` table shape
(``ExistingCafe``) because the Overture load is blocked.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from tests.mention_load_support import (
    ABRACO_ID,
    JOE_BK_ID,
    JOE_WV_ID,
    STARBUCKS_IDS,
    area_centroid,
    cafe,
    candidate_ids,
    fixture_cafes,
    match,
    mention,
    mention_match_module,
)

REASON_KEYS = {"name_score", "hint", "resolved_area", "distance_m", "chain", "rule"}


def _json_ok(value: Any) -> None:
    json.dumps(value, allow_nan=False)


# --- Criterion 2 -----------------------------------------------------------------


def test_criterion_2_abraco_in_east_village_auto_matches() -> None:
    result = match(mention("Abraco", "East Village"))
    assert result.cafe_id == ABRACO_ID
    assert result.needs_review is False
    assert isinstance(result.reasons.get("rule"), str) and result.reasons["rule"]


def test_criterion_2_reasons_carry_every_documented_key() -> None:
    result = match(mention("Abraco", "East Village"))
    assert REASON_KEYS <= set(result.reasons)
    assert result.reasons["chain"] is False
    assert "East Village" in json.dumps(result.reasons["hint"])
    assert "east village" in json.dumps(result.reasons["resolved_area"]).lower()
    assert float(result.reasons["name_score"]) >= 92
    assert float(result.reasons["distance_m"]) < 300
    assert float(result.score) >= 92


# --- Criterion 3 -----------------------------------------------------------------


def test_criterion_3_no_hint_needs_review_and_lists_the_cafe() -> None:
    result = match(mention("Abraco"))
    assert result.needs_review is True
    assert ABRACO_ID in candidate_ids(result.candidates)


def test_spec_no_hint_clear_best_candidate_is_kept_as_cafe_id_but_still_reviewed() -> None:
    """needs_review stays true; cafe_id is the best when >= 85 and >= 8 ahead."""
    result = match(mention("Abraco"))
    assert result.needs_review is True
    assert result.cafe_id == ABRACO_ID


def test_spec_no_hint_at_all_never_auto_matches_even_with_an_address() -> None:
    """No location_hint and no borough: needs_review true always."""
    result = match(mention("Abraco", None, address_hint="81 E 7th St"))
    assert result.needs_review is True


# --- Criterion 4 -----------------------------------------------------------------


def test_criterion_4_chain_in_midtown_needs_review_without_cafe_id() -> None:
    result = match(mention("Starbucks", "Midtown"))
    assert result.needs_review is True
    assert result.cafe_id is None
    assert result.reasons["chain"] is True


def test_spec_candidates_are_capped_at_five() -> None:
    result = match(mention("Starbucks", "Midtown"))
    ids = candidate_ids(result.candidates)
    assert len(ids) == 5
    assert set(ids) <= set(STARBUCKS_IDS)
    assert len(set(ids)) == 5


def test_spec_chain_with_matching_address_hint_auto_matches_that_branch() -> None:
    """Name score 100 plus an equal ``street_key`` is the one way a chain auto-matches."""
    result = match(mention("Starbucks", "Midtown", address_hint="102 West 43rd Street"))
    assert result.cafe_id == STARBUCKS_IDS[2]
    assert result.needs_review is False
    assert result.reasons["chain"] is True


def test_spec_two_chain_cafes_are_a_chain_only_from_three() -> None:
    """Two cafes sharing a name are not a chain (threshold is 3+)."""
    result = match(mention("Joe Coffee", "West Village"))
    assert result.reasons["chain"] is False


# --- Criterion 5 -----------------------------------------------------------------


def test_criterion_5_joe_coffee_matches_the_west_village_one() -> None:
    result = match(mention("Joe Coffee", "West Village"))
    assert result.cafe_id == JOE_WV_ID
    assert result.needs_review is False


def test_spec_hint_filter_excludes_the_far_brooklyn_cafe() -> None:
    """Candidates are limited to the neighbourhood radius + 300 m."""
    result = match(mention("Joe Coffee", "West Village"))
    assert JOE_BK_ID not in candidate_ids(result.candidates)


# --- Criterion 6 -----------------------------------------------------------------


def test_criterion_6_unknown_cafe_has_no_match_and_no_candidates() -> None:
    result = match(mention("Brand New Roasters", "East Village"))
    assert result.cafe_id is None
    assert result.needs_review is True
    assert list(result.candidates) == []


# --- Spec: other review rules ---------------------------------------------------


def test_spec_two_equal_candidates_in_the_hinted_area_need_review_and_no_cafe_id() -> None:
    ev = area_centroid("East Village")
    cafes = [*fixture_cafes(), cafe(102, "Abraço", (ev[0] + 0.001, ev[1]), "86 E 7th St")]
    result = match(mention("Abraco", "East Village"), cafes)
    assert result.needs_review is True
    assert result.cafe_id is None
    assert {ABRACO_ID, 102} <= set(candidate_ids(result.candidates))


def test_spec_borough_only_hint_needs_review() -> None:
    result = match(mention("Abraco", None, borough="Manhattan"))
    assert result.needs_review is True


def test_spec_cafe_outside_the_hinted_neighborhood_does_not_auto_match() -> None:
    """Hinted Williamsburg, but the only Abraço is in the East Village."""
    result = match(mention("Abraco", "Williamsburg"))
    assert result.needs_review is True
    assert result.cafe_id is None


def test_spec_thresholds_are_module_constants() -> None:
    mm = mention_match_module()
    numeric = {
        name: value
        for name, value in vars(mm).items()
        if name.isupper() and isinstance(value, int | float) and not isinstance(value, bool)
    }
    values = set(numeric.values())
    for expected in (80, 92, 85, 8, 300, 5, 3):
        assert expected in values, f"no module constant equal to {expected}"


# --- Criterion 8 (matcher side) -------------------------------------------------


@pytest.mark.parametrize(
    ("name", "hint", "address"),
    [
        ("Abraco", "East Village", None),
        ("Abraco", None, None),
        ("Starbucks", "Midtown", None),
        ("Starbucks", "Midtown", "102 W 43rd St"),
        ("Joe Coffee", "West Village", None),
        ("Brand New Roasters", "East Village", None),
        ("Abraco", "somewhere nice", None),
    ],
)
def test_criterion_8_reasons_and_candidates_are_strict_json(
    name: str, hint: str | None, address: str | None
) -> None:
    result = match(mention(name, hint, address_hint=address))
    _json_ok(result.reasons)
    _json_ok(list(result.candidates))
    assert isinstance(result.reasons, dict)


def test_spec_match_is_deterministic() -> None:
    a = match(mention("Starbucks", "Midtown"))
    b = match(mention("Starbucks", "Midtown"))
    assert json.dumps(list(a.candidates), sort_keys=True) == json.dumps(
        list(b.candidates), sort_keys=True
    )
    assert a.reasons == b.reasons
