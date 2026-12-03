"""Task 50: the documents upsert always carries the null-safe downgrade guard.

The guard's truth table was checked on Postgres (read-only ``VALUES`` query): an
update is skipped only when both rows have a numeric ``raw_meta.comments_kept`` and
the new one is lower, or when the stored ``raw_meta.has_transcript`` is ``true`` and
the new one is not; rows without the keys update on the content hash alone.
"""

from __future__ import annotations

import re

from pipeline.harvest.document import DocumentRow, content_hash
from pipeline.harvest.sql import DOWNGRADE_GUARD, render_documents_sql
from tests.load_prep_support import norm


def _row() -> DocumentRow:
    body = "Laptop cafes?"
    return DocumentRow(
        source_type="reddit",
        source_name="reddit",
        url="https://www.reddit.com/r/nyc/comments/abc/",
        creator_id=None,
        title=body,
        body=body,
        published_at=None,
        media_kind="text",
        raw_meta={"comments_kept": 0},
        content_hash=content_hash(body),
    )


def _where() -> str:
    (statement,) = render_documents_sql([_row()], allow_legacy=True)
    text = norm(statement)
    return text[text.rindex(" where ") + len(" where ") :].strip()


def test_where_clause_keeps_the_hash_guard_and_adds_the_downgrade_guard() -> None:
    where = _where()
    assert where.startswith("documents.content_hash is distinct from excluded.content_hash and ")
    assert norm(DOWNGRADE_GUARD) in where
    assert where.endswith(";")


def test_comments_kept_guard_needs_two_numbers_and_defaults_to_allow() -> None:
    where = _where()
    assert re.search(
        r"not coalesce\(jsonb_typeof\(excluded\.raw_meta->'comments_kept'\) = 'number'"
        r" and jsonb_typeof\(documents\.raw_meta->'comments_kept'\) = 'number'"
        r" and \(excluded\.raw_meta->'comments_kept'\) < \(documents\.raw_meta->'comments_kept'\),"
        r" false\)",
        where,
    )


def test_transcript_guard_is_null_safe() -> None:
    where = _where()
    assert re.search(
        r"not \(\(documents\.raw_meta->'has_transcript'\) is not distinct from 'true'::jsonb"
        r" and \(excluded\.raw_meta->'has_transcript'\) is distinct from 'true'::jsonb\)",
        where,
    )
    # No casts that could fail on an odd stored value.
    assert "::int" not in where and "::boolean" not in where
