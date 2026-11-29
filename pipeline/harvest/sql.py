"""Render ``DocumentRow`` values as idempotent ``documents`` upserts (pure; no database).

Each statement is ``insert into documents (...) values ... on conflict (url) do
update set ... where documents.content_hash is distinct from excluded.content_hash``:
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
"""

from __future__ import annotations

from collections.abc import Sequence

from pipeline.harvest.document import DocumentRow, content_hash
from pipeline.places.sql import int_literal, jsonb_literal, text_literal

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
    " processed_at = null\n"
    "where documents.content_hash is distinct from excluded.content_hash;\n"
)
_OVERHEAD = len(_HEAD.encode("utf-8")) + len(_TAIL.encode("utf-8"))


def _values(row: DocumentRow) -> str:
    if content_hash(row.body) != row.content_hash:
        raise ValueError(f"content_hash does not match body for {row.url}")
    published = text_literal(row.published_at)
    return (
        f"({text_literal(row.source_type)}, {text_literal(row.source_name)},"
        f" {text_literal(row.url)}, {int_literal(row.creator_id)}::bigint,"
        f" {text_literal(row.title)}, {text_literal(row.body)},"
        f" {published}::timestamptz, {text_literal(row.media_kind)},"
        f" {jsonb_literal(row.raw_meta)}, {text_literal(row.content_hash)})"
    )


def _statement(parts: Sequence[str]) -> str:
    return _HEAD + ",\n".join(parts) + _TAIL


def has_body(row: DocumentRow) -> bool:
    """Whether the row has text worth storing (not empty or whitespace only)."""
    return bool(row.body.strip())


def split_empty_bodies(rows: Sequence[DocumentRow]) -> tuple[list[DocumentRow], int]:
    """``(rows with a body, number of rows dropped for an empty body)``."""
    kept = [r for r in rows if has_body(r)]
    return kept, len(rows) - len(kept)


def render_documents_sql(rows: Sequence[DocumentRow], batch_size: int = 50) -> list[str]:
    """``rows`` as upsert statements, in input order (see the module docstring)."""
    if batch_size < 1:
        raise ValueError("batch_size must be at least 1")
    seen: set[str] = set()
    for row in rows:
        if not has_body(row):
            raise ValueError(f"empty body for {row.url}; refusing to overwrite it")
        if row.url in seen:
            raise ValueError(f"duplicate url {row.url}")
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
            statements.append(_statement(batch))
            batch, size = [], 0
        batch.append(part)
        size += n
    if batch:
        statements.append(_statement(batch))
    return statements
