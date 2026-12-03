"""Validate the mentions file the agent writes after reading documents.

The agent (not a paid model API) reads each document and writes one JSON file in
the ``MentionsFile`` format below. ``validate`` checks it against the fixed
vocabulary in ``pipeline.extract.vocab`` and the document bodies, keeps what
passes and reports everything else.

MentionsFile format::

    {
      "vocab_version": "v2",
      "extractor_version": "agent-<model>-v1",
      "documents": [
        {
          "document_url": "https://...",
          "mentions": [
            {
              "cafe_name": "Abraço",
              "location_hint": "East Village" | null,
              "borough": "Manhattan" | "Brooklyn" | "Queens" | "Bronx"
                         | "Staten Island" | null,
              "address_hint": "81 E 7th St" | null,
              "sentiment": "positive" | "mixed" | "negative" | "neutral",
              "attributes": {
                "<attribute name>": {"value": <value>, "evidence": "<quote>",
                                     "scope": "venue" | "list"}
              },
              "evidence": "<the venue's own line>"   (optional)
            }
          ]
        }
      ]
    }

Rules:

- The file is checked first and, if any of these fail, nothing in it is kept:
  it must be an object (else ``invalid_file``); ``vocab_version`` must be a key of
  ``VOCABULARIES`` (else one ``wrong_vocab_version`` error and an early return,
  since attributes from an unknown vocabulary cannot be checked); new files
  declare ``VOCAB_VERSION``, and older files keep validating against theirs;
  ``extractor_version`` must match ``agent-<model>-v1`` with ``<model>`` made of
  ASCII letters, digits, ``.``, ``_`` and ``-`` (else ``invalid_file``); and
  ``documents`` must be a list (else ``invalid_file``).
- ``document_url`` must be a key of ``bodies``; otherwise every mention of that
  document gets one ``unknown_document_url`` error and is dropped.
- Each attribute name must be in the declared version's vocabulary and its value must match the
  attribute's kind and constraints.
- ``evidence`` must be 12 to 300 characters and at least 2 word tokens (after
  ``normalize_for_evidence``), else ``evidence_length``, so a bare keyword cannot
  pass when the body negates it ("There is no wifi here").
- ``normalize_for_evidence(evidence)`` must occur in
  ``normalize_for_evidence(body)`` without starting or ending mid-word ("qui"
  does not match "quiet"; the check only applies on a side where the evidence
  has a word character), else ``evidence_not_in_body``. Matching is
  case-sensitive: quote the body.
- List attributes need at least one item. ``what_to_order`` items are at least
  3 characters and not a stopword ("the", "and", ...), else ``invalid_value``.
- Each ``what_to_order`` item must occur, case-insensitively and on word
  boundaries, in its own evidence, else ``value_not_in_evidence``.
- Times are exactly ``HH:MM`` in ASCII digits (no trailing newline, no other
  digit scripts). ``opens`` is 00:00 to 23:59; ``closes`` may run to 29:59 for
  after-midnight closes. Anything else is ``invalid_value``.
- Attributes that passed are checked against each other; both sides of a
  conflict are dropped with reason ``inconsistent``: ``open_late`` must agree with
  ``closes`` (late means closes at or after 21:00), and
  ``laptop_policy="no_laptops"`` requires ``laptop_friendly`` absent or ``"no"``.
- A file that is not an object, a malformed document entry or a body that is not
  a string gives an ``invalid_file`` error; ``validate`` does not raise on it.
- An invalid attribute produces one error and is left out; the mention keeps its
  valid attributes. A mention with no valid attribute is dropped, unless it is
  kept as a venue-only mention (below).
- Venue-only mentions (task 55): a mention may carry a top-level ``evidence``, the
  venue's own line (a non-string is ``invalid_mention``). It is only checked, and
  only stored in ``ValidMention.evidence``, when no attribute is kept; the mention
  is then kept with ``attributes == {}`` when the line passes, in this order: it is
  at most 300 characters (else ``evidence_length``) and a verbatim, word-bounded
  substring of the body (else ``evidence_not_in_body``); when another mention key
  of the document quotes it too and it does not contain this mention's name, it is
  ``shared_evidence``; it must contain (in the body, matched like the nearest-name
  rule, task 57: the occurrence must hold an upper-case letter, or be all lower
  case only when ``cafe_name`` is too, so "📍KETTLE" and "Kettle's" are lines for
  cafe "Kettle" and "my kettle broke" is not; accents and punctuation are still
  folded) the mention's own name, else
  ``evidence_not_near_cafe``, so a hook or headline is never a venue line unless it
  names the venue, not even for the first pin; and it must pass the nearest-name
  rule. An ``@handle`` or ``#hashtag`` that matches the ``cafe_name`` under
  ``handle_is_cafe`` counts as an occurrence of the name here and in the
  nearest-name and shared-evidence rules (tasks 67 and 70, ``handle_name_spans``), so
  "@partnerscoffee" names "Partners Coffee" and "@simpl_coffee" names "SIMPL"; a
  handle inside a URL or glued to more word characters never does. When
  ``validate`` gets ``cafe_names`` (prepare passes the cafes list), the handle must
  also pass ``handle_is_cafe`` against them, so "#janedoe" never names "Jane Doe".
  A failing line is one error with ``attribute`` ``None``
  and the mention is dropped. Venue lines that pass the verbatim check count as
  quotes for the shared-evidence rule.
- Errors name ``document_url``, ``mention_index`` (0-based within its document),
  ``attribute`` (``None`` when the error is not about one attribute) and a
  ``reason`` code.
- A mention whose ``cafe_name``, hints, ``borough``, ``sentiment`` or
  ``attributes`` have the wrong type or value gets one ``invalid_mention`` error
  and is dropped; its siblings are unaffected.
- ``what_to_order`` items must be distinct ignoring case and spacing.
- A file that lists the same ``document_url`` twice is rejected: nothing is kept and
  each repeated url gets one ``duplicate_document_url`` error.
- ``scope`` is optional: ``"venue"`` (the default: the quote is about this cafe)
  or ``"list"`` (one claim about every venue of a list, e.g. "these five have a
  laptop room"). Any other value is ``invalid_scope``. A kept ``"list"`` scope is
  carried in ``ValidMention.attributes``; ``"venue"`` is not stored.
- Shared evidence (task 51): in a document whose mentions have more than one
  ``mention_key``, an attribute whose normalised evidence is also quoted by a
  mention with another key is ``shared_evidence`` (a hook like "cafes in nyc where
  you can work all day" is not evidence for each pin). Only attributes that pass
  the checks above count as quoting it. Two attributes of one mention may share a
  quote. A sharer keeps the attribute when:

  - the quote contains (in the body) its own name: the owner keeps it and only
    the other sharers are rejected, so "Variety has great wifi" survives for
    Variety even when Brew Memories also quotes it; when the quote contains every
    sharer's name ("I've done work at Hide and Seek and Sweetleaf") all keep it;
  - or its scope is ``"list"`` and the quote has a list word, case ignored:
    ``these``, ``each``, ``every``, ``both`` or ``those`` as a whole word, or
    ``all`` followed by ``of``, ``these``, ``those``, ``have``, ``are`` or ``do``
    or ending a clause ("all have couches", "we love them all."), so "work all
    day" is not a list claim.
- Nearest name (task 51): in a document whose body names more than one of its
  mentions' cafes (distinct names after folding case, accents and punctuation,
  found on word boundaries), the venue name nearest to the evidence must be the
  mention's own, else ``evidence_not_near_cafe``. Only the document's mention
  names count. For each occurrence of the quote, the owner is a name the quote
  overlaps, else the closest name before the quote, else the closest name after
  it (text before the first name, such as a headline, belongs to the first name).
  A pin line "📍 A (soho) quiet after 2pm 📍 B" thus gives "quiet after 2pm" to A
  even though B is fewer characters away. The quote passes when any occurrence
  is owned by its mention's name; a mention whose name the body never uses fails
  for every attribute. Skipped for ``scope: "list"`` (a list claim is nearest only
  one of its pins) and for documents that name at most one cafe.
- Each attribute gets at most one error; ``shared_evidence`` is reported before
  ``evidence_not_near_cafe``.
- The report carries the file's ``extractor_version`` and ``document_urls``: every
  document whose url has a string body, in file order, so a loader can mark one
  that named no cafe as processed.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Literal, NotRequired, TypedDict

from pipeline.extract.vocab import VOCAB_VERSION, VOCABULARIES, AttributeSpec, Kind
from pipeline.harvest.privacy import handle_is_cafe

BOROUGHS: frozenset[str] = frozenset({"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"})
SENTIMENTS: frozenset[str] = frozenset({"positive", "mixed", "negative", "neutral"})
EVIDENCE_MIN_LENGTH = 12
EVIDENCE_MAX_LENGTH = 300
EVIDENCE_MIN_WORDS = 2
OPEN_LATE_MINUTES = 21 * 60

# Reason codes.
EVIDENCE_NOT_IN_BODY = "evidence_not_in_body"
EVIDENCE_LENGTH = "evidence_length"
EVIDENCE_MISSING = "evidence_missing"
UNKNOWN_ATTRIBUTE = "unknown_attribute"
INVALID_VALUE = "invalid_value"
MALFORMED_ATTRIBUTE = "malformed_attribute"
UNKNOWN_DOCUMENT_URL = "unknown_document_url"
INVALID_MENTION = "invalid_mention"
INVALID_FILE = "invalid_file"
WRONG_VOCAB_VERSION = "wrong_vocab_version"
VALUE_NOT_IN_EVIDENCE = "value_not_in_evidence"
INCONSISTENT = "inconsistent"
EVIDENCE_NOT_NEAR_CAFE = "evidence_not_near_cafe"
DUPLICATE_DOCUMENT_URL = "duplicate_document_url"
SHARED_EVIDENCE = "shared_evidence"
INVALID_SCOPE = "invalid_scope"
# Reasons a venue-only mention's top-level ``evidence`` can fail with (attribute None).
VENUE_LINE_REASONS: frozenset[str] = frozenset(
    {EVIDENCE_LENGTH, EVIDENCE_NOT_IN_BODY, SHARED_EVIDENCE, EVIDENCE_NOT_NEAR_CAFE}
)

# Per-attribute scope: a claim about this venue, or one claim about a whole list.
SCOPE_VENUE = "venue"
SCOPE_LIST = "list"
SCOPES: frozenset[str] = frozenset({SCOPE_VENUE, SCOPE_LIST})
# A list-scoped quote shared by several mentions must quantify over the list.
LIST_WORDS: frozenset[str] = frozenset({"these", "each", "every", "both", "those"})
# "all" quantifies over the list only before these words or at the end of a clause.
LIST_ALL_FOLLOWERS: frozenset[str] = frozenset({"of", "these", "those", "have", "are", "do"})
_LIST_WORD = re.compile(
    r"(?<!\w)(?:" + "|".join(sorted(LIST_WORDS)) + r")(?!\w)"
    r"|(?<!\w)all(?:\s+(?:" + "|".join(sorted(LIST_ALL_FOLLOWERS)) + r")(?!\w)"
    r"|\s*(?:[.,;:!?)]|\s-|$))",
    re.IGNORECASE,
)

Sentiment = Literal["positive", "mixed", "negative", "neutral"]


class AttributeEntry(TypedDict):
    """One extracted attribute: its value, the supporting quote and, for a list claim, scope."""

    value: object
    evidence: str
    scope: NotRequired[str]
    # Task 78: where the evidence sits (``pipeline.provenance.locator.locate_quote``);
    # added by ``pipeline.extract.prepare``, never written by the agent.
    locator: NotRequired[dict[str, object]]


class MentionEntry(TypedDict):
    """One cafe mention inside a document, as the agent writes it."""

    cafe_name: str
    location_hint: str | None
    borough: str | None
    address_hint: str | None
    sentiment: Sentiment
    attributes: dict[str, AttributeEntry]
    evidence: NotRequired[str]


class DocumentEntry(TypedDict):
    """One document and the mentions found in it."""

    document_url: str
    mentions: list[MentionEntry]


class MentionsFile(TypedDict):
    """The whole file the agent writes; see the module docstring."""

    vocab_version: str
    extractor_version: str
    documents: list[DocumentEntry]


@dataclass(frozen=True)
class ValidationError:
    """One rejected piece of the file and why."""

    document_url: str | None
    mention_index: int | None
    attribute: str | None
    reason: str
    detail: str = ""

    @property
    def is_venue_line_error(self) -> bool:
        """True when the error is about a mention's top-level ``evidence`` (venue line)."""
        return self.attribute is None and self.reason in VENUE_LINE_REASONS


@dataclass(frozen=True)
class ValidMention:
    """A mention that passed, holding only its valid attributes.

    ``evidence`` is the checked venue line of a venue-only mention, else ``None``.
    """

    document_url: str
    cafe_name: str
    location_hint: str | None
    borough: str | None
    address_hint: str | None
    sentiment: str
    attributes: dict[str, AttributeEntry]
    evidence: str | None = None

    @property
    def venue_only(self) -> bool:
        """True when no attribute was kept: the mention only records the venue."""
        return not self.attributes


@dataclass(frozen=True)
class ValidationReport:
    """What ``validate`` kept and what it rejected."""

    valid_mentions: list[ValidMention] = field(default_factory=list)
    errors: list[ValidationError] = field(default_factory=list)
    extractor_version: str | None = None
    document_urls: list[str] = field(default_factory=list)


_QUOTE_MAP = str.maketrans(
    {
        "‘": "'",
        "’": "'",
        "‚": "'",
        "‛": "'",
        "′": "'",
        "“": '"',
        "”": '"',
        "„": '"',
        "‟": '"',
        "″": '"',
        "‐": "-",
        "‑": "-",
        "‒": "-",
        "–": "-",
        "—": "-",
        "―": "-",
        "−": "-",
    }
)
_WHITESPACE = re.compile(r"\s+")
_TIME = re.compile(r"([0-9]{2}):([0-9]{2})")
_WORD = re.compile(r"\w+")
_EXTRACTOR_VERSION = re.compile(r"agent-[A-Za-z0-9][A-Za-z0-9._-]*-v1")
TEXT_ITEM_MIN_LENGTH = 3
TEXT_ITEM_STOPWORDS: frozenset[str] = frozenset(
    {"the", "a", "an", "and", "or", "of", "to", "with", "for"}
)


def normalize_for_evidence(s: str) -> str:
    """NFKC, curly quotes and dashes to ASCII, whitespace collapsed and trimmed; case kept."""
    text = unicodedata.normalize("NFKC", s).translate(_QUOTE_MAP)
    return _WHITESPACE.sub(" ", text).strip()


def _fold_name(name: str) -> str:
    decomposed = unicodedata.normalize("NFKD", name.casefold())
    stripped = "".join(c for c in decomposed if not unicodedata.combining(c))
    words = re.sub(r"[^\w\s]|_", " ", stripped)
    return _WHITESPACE.sub(" ", words).strip()


def mention_key(cafe_name: str, location_hint: str | None) -> str:
    """Key for grouping mentions of one cafe: ``<folded name>|<casefolded hint>``.

    The name ignores case, accents and punctuation; a missing hint becomes "".
    """
    hint = _WHITESPACE.sub(" ", location_hint.casefold()).strip() if location_hint else ""
    return f"{_fold_name(cafe_name)}|{hint}"


def _hhmm(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def _is_str_list(value: object) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def _value_problem(spec: AttributeSpec, value: object) -> str | None:
    """Return why ``value`` does not fit ``spec``, or None when it fits."""
    match spec.kind:
        case Kind.ENUM:
            if not isinstance(value, str) or value not in spec.values:
                return f"expected one of {list(spec.values)}"
        case Kind.BOOL:
            if not isinstance(value, bool):
                return "expected true or false"
        case Kind.INT:
            if isinstance(value, bool) or not isinstance(value, int):
                return "expected an integer"
            if spec.bounds is not None and not spec.bounds[0] <= value <= spec.bounds[1]:
                return f"expected {spec.bounds[0]} to {spec.bounds[1]}"
        case Kind.TIME:
            low, high = spec.bounds if spec.bounds is not None else (0, 29 * 60 + 59)
            # fullmatch with ASCII digits: rejects "21:00\n" and non-ASCII digits.
            match_ = _TIME.fullmatch(value) if isinstance(value, str) else None
            minutes = int(match_[1]) * 60 + int(match_[2]) if match_ else -1
            if match_ is None or int(match_[2]) > 59 or not low <= minutes <= high:
                return f"expected HH:MM from {_hhmm(low)} to {_hhmm(high)}"
        case Kind.TEXT:
            if not isinstance(value, str) or not value.strip():
                return "expected a non-empty string"
            if spec.max_length is not None and len(value) > spec.max_length:
                return f"expected at most {spec.max_length} characters"
        case Kind.ENUM_LIST:
            if not _is_str_list(value):
                return "expected a list of strings"
            assert isinstance(value, list)
            if not value:
                return "expected at least one item"
            if any(item not in spec.values for item in value) or len(set(value)) != len(value):
                return f"expected distinct items from {list(spec.values)}"
            if spec.max_items is not None and len(value) > spec.max_items:
                return f"expected at most {spec.max_items} items"
        case Kind.TEXT_LIST:
            if not _is_str_list(value):
                return "expected a list of strings"
            assert isinstance(value, list)
            if not value:
                return "expected at least one item"
            if spec.max_items is not None and len(value) > spec.max_items:
                return f"expected at most {spec.max_items} items"
            if any(len(item.strip()) < TEXT_ITEM_MIN_LENGTH for item in value):
                return f"expected items of at least {TEXT_ITEM_MIN_LENGTH} characters"
            if any(item.strip().casefold() in TEXT_ITEM_STOPWORDS for item in value):
                return "expected items that are not stopwords"
            folded = [normalize_for_evidence(item).casefold() for item in value]
            if len(set(folded)) != len(folded):
                return "expected distinct items (ignoring case and spacing)"
            if spec.max_length is not None and any(len(item) > spec.max_length for item in value):
                return f"expected items of at most {spec.max_length} characters"
    return None


def _optional_str(value: object) -> bool:
    return value is None or isinstance(value, str)


def _mention_problem(mention: object) -> str | None:
    if not isinstance(mention, Mapping):
        return "mention is not an object"
    name = mention.get("cafe_name")
    if not isinstance(name, str) or not name.strip():
        return "cafe_name must be a non-empty string"
    if not _optional_str(mention.get("location_hint")):
        return "location_hint must be a string or null"
    if not _optional_str(mention.get("address_hint")):
        return "address_hint must be a string or null"
    # isinstance before set membership: a list or dict is unhashable and would raise.
    borough = mention.get("borough")
    if borough is not None and (not isinstance(borough, str) or borough not in BOROUGHS):
        return f"borough must be one of {sorted(BOROUGHS)} or null"
    sentiment = mention.get("sentiment")
    if not isinstance(sentiment, str) or sentiment not in SENTIMENTS:
        return f"sentiment must be one of {sorted(SENTIMENTS)}"
    if not isinstance(mention.get("attributes"), Mapping):
        return "attributes must be an object"
    if "evidence" in mention and not _optional_str(mention.get("evidence")):
        return "evidence must be a string or absent"
    return None


def _contains_words(haystack: str, needle: str) -> bool:
    """Whether ``needle`` occurs in ``haystack`` without starting or ending mid-word.

    The boundary is only required on a side where ``needle`` itself has a word
    character, so ``", but it gets"`` can match straight after ``"outlets"``.
    """
    before = r"(?<!\w)" if _WORD.match(needle[:1]) else ""
    after = r"(?!\w)" if _WORD.match(needle[-1:]) else ""
    pattern = before + re.escape(needle) + after
    return re.search(pattern, haystack) is not None


def _check_attribute(
    name: object, entry: object, body: str, version: str = VOCAB_VERSION
) -> tuple[str, str] | None:
    """Return ``(reason, detail)`` when the attribute fails, None when it passes."""
    vocabulary = VOCABULARIES[version]
    if not isinstance(name, str) or name not in vocabulary:
        return UNKNOWN_ATTRIBUTE, f"not in vocabulary {version}"
    if not isinstance(entry, Mapping) or "value" not in entry:
        return MALFORMED_ATTRIBUTE, 'expected {"value": ..., "evidence": str}'
    scope = entry.get("scope", SCOPE_VENUE)
    # isinstance before set membership: a list or dict is unhashable and would raise.
    if not isinstance(scope, str) or scope not in SCOPES:
        return INVALID_SCOPE, f"scope must be one of {sorted(SCOPES)} or absent"
    value = entry["value"]
    problem = _value_problem(vocabulary[name], value)
    if problem is not None:
        return INVALID_VALUE, problem
    evidence = entry.get("evidence")
    if not isinstance(evidence, str):
        return EVIDENCE_MISSING, "evidence must be a string"
    normalized = normalize_for_evidence(evidence)
    if (
        not EVIDENCE_MIN_LENGTH <= len(normalized) <= EVIDENCE_MAX_LENGTH
        or len(_WORD.findall(normalized)) < EVIDENCE_MIN_WORDS
    ):
        return EVIDENCE_LENGTH, (
            f"{len(normalized)} characters; need {EVIDENCE_MIN_LENGTH}-{EVIDENCE_MAX_LENGTH}"
            f" characters and at least {EVIDENCE_MIN_WORDS} words"
        )
    if not _contains_words(body, normalized):
        return EVIDENCE_NOT_IN_BODY, "quote the document text, whole words, same case"
    if vocabulary[name].kind is Kind.TEXT_LIST:
        assert isinstance(value, list)
        folded = normalized.casefold()
        missing = [
            item
            for item in value
            if not _contains_words(folded, normalize_for_evidence(item).casefold())
        ]
        if missing:
            return VALUE_NOT_IN_EVIDENCE, f"items not quoted in evidence: {missing}"
    return None


def _minutes(hhmm: object) -> int:
    assert isinstance(hhmm, str)
    hours, minutes = hhmm.split(":")
    return int(hours) * 60 + int(minutes)


def _inconsistencies(kept: Mapping[str, AttributeEntry]) -> list[tuple[str, str]]:
    """Return ``(attribute, detail)`` for every attribute that conflicts with a sibling."""
    found: list[tuple[str, str]] = []
    if "open_late" in kept and "closes" in kept:
        late = _minutes(kept["closes"]["value"]) >= OPEN_LATE_MINUTES
        if kept["open_late"]["value"] is not late:
            detail = f"open_late={kept['open_late']['value']} but closes={kept['closes']['value']}"
            found += [("open_late", detail), ("closes", detail)]
    policy = kept.get("laptop_policy")
    friendly = kept.get("laptop_friendly")
    if policy and friendly and policy["value"] == "no_laptops" and friendly["value"] != "no":
        detail = f"laptop_policy=no_laptops but laptop_friendly={friendly['value']}"
        found += [("laptop_policy", detail), ("laptop_friendly", detail)]
    return found


def _fold_with_positions(text: str) -> tuple[str, list[int]]:
    """``text`` folded like ``_fold_name`` but not collapsed, with each char's source index."""
    chars: list[str] = []
    positions: list[int] = []
    for i, ch in enumerate(text):
        decomposed = unicodedata.normalize("NFKD", ch.casefold())
        for c in decomposed:
            if unicodedata.combining(c):
                continue
            chars.append(c if re.match(r"\w", c) and c != "_" else " ")
            positions.append(i)
    return "".join(chars), positions


def _name_spans(body: str, cafe_name: str) -> list[tuple[int, int]]:
    """``(start, end)`` in ``body`` of every word-bounded occurrence of the folded name."""
    tokens = _fold_name(cafe_name).split()
    if not tokens:
        return []
    folded, positions = _fold_with_positions(body)
    pattern = r"(?<!\w)" + r"\s+".join(re.escape(t) for t in tokens) + r"(?!\w)"
    return [
        (positions[m.start()], positions[m.end() - 1] + 1) for m in re.finditer(pattern, folded)
    ]


# An ``@handle`` or ``#hashtag`` as task 64 keeps it: not glued to a word or a URL path
# before it ("instagram.com/@x"), and not followed by more word characters or by a dot
# and a word character ("@partnerscoffeeé", "@partnerscoffee.x"); it ends on no dot.
_HANDLE_TOKEN = re.compile(
    r"(?<![\w.@#/])[@#][A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?(?!\w|\.\w)"
)
# Any ``@``/``#`` run, however glued: a name inside one is never a word occurrence.
_TAG_RUN = re.compile(r"[@#][\w.]*\w")
# A URL, with or without scheme: a handle inside one never names the venue.
_URL = re.compile(r"(?:https?://|www\.)\S+|[\w-]+(?:\.[\w-]+)+/\S*", re.IGNORECASE)


def _has_upper(text: str) -> bool:
    return any(c.isupper() for c in text)


def venue_name_spans(body: str, cafe_name: str) -> list[tuple[int, int]]:
    """Folded occurrences of ``cafe_name`` in ``body`` that can name the venue (task 57).

    An occurrence counts when it holds an upper-case letter ("Partners coffee",
    "📍KETTLE COFFEE", "Kettle's"), or when it is all lower case and so is
    ``cafe_name`` ("devoción" for cafe_name "devoción"). An all lower-case
    occurrence of a capitalised name ("my kettle broke" for "Kettle") does not.
    Nor does one inside an ``@handle`` or ``#hashtag`` (task 67): a handle names the
    venue only under ``handle_name_spans``, so "@simpl" never names cafe "simpl".
    """
    lower_name = not _has_upper(cafe_name)
    handles = [(m.start(), m.end()) for m in _TAG_RUN.finditer(body)]
    return [
        (s, e)
        for s, e in _name_spans(body, cafe_name)
        if (lower_name or _has_upper(body[s:e]))
        and not any(hs <= s and e <= he for hs, he in handles)
    ]


def handle_tokens(body: str) -> list[re.Match[str]]:
    """Every ``@handle`` and ``#hashtag`` in ``body`` (``_HANDLE_TOKEN``) outside a URL."""
    urls = [(m.start(), m.end()) for m in _URL.finditer(body)]
    return [
        m for m in _HANDLE_TOKEN.finditer(body) if not any(us <= m.start() < ue for us, ue in urls)
    ]


def handle_name_spans(
    body: str, cafe_name: str, cafe_names: Iterable[str] | None = None
) -> list[tuple[int, int]]:
    """``(start, end)`` of every ``@handle`` or ``#hashtag`` in ``body`` that names the cafe.

    Tasks 67 and 70: the handle names ``cafe_name`` when it matches it under
    ``pipeline.harvest.privacy.handle_is_cafe`` ("@partnerscoffee",
    "#conwellcoffeehall", "@rhythmzeronyc", "@simpl_coffee" for "SIMPL"; never
    "@simpler").

    ``cafe_names`` (review round 2) gates the handle on the cafes list as well: it
    must also pass ``handle_is_cafe`` against those names, since hashtags are never
    scrubbed and "#janedoe" would otherwise name a venue "Jane Doe". None: no gate.
    Pass a ``frozenset`` so ``handle_is_cafe``'s cache is reused.
    """
    known = None if cafe_names is None else frozenset(cafe_names)
    return [
        (m.start(), m.end())
        for m in handle_tokens(body)
        if handle_is_cafe(m[0], [cafe_name]) and (known is None or handle_is_cafe(m[0], known))
    ]


def _merged(spans: list[tuple[int, int]]) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for start, end in sorted(spans):
        if out and start <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], end))
        else:
            out.append((start, end))
    return out


def _all_name_spans(
    body: str, cafe_name: str, cafe_names: Iterable[str] | None = None
) -> list[tuple[int, int]]:
    """Folded occurrences of the name and the handles naming it, merged and sorted."""
    return _merged(_name_spans(body, cafe_name) + handle_name_spans(body, cafe_name, cafe_names))


def name_from_handle(
    line: str, cafe_name: str, cafe_names: Iterable[str] | None = None
) -> str | None:
    """The handle, as written, when ``line`` names ``cafe_name`` only by a handle (task 67).

    None when the line has no handle naming the cafe (gated on ``cafe_names`` as in
    ``handle_name_spans``), or also names it in words.
    """
    handles = handle_name_spans(line, cafe_name, cafe_names)
    if not handles:
        return None
    if venue_name_spans(line, cafe_name):
        return None
    start, end = handles[0]
    return line[start:end]


def strip_name(line: str, cafe_name: str) -> str:
    """``line`` with every folded occurrence of the name, and every handle naming it
    (task 67), replaced by a space."""
    kept: list[str] = []
    last = 0
    for start, end in _all_name_spans(line, cafe_name):
        kept.append(line[last:start])
        last = end
    kept.append(line[last:])
    return " ".join(kept)


def words_besides_name(line: str, cafe_name: str) -> int:
    """Number of ``\\w+`` runs left in ``line`` once every occurrence of the name is removed."""
    return len(re.findall(r"\w+", strip_name(line, cafe_name)))


def evidence_spans(body: str, evidence: str) -> list[tuple[int, int]]:
    """``(start, end)`` of each word-bounded occurrence of ``evidence`` in a normalised body."""
    needle = normalize_for_evidence(evidence)
    before = r"(?<!\w)" if _WORD.match(needle[:1]) else ""
    after = r"(?!\w)" if _WORD.match(needle[-1:]) else ""
    pattern = before + re.escape(needle) + after
    return [(m.start(), m.end()) for m in re.finditer(pattern, body)]


def _owner(span: tuple[int, int], names: Mapping[str, list[tuple[int, int]]]) -> set[str]:
    """Folded names owning the quote at ``span``: overlapping, else closest before, else after."""
    start, end = span
    overlapping = {n for n, spans in names.items() if any(s < end and start < e for s, e in spans)}
    if overlapping:
        return overlapping
    before = {
        n: max(e for s, e in spans if e <= start)
        for n, spans in names.items()
        if any(e <= start for _s, e in spans)
    }
    if before:
        closest = max(before.values())
        return {n for n, e in before.items() if e == closest}
    after = {
        n: min(s for s, e in spans if s >= end)
        for n, spans in names.items()
        if any(s >= end for s, _e in spans)
    }
    closest = min(after.values(), default=-1)
    return {n for n, s in after.items() if s == closest}


def _nearest_is_own(
    body: str, evidence: str, own: str, names: Mapping[str, list[tuple[int, int]]]
) -> bool:
    """Whether some occurrence of ``evidence`` is owned by the folded name ``own``."""
    return any(own in _owner(span, names) for span in evidence_spans(body, evidence))


def _has_list_word(evidence: str) -> bool:
    """Whether the quote quantifies over the list; see ``LIST_WORDS`` and ``LIST_ALL_FOLLOWERS``."""
    return _LIST_WORD.search(normalize_for_evidence(evidence)) is not None


def _contains_name(body: str, evidence: str, spans: list[tuple[int, int]]) -> bool:
    """Whether some occurrence of ``evidence`` in ``body`` contains one of the name ``spans``."""
    return any(
        start <= s and e <= end for start, end in evidence_spans(body, evidence) for s, e in spans
    )


@dataclass(frozen=True)
class _DocumentContext:
    """Per-document facts the cross-mention checks need."""

    # Folded mention name -> its spans in the body; empty when the body names <= 1 cafe.
    names: dict[str, list[tuple[int, int]]] = field(default_factory=dict)
    # The same for every mention name the body uses, however many.
    all_names: dict[str, list[tuple[int, int]]] = field(default_factory=dict)
    # Normalised evidence -> the mention keys quoting it.
    evidence_keys: dict[str, set[str]] = field(default_factory=dict)
    # Names of the cafes list that gates handles (review round 2); None: no gate.
    cafe_names: frozenset[str] | None = None


def _document_context(
    mentions: list[object],
    body: str,
    version: str = VOCAB_VERSION,
    cafe_names: frozenset[str] | None = None,
) -> _DocumentContext:
    names: dict[str, list[tuple[int, int]]] = {}
    evidence_keys: dict[str, set[str]] = {}
    for mention in mentions:
        if not isinstance(mention, Mapping) or not isinstance(mention.get("cafe_name"), str):
            continue
        name = mention["cafe_name"]
        folded = _fold_name(name)
        if folded and folded not in names:
            spans = _all_name_spans(body, name, cafe_names)
            if spans:
                names[folded] = spans
        if _mention_problem(mention) is not None:
            continue
        key = mention_key(name, mention.get("location_hint"))
        for attribute, entry in mention["attributes"].items():
            # Only quotes that pass on their own count; a rejected one shares nothing.
            if _check_attribute(attribute, entry, body, version) is None:
                quote = normalize_for_evidence(entry["evidence"])
                evidence_keys.setdefault(quote, set()).add(key)
        line = mention.get("evidence")
        if isinstance(line, str) and _venue_line_problem(line, body) is None:
            evidence_keys.setdefault(normalize_for_evidence(line), set()).add(key)
    return _DocumentContext(
        names=names if len(names) > 1 else {},
        all_names=names,
        evidence_keys=evidence_keys,
        cafe_names=cafe_names,
    )


def _cross_mention_failure(
    entry: Mapping[str, object], cafe_name: str, key: str, body: str, ctx: _DocumentContext
) -> tuple[str, str] | None:
    """``shared_evidence`` or ``evidence_not_near_cafe`` for an otherwise valid attribute."""
    evidence = entry["evidence"]
    assert isinstance(evidence, str)
    is_list = entry.get("scope") == SCOPE_LIST
    sharers = ctx.evidence_keys.get(normalize_for_evidence(evidence), set())
    if (
        sharers - {key}
        and not _contains_name(body, evidence, ctx.all_names.get(_fold_name(cafe_name), []))
        and not (is_list and _has_list_word(evidence))
    ):
        return SHARED_EVIDENCE, (
            f"quoted by {len(sharers)} mentions of this document and does not name"
            f' {cafe_name!r}; a shared list claim needs scope "list" and a list word'
        )
    if ctx.names and not is_list:
        if not _nearest_is_own(body, evidence, _fold_name(cafe_name), ctx.names):
            return EVIDENCE_NOT_NEAR_CAFE, (
                f"the venue name nearest the evidence is not {cafe_name!r}"
            )
    return None


def _venue_line_problem(line: str, body: str) -> tuple[str, str] | None:
    """Length and verbatim checks for a venue-only mention's own line."""
    normalized = normalize_for_evidence(line)
    if not normalized or len(normalized) > EVIDENCE_MAX_LENGTH:
        return EVIDENCE_LENGTH, f"{len(normalized)} characters; need 1-{EVIDENCE_MAX_LENGTH}"
    if not _contains_words(body, normalized):
        return EVIDENCE_NOT_IN_BODY, "quote the document text, whole words, same case"
    return None


def _venue_line_failure(
    line: str, cafe_name: str, key: str, body: str, ctx: _DocumentContext
) -> tuple[str, str] | None:
    """Why ``line`` is not ``cafe_name``'s own venue line, or None when it is."""
    problem = _venue_line_problem(line, body)
    if problem is not None:
        return problem
    own = _fold_name(cafe_name)
    spans = venue_name_spans(body, cafe_name) + handle_name_spans(body, cafe_name, ctx.cafe_names)
    names_itself = _contains_name(body, line, spans)
    sharers = ctx.evidence_keys.get(normalize_for_evidence(line), set())
    if sharers - {key} and not names_itself:
        return SHARED_EVIDENCE, (
            f"venue line quoted by {len(sharers)} mentions of this document and does not"
            f" name {cafe_name!r}"
        )
    if not names_itself:
        return EVIDENCE_NOT_NEAR_CAFE, f"a venue line must contain the name {cafe_name!r}"
    if ctx.names and not _nearest_is_own(body, line, own, ctx.names):
        return EVIDENCE_NOT_NEAR_CAFE, f"the venue name nearest the line is not {cafe_name!r}"
    return None


def _validate_mention(
    url: str,
    index: int,
    mention: object,
    body: str,
    report: ValidationReport,
    ctx: _DocumentContext,
    version: str = VOCAB_VERSION,
) -> None:
    problem = _mention_problem(mention)
    if problem is not None:
        report.errors.append(ValidationError(url, index, None, INVALID_MENTION, problem))
        return
    assert isinstance(mention, Mapping)
    attributes = mention["attributes"]
    assert isinstance(attributes, Mapping)
    kept: dict[str, AttributeEntry] = {}
    key = mention_key(mention["cafe_name"], mention.get("location_hint"))
    for name, entry in attributes.items():
        failure = _check_attribute(name, entry, body, version)
        if failure is None:
            failure = _cross_mention_failure(entry, mention["cafe_name"], key, body, ctx)
        if failure is not None:
            report.errors.append(ValidationError(url, index, str(name), *failure))
            continue
        kept[name] = {"value": entry["value"], "evidence": entry["evidence"]}
        if entry.get("scope") == SCOPE_LIST:
            kept[name]["scope"] = SCOPE_LIST
    for name, detail in _inconsistencies(kept):
        report.errors.append(ValidationError(url, index, name, INCONSISTENT, detail))
        del kept[name]
    line = mention.get("evidence")
    venue_line: str | None = None
    if not kept and isinstance(line, str):
        failure = _venue_line_failure(line, mention["cafe_name"], key, body, ctx)
        if failure is not None:
            report.errors.append(ValidationError(url, index, None, *failure))
        else:
            venue_line = line
    if kept or venue_line is not None:
        report.valid_mentions.append(
            ValidMention(
                document_url=url,
                cafe_name=mention["cafe_name"],
                location_hint=mention.get("location_hint"),
                borough=mention.get("borough"),
                address_hint=mention.get("address_hint"),
                sentiment=mention["sentiment"],
                attributes=kept,
                evidence=venue_line,
            )
        )


def _file_error(detail: str, url: str | None = None) -> ValidationError:
    return ValidationError(url, None, None, INVALID_FILE, detail)


def validate(
    file: object, bodies: Mapping[str, object], cafe_names: Iterable[str] | None = None
) -> ValidationReport:
    """Check a parsed ``MentionsFile`` against the vocabulary and the document bodies.

    ``cafe_names`` (the names of the cafes list prepare reads) gates a handle-named
    venue line: the handle must also pass ``handle_is_cafe`` against them. None (the
    default) applies no gate.

    Never raises on malformed input: a non-object file, a bad document entry or a
    non-string body becomes an ``invalid_file`` error.
    """
    report = ValidationReport()
    known = None if cafe_names is None else frozenset(cafe_names)
    if not isinstance(file, Mapping):
        report.errors.append(_file_error("file must be a JSON object"))
        return report
    if not isinstance(bodies, Mapping):
        report.errors.append(_file_error("bodies must map document_url to text"))
        return report
    version = file.get("vocab_version")
    if not isinstance(version, str) or version not in VOCABULARIES:
        report.errors.append(
            ValidationError(
                None, None, None, WRONG_VOCAB_VERSION, f"expected one of {sorted(VOCABULARIES)}"
            )
        )
        return report
    extractor_version = file.get("extractor_version")
    if not isinstance(extractor_version, str) or not _EXTRACTOR_VERSION.fullmatch(
        extractor_version
    ):
        report.errors.append(_file_error('extractor_version must look like "agent-<model>-v1"'))
        return report
    report = ValidationReport(extractor_version=extractor_version)
    documents = file.get("documents")
    if not isinstance(documents, list):
        report.errors.append(_file_error("documents must be a list"))
        return report
    urls = [d.get("document_url") for d in documents if isinstance(d, Mapping)]
    counts = Counter(u for u in urls if isinstance(u, str))
    repeated = [u for u in dict.fromkeys(u for u in urls if isinstance(u, str)) if counts[u] > 1]
    if repeated:
        for repeated_url in repeated:
            report.errors.append(
                ValidationError(
                    repeated_url,
                    None,
                    None,
                    DUPLICATE_DOCUMENT_URL,
                    f"document_url appears {counts[repeated_url]} times; the file is rejected",
                )
            )
        return report
    normalized_bodies: dict[str, str] = {}
    for document in documents:
        url = document.get("document_url") if isinstance(document, Mapping) else None
        mentions = document.get("mentions") if isinstance(document, Mapping) else None
        if not isinstance(url, str) or not isinstance(mentions, list):
            report.errors.append(
                _file_error(
                    "document needs document_url (str) and mentions (list)",
                    url if isinstance(url, str) else None,
                )
            )
            continue
        if url not in bodies:
            for index in range(len(mentions)):
                report.errors.append(
                    ValidationError(url, index, None, UNKNOWN_DOCUMENT_URL, "no body for url")
                )
            continue
        body = bodies[url]
        if not isinstance(body, str):
            report.errors.append(_file_error("body must be a string", url))
            continue
        if url not in normalized_bodies:
            normalized_bodies[url] = normalize_for_evidence(body)
        report.document_urls.append(url)
        ctx = _document_context(mentions, normalized_bodies[url], version, known)
        for index, mention in enumerate(mentions):
            _validate_mention(url, index, mention, normalized_bodies[url], report, ctx, version)
    return report
