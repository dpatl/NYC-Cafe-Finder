"""Render the one-off ``documents.content_hash`` backfill for legacy rows (pure).

Rows loaded before task 32 have a null ``content_hash``, so the first re-harvest would
rewrite them and send them back to extraction. Export ``id`` and ``body``, pass the
pairs here, and run the statements with ``execute_sql``. Each row gets one plain
statement::

    update documents set content_hash = '<sha256 hex>' where id = <id> and content_hash is null;

The hash is ``pipeline.harvest.document.content_hash(body)``; the body itself is never
written back and no other column is set. Rerunning the statements is a no-op. The
syntax is plain SQL (no casts, no dollar quotes), so it runs in SQLite as well.
"""

from __future__ import annotations

from collections.abc import Sequence

from pipeline.harvest.document import content_hash
from pipeline.places.sql import int_literal


def render_content_hash_backfill(rows: Sequence[tuple[int, str]]) -> list[str]:
    """One ``update`` per ``(id, body)`` pair, in input order.

    Raises ``ValueError`` for an id that is not an ``int`` (``bool`` included) and
    ``TypeError`` for a body that is not a ``str``.
    """
    statements: list[str] = []
    for doc_id, body in rows:
        if doc_id is None:
            raise ValueError("document id is missing")
        id_sql = int_literal(doc_id)
        if not isinstance(body, str):
            raise TypeError(f"body for id {id_sql} is not a string")
        # A sha256 hex digest is [0-9a-f]{64}; it needs no escaping.
        statements.append(
            f"update documents set content_hash = '{content_hash(body)}'"
            f" where id = {id_sql} and content_hash is null;"
        )
    return statements
