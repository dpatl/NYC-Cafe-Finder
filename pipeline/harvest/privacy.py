"""Shared privacy scrubbing for the harvest converters (pure; no network).

Policy (task 32, final privacy round):

- Text is normalised before matching: Unicode NFC (NFKC for Reddit, so fullwidth
  ``ｕ/name`` is caught), curly apostrophes folded to ``'``, and for Reddit the
  markdown backslash escapes (``\\_``, ``\\-``, ``\\/`` ...) removed.
- Reddit profile urls (``reddit.com/user/<name>``, ``/u/<name>``, ``user%2F<name>``,
  any subdomain) and ``u/<name>`` mentions are always replaced with ``u/[user]``.
- ``@handle`` mentions become ``@[user]``, except handles passed as ``keep`` (a TikTok
  or Instagram creator's own handle).
- Known names are replaced as whole words. Bare words that are also criteria or
  common words (``STOPWORDS``: coffee, wifi, may, great, ...) are skipped, unless the
  name is clearly a handle (contains a digit, an underscore or an internal capital).
  Full multi-word names are always replaced.
- Review name parts are matched as written in Title case and UPPER case, never in
  lower case (so "I will come back" survives a reviewer called Will), except right
  after a greeting ("thanks sarah"), where a name is almost certainly meant.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Sequence

STOPWORDS = frozenset(
    {
        # criteria and cafe vocabulary
        "coffee", "cafe", "café", "cafes", "wifi", "wi-fi", "outlet", "outlets", "latte",
        "lattes", "matcha", "espresso", "tea", "chai", "cortado", "mocha", "bagel", "bagels",
        "nyc", "laptop", "laptops", "quiet", "loud", "noise", "work", "study", "seating",
        "seat", "seats", "table", "tables", "window", "power", "plug", "plugs", "late",
        "open", "cozy", "bright", "roomy", "space", "spot", "place", "shop", "bar",
        "brew", "roast", "bean", "beans", "local", "guide", "brooklyn", "manhattan",
        "queens", "bronx",
        # months and days
        "january", "february", "march", "april", "may", "june", "july", "august",
        "september", "october", "november", "december", "monday", "tuesday",
        "wednesday", "thursday", "friday", "saturday", "sunday",
        # common words
        "the", "and", "for", "with", "you", "here", "great", "best", "good", "nice",
        "love", "lover", "lovers", "fan", "fans", "guy", "girl", "king", "queen", "fast",
        "free", "new", "big", "little", "happy", "sweet", "cool", "hot", "cold",
        "morning", "night", "day", "city", "food", "life", "time",
    }
)  # fmt: skip

_APOSTROPHES = str.maketrans({"’": "'", "‘": "'", "ʼ": "'", "′": "'"})
_MD_ESCAPE = re.compile(r"\\([\\`*_{}\[\]()#+\-.!/~|<>])")
_REDDIT_PROFILE = re.compile(
    r"(?:https?://)?(?:[\w-]+\.)*reddit\.com/(?:u|user)(?:/|%2f)[\w-]+", re.IGNORECASE
)
_REDDIT_MENTION = re.compile(r"(?<![\w/])(/?)u/[ \t]?[\w-]+", re.IGNORECASE)
_HANDLE = re.compile(r"(?<![\w.@])@([A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)")
_GREETING = r"(?:thanks|thank you|thx|hi|hey|hello|dear|cheers)"
_PART_SPLIT = re.compile(r"[^\w']+")
MIN_PART_CHARS = 2
USER = "u/[user]"
HANDLE = "@[user]"
NAME = "[name]"


def normalize(text: str, form: str = "NFC") -> str:
    """Unicode-normalised ``text`` with curly apostrophes folded to ``'``."""
    norm = unicodedata.normalize("NFKC" if form == "NFKC" else "NFC", text)
    return norm.translate(_APOSTROPHES)


def unescape_markdown(text: str) -> str:
    """``text`` without markdown backslash escapes (``coffee\\_fan`` -> ``coffee_fan``)."""
    return _MD_ESCAPE.sub(r"\1", text)


def looks_like_handle(name: str) -> bool:
    """A digit, an underscore or an internal capital: not an ordinary word."""
    return any(ch.isdigit() or ch == "_" for ch in name) or any(ch.isupper() for ch in name[1:])


def is_stopword(name: str) -> bool:
    """``name`` is a stoplisted ordinary word and does not look like a handle."""
    return name.lower() in STOPWORDS and not looks_like_handle(name)


def words_pattern(
    words: Iterable[str], flags: int = 0, edge: str = r"\w"
) -> re.Pattern[str] | None:
    """One alternation of ``words`` (longest first) as whole words, or ``None``."""
    unique = sorted({w for w in words if w}, key=lambda w: (-len(w), w))
    if not unique:
        return None
    alternation = "|".join(re.escape(w) for w in unique)
    return re.compile(rf"(?<!{edge})(?:{alternation})(?!{edge})", flags)


def scrub_reddit_refs(text: str) -> str:
    """Reddit profile urls and ``u/<name>`` mentions replaced with ``u/[user]``."""
    text = _REDDIT_PROFILE.sub(USER, text)
    return _REDDIT_MENTION.sub(lambda m: m.group(1) + USER, text)


def scrub_handles(text: str, keep: Iterable[str] = ()) -> str:
    """Every ``@handle`` not in ``keep`` (any case) replaced with ``@[user]``."""
    kept = {k.lower().lstrip("@") for k in keep if k}
    return _HANDLE.sub(lambda m: m.group(0) if m.group(1).lower() in kept else HANDLE, text)


class UsernameScrubber:
    """Known usernames (any case, whole word) replaced, skipping stoplisted words."""

    def __init__(self, names: Iterable[str], placeholder: str = USER, min_chars: int = 3) -> None:
        usable = [n for n in names if len(n) >= min_chars and not is_stopword(n)]
        self._placeholder = placeholder
        self._words = words_pattern(usable, re.IGNORECASE, edge=r"[\w-]")
        # In url slugs words are joined by underscores.
        self._slug = words_pattern(usable, re.IGNORECASE, edge="[A-Za-z0-9]")

    def __call__(self, text: str) -> str:
        return text if self._words is None else self._words.sub(self._placeholder, text)

    def slug(self, url: str) -> str:
        """``url`` with the names in its slug replaced by ``user``."""
        return url if self._slug is None else self._slug.sub("user", url)


def _clean_name(name: str) -> str:
    # "Hannah B · Local Guide": the badge after the dot is not part of the name.
    return normalize(name.split("·", 1)[0]).strip()


class PersonNameScrubber:
    """Real names (reviewers, display names) replaced with ``[name]``.

    Full names match in any case. With ``parts``, each name part of at least
    ``MIN_PART_CHARS`` characters that is not a stopword also matches as written in
    Title case and UPPER case, and in any case right after a greeting.
    """

    def __init__(self, names: Sequence[str], parts: bool = True) -> None:
        full = [n for n in (_clean_name(x) for x in names) if len(n) >= MIN_PART_CHARS]
        self._full = words_pattern(full, re.IGNORECASE)
        self._parts: re.Pattern[str] | None = None
        self._greeted: re.Pattern[str] | None = None
        if parts:
            pieces: set[str] = set()
            for n in full:
                for raw in _PART_SPLIT.split(n):
                    for p in {raw, *raw.split("'")}:
                        p = p.strip("'")
                        if len(p) >= MIN_PART_CHARS and not is_stopword(p):
                            pieces.add(p)
            forms = {f for p in pieces for f in (p[:1].upper() + p[1:], p.upper())}
            self._parts = words_pattern(forms)
            if pieces:
                alternation = "|".join(
                    re.escape(p) for p in sorted(pieces, key=lambda w: (-len(w), w))
                )
                self._greeted = re.compile(
                    rf"(?<!\w)({_GREETING},?\s+)(?:{alternation})(?!\w)", re.IGNORECASE
                )

    def __call__(self, text: str) -> str:
        text = normalize(text)
        if self._full is not None:
            text = self._full.sub(NAME, text)
        if self._greeted is not None:
            text = self._greeted.sub(lambda m: m.group(1) + NAME, text)
        if self._parts is not None:
            text = self._parts.sub(NAME, text)
        return text


class SocialScrubber:
    """Caption, transcript and alt-text scrubbing for a TikTok or Instagram post.

    The creator's own ``@handle`` is kept; every other ``@handle`` becomes
    ``@[user]``, other known handles (tagged users) written bare become ``[user]``,
    and known display names (the creator's and tagged users') become ``[name]`` as
    full names in any case.
    """

    def __init__(
        self, own_handle: str, display_names: Iterable[str], other_handles: Iterable[str]
    ) -> None:
        own = own_handle.lower().lstrip("@")
        others = [h.lstrip("@") for h in other_handles if h and h.lower().lstrip("@") != own]
        self._own = own
        self._handles = UsernameScrubber(others, placeholder="[user]")
        self._names = PersonNameScrubber([n for n in display_names if n], parts=False)

    def __call__(self, text: str) -> str:
        text = scrub_handles(normalize(text), keep=[self._own])
        return self._names(self._handles(text))
