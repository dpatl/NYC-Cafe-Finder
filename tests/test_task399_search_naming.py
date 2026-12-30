"""Task 399: generic multi-word cafe names, brand words and far-away area names never promote a
search-route creator on their own; the documents route is unchanged.

Real data: ``tests/fixtures/task399`` holds every live multi-word cafe name with its row count
(read-only select of ``cafes``, 2026-12-30, 2757 names) and the documents-route scores of the
193 task 374 bodies recorded on main before this task. Single-word names come from the task
375 fixture, so ``ROWS`` is the whole ``cafes`` name column.

Interface pinned (as tasks 375 and 398 use it): ``search_signals(text, search_names(rows))``
gives ``(names_cafe, nyc_signal)`` for a search item, and ``monid_route.observations_from_runs``
and ``discover --observations`` score search items with the same rules.

The spec settled on the stop-list rule (2026-12-30), but these tests were written to hold
under a stronger-evidence rule too (two different named cafes). So they never assert that
ONE distinctive cafe name is enough or not enough. They assert
outcomes that hold under either rule: generic names never change a caption's naming, two
distinctive live cafes in an NYC area always name, and a caption that names one cafe in
disguise (repeated, overlapping spellings, a generic name beside it) names exactly as a plain
one-cafe caption does.
"""

from __future__ import annotations

import json
import socket
import unicodedata
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import pytest

from pipeline.creators.score import (
    search_names,
    search_signals,
    text_has_nyc_signal,
    text_names_cafe,
)
from tests.creators_support import (
    DOCUMENTS,
    FIXTURE_TODAY,
    export_row,
    iso_days_ago,
    mod,
    write_inputs,
)
from tests.monid_route_support import LIVE_NAMES, route, store_run, video

FIXTURE: dict[str, Any] = json.loads(
    (
        Path(__file__).resolve().parent
        / "fixtures"
        / "task399"
        / "live_multi_word_names_2026-12-30.json"
    ).read_text(encoding="utf-8")
)
MULTI: dict[str, int] = FIXTURE["multi_word_names"]
SINGLE: dict[str, int] = LIVE_NAMES["single_word_names"]
ROWS = [n for table in (MULTI, SINGLE) for n, rows in table.items() for _ in range(rows)]

# The generic multi-word live names the spec lists.
SPEC_GENERIC = [
    "coffee shop",
    "so good",
    "the west",
    "happy hour",
    "tea time",
    "cafe mocha",
    "only one",
]
# More live names that are everyday caption phrases (found by sweeping the live names and the
# 193 bodies: "a quiet coffee break in Nolita", "grab coffee at ...", "best coffee shop in").
FOUND_GENERIC = [
    "best coffee shop",
    "the coffee shop",
    "coffee break",
    "coffee at",
    "coffee bar",
    "coffee time",
    "tea bar",
    "tea spot",
    "the corner",
    "corner cafe",
    "city cafe",
    "favorite cafe",
    "cafe cafe",
    "a bar",
    "sip coffee",
    "coffee near me",  # a live name, and what people type into search
]
GENERIC = [*SPEC_GENERIC, *FOUND_GENERIC]
# Live single-word names that are brands, a street or person's name or a cooking term
# (raised by the task 398 review; task 398's test listed them as counted until this task).
BRANDS = ["aritzia", "mastercard", "sunoco", "norman", "maillard"]
# Every live multi-word name made only of everyday words. A rule may drop these (or not);
# every other live multi-word name must keep counting as it did before this task.
_MAY_DROP = """
    a bar|art cafe + bar|avenue coffee house|bean & bean|bean & bean coffee|bean house|
    beans cafe & grill|best coffee shop|black lab cafe|black star bakery & kitchen|blue bar|
    blue cups cafe|boba coffee|boba tea time|book club bar|bread & tea|brew bar|cafe & sweets|
    cafe cafe|cafe east|cafe green|cafe here|cafe lounge|cafe new|cafe one|caffe cafe|
    city cafe|coffee & donuts|coffee at|coffee ave|coffee bar|coffee break|coffee break cafe|
    coffee lab|coffee shop|coffee spot cafe|coffee time|corner cafe|corner cafe & bakery|
    corner spot cafe|cream coffee & tea shop|cups and books|donut shoppe|espresso me|
    express caffe|favorite cafe|for my sweet|fresh food corner|fresh kitchen|gold coffee|
    green house café|green spot cafe|grind espresso bar|happy hour|little house|love cafe|
    market cafe|market place cafe|matcha house|milk bar|milk tea house|moon cafe|
    new city cafe|no more cafe|north star cafe|one cup tea|one nice tea|only one|
    perk coffee|pure & fresh|red & black cafe|red cafe|sip + co|sip a cup|sip coffee|
    sips cafe|snack time grill|so good|social house cafe|star cafe|stars cafe|studio cafe|
    tea & snacks|tea art|tea bar|tea spot|tea time|the coffee club|the coffee lab|
    the coffee shop|the corner|the corner cafe|the grind coffe bar|the grind coffee bar|
    the little sweet cafe|the spot cafe|the west|world cafe|your house cafe|cafe mocha|
    coffee near me
    """
MAY_DROP = frozenset(n.strip() for n in _MAY_DROP.split("|"))

# Distinctive live multi-word names (one or two ``cafes`` rows), most of them named in the 193
# live bodies.
DISTINCTIVE = [
    "dark necessity",
    "the chipped cup",
    "culture espresso",
    "caffe reggio",
    "doughnut plant",
    "not as bitter",
    "mottley kitchen",
    "artpresso cafe",
    "18.5 gram coffee",
    "bird & branch",
    "black press coffee",
    "buunni coffee",
    "sey coffee",
]
NYC_AREAS = ["nyc", "Brooklyn", "Greenpoint", "West Village", "Williamsburg", "Astoria"]
# Area names the spec lists, each with a real place of that name outside NYC.
AREAS_ELSEWHERE = [
    ("Chinatown", "San Francisco"),
    ("Little Italy", "Baltimore"),
    ("Union Square", "San Francisco"),
    ("Financial District", "Boston"),
    ("St George", "Utah"),
    ("Harlem", "Georgia"),
    ("Manhattan Beach", "California"),
]
REPRO = [
    "This coffee shop in NYC is so good",
    "Best cafe mocha in Chinatown, San Francisco",
    "paid with mastercard nyc",
    "maillard reaction nyc",
    "best coffee near me nyc",
]

NAMES = search_names(ROWS)


def _signals(text: str, names: list[str] | None = None) -> tuple[bool, bool]:
    return search_signals(text, NAMES if names is None else names)


def _one_cafe() -> bool:
    """What a plain caption naming one distinctive live cafe gives, under whichever rule."""
    return _signals("visited dark necessity in nyc")[0]


def _partner(name: str) -> str:
    for p in ("sipsteria", "dark necessity", "the chipped cup"):
        if p not in name and name not in p:
            return p
    raise AssertionError(name)


def _contributes(name: str, names: list[str]) -> bool:
    """Whether ``name`` ever changes a caption's naming: alone, or beside another cafe."""
    p = _partner(name)
    alone = search_signals(f"visited {name} in nyc", names)[0]
    paired = search_signals(f"visited {name} and {p} in nyc", names)[0]
    return (
        alone != search_signals("visited in nyc", names)[0]
        or paired != (search_signals(f"visited {p} in nyc", names)[0])
    )


def _by_route(tmp_path: Path, captions: list[str], rows: list[str]) -> list[tuple[bool, bool]]:
    runs = tmp_path / ".monid-runs"
    store_run(
        runs,
        "a",
        "cafe search",
        [video(str(10_000 + i), f"h{i}", c) for i, c in enumerate(captions)],
    )
    seen = {o.handle: o for o in route().observations_from_runs(runs, rows)}
    assert len(seen) == len(captions)
    return [(seen[f"h{i}"].names_cafe, seen[f"h{i}"].nyc_signal) for i in range(len(captions))]


def _discover_parts(tmp_path: Path, captions: Iterable[str]) -> dict[str, Any]:
    observations = [
        {
            "platform": "tiktok",
            "handle": "someone",
            "display_name": None,
            "url": f"https://www.tiktok.com/@someone/video/{i}",
            "text": caption,
            "posted_at": iso_days_ago(5),
            "source": "monid_search",
        }
        for i, caption in enumerate(captions)
    ]
    inputs = write_inputs(tmp_path / "in", [], cafes=ROWS, observations=observations)
    out = tmp_path / "out"
    argv = ["--documents", inputs["documents"], "--observations", inputs["observations"]]
    argv += ["--cafes", inputs["cafes"], "--out", out]
    assert mod("discover").main([str(a) for a in argv]) == 0
    sql = (out / "candidates.sql").read_text(encoding="utf-8")
    start = sql.index('{"')
    parts: dict[str, Any] = json.loads(sql[start : sql.index("}", start) + 1])
    return parts


# --- the fixture is what the tests think it is ----------------------------------------------


def test_fixture_holds_the_live_names_the_tests_use() -> None:
    assert len(MULTI) == 2757
    assert all(" " in n and n == n.lower() for n in MULTI)
    for name in [*GENERIC, *DISTINCTIVE]:
        assert MULTI.get(name, 0) in (1, 2), name  # live, not a chain
    for name in BRANDS:
        assert name in SINGLE, name
    assert sorted(MAY_DROP - set(MULTI)) == []
    assert sorted(set(GENERIC) - MAY_DROP) == []


def test_fixture_spec_counts_on_the_193_bodies() -> None:
    """The spec's counts: bodies holding the phrase and an NYC signal, before this task."""
    counts = {
        g: sum(
            g in str(d["body"]).casefold() and text_has_nyc_signal(str(d["body"]))
            for d in DOCUMENTS
        )
        for g in ("coffee shop", "the west", "so good", "happy hour")
    }
    assert len(DOCUMENTS) == 193
    assert counts["coffee shop"] >= 7 and counts["the west"] >= 3
    assert counts["so good"] >= 2 and counts["happy hour"] >= 1


# --- criterion 1: the repro captions ------------------------------------------------------


@pytest.mark.parametrize("caption", REPRO)
def test_criterion_1_repro_captions_name_no_cafe_or_have_no_nyc_signal(caption: str) -> None:
    names, nyc = _signals(caption)
    assert not (names and nyc), caption


def test_criterion_1_the_nyc_repro_keeps_its_nyc_signal() -> None:
    """Only naming goes: the post is about NYC."""
    assert _signals("This coffee shop in NYC is so good") == (False, True)


def test_criterion_1_repro_captions_through_a_stored_search(tmp_path: Path) -> None:
    flags = _by_route(tmp_path, REPRO, ROWS)
    assert [c for c, (n, nyc) in zip(REPRO, flags, strict=True) if n and nyc] == []


def test_criterion_1_repro_captions_score_naming_0_or_nyc_0_in_discover(tmp_path: Path) -> None:
    parts = _discover_parts(tmp_path, REPRO)
    assert parts["items_seen"] == len(REPRO)
    assert parts["naming"] == 0 or parts["nyc_focus"] == 0


@pytest.mark.parametrize("name", GENERIC)
@pytest.mark.parametrize(
    "caption",
    ["this {} in nyc", "NYC {}!", "\u201c{}\u201d, brooklyn", "☕️{}🥐 new york", "{} vibes #nyc"],
)
def test_criterion_1_generic_names_never_name_in_any_case_or_punctuation(
    name: str, caption: str
) -> None:
    for spelling in (name, name.upper(), name.title()):
        rows = [spelling, "Sipsteria"]
        assert search_signals(caption.format(spelling), search_names(rows)) == (False, True)


@pytest.mark.parametrize("first", GENERIC)
def test_criterion_1_two_generic_names_together_never_name(first: str) -> None:
    """Two generic names are not two cafes: "best coffee shop in nyc for happy hour"."""
    for second in GENERIC:
        if second == first or second in first or first in second:
            continue
        caption = f"{first} near me, {second}. nyc"
        assert _signals(caption)[0] is False, caption


@pytest.mark.parametrize(
    "caption",
    [
        "paid with mastercard nyc",
        "maillard reaction nyc",
        "MAILLARD REACTION ON THIS CROISSANT, BROOKLYN",
        "filled up at the sunoco then coffee, nyc",
        "aritzia haul and a latte nyc",
        "norman rockwell vibes in brooklyn",
        "mastercard and maillard, nyc",
    ],
)
def test_criterion_1_brand_words_never_name(caption: str) -> None:
    assert _signals(caption)[0] is False


@pytest.mark.parametrize("word", BRANDS)
def test_criterion_1_brand_words_never_count_beside_a_cafe(word: str) -> None:
    caption = f"visited dark necessity in nyc, paid {word}"
    assert _signals(caption)[0] == _one_cafe()


@pytest.mark.parametrize(("area", "elsewhere"), AREAS_ELSEWHERE)
def test_criterion_1_area_names_elsewhere_do_not_promote(area: str, elsewhere: str) -> None:
    for caption in (
        f"Best cafe mocha in {area}, {elsewhere}",
        f"Best latte at Dark Necessity in {area}, {elsewhere}",
        f"best latte at dark necessity #{area.replace(' ', '').lower()} {elsewhere}",
        f"BEST LATTE AT SIPSTERIA IN {area.upper()}, {elsewhere.upper()}",
    ):
        names, nyc = _signals(caption)
        assert not (names and nyc), caption


@pytest.mark.parametrize(
    "caption",
    ["", "   ", "\n\t", "\u200b", "coffee\u200bshop nyc", "nyc", "#nyc #coffeeshop #sogood"],
)
def test_criterion_1_empty_and_bare_captions_name_nothing(caption: str) -> None:
    assert _signals(caption)[0] is False


# --- criterion 2: sweeps ----------------------------------------------------------------


def test_criterion_2_sweep_193_bodies_generic_names_change_no_flag(tmp_path: Path) -> None:
    """The 193 live bodies read as search captions: dropping the spec's generic names from the
    cafes table changes no item's flags, so none of them is ever a naming hit."""
    bodies = [str(d["body"]) for d in DOCUMENTS]
    without = [n for n in ROWS if n not in SPEC_GENERIC]
    assert len(without) == len(ROWS) - len(SPEC_GENERIC)
    with_generic = _by_route(tmp_path / "a", bodies, ROWS)
    without_generic = _by_route(tmp_path / "b", bodies, without)
    changed = [
        b[:80] for b, x, y in zip(bodies, with_generic, without_generic, strict=True) if x != y
    ]
    assert changed == []


def test_criterion_2_sweep_193_bodies_with_each_generic_name_added() -> None:
    """Adding any generic name to any live body never changes its naming."""
    for d in DOCUMENTS:
        body = str(d["body"])
        before = _signals(body)
        for g in GENERIC:
            assert _signals(f"{body}\n{g}!")[0] == before[0], (d["id"], g)


def test_criterion_2_sweep_193_bodies_with_brand_words_added() -> None:
    for d in DOCUMENTS:
        body = str(d["body"])
        before = _signals(body)[0]
        for word in BRANDS:
            assert _signals(f"{body} {word}")[0] == before, (d["id"], word)


def test_criterion_2_sweep_live_multi_word_names() -> None:
    """Every live multi-word name: generic ones never count; every name that is not made
    only of everyday words still counts as it did before this task."""
    multi = [n for n in search_names(ROWS) if " " in n]
    assert len(multi) > 2500
    counted = {n for n in multi if _contributes(n, NAMES)}
    assert sorted(set(GENERIC) & counted) == [], "generic names still count"
    lost = sorted(set(multi) - counted - MAY_DROP)
    assert lost == [], "distinctive names no longer count"


def test_criterion_2_sweep_holds_for_upper_case_rows() -> None:
    rows = [unicodedata.normalize("NFD", n.upper()) for n in ROWS]
    names = search_names(rows)
    for g in GENERIC:
        assert not _contributes(g.upper(), names), g
    for n in DISTINCTIVE:
        assert _contributes(n.upper(), names), n


# --- criterion 3: two distinctive live cafes in an NYC area still name --------------------


@pytest.mark.parametrize("area", NYC_AREAS)
@pytest.mark.parametrize("i", range(len(DISTINCTIVE)))
def test_criterion_3_two_distinctive_cafes_in_an_nyc_area_name(area: str, i: int) -> None:
    a, b = DISTINCTIVE[i], DISTINCTIVE[(i + 1) % len(DISTINCTIVE)]
    for caption in (
        f"{a} then {b} in {area}",
        f"📍{a.title()} 📍{b.title()}, {area} #coffee",
        f"{a.upper()} AND {b.upper()}, {area.upper()}",
    ):
        assert _signals(caption) == (True, True), caption


def test_criterion_3_two_distinctive_cafes_beside_generic_names_still_name() -> None:
    caption = "This coffee shop in NYC is so good: dark necessity, then the chipped cup"
    assert _signals(caption) == (True, True)


def test_criterion_3_brand_and_ordinary_words_beside_two_cafes_still_name() -> None:
    caption = "maillard reaction at sey coffee and buunni coffee, brooklyn. mocha too"
    assert _signals(caption) == (True, True)


def test_criterion_3_two_cafes_through_a_stored_search_and_discover(tmp_path: Path) -> None:
    captions = [
        "dark necessity and the chipped cup, nyc",
        "📍Culture Espresso 📍Caffe Reggio #nyccoffee",
        "bird & branch then black press coffee in greenpoint",
    ]
    assert _by_route(tmp_path / "r", captions, ROWS) == [(True, True)] * len(captions)
    parts = _discover_parts(tmp_path / "d", captions)
    assert (parts["naming"], parts["nyc_focus"], parts["items_seen"]) == (1, 1, 3)


@pytest.mark.parametrize(
    "caption",
    [
        "visited the monkey cup in nyc",  # two overlapping live names, one cafe
        "visited bean & bean coffee in nyc",  # "bean & bean" is live too
        "visited abby's coffee shop in nyc",  # a distinctive name holding a generic one
        "dark necessity, dark necessity, DARK NECESSITY! nyc",  # one cafe, three times
        "visited dark necessity in nyc. so good, best coffee shop, happy hour",
        "visited dark necessity in nyc with a mocha and toast",
        "visited Dark Necessity (dark necessity) in nyc",
    ],
)
def test_criterion_3_one_cafe_in_disguise_names_as_one_cafe(caption: str) -> None:
    assert _signals(caption)[0] == _one_cafe(), caption


# --- criterion 4: the documents route is unchanged --------------------------------------


def _documents_observations() -> list[Any]:
    rows = [export_row(d) for d in DOCUMENTS]
    return list(mod("documents_route").observations_from_documents(rows))


def test_criterion_4_documents_route_flags_are_unchanged_on_live_rows() -> None:
    flags = [[o.names_cafe, o.nyc_signal] for o in _documents_observations()]
    assert flags == FIXTURE["documents_route_flags"]


def test_criterion_4_documents_route_scores_are_unchanged_on_live_rows() -> None:
    score = mod("score")
    got = {}
    for c in mod("candidates").aggregate(_documents_observations()):
        r = score.score(c, FIXTURE_TODAY)
        got[f"{c.platform}/{c.handle}"] = {
            "score": r.score,
            **{k: float(v) for k, v in r.parts.items()},
        }
    assert got == FIXTURE["documents_route_scores"]


@pytest.mark.parametrize(("area", "elsewhere"), AREAS_ELSEWHERE)
def test_criterion_4_documents_route_keeps_the_area_names_as_a_signal(
    area: str, elsewhere: str
) -> None:
    assert text_has_nyc_signal(f"great coffee in {area}")
    row = {
        "account_handle": "someone",
        "source_name": "tiktok",
        "url": "https://www.tiktok.com/@someone/video/1",
        "published_at": None,
        "body": f"great coffee in {area}",
        "has_active_cafe_mention": False,
    }
    (seen,) = mod("documents_route").observations_from_documents([row])
    assert (seen.names_cafe, seen.nyc_signal) == (False, True)


@pytest.mark.parametrize("name", [*SPEC_GENERIC, *BRANDS])
def test_criterion_4_the_looser_naming_rule_is_unchanged(name: str) -> None:
    assert text_names_cafe(f"this {name} nyc", [name.title()])


def test_criterion_4_search_scoring_makes_no_network_call(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("network call")

    monkeypatch.setattr(socket, "socket", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
    names = search_names(ROWS)
    for caption in [*REPRO, "dark necessity and the chipped cup, nyc"]:
        search_signals(caption, names)
