"""Task 398: ordinary single-word cafe names never count as naming for a search item.

A wrong promotion is permanent, so every live single-word cafe name is classified here by
hand. ``single_word_names`` in the task 375 fixture holds all of them with their row counts
(315 names, read-only select of ``cafes``, 2026-12-29). When the fixture is refreshed, a name
that is in none of the lists below fails the sweep until someone decides whether it counts.
"""

from __future__ import annotations

import json
import unicodedata
from collections.abc import Iterable
from pathlib import Path

import pytest

from pipeline.creators.score import (
    search_names,
    search_signals,
    text_has_nyc_signal,
    text_names_cafe,
)
from tests.creators_support import iso_days_ago, mod, write_inputs
from tests.monid_route_support import LIVE_NAMES, route, store_run, video

SINGLE: dict[str, int] = LIVE_NAMES["single_word_names"]
ROWS = [name for name, rows in SINGLE.items() for _ in range(rows)]

# The live ordinary words task 375 missed.
MISSED = ["kilogram", "milkcrate", "mille-feuille", "oatmeals", "palates"]
REPRO = [
    "best mille-feuille in nyc",
    "one kilogram of beans, brooklyn",
    "for all palates nyc",
]

# Counted: coined words, brands, foreign words and names of people or places. None of them is
# an ordinary English word.
COUNTED = frozenset(
    """
    3coffee :3coffee ?tea abraco alicecafe alita amiras_cafe angelina aquino's
    arteassan artizen artxnyc auntea babydudes baconery balancero bamcafé barachou barcey's
    beanmonger beepublic bilqis bobavise bomberino bonberi bontree bosqenyc brewlita
    butterdose cafe-flor caffebene caffetto calyer canteenm cantine capucine carmela
    catchika cha-an chayann cheeni chictea chocolatte choji cholita chyelle coffeenesse
    coffeine colbo communitea compton's contrasto corto cosi crepeteria crespella cupsoul
    d'espresso dante daymoves debutea delectica dell'aria devine'r devoción dillinger's dtut
    eleven36 elorea enly enoch's enso essen everbean fabrique fairfax fellini fifthsip
    filoncino fiorella firbos flipper's formosa fruitea ghaya gizzi's golda gongcha gotan
    greenpot himawari igam inerro ionestea jenny's judy's julia's kabisera kaffe kaffeine
    kafi kahve kitaro kiwilime kofee koke koneko kopifellas kustom kyan kyotofu l'insolent
    laankee lalin's lano's lattente lifecafe m.a.c.c. mangia manjul
    matchabar matisa mattina matto mazaji mike's mikel mixue mocada mochii mokafe mokafé
    moncheri moomoochaa moshava mtea nako neiberhud neuhaus nili nuar nurish nuul
    ocafe okka ol'days ortine ourika padmore's pancafe pando's paquita parco partea piada
    pk&bl poppy's raffaella rel8tiv remo's resobox ringolevio roamlic roast&co rofaqaa
    rosecrans salento salud setsugekka shaghf shelly's simpl sipsteria softbite sonbobs
    sonnyboy sorate spyscape sunberry's sweetea sweetleaf sweetory swick2 tacoffee
    tartinery tazza teabydo teadora teaful tealicious teamakers teaporation teapsy teaus
    teazzi tekoá thayer thuma toastique tozzarella tsaocaa ucrew velocci vernissagecafe
    vineapple vitabewell walking.tea werkshop yedang 灵魂密室
    """.split()
)

# Not counted: ordinary words a caption uses without meaning the cafe.
ORDINARY = frozenset(
    """
    artisan banter bittersweet bluestockings butler cafecito canteen cascade charms coco
    coffeed commune creme crossbar cusp daytime demitasse dimes drip early elevenses
    featuring foreigner frame getaway griddle grounded harmony homecoming locals luscious
    mocha neighbors nook outro pairing parlay parliament peckish peddler planted plenty
    postcard pâté revive rice roast semicolon september sesame somewhere sounds stonefruit
    suited sunburst sunlight supercollider tawny toast verse verve villager viva weekends
    yardsale
    """.split()
)

# Not counted: a chain, on 3 or more ``cafes`` rows.
CHAIN = frozenset(
    """
    chahalo devocion dunkin dunkin' fiftylan heytea honeybrains i'milky kijitora konditori
    lavazza maman matchaful mcdonald's nespresso plantshed starbucks tbaar teapulse
    """.split()
)

# Not counted: generic, or shorter than 4 characters.
UNUSABLE = frozenset(
    """
    aon cafe café che coffee dae kyo n25 na rex 茶水站
    """.split()
)
# Not counted (task 399): brands, a person's or street name and a cooking term, which captions
# use without meaning the cafe ("paid with mastercard", "the maillard reaction").
BRANDS = frozenset("aritzia mastercard norman sunoco maillard".split())
NOT_COUNTED = ORDINARY | frozenset(MISSED) | CHAIN | UNUSABLE | BRANDS


def _unclassified(names: Iterable[str]) -> list[str]:
    return sorted(set(names) - COUNTED - NOT_COUNTED)


# --- criterion 1: the repro captions ------------------------------------------------------


@pytest.mark.parametrize("caption", REPRO)
def test_criterion_1_repro_captions_name_no_cafe(caption: str) -> None:
    assert search_signals(caption, search_names(ROWS)) == (False, True)


def test_criterion_1_repro_captions_name_no_cafe_through_a_stored_search(tmp_path: Path) -> None:
    runs = tmp_path / ".monid-runs"
    videos = [video(str(100 + i), f"h{i}", caption) for i, caption in enumerate(REPRO)]
    store_run(runs, "a", "cafe search", videos)
    seen = route().observations_from_runs(runs, ROWS)
    assert len(seen) == len(REPRO)
    assert [o.text for o in seen if o.names_cafe or not o.nyc_signal] == []


def test_criterion_1_repro_captions_score_naming_0_in_discover(tmp_path: Path) -> None:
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
        for i, caption in enumerate(REPRO)
    ]
    inputs = write_inputs(tmp_path / "in", [], cafes=ROWS, observations=observations)
    out = tmp_path / "out"
    argv = ["--documents", inputs["documents"], "--observations", inputs["observations"]]
    argv += ["--cafes", inputs["cafes"], "--out", out]
    assert mod("discover").main([str(a) for a in argv]) == 0
    sql = (out / "candidates.sql").read_text(encoding="utf-8")
    parts = json.loads(sql[sql.index('{"') : sql.index("}", sql.index('{"')) + 1])
    assert (parts["naming"], parts["nyc_focus"], parts["items_seen"]) == (0, 1, 3)


@pytest.mark.parametrize("word", MISSED)
@pytest.mark.parametrize(
    "caption", ["{} in nyc", "NYC {}!", "#{} nyc", "\u201c{}\u201d, brooklyn", "☕️{}🥐 new york"]
)
def test_criterion_1_missed_words_never_name_in_any_case_or_punctuation(
    word: str, caption: str
) -> None:
    for spelling in (word, word.upper(), word.title()):
        # The live rows spell them MILKCRATE, Kilogram, ...
        names = search_names([spelling, "Sipsteria"])
        assert search_signals(caption.format(spelling), names) == (False, True), spelling


@pytest.mark.parametrize(
    "caption",
    [  # short extracts of live documents, with nyc added
        "1. dark chocolate tart\n2. cheesecake\n3. Mille-feuille\n4. chocolate chip cookie nyc",
        "aromatic coffee that caters to discerning palates. nyc",
        "try Lady M (mille feuille cakes) nyc",
        "a dish that was sort of like a solid block of oatmeal nyc",
    ],
)
def test_criterion_1_live_uses_of_the_words_name_no_cafe(caption: str) -> None:
    assert search_signals(caption, search_names(ROWS)) == (False, True)


def test_criterion_1_a_distinctive_name_beside_a_missed_word_still_names() -> None:
    names = search_names(ROWS)
    for word in MISSED:
        assert search_signals(f"{word} at sipsteria, nyc", names) == (True, True), word


def test_criterion_1_multi_word_names_holding_a_missed_word_still_name() -> None:
    """Only the bare word is ordinary: the rule is about whole names, not substrings."""
    names = search_names(["Kilogram Coffee", "Two Palates", "Milkcrates"])
    for caption in ("kilogram coffee nyc", "two palates nyc", "milkcrates nyc"):
        assert search_signals(caption, names) == (True, True), caption
    assert search_signals("a kilogram for picky palates, nyc", names) == (False, True)


# --- criterion 2: every live single-word name is classified -------------------------------


def test_criterion_2_every_live_single_word_name_is_classified_once() -> None:
    assert len(SINGLE) == 315
    assert _unclassified(SINGLE) == []
    groups = [COUNTED, ORDINARY, frozenset(MISSED), CHAIN, UNUSABLE, BRANDS]
    assert sum(len(g) for g in groups) == len(frozenset().union(*groups)), "in two lists"
    assert sorted((COUNTED | NOT_COUNTED) - set(SINGLE)) == [], "no longer a live name"


def test_criterion_2_a_name_in_neither_list_is_reported() -> None:
    assert _unclassified([*SINGLE, "teaspoon"]) == ["teaspoon"]


def test_criterion_2_the_single_word_list_covers_the_rest_of_the_fixture() -> None:
    sampled = [n for n in LIVE_NAMES["chains"] if " " not in n]
    for key in ("ordinary_words_named_in_spec", "ordinary_words_live", "coined_single_words"):
        sampled += LIVE_NAMES[key]
    assert sorted(set(sampled) - set(SINGLE)) == []
    assert [n for n in SINGLE if len(n.split()) != 1 or n != n.strip().lower()] == []


def test_criterion_2_sweep_each_live_name_counts_exactly_as_listed() -> None:
    names = search_names(ROWS)
    counted = {n for n in SINGLE if search_signals(f"visited {n} in nyc", names)[0]}
    assert sorted(counted - COUNTED) == [], "names a cafe but must not"
    assert sorted(COUNTED - counted) == [], "no longer names a cafe"


def test_criterion_2_sweep_holds_for_upper_case_and_decomposed_accents() -> None:
    rows = [unicodedata.normalize("NFD", n.upper()) for n in ROWS]
    names = search_names(rows)
    counted = {
        n
        for n in SINGLE
        if search_signals(f"VISITED {unicodedata.normalize('NFD', n.upper())} IN NYC", names)[0]
    }
    assert sorted(counted ^ COUNTED) == []


# --- criterion 3: the looser rules outside search items are unchanged ---------------------


@pytest.mark.parametrize("word", MISSED)
def test_criterion_3_the_words_are_dropped_for_search_items_only(word: str) -> None:
    assert text_names_cafe(f"visited {word}", [word.title()])
    assert not text_has_nyc_signal(f"visited {word}")
    assert text_has_nyc_signal(f"visited {word} in soho")
