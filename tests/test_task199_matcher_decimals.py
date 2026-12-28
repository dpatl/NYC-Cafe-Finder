"""Acceptance tests for task 199: names with a decimal number or a close spelling.

Raised by the task 184 pilot. Live mentions 1976 ("18.5 gram coffee", doc 454,
Flushing), 3068 ("Mo Cafe", Hell's Kitchen) and 2034 ("Off Grids Commons", Flushing)
got ``review_no_candidates``.

What the code shows (read before these tests were written):

- ``normalize_name("18.5 gram coffee")`` and ``normalize_name("18.5 GRAM COFFEE")``
  are both ``"18 5 gram"`` and score 100: the decimal does not stop the match.
  Cafe 4 is 2226 m from the Flushing centroid (radius 1500 m + ``HINT_SLACK_M``
  300 m), so the neighbourhood filter drops the only candidate. With only the
  borough it is already the suggestion.
- The decimal point does make the name a token set, so order is lost: "5.18 Gram"
  scores 100 against "18.5 GRAM" and ``numbers_differ`` sees the same {"18", "5"}.
- "Mo Cafe" is "mo" against "mokafe": token_set_ratio 50, below
  ``CANDIDATE_NAME_SCORE`` (80). A name miss.
- "Off Grids Commons" scores 97 against "off grids common", but cafe 1390 is in
  Bayside, 5.2 km from the Flushing centroid. A location miss, not a spelling miss.

Criteria: 1. "18.5 gram coffee" with a Flushing hint matches cafe 4 (here on the
committed ``cafes_snapshot.json``, the whole cafes table, and on a small fixture).
2. Existing matcher tests (the suite) and the labelled match set (opportunity 15,
``tests/fixtures/match_labels``) do not regress: the baseline is pinned below.
3. Checks pass (run by the validator).

Near spellings: the spec leaves the decision to measurement. Default pinned here: a
close spelling that today scores below ``AUTO_MATCH_NAME_SCORE`` ("Mo Cafe") or that
is found only outside the hinted area ("Off Grids Commons" hinted Flushing) is at most
a review suggestion, never a confirmed link (``needs_review`` false). Plural-only
spellings that already auto-match inside their neighbourhood ("Bedford studios",
"Red Pipe Café" in the labelled set) are left as they are: the labelled-set pin
protects them.
"""

from __future__ import annotations

import contextlib
import functools
import io
import json
import re
import tempfile
import unicodedata
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract.mentions import ValidMention
from pipeline.extract.rematch import read_cafe_export
from pipeline.matching import evaluate, mention_match
from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.geo import haversine_m
from pipeline.matching.neighborhoods import NEIGHBORHOODS, Neighborhood, resolve_hint
from pipeline.matching.normalize import normalize_name
from tests.mention_load_support import candidate_ids, mention

FIXTURES = Path(__file__).parent / "fixtures"
LABELS_DIR = FIXTURES / "match_labels"
SNAPSHOT = LABELS_DIR / "cafes_snapshot.json"
MENTION_PAIRS = LABELS_DIR / "mention_pairs.json"
PLACE_PAIRS = LABELS_DIR / "place_pairs.json"
NUMERIC = FIXTURES / "numeric_cafe_names_task199.json"

GRAM_ID = 4  # 18.5 GRAM COFFEE, 161-01 Northern Blvd, Queens
OFF_GRIDS_ID = 1390  # OFF GRIDS COMMON, 45-54 Bell Blvd, Queens (Bayside)
MOKAFE_HK_ID = 3769  # MOKAFÉ, 687 8th Ave, Manhattan (Hell's Kitchen)
# Other MOKA* rows: never the answer for a Hell's Kitchen "Mo Cafe".
OTHER_MOKA_IDS = {1300, 1301, 1302, 1303, 1304, 2581, 2650, 3151, 3528, 4622}


# --- helpers --------------------------------------------------------------------


@functools.cache
def _snapshot_cafes() -> tuple[ExistingCafe, ...]:
    data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    return tuple(read_cafe_export(data["cafes"]))


@functools.cache
def _snapshot_index() -> mention_match.MentionIndex:
    return mention_match.build_index(_snapshot_cafes())


@functools.cache
def _numeric_cafes() -> tuple[ExistingCafe, ...]:
    data = json.loads(NUMERIC.read_text(encoding="utf-8"))
    out = []
    for id_, name, borough, lat, lon in data["cafes"]:
        out.append(
            ExistingCafe(
                id=id_,
                name=name,
                address=None,
                phone=None,
                website=None,
                latitude=lat,
                longitude=lon,
                borough=borough,
            )
        )
    return tuple(out)


@functools.cache
def _numeric_index() -> mention_match.MentionIndex:
    return mention_match.build_index(_numeric_cafes())


def _on_snapshot(m: ValidMention) -> mention_match.MentionMatch:
    return mention_match.match_mention(m, _snapshot_index())


def _on_numeric(m: ValidMention) -> mention_match.MentionMatch:
    return mention_match.match_mention(m, _numeric_index())


def _confirmed(result: mention_match.MentionMatch) -> int | None:
    """The cafe the loader would link without review, else None."""
    return result.cafe_id if result.cafe_id is not None and not result.needs_review else None


def _fold(s: str) -> str:
    decomposed = unicodedata.normalize("NFKD", s.casefold())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


_NUMBER = re.compile(r"(?<![0-9a-z])\d+(?:[.:]\d+)*(?![0-9a-z])")


def _numbers(name: str) -> tuple[str, ...]:
    """The stand-alone numbers of a raw name, in order, a decimal or time kept whole
    ("18.5 GRAM" -> ("18.5",), "11:11 Cafe" -> ("11:11",)). Numbers inside a word
    ("3RD", "5C", "N25", "REL8TIV") are not counted: the matcher compares those as
    words, which task 199 does not change. Store numbers and parenthesised parts are
    left out, as ``normalize_name`` drops them."""
    text = re.sub(r"\([^)]*(?:\)|$)", " ", re.sub(r"#\s*\d+", " ", _fold(name)))
    return tuple(_NUMBER.findall(text))


def _home(cafe: ExistingCafe) -> Neighborhood | None:
    """The neighbourhood whose circle holds ``cafe`` most centrally, if any."""
    assert cafe.latitude is not None and cafe.longitude is not None
    best: tuple[float, Neighborhood] | None = None
    hoods = NEIGHBORHOODS.values() if isinstance(NEIGHBORHOODS, dict) else NEIGHBORHOODS
    for hood in hoods:
        d = haversine_m(hood.lat, hood.lon, cafe.latitude, cafe.longitude)
        if d <= hood.radius_m and hood.borough == cafe.borough:
            ratio = d / hood.radius_m
            if best is None or ratio < best[0]:
                best = (ratio, hood)
    return None if best is None else best[1]


def _report() -> dict[str, Any]:
    """``evaluate report --json`` on the committed labelled set, current constants."""
    data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory() as folder:
        cafes_path = Path(folder) / "cafes.json"
        cafes_path.write_text(json.dumps(data["cafes"]), encoding="utf-8")
        argv = [
            "report",
            "--cafes",
            str(cafes_path),
            "--mentions",
            str(MENTION_PAIRS),
            "--places",
            str(PLACE_PAIRS),
            "--json",
        ]
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            code = evaluate.main(argv)
    assert code in (0, None), f"report exited {code}"
    report: dict[str, Any] = json.loads(out.getvalue())
    return report


@functools.cache
def _cached_report() -> str:
    return json.dumps(_report())


def _labelled() -> dict[str, Any]:
    report: dict[str, Any] = json.loads(_cached_report())
    return report


# --- Criterion 1: "18.5 gram coffee" with a Flushing hint matches cafe 4 ---------


def test_criterion_1_live_mention_1976_matches_cafe_4_on_the_cafes_snapshot() -> None:
    """Mention 1976 (doc 454) as stored: location Flushing, borough Queens."""
    result = _on_snapshot(mention("18.5 gram coffee", "Flushing", borough="Queens"))
    assert result.cafe_id == GRAM_ID, (result.reasons["rule"], result.candidates)
    assert GRAM_ID in candidate_ids(result.candidates)
    assert result.reasons["rule"] != mention_match.RULE_NO_CANDIDATES


@pytest.mark.parametrize(
    "raw_name",
    [
        "18.5 gram coffee",
        "18.5 Gram Coffee",
        "18.5 GRAM COFFEE",
        "18.5 Gram",
        " 18.5  gram coffee ",
    ],
)
def test_criterion_1_spellings_of_the_decimal_name_match_cafe_4_with_a_flushing_hint(
    raw_name: str,
) -> None:
    result = _on_snapshot(mention(raw_name, "Flushing", borough="Queens"))
    assert result.cafe_id == GRAM_ID, (raw_name, result.reasons["rule"], result.candidates)


def test_criterion_1_fixture_equivalent_matches_cafe_4_among_numeric_and_gram_names() -> None:
    """The fixture holds 7 GRAMS, SEVEN GRAMS, 20 Grams, Kilogram and Flushing's own
    N25, Bar 747 and CUPPA TEA next to cafe 4."""
    result = _on_numeric(mention("18.5 gram coffee", "Flushing", borough="Queens"))
    assert result.cafe_id == GRAM_ID, (result.reasons["rule"], result.candidates)


def test_criterion_1_flushing_hint_without_a_borough_also_matches_cafe_4() -> None:
    result = _on_snapshot(mention("18.5 gram coffee", "Flushing"))
    assert result.cafe_id == GRAM_ID, (result.reasons["rule"], result.candidates)


def test_criterion_1_borough_only_hint_keeps_cafe_4_as_the_reviewed_suggestion() -> None:
    """Already true before the fix: guard it."""
    result = _on_snapshot(mention("18.5 gram coffee", borough="Queens"))
    assert result.cafe_id == GRAM_ID
    assert result.needs_review is True


def test_criterion_1_no_hint_never_confirms_cafe_4() -> None:
    result = _on_snapshot(mention("18.5 gram coffee"))
    assert result.needs_review is True


def test_criterion_1_the_flushing_hint_does_not_reach_a_cafe_in_another_borough() -> None:
    """A wider Flushing search must stay in Queens: no Manhattan or Brooklyn *GRAM*."""
    result = _on_snapshot(mention("18.5 gram coffee", "Flushing", borough="Queens"))
    others = {17, 18, 1598, 4642, 3177}
    assert not others & set(candidate_ids(result.candidates)[:1])
    assert _confirmed(result) in (None, GRAM_ID)


# --- Criterion 1, adversarial decimals and numbers ------------------------------


def test_adversarial_decimal_with_digits_swapped_never_matches_cafe_4() -> None:
    """ "5.18" is not "18.5": today both are the token set {"18", "5"} and score 100."""
    for hint in (("Flushing", "Queens"), (None, "Queens")):
        result = _on_snapshot(mention("5.18 gram coffee", hint[0], borough=hint[1]))
        assert result.cafe_id != GRAM_ID, (hint, result.reasons["rule"])


@pytest.mark.parametrize(
    "raw_name",
    [
        "185 gram coffee",
        "1.85 gram coffee",
        "18 gram coffee",
        "8.5 gram coffee",
        "18.6 gram coffee",
    ],
)
def test_adversarial_other_numbers_never_link_cafe_4(raw_name: str) -> None:
    """18.5 against 185, 1.85, 18, 8.5 and 18.6: never confirmed, never suggested."""
    for hint in (("Flushing", "Queens"), (None, "Queens")):
        result = _on_snapshot(mention(raw_name, hint[0], borough=hint[1]))
        assert result.cafe_id != GRAM_ID, (raw_name, hint, result.reasons["rule"])


def _point_cafes(*names: tuple[int, str]) -> list[ExistingCafe]:
    """Cafes at the East Village centroid, one each."""
    area = resolve_hint("East Village")
    assert isinstance(area, Neighborhood)
    return [
        ExistingCafe(
            id=i,
            name=n,
            address=None,
            phone=None,
            website=None,
            latitude=area.lat + 0.0002 * k,
            longitude=area.lon,
            borough="Manhattan",
        )
        for k, (i, n) in enumerate(names)
    ]


def _match_on(m: ValidMention, cafes: list[ExistingCafe]) -> mention_match.MentionMatch:
    return mention_match.match_mention(m, mention_match.build_index(cafes))


@pytest.mark.parametrize(
    ("mention_name", "cafe_name"),
    [
        ("1.5 Coffee", "15 COFFEE"),
        ("15 Coffee", "1.5 COFFEE"),
        ("18.5 Gram", "185 GRAM"),
        ("185 Gram", "18.5 GRAM"),
        ("5.18 Gram", "18.5 GRAM"),
        ("2.0 Espresso", "20 ESPRESSO"),
        ("Cafe 1.5", "CAFE 15"),
    ],
)
def test_adversarial_decimal_against_a_bare_number_is_neither_confirmed_nor_suggested(
    mention_name: str, cafe_name: str
) -> None:
    result = _match_on(mention(mention_name, "East Village"), _point_cafes((1, cafe_name)))
    assert result.cafe_id is None, (mention_name, cafe_name, result.reasons["rule"])


@pytest.mark.parametrize(
    ("mention_name", "cafe_name"),
    [
        ("1.5 Coffee", "1.5 COFFEE"),
        ("18.5 gram coffee", "18.5 GRAM COFFEE"),
        ("Cafe 1.5", "CAFE 1.5"),
    ],
)
def test_adversarial_the_same_decimal_auto_matches_in_its_neighbourhood(
    mention_name: str, cafe_name: str
) -> None:
    result = _match_on(mention(mention_name, "East Village"), _point_cafes((1, cafe_name)))
    assert _confirmed(result) == 1, (mention_name, result.reasons["rule"])


def test_adversarial_decimal_picks_its_own_cafe_over_the_bare_number_next_door() -> None:
    cafes = _point_cafes((1, "15 COFFEE"), (2, "1.5 COFFEE"), (3, "185 COFFEE"))
    for name, want in (("1.5 Coffee", 2), ("15 Coffee", 1), ("185 Coffee", 3)):
        result = _match_on(mention(name, "East Village"), cafes)
        assert result.cafe_id == want, (name, result.reasons["rule"], result.candidates)


@pytest.mark.parametrize(
    ("mention_name", "cafe_name"),
    [
        ("No. 7", "7TH CAFE"),
        ("Cafe No. 7", "CAFE 7TH"),
        ("7th Cafe", "NO. 7 CAFE"),
        ("No. 7 Cafe", "NO. 8 CAFE"),
        ("Pennylane No. 3", "Pennylane No.2"),
    ],
)
def test_adversarial_no_7_and_7th_are_never_confirmed_as_each_other(
    mention_name: str, cafe_name: str
) -> None:
    result = _match_on(mention(mention_name, "East Village"), _point_cafes((1, cafe_name)))
    assert _confirmed(result) is None, (mention_name, cafe_name, result.reasons["rule"])


def test_adversarial_no_dot_number_spellings_are_the_same_name() -> None:
    """Live cafe 2873 "Pennylane No.2": the dot after a word is not a decimal point."""
    assert normalize_name("Pennylane No.2") == normalize_name("Pennylane No. 2")
    assert normalize_name("Pennylane No.2") == normalize_name("PENNYLANE NO 2")


@pytest.mark.parametrize(
    ("mention_name", "cafe_name"),
    [
        ("$1.50 Coffee", "150 COFFEE"),
        ("$1.50 Coffee", "$1.05 COFFEE"),
        ("$5 Coffee", "$15 COFFEE"),
        ("11:11 Cafe", "CAFE 11"),
        ("11:11 Cafe", "1111 CAFE"),
        ("11:11 Cafe", "11:12 CAFE"),
        ("24/7 Cafe", "247 CAFE"),
        ("7:30 Coffee", "730 COFFEE"),
    ],
)
def test_adversarial_prices_and_times_in_names_never_cross_match(
    mention_name: str, cafe_name: str
) -> None:
    result = _match_on(mention(mention_name, "East Village"), _point_cafes((1, cafe_name)))
    assert result.cafe_id is None, (mention_name, cafe_name, result.reasons["rule"])


@pytest.mark.parametrize(
    "name", ["11:11 Cafe", "$1.50 Coffee", "24/7 Cafe", "7:30 Coffee", "1.5 Coffee"]
)
def test_adversarial_prices_and_times_match_their_own_spelling(name: str) -> None:
    result = _match_on(mention(name, "East Village"), _point_cafes((1, name.upper())))
    assert _confirmed(result) == 1, (name, result.reasons["rule"])


@pytest.mark.parametrize(
    "raw_name", ["", "   ", ".", "1.", ".5", "1..5", "1.5.2", "١٨.٥ gram", "18\u200b.5 gram"]
)
def test_adversarial_odd_numeric_strings_normalise_without_error(raw_name: str) -> None:
    """Empty, punctuation-only, trailing or leading dots, two dots, Arabic-Indic
    digits and a zero-width space: ``normalize_name`` returns a string, no crash."""
    assert isinstance(normalize_name(raw_name), str)


def test_adversarial_unicode_and_case_spellings_of_the_decimal_name_agree() -> None:
    base = normalize_name("18.5 GRAM COFFEE")
    for variant in (
        "18.5 Gram Coffee",
        "18.5 gram café",
        "18.5 GRAM COFFEE ☕",
        "１８.５ ＧＲＡＭ",
    ):
        assert normalize_name(variant) == base, variant


# --- Criterion 1, sweep over the live numeric names -----------------------------


def _sweep_cafes() -> list[ExistingCafe]:
    return [c for c in _numeric_cafes() if _numbers(c.name)]


def test_sweep_numeric_names_find_their_own_cafe() -> None:
    """Every live name with a number, with its borough as the hint, lists a cafe of the
    same normalised name among the candidates."""
    index = _numeric_index()
    missing = []
    for cafe in _sweep_cafes():
        result = _on_numeric(mention(cafe.name, borough=cafe.borough))
        names = {index.names[i] for i in candidate_ids(result.candidates)}
        if normalize_name(cafe.name) not in names:
            missing.append(cafe.name)
    assert not missing


def test_sweep_no_link_to_a_cafe_with_other_numbers() -> None:
    """For each live numeric name, with its borough and (when its coordinates fall in
    one) its neighbourhood as the hint, and for each perturbed number (digit swap,
    dropped decimal point, +1): the result never links (confirmed or suggested) a cafe
    whose digit groups differ from the mention's."""
    by_id = {c.id: c for c in _numeric_cafes()}
    bad: list[tuple[str, str | None, str]] = []
    for cafe in _sweep_cafes():
        hood = _home(cafe)
        hints: list[tuple[str | None, str | None]] = [(None, cafe.borough)]
        if hood is not None:
            hints.append((hood.name, cafe.borough))
        names = {cafe.name}
        for number in _numbers(cafe.name):
            parts = re.split(r"[.:]", number)
            variants = {
                str(int(parts[0]) + 1) + number[len(parts[0]) :],
                number.replace(".", "").replace(":", ""),
            }
            if len(parts) == 2:
                variants.add(parts[1] + number[len(parts[0])] + parts[0])
            for v in variants - {number}:
                names.add(cafe.name.replace(number, v, 1))
        for name in names:
            for location, borough in hints:
                result = _on_numeric(mention(name, location, borough=borough))
                if result.cafe_id is None:
                    continue
                got = by_id[result.cafe_id]
                if _numbers(got.name) and _numbers(name) != _numbers(got.name):
                    bad.append((name, location, got.name))
    assert not bad


def test_sweep_no_numeric_name_is_confirmed_as_a_different_number() -> None:
    """The same sweep, read for confirmed links only, with each name's own
    neighbourhood: an exact live name that resolves confirms only its own name."""
    by_id = {c.id: c for c in _numeric_cafes()}
    bad = []
    for cafe in _sweep_cafes():
        hood = _home(cafe)
        if hood is None:
            continue
        result = _on_numeric(mention(cafe.name, hood.name, borough=cafe.borough))
        got = _confirmed(result)
        if got is not None and normalize_name(by_id[got].name) != normalize_name(cafe.name):
            bad.append((cafe.name, by_id[got].name))
    assert not bad


# --- Near spellings: review suggestion at most, never a confirmed link ----------


@pytest.mark.parametrize(
    ("location", "borough", "address"),
    [
        ("Hell's Kitchen", "Manhattan", None),
        ("Hell's Kitchen", None, None),
        (None, "Manhattan", None),
        ("Hell's Kitchen", "Manhattan", "687 8th Ave"),
        ("Midtown", "Manhattan", None),
    ],
)
def test_near_spelling_mo_cafe_is_never_a_confirmed_link(
    location: str | None, borough: str | None, address: str | None
) -> None:
    """Live mention 3068: "Mo Cafe" is a transcription of MOKAFÉ (cafe 3769). It
    scores 50 today. Whatever the measurement decides, it is at most a suggestion of
    cafe 3769, and never another MOKA* branch."""
    result = _on_snapshot(mention("Mo Cafe", location, borough=borough, address_hint=address))
    assert result.needs_review is True, result.reasons["rule"]
    assert result.cafe_id in (None, MOKAFE_HK_ID), result.cafe_id
    assert result.cafe_id not in OTHER_MOKA_IDS


@pytest.mark.parametrize(
    ("location", "address"),
    [("Flushing", None), ("Flushing", "45-54 Bell Blvd"), (None, None)],
)
def test_near_spelling_off_grids_commons_hinted_flushing_is_never_a_confirmed_link(
    location: str | None, address: str | None
) -> None:
    """Live mention 2034: the caption says Flushing, the cafe is in Bayside (5.2 km
    from the Flushing centroid). At most a suggestion of cafe 1390."""
    result = _on_snapshot(
        mention("Off Grids Commons", location, borough="Queens", address_hint=address)
    )
    assert result.needs_review is True, result.reasons["rule"]
    assert result.cafe_id in (None, OFF_GRIDS_ID), result.cafe_id


def test_near_spelling_decimal_fix_never_confirms_a_cafe_outside_the_hinted_area() -> None:
    """If the fix widens the search past the neighbourhood circle, what is found only
    out there is a suggestion: "Off Grids Common" (exact) hinted Flushing is not
    confirmed either."""
    result = _on_snapshot(mention("Off Grids Common", "Flushing", borough="Queens"))
    assert result.needs_review is True, result.reasons["rule"]
    assert result.cafe_id in (None, OFF_GRIDS_ID)


@pytest.mark.parametrize(
    "raw_name", ["Mo", "Mo Coffee", "Moka", "Mokka Cafe", "Mo Kafe", "MoCafe", "Mo Café"]
)
def test_near_spelling_short_and_joined_variants_never_confirm_another_moka(raw_name: str) -> None:
    result = _on_snapshot(mention(raw_name, "Hell's Kitchen", borough="Manhattan"))
    assert result.cafe_id not in OTHER_MOKA_IDS, (raw_name, result.cafe_id)
    if result.cafe_id == MOKAFE_HK_ID and raw_name.casefold().replace(" ", "") not in {
        "mokafe",
        "mokafé",
    }:
        assert result.needs_review is True, raw_name


def test_near_spelling_guard_exact_names_still_auto_match() -> None:
    """Over-correction guard: the exact spellings keep their confirmed links (live
    mention 3136 is "Off Grids Common", Bayside, 45-54 Bell Blvd: address_match)."""
    off_grids = _on_snapshot(
        mention("Off Grids Common", "Bayside", borough="Queens", address_hint="45-54 Bell Blvd")
    )
    assert _confirmed(off_grids) == OFF_GRIDS_ID
    mokafe = _on_snapshot(mention("Mokafe", "Hell's Kitchen", borough="Manhattan"))
    assert _confirmed(mokafe) == MOKAFE_HK_ID


# --- Criterion 2: the labelled match set does not regress -----------------------

# Baseline: ``evaluate report`` on tests/fixtures/match_labels with the code on main
# a5b324b (tasks 135 and 136 in), measured for task 199 on 2026-12-28.
MENTION_BASELINE = {
    "auto_accept": {
        "n": 111,
        "correct": 107,
        "wrong": 1,
        "precision": 107 / 108,
        "recall": 107 / 190,
    },
    "suggested": {"n": 68, "correct": 64, "wrong": 1, "precision": 64 / 65, "recall": 64 / 190},
}
MENTION_HOLDOUT_BASELINE = {
    "auto_accept": {"correct": 54, "wrong": 1, "precision": 54 / 55, "recall": 54 / 97},
    "suggested": {"correct": 34, "wrong": 1, "precision": 34 / 35, "recall": 34 / 97},
}
MENTION_RULE_WRONG = {"name_in_neighborhood": 1, "review_chain": 1}
PLACE_ACCEPT_BASELINE = {
    "accept_name_distance": {"correct": 26, "wrong": 0},
    "accept_phone_name_distance": {"correct": 4, "wrong": 1},
}
PLACE_FALSE_ACCEPTS = {"one_token": 1, "multi_token": 0}
EPS = 1e-9


def test_criterion_2_labelled_mentions_have_the_baseline_denominators() -> None:
    """The pin is only meaningful on the same labelled set."""
    report = _labelled()["mentions"]
    assert report["mentions"] == 223
    assert report["with_same_pair"] == 190


def linked(totals: dict[str, Any]) -> dict[str, float]:
    """Auto-accepted and suggested together: every mention given a cafe.

    Amended by task 186: a correct suggestion that becomes a correct auto-accept (task
    186's Lenox Hill pair m176) leaves ``suggested`` one correct short while nothing got
    worse, so ``suggested`` correct, precision and recall are judged on the two totals
    together; wrong counts stay pinned for each total on its own.
    """
    auto, sugg = totals["auto_accept"], totals["suggested"]
    correct = auto["correct"] + sugg["correct"]
    wrong = auto["wrong"] + sugg["wrong"]
    return {"correct": correct, "wrong": wrong, "precision": correct / (correct + wrong)}


def test_criterion_2_labelled_mention_precision_and_recall_do_not_regress_auto() -> None:
    got = _labelled()["mentions"]["auto_accept"]
    base = MENTION_BASELINE["auto_accept"]
    assert got["wrong"] <= base["wrong"], got
    assert got["correct"] >= base["correct"], got
    assert got["precision"] >= base["precision"] - EPS, got
    assert got["recall"] >= base["recall"] - EPS, got


def test_criterion_2_labelled_mention_precision_and_recall_do_not_regress_linked() -> None:
    mentions = _labelled()["mentions"]
    assert mentions["suggested"]["wrong"] <= MENTION_BASELINE["suggested"]["wrong"]
    got, base = linked(mentions), linked(MENTION_BASELINE)
    assert got["correct"] >= base["correct"], got
    assert got["wrong"] <= base["wrong"], got
    assert got["precision"] >= base["precision"] - EPS, got


def test_criterion_2_labelled_mention_holdout_does_not_regress_auto() -> None:
    got = _labelled()["mentions"]["auto_accept"]["holdout"]
    base = MENTION_HOLDOUT_BASELINE["auto_accept"]
    assert got["wrong"] <= base["wrong"], got
    assert got["correct"] >= base["correct"], got
    assert got["precision"] >= base["precision"] - EPS, got
    assert got["recall"] >= base["recall"] - EPS, got


def test_criterion_2_labelled_mention_holdout_does_not_regress_linked() -> None:
    mentions = _labelled()["mentions"]
    holdout = {k: mentions[k]["holdout"] for k in ("auto_accept", "suggested")}
    assert holdout["suggested"]["wrong"] <= MENTION_HOLDOUT_BASELINE["suggested"]["wrong"]
    got, base = linked(holdout), linked(MENTION_HOLDOUT_BASELINE)
    assert got["correct"] >= base["correct"], got
    assert got["wrong"] <= base["wrong"], got
    assert got["precision"] >= base["precision"] - EPS, got


def test_criterion_2_no_mention_rule_gains_a_wrong_match() -> None:
    rules = _labelled()["mentions"]["rules"]
    over = {
        rule: v["wrong"]
        for rule, v in rules.items()
        if v["wrong"] > MENTION_RULE_WRONG.get(rule, 0)
    }
    assert not over


def test_criterion_2_labelled_place_accepts_do_not_regress() -> None:
    """``normalize_name`` is shared with ``cafe_match``: a decimal change reaches it."""
    places = _labelled()["places"]
    for rule, base in PLACE_ACCEPT_BASELINE.items():
        got = places["rules"].get(rule, {"correct": 0, "wrong": 0})
        assert got["wrong"] <= base["wrong"], (rule, got)
        assert got["correct"] >= base["correct"], (rule, got)
    for kind, base_fa in PLACE_FALSE_ACCEPTS.items():
        assert places[kind]["false_accepts"] <= base_fa, (kind, places[kind])
