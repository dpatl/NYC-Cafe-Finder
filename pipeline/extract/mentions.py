"""Validate the mentions file the agent writes after reading documents.

The agent (not a paid model API) reads each document and writes one JSON file in
the ``MentionsFile`` format below. ``validate`` checks it against the fixed
vocabulary in ``pipeline.extract.vocab`` and the document bodies, keeps what
passes and reports everything else.

MentionsFile format::

    {
      "vocab_version": "v1",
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

- ``document_url`` must be a key of ``bodies``; otherwise every mention of that
  document gets one ``unknown_document_url`` error and is dropped.
- Each attribute name must be in ``ATTRIBUTES`` and its value must match the
  attribute's kind and constraints.
- ``evidence`` must be 3 to 300 characters (after ``normalize_for_evidence``) and
  ``normalize_for_evidence(evidence)`` must be a substring of
  ``normalize_for_evidence(body)``. Matching is case-sensitive: quote the body.
- An invalid attribute produces one error and is left out; the mention keeps its
  valid attributes. A mention with no valid attribute is dropped.
- Errors name ``document_url``, ``mention_index`` (0-based within its document),
  ``attribute`` (``None`` when the error is not about one attribute) and a
  ``reason`` code.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal, TypedDict

from pipeline.extract.vocab import ATTRIBUTES, VOCAB_VERSION, AttributeSpec, Kind

BOROUGHS: frozenset[str] = frozenset({"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"})
SENTIMENTS: frozenset[str] = frozenset({"positive", "mixed", "negative", "neutral"})
EVIDENCE_MIN_LENGTH = 3
EVIDENCE_MAX_LENGTH = 300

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
_TIME = re.compile(r"^(\d{2}):(\d{2})$")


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
            match_ = _TIME.match(value) if isinstance(value, str) else None
            if match_ is None or int(match_[1]) > 29 or int(match_[2]) > 59:
                return "expected HH:MM from 00:00 to 29:59"
        case Kind.TEXT:
            if not isinstance(value, str) or not value.strip():
                return "expected a non-empty string"
            if spec.max_length is not None and len(value) > spec.max_length:
                return f"expected at most {spec.max_length} characters"
        case Kind.ENUM_LIST:
            if not _is_str_list(value):
                return "expected a list of strings"
            assert isinstance(value, list)
            if any(item not in spec.values for item in value) or len(set(value)) != len(value):
                return f"expected distinct items from {list(spec.values)}"
            if spec.max_items is not None and len(value) > spec.max_items:
                return f"expected at most {spec.max_items} items"
        case Kind.TEXT_LIST:
            if not _is_str_list(value):
                return "expected a list of strings"
            assert isinstance(value, list)
            if spec.max_items is not None and len(value) > spec.max_items:
                return f"expected at most {spec.max_items} items"
            if any(not item.strip() for item in value):
                return "expected non-empty items"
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
    borough = mention.get("borough")
    if borough is not None and borough not in BOROUGHS:
        return f"borough must be one of {sorted(BOROUGHS)} or null"
    if mention.get("sentiment") not in SENTIMENTS:
        return f"sentiment must be one of {sorted(SENTIMENTS)}"
    if not isinstance(mention.get("attributes"), Mapping):
        return "attributes must be an object"
    return None


def _check_attribute(name: object, entry: object, body: str) -> tuple[str, str] | None:
    """Return ``(reason, detail)`` when the attribute fails, None when it passes."""
    if not isinstance(name, str) or name not in ATTRIBUTES:
        return UNKNOWN_ATTRIBUTE, f"not in vocabulary {VOCAB_VERSION}"
    if not isinstance(entry, Mapping) or "value" not in entry:
        return MALFORMED_ATTRIBUTE, 'expected {"value": ..., "evidence": str}'
    problem = _value_problem(ATTRIBUTES[name], entry["value"])
    if problem is not None:
        return INVALID_VALUE, problem
    evidence = entry.get("evidence")
    if not isinstance(evidence, str):
        return EVIDENCE_MISSING, "evidence must be a string"
    normalized = normalize_for_evidence(evidence)
    if not EVIDENCE_MIN_LENGTH <= len(normalized) <= EVIDENCE_MAX_LENGTH:
        return EVIDENCE_LENGTH, f"{len(normalized)} characters"
    if normalized not in body:
        return EVIDENCE_NOT_IN_BODY, "quote the document text"
    return None


def _validate_mention(
    url: str, index: int, mention: object, body: str, report: ValidationReport
) -> None:
    problem = _mention_problem(mention)
    if problem is not None:
        report.errors.append(ValidationError(url, index, None, INVALID_MENTION, problem))
        return
    assert isinstance(mention, Mapping)
    attributes = mention["attributes"]
    assert isinstance(attributes, Mapping)
    kept: dict[str, AttributeEntry] = {}
    for name, entry in attributes.items():
        failure = _check_attribute(name, entry, body)
        if failure is not None:
            report.errors.append(ValidationError(url, index, str(name), *failure))
            continue
        kept[name] = {"value": entry["value"], "evidence": entry["evidence"]}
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


def validate(file: Mapping[str, object], bodies: Mapping[str, str]) -> ValidationReport:
    """Check a parsed ``MentionsFile`` against the vocabulary and the document bodies."""
    report = ValidationReport()
    if file.get("vocab_version") != VOCAB_VERSION:
        report.errors.append(
            ValidationError(None, None, None, WRONG_VOCAB_VERSION, f"expected {VOCAB_VERSION}")
        )
        return report
    documents = file.get("documents")
    if not isinstance(documents, list):
        report.errors.append(
            ValidationError(None, None, None, INVALID_FILE, "documents must be a list")
        )
        return report
    normalized_bodies: dict[str, str] = {}
    for document in documents:
        url = document.get("document_url") if isinstance(document, Mapping) else None
        mentions = document.get("mentions") if isinstance(document, Mapping) else None
        if not isinstance(url, str) or not isinstance(mentions, list):
            report.errors.append(
                ValidationError(
                    url if isinstance(url, str) else None,
                    None,
                    None,
                    INVALID_FILE,
                    "document needs document_url (str) and mentions (list)",
                )
            )
            continue
        if url not in bodies:
            for index in range(len(mentions)):
                report.errors.append(
                    ValidationError(url, index, None, UNKNOWN_DOCUMENT_URL, "no body for url")
                )
            continue
        if url not in normalized_bodies:
            normalized_bodies[url] = normalize_for_evidence(bodies[url])
        for index, mention in enumerate(mentions):
            _validate_mention(url, index, mention, normalized_bodies[url], report)
    return report
