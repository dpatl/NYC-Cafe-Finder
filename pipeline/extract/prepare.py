"""Turn the agent's mentions file plus database snapshots into ``cafe_mentions`` SQL.

Usage::

    python -m pipeline.extract.prepare --mentions <mentions.json> \\
        --documents <documents.json> --cafes <cafes.json> --out <dir> \\
        [--rows-per-statement N] [--extractor-version agent-<model>-v<N>]

``--mentions`` is a ``MentionsFile`` (see ``pipeline.extract.mentions``). It is
validated against the document bodies, each valid mention is matched to ``cafes``
(``pipeline.matching.mention_match``) and the rows are rendered by
``pipeline.extract.load``. No network and no database access: apply the SQL with the
Supabase MCP ``execute_sql``, files in order.

``--rows-per-statement`` caps the rows in each insert (default
``ROWS_PER_STATEMENT``, 200); agent runs through ``execute_sql`` need small
statements (the pilot used 8).

``--extractor-version`` sets the ``extractor_version`` stored on every row
(default: the file's own ``extractor_version``). The file keeps its
``agent-<model>-v1`` format; a re-extraction generation names itself here, such as
``agent-claude-opus-5-5-v2`` (task 59), so its rows, including rows the upsert
updates in place, can be told apart from earlier ones. The value must match
``agent-<model>-v<N>`` (``STORED_EXTRACTOR_VERSION``), else exit 2.

``--out`` receives ``0001.sql``, ``0002.sql``, ... (one idempotent statement each;
earlier numbered ``.sql`` files there are removed first), ``stats.json`` and
``errors.json`` (every validation error, in file order). ``stats.json`` holds
``valid`` and ``dropped`` (mentions kept and dropped), ``venue_only`` (kept
mentions with no attribute, also counted in ``valid``), ``attributes_total``,
``attributes_invalid``, ``venue_line_errors`` (rejected venue lines of
venue-only mentions, task 57), ``errors_by_reason`` (reason code -> count; log these in
``factory_runs.metadata`` for the extraction run), ``auto_matched``, ``review``
(needs review, with a suggested cafe), ``unmatched`` (no cafe), ``rows``,
``documents_processed`` (marked ``processed_at`` by the SQL),
``documents_unprocessed`` (urls of documents that listed mentions but kept none,
or whose kept mentions are all venue-only while some attribute failed (task 57):
they stay unprocessed so they are read again after the extraction is fixed; the
venue-only rows are still written),
``unresolved_hints`` (``location_hint`` text of kept mentions that names no known
neighbourhood or borough -> count; candidates for new aliases) and ``statements``.
One JSON summary line goes to stdout.

Exit codes:

- 0: SQL written.
- 1: the mentions file was rejected (``invalid_file``, ``wrong_vocab_version``,
  ``duplicate_document_url``) or more than ``MAX_INVALID_SHARE`` of what it
  checked is invalid: ``(attributes_invalid + venue-line errors) /
  (attributes_total + venue lines checked)``, where venue lines checked are the
  venue-line errors plus the kept venue-only mentions (task 57). ``stats.json``
  and ``errors.json`` are written but no SQL: fix the extraction and run again.
- 2: an input is missing or is not the JSON described here; nothing is written.

``--documents`` is the output of this query (the documents the agent read), saved
as JSON::

    select coalesce(json_agg(json_build_object('id', id, 'url', url, 'body', body,
        'source_type', source_type, 'raw_meta', raw_meta)
        order by id), '[]'::json)
    from documents
    where processed_at is null;

``source_type`` and ``raw_meta`` are optional; ``source_name`` may be added (task 78).

Locators (task 78): every attribute of every rendered row gets
``attributes.<attr>.locator`` as ``pipeline.provenance.locator.locate_quote`` computes
it from the document body (``found``, ``section``, a Reddit comment's
``comment_permalink``, and ``request_key`` from the document's
``raw_meta.section_requests``). Value and evidence are left as they are; the upsert's
update refreshes ``attributes``, so a re-extracted mention gets its locator too. Export
``source_type`` (and ``source_name``) so the section rules know the layout; without
them the body is read as a blog ``post``. A row with ``source_type = 'review'``
and an integer ``raw_meta.cafe_id`` is a review document (task 38): its mentions are
not matched but take that cafe (``pipeline.extract.load``, rule
``review_document``). A review row without an integer ``cafe_id`` exits 2, and so does a
row whose url holds ``#reviews-`` (the reviews converter's url) but that has no
``source_type``: an export without the column must not send review mentions through the
matcher.

``--cafes`` is the output of this query, saved as JSON::

    select coalesce(json_agg(json_build_object(
        'id', id, 'name', name, 'address', address, 'phone', phone,
        'website', website, 'latitude', latitude, 'longitude', longitude,
        'borough', borough, 'match_exclude', match_exclude)
        order by id), '[]'::json)
    from cafes;

``match_exclude`` (task 71) is optional: a ``not_a_cafe`` row is never matched and a
``generic_name`` row never auto-matched (``pipeline.matching.mention_match``), and
neither names a venue by handle (``pipeline.matching.cafe_match.handle_names``). An
export without the column treats every row as a cafe.

Keep inputs and output in a scratch directory outside the repo.
"""

from __future__ import annotations

import argparse
import dataclasses
import json
import re
import sys
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass
from pathlib import Path

from pipeline.extract.load import (
    ROWS_PER_STATEMENT,
    MentionRow,
    build_mention_rows,
    render_mentions_sql,
)
from pipeline.extract.mentions import (
    DUPLICATE_DOCUMENT_URL,
    INVALID_FILE,
    WRONG_VOCAB_VERSION,
    AttributeEntry,
    ValidationReport,
    validate,
)
from pipeline.matching.cafe_match import MATCH_EXCLUDE_VALUES, ExistingCafe, handle_names
from pipeline.matching.neighborhoods import resolve_hint
from pipeline.provenance.locator import locate_quote

EXIT_OK = 0
EXIT_REJECTED = 1
EXIT_USAGE = 2
MAX_INVALID_SHARE = 0.20
STORED_EXTRACTOR_VERSION = re.compile(r"agent-[A-Za-z0-9][A-Za-z0-9._-]*-v[1-9][0-9]*")
REVIEWS_URL_MARK = "#reviews-"
FILE_REJECTION_REASONS: frozenset[str] = frozenset(
    {INVALID_FILE, WRONG_VOCAB_VERSION, DUPLICATE_DOCUMENT_URL}
)


class InputError(Exception):
    """An input file is unreadable or not in the documented shape."""


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m pipeline.extract.prepare",
        description="Validate agent mentions and render cafe_mentions upsert SQL.",
    )
    parser.add_argument("--mentions", type=Path, required=True)
    parser.add_argument("--documents", type=Path, required=True)
    parser.add_argument("--cafes", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument(
        "--rows-per-statement",
        type=_positive_int,
        default=ROWS_PER_STATEMENT,
        metavar="N",
        help=f"at most N cafe_mentions rows per insert statement (default {ROWS_PER_STATEMENT})",
    )
    parser.add_argument(
        "--extractor-version",
        type=_stored_extractor_version,
        default=None,
        metavar="VERSION",
        help="extractor_version stored on every row, agent-<model>-v<N> (default: the file's)",
    )
    return parser


def _stored_extractor_version(text: str) -> str:
    if not STORED_EXTRACTOR_VERSION.fullmatch(text):
        raise argparse.ArgumentTypeError(f"must look like agent-<model>-v<N>: {text!r}")
    return text


def _positive_int(text: str) -> int:
    try:
        value = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not an integer: {text!r}") from None
    if value < 1:
        raise argparse.ArgumentTypeError("must be at least 1")
    return value


def _load_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise InputError(f"{path.name}: {type(exc).__name__}") from exc


def _rows(data: object, name: str) -> list[Mapping[str, object]]:
    if not isinstance(data, list) or not all(isinstance(r, Mapping) for r in data):
        raise InputError(f"{name}: expected a JSON array of objects")
    return list(data)


def _int(value: object, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise InputError(f"{name}: expected an integer id")
    return value


def _opt_str(row: Mapping[str, object], key: str) -> str | None:
    value = row.get(key)
    return value if isinstance(value, str) else None


def _opt_float(row: Mapping[str, object], key: str) -> float | None:
    value = row.get(key)
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def read_documents(data: object) -> tuple[dict[str, object], dict[str, tuple[int, str]]]:
    """``(bodies for validate, url -> (id, body) for rows with a text body)``."""
    bodies: dict[str, object] = {}
    documents: dict[str, tuple[int, str]] = {}
    for row in _rows(data, "documents"):
        url = _opt_str(row, "url")
        if url is None:
            raise InputError("documents: row without a url")
        if url in bodies:
            raise InputError("documents: repeated url")
        doc_id = _int(row.get("id"), "documents")
        body = row.get("body")
        bodies[url] = body
        if isinstance(body, str):
            documents[url] = (doc_id, body)
    return bodies, documents


@dataclass(frozen=True)
class LocatorContext:
    """What ``locate_quote`` needs about a document besides the quote."""

    body: str
    source_type: str
    source_name: str
    section_requests: Mapping[str, object]


def read_locator_context(data: object) -> dict[int, LocatorContext]:
    """Document id -> ``LocatorContext`` for the export's rows with a text body."""
    out: dict[int, LocatorContext] = {}
    for row in _rows(data, "documents"):
        body = row.get("body")
        if not isinstance(body, str):
            continue
        meta = row.get("raw_meta")
        requests = meta.get("section_requests") if isinstance(meta, Mapping) else None
        out[_int(row.get("id"), "documents")] = LocatorContext(
            body=body,
            source_type=_opt_str(row, "source_type") or "",
            source_name=_opt_str(row, "source_name") or "",
            section_requests=requests if isinstance(requests, Mapping) else {},
        )
    return out


def add_locators(
    rows: Sequence[MentionRow], contexts: Mapping[int, LocatorContext]
) -> list[MentionRow]:
    """``rows`` with ``locator`` set on every attribute (value and evidence untouched)."""
    out: list[MentionRow] = []
    for row in rows:
        context = contexts.get(row.document_id)
        if context is None or not row.attributes:
            out.append(row)
            continue
        attributes: dict[str, AttributeEntry] = {}
        for name, entry in row.attributes.items():
            located = entry.copy()
            located["locator"] = locate_quote(
                body=context.body,
                quote=entry["evidence"],
                source_type=context.source_type,
                source_name=context.source_name,
                section_requests=context.section_requests,
            )
            attributes[name] = located
        out.append(dataclasses.replace(row, attributes=attributes))
    return out


def read_review_cafes(data: object) -> dict[int, int]:
    """Document id -> ``raw_meta.cafe_id`` for the export's review documents."""
    out: dict[int, int] = {}
    for row in _rows(data, "documents"):
        source_type = row.get("source_type")
        url = row.get("url")
        if source_type is None and isinstance(url, str) and REVIEWS_URL_MARK in url:
            raise InputError("documents: reviews url without source_type; export source_type")
        if source_type != "review":
            continue
        meta = row.get("raw_meta")
        cafe_id = meta.get("cafe_id") if isinstance(meta, Mapping) else None
        out[_int(row.get("id"), "documents")] = _int(cafe_id, "documents: review cafe_id")
    return out


def read_cafes(data: object) -> list[ExistingCafe]:
    """``ExistingCafe`` rows (``borough`` and ``match_exclude`` optional) from the export."""
    out: list[ExistingCafe] = []
    for row in _rows(data, "cafes"):
        name = _opt_str(row, "name")
        if name is None:
            raise InputError("cafes: cafe without a name")
        exclude = row.get("match_exclude")
        if exclude is not None and exclude not in MATCH_EXCLUDE_VALUES:
            raise InputError("cafes: match_exclude must be null, not_a_cafe or generic_name")
        out.append(
            ExistingCafe(
                id=_int(row.get("id"), "cafes"),
                name=name,
                address=_opt_str(row, "address"),
                phone=_opt_str(row, "phone"),
                website=_opt_str(row, "website"),
                latitude=_opt_float(row, "latitude"),
                longitude=_opt_float(row, "longitude"),
                borough=_opt_str(row, "borough"),
                match_exclude=_opt_str(row, "match_exclude"),
            )
        )
    return out


def _mention_counts(file: object) -> tuple[int, int]:
    """``(mentions, attributes)`` listed in the file, however malformed."""
    mentions = attributes = 0
    documents = file.get("documents") if isinstance(file, Mapping) else None
    for document in documents if isinstance(documents, list) else []:
        entries = document.get("mentions") if isinstance(document, Mapping) else None
        for mention in entries if isinstance(entries, list) else []:
            mentions += 1
            attrs = mention.get("attributes") if isinstance(mention, Mapping) else None
            attributes += len(attrs) if isinstance(attrs, Mapping) else 0
    return mentions, attributes


def _fail(code: int, message: str) -> int:
    print(f"error: {message}", file=sys.stderr)
    return code


def _write_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def _unprocessed(file: object, report: ValidationReport) -> list[str]:
    """Urls of accepted documents to read again, in file order.

    A document is read again when it listed mentions but kept none, or when every
    kept mention is venue-only while some attribute of it failed.
    """
    listed: set[str] = set()
    documents = file.get("documents") if isinstance(file, Mapping) else None
    for document in documents if isinstance(documents, list) else []:
        if isinstance(document, Mapping):
            url, mentions = document.get("document_url"), document.get("mentions")
            if isinstance(url, str) and isinstance(mentions, list) and mentions:
                listed.add(url)
    kept = {m.document_url for m in report.valid_mentions}
    attributed = {m.document_url for m in report.valid_mentions if not m.venue_only}
    attribute_errors = {e.document_url for e in report.errors if e.attribute is not None}
    return [
        u
        for u in report.document_urls
        if u in listed and (u not in kept or (u in attribute_errors and u not in attributed))
    ]


def _unresolved_hints(report: ValidationReport) -> dict[str, int]:
    hints = Counter(
        m.location_hint
        for m in report.valid_mentions
        if m.location_hint is not None and resolve_hint(m.location_hint) is None
    )
    return dict(sorted(hints.items()))


def _invalid_share(stats: Mapping[str, object]) -> float:
    """Invalid share of attributes and venue lines together (task 57)."""
    attributes_total = stats["attributes_total"]
    attributes_invalid = stats["attributes_invalid"]
    venue_only = stats["venue_only"]
    venue_errors = stats["venue_line_errors"]
    assert isinstance(attributes_total, int) and isinstance(attributes_invalid, int)
    assert isinstance(venue_only, int) and isinstance(venue_errors, int)
    checked = attributes_total + venue_errors + venue_only
    return (attributes_invalid + venue_errors) / checked if checked else 0.0


def _stats(
    file: object, report: ValidationReport, rows: Sequence[MentionRow], statements: int
) -> dict[str, object]:
    mentions, attributes = _mention_counts(file)
    kept = sum(len(m.attributes) for m in report.valid_mentions)
    by_reason = Counter(e.reason for e in report.errors)
    return {
        "valid": len(report.valid_mentions),
        "dropped": max(0, mentions - len(report.valid_mentions)),
        "venue_only": sum(1 for m in report.valid_mentions if m.venue_only),
        "attributes_total": attributes,
        "attributes_invalid": max(0, attributes - kept),
        "venue_line_errors": sum(1 for e in report.errors if e.is_venue_line_error),
        "errors_by_reason": dict(sorted(by_reason.items())),
        "auto_matched": sum(1 for r in rows if not r.needs_review),
        "review": sum(1 for r in rows if r.needs_review and r.cafe_id is not None),
        "unmatched": sum(1 for r in rows if r.cafe_id is None),
        "rows": len(rows),
        "documents_processed": len(report.document_urls) - len(_unprocessed(file, report)),
        "documents_unprocessed": _unprocessed(file, report),
        "unresolved_hints": _unresolved_hints(report),
        "statements": statements,
    }


def main(argv: Sequence[str] | None = None) -> int:
    """Run the tool; returns the exit code."""
    args = _parser().parse_args(argv)
    for flag, path in (
        ("--mentions", args.mentions),
        ("--documents", args.documents),
        ("--cafes", args.cafes),
    ):
        if not path.is_file():
            return _fail(EXIT_USAGE, f"{flag} is not a file")
    if args.out.exists() and not args.out.is_dir():
        return _fail(EXIT_USAGE, "--out is not a directory")

    try:
        file = _load_json(args.mentions)
        documents_data = _load_json(args.documents)
        bodies, documents = read_documents(documents_data)
        review_cafes = read_review_cafes(documents_data)
        cafes = read_cafes(_load_json(args.cafes))
    except InputError as exc:
        return _fail(EXIT_USAGE, str(exc))

    # Task 67 round 2: a handle names a venue only when it is a cafe of this list; task 71
    # leaves out flagged (non-cafe and generic-name) rows.
    report = validate(file, bodies, handle_names(cafes))
    if args.extractor_version is not None and report.extractor_version is not None:
        report = dataclasses.replace(report, extractor_version=args.extractor_version)
    rows = build_mention_rows(report, documents, cafes, review_cafes)
    rows = add_locators(rows, read_locator_context(documents_data))
    unprocessed = set(_unprocessed(file, report))
    processed = [
        documents[u][0] for u in report.document_urls if u in documents and u not in unprocessed
    ]
    unprocessed_ids = [documents[u][0] for u in unprocessed if u in documents]
    stats = _stats(file, report, rows, 0)
    rejected = any(e.reason in FILE_REJECTION_REASONS for e in report.errors)
    too_many_invalid = _invalid_share(stats) > MAX_INVALID_SHARE
    ok = not rejected and not too_many_invalid
    statements: list[str] = []
    if ok:
        try:
            statements = render_mentions_sql(
                rows, processed, args.rows_per_statement, unprocessed_ids
            )
        except ValueError as exc:
            return _fail(EXIT_USAGE, str(exc))
        stats["statements"] = len(statements)

    args.out.mkdir(parents=True, exist_ok=True)
    for old in args.out.glob("[0-9][0-9][0-9][0-9].sql"):
        old.unlink()
    for i, statement in enumerate(statements, start=1):
        (args.out / f"{i:04d}.sql").write_text(statement + "\n", encoding="utf-8")
    _write_json(args.out / "stats.json", stats)
    _write_json(args.out / "errors.json", [asdict(e) for e in report.errors])
    summary: dict[str, object] = {"ok": ok, "files": len(statements), "stats": stats}
    if rejected:
        summary["problem"] = "mentions file rejected; see errors.json"
    elif too_many_invalid:
        summary["problem"] = (
            f"more than {MAX_INVALID_SHARE:.0%} of attributes and venue lines are invalid"
        )
    print(json.dumps(summary, sort_keys=True))
    return EXIT_OK if ok else EXIT_REJECTED


if __name__ == "__main__":
    sys.exit(main())
