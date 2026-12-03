"""Render ``DocumentRow`` values as idempotent ``documents`` upserts (pure; no database).

Each statement is ``insert into documents (...) values ... on conflict (url) do
update set ... where documents.content_hash is distinct from excluded.content_hash and
<DOWNGRADE_GUARD>``:
an unchanged document is left untouched, a changed one gets the new content and
``processed_at = null`` so extraction picks it up again. ``id`` and ``collected_at``
are left to the database (``documents`` has no ``updated_at``). An existing
``creator_id`` or ``published_at`` is kept when the new row has none.

Literals come from ``pipeline.places.sql`` (one escaping implementation): NUL
characters and non-finite json numbers raise ``ValueError``. A statement holds at
most ``batch_size`` rows and stays under ``MAX_STATEMENT_BYTES``. Two rows with the
same url in one call raise ``ValueError`` (Postgres refuses to update one row twice
in a statement). A row whose body is empty or whitespace only raises ``ValueError``
for every kind: upserting it would wipe a stored body and reset ``processed_at``.
Callers drop such rows first with ``split_empty_bodies`` and count them.

Never downgrade (task 50). A refetch can carry less than is stored: a Reddit thread
with 2 of its 200 comments, or a TikTok post re-run without its transcript. Two
layers stop it from replacing the richer row:

- ``should_replace(stored, new)`` compares a row with its stored export (see
  ``pipeline.harvest.prepare --stored``); callers drop refused rows and count them.
- The do-update ``where`` clause always carries ``DOWNGRADE_GUARD`` as well, so a
  downgrade cannot land even when no export was passed: the update is skipped when
  both rows have a numeric ``raw_meta.comments_kept`` and the new one is lower, or
  when the stored ``raw_meta.has_transcript`` is ``true`` and the new one is not.
  Both are null-safe: rows whose ``raw_meta`` lacks the keys (loaded before task 47
  or task 30) are guarded by the content hash alone. The SQL guard reads only
  ``raw_meta``; ``should_replace`` also counts a ``Transcript:`` section in a stored
  body that has no ``has_transcript`` key.

Allowed downgrades (task 54). A refetch can be right to carry less: comments their
authors deleted or mods removed, or a wrong transcript. ``render_documents_sql(rows,
guard_downgrades=False)`` renders those rows with the content-hash guard only; prepare
uses it for the urls named in ``--allow-downgrade-urls``, in statements of their own.

No "materially shorter body" rule: body length moves for legitimate reasons (an
edited caption, privacy scrubbing, a thread whose kept comments were replaced by
better-scored ones), so any threshold would either refuse real updates or let real
downgrades through. The ``raw_meta`` signals say what was lost directly.

Provenance (task 78). Every row names the ``harvest_requests`` row that produced its
body by ``DocumentRow.harvest_request_key``; ``render_documents_sql`` raises
``ValueError`` (naming the url) for a row without one, unless called with
``allow_legacy=True`` (only for re-renders of rows whose acquisition was never
recorded). The insert sets ``harvest_request_id`` from ``harvest_requests.request_key``
(the request row must be inserted first: ``pipeline.harvest.prepare`` leads each file
with it; a key with no row makes the statement fail with an error naming the key, so
nothing is written), and the guarded update sets it again, so a rewritten body always
points at the request that wrote it; an unchanged body or a refused downgrade keeps its
link. Task 80: a legacy row (no key, ``allow_legacy=True``) that rewrites the body sets
``harvest_request_id`` to NULL, since no recorded request produced the new body (task 78
kept the old, now stale, link). ``raw_meta`` is rendered through the shared provenance
scrubber (``pipeline.provenance.scrub.scrub``), as ``make_row`` already applies it.
``account_handle`` / ``account_url`` are filled only while both are empty, so a value set
by hand or a backfill is kept.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence

from pipeline.harvest.document import DocumentRow, content_hash
from pipeline.places.sql import int_literal, jsonb_literal, text_literal
from pipeline.provenance.scrub import scrub

# Hard limit is 1.5 MB per statement; stay well below it.
MAX_STATEMENT_BYTES = 1_000_000
COLUMNS = (
    "source_type",
    "source_name",
    "url",
    "creator_id",
    "title",
    "body",
    "published_at",
    "media_kind",
    "raw_meta",
    "content_hash",
    "harvest_request_id",
    "account_handle",
    "account_url",
)
_HEAD = f"insert into documents ({', '.join(COLUMNS)})\nvalues\n"
_TAIL = (
    "\non conflict (url) do update set"
    " source_type = excluded.source_type,"
    " source_name = excluded.source_name,"
    " creator_id = coalesce(excluded.creator_id, documents.creator_id),"
    " title = excluded.title,"
    " body = excluded.body,"
    " published_at = coalesce(excluded.published_at, documents.published_at),"
    " media_kind = excluded.media_kind,"
    " raw_meta = excluded.raw_meta,"
    " content_hash = excluded.content_hash,"
    " harvest_request_id = excluded.harvest_request_id,"
    " account_handle = case when documents.account_handle is null"
    " and documents.account_url is null then excluded.account_handle"
    " else documents.account_handle end,"
    " account_url = case when documents.account_handle is null"
    " and documents.account_url is null then excluded.account_url"
    " else documents.account_url end,"
    " processed_at = null\n"
    "where documents.content_hash is distinct from excluded.content_hash"
)
# Null-safe: a missing key gives null, coalesced to "not a downgrade".
DOWNGRADE_GUARD = (
    "not coalesce("
    "jsonb_typeof(excluded.raw_meta->'comments_kept') = 'number'"
    " and jsonb_typeof(documents.raw_meta->'comments_kept') = 'number'"
    " and (excluded.raw_meta->'comments_kept') < (documents.raw_meta->'comments_kept'),"
    " false)"
    " and not ("
    "(documents.raw_meta->'has_transcript') is not distinct from 'true'::jsonb"
    " and (excluded.raw_meta->'has_transcript') is distinct from 'true'::jsonb)"
)
# Task 54: the unguarded variant keeps the content-hash guard only, for urls an
# operator explicitly allows to downgrade (``prepare --allow-downgrade-urls``).
_UNGUARDED_TAIL = _TAIL + ";\n"
_TAIL += f"\n  and {DOWNGRADE_GUARD};\n"
_OVERHEAD = len(_HEAD.encode("utf-8")) + len(_TAIL.encode("utf-8"))


def _request_id(key: str | None) -> str:
    """The ``harvest_request_id`` value: a lookup by ``request_key``, or a typed null.

    A key with no ``harvest_requests`` row fails the whole statement (insert or rewrite)
    with ``invalid input syntax for type bigint: "missing harvest_request <key>"``, so a
    document is never written without its request.
    """
    if key is None:
        return "null::bigint"
    lookup = (
        f"(select r.id::text from harvest_requests r where r.request_key = {text_literal(key)})"
    )
    return f"coalesce({lookup}, {text_literal('missing harvest_request ' + key)})::bigint"


def _raw_meta(row: DocumentRow) -> Mapping[str, object]:
    """``row.raw_meta`` through the shared provenance scrubber (task 80)."""
    meta = scrub(row.raw_meta)
    return meta if isinstance(meta, Mapping) else {}


def _values(row: DocumentRow) -> str:
    if content_hash(row.body) != row.content_hash:
        raise ValueError(f"content_hash does not match body for {row.url}")
    published = text_literal(row.published_at)
    return (
        f"({text_literal(row.source_type)}, {text_literal(row.source_name)},"
        f" {text_literal(row.url)}, {int_literal(row.creator_id)}::bigint,"
        f" {text_literal(row.title)}, {text_literal(row.body)},"
        f" {published}::timestamptz, {text_literal(row.media_kind)},"
        f" {jsonb_literal(_raw_meta(row))}, {text_literal(row.content_hash)},"
        f" {_request_id(row.harvest_request_key)}, {text_literal(row.account_handle)},"
        f" {text_literal(row.account_url)})"
    )


def _statement(parts: Sequence[str], tail: str = _TAIL) -> str:
    return _HEAD + ",\n".join(parts) + tail


_TRANSCRIPT_SECTION = re.compile(r"(?:^|\n)Transcript:\n")


def _comments_kept(meta: Mapping[str, object]) -> int | None:
    value = meta.get("comments_kept")
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _has_transcript(meta: Mapping[str, object], body: str) -> bool:
    flag = meta.get("has_transcript")
    if isinstance(flag, bool):
        return flag
    return bool(_TRANSCRIPT_SECTION.search(body))


def should_replace(stored: Mapping[str, object], new: DocumentRow) -> bool:
    """Whether ``new`` should overwrite the ``stored`` export of the same url.

    ``False`` for an equal ``content_hash`` (a no-op) or a downgrade: fewer
    ``raw_meta.comments_kept`` than stored, or no transcript where the stored row had
    one (``raw_meta.has_transcript``, or a ``Transcript:`` section in a stored body
    without that key). ``True`` otherwise.
    """
    if stored.get("content_hash") == new.content_hash:
        return False
    raw = stored.get("raw_meta")
    meta: Mapping[str, object] = raw if isinstance(raw, Mapping) else {}
    body = stored.get("body")
    stored_body = body if isinstance(body, str) else ""
    old_kept, new_kept = _comments_kept(meta), _comments_kept(new.raw_meta)
    if old_kept is not None and new_kept is not None and new_kept < old_kept:
        return False
    return not (_has_transcript(meta, stored_body) and not _has_transcript(new.raw_meta, new.body))


def has_body(row: DocumentRow) -> bool:
    """Whether the row has text worth storing (not empty or whitespace only)."""
    return bool(row.body.strip())


def split_empty_bodies(rows: Sequence[DocumentRow]) -> tuple[list[DocumentRow], int]:
    """``(rows with a body, number of rows dropped for an empty body)``."""
    kept = [r for r in rows if has_body(r)]
    return kept, len(rows) - len(kept)


def render_documents_sql(
    rows: Sequence[DocumentRow],
    batch_size: int = 50,
    *,
    guard_downgrades: bool = True,
    allow_legacy: bool = False,
) -> list[str]:
    """``rows`` as upsert statements, in input order (see the module docstring).

    ``guard_downgrades=False`` renders the unguarded variant: the update keeps the
    content-hash guard but not ``DOWNGRADE_GUARD``. Only for urls an operator has
    listed in ``prepare --allow-downgrade-urls``; never mix them with other urls.
    A row without ``harvest_request_key`` raises ``ValueError`` unless
    ``allow_legacy=True`` (task 78: the loader refuses a document without provenance).
    """
    tail = _TAIL if guard_downgrades else _UNGUARDED_TAIL
    if batch_size < 1:
        raise ValueError("batch_size must be at least 1")
    seen: set[str] = set()
    for row in rows:
        if not has_body(row):
            raise ValueError(f"empty body for {row.url}; refusing to overwrite it")
        if row.url in seen:
            raise ValueError(f"duplicate url {row.url}")
        if row.harvest_request_key is None and not allow_legacy:
            raise ValueError(
                f"no harvest_request_key for {row.url}; every document must name the"
                " harvest request that produced it (allow_legacy=True only for legacy rows)"
            )
        seen.add(row.url)
    statements: list[str] = []
    batch: list[str] = []
    size = 0
    for row in rows:
        part = _values(row)
        n = len(part.encode("utf-8")) + 2
        if n + _OVERHEAD >= MAX_STATEMENT_BYTES:
            raise ValueError(f"document too large for one statement: {row.url}")
        if batch and (len(batch) >= batch_size or size + n + _OVERHEAD >= MAX_STATEMENT_BYTES):
            statements.append(_statement(batch, tail))
            batch, size = [], 0
        batch.append(part)
        size += n
    if batch:
        statements.append(_statement(batch, tail))
    return statements
