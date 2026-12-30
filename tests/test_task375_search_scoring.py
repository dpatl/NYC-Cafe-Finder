"""Task 375, criterion P: tighter text rules for search items, documents route unchanged.

A wrong promotion is permanent (``content_creators`` rows are never deleted), so for search
items: (1) naming needs an NYC signal in the same item; (2) names on 3 or more ``cafes``
rows and single ordinary English words never count as naming; (3) ambiguous area aliases are
an NYC signal only next to nyc, new york or a borough name.

The rules are read through the two public ways a search item is scored:
``monid_route.observations_from_runs`` and the ``discover --observations`` CLI. Which
functions of ``pipeline/creators/score.py`` hold them is left to the implementer. Names are
a live sample (``tests/fixtures/task375``) with real row counts.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from tests.creators_support import DOCUMENTS, export_row, iso_days_ago, mod, write_inputs
from tests.monid_route_support import (
    CHAINS,
    COINED,
    LIVE_NAMES,
    LIVE_WORDS,
    SPEC_WORDS,
    TWO_ROWS,
    cafe_rows,
    route,
    store_run,
    video,
)

REPRO = [
    "Les meilleurs croissants de Paris, avec du toast",
    "Starbucks winter menu review in London Soho",
    "Early morning drip coffee in Chelsea, London",
    "Jamaica vlog: Blue Mountain coffee and toast",
    "weekends in corona del mar, mocha time",
]
AMBIGUOUS = [
    "les",
    "bk",
    "corona",
    "nomad",
    "jamaica",
    "chelsea",
    "soho",
    "midtown",
    "belmont",
    "montrose",
    "riverdale",
    "sunnyside",
    "parkside",
    "rockaway",
    "flushing",
    "the village",
    "lic",
    "ues",
]
# Task 399: area names that also exist far from NYC may lose their signal in a search item too.
TASK399_AREAS = [
    "chinatown",
    "little italy",
    "union square",
    "financial district",
    "st george",
    "st. george",
    "saint george",
    "harlem",
    "manhattan beach",
]
BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"]

Flags = list[tuple[bool, bool]]  # (names_cafe, nyc_signal) per caption


def _by_route(tmp_path: Path, captions: list[str], names: list[str]) -> Flags:
    """Flags from ``observations_from_runs`` over one stored search holding ``captions``."""
    runs = tmp_path / ".monid-runs"
    store_run(
        runs,
        "a",
        "cafe search",
        [video(str(10_000 + i), f"h{i}", c) for i, c in enumerate(captions)],
    )
    seen = {o.handle: o for o in route().observations_from_runs(runs, names)}
    assert len(seen) == len(captions)
    return [(seen[f"h{i}"].names_cafe, seen[f"h{i}"].nyc_signal) for i in range(len(captions))]


def _by_cli(tmp_path: Path, captions: list[str], names: list[str]) -> Flags:
    """Flags from ``discover --observations``: one candidate per caption, so its
    ``naming`` and ``nyc_focus`` parts are 0 or 1."""
    observations = [
        {
            "platform": "tiktok",
            "handle": f"h{i}",
            "display_name": None,
            "url": f"https://www.tiktok.com/@h{i}/video/{i}",
            "text": caption,
            "posted_at": iso_days_ago(5),
            "source": "monid_search",
        }
        for i, caption in enumerate(captions)
    ]
    inputs = write_inputs(tmp_path / "in", [], cafes=names, observations=observations)
    out = tmp_path / "out"
    argv = ["--documents", inputs["documents"], "--observations", inputs["observations"]]
    argv += ["--cafes", inputs["cafes"], "--out", out]
    assert mod("discover").main([str(a) for a in argv]) == 0
    sql = (out / "candidates.sql").read_text(encoding="utf-8")
    flags: Flags = []
    for i in range(len(captions)):
        row = re.search(rf"\('tiktok', 'h{i}',[^{{]*(\{{[^}}]*\}})", sql)
        assert row, f"no candidate h{i}"
        parts = json.loads(row.group(1))
        flags.append((parts["naming"] > 0, parts["nyc_focus"] > 0))
    return flags


WAYS = pytest.mark.parametrize("flags", [_by_route, _by_cli], ids=["runs", "discover"])


@WAYS
def test_criterion_p_repro_captions_name_no_cafe_and_have_no_nyc_signal(
    tmp_path: Path, flags: Any
) -> None:
    got = dict(zip(REPRO, flags(tmp_path, REPRO, cafe_rows()), strict=True))
    assert got == dict.fromkeys(REPRO, (False, False))


@WAYS
def test_criterion_p_naming_needs_an_nyc_signal_in_the_same_item(
    tmp_path: Path, flags: Any
) -> None:
    captions = [
        "sipsteria is my favourite",  # a real name, nowhere stated
        "sipsteria is my favourite in nyc",
        "nyc coffee crawl",  # the signal is in another item
        "sipsteria, chelsea",  # an ambiguous area is no signal
        "sipsteria, chelsea, manhattan",
        "sipsteria in greenpoint",  # an unambiguous neighbourhood is enough
    ]
    assert flags(tmp_path, captions, cafe_rows()) == [
        (False, False),
        (True, True),
        (False, True),
        (False, False),
        (True, True),
        (True, True),
    ]


@WAYS
def test_criterion_p_live_chain_names_never_name(tmp_path: Path, flags: Any) -> None:
    captions = [f"trying {name} in nyc" for name in CHAINS]
    captions += [f"trying {name.upper()} in nyc" for name in CHAINS]
    got = flags(tmp_path, captions, cafe_rows())
    assert [c for c, f in zip(captions, got, strict=True) if f != (False, True)] == []


@WAYS
def test_criterion_p_three_rows_is_a_chain_and_two_are_not(tmp_path: Path, flags: Any) -> None:
    names = ["Zorvane Coffee"] * 2 + ["Quillmere Tea"] * 3
    names += ["Brindlo House", "BRINDLO HOUSE", " brindlo house "]  # one name, three rows
    captions = ["zorvane coffee nyc", "quillmere tea nyc", "brindlo house nyc"]
    assert flags(tmp_path, captions, names) == [(True, True), (False, True), (False, True)]


@WAYS
def test_criterion_p_ordinary_english_words_never_name(tmp_path: Path, flags: Any) -> None:
    words = [*SPEC_WORDS, *LIVE_WORDS]
    captions = [f"{w} in nyc" for w in words] + [f"{w.upper()}! nyc" for w in words]
    names = [n for w in words for n in (w, w.title())]  # two rows each: not chains
    got = flags(tmp_path, captions, names)
    assert [c for c, f in zip(captions, got, strict=True) if f != (False, True)] == []


@WAYS
def test_criterion_p_distinctive_names_still_name(tmp_path: Path, flags: Any) -> None:
    """The rules must not switch naming off: coined single words and multi-word names on
    one or two rows still count, also next to a chain or an ordinary word."""
    captions = [f"visited {name} in nyc" for name in [*COINED, *TWO_ROWS]]
    captions += ["better than starbucks: sipsteria, early toast, nyc"]
    got = flags(tmp_path, captions, cafe_rows())
    assert [c for c, f in zip(captions, got, strict=True) if f != (True, True)] == []


@WAYS
def test_criterion_p_ambiguous_areas_alone_are_no_nyc_signal(tmp_path: Path, flags: Any) -> None:
    captions = [f"great coffee in {a}" for a in AMBIGUOUS]
    captions += [f"great coffee in {a.upper()}!" for a in AMBIGUOUS]
    captions += [f"#{a.replace(' ', '')} coffee" for a in AMBIGUOUS]
    captions += ["from soho to chelsea, then midtown", "", "   ", "\u200b", "☕️🥐"]
    got = flags(tmp_path, captions, [])
    assert [c for c, f in zip(captions, got, strict=True) if f[1]] == []


@WAYS
def test_criterion_p_ambiguous_areas_count_next_to_nyc_or_a_borough(
    tmp_path: Path, flags: Any
) -> None:
    places = ["nyc", "NYC", "#nyccafe", "New York", "#newyork", *BOROUGHS]
    captions = [f"coffee in {a}, {p}" for a in AMBIGUOUS for p in places]
    got = flags(tmp_path, captions, [])
    assert [c for c, f in zip(captions, got, strict=True) if not f[1]] == []


@WAYS
def test_criterion_p_unambiguous_signals_still_count(tmp_path: Path, flags: Any) -> None:
    captions = [
        "greenpoint matcha",
        "west village cafe",
        "Williamsburg!",
        "long island city",
        "best of nyc",
        "NEW YORK",
        *BOROUGHS,
    ]
    got = flags(tmp_path, captions, [])
    assert [c for c, f in zip(captions, got, strict=True) if not f[1]] == []


def test_criterion_p_sweep_live_bodies_as_search_items(tmp_path: Path) -> None:
    """The 193 live TikTok and Instagram bodies read as search captions: naming always comes
    with an NYC signal and a name that may count, and the rules only ever remove a signal."""
    bodies = [str(d["body"]) for d in DOCUMENTS]
    flags = _by_route(tmp_path, bodies, cafe_rows())
    may_count = [*TWO_ROWS, *COINED]
    loose = _documents_nyc(linked=False)
    assert any(nyc for _, nyc in flags)
    for body, (names, nyc), before in zip(bodies, flags, loose, strict=True):
        if names:
            assert nyc, body
            assert any(name in body.casefold() for name in may_count), body
        assert before or not nyc, body
        if before and not nyc:
            assert any(
                re.search(rf"\b{re.escape(a)}\b", body.casefold())
                for a in [*AMBIGUOUS, *TASK399_AREAS]
            ), body


# --- the documents route is unchanged ---------------------------------------------------


def _documents_nyc(*, linked: bool) -> list[bool]:
    rows = [{**export_row(d), "has_active_cafe_mention": linked} for d in DOCUMENTS]
    found = mod("documents_route").observations_from_documents(rows)
    return [o.nyc_signal for o in found]


def test_criterion_p_documents_route_signals_are_unchanged_on_live_rows() -> None:
    """The ids without an NYC signal were recorded on main before this task."""
    signals = _documents_nyc(linked=False)
    without = [d["id"] for d, nyc in zip(DOCUMENTS, signals, strict=True) if not nyc]
    assert without == LIVE_NAMES["documents_without_nyc_signal"]
    assert all(_documents_nyc(linked=True))


@pytest.mark.parametrize("area", AMBIGUOUS)
def test_criterion_p_documents_route_keeps_ambiguous_areas_as_a_signal(area: str) -> None:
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


def test_criterion_p_documents_route_naming_still_comes_from_the_cafe_link() -> None:
    row = {
        "account_handle": "someone",
        "source_name": "tiktok",
        "url": "https://www.tiktok.com/@someone/video/1",
        "published_at": None,
        "body": "starbucks toast in london",
        "has_active_cafe_mention": True,
    }
    (seen,) = mod("documents_route").observations_from_documents([row])
    assert (seen.names_cafe, seen.nyc_signal) == (True, True)
