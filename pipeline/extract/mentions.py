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
                "<attribute name>": {"value": <value>, "evidence": "<quote>"}
              }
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
  valid attributes. A mention with no valid attribute is dropped.
- Errors name ``document_url``, ``mention_index`` (0-based within its document),
  ``attribute`` (``None`` when the error is not about one attribute) and a
  ``reason`` code.
- A mention whose ``cafe_name``, hints, ``borough``, ``sentiment`` or
  ``attributes`` have the wrong type or value gets one ``invalid_mention`` error
  and is dropped; its siblings are unaffected.
- ``what_to_order`` items must be distinct ignoring case and spacing.
- A file that lists the same ``document_url`` twice is rejected: nothing is kept and
  each repeated url gets one ``duplicate_document_url`` error.
- In a document whose body names more than one of its mentions' cafes (distinct
  names after folding case, accents and punctuation, found on word boundaries),
  each attribute's evidence must lie within ``NEAR_CAFE_CHARS`` characters of an
  occurrence of its mention's ``cafe_name`` (folded the same way) in the body, else
  ``evidence_not_near_cafe``; a mention whose name the body never uses fails it for
  every attribute. Documents that name at most one cafe skip this check.
- The report carries the file's ``extractor_version`` and ``document_urls``: every
  document whose url has a string body, in file order, so a loader can mark one
  that named no cafe as processed.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal, TypedDict

from pipeline.extract.vocab import VOCAB_VERSION, VOCABULARIES, AttributeSpec, Kind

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

# Multi-cafe documents: evidence must be this close to its cafe's name.
NEAR_CAFE_CHARS = 400

Sentiment = Literal["positive", "mixed", "negative", "neutral"]


class AttributeEntry(TypedDict):
    """One extracted attribute: its value and the quote that supports it."""

    value: object
    evidence: str


class MentionEntry(TypedDict):
    """One cafe mention inside a document, as the agent writes it."""

    cafe_name: str
    location_hint: str | None
    borough: str | None
    address_hint: str | None
    sentiment: Sentiment
    attributes: dict[str, AttributeEntry]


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


@dataclass(frozen=True)
class ValidMention:
    """A mention that passed, holding only its valid attributes."""

    document_url: str
    cafe_name: str
    location_hint: str | None
    borough: str | None
    address_hint: str | None
    sentiment: str
    attributes: dict[str, AttributeEntry]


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


def evidence_spans(body: str, evidence: str) -> list[tuple[int, int]]:
    """``(start, end)`` of each word-bounded occurrence of ``evidence`` in a normalised body."""
    needle = normalize_for_evidence(evidence)
    before = r"(?<!\w)" if _WORD.match(needle[:1]) else ""
    after = r"(?!\w)" if _WORD.match(needle[-1:]) else ""
    pattern = before + re.escape(needle) + after
    return [(m.start(), m.end()) for m in re.finditer(pattern, body)]


def _near(spans: list[tuple[int, int]], others: list[tuple[int, int]]) -> bool:
    return any(
        max(0, a_start - b_end, b_start - a_end) <= NEAR_CAFE_CHARS
        for a_start, a_end in spans
        for b_start, b_end in others
    )


def _validate_mention(
    url: str,
    index: int,
    mention: object,
    body: str,
    report: ValidationReport,
    multi_cafe: bool = False,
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
    name_spans = _name_spans(body, mention["cafe_name"]) if multi_cafe else []
    for name, entry in attributes.items():
        failure = _check_attribute(name, entry, body, version)
        if failure is None and multi_cafe:
            if not _near(evidence_spans(body, entry["evidence"]), name_spans):
                failure = (
                    EVIDENCE_NOT_NEAR_CAFE,
                    f"evidence is over {NEAR_CAFE_CHARS} characters from every"
                    f" occurrence of {mention['cafe_name']!r}",
                )
        if failure is not None:
            report.errors.append(ValidationError(url, index, str(name), *failure))
            continue
        kept[name] = {"value": entry["value"], "evidence": entry["evidence"]}
    for name, detail in _inconsistencies(kept):
        report.errors.append(ValidationError(url, index, name, INCONSISTENT, detail))
        del kept[name]
    if kept:
        report.valid_mentions.append(
            ValidMention(
                document_url=url,
                cafe_name=mention["cafe_name"],
                location_hint=mention.get("location_hint"),
                borough=mention.get("borough"),
                address_hint=mention.get("address_hint"),
                sentiment=mention["sentiment"],
                attributes=kept,
            )
        )


def _cafe_names_in_body(mentions: list[object], body: str) -> set[str]:
    """Distinct folded ``cafe_name`` values of the mentions that the body names."""
    names: set[str] = set()
    for mention in mentions:
        if isinstance(mention, Mapping) and isinstance(mention.get("cafe_name"), str):
            folded = _fold_name(mention["cafe_name"])
            if folded and folded not in names and _name_spans(body, mention["cafe_name"]):
                names.add(folded)
    return names


def _file_error(detail: str, url: str | None = None) -> ValidationError:
    return ValidationError(url, None, None, INVALID_FILE, detail)


def validate(file: object, bodies: Mapping[str, object]) -> ValidationReport:
    """Check a parsed ``MentionsFile`` against the vocabulary and the document bodies.

    Never raises on malformed input: a non-object file, a bad document entry or a
    non-string body becomes an ``invalid_file`` error.
    """
    report = ValidationReport()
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
        multi_cafe = len(_cafe_names_in_body(mentions, normalized_bodies[url])) > 1
        for index, mention in enumerate(mentions):
            _validate_mention(
                url, index, mention, normalized_bodies[url], report, multi_cafe, version
            )
    return report
