"""Candidate score and the two text rules used for search items (pure)."""

from __future__ import annotations

import re
import unicodedata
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

_WORD = re.compile(r"\w+")
# Every borough and neighbourhood name, padded so that only whole words match.
_AREAS = tuple(
    f" {normalize_hint(alias)} "
    for alias in (
        *(a for aliases in BOROUGH_ALIASES.values() for a in aliases),
        *(a for n in NEIGHBORHOODS for a in (n.name, *n.aliases)),
    )
)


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


def text_has_nyc_signal(text: str) -> bool:
    """NYC, New York (hashtags included), a borough or a neighbourhood."""
    words = _WORD.findall(text.casefold())
    if any(w.startswith("nyc") or w.endswith("nyc") or "newyork" in w for w in words):
        return True
    padded = f" {normalize_hint(text)} "
    return " new york " in padded or any(area in padded for area in _AREAS)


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
