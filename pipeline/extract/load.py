"""Turn a validated mentions file into ``cafe_mentions`` rows and idempotent SQL.

Pure: no network and no Supabase client. Mentions never create cafes.

``build_mention_rows`` matches every valid mention with
``pipeline.matching.mention_match`` and builds one ``MentionRow`` per
``(document_id, mention_key)`` (a second mention with the same key in one document
adds only the attributes the first lacked). Attributes are stored as
``{attr: {"value", "evidence"}}``, plus ``"scope": "list"`` on a list-scoped
attribute; the ``evidence`` column holds the first attribute's quote. A venue-only
mention (task 55) gets ``attributes = {}`` and its own venue line as ``evidence``
(when its key also has attributed mentions, the first attribute's quote wins).

Review documents (task 38): a ``documents`` row with ``source_type = 'review'`` is
about one known cafe, its ``raw_meta.cafe_id``. ``build_mention_rows`` takes those as
``document_cafes`` (document id -> cafe id) and skips the matcher for their mentions:
each row gets that cafe_id, ``match_score`` 100, no candidates, ``needs_review``
false and ``match_reasons = {"rule": "review_document"}``. The negation and weak
venue line guards below still apply, since they judge the text, not the match.
``review_document`` is in ``PROTECTED_RULES``, so ``pipeline.extract.rematch`` never
re-matches those rows.

Negation guard: when ``no``, ``not``, ``never``, ``without``, ``zero`` or any word
ending in ``n't`` is among the ``NEGATION_WINDOW_WORDS`` words before an attribute's
evidence in the body, the mention is kept but ``needs_review`` is set and
``match_reasons["negation_nearby"]`` lists the attributes.

Weak venue lines (task 57): a venue-only row (``attributes == {}``) gets
``needs_review`` when its line is little more than the name (fewer than
``VENUE_LINE_MIN_WORDS`` word tokens left once the name is removed) or when its
``sentiment`` is ``"positive"`` while the line holds a negation word outside the
name, since the sentiment then rests on no quote. ``match_reasons["weak_venue_line"]``
lists ``"name_only"`` and/or ``"negated_positive"``; matching is unchanged.

Handle-named venues (task 67): when a row's stored ``evidence`` (a venue-only row's
line, or an attributed row's first quote) names the cafe only by an ``@handle`` or
``#hashtag`` that also passes ``handle_is_cafe`` against the unflagged names of ``cafes``
(``pipeline.extract.mentions.name_from_handle``),
``match_reasons["name_from_handle"]`` holds the handle exactly as the line writes it
("@partnerscoffee"). ``raw_name``, ``mention_key`` and the match still come from
``cafe_name``, and the handle counts as the name for the weak venue line check, where
other ``#hashtags`` are not words.

``render_mentions_sql`` returns statements to run in order, each safe to re-run:

1. ``insert into cafe_mentions (...) values ... on conflict (document_id,
   mention_key) where mention_key is not null do update`` (the unique index is
   partial). The update refreshes attributes, sentiment, evidence,
   extractor_version, the match fields and ``updated_at = now()``, except that
   ``cafe_id``, ``needs_review`` and the match fields are left alone on rows whose
   ``match_reasons->>'rule' = 'human'`` (set by a later review tool). On the other
   rows ``match_candidates`` keeps the stored entries whose ``reason`` is
   ``legacy_link`` (task 35) first, except an entry whose cafe is flagged
   ``cafes.match_exclude = 'not_a_cafe'`` (task 75, as ``pipeline.extract.rematch``
   does), then the fresh candidates, leaving out a fresh entry for a cafe_id a stored
   ``legacy_link`` entry already names.
2. ``update documents set processed_at = now() where id in (...)`` (``documents`` has
   no ``updated_at`` column), leaving out ``unprocessed_document_ids``.

Literals come from ``pipeline.places.sql``; rows are ordered by
``(document_id, mention_key)`` so the output is byte-identical for the same input.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from pipeline.extract.mentions import (
    AttributeEntry,
    ValidationReport,
    ValidMention,
    evidence_spans,
    mention_key,
    name_from_handle,
    normalize_for_evidence,
    strip_name,
    words_besides_name,
)
from pipeline.matching.cafe_match import NOT_A_CAFE, ExistingCafe, handle_names
from pipeline.matching.mention_match import build_index, match_mention
from pipeline.places.sql import (
    MAX_STATEMENT_BYTES,
    float_literal,
    int_literal,
    jsonb_literal,
    text_literal,
)

NEGATION_WINDOW_WORDS = 4
NEGATION_WORDS: frozenset[str] = frozenset(
    {"no", "not", "never", "without", "zero", "isn't", "doesn't", "don't", "can't", "won't"}
)
NEGATION_REASON = "negation_nearby"
VENUE_LINE_MIN_WORDS = 3
WEAK_VENUE_LINE_REASON = "weak_venue_line"
NAME_FROM_HANDLE_REASON = "name_from_handle"
REVIEW_DOCUMENT_RULE = "review_document"
HUMAN_RULE = "human"
# Rules whose match no automatic re-match may change: a human decision, or the cafe a
# review document is about (task 38). ``pipeline.extract.rematch`` skips them. The
# upsert below guards only ``human``: a review document's own reload recomputes
# ``review_document`` with the same cafe, and no other document shares its rows.
PROTECTED_RULES: frozenset[str] = frozenset({HUMAN_RULE, REVIEW_DOCUMENT_RULE})
ROWS_PER_STATEMENT = 200

COLUMNS: tuple[str, ...] = (
    "document_id",
    "cafe_id",
    "raw_name",
    "location_hint",
    "attributes",
    "sentiment",
    "evidence",
    "extractor_version",
    "mention_key",
    "match_score",
    "match_reasons",
    "match_candidates",
    "needs_review",
)
_ALWAYS_UPDATED = ("attributes", "sentiment", "evidence", "extractor_version")
_MATCH_FIELDS = ("cafe_id", "match_score", "match_reasons", "match_candidates", "needs_review")
_HUMAN_GUARD = f"cafe_mentions.match_reasons->>'rule' = '{HUMAN_RULE}'"
LEGACY_LINK_REASON = "legacy_link"
# Stored ``legacy_link`` candidates (task 35) first, minus those whose cafe is flagged
# not_a_cafe (task 75), then the fresh ones whose cafe_id is not already among them.
# The where clauses hold no parentheses on purpose.
_LEGACY_FIRST_CANDIDATES = (
    "coalesce((select jsonb_agg(s.e order by s.n)"
    " from jsonb_array_elements(cafe_mentions.match_candidates) with ordinality as s(e, n)"
    " left join cafes c on c.id::text = s.e->>'cafe_id'"
    f" and c.match_exclude = '{NOT_A_CAFE}'"
    f" where s.e->>'reason' = '{LEGACY_LINK_REASON}' and c.id is null), '[]'::jsonb)"
    " || coalesce((select jsonb_agg(x.f order by x.m)"
    " from jsonb_array_elements(excluded.match_candidates) with ordinality as x(f, m)"
    " left join jsonb_array_elements(cafe_mentions.match_candidates) as l(e)"
    f" on l.e->>'reason' = '{LEGACY_LINK_REASON}' and l.e->'cafe_id' = x.f->'cafe_id'"
    " where l.e is null), '[]'::jsonb)"
)
_FRESH: dict[str, str] = {"match_candidates": _LEGACY_FIRST_CANDIDATES}
_WORDS = re.compile(r"\w+(?:'\w+)*")
_HASHTAG = re.compile(r"#\w+")


@dataclass(frozen=True)
class MentionRow:
    """One ``cafe_mentions`` row as it will be upserted."""

    document_id: int
    cafe_id: int | None
    raw_name: str
    location_hint: str | None
    attributes: dict[str, AttributeEntry] = field(hash=False)
    sentiment: str
    evidence: str | None
    extractor_version: str | None
    mention_key: str
    match_score: float
    match_reasons: dict[str, object] = field(hash=False)
    match_candidates: list[dict[str, object]] = field(hash=False)
    needs_review: bool


def _is_negation(word: str) -> bool:
    return word in NEGATION_WORDS or word.endswith("n't")


def negated(body: str, evidence: str) -> bool:
    """Whether a negation word is among the few words before any occurrence of ``evidence``."""
    text = normalize_for_evidence(body)
    for start, _end in evidence_spans(text, evidence):
        words = _WORDS.findall(text[:start].casefold())[-NEGATION_WINDOW_WORDS:]
        if any(_is_negation(w) for w in words):
            return True
    return False


def _hashtag_words(line: str, cafe_name: str) -> int:
    """``\\w+`` runs of the ``#hashtags`` left in ``line`` once the name is removed."""
    return sum(
        len(re.findall(r"\w+", tag)) for tag in _HASHTAG.findall(strip_name(line, cafe_name))
    )


def weak_venue_line(line: str, cafe_name: str, sentiment: str) -> list[str]:
    """Why a venue-only ``line`` needs review: ``name_only``, ``negated_positive``, or none."""
    weak: list[str] = []
    # Other hashtags are not words: "#partnerscoffee #nyccoffee #coffeetime" is the name.
    if words_besides_name(line, cafe_name) - _hashtag_words(line, cafe_name) < VENUE_LINE_MIN_WORDS:
        weak.append("name_only")
    # Negations inside the name ("Can't Stop Cafe") say nothing about the sentiment.
    words = _WORDS.findall(normalize_for_evidence(strip_name(line, cafe_name)).casefold())
    if sentiment == "positive" and any(_is_negation(w) for w in words):
        weak.append("negated_positive")
    return weak


def build_mention_rows(
    report: ValidationReport,
    documents: Mapping[str, tuple[int, str]],
    cafes: Iterable[ExistingCafe],
    document_cafes: Mapping[int, int] | None = None,
) -> list[MentionRow]:
    """One row per ``(document_id, mention_key)`` for the report's valid mentions.

    ``documents`` maps ``document_url`` to ``(document id, body)``; a valid mention
    whose url is missing there raises ``ValueError``. ``document_cafes`` maps the id
    of a review document to its cafe; its mentions bypass the matcher.
    """
    known = document_cafes or {}
    cafe_list = list(cafes)
    index = build_index(cafe_list)
    cafe_names = handle_names(cafe_list)  # flagged rows never name a venue (task 71)
    grouped: dict[tuple[int, str], tuple[ValidMention, dict[str, AttributeEntry], str]] = {}
    venue_lines: dict[tuple[int, str], str] = {}
    for mention in report.valid_mentions:
        if mention.document_url not in documents:
            raise ValueError(f"no document id for {mention.document_url}")
        document_id, body = documents[mention.document_url]
        key = mention_key(mention.cafe_name, mention.location_hint)
        _first, attributes, _body = grouped.setdefault((document_id, key), (mention, {}, body))
        if mention.evidence is not None:
            venue_lines.setdefault((document_id, key), mention.evidence)
        for name, entry in mention.attributes.items():
            # A copy keeps "scope" (task 51) along with value and evidence.
            attributes.setdefault(name, entry.copy())
    rows: list[MentionRow] = []
    for (document_id, key), (mention, attributes, body) in grouped.items():
        cafe_id: int | None
        candidates: list[dict[str, object]]
        if document_id in known:
            cafe_id, score, needs_review = known[document_id], 100.0, False
            reasons: dict[str, object] = {"rule": REVIEW_DOCUMENT_RULE}
            candidates = []
        else:
            result = match_mention(mention, index)
            cafe_id, score, needs_review = result.cafe_id, float(result.score), result.needs_review
            reasons = dict(result.reasons)
            candidates = list(result.candidates)
        negations = [name for name, entry in attributes.items() if negated(body, entry["evidence"])]
        if negations:
            reasons[NEGATION_REASON] = negations
            needs_review = True
        first = next(iter(attributes.values()), None)
        venue_line = venue_lines.get((document_id, key))
        quote = venue_line if first is None else first["evidence"]
        handle = None if quote is None else name_from_handle(quote, mention.cafe_name, cafe_names)
        if handle is not None:
            reasons[NAME_FROM_HANDLE_REASON] = handle
        if first is None and venue_line is not None:
            weak = weak_venue_line(venue_line, mention.cafe_name, mention.sentiment)
            if weak:
                reasons[WEAK_VENUE_LINE_REASON] = weak
                needs_review = True
        rows.append(
            MentionRow(
                document_id=document_id,
                cafe_id=cafe_id,
                raw_name=mention.cafe_name,
                location_hint=mention.location_hint,
                attributes=attributes,
                sentiment=mention.sentiment,
                evidence=venue_line if first is None else first["evidence"],
                extractor_version=report.extractor_version,
                mention_key=key,
                match_score=score,
                match_reasons=reasons,
                match_candidates=candidates,
                needs_review=needs_review,
            )
        )
    return rows


def _values(row: MentionRow) -> str:
    return (
        f"({int_literal(row.document_id)}, {int_literal(row.cafe_id)}, "
        f"{text_literal(row.raw_name)}, {text_literal(row.location_hint)}, "
        f"{jsonb_literal(dict(row.attributes))}, {text_literal(row.sentiment)}, "
        f"{text_literal(row.evidence)}, {text_literal(row.extractor_version)}, "
        f"{text_literal(row.mention_key)}, {float_literal(row.match_score)}::real, "
        f"{jsonb_literal(row.match_reasons)}, {jsonb_literal(row.match_candidates)}, "
        f"{'true' if row.needs_review else 'false'})"
    )


def _set_clause() -> str:
    parts = [f"{c} = excluded.{c}" for c in _ALWAYS_UPDATED]
    parts += [
        f"{c} = case when {_HUMAN_GUARD} then cafe_mentions.{c}"
        f" else {_FRESH.get(c, f'excluded.{c}')} end"
        for c in _MATCH_FIELDS
    ]
    parts.append("updated_at = now()")
    return ",\n  ".join(parts)


def _insert_statement(values: Sequence[str]) -> str:
    return (
        f"insert into cafe_mentions ({', '.join(COLUMNS)})\nvalues\n"
        + ",\n".join(values)
        + "\non conflict (document_id, mention_key) where mention_key is not null"
        + " do update set\n  "
        + _set_clause()
        + ";"
    )


def _pack(values: Sequence[str], rows_per_statement: int = ROWS_PER_STATEMENT) -> list[str]:
    if rows_per_statement < 1:
        raise ValueError("rows_per_statement must be at least 1")
    statements: list[str] = []
    batch: list[str] = []
    size = 0
    for value in values:
        n = len(value.encode("utf-8")) + 2
        if n >= MAX_STATEMENT_BYTES // 2:
            raise ValueError("one mention row is too large for a statement")
        if batch and (len(batch) >= rows_per_statement or size + n >= MAX_STATEMENT_BYTES // 2):
            statements.append(_insert_statement(batch))
            batch, size = [], 0
        batch.append(value)
        size += n
    if batch:
        statements.append(_insert_statement(batch))
    return statements


def render_mentions_sql(
    rows: Sequence[MentionRow],
    processed_document_ids: Iterable[int] = (),
    rows_per_statement: int = ROWS_PER_STATEMENT,
    unprocessed_document_ids: Iterable[int] = (),
) -> list[str]:
    """Statements upserting ``rows`` and marking their documents processed.

    Each insert holds at most ``rows_per_statement`` rows (and stays under the byte
    limit); a value below 1 raises ``ValueError``.

    ``processed_document_ids`` adds documents that have no row, such as one that
    named no cafe, to the ``processed_at`` update. Do not pass a document whose
    mentions were all dropped: it should be read again once the extraction is fixed.
    ``unprocessed_document_ids`` are left out of the update even when they have rows,
    such as a document whose attributes all failed but whose venue lines passed
    (task 57): its rows are upserted and it is read again.
    """
    ordered = sorted(rows, key=lambda r: (r.document_id, r.mention_key))
    statements = _pack([_values(r) for r in ordered], rows_per_statement)
    ids = sorted(
        ({r.document_id for r in rows} | set(processed_document_ids))
        - set(unprocessed_document_ids)
    )
    if ids:
        id_list = ", ".join(int_literal(i) for i in ids)
        statements.append(f"update documents set processed_at = now() where id in ({id_list});")
    return statements
