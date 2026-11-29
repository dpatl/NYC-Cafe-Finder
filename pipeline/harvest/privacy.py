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
  Multi-word full names are always replaced in any case; one-word names only when
  they look like handles (otherwise they are treated as name parts).
- Full names whose every word is a stopword ("Matcha", "Coffee Lover", "Laptop Cafes
  NYC") are not scrubbed at all, so they cannot erase cafe evidence. Accent-stripped
  forms (``Jose`` for ``José``) and the variants from ``username_variants`` match too:
  spaced (``Espresso Ed`` for ``Espresso_Ed``), CamelCase-split (``Max Power`` for
  ``MaxPower``) and separator-joined (``LatteLarry`` for ``latte-larry``), never a
  form whose every word is a stopword. Email addresses become ``[email]``.
- ``@/name`` is always a mention. ``@ name`` (a space after ``@``) is one when the
  word looks like a handle: lowercase letters, digits, ``_`` or ``.`` (and not a
  stopword, a common word or a time, so "seats @ the window" survives), or mixed
  case (``@ BeanBaron``). Capitalised words ("meet @ Devocion") are kept.
- Bare url-encoded ``to=%2Fu%2F<name>`` params become ``to=u/[user]``.
- Review name parts are matched in Title case (as written and capitalised), and UPPER case, never in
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
_REDDIT_MENTION = re.compile(r"(?<![\w/])(/?)u[ \t]?/[ \t]?[\w-]+", re.IGNORECASE)
_REDDIT_PROFILE_PATH = r"(?:https?://)?(?:[\w-]+\.)*reddit\.com/(?:u|user)(?:/|%2f)[\w-]+"
# A markdown link to a profile: the link text usually repeats the name.
_REDDIT_PROFILE_LINK = re.compile(
    r"\[[^\]]*\]\(\s*(?:" + _REDDIT_PROFILE_PATH + r"|/(?:u|user)/[\w-]+)[^)]*\)", re.IGNORECASE
)
_HOSTLESS_PROFILE = re.compile(r"(?<![\w.])/user/[\w-]+", re.IGNORECASE)
# Profile "subreddits" (r/u_<name>), with or without a reddit host; the rest of the
# url is dropped too, since its slug can repeat the name.
_PROFILE_SUB_URL = re.compile(
    r"(?:https?://)?(?:[\w-]+\.)*reddit\.com/r/u_[\w-]+(?:/[^\s)\]]*)?", re.IGNORECASE
)
_PROFILE_SUB = re.compile(r"(?<![\w/])/?r/u_[\w-]+(?:/[^\s)\]]*)?", re.IGNORECASE)
_MESSAGE_COMPOSE = re.compile(
    r"(?:(?:https?://)?(?:[\w-]+\.)*reddit\.com)?/message/compose/?\?(?:[^\s)\]]*&)?"
    r"to=(?:(?:/|%2f)?u(?:/|%2f))?[\w-]+[^\s)\]]*",
    re.IGNORECASE,
)
_BARE_TO = re.compile(r"(?<![\w%])(to=)(?:%2f|/)(?:u|user)(?:%2f|/)[\w-]+", re.IGNORECASE)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}")
_HANDLE = re.compile(r"(?<![\w.@])@([A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)")
_HANDLE_WORD = r"[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?"
_SLASH_HANDLE = re.compile(rf"(?<![\w.@])@[ \t]*/[ \t]*({_HANDLE_WORD})")
_SPACED_HANDLE = re.compile(rf"(?<![\w.@])@[ \t]+({_HANDLE_WORD})(?![\w@])")
_TIME = re.compile(r"\d{1,2}(?::\d{2})?(?:am|pm)?|\d+(?:st|nd|rd|th)", re.IGNORECASE)
# Words that follow "@ " in prose ("@ home", "@ my desk") and are not handles.
_AT_WORDS = frozenset(
    {
        "a", "an", "my", "our", "your", "his", "her", "their", "this", "that", "these",
        "those", "home", "noon", "midnight", "lunch", "brunch", "dinner", "breakfast",
        "school", "uni", "college", "office", "all", "least", "most", "once", "first",
        "last", "around", "about", "times", "corner", "counter",
    }
)  # fmt: skip
_CAMEL = re.compile(
    r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])"
)
_SEPARATORS = re.compile(r"[_.\-\s]+")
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
    """A digit, an underscore or mixed case inside a word (``CoffeeFan``): not prose.

    All-caps words (``NYC``) and Title-case words are ordinary.
    """
    if any(ch.isdigit() or ch == "_" for ch in name):
        return True
    for word in re.split(r"[^\w]+", name):
        rest = word[1:]
        if any(ch.isupper() for ch in rest) and any(ch.islower() for ch in rest):
            return True
    return False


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


def scrub_emails(text: str) -> str:
    """Email addresses replaced with ``[email]``."""
    return _EMAIL.sub("[email]", text)


def strip_accents(text: str) -> str:
    """``text`` without combining marks (``José`` -> ``Jose``)."""
    decomposed = unicodedata.normalize("NFKD", text)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return unicodedata.normalize("NFC", stripped)


def with_accent_variants(words: Iterable[str]) -> set[str]:
    """``words`` plus their accent-stripped forms."""
    return {v for w in words for v in (w, strip_accents(w))}


def all_stopwords(name: str) -> bool:
    """Every word of ``name`` is a stopword, and ``name`` does not look like a handle."""
    words = [w for w in _PART_SPLIT.split(name) if w]
    return bool(words) and not looks_like_handle(name) and all(is_stopword(w) for w in words)


def scrub_reddit_refs(text: str) -> str:
    """Reddit profile links and urls, ``r/u_<name>`` profile subreddits and ``u/<name>``
    mentions replaced with ``u/[user]``."""
    text = _MESSAGE_COMPOSE.sub(USER, text)
    text = _BARE_TO.sub(lambda m: m.group(1) + USER, text)
    text = _REDDIT_PROFILE_LINK.sub(USER, text)
    text = _PROFILE_SUB_URL.sub(USER, text)
    text = _PROFILE_SUB.sub(USER, text)
    text = _REDDIT_PROFILE.sub(USER, text)
    text = _HOSTLESS_PROFILE.sub(USER, text)
    return _REDDIT_MENTION.sub(lambda m: m.group(1) + USER, text)


def _spaced_mention(match: re.Match[str], kept: set[str]) -> str:
    """``@ word`` as ``@[user]`` when ``word`` looks like a handle, else unchanged."""
    word = match.group(1)
    lowered = word.lower()
    if lowered in kept or _TIME.fullmatch(word):
        return match.group(0)
    if looks_like_handle(word):
        return HANDLE
    if word == lowered and lowered not in STOPWORDS and lowered not in _AT_WORDS:
        return HANDLE
    return match.group(0)


def scrub_handles(text: str, keep: Iterable[str] = ()) -> str:
    """Every ``@handle``, ``@/handle`` and handle-like ``@ handle`` not in ``keep`` (any
    case) replaced with ``@[user]``."""
    kept = {k.lower().lstrip("@") for k in keep if k}
    text = _SLASH_HANDLE.sub(
        lambda m: m.group(0) if m.group(1).lower() in kept else HANDLE, text
    )
    text = _SPACED_HANDLE.sub(lambda m: _spaced_mention(m, kept), text)
    return _HANDLE.sub(lambda m: m.group(0) if m.group(1).lower() in kept else HANDLE, text)


def username_variants(name: str) -> set[str]:
    """``name`` and the forms a username is also written in: separator-spaced
    (``latte-larry`` -> ``latte larry``), CamelCase-split (``MaxPower99`` -> ``Max Power
    99``) and separator-joined (``latte.larry`` -> ``lattelarry``). Forms whose every
    word is a stopword (``Coffee Lover`` from ``CoffeeLover``) are left out, and so is
    the name itself when it is a stopword. Matching is case-insensitive."""
    name = name.strip()
    spaced = _SEPARATORS.sub(" ", name).strip()
    split = " ".join(_CAMEL.sub(" ", spaced).split())
    joined = spaced.replace(" ", "")
    return {
        f
        for f in (name, spaced, split, joined)
        if f and not is_stopword(f) and not (" " in f and all_stopwords(f))
    }


class UsernameScrubber:
    """Known usernames (any case, whole word) replaced, skipping stoplisted words."""

    def __init__(self, names: Iterable[str], placeholder: str = USER, min_chars: int = 3) -> None:
        usable = with_accent_variants(
            v
            for n in names
            if len(n) >= min_chars and not is_stopword(n)
            for v in username_variants(n)
        )
        self._placeholder = placeholder
        self._words = words_pattern(usable, re.IGNORECASE, edge=r"[\w-]")

    def __call__(self, text: str) -> str:
        return text if self._words is None else self._words.sub(self._placeholder, text)


ANONYMOUS_NAMES = frozenset(
    {
        "a google user", "google user", "anonymous", "anonymous user", "anon",
        "a tripadvisor user", "deleted user", "unknown", "unknown user", "guest",
    }
)  # fmt: skip


def _clean_name(name: str) -> str:
    """NFKC, apostrophes folded, the "· Local Guide" badge dropped; ``""`` if anonymous."""
    cleaned = normalize(name.split("\u00b7", 1)[0], "NFKC").strip()
    return "" if cleaned.lower() in ANONYMOUS_NAMES else cleaned


def _name_words(name: str) -> list[str]:
    return [w for w in _PART_SPLIT.split(name) if w.strip("'")]


def _canonical(name: str) -> str:
    """The name's words joined by spaces ("Jess 🌸" -> "Jess"); ``""`` with no letters."""
    words = _name_words(name)
    return " ".join(words) if any(ch.isalpha() for w in words for ch in w) else ""


def _protected(words: Iterable[str]) -> set[str]:
    """Lowercased words that must never be scrubbed, with possessive bases and
    accent-stripped forms ("Kim's Cafe" protects kim's, kim and cafe)."""
    out: set[str] = set()
    for phrase in words:
        for w in _name_words(normalize(phrase, "NFKC")):
            forms = {w, w.strip("'"), *(p for p in w.split("'") if p)}
            out |= {v.lower() for v in with_accent_variants(forms)}
    return out


class PersonNameScrubber:
    """Real names (reviewers, display names) replaced with ``[name]``.

    Multi-word full names, and one-word names that look like handles, match in any
    case. A one-word ordinary name ("Sunny", "Will") is treated like a name part, so
    "sunny window" and "will come back" survive. With ``parts``, each name part of at
    least ``MIN_PART_CHARS`` characters that is not a stopword matches as written (when
    that carries case), in Title case and UPPER case, and in any case right after a
    greeting. Without ``parts``, one-word ordinary names match as written and in UPPER
    case only. Words in ``protect`` (the reviewed place's own name) are never scrubbed,
    and anonymous placeholders ("A Google User") are not names.
    """

    def __init__(
        self, names: Sequence[str], parts: bool = True, protect: Iterable[str] = ()
    ) -> None:
        keep = _protected(protect)
        # Each name as written and as its words alone ("Sarah Lee 🍵" -> "Sarah Lee").
        named = [(_clean_name(x), _canonical(_clean_name(x))) for x in names]
        named = [
            (raw, canon)
            for raw, canon in named
            if len(canon) >= MIN_PART_CHARS and not all_stopwords(canon)
        ]
        cleaned = [canon for _, canon in named]
        full_pairs = [
            (raw, canon) for raw, canon in named if " " in canon or looks_like_handle(canon)
        ]
        full = [f for pair in full_pairs for f in pair if f]
        single = [
            canon
            for raw, canon in named
            if (raw, canon) not in full_pairs and canon.strip("'").lower() not in keep
        ]
        self._full = words_pattern(with_accent_variants(full), re.IGNORECASE)
        self._parts: re.Pattern[str] | None = None
        self._greeted: re.Pattern[str] | None = None
        if not parts:
            self._parts = words_pattern(
                {f for n in with_accent_variants(single) for f in (n, n.upper())}
            )
            return
        pieces: set[str] = set()
        for n in cleaned:
            for raw in _name_words(n):
                for p in {raw, *raw.split("'")}:
                    p = p.strip("'")
                    if len(p) >= MIN_PART_CHARS and not is_stopword(p):
                        pieces.add(p)
        pieces = {p for p in with_accent_variants(pieces) if p.lower() not in keep}
        forms = {
            f
            for p in pieces
            for f in (p[:1].upper() + p[1:], p[:1].upper() + p[1:].lower(), p.upper())
        }
        # As written, when that carries case information (deShawn, McDonald).
        forms |= {p for p in pieces if not p.islower()}
        self._parts = words_pattern(forms)
        if pieces:
            alternation = "|".join(re.escape(p) for p in sorted(pieces, key=lambda w: (-len(w), w)))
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

    Text is NFKC-normalised first (a fullwidth ``＠handle`` is a handle). The creator's
    own ``@handle`` is kept; every other ``@handle`` becomes
    ``@[user]``, other known handles (tagged users) written bare become ``[user]``,
    and known display names become ``[name]``: the creator's ``display_names`` as
    multi-word names in any case and one-word names as written and in UPPER case;
    tagged users' ``tagged_names`` also by their parts in Title and UPPER case, like
    reviewers ("Sarah Lee" scrubs "Sarah's fave"). Decorated names ("Jess 🌸") match
    by their words. A tag rendered as a multi-word display name ("@Sam Rivera") keeps
    only its first word after ``@``, so every word of a tagged name that directly
    follows ``@[user]`` is dropped too, in any case ("@[user] rivera" -> "@[user]").
    """

    def __init__(
        self,
        own_handle: str,
        display_names: Iterable[str],
        other_handles: Iterable[str],
        tagged_names: Iterable[str] = (),
    ) -> None:
        own = own_handle.lower().lstrip("@")
        others = [h.lstrip("@") for h in other_handles if h and h.lower().lstrip("@") != own]
        self._own = own
        self._handles = UsernameScrubber(others, placeholder="[user]")
        self._names = PersonNameScrubber([n for n in display_names if n], parts=False)
        tagged = [n for n in tagged_names if n]
        self._tagged = PersonNameScrubber(tagged, parts=True)
        self._after_tag = _after_tag_pattern(tagged)

    def __call__(self, text: str) -> str:
        text = scrub_handles(scrub_emails(normalize(text, "NFKC")), keep=[self._own])
        if self._after_tag is not None:
            text = self._after_tag.sub(HANDLE, text)
        return self._tagged(self._names(self._handles(text)))


def _after_tag_pattern(names: Iterable[str]) -> re.Pattern[str] | None:
    """``@[user]`` followed by one or more words of ``names`` (any case), or ``None``."""
    words = {
        v
        for n in names
        for w in _name_words(_canonical(_clean_name(n)))
        for v in with_accent_variants([w, w.strip("'")])
        if len(v) >= MIN_PART_CHARS
    }
    if not words:
        return None
    alternation = "|".join(re.escape(w) for w in sorted(words, key=lambda w: (-len(w), w)))
    return re.compile(
        rf"{re.escape(HANDLE)}(?:[ \t]+(?:{alternation})(?:'s)?(?!\w))+", re.IGNORECASE
    )
