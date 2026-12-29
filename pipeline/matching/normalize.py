"""Name and address normalisers used to compare places from different sources."""

from __future__ import annotations

import re
import unicodedata

_APOSTROPHES = re.compile(r"['’`]")
_NON_ALNUM = re.compile(r"[^0-9a-z]+")
# Name separators: anything non-alphanumeric except a "." between two digits, so a
# decimal ("18.5") stays one ordered token; the dot in "No.2" still separates.
_NAME_SEPARATORS = re.compile(r"(?:[^0-9a-z.]|(?<![0-9])\.|\.(?![0-9]))+")
_NUMBER_TOKEN = re.compile(r"[0-9]+(?:\.[0-9]+)*")
_HOUSE_NUMBER = re.compile(r"^(\d+(?:-\d+)?[a-z]?)\s+(.*)$")
_ORDINAL = re.compile(r"^(\d+)(?:st|nd|rd|th)$")
_STORE_NUMBER = re.compile(r"#\s*\d+")
_PARENTHESISED = re.compile(r"\([^)]*(?:\)|$)")

STOP_PHRASES: tuple[tuple[str, ...], ...] = (("coffee", "shop"),)
STOP_TOKENS: frozenset[str] = frozenset(
    {"cafe", "caffe", "coffee", "the", "inc", "llc", "nyc", "co"}
)

STREET_WORDS: dict[str, str] = {
    "east": "e",
    "west": "w",
    "north": "n",
    "south": "s",
    "street": "st",
    "str": "st",
    "avenue": "ave",
    "av": "ave",
    "road": "rd",
    "boulevard": "blvd",
    "place": "pl",
    "drive": "dr",
    "lane": "ln",
    "parkway": "pkwy",
    "terrace": "ter",
    "square": "sq",
    "plaza": "plz",
    "first": "1",
    "second": "2",
    "third": "3",
    "fourth": "4",
    "fifth": "5",
    "sixth": "6",
    "seventh": "7",
    "eighth": "8",
    "ninth": "9",
    "tenth": "10",
    "eleventh": "11",
    "twelfth": "12",
}
# Whole-street aliases, matched on already-canonicalised tokens.
STREET_ALIASES: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (("ave", "of", "the", "americas"), ("6", "ave")),
    (("ave", "of", "americas"), ("6", "ave")),
)
_DIRECTIONS = frozenset({"e", "w", "n", "s"})
# Cardinal number words a name may spell either way ("Five Flies", "5 Flies"). Ordinal
# words stay as they are ("Ninth Street Espresso").
NUMBER_WORDS: dict[str, str] = {
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
    "eleven": "11",
    "twelve": "12",
}
# Street types a bare street hint ends in ("Coney Island Ave", "125th St"), canonical.
_STREET_ENDINGS = frozenset({"st", "ave", "rd", "blvd", "pl", "dr", "ln", "pkwy", "ter"})
# Streets named by one word, with no street type. A direction before one is part of the
# name: West Broadway and East Broadway are other streets than Broadway.
ONE_WORD_STREETS: frozenset[str] = frozenset({"broadway", "bowery"})


def _fold(s: str) -> str:
    """Casefold ``s`` and strip accents (``Abraço Café`` -> ``abraco cafe``)."""
    decomposed = unicodedata.normalize("NFKD", s.casefold())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _tokens(s: str) -> list[str]:
    """Folded alphanumeric tokens of ``s``; apostrophes vanish, ``&`` becomes ``and``.

    A decimal ("18.5") is one token.
    """
    text = _APOSTROPHES.sub("", _fold(s)).replace("&", " and ")
    return _NAME_SEPARATORS.sub(" ", text).split()


def _drop_stop_words(tokens: list[str]) -> list[str]:
    out: list[str] = []
    i = 0
    while i < len(tokens):
        phrase = next(
            (p for p in STOP_PHRASES if tuple(tokens[i : i + len(p)]) == p),
            None,
        )
        if phrase is not None:
            i += len(phrase)
            continue
        if tokens[i] not in STOP_TOKENS:
            out.append(tokens[i])
        i += 1
    return out


def normalize_name(s: str) -> str:
    """Return a comparable form of a cafe name.

    Casefolds, folds accents, turns ``&`` into ``and``, removes punctuation, drops stop
    tokens (``cafe``, ``caffe``, ``coffee``, ``coffee shop``, ``the``, ``inc``, ``llc``,
    ``nyc``, ``co``) and collapses spaces; cardinal number words up to twelve become
    digits (``Five Flies`` is ``5 flies``, ``Cafe One`` is ``1``). A decimal stays one
    token (``18.5 GRAM`` is ``18.5 gram``, not ``18 5 gram``). Store numbers
    (``#49550``) and parenthesised parts (``(Grand Central)``) are removed first. When
    only stop tokens remain, the casefolded name (punctuation removed) is returned
    instead, so a real name is never empty.
    """
    tokens = _tokens(_PARENTHESISED.sub(" ", _STORE_NUMBER.sub(" ", s)))
    tokens = [NUMBER_WORDS.get(t, t) for t in tokens]
    kept = _drop_stop_words(tokens)
    if kept:
        return " ".join(kept)
    if tokens:
        return " ".join(tokens)
    return " ".join(s.casefold().split())


def leading_stop_words(s: str) -> str:
    """The stop words ``s`` opens with, which ``normalize_name`` drops ("cafe", "the").

    Empty when ``s`` opens with a distinctive word. All of them for a generic name.
    """
    tokens = _tokens(_PARENTHESISED.sub(" ", _STORE_NUMBER.sub(" ", s)))
    end = 0
    while end < len(tokens) and not _drop_stop_words(tokens[: end + 1]):
        end += 1
    return " ".join(tokens[:end])


def is_generic_name(s: str) -> bool:
    """True when every token of ``s`` is a stop token ("Coffee", "The Cafe", "Coffee #12").

    Such a name says nothing about which cafe is meant; ``normalize_name`` falls back to
    the bare words for it.
    """
    tokens = _tokens(_PARENTHESISED.sub(" ", _STORE_NUMBER.sub(" ", s)))
    return not _drop_stop_words(tokens)


def _street_token(token: str) -> str:
    ordinal = _ORDINAL.match(token)
    if ordinal:
        return ordinal.group(1)
    return STREET_WORDS.get(token, token)


def _apply_aliases(tokens: list[str]) -> list[str]:
    out: list[str] = []
    i = 0
    while i < len(tokens):
        for alias, replacement in STREET_ALIASES:
            if tuple(tokens[i : i + len(alias)]) == alias:
                out.extend(replacement)
                i += len(alias)
                break
        else:
            out.append(tokens[i])
            i += 1
    return out


def street_key(address: str | None) -> str | None:
    """Return ``"<house number> <normalised street>"`` for ``address``, else None.

    Only the part before the first comma or ``@`` is used. A leading ``St`` in the
    street name is Saint (``60 St Nicholas Ave`` equals ``60 Saint Nicholas Avenue``).
    Directions, street types and ordinals (also spelled out: ``Fifth``) are
    canonicalised (``65 East 4th Street`` and ``65 E 4 St`` both give ``65 e 4 st``);
    ``Avenue of the Americas`` is ``6 ave`` and ``Plaza`` is ``plz``.
    None when there is no leading house number or no street after it.
    """
    if address is None:
        return None
    first = _APOSTROPHES.sub("", _fold(re.split(r"[,@]", address, maxsplit=1)[0]))
    text = re.sub(r"[^0-9a-z\-]+", " ", first).strip()
    parts = _HOUSE_NUMBER.match(text)
    if parts is None:
        return None
    street = [_street_token(t) for t in _NON_ALNUM.sub(" ", parts.group(2)).split()]
    if not street:
        return None
    street = _apply_aliases(street)
    lead = next((i for i, t in enumerate(street) if t not in _DIRECTIONS), None)
    if lead is not None and lead < len(street) - 1 and street[lead] in {"st", "saint"}:
        street[lead] = "saint"
    return " ".join([parts.group(1), *street])


def street_name(text: str | None) -> str | None:
    """The canonical street a bare street hint names, without a house number.

    ``"Coney Island Ave"`` and ``"1061 CONEY ISLAND AVENUE"`` both give
    ``"coney island ave"``; ``"125th St"``, ``"W 125th Street"`` and a bare ordinal
    (``"125th"``, as in "Plowshare (125th)") give ``"125 st"``. Direction words are
    dropped, so the hint and an address on either side of Fifth Avenue compare equal.
    One-word streets (``ONE_WORD_STREETS``: ``"Broadway"``, ``"Bowery"``) keep a
    leading direction (``"w broadway"`` is West Broadway), and lettered avenues read as
    ``"ave n"``. A leading ``on`` is skipped ("on Broadway"). An intersection
    ("47th St & 8th Ave", "8th Ave and W 47th St") is None: it names no one street.
    Only the part before the first comma or ``@`` is read. None when the text names
    no street this way.
    """
    if text is None:
        return None
    first = _APOSTROPHES.sub("", _fold(re.split(r"[,@]", text, maxsplit=1)[0]))
    if "&" in first:
        return None  # an intersection ("47th St & 8th Ave") names no one street
    raw = _NON_ALNUM.sub(" ", first).split()
    if "and" in raw:
        return None
    if raw and raw[0] == "on":
        raw = raw[1:]  # "on Broadway"
    if raw and re.fullmatch(r"\d+(?:-\d+)?[a-z]?", raw[0]) and len(raw) > 1:
        raw = raw[1:]  # a house number
    if len(raw) == 1 and _ORDINAL.match(raw[0]):
        raw = [raw[0], "st"]
    street = _apply_aliases([_street_token(t) for t in raw])
    if len(street) == 2 and street[0] == "ave" and re.fullmatch(r"[a-z]", street[1]):
        return " ".join(street)  # a lettered avenue: Avenue N is not Avenue M
    named = [t for t in street if t not in _DIRECTIONS]
    if len(named) == 1 and named[0] in ONE_WORD_STREETS:
        return " ".join(street)
    street = named
    if len(street) < 2 or street[-1] not in _STREET_ENDINGS:
        return None
    if street[0] in {"st", "saint"} and len(street) > 2:
        street[0] = "saint"
    return " ".join(street)


def numbered_street(street: str | None) -> int | None:
    """The number of a numbered street (``"125 st"`` -> 125), else None."""
    if street is None:
        return None
    parts = street.split()
    if len(parts) == 2 and parts[1] == "st" and parts[0].isdigit():
        return int(parts[0])
    return None


def number_tokens(normalized: str) -> frozenset[str]:
    """The number tokens of a ``normalize_name`` result, a decimal kept whole
    (``"12 chairs"`` -> {"12"}, ``"18.5 gram"`` -> {"18.5"})."""
    return frozenset(t for t in normalized.split() if _NUMBER_TOKEN.fullmatch(t))


def numbers_differ(a: str, b: str) -> bool:
    """True when both ``normalize_name`` results carry numbers and they differ.

    Number words are digits after ``normalize_name``, so "Twelve Chairs" and "2 Chairs"
    differ here although their fuzzy scores are high; "Two Chairs" and "2 Chairs" do
    not. A number against no number ("Brooklyn Standard 2" / "Brooklyn Standard") is
    left to the subset rules. Callers cap such pairs below their accept thresholds.
    """
    x, y = number_tokens(a), number_tokens(b)
    return bool(x) and bool(y) and x != y
