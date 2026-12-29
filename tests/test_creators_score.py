"""Acceptance tests for task 374, criterion 2: ``score(candidate, today)`` and its text rules.

Offline. Interface as pinned in ``tests/creators_support.py``.

Spec: nyc_focus = share of items with an NYC signal; naming = share of items naming a cafe;
recency = 1 if the latest post is within 180 days of ``today``, linear to 0 at 730 days, 0
if no item has a date; score = 0.4*nyc_focus + 0.4*naming + 0.2*recency rounded to 3
places; ``THRESHOLD = 0.5``. Search items name a cafe when the text holds an exact
(case-insensitive) cafe name from the supplied list; names under 4 characters are ignored.
An NYC signal in text is a borough, a neighbourhood, or 'nyc' / 'new york'.

Criterion 9 (decided 2026-12-29): a cafe name whose normalised form (lower case, accents
kept, surrounding spaces dropped) is one stoplist word (cafe, café, coffee, espresso, bakery,
tea, deli, bar, kitchen, the), or that has fewer than 4 characters once spaces are removed,
never counts. The stoplist is a module-level collection in ``pipeline/creators/score.py``.

Pinned here: a cafe name counts as a whole word or phrase (it is not found inside a longer
word); accents are part of the name ("Cafe Grumpy" is not "Café Grumpy"), letter case is not;
regex characters in a name are literal.
"""

from __future__ import annotations

from datetime import date
from typing import Any

import pytest

from tests.creators_support import (
    CAFE_NAMES,
    DOCUMENTS,
    FIXTURE_TODAY,
    export_row,
    mod,
    obs,
)

TODAY = FIXTURE_TODAY


def _candidate(observations: list[Any]) -> Any:
    found = list(mod("candidates").aggregate(observations))
    assert len(found) == 1, found
    return found[0]


def _score(observations: list[Any], today: date = TODAY) -> Any:
    return mod("score").score(_candidate(observations), today)


def _value(result: Any) -> float:
    return float(result.score)


def _part(result: Any, name: str) -> float:
    return float(result.parts[name])


# ---------------------------------------------------------------------------
# Criterion 2: the worked examples.
# ---------------------------------------------------------------------------


def _four_items(latest_days_ago: int | None) -> list[Any]:
    days = [latest_days_ago, 60, 90, 120] if latest_days_ago is not None else [None] * 4
    if latest_days_ago is not None and latest_days_ago > 120:
        days = [latest_days_ago, latest_days_ago + 5, latest_days_ago + 10, latest_days_ago + 20]
    return [
        obs(
            "paipaimill",
            days_ago=d,
            nyc_signal=True,
            names_cafe=i < 2,
            url=f"https://x.invalid/{i}",
        )
        for i, d in enumerate(days)
    ]


def test_task374_criterion_2_four_nyc_items_two_naming_recent_scores_0_800() -> None:
    result = _score(_four_items(30))
    assert _value(result) == pytest.approx(0.800, abs=1e-9)
    assert _part(result, "nyc_focus") == pytest.approx(1.0)
    assert _part(result, "naming") == pytest.approx(0.5)
    assert _part(result, "recency") == pytest.approx(1.0)
    assert int(result.parts["items_seen"]) == 4


def test_task374_criterion_2_latest_455_days_ago_gives_recency_0_5() -> None:
    result = _score(_four_items(455))
    assert _part(result, "recency") == pytest.approx(0.5, abs=1e-3)
    assert _value(result) == pytest.approx(0.4 + 0.2 + 0.1, abs=1e-9)


def test_task374_criterion_2_no_dates_gives_recency_0() -> None:
    result = _score(_four_items(None))
    assert _part(result, "recency") == 0
    assert _value(result) == pytest.approx(0.600, abs=1e-9)


def test_task374_criterion_2_three_character_cafe_name_does_not_count_as_naming() -> None:
    score = mod("score")
    assert score.text_names_cafe("coffee at Joe this morning", ["Joe"]) is False
    assert score.text_names_cafe("coffee at JOE this morning", ["Joe", "Rex", "茶水站"]) is False
    assert score.text_names_cafe("coffee at Joe Coffee", ["Joe Coffee"]) is True


def test_task374_spec_threshold_constant() -> None:
    assert mod("score").THRESHOLD == 0.5


# ---------------------------------------------------------------------------
# Recency: both sides of 180 and 730 days.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("days", "recency"),
    [
        (0, 1.0),
        (1, 1.0),
        (179, 1.0),
        (180, 1.0),
        (181, 549 / 550),
        (455, 0.5),
        (729, 1 / 550),
        (730, 0.0),
        (731, 0.0),
        (5000, 0.0),
    ],
)
def test_task374_criterion_2_recency_boundaries(days: int, recency: float) -> None:
    result = _score([obs("paipaimill", days_ago=days)])
    assert _part(result, "recency") == pytest.approx(recency, abs=1e-3)


def test_task374_criterion_2_recency_uses_the_latest_post() -> None:
    result = _score([obs("paipaimill", days_ago=900), obs("paipaimill", days_ago=20)])
    assert _part(result, "recency") == pytest.approx(1.0)


def test_task374_criterion_2_undated_items_do_not_lower_recency() -> None:
    result = _score([obs("paipaimill", days_ago=None), obs("paipaimill", days_ago=10)])
    assert _part(result, "recency") == pytest.approx(1.0)


def test_task374_spec_future_dated_post_keeps_score_in_range() -> None:
    result = _score([obs("paipaimill", days_ago=-3)])
    assert 0 <= _part(result, "recency") <= 1
    assert 0 <= _value(result) <= 1


# ---------------------------------------------------------------------------
# Shares and rounding.
# ---------------------------------------------------------------------------


def test_task374_criterion_2_thirds_round_to_three_places() -> None:
    items = [
        obs("a", nyc_signal=True, names_cafe=True, url="https://x.invalid/1"),
        obs("a", nyc_signal=False, names_cafe=False, url="https://x.invalid/2"),
        obs("a", nyc_signal=False, names_cafe=False, url="https://x.invalid/3"),
    ]
    result = _score(items)
    assert _value(result) == 0.467  # 0.4/3 + 0.4/3 + 0.2 = 0.4666...
    assert _part(result, "nyc_focus") == pytest.approx(1 / 3, abs=1e-3)


def test_task374_criterion_2_nothing_seen_scores_only_recency() -> None:
    result = _score([obs("a", nyc_signal=False, names_cafe=False, days_ago=10)])
    assert _value(result) == pytest.approx(0.2)


def test_task374_criterion_2_everything_scores_1() -> None:
    result = _score([obs("a", nyc_signal=True, names_cafe=True, days_ago=1)])
    assert _value(result) == pytest.approx(1.0)


def test_task374_criterion_2_score_just_below_and_at_the_threshold() -> None:
    """0.4*nyc + 0.4*naming + 0.2*recency with no dates: 1 nyc of 1, 1 naming of 4 = 0.5."""
    at = [
        obs("a", nyc_signal=True, names_cafe=i == 0, days_ago=None, url=f"https://x.invalid/{i}")
        for i in range(4)
    ]
    assert _value(_score(at)) == pytest.approx(0.5)
    below = [
        obs("a", nyc_signal=True, names_cafe=i == 0, days_ago=None, url=f"https://x.invalid/{i}")
        for i in range(5)
    ]
    assert _value(_score(below)) == pytest.approx(0.48)


def test_task374_spec_score_parts_hold_the_four_keys() -> None:
    result = _score(_four_items(30))
    assert set(result.parts) >= {"nyc_focus", "naming", "recency", "items_seen"}


# ---------------------------------------------------------------------------
# Text rules for search items.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "names", "expected"),
    [
        ("went to cafe grumpy today", ["Café Grumpy", "Cafe Grumpy"], True),
        ("WENT TO CAFÉ GRUMPY", ["Café Grumpy"], True),
        ("went to cafe grumpy", ["Café Grumpy"], False),  # accents are part of the name
        ("my ?tea order", ["?TEA"], True),  # literal '?', not a regex
        ("xtea and mtea", ["?TEA"], False),
        ("the 85°c bakery cafe line", ["85°C Bakery Cafe"], True),
        ("blank street coffee again", ["BLANK STREET"], True),
        ("dripping wet outside", ["DRIP"], False),  # inside a longer word
        ("a kafiya scarf", ["Kafi"], False),
        ("try kafi on 3rd ave", ["Kafi"], True),
        ("", ["Café Grumpy"], False),
        ("   ", ["Café Grumpy"], False),
        ("cafe grumpy", [], False),
        ("anything at all", ["    "], False),  # a blank 4-character name names nothing
        ("anything at all", [""], False),
        ("apnar cha ghor আপনার চা ঘর for tea", ["Apnar Cha Ghor আপনার চা ঘর"], True),
        ("coffee \u2615 at gregory's coffee", ["GREGORY'S COFFEE"], True),
    ],
)
def test_task374_spec_text_names_cafe(text: str, names: list[str], expected: bool) -> None:
    assert mod("score").text_names_cafe(text, names) is expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("best cafes in NYC", True),
        ("new york coffee", True),
        ("NEW YORK", True),
        ("brooklyn roasters", True),
        ("Queens food tour", True),
        ("the bronx", True),
        ("Staten Island ferry coffee", True),
        ("Manhattan", True),
        ("west village cafe", True),
        ("greenpoint matcha", True),
        ("london cafe crawl", False),
        ("los angeles matcha", False),
        ("york, england", False),
        ("", False),
        ("   ", False),
    ],
)
def test_task374_spec_text_has_nyc_signal(text: str, expected: bool) -> None:
    assert mod("score").text_has_nyc_signal(text) is expected


# ---------------------------------------------------------------------------
# Sweep: the live documents, scored as on 2026-12-29.
# ---------------------------------------------------------------------------


def test_task374_live_sweep_scores_follow_the_formula_and_stay_in_range() -> None:
    """Every candidate from the 193 live documents: score = the formula over its own parts.

    Property: 0 <= score <= 1, three places, parts recomputed from the candidate's documents
    (naming = share with an active cafe-linked mention), and the 15 untracked authors (no
    cafe-linked document) have naming 0.
    """
    score = mod("score")
    observations = list(
        mod("documents_route").observations_from_documents([export_row(d) for d in DOCUMENTS])
    )
    candidates = list(mod("candidates").aggregate(observations))
    by_author: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for d in DOCUMENTS:
        by_author.setdefault((d["source_name"], d["account_handle"]), []).append(d)
    untracked = {d["account_handle"] for d in DOCUMENTS if d["creator_id"] is None}
    assert len(untracked) == 15
    for c in candidates:
        result = score.score(c, TODAY)
        docs = by_author[(c.platform, c.handle)]
        value = float(result.score)
        assert 0 <= value <= 1
        assert round(value, 3) == value
        naming = sum(d["has_active_cafe_mention"] for d in docs) / len(docs)
        assert float(result.parts["naming"]) == pytest.approx(naming, abs=1e-3), c.handle
        assert float(result.parts["nyc_focus"]) >= float(result.parts["naming"]) - 1e-9
        assert int(result.parts["items_seen"]) == len(docs)
        expect = round(
            0.4 * float(result.parts["nyc_focus"])
            + 0.4 * float(result.parts["naming"])
            + 0.2 * float(result.parts["recency"]),
            3,
        )
        assert value == pytest.approx(expect, abs=1e-3), c.handle
        if c.handle in untracked:
            assert float(result.parts["naming"]) == 0


def test_task374_live_cafe_names_short_ones_never_name() -> None:
    """Every live cafe name under 4 characters ('NA', 'Rex', '茶水站', ...) is ignored."""
    short = [n for n in CAFE_NAMES if len(n) < 4]
    assert len(short) == 9
    for name in short:
        assert mod("score").text_names_cafe(f"coffee at {name} today", [name]) is False, name


# ---------------------------------------------------------------------------
# Criterion 9: generic names do not count as naming.
# ---------------------------------------------------------------------------

STOPLIST = ("cafe", "café", "coffee", "espresso", "bakery", "tea", "deli", "bar", "kitchen", "the")


def test_task374_criterion_9_stoplist_lives_in_score_module() -> None:
    score = mod("score")
    found = [
        value
        for value in vars(score).values()
        if isinstance(value, (set, frozenset, tuple, list))
        and all(isinstance(v, str) for v in value)
        and set(STOPLIST) <= {v.lower() for v in value}
    ]
    assert found, "no module-level stoplist holding the ten generic words"


@pytest.mark.parametrize(
    "name",
    [
        "Cafe",
        "Café",
        "CAFE",
        "CAFÉ",
        "cafe",
        " Cafe ",
        "Coffee",
        "COFFEE",
        "Espresso",
        "Bakery",
        "TEA",
        "Deli",
        "Bar",
        "Kitchen",
        "The",
        "N 25",  # 3 characters once spaces are removed
        "A B C",
        "N25",
        "茶水站",
    ],
)
def test_task374_criterion_9_generic_or_short_name_never_names(name: str) -> None:
    text = f"we loved {name.strip()} today"
    assert mod("score").text_names_cafe(text, [name]) is False, name


@pytest.mark.parametrize(
    ("text", "name"),
    [
        ("went to cafe grumpy today", "Cafe Grumpy"),
        ("café grumpy again", "Café Grumpy"),
        ("the 85°c bakery cafe line", "85°C Bakery Cafe"),  # stoplist words inside a name
        ("bar pisellino espresso", "Bar Pisellino"),
        ("tea house crawl: bào tea house", "BÀO Tea House"),
        ("joe coffee on 13th", "Joe Coffee"),
        ("the coffee inn", "The Coffee Inn"),
        ("ab cd is open late", "AB CD"),  # 4 characters once spaces are removed
        ("kafi on 3rd", "Kafi"),
    ],
)
def test_task374_criterion_9_longer_names_with_stoplist_words_still_name(
    text: str, name: str
) -> None:
    assert mod("score").text_names_cafe(text, [name]) is True, name


@pytest.mark.parametrize(
    "caption",
    [
        "best Cafe in nyc",
        "Café vibes only",
        "coffee coffee coffee",
        "espresso and a bakery run, then the bar",
        "NA, Rex, REX and 茶水站",
        "cafe café CAFE coffee",
    ],
)
def test_task374_criterion_9_caption_with_only_generic_names_has_naming_0(caption: str) -> None:
    """Against the real cafe names (they include 'Cafe', 'Café' and every short name)."""
    assert mod("score").text_names_cafe(caption, CAFE_NAMES) is False, caption


def test_task374_criterion_9_real_names_still_found_next_to_generic_ones() -> None:
    caption = "cafe hopping: café grumpy then a coffee"
    assert mod("score").text_names_cafe(caption, CAFE_NAMES) is True


def test_task374_criterion_9_sweep_live_cafe_names() -> None:
    """Each real name in the sample names a caption that quotes it, unless it is generic or
    short; then it names nothing, even a caption that is only that name."""
    score = mod("score")
    generic = {w.lower() for w in STOPLIST}
    for name in CAFE_NAMES:
        normalised = name.strip().lower()
        ignored = normalised in generic or len(normalised.replace(" ", "")) < 4
        got = score.text_names_cafe(f"visited {name} today", [name])
        assert got is (not ignored), (name, got)
        if ignored:
            assert score.text_names_cafe(name, [name]) is False, name
