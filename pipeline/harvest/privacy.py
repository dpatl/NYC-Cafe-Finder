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
- ``@/name`` is always a mention. In TikTok and Instagram text only
  (``SocialScrubber``), ``@ name`` (a space after ``@``) is one too when the word
  looks like a handle: lowercase letters, digits, ``_`` or ``.`` (and not a stopword,
  a common word, a time or an NYC place, so "seats @ the window" survives), or mixed
  case (``@ BeanBaron``). Capitalised words ("meet @ Devocion") are kept. Reddit,
  blog and review prose ("studying @ think coffee") is left alone.
- Bare url-encoded ``to=%2Fu%2F<name>`` params become ``to=u/[user]``.
- Social profile and post urls in Reddit text (``scrub_social_urls``: TikTok,
  Instagram, X/Twitter, YouTube, Linktree, Facebook, Threads, ``<name>.substack.com``)
  become their bare domain; other sites, Google Maps and reddit.com links are kept.
- An account named without its ``@`` becomes ``@[user]`` (``scrub_account_names``):
  any word before "is a/an/my/the ... account/page" ("Paipaiwellness is a great
  account"), and a handle-shaped word (a digit, ``_``, ``.`` or an internal capital)
  before "'s account/page", "account on tiktok" or "on tiktok/instagram/ig", so
  "Devocion is a great spot", "Cafe Grumpy's account", "follow devocion on ig" and
  "croissants on tiktok" survive.
- Known cafe names (``keep_names``, e.g. from a ``cafes`` export) protect the
  "@ name" and account-name rules: a token where a known cafe name starts ("@
  bluestone lane") or ends ("devocion is a great account") is kept. They exempt a
  tagged identifier only through ``kept_identifiers`` (task 64): a handle whose
  normalised form, or a full name of two or more words, equals a cafe name of two or
  more words keeps just that identifier; a payload business flag with a non-person
  category keeps the whole account. Kept identifiers go to ``SocialScrubber`` as
  ``kept_handles`` / ``kept_names``; a person's name always wins over them. Every
  other tagged account, author and creator name is scrubbed as before.
- Private-use characters are stripped from social text and names (task 64).
- Review name parts are matched in Title case (as written and capitalised), and UPPER case, never in
  lower case (so "I will come back" survives a reviewer called Will), except right
  after a greeting ("thanks sarah"), where a name is almost certainly meant.
"""

from __future__ import annotations

import functools
import re
import unicodedata
from collections.abc import Iterable, Mapping, Sequence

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
_ACCOUNT_IS = re.compile(
    _ACCOUNT_TOKEN
    + rf"(?=\s+is\s+(?:a|an|my|the)\s+(?:{_ACCOUNT_ADJ}[ \t]+){{0,3}}(?:account|page)\b)",
    re.IGNORECASE,
)
_ACCOUNT_POSS = re.compile(
    _ACCOUNT_TOKEN
    + r"(?=['’]s[ \t]+(?:account|page)\b"
    + rf"|[ \t]+(?:account|page)[ \t]+on[ \t]+{_PLATFORM}\b)",
    re.IGNORECASE,
)
_ACCOUNT_ON = re.compile(_ACCOUNT_TOKEN + rf"(?=[ \t]+on[ \t]+{_PLATFORM}\b)", re.IGNORECASE)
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
        "menu", "hours", "info", "schedule", "pricing", "reviews", "photos", "updates",
        "reservations", "along", "more",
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
# A placeholder glued to the rest of a handle ("@[user].nyc", "@cafe.[name]",
# "joe_[name]"): a sign that scrubbing replaced only part of an identifier. After a
# "." a placeholder is partial only inside an ``@`` handle, since "lounge.[name] is a
# sweetheart" is a whole placeholder after a sentence stop (doc 222); after "_" it
# always is. Python ``re`` and Postgres ARE accept the same text; factory/CODEBASE.md
# documents the SQL check with it.
PARTIAL_PLACEHOLDER = (
    r"\[(?:user|name)\][._][A-Za-z0-9]"
    r"|@[A-Za-z0-9_.]*[A-Za-z0-9][._]\[(?:user|name)\]"
    r"|[A-Za-z0-9]_@?\[(?:user|name)\]"
)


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


_URL_PATH = r"/[^\s)>\"'<]*[^\s)>\"'<.,;:!?]"
_URL_START = r"(?:https?://|(?<![\w.@/-]))"
_SOCIAL_HOSTS: tuple[tuple[str, str, str], ...] = (
    # (host pattern, path pattern, bare domain written instead)
    (r"(?:www\.|m\.|vm\.|vt\.)?tiktok\.com", _URL_PATH, "tiktok.com"),
    (r"(?:www\.|m\.)?instagram\.com", _URL_PATH, "instagram.com"),
    (r"(?:www\.|mobile\.)?x\.com", _URL_PATH, "x.com"),
    (r"(?:www\.|mobile\.)?twitter\.com", _URL_PATH, "twitter.com"),
    (r"(?:www\.|m\.|music\.)?youtube\.com", _URL_PATH, "youtube.com"),
    (r"youtu\.be", _URL_PATH, "youtu.be"),
    (r"(?:www\.)?linktr\.ee", _URL_PATH, "linktr.ee"),
    (r"(?:www\.|m\.|web\.)?(?:facebook|fb)\.com", _URL_PATH, "facebook.com"),
    (r"(?:www\.)?threads\.(?:net|com)", _URL_PATH, "threads.net"),
    (r"[\w-]+\.substack\.com", rf"(?:{_URL_PATH})?/?", "substack.com"),
)
_SOCIAL_URLS: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(rf"{_URL_START}{host}{path}", re.IGNORECASE), bare)
    for host, path, bare in _SOCIAL_HOSTS
)


def scrub_social_urls(text: str) -> str:
    """Personal profile and post urls reduced to their bare domain (task 37).

    TikTok, Instagram, X/Twitter, YouTube (``youtube.com/...`` and ``youtu.be/...``),
    Linktree, Facebook and Threads urls with a path, and any ``<name>.substack.com``
    url, become ``tiktok.com``, ``instagram.com`` ... so neither the account nor a post
    id survives. Other sites (a cafe's own site, a publication, Google Maps) and
    reddit.com links are kept; ``scrub_reddit_refs`` handles Reddit profiles."""
    for pattern, bare in _SOCIAL_URLS:
        text = pattern.sub(bare, text)
    return text


_KEEP_TRIM = frozenset({"the", "co", "nyc", "cafe", "café", "coffee", "roasters", "bakery", "tea"})


def keep_name_forms(names: Iterable[str]) -> frozenset[str]:
    """Lowercase forms of known cafe names to keep: spaced ("blue bottle coffee"),
    joined ("bluebottlecoffee"), and both again without a leading "the" or trailing
    venue words ("blue bottle", "bluebottle"), plus accent-stripped forms, each with
    and without apostrophes ("ralph's coffee", "ralphs coffee")."""
    out: set[str] = set()
    for name in names:
        lowered = normalize(name, "NFKC").lower()
        for text in (lowered.replace("'", ""), lowered):
            words = [w.strip("'") for w in re.split(r"[^\w']+|_", text) if w.strip("'")]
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


def _name_words_lower(text: str) -> list[str]:
    return [w.strip("'") for w in re.split(r"[^\w']+|_", text) if w.strip("'")]


@functools.lru_cache(maxsize=8)
def _cafe_account_forms(names: frozenset[str]) -> frozenset[str]:
    """Spaced and joined ``keep_name_forms`` of every cafe name of two or more words,
    keeping only forms that still have two or more words (so "Devocion Coffee" never
    yields "devocion")."""
    out: set[str] = set()
    for name in names:
        if len(_name_words_lower(normalize(name, "NFKC").lower())) < 2:
            continue
        for form in keep_name_forms([name]):
            if " " in form:
                out |= {form, form.replace(" ", "")}
    return frozenset(out)


def _spaced_and_joined(words: Sequence[str]) -> set[str]:
    return {" ".join(words), "".join(words)} if words else set()


_PRIVATE_USE = re.compile("[\ue000-\uf8ff\U000f0000-\U000ffffd\U00100000-\U0010fffd]")
_ZWJ = "\u200d"


def _emoji_side(char: str) -> bool:
    """A character an emoji ZWJ sequence joins: a symbol, a skin tone or VS16."""
    return unicodedata.category(char) in ("So", "Sk") or char == "\ufe0f"


def strip_private_use(text: str) -> str:
    """``text`` without hidden characters (task 64): private-use characters (BMP and
    planes 15 and 16) and format characters (category Cf: zero-width space, soft hyphen,
    word joiner, BOM, bidi controls ...), so a hidden character inside a name
    ("Ja\\u200bne", "jane\\ue000roe") cannot split it. A zero-width joiner between two
    emoji ("👩\\u200d💻") is kept so emoji sequences stay readable."""
    text = _PRIVATE_USE.sub("", text)
    if not any(unicodedata.category(c) == "Cf" for c in text):
        return text
    out: list[str] = []
    for i, char in enumerate(text):
        if unicodedata.category(char) != "Cf":
            out.append(char)
        elif char == _ZWJ and out and i + 1 < len(text):
            if _emoji_side(out[-1]) and _emoji_side(text[i + 1]):
                out.append(char)
    return "".join(out)


def name_is_cafe(name: str, keep_names: Iterable[str]) -> bool:
    """The whole ``name`` ("Café Grumpy") equals a known cafe name of two or more words,
    spaced or joined word by word, accent-stripped, any case, with or without
    apostrophes. A one-word name never matches (not even a joined form: "Malou" is not
    "Ma Lou")."""
    forms = _cafe_account_forms(frozenset(keep_names))
    lowered = normalize(strip_private_use(name), "NFKC").lower()
    candidates: set[str] = set()
    for text in (lowered, lowered.replace("'", "")):
        words = _name_words_lower(text)
        if len(words) >= 2:
            candidates |= _spaced_and_joined(words)
    return bool(forms & with_accent_variants(candidates))


def _handle_words(handle: str) -> list[str]:
    """A handle's words: ``@`` (or a hashtag's ``#``, task 67) dropped, camelCase split,
    ``.``/``_``/``-`` as spaces."""
    raw = normalize(strip_private_use(handle), "NFKC").strip().lstrip("@#")
    return _SEPARATORS.sub(" ", _CAMEL.sub(" ", raw)).lower().split()


def handle_is_cafe(handle: str, keep_names: Iterable[str]) -> bool:
    """The whole handle or hashtag, normalised (``@`` or ``#``, dots and underscores
    dropped, camelCase split, a trailing ``nyc`` allowed), equals a known cafe name of
    two or more words. A separator-free handle may equal a joined form
    ("caffeparadiso")."""
    forms = _cafe_account_forms(frozenset(keep_names))
    words = _handle_words(handle)
    candidates = _spaced_and_joined(words)
    if len(words) > 1 and words[-1] == "nyc":
        candidates |= _spaced_and_joined(words[:-1])
    joined = "".join(words)
    if joined.endswith("nyc") and len(joined) > 3:
        candidates.add(joined[:-3])
    return bool(forms & with_accent_variants(candidates))


PERSON_CATEGORIES = frozenset(
    {
        "personal blog", "digital creator", "public figure", "blogger",
        "creators & celebrities", "creator", "video creator", "content creator",
        "influencer", "artist", "photographer", "writer", "author", "musician",
        "musician/band", "model", "actor", "athlete", "comedian", "gamer",
        "journalist", "personal", "person", "entrepreneur", "chef", "coach",
        "fitness trainer", "fitness model", "dancer", "makeup artist", "hair stylist",
        "just for fun", "politician", "teacher", "doctor", "real estate agent",
        "producer", "dj", "designer",
    }
)  # fmt: skip
_CATEGORY_KEYS = ("business_category_name", "category", "category_name")


def _category(value: object) -> str:
    """A category folded for comparison: NFKC, casefolded, ``_``/``-`` as spaces."""
    if not isinstance(value, str):
        return ""
    folded = normalize(value, "NFKC").casefold().replace("_", " ").replace("-", " ")
    return " ".join(folded.split())


def is_person_category(category: str) -> bool:
    """A folded category that names a person (``PERSON_CATEGORIES``, or any
    "... blogger" / "... creator")."""
    return category in PERSON_CATEGORIES or category.endswith((" blogger", " creator"))


def is_business_account(user: Mapping[str, object]) -> bool:
    """The payload flags ``user`` as a business: ``is_business_account`` /
    ``is_business`` true, a ``business_category_name``, or ``is_verified`` with a
    category; and it has a non-empty category, none of ``business_category_name``,
    ``category`` or ``category_name`` being a person category. ``is_verified`` alone,
    or a flag with no category, is not enough."""
    categories = [c for c in (_category(user.get(k)) for k in _CATEGORY_KEYS) if c]
    if not categories or any(is_person_category(c) for c in categories):
        return False
    return (
        user.get("is_business_account") is True
        or user.get("is_business") is True
        or bool(_category(user.get("business_category_name")))
        or user.get("is_verified") is True
    )


def kept_identifiers(
    handles: Iterable[str],
    names: Iterable[str],
    keep_names: Iterable[str],
    payload: Mapping[str, object] | None = None,
) -> tuple[list[str], list[str]]:
    """The handles and names of one tagged account to keep (task 64). A flagged business
    keeps all of them. Otherwise only an identifier that itself matches is kept: a
    handle whose normalised form is a ``keep_names`` cafe of two or more words, a full
    name that is one."""
    hs = [h for h in (strip_private_use(x).strip() for x in handles) if h]
    ns = [n for n in (strip_private_use(x).strip() for x in names) if n]
    if payload is not None and is_business_account(payload):
        return hs, ns
    cafes = frozenset(keep_names)
    if not _cafe_account_forms(cafes):
        return [], []
    return [h for h in hs if handle_is_cafe(h, cafes)], [n for n in ns if name_is_cafe(n, cafes)]


def person_words(names: Iterable[str]) -> frozenset[str]:
    """Lowercase, accent-stripped words of people's names (at least two characters, not
    stopwords, which names are never scrubbed by: "nyc" in "Laptop Cafes NYC")."""
    out: set[str] = set()
    for name in names:
        for w in _name_words(_canonical(_clean_name(strip_private_use(name)))):
            out |= {v.lower() for v in with_accent_variants([w, w.strip("'")])}
    return frozenset(w for w in out if len(w) >= MIN_PART_CHARS and w not in STOPWORDS)


# Kept identifiers are masked with one BMP private-use character each while scrubbing;
# input private-use characters are stripped first, so a mask is never ambiguous.
_MASK_BASE = 0xE000
_MASK_LIMIT = 0xF8FF - _MASK_BASE + 1
_MASK_RANGE = re.compile("[\ue000-\uf8ff]")
# The end of a whole handle or name: not followed by a letter or digit, nor by one
# separator and a letter or digit ("@cafe" is not a prefix of "@cafe.nyc").
HANDLE_END = r"(?![^\W_]|[._][^\W_])"


def _kept_pattern(accounts: Iterable[str]) -> re.Pattern[str] | None:
    """Every kept handle or name, with an optional ``@``, as a whole token."""
    forms: set[str] = set()
    for account in accounts:
        cleaned = normalize(account, "NFKC").strip().lstrip("@").strip()
        if len(cleaned) >= MIN_PART_CHARS:
            forms |= with_accent_variants([cleaned])
    if not forms:
        return None
    alternation = "|".join(
        re.sub(r"(?:\\ )+", r"\\s+", re.escape(f))
        for f in sorted(forms, key=lambda w: (-len(w), w))
    )
    return re.compile(rf"(?<![\w.@])@?(?:{alternation}){HANDLE_END}", re.IGNORECASE)


def _keep_spans(text: str, keep_names: Iterable[str]) -> list[tuple[int, int]]:
    """Spans of ``text`` that are known cafe names."""
    matcher = _keep_matcher(frozenset(keep_names))
    return [] if matcher is None else [m.span() for m in matcher.finditer(text)]


def _starts(span: tuple[int, int], spans: Sequence[tuple[int, int]]) -> bool:
    """A known cafe name starts at ``span`` ("@ bluestone lane": the name after "@ ")."""
    return any(a == span[0] and span[1] <= b for a, b in spans)


def _ends(span: tuple[int, int], spans: Sequence[tuple[int, int]]) -> bool:
    """A known cafe name ends at ``span`` ("bluestone lane on tiktok")."""
    return any(b == span[1] and a <= span[0] for a, b in spans)


_LANDMARKS = (
    "union square", "union sq", "bryant park", "grand central", "les", "ues", "uws",
    "fidi", "midtown", "central park", "washington square", "madison square",
    "times square", "penn station", "hudson yards", "the bronx", "staten island",
)  # fmt: skip


@functools.lru_cache(maxsize=1)
def _place_matcher() -> re.Pattern[str]:
    """NYC neighbourhoods (with aliases), boroughs and landmarks, any case."""
    from pipeline.matching.neighborhoods import BOROUGH_ALIASES, NEIGHBORHOODS, normalize_hint

    names = {normalize_hint(a) for n in NEIGHBORHOODS for a in (n.name, *n.aliases)}
    names |= {normalize_hint(a) for aliases in BOROUGH_ALIASES.values() for a in aliases}
    names |= {normalize_hint(b) for b in BOROUGH_ALIASES}
    names |= {normalize_hint(a) for a in _LANDMARKS}
    ordered = sorted((n for n in names if n), key=lambda n: (-len(n), n))
    alternation = "|".join(r"[ \t]+".join(re.escape(w) for w in n.split(" ")) for n in ordered)
    return re.compile(rf"(?:{alternation})(?![\w'])", re.IGNORECASE)


def is_nyc_place_at(text: str, pos: int) -> bool:
    """An NYC neighbourhood, borough or landmark is written at ``text[pos:]``."""
    return _place_matcher().match(text, pos) is not None


def _spaced_mention(
    match: re.Match[str], kept: set[str], spans: Sequence[tuple[int, int]] = ()
) -> str:
    """``@ word`` as ``@[user]`` when ``word`` looks like a handle, else unchanged."""
    word = match.group(1)
    lowered = word.lower()
    if lowered in kept or _TIME.fullmatch(word) or _starts(match.span(1), spans):
        return match.group(0)
    if is_nyc_place_at(match.string, match.start(1)):
        return match.group(0)
    if looks_like_handle(word):
        return HANDLE
    if word == lowered and lowered not in STOPWORDS and lowered not in _AT_WORDS:
        return HANDLE
    return match.group(0)


def scrub_handles(text: str, keep: Iterable[str] = ()) -> str:
    """Every ``@handle`` and ``@/handle`` not in ``keep`` (any case) replaced with
    ``@[user]``."""
    kept = {k.lower().lstrip("@") for k in keep if k}
    text = _SLASH_HANDLE.sub(lambda m: m.group(0) if m.group(1).lower() in kept else HANDLE, text)
    return _HANDLE.sub(lambda m: m.group(0) if m.group(1).lower() in kept else HANDLE, text)


def scrub_spaced_mentions(
    text: str, keep: Iterable[str] = (), keep_names: Iterable[str] = ()
) -> str:
    """Handle-like ``@ handle`` (a space after ``@``) replaced with ``@[user]``; for
    TikTok and Instagram text only. Stopwords, prose words, times, capitalised words,
    NYC places and known cafe names starting there (``keep_names``) survive."""
    kept = {k.lower().lstrip("@") for k in keep if k}
    spans = _keep_spans(text, keep_names)
    return _SPACED_HANDLE.sub(lambda m: _spaced_mention(m, kept, spans), text)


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
    """Social accounts named without ``@`` replaced with ``@[user]``: any word before
    "is a/an/my/the ... account/page", and a handle-shaped word before "'s account/page",
    "account on <platform>" or "on <platform>". Handles in ``keep`` survive, and so does
    a token where a known cafe name (``keep_names``) starts or ends."""
    kept = {k.lower().lstrip("@") for k in keep if k}
    names = frozenset(keep_names)

    def ok(m: re.Match[str], spans: Sequence[tuple[int, int]], shaped: bool) -> bool:
        word, span = m.group(1), m.span(1)
        if word.lower() in kept or not _not_prose(word) or _starts(span, spans):
            return False
        return not _ends(span, spans) and (not shaped or _handle_shaped(word))

    spans = _keep_spans(text, names)
    text = _ACCOUNT_IS.sub(lambda m: HANDLE if ok(m, spans, False) else m.group(0), text)
    spans = _keep_spans(text, names)
    text = _ACCOUNT_POSS.sub(lambda m: HANDLE if ok(m, spans, True) else m.group(0), text)
    spans = _keep_spans(text, names)
    return _ACCOUNT_ON.sub(lambda m: HANDLE if ok(m, spans, True) else m.group(0), text)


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
    ) -> None:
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


_PLACEHOLDER_WORDS = frozenset({"user", "name", "email"})


class PersonNameScrubber:
    """Real names (reviewers, display names) replaced with ``[name]``.

    Multi-word full names, and one-word names that look like handles, match in any
    case. A one-word ordinary name ("Sunny", "Will") is treated like a name part, so
    "sunny window" and "will come back" survive. With ``parts``, each name part of at
    least ``MIN_PART_CHARS`` characters that is not a stopword matches as written (when
    that carries case), in Title case and UPPER case, and in any case right after a
    greeting. Without ``parts``, one-word ordinary names match as written and in UPPER
    case only. Words in ``protect`` (the reviewed place's own name) are never scrubbed,
    and anonymous placeholders ("A Google User") are not names. With ``any_case``
    (TikTok tag display names, task 66) each part matches in any case instead, and
    parts in ``skip_parts`` (short function words such as "of") are never scrubbed.
    """

    def __init__(
        self,
        names: Sequence[str],
        parts: bool = True,
        protect: Iterable[str] = (),
        *,
        any_case: bool = False,
        skip_parts: Iterable[str] = (),
    ) -> None:
        keep = _protected(protect)
        skip = frozenset(w.lower() for w in skip_parts)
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
                    if len(p) >= MIN_PART_CHARS and not is_stopword(p) and p.lower() not in skip:
                        pieces.add(p)
        pieces = {p for p in with_accent_variants(pieces) if p.lower() not in keep}
        if any_case:
            # Never a placeholder's own word ("user" in "@[user]").
            pieces = {p for p in pieces if p.lower() not in _PLACEHOLDER_WORDS}
            self._parts = words_pattern(pieces, re.IGNORECASE)
            return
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

    def full_names(self, text: str) -> str:
        """Only the multi-word (or handle-like) full names replaced."""
        return text if self._full is None else self._full.sub(NAME, normalize(text))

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

    Every tagged name, and the ``tag_display_names`` that TikTok ``text_extra``
    offsets point at, is also dropped whole after ``@`` ("@Salt Bread NYC" ->
    "@[user]"). ``tag_display_names`` are used only for that (they are not scrubbed by
    their parts), so "📍 Salt Bread Ko" survives a tag of the venue. Handle-like "@
    name" mentions are scrubbed here (TikTok and Instagram) and nowhere else. Known
    cafe names (``keep_names``) only protect the "@ name" and account-name rules;
    tagged names and handles are always scrubbed.

    ``tag_person_names`` (task 66: the display names of TikTok tags that are not kept)
    are dropped whole after ``@`` like the others and also scrubbed by their parts in
    any case (TikTok transcripts are machine text, mostly lower case), skipping
    stopwords and ``short_words`` (short function words such as "of", which survive in
    prose, but only when no tagged name starts with one or is made of them alone). The
    creator's own ``@handle`` is masked first, so no name part cuts into it. Their words
    are person words for the kept-identifier rules below.

    ``kept_handles`` and ``kept_names`` (task 64) are the identifiers of tagged accounts
    that ``kept_identifiers`` keeps (a known cafe or a flagged business). A person's
    name wins over them: a kept handle with a word of a tagged person's name or of the
    creator's display name (split at separators and camelCase), or a kept name made only
    of such words, is scrubbed like a person's instead. The rest are masked whole (as
    ``@handle``, bare handle or name) after people's multi-word names are scrubbed and
    before every other rule, then restored, with any person's word inside a kept
    multi-word name ("Grace" in "Grace Street" next to "Grace Kim") replaced by
    ``[name]``. A handle is matched only whole ("@cafe" is not a prefix of
    "@cafe.nyc"), so a handle is always kept or replaced whole. Private-use characters
    are stripped from every text and every name first.
    """

    def __init__(
        self,
        own_handle: str,
        display_names: Iterable[str],
        other_handles: Iterable[str],
        tagged_names: Iterable[str] = (),
        *,
        tag_display_names: Iterable[str] = (),
        tag_person_names: Iterable[str] = (),
        short_words: Iterable[str] = (),
        keep_names: Iterable[str] = (),
        kept_handles: Iterable[str] = (),
        kept_names: Iterable[str] = (),
    ) -> None:
        def clean(values: Iterable[str]) -> list[str]:
            return [c for c in (strip_private_use(v).strip() for v in values) if c]

        own = strip_private_use(own_handle).lower().lstrip("@")
        displays, tagged, shown = (
            clean(display_names),
            clean(tagged_names),
            clean(tag_display_names),
        )
        handles = clean(other_handles)
        tag_people = clean(tag_person_names)
        short = _skipped_short_words(tag_people, short_words)
        people = person_words([*displays, *tagged, *shown]) | (person_words(tag_people) - short)
        kept: list[str] = []
        for h in clean(kept_handles):
            words = {*_handle_words(h), h.lower().lstrip("@")}
            if h.lower().lstrip("@") == own:
                continue
            (handles if words & people else kept).append(h)
        for n in clean(kept_names):
            words = {w.lower() for w in _name_words(_canonical(n))}
            (tagged if words and words <= people else kept).append(n)
        self._kept = _kept_pattern(kept)
        # The creator's own "@handle", masked so no name part can cut into it.
        self._own_at = (
            re.compile(rf"(?<![\w.@])@{re.escape(own)}{HANDLE_END}", re.IGNORECASE) if own else None
        )
        self._people = words_pattern(people, re.IGNORECASE)
        others = [h.lstrip("@") for h in handles if h.lower().lstrip("@") != own]
        self._own = own
        self._keep = frozenset(keep_names)
        self._handles = UsernameScrubber(others, placeholder="[user]")
        self._names = PersonNameScrubber(displays, parts=False)
        self._tagged = PersonNameScrubber(tagged, parts=True)
        self._tag_people = PersonNameScrubber(tag_people, any_case=True, skip_parts=short)
        every_tag = [*tagged, *shown, *tag_people]
        self._after_tag = _after_tag_pattern(every_tag)
        self._full_tag = _full_tag_pattern(every_tag)

    def __call__(self, text: str) -> str:
        text = scrub_emails(normalize(strip_private_use(text), "NFKC"))
        if self._full_tag is not None:
            text = self._full_tag.sub(HANDLE, text)
        masked: list[str] = []

        def mask(m: re.Match[str]) -> str:
            if len(masked) >= _MASK_LIMIT:
                return m.group(0)
            masked.append(m.group(0))
            return chr(_MASK_BASE + len(masked) - 1)

        if self._own_at is not None:
            text = self._own_at.sub(mask, text)
        if self._kept is not None:
            text = self._tag_people.full_names(text)
            text = self._names.full_names(self._tagged.full_names(text))
            text = self._kept.sub(mask, text)
        text = self._scrub_unmasked(text)
        if not masked:
            return text
        return _MASK_RANGE.sub(lambda m: self._restore(masked[ord(m.group(0)) - _MASK_BASE]), text)

    def _restore(self, segment: str) -> str:
        """A masked kept segment, with people's words in a multi-word name as ``[name]``."""
        if self._people is None or not any(c.isspace() for c in segment):
            return segment
        return self._people.sub(NAME, segment)

    def _scrub_unmasked(self, text: str) -> str:
        text = scrub_handles(text, keep=[self._own])
        text = scrub_spaced_mentions(text, keep=[self._own], keep_names=self._keep)
        text = scrub_account_names(text, keep=[self._own], keep_names=self._keep)
        if self._after_tag is not None:
            text = self._after_tag.sub(HANDLE, text)
        return self._tag_people(self._tagged(self._names(self._handles(text))))


def _skipped_short_words(names: Iterable[str], short_words: Iterable[str]) -> frozenset[str]:
    """The ``short_words`` that no name in ``names`` scrubs (task 66 review round 2). In
    one name a short word is skipped only when it is not the name's first word and
    another word of the name is scrubbed (a stopword-free part of at least
    ``MIN_PART_CHARS`` characters that is not itself skipped): "of" in "Tess of
    Elmhurst" survives, "Per" in "Per Nilsson" and a one-word "Is" are name parts."""
    short = frozenset(w.lower() for w in short_words)
    scrubbed: set[str] = set()
    for name in names:
        words = [w.strip("'") for w in _name_words(_canonical(_clean_name(name)))]
        words = [w for w in words if len(w) >= MIN_PART_CHARS and not is_stopword(w)]
        long_parts = [w for w in words if w.lower() not in short]
        for i, w in enumerate(words):
            if w.lower() in short and (i == 0 or not long_parts):
                scrubbed.add(w.lower())
    return short - scrubbed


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
    # Never a prefix of a longer handle ("@cafe" in "@cafe.nyc"): that is scrubbed whole.
    return re.compile(rf"(?<![\w.@])@[ \t]*(?:{alternation}){HANDLE_END}", re.IGNORECASE)
