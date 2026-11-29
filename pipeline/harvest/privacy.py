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
- An account named without its ``@`` ("Paipaiwellness is a great account", "x's
  account", "x account on tiktok") becomes ``@[user]`` (``scrub_account_names``);
  before a bare "on tiktok/instagram/ig" only a handle-shaped token counts (a digit,
  ``_``, ``.`` or an internal capital), or a lowercase one after a cue ("follow x on
  tiktok", "check out x on ig", "x is on tiktok"), so "Devocion is a great spot",
  "croissants on tiktok" and "they post hours on ig" survive.
- Known cafe names (``keep_names``, e.g. from a ``cafes`` export) are never taken for
  usernames: "meet @ devocion", "@ bluestone lane", "devocion on ig" and a bare
  "Devocion" when a tag's handle is ``devocion`` all survive.
- Review name parts are matched in Title case (as written and capitalised), and UPPER case, never in
  lower case (so "I will come back" survives a reviewer called Will), except right
  after a greeting ("thanks sarah"), where a name is almost certainly meant.
"""

from __future__ import annotations

import functools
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
        "last", "around", "about", "times", "corner", "counter", "every", "checkout",
        "weekends", "weekdays",
    }
)  # fmt: skip
_PLATFORM = r"(?:tik[ \t]?tok|insta(?:gram)?|ig)"
_ACCOUNT_ADJ = (
    r"(?:great|good|nice|cool|fun|fave|favorite|favourite|solid|amazing|awesome|lovely|"
    r"helpful|useful|wonderful|fantastic|excellent|neat|cute|super|really|very|fab|top|"
    r"underrated|legit|reliable|new|small|local|nyc|food|coffee|cafe|café)"
)
_ACCOUNT_TOKEN = r"(?<![\w@./\['’])([A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)"
_ACCOUNT_STRONG = re.compile(
    _ACCOUNT_TOKEN + r"(?="
    rf"\s+is\s+(?:a|an|my|the)\s+(?:{_ACCOUNT_ADJ}[ \t]+){{0,3}}(?:account|page)\b"
    r"|['’]s[ \t]+(?:account|page)\b"
    rf"|[ \t]+(?:account|page)[ \t]+on[ \t]+{_PLATFORM}\b)",
    re.IGNORECASE,
)
_ACCOUNT_ON = re.compile(_ACCOUNT_TOKEN + rf"(?=[ \t]+on[ \t]+{_PLATFORM}\b)", re.IGNORECASE)
# "follow x on tiktok", "check out x on ig", "x is on instagram": a cue that the
# lowercase word before the platform names an account.
_ACCOUNT_CUED = re.compile(
    r"(?<!\w)((?:follow(?:ing|ed|s)?|check(?:ing)?[ \t]+out|checkout|look[ \t]+up|"
    r"search(?:[ \t]+for)?|find)[ \t]+)"
    + _ACCOUNT_TOKEN
    + rf"(?=[ \t]+on[ \t]+{_PLATFORM}\b)"
    + "|"
    + _ACCOUNT_TOKEN.replace("([", "(?P<is>[", 1)
    + rf"(?=[ \t]+is[ \t]+on[ \t]+{_PLATFORM}\b)",
    re.IGNORECASE,
)
# Prose words that come before "on tiktok" without naming an account.
_PROSE_BEFORE_ON = frozenset(
    {
        "it", "this", "that", "them", "me", "us", "him", "her", "one", "ones", "posted",
        "post", "posts", "saw", "seen", "found", "video", "videos", "reel", "reels",
        "viral", "famous", "popular", "trending", "also", "too", "there", "live", "went",
        "featured", "out", "up", "account", "accounts", "page", "pages", "is", "was",
        "are", "were", "be", "been", "people", "everyone", "someone", "somebody",
        "creator", "creators", "influencer", "influencers", "content", "stuff", "things",
        "spots", "lot", "lots", "else", "all", "anything", "something", "nothing",
        "follow", "followed", "following", "check", "search", "searched", "looked",
        "look", "watch", "watched", "share", "shared", "now", "rn", "today", "recently",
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


# Words that name a kind of venue, not a person ("Salt Bread NYC", "Frame Cafe").
VENUE_WORDS = frozenset(
    {
        "cafe", "café", "cafes", "coffee", "bakery", "bakeshop", "bread", "tea", "bar",
        "nyc", "house", "kitchen", "roasters", "roastery", "roasting", "espresso",
        "matcha", "bagel", "bagels", "deli", "pizza", "pizzeria", "market", "shop",
        "studio", "club", "restaurant", "eatery", "bistro", "grill", "diner", "brunch",
        "patisserie", "pâtisserie", "boulangerie", "dessert", "desserts", "donuts",
        "doughnuts", "bao", "noodle", "noodles", "ramen", "sushi", "taco", "tacos",
        "burger", "burgers", "dog", "dogs", "chaat", "hotpot", "dumpling", "dumplings",
        "lounge", "garden", "social", "supply", "company", "collective", "official",
        "soho", "ktown", "brooklyn", "manhattan", "queens", "bronx", "williamsburg",
    }
)  # fmt: skip
_KEEP_TRIM = frozenset({"the", "co", "nyc", "cafe", "café", "coffee", "roasters", "bakery", "tea"})


def keep_name_forms(names: Iterable[str]) -> frozenset[str]:
    """Lowercase forms of known cafe names to keep: spaced ("blue bottle coffee"),
    joined ("bluebottlecoffee"), and both again without a leading "the" or trailing
    venue words ("blue bottle", "bluebottle"), plus accent-stripped forms."""
    out: set[str] = set()
    for name in names:
        lowered = normalize(name, "NFKC").lower().replace("'", "")
        words = [w for w in re.split(r"[\W_]+", lowered) if w]
        trimmed = list(words)
        while trimmed and trimmed[0] == "the":
            trimmed = trimmed[1:]
        while len(trimmed) > 1 and trimmed[-1] in _KEEP_TRIM:
            trimmed = trimmed[:-1]
        for ws in (words, trimmed):
            if ws and len("".join(ws)) >= 3:
                out |= {" ".join(ws), "".join(ws)}
    return frozenset(with_accent_variants(out))


@functools.lru_cache(maxsize=8)
def _keep_matcher(names: frozenset[str]) -> re.Pattern[str] | None:
    """One pattern for every form of ``names`` (cached: the same set is used per run)."""
    forms = keep_name_forms(names)
    if not forms:
        return None
    ordered = sorted(forms, key=lambda f: (-len(f), f))
    alternation = "|".join(r"[\s_.-]+".join(re.escape(w) for w in f.split(" ")) for f in ordered)
    return re.compile(rf"(?<!\w)(?:{alternation})(?!\w)", re.IGNORECASE)


def _keep_spans(text: str, keep_names: Iterable[str]) -> list[tuple[int, int]]:
    """Spans of ``text`` that are known cafe names."""
    matcher = _keep_matcher(frozenset(keep_names))
    return [] if matcher is None else [m.span() for m in matcher.finditer(text)]


def _inside(span: tuple[int, int], spans: Sequence[tuple[int, int]]) -> bool:
    return any(a <= span[0] and span[1] <= b for a, b in spans)


def _spaced_mention(
    match: re.Match[str], kept: set[str], spans: Sequence[tuple[int, int]] = ()
) -> str:
    """``@ word`` as ``@[user]`` when ``word`` looks like a handle, else unchanged."""
    word = match.group(1)
    lowered = word.lower()
    if lowered in kept or _TIME.fullmatch(word) or _inside(match.span(1), spans):
        return match.group(0)
    if looks_like_handle(word):
        return HANDLE
    if word == lowered and lowered not in STOPWORDS and lowered not in _AT_WORDS:
        return HANDLE
    return match.group(0)


def scrub_handles(text: str, keep: Iterable[str] = (), keep_names: Iterable[str] = ()) -> str:
    """Every ``@handle``, ``@/handle`` and handle-like ``@ handle`` not in ``keep`` (any
    case) replaced with ``@[user]``; ``@ <known cafe name>`` (``keep_names``) survives."""
    kept = {k.lower().lstrip("@") for k in keep if k}
    text = _SLASH_HANDLE.sub(lambda m: m.group(0) if m.group(1).lower() in kept else HANDLE, text)
    spans = _keep_spans(text, keep_names)
    text = _SPACED_HANDLE.sub(lambda m: _spaced_mention(m, kept, spans), text)
    return _HANDLE.sub(lambda m: m.group(0) if m.group(1).lower() in kept else HANDLE, text)


def _not_prose(word: str) -> bool:
    lowered = word.lower()
    return not (
        lowered in STOPWORDS
        or lowered in _AT_WORDS
        or lowered in _PROSE_BEFORE_ON
        or _TIME.fullmatch(word)
        or word.isdigit()
    )


def scrub_account_names(text: str, keep: Iterable[str] = (), keep_names: Iterable[str] = ()) -> str:
    """Social accounts named without ``@`` replaced with ``@[user]``: the single word
    before "is a great account", "'s account" or "account on tiktok"; a handle-shaped word
    before "on tiktok/instagram/ig"; and a lowercase word there after a cue ("follow x",
    "check out x", "x is on"). Handles in ``keep`` and known cafe
    names (``keep_names``) survive."""
    kept = {k.lower().lstrip("@") for k in keep if k}
    names = frozenset(keep_names)

    def allowed(m: re.Match[str], spans: Sequence[tuple[int, int]]) -> bool:
        word = m.group(1)
        return word.lower() not in kept and _not_prose(word) and not _inside(m.span(1), spans)

    def strong(m: re.Match[str], spans: Sequence[tuple[int, int]]) -> str:
        return HANDLE if allowed(m, spans) else m.group(0)

    def ok(word: str, span: tuple[int, int], spans: Sequence[tuple[int, int]]) -> bool:
        return word.lower() not in kept and _not_prose(word) and not _inside(span, spans)

    def cued(m: re.Match[str], spans: Sequence[tuple[int, int]]) -> str:
        group: int | str = 2 if m.group(2) is not None else "is"
        word, span = m.group(group), m.span(group)
        lowercase_or_handle = word.islower() or _handle_shaped(word)
        if not (lowercase_or_handle and ok(word, span, spans)):
            return m.group(0)
        return (m.group(1) or "") + HANDLE

    def weak(m: re.Match[str], spans: Sequence[tuple[int, int]]) -> str:
        word = m.group(1)
        return HANDLE if _handle_shaped(word) and ok(word, m.span(1), spans) else word

    spans = _keep_spans(text, names)
    text = _ACCOUNT_STRONG.sub(lambda m: strong(m, spans), text)
    spans = _keep_spans(text, names)
    text = _ACCOUNT_CUED.sub(lambda m: cued(m, spans), text)
    spans = _keep_spans(text, names)
    return _ACCOUNT_ON.sub(lambda m: weak(m, spans), text)


def _handle_shaped(word: str) -> bool:
    """A digit, ``_``, an inner ``.`` or an internal capital: not an ordinary word."""
    return looks_like_handle(word) or "." in word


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

    def __init__(
        self,
        names: Iterable[str],
        placeholder: str = USER,
        min_chars: int = 3,
        keep_names: Iterable[str] = (),
    ) -> None:
        self._keep = frozenset(keep_names)
        usable = with_accent_variants(
            v
            for n in names
            if len(n) >= min_chars and not is_stopword(n)
            for v in username_variants(n)
        )
        self._placeholder = placeholder
        self._words = words_pattern(usable, re.IGNORECASE, edge=r"[\w-]")

    def __call__(self, text: str) -> str:
        if self._words is None:
            return text
        spans = _keep_spans(text, self._keep)
        return self._words.sub(
            lambda m: m.group(0) if _inside(m.span(), spans) else self._placeholder, text
        )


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

    Creators tag the venue's own account, so a tagged name (``tagged_names`` or a
    ``tag_display_names`` entry) is scrubbed by its parts and elsewhere in the text
    only when it looks like a person (``looks_like_person``: no venue word or trailing
    "Co", no word on a 📍 line of ``context``, not a known cafe name, not only
    stopwords; judged by its leading name words, so "Priya Shah | Coffee" scrubs "Priya
    Shah"). Every tagged name, and the
    ``tag_display_names`` that TikTok ``text_extra`` offsets point at, is still dropped
    whole after ``@`` ("@Salt Bread NYC" -> "@[user]") while "📍 Salt Bread Ko"
    survives. Known cafe names (``keep_names``) are never taken for usernames.
    """

    def __init__(
        self,
        own_handle: str,
        display_names: Iterable[str],
        other_handles: Iterable[str],
        tagged_names: Iterable[str] = (),
        *,
        tag_display_names: Iterable[str] = (),
        context: str = "",
        keep_names: Iterable[str] = (),
    ) -> None:
        own = own_handle.lower().lstrip("@")
        others = [h.lstrip("@") for h in other_handles if h and h.lower().lstrip("@") != own]
        self._own = own
        self._keep = frozenset(keep_names)
        self._handles = UsernameScrubber(others, placeholder="[user]", keep_names=self._keep)
        self._names = PersonNameScrubber([n for n in display_names if n], parts=False)
        tagged = [n for n in tagged_names if n]
        pinned = pinned_words(context)
        forms = keep_name_forms(self._keep)
        shown = [n for n in tag_display_names if n]
        persons = [
            leading_name(n) for n in (*tagged, *shown) if looks_like_person(n, pinned, forms)
        ]
        self._tagged = PersonNameScrubber(persons, parts=True)
        every_tag = [*tagged, *shown]
        self._after_tag = _after_tag_pattern(every_tag)
        self._full_tag = _full_tag_pattern(every_tag)

    def __call__(self, text: str) -> str:
        text = scrub_emails(normalize(text, "NFKC"))
        if self._full_tag is not None:
            text = self._full_tag.sub(HANDLE, text)
        text = scrub_handles(text, keep=[self._own], keep_names=self._keep)
        text = scrub_account_names(text, keep=[self._own], keep_names=self._keep)
        if self._after_tag is not None:
            text = self._after_tag.sub(HANDLE, text)
        return self._tagged(self._names(self._handles(text)))


_PIN = "\U0001f4cd"


def pinned_words(text: str) -> frozenset[str]:
    """Lowercase words on the 📍 (location) lines of ``text``: the venue being shown."""
    lines = normalize(text, "NFKC").splitlines()
    return frozenset(
        w.lower() for line in lines if _PIN in line for w in _name_words(line.replace(_PIN, " "))
    )


_NAME_CHARS = frozenset(" '-.")


def leading_name(name: str) -> str:
    """The leading name words of a decorated display name, cut at the first separator,
    emoji or symbol ("Priya Shah | Coffee" -> "Priya Shah", "Maya ✨" -> "Maya")."""
    cleaned = _clean_name(name)
    cleaned = re.split(r"[ \t]+[-–—][ \t]+", cleaned, maxsplit=1)[0]
    for i, ch in enumerate(cleaned):
        if not (ch.isalpha() or ch in _NAME_CHARS or unicodedata.category(ch).startswith("M")):
            cleaned = cleaned[:i]
            break
    return _canonical(cleaned)


def looks_like_person(
    name: str, pinned: Iterable[str] = (), keep_forms: Iterable[str] = ()
) -> bool:
    """``name`` is taken for a person unless its leading name words (``leading_name``)
    show a venue: a venue word or a trailing "Co", a word on a 📍 line (``pinned``), a
    known cafe name (``keep_forms``), or only stopwords. Words after a separator ("Priya
    Shah | Coffee") do not count."""
    lead = leading_name(name)
    words = _name_words(lead)
    if not words or all_stopwords(lead):
        return False
    pinned_set, keep = {w.lower() for w in pinned}, set(keep_forms)
    lowered = [w.lower() for w in words]
    if " ".join(lowered) in keep or "".join(lowered) in keep:
        return False
    if lowered[-1] == "co" and len(lowered) > 1:
        return False
    return not any(w in VENUE_WORDS or w in pinned_set for w in lowered)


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
        rf"{re.escape(HANDLE)}(?:{_TAG_GAP}(?:{alternation})(?:'s)?(?!\w))+", re.IGNORECASE
    )


_TAG_GAP = r"[ \t]+(?:[&+|·-][ \t]+)?"


def _full_tag_pattern(names: Iterable[str]) -> re.Pattern[str] | None:
    """A whole tagged display name written after ``@`` ("@Bread & Butter NYC"), any
    case and spacing, or ``None``."""
    forms: set[str] = set()
    for n in names:
        cleaned = normalize(_clean_name(n), "NFKC").strip()
        forms |= {f for f in (cleaned, _canonical(cleaned)) if len(f) >= MIN_PART_CHARS}
    forms = with_accent_variants(forms)
    if not forms:
        return None
    alternation = "|".join(
        re.sub(r"(?:\\ )+", r"\\s+", re.escape(f))
        for f in sorted(forms, key=lambda w: (-len(w), w))
    )
    return re.compile(rf"(?<![\w.@])@[ \t]*(?:{alternation})(?!\w)", re.IGNORECASE)
