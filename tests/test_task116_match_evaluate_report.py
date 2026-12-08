"""Task 116 acceptance tests: ``report``, ``--set`` and the documentation (criteria 6 to 11).

The samplers and ``check`` (criteria 1 to 5) are in
``tests/test_task116_match_evaluate.py``; read its docstring for the export and
label-file shapes. The label fixtures here were built by running the real matchers
over the invented cafes in ``tests/fixtures/match_eval/cafes.json``:

- mentions: "Lumen Coffee", "Tangerine Room" (East Village) and "Copper Finch"
  (Astoria) auto-match by ``name_in_neighborhood``; "Paper Lantern Cafe" with the
  address hint "45 St Marks Pl" auto-matches cafe 104 by ``address_match`` (labelled
  ``different``; its ``same`` pair is the Brooklyn branch 105); "Golden Perch" with
  borough Brooklyn is a ``review_borough_only`` suggestion of cafe 108.
- places: "Lumen" and "Hearth" are one-token accepts (``accept_name_distance``; the
  second labelled ``different``), "Tangerine Room", "Kettle & Quill" and "Inkwel
  Espresso" (same phone) multi-token accepts, "Copper Finch Bakery" a
  ``review_name_distance``.

REPORT JSON LAYOUT THESE TESTS PIN DOWN (the spec leaves it open; implement to this)

``report --json`` prints exactly one JSON object on stdout::

    {
      "overrides": {"cafe_match.ACCEPT_NAME_SCORE": 101},   # {} without --set
      "mentions": {                                          # null/absent without --mentions
        "rules": {"<matcher rule>": COUNTS, ...},
        "auto_accept": TOTAL,
        "suggested": TOTAL
      },
      "places": {                                            # null/absent without --places
        "rules": {"<matcher rule>": COUNTS, ...},
        "one_token": {"accepts": 2, "false_accepts": 1, "false_accept_rate": 0.5},
        "multi_token": {"accepts": 3, "false_accepts": 0, "false_accept_rate": 0.0}
      }
    }

    COUNTS = {"n", "correct", "wrong", "unlabelled", "precision", "recall"}
    TOTAL  = COUNTS + {"precision_wilson_lower", "holdout": COUNTS + {"precision_wilson_lower"}}

- A rule with no result may be left out of ``rules`` or have ``n`` 0.
- ``overrides`` keys are the full ``module.NAME`` as given to ``--set``; values are
  numbers.
- ``precision``, ``recall``, ``precision_wilson_lower`` and ``false_accept_rate`` are
  JSON null when their denominator is 0, floats otherwise (not rounded below four
  decimals). The Wilson bound uses z = 1.96 (a tolerance of 0.002 is allowed).
- A mention with several pairs is matched and counted once. In the fixtures every
  pair of one mention has the same ``split``; ``holdout`` counts those mentions, and
  its recall is over holdout mentions that have a ``same`` pair.
- ``one_token`` / ``multi_token`` ``false_accept_rate`` = ``false_accepts`` /
  accepts labelled ``same`` or ``different``; an ``unsure`` or null accept is in
  neither. Whether ``accepts`` includes it is not pinned.
- ``--set``: only the eight qualified names of the spec's allowlist are accepted. A
  name outside it, a real but unlisted constant, a value that is not a finite
  number or a missing ``=`` exits 2. The module values are restored after a failed
  run too.
- Exit 2 for a missing ``--cafes`` or label file.
- Text output (no ``--json``): not parsed; the tests only look for each rule name,
  the words ``auto_accept``, ``suggested``, ``one_token`` and the override echoed.

Not pinned (the spec leaves it open and the tests stay out of it): where a mention
with ``forced_review`` true is tallied (only that it is not in ``auto_accept``),
how a mention the matcher returns no cafe for is tallied, place recall, the same
constant given twice to ``--set``, and unqualified ``--set`` names.

Needs manual check (criterion 10): ``ruff``, ``mypy`` and the whole ``pytest`` run
are checks the validator runs; they are not asserted from inside the suite.
"""

from __future__ import annotations

import ast
import copy
import json
import os
import socket
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from tests.match_eval_support import (
    CAFES,
    MENTION_LABELS,
    PLACE_LABELS,
    evaluate,
    load,
    run,
    wilson_lower,
    write,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
ALLOWLIST = (
    "mention_match.AUTO_MATCH_NAME_SCORE",
    "mention_match.SUGGEST_NAME_SCORE",
    "cafe_match.ACCEPT_NAME_SCORE",
    "cafe_match.ACCEPT_NAME_DISTANCE_M",
    "cafe_match.ACCEPT_PHONE_NAME_SCORE",
    "cafe_match.ACCEPT_PHONE_DISTANCE_M",
    "cafe_match.ACCEPT_ADDRESS_NAME_SCORE",
    "cafe_match.ACCEPT_ADDRESS_DISTANCE_M",
)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 10: no network and no Supabase settings for any test here."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)


def _constants() -> dict[str, Any]:
    """Every allowlisted constant and the derived one, as the modules hold them now."""
    from pipeline.matching import cafe_match, mention_match

    modules = {"mention_match": mention_match, "cafe_match": cafe_match}
    values = {name: getattr(modules[name.split(".")[0]], name.split(".")[1]) for name in ALLOWLIST}
    values["mention_match.SOFT_SUBSET_SCORE"] = mention_match.SOFT_SUBSET_SCORE
    return values


@pytest.fixture(autouse=True)
def _constants_untouched() -> Iterator[None]:
    """Whatever a test does, the matcher constants end as they began."""
    before = _constants()
    yield
    after = _constants()
    from pipeline.matching import cafe_match, mention_match

    modules = {"mention_match": mention_match, "cafe_match": cafe_match}
    for name, value in before.items():  # repair first, so one failure does not spread
        setattr(modules[name.split(".")[0]], name.split(".")[1], value)
    assert after == before, "report left a matcher constant changed"


def _labels(tmp_path: Path, pairs: list[dict[str, Any]], name: str) -> Path:
    data = {"description": "test", "created": "2026-12-08", "seed": 7, "pairs": pairs}
    return write(tmp_path / name, data)


def _mention_pairs() -> list[dict[str, Any]]:
    pairs: list[dict[str, Any]] = copy.deepcopy(load(MENTION_LABELS)["pairs"])
    return pairs


def _place_pairs() -> list[dict[str, Any]]:
    pairs: list[dict[str, Any]] = copy.deepcopy(load(PLACE_LABELS)["pairs"])
    return pairs


def _extra_mention(
    mention_id: int,
    name: str,
    cafe_id: int,
    label: str | None,
    *,
    location: str | None = "East Village",
    forced: bool = False,
    split: str = "holdout",
) -> dict[str, Any]:
    """One more mention pair in the fixture's shape."""
    cafe = next(c for c in load(CAFES) if c["id"] == cafe_id)
    pair: dict[str, Any] = copy.deepcopy(load(MENTION_LABELS)["pairs"][0])
    pair.update(
        pair_id=f"m{mention_id}-c{cafe_id}",
        mention_id=mention_id,
        raw_name=name,
        location_hint=location,
        borough=None,
        address_hint=None,
        forced_review=forced,
        cafe={k: cafe[k] for k in ("id", "name", "address", "borough")},
        split=split,
        label=label,
    )
    pair["stored"] = {"rule": "name_in_neighborhood", "needs_review": forced, "cafe_id": cafe_id}
    if label in (None, "unsure"):
        pair.update(label_evidence=None, labeller=None)
    return pair


def _report(
    capsys: pytest.CaptureFixture[str],
    *extra: str,
    mentions: Path | None = MENTION_LABELS,
    places: Path | None = PLACE_LABELS,
    cafes: Path = CAFES,
    expect: int = 0,
    as_json: bool = True,
) -> Any:
    argv = ["report", "--cafes", str(cafes)]
    if mentions is not None:
        argv += ["--mentions", str(mentions)]
    if places is not None:
        argv += ["--places", str(places)]
    if as_json:
        argv.append("--json")
    capsys.readouterr()
    code = run(*argv, *extra)
    out = capsys.readouterr().out
    assert code == expect, out
    if expect != 0:
        return None
    return json.loads(out) if as_json else out


def _rule(section: dict[str, Any], rule: str) -> dict[str, Any]:
    counts: dict[str, Any] = section["rules"].get(rule) or {"n": 0}
    return counts


def _counts(entry: dict[str, Any]) -> tuple[int, int, int, int]:
    return (entry["n"], entry["correct"], entry["wrong"], entry["unlabelled"])


# --- Criterion 6: mention precision and recall ------------------------------------------


def test_criterion_6_auto_accept_precision_recall_and_the_wrong_one_under_its_rule(
    capsys: pytest.CaptureFixture[str],
) -> None:
    out = _report(capsys, places=None)
    mentions = out["mentions"]
    auto = mentions["auto_accept"]
    assert _counts(auto) == (4, 3, 1, 0)
    assert auto["precision"] == pytest.approx(0.75)
    # Mentions with a `same` pair: the three correct ones, the wrong one (its same
    # pair is another cafe) and the suggestion.
    assert auto["recall"] == pytest.approx(3 / 5)
    assert auto["precision_wilson_lower"] == pytest.approx(wilson_lower(3, 4), abs=2e-3)

    wrong_rule = _rule(mentions, "address_match")
    assert _counts(wrong_rule) == (1, 0, 1, 0), "mention 5 has two pairs but is one mention"
    assert wrong_rule["precision"] == pytest.approx(0.0)
    assert wrong_rule["recall"] == pytest.approx(0.0)
    name_rule = _rule(mentions, "name_in_neighborhood")
    assert _counts(name_rule) == (3, 3, 0, 0)
    assert name_rule["precision"] == pytest.approx(1.0)
    assert name_rule["recall"] == pytest.approx(3 / 5)

    suggested = mentions["suggested"]
    assert _counts(suggested) == (1, 1, 0, 0)
    assert suggested["precision"] == pytest.approx(1.0)
    assert suggested["recall"] == pytest.approx(1 / 5)
    review_rule = _rule(mentions, "review_borough_only")
    assert _counts(review_rule) == (1, 1, 0, 0)
    assert out["overrides"] == {}
    assert not out.get("places")


def test_criterion_6_holdout_totals_count_only_holdout_pairs(
    capsys: pytest.CaptureFixture[str],
) -> None:
    mentions = _report(capsys, places=None)["mentions"]
    holdout = mentions["auto_accept"]["holdout"]
    # Holdout: Lumen Coffee and Copper Finch (same), Paper Lantern Cafe (different).
    assert _counts(holdout) == (3, 2, 1, 0)
    assert holdout["precision"] == pytest.approx(2 / 3)
    assert holdout["recall"] == pytest.approx(2 / 3)
    assert holdout["precision_wilson_lower"] == pytest.approx(wilson_lower(2, 3), abs=2e-3)
    assert holdout["precision_wilson_lower"] < mentions["auto_accept"]["precision_wilson_lower"]
    # The one suggestion is a tune pair.
    suggested = mentions["suggested"]["holdout"]
    assert suggested["n"] == 0
    assert suggested["precision"] is None
    assert suggested["precision_wilson_lower"] is None


def test_criterion_6_a_forced_review_mention_is_not_auto_accepted(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # "Hollow Oak" matches cafe 111 by name_in_neighborhood; the stored row carries
    # negation_nearby, so the loader keeps it in review.
    forced = _extra_mention(40, "Hollow Oak", 111, "same", forced=True)
    path = _labels(tmp_path, [*_mention_pairs(), forced], "forced.json")
    auto = _report(capsys, mentions=path, places=None)["mentions"]["auto_accept"]
    assert _counts(auto) == (4, 3, 1, 0)
    assert auto["precision"] == pytest.approx(0.75)
    assert auto["recall"] == pytest.approx(3 / 6), "it still is a mention with a same pair"

    forced["forced_review"] = False
    path = _labels(tmp_path, [*_mention_pairs(), forced], "unforced.json")
    auto = _report(capsys, mentions=path, places=None)["mentions"]["auto_accept"]
    assert _counts(auto) == (5, 4, 1, 0)
    assert auto["precision"] == pytest.approx(0.8)


def test_criterion_6_the_matcher_is_run_not_the_stored_fields(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Stale ``stored`` and ``stratum`` values change nothing: the report re-matches."""
    pairs = _mention_pairs()
    for pair in pairs:
        pair["stored"] = {"rule": "review_no_hint", "needs_review": True, "cafe_id": None}
        pair["stratum"] = "review_candidate"
    path = _labels(tmp_path, pairs, "stale.json")
    mentions = _report(capsys, mentions=path, places=None)["mentions"]
    assert _counts(mentions["auto_accept"]) == (4, 3, 1, 0)
    assert _rule(mentions, "review_no_hint")["n"] == 0
    # The matcher input comes from the pair: without its address hint mention 5 is
    # no longer an address match.
    for pair in pairs:
        pair["address_hint"] = None
    path = _labels(tmp_path, pairs, "nohint.json")
    mentions = _report(capsys, mentions=path, places=None)["mentions"]
    assert _rule(mentions, "address_match")["n"] == 0


# --- Criterion 7: unlabelled results and null precision ---------------------------------


def _unlabelled_pairs(other_label: str) -> list[dict[str, Any]]:
    return [
        # The matcher returns cafe 102, which has no pair at all.
        _extra_mention(3, "Tangerine Room", 104, other_label),
        _extra_mention(1, "Lumen Coffee", 101, "unsure"),
        _extra_mention(8, "Copper Finch", 110, None, location="Astoria"),
    ]


def test_criterion_7_no_pair_unsure_and_null_are_unlabelled_and_precision_is_null(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = _labels(tmp_path, _unlabelled_pairs("different"), "unlabelled.json")
    mentions = _report(capsys, mentions=path, places=None)["mentions"]
    rule = _rule(mentions, "name_in_neighborhood")
    assert _counts(rule) == (3, 0, 0, 3)
    assert rule["precision"] is None
    assert rule["recall"] is None, "no mention has a same pair"
    auto = mentions["auto_accept"]
    assert _counts(auto) == (3, 0, 0, 3)
    assert auto["precision"] is None
    assert auto["precision_wilson_lower"] is None
    assert mentions["suggested"]["precision"] is None


def test_criterion_7_recall_is_zero_not_null_once_a_same_pair_exists(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = _labels(tmp_path, _unlabelled_pairs("same"), "missed.json")
    mentions = _report(capsys, mentions=path, places=None)["mentions"]
    rule = _rule(mentions, "name_in_neighborhood")
    assert _counts(rule) == (3, 0, 0, 3), "a same pair for another cafe is not a wrong result"
    assert rule["precision"] is None
    assert rule["recall"] == pytest.approx(0.0)
    assert rule["recall"] is not None


def test_criterion_7_text_output_survives_null_precision(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = _labels(tmp_path, _unlabelled_pairs("different"), "unlabelled.json")
    text = _report(capsys, mentions=path, places=None, as_json=False)
    assert "name_in_neighborhood" in text
    empty = _labels(tmp_path, [], "empty.json")
    out = _report(capsys, mentions=empty, places=empty)
    assert out["mentions"]["auto_accept"]["n"] == 0
    assert out["mentions"]["auto_accept"]["precision"] is None
    assert out["places"]["one_token"]["false_accept_rate"] is None


# --- Criterion 8: one-token false-accept rate -------------------------------------------


def test_criterion_8_one_token_false_accept_rate_and_the_multi_token_rate(
    capsys: pytest.CaptureFixture[str],
) -> None:
    out = _report(capsys, mentions=None)
    places = out["places"]
    assert places["one_token"] == {
        "accepts": 2,
        "false_accepts": 1,
        "false_accept_rate": pytest.approx(0.5),
    }
    assert places["multi_token"] == {
        "accepts": 3,
        "false_accepts": 0,
        "false_accept_rate": pytest.approx(0.0),
    }
    accept = _rule(places, "accept_name_distance")
    assert _counts(accept) == (5, 4, 1, 0)
    assert accept["precision"] == pytest.approx(0.8)
    review = _rule(places, "review_name_distance")
    assert _counts(review) == (1, 1, 0, 0)
    assert not out.get("mentions")


def test_criterion_8_unlabelled_accepts_are_left_out_of_the_rate(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    pairs = _place_pairs()
    # A third one-token accept ("Starbucks" at cafe 114) that nobody could decide.
    extra = copy.deepcopy(pairs[0])
    cafe = next(c for c in load(CAFES) if c["id"] == 114)
    extra.update(
        pair_id="overture:0g7z-starbucks-c114",
        source_id="0g7z-starbucks",
        label="unsure",
        label_evidence=None,
        labeller=None,
    )
    extra["place"] = {**extra["place"], "name": "Starbucks", "address": "13 Astor Pl",
                      "latitude": 40.73003, "longitude": -73.99103}  # fmt: skip
    extra["cafe"] = {k: v for k, v in cafe.items() if k != "match_exclude"}
    # And every multi-token accept unlabelled: that rate has no denominator.
    for pair in pairs[2:]:
        pair.update(label=None, label_evidence=None, labeller=None)
    path = _labels(tmp_path, [*pairs, extra], "places.json")
    places = _report(capsys, mentions=None, places=path)["places"]
    assert places["one_token"]["false_accepts"] == 1
    assert places["one_token"]["false_accept_rate"] == pytest.approx(0.5)
    assert places["multi_token"]["false_accepts"] == 0
    assert places["multi_token"]["false_accept_rate"] is None
    accept = _rule(places, "accept_name_distance")
    assert (accept["n"], accept["correct"], accept["wrong"], accept["unlabelled"]) == (6, 1, 1, 4)


def test_criterion_8_both_files_in_one_run_and_text_output(
    capsys: pytest.CaptureFixture[str],
) -> None:
    out = _report(capsys)
    assert out["mentions"]["auto_accept"]["precision"] == pytest.approx(0.75)
    assert out["places"]["one_token"]["false_accept_rate"] == pytest.approx(0.5)
    text = _report(capsys, as_json=False)
    words = ["name_in_neighborhood", "address_match", "review_borough_only", "auto_accept"]
    words += ["suggested", "accept_name_distance", "review_name_distance", "one_token"]
    for word in words:
        assert word in text, word
    with pytest.raises(json.JSONDecodeError):
        json.loads(text)


# --- Criterion 9: --set overrides -------------------------------------------------------


def test_criterion_9_accept_name_score_101_stops_the_name_rule_and_is_echoed(
    capsys: pytest.CaptureFixture[str],
) -> None:
    before = _constants()
    out = _report(capsys, "--set", "cafe_match.ACCEPT_NAME_SCORE=101", mentions=None)
    assert _constants() == before
    assert before["cafe_match.ACCEPT_NAME_SCORE"] < 101
    assert list(out["overrides"]) == ["cafe_match.ACCEPT_NAME_SCORE"]
    assert float(out["overrides"]["cafe_match.ACCEPT_NAME_SCORE"]) == 101.0
    places = out["places"]
    assert _rule(places, "accept_name_distance")["n"] == 0
    # The other accept rules still work: the same phone, or the same address.
    assert _rule(places, "accept_phone_name_distance")["n"] == 1
    assert _rule(places, "accept_address_name_distance")["n"] == 2
    assert _rule(places, "review_name_distance")["n"] == 3
    assert places["one_token"]["accepts"] == 1
    assert places["one_token"]["false_accept_rate"] == pytest.approx(0.0)

    text = _report(capsys, "--set", "cafe_match.ACCEPT_NAME_SCORE=101", as_json=False)
    assert "cafe_match.ACCEPT_NAME_SCORE" in text and "101" in text
    # The run after it is back on the module values.
    again = _report(capsys, mentions=None)
    assert again["overrides"] == {}
    assert _rule(again["places"], "accept_name_distance")["n"] == 5


def test_criterion_9_the_default_value_given_explicitly_changes_no_number(
    capsys: pytest.CaptureFixture[str],
) -> None:
    plain = _report(capsys)
    default = _constants()["cafe_match.ACCEPT_NAME_SCORE"]
    same = _report(capsys, "--set", f"cafe_match.ACCEPT_NAME_SCORE={default}")
    assert same["mentions"] == plain["mentions"]
    assert same["places"] == plain["places"]
    # A distance threshold: the 9.8 m "Lumen" accept needs at least 9.8.
    near = _report(capsys, "--set", "cafe_match.ACCEPT_NAME_DISTANCE_M=5", mentions=None)
    assert _rule(near["places"], "accept_name_distance")["n"] == 0
    wide = _report(capsys, "--set", "cafe_match.ACCEPT_NAME_DISTANCE_M=9.9", mentions=None)
    assert _rule(wide["places"], "accept_name_distance")["n"] == 5


def test_criterion_9_auto_match_score_95_drops_the_94_scoring_mention(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # "Saltwater Heerth" scores 93.75 against SALTWATER HEARTH, alone in the East Village.
    close = _extra_mention(41, "Saltwater Heerth", 106, "same")
    path = _labels(tmp_path, [*_mention_pairs(), close], "close.json")
    before = _constants()
    plain = _report(capsys, mentions=path, places=None)["mentions"]
    assert _counts(plain["auto_accept"]) == (5, 4, 1, 0)

    out = _report(
        capsys, "--set", "mention_match.AUTO_MATCH_NAME_SCORE=95", mentions=path, places=None
    )
    assert _constants() == before
    assert float(out["overrides"]["mention_match.AUTO_MATCH_NAME_SCORE"]) == 95.0
    assert _counts(out["mentions"]["auto_accept"]) == (4, 3, 1, 0)
    assert _rule(out["mentions"], "name_in_neighborhood")["n"] == 3
    # Either side of its score.
    low = _report(
        capsys, "--set", "mention_match.AUTO_MATCH_NAME_SCORE=93.5", mentions=path, places=None
    )
    assert low["mentions"]["auto_accept"]["n"] == 5
    high = _report(
        capsys, "--set", "mention_match.AUTO_MATCH_NAME_SCORE=94", mentions=path, places=None
    )
    assert high["mentions"]["auto_accept"]["n"] == 4


def test_criterion_9_soft_subset_score_follows_the_auto_match_override(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """ "Moss & Ember" is a soft subset of MOSS & EMBER BAKERY: it scores
    ``SOFT_SUBSET_SCORE`` = ``AUTO_MATCH_NAME_SCORE`` - 1, so 91 today and 94 under an
    auto-match score of 95. With the suggestion bar at 93 it is suggested only if the
    derived constant moved with the override."""
    soft = _extra_mention(42, "Moss & Ember", 107, "same")
    path = _labels(tmp_path, [*_mention_pairs(), soft], "soft.json")

    def suggested(*sets: str) -> int:
        argv = [arg for value in sets for arg in ("--set", value)]
        report = _report(capsys, *argv, mentions=path, places=None)
        assert len(report["overrides"]) == len(sets)
        count: int = report["mentions"]["suggested"]["n"]
        return count

    before = _constants()
    assert suggested() == 2
    assert suggested("mention_match.SUGGEST_NAME_SCORE=93") == 1
    assert (
        suggested("mention_match.SUGGEST_NAME_SCORE=93", "mention_match.AUTO_MATCH_NAME_SCORE=95")
        == 2
    ), "SOFT_SUBSET_SCORE did not follow AUTO_MATCH_NAME_SCORE"
    assert (
        suggested("mention_match.AUTO_MATCH_NAME_SCORE=95", "mention_match.SUGGEST_NAME_SCORE=93")
        == 2
    ), "the order of --set must not matter"
    assert _constants() == before
    assert suggested() == 2


@pytest.mark.parametrize(
    "value",
    [
        "FOO=1",
        "cafe_match.FOO=1",
        "mention_match.CANDIDATE_NAME_SCORE=50",
        "mention_match.SOFT_SUBSET_SCORE=50",
        "cafe_match.REVIEW_NAME_SCORE=50",
        "mention_match.ACCEPT_NAME_SCORE=50",
        "cafe_match.__name__=1",
        "os.environ=1",
        "cafe_match.ACCEPT_NAME_SCORE",
        "cafe_match.ACCEPT_NAME_SCORE=",
        "cafe_match.ACCEPT_NAME_SCORE=high",
        "cafe_match.ACCEPT_NAME_SCORE=nan",
        "cafe_match.ACCEPT_NAME_SCORE=inf",
        "cafe_match.ACCEPT_NAME_SCORE=[101]",
        "=101",
        "",
        "cafe_match.accept_name_score=101",
        "cafe_match.ACCEPT_NAME_SCORE\u200b=101",
    ],
)
def test_criterion_9_a_name_outside_the_allowlist_or_a_bad_value_exits_2(
    capsys: pytest.CaptureFixture[str], value: str
) -> None:
    before = _constants()
    _report(capsys, "--set", value, expect=2)
    assert _constants() == before
    # A good override beside the bad one is not left applied.
    _report(capsys, "--set", "cafe_match.ACCEPT_NAME_SCORE=101", "--set", value, expect=2)
    assert _constants() == before


def test_criterion_9_every_allowlisted_constant_can_be_set_and_is_restored(
    capsys: pytest.CaptureFixture[str],
) -> None:
    before = _constants()
    argv = [arg for name in ALLOWLIST for arg in ("--set", f"{name}={before[name]}")]
    out = _report(capsys, *argv)
    assert set(out["overrides"]) == set(ALLOWLIST)
    assert {k: float(v) for k, v in out["overrides"].items()} == {
        name: float(before[name]) for name in ALLOWLIST
    }
    assert _constants() == before
    assert out["mentions"]["auto_accept"]["precision"] == pytest.approx(0.75)


def test_criterion_9_constants_are_restored_when_the_run_fails(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    before = _constants()
    sets = (
        "--set",
        "cafe_match.ACCEPT_NAME_SCORE=101",
        "--set",
        "mention_match.AUTO_MATCH_NAME_SCORE=95",
    )
    _report(capsys, *sets, cafes=tmp_path / "missing.json", expect=2)
    assert _constants() == before
    _report(capsys, *sets, mentions=tmp_path / "missing.json", expect=2)
    assert _constants() == before
    broken = tmp_path / "broken.json"
    broken.write_text("{not json", encoding="utf-8")
    capsys.readouterr()
    code = run("report", "--cafes", str(CAFES), "--places", str(broken), "--json", *sets)
    assert code != 0
    assert _constants() == before


# --- Criterion 10: pure, offline, no Supabase settings ----------------------------------


def test_criterion_10_the_modules_import_nothing_that_reaches_out() -> None:
    banned = ("supabase", "postgrest", "psycopg", "urllib", "http", "socket", "requests", "httpx",
              "pipeline.db", "pipeline.settings", "pipeline.cli", "pipeline.steps")  # fmt: skip
    for name in ("evaluate.py", "evalset.py"):
        path = REPO_ROOT / "pipeline" / "matching" / name
        assert path.is_file(), f"{name} is missing"
        imported: list[str] = []
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Import):
                imported += [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported.append(node.module)
        for module in imported:
            assert not any(module == b or module.startswith(b + ".") for b in banned), module


def test_criterion_10_the_command_runs_as_a_module_with_no_supabase_environment(
    tmp_path: Path,
) -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("SUPABASE")}

    def command(*argv: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "pipeline.matching.evaluate", *argv],
            cwd=REPO_ROOT, env=env, capture_output=True, text=True, timeout=120, check=False,
        )  # fmt: skip

    assert command("check", str(MENTION_LABELS), str(PLACE_LABELS)).returncode == 0
    done = command(
        "report", "--mentions", str(MENTION_LABELS), "--places", str(PLACE_LABELS),
        "--cafes", str(CAFES), "--json", "--set", "cafe_match.ACCEPT_NAME_SCORE=101",
    )  # fmt: skip
    assert done.returncode == 0, done.stderr
    assert json.loads(done.stdout)["mentions"]["auto_accept"]["precision"] == pytest.approx(0.75)
    assert command("report", "--cafes", str(CAFES), "--set", "FOO=1").returncode == 2
    assert command("no-such-subcommand").returncode == 2


def test_criterion_10_the_export_queries_are_in_the_module_docstring() -> None:
    doc = evaluate().__doc__ or ""
    for word in ("cafe_mentions", "documents", "cafe_match_reviews", "cafe_sources", "dohmh",
                 "match_exclude", "superseded_at", "select"):  # fmt: skip
        assert word in doc, f"module docstring does not mention {word}"
    lowered = doc.lower()
    for verb in ("insert into", "delete from", "truncate", "drop table", "alter table"):
        assert verb not in lowered, f"export queries are read-only, found {verb!r}"


# --- Criterion 11: CODEBASE.md ----------------------------------------------------------


def test_criterion_11_codebase_describes_subcommands_formats_and_metrics() -> None:
    text = (REPO_ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    assert "pipeline.matching.evaluate" in text
    assert "pipeline/matching/evalset.py" in text
    start = text.index("pipeline.matching.evaluate")
    section = text[max(0, text.rfind("\n### ", 0, start)) :]
    for word in (
        "sample-mentions", "sample-places", "check", "report",  # the four subcommands
        "pair_id", "label_evidence", "labeller", "stratum", "split", "holdout", "forced_review",
        "one_token", "stored",  # both file formats
        "precision", "recall", "unlabelled", "Wilson", "false_accept_rate", "auto_accept",
        "--set", "--require-labels", "--min-pairs",
    ):  # fmt: skip
        assert word in section, f"CODEBASE.md section does not mention {word}"
