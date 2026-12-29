"""Candidate score and the text rules (pure).

``text_has_nyc_signal`` is the documents route's rule. Search items (captions from a keyword
or handle search) use the stricter ``search_names`` and ``search_signals``: a wrong promotion
is permanent, because ``content_creators`` rows are never deleted.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date

from pipeline.creators.candidates import Candidate
from pipeline.matching.neighborhoods import BOROUGH_ALIASES, NEIGHBORHOODS, normalize_hint

THRESHOLD = 0.5

# A cafe name that is just one of these says nothing about which cafe a post means.
GENERIC_NAMES = frozenset(
    {"cafe", "café", "coffee", "espresso", "bakery", "tea", "deli", "bar", "kitchen", "the"}
)
MIN_NAME_CHARS = 4  # without spaces
FRESH_DAYS = 180
STALE_DAYS = 730
CHAIN_ROWS = 3  # a name on this many ``cafes`` rows says nothing about which cafe

# Single-word cafe names that a caption uses as an ordinary word. A hand-kept list, picked
# from the single-word names of the live ``cafes`` table (2026-12-29): English, food and
# coffee words. It is not complete and needs extending as cafes arrive; a word that is not
# here still counts as a cafe name.
ORDINARY_WORDS = frozenset(
    """artisan banter bittersweet bluestockings butler cafecito canteen cascade charms coco
    coffeed commune creme crossbar cusp daytime demitasse dimes drip early elevenses
    featuring foreigner frame getaway griddle grounded harmony homecoming kilogram
    locals luscious milkcrate mille-feuille mocha neighbors nook oatmeals outro pairing
    palates parlay parliament peckish peddler planted plenty postcard pâté revive rice
    roast semicolon september sesame somewhere sounds stonefruit suited sunburst
    sunlight supercollider tawny toast verse verve villager viva weekends yardsale""".split()
)
# Area aliases that are also everyday words or places far from NYC. In a search item they
# are no NYC signal of their own; nyc, New York or a borough name beside them is one.
AMBIGUOUS_AREAS = frozenset(
    {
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
    }
)

_WORD = re.compile(r"\w+")
_APOSTROPHES = re.compile(r"['’`]")
# Every borough and neighbourhood name, padded so that only whole words match.
_AREAS = tuple(
    f" {normalize_hint(alias)} "
    for alias in (
        *(a for aliases in BOROUGH_ALIASES.values() for a in aliases),
        *(a for n in NEIGHBORHOODS for a in (n.name, *n.aliases)),
    )
)
_SEARCH_AREAS = tuple(a for a in _AREAS if a.strip() not in AMBIGUOUS_AREAS)


@dataclass(frozen=True)
class Score:
    score: float
    parts: dict[str, float]  # nyc_focus, naming, recency, items_seen


def _fold(text: str) -> str:
    """Case-insensitive form that keeps accents (composed, however the text was typed)."""
    return unicodedata.normalize("NFC", text).casefold()


def usable_names(cafe_names: Iterable[str]) -> list[str]:
    """Folded cafe names that can count as naming: not generic, not too short."""
    out = {_fold(name).strip() for name in cafe_names}
    return sorted(
        n for n in out if n not in GENERIC_NAMES and len("".join(n.split())) >= MIN_NAME_CHARS
    )


def names_any(text: str, names: Iterable[str]) -> bool:
    """Whether ``text`` holds one of ``names`` (from ``usable_names``) as a word or phrase."""
    folded = _fold(text)
    return any(
        name in folded and re.search(rf"(?<!\w){re.escape(name)}(?!\w)", folded) is not None
        for name in names
    )


def text_names_cafe(text: str, cafe_names: Iterable[str]) -> bool:
    return names_any(text, usable_names(cafe_names))


def _chain_key(name: str) -> str:
    """One key for spellings of one business: "Dunkin'" and "dunkin" are the same."""
    return " ".join(_APOSTROPHES.sub("", _fold(name)).split())


def search_names(cafe_names: Iterable[str]) -> list[str]:
    """``usable_names`` without chains and ordinary words.

    ``cafe_names`` holds one entry per ``cafes`` row: repeats are how a chain is recognised.
    """
    names = list(cafe_names)
    rows = Counter(_chain_key(n) for n in names)
    return [
        n
        for n in usable_names(names)
        if n not in ORDINARY_WORDS and rows[_chain_key(n)] < CHAIN_ROWS
    ]


def _has_signal(text: str, areas: tuple[str, ...]) -> bool:
    words = _WORD.findall(text.casefold())
    if any(w.startswith("nyc") or w.endswith("nyc") or "newyork" in w for w in words):
        return True
    padded = f" {normalize_hint(text)} "
    return " new york " in padded or any(area in padded for area in areas)


def text_has_nyc_signal(text: str) -> bool:
    """NYC, New York (hashtags included), a borough or a neighbourhood."""
    return _has_signal(text, _AREAS)


def search_signals(text: str, names: Iterable[str]) -> tuple[bool, bool]:
    """``(names_cafe, nyc_signal)`` of a search item; ``names`` from ``search_names``.

    An item names a cafe only when it also has an NYC signal of its own.
    """
    nyc = _has_signal(text, _SEARCH_AREAS)
    return nyc and names_any(text, names), nyc


def _recency(candidate: Candidate, today: date) -> float:
    dates = [i.posted_at.astimezone(UTC).date() for i in candidate.items if i.posted_at]
    if not dates:
        return 0.0
    age = (today - max(dates)).days
    return min(1.0, max(0.0, (STALE_DAYS - age) / (STALE_DAYS - FRESH_DAYS)))


def score(candidate: Candidate, today: date) -> Score:
    seen = candidate.items_seen
    nyc_focus = sum(i.nyc_signal for i in candidate.items) / seen
    naming = sum(i.names_cafe for i in candidate.items) / seen
    recency = _recency(candidate, today)
    return Score(
        score=round(0.4 * nyc_focus + 0.4 * naming + 0.2 * recency, 3),
        parts={"nyc_focus": nyc_focus, "naming": naming, "recency": recency, "items_seen": seen},
    )
