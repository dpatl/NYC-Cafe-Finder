"""Acceptance tests for task 32: ``pipeline.harvest.sql.render_documents_sql``.

Covers criterion 6 plus the spec's batching, size and determinism rules, and the
orchestrator note that escaping is shared with ``pipeline.places.sql`` (imported, not
moved).

Assumed interface: ``render_documents_sql(rows, batch_size=50) -> list[str]``, one
idempotent ``insert into documents (...) values ... on conflict (url) do update set
... where documents.content_hash is distinct from excluded.content_hash`` statement
per element. Text uses ``pipeline.places.sql.text_literal`` and ``raw_meta`` uses
``jsonb_literal``. The live ``documents`` table has no ``updated_at`` column
(queried 2026-11-29), so the statement must not set one.
"""

from __future__ import annotations

import re
from typing import Any

import pytest

from pipeline.places.sql import jsonb_literal, text_literal
from tests.harvest_support import DOCUMENT_COLUMNS, module, sha256_hex
from tests.load_prep_support import all_literals, norm, sql_literals

MAX_STATEMENT_BYTES = 1_500_000
TRICKY_BODY = 'it\'s a "quote" test; $$ dollar $$ and $tag$ x $tag$ \\ backslash --not a comment'


def render(rows: Any, batch_size: int = 50) -> list[str]:
    result: list[str] = module("pipeline.harvest.sql").render_documents_sql(
        rows, batch_size=batch_size, allow_legacy=True
    )
    return result


def row(n: int = 0, body: str | None = None, **overrides: Any) -> Any:
    doc = module("pipeline.harvest.document")
    text = body if body is not None else f"body number {n}"
    fields: dict[str, Any] = {
        "source_type": "blog",
        "source_name": "www.eater.com",
        "url": f"https://www.eater.com/a/{n}",
        "creator_id": None,
        "title": f"Title {n}",
        "body": text,
        "published_at": None,
        "media_kind": "text",
        "raw_meta": {"n": n},
        "content_hash": sha256_hex(text),
    }
    fields.update(overrides)
    return doc.DocumentRow(**fields)


def _do_update_clause(statement: str) -> str:
    text = norm(statement)
    at = text.index("on conflict (url) do update")
    return text[at:]


def test_criterion_6_on_conflict_url_do_update_with_hash_guard() -> None:
    (statement,) = render([row()])
    text = norm(statement)
    assert "insert into documents" in text or "insert into public.documents" in text
    assert "on conflict (url) do update set" in text
    assert re.search(
        r"where (public\.)?documents\.content_hash is distinct from excluded\.content_hash",
        text,
    )


def test_criterion_6_do_update_sets_content_and_clears_processed_at() -> None:
    clause = _do_update_clause(render([row()])[0])
    for column in ("body", "title", "raw_meta", "content_hash", "media_kind"):
        assert re.search(rf"\b{column} = excluded\.{column}\b", clause), column
    assert re.search(r"\bprocessed_at = null\b", clause)


def test_criterion_6_do_update_leaves_collected_at_and_ids_alone() -> None:
    clause = _do_update_clause(render([row()])[0])
    assert "collected_at =" not in clause
    assert not re.search(r"\bid =", clause)


def test_spec_statement_uses_only_live_documents_columns() -> None:
    text = norm(render([row()])[0])
    m = re.search(r"insert into (?:public\.)?documents \(([^)]*)\)", text)
    assert m is not None
    columns = {c.strip() for c in m.group(1).split(",")}
    assert columns <= DOCUMENT_COLUMNS
    assert {"url", "body", "content_hash", "raw_meta", "source_type"} <= columns
    assert "id" not in columns  # identity always
    assert "updated_at" not in text  # documents has no updated_at column


def test_criterion_6_quote_and_dollar_body_round_trips_through_literal() -> None:
    (statement,) = render([row(body=TRICKY_BODY, title="O'Brien's $$ cafe")])
    literals = sql_literals(statement)
    assert TRICKY_BODY in literals
    assert "O'Brien's $$ cafe" in literals
    assert text_literal(TRICKY_BODY) in statement


def test_criterion_6_raw_meta_rendered_as_shared_jsonb_literal() -> None:
    meta = {"note": "it's $$ fine", "permalinks": ["/r/AskNYC/comments/x/"]}
    (statement,) = render([row(raw_meta=meta)])
    assert jsonb_literal(meta) in statement


def test_spec_nul_character_is_rejected() -> None:
    with pytest.raises(ValueError):
        render([row(body="bad \x00 body")])


def test_spec_rendering_is_byte_identical_on_rerender() -> None:
    rows = [row(i) for i in range(7)]
    assert render(rows) == render(rows)


def test_spec_content_hash_is_rendered_and_stable() -> None:
    a = render([row(1)])[0]
    b = render([row(1)])[0]
    assert sha256_hex("body number 1") in all_literals([a])
    assert a == b


def test_spec_batches_hold_at_most_batch_size_rows() -> None:
    rows = [row(i) for i in range(120)]
    statements = render(rows, batch_size=50)
    assert len(statements) == 3
    urls = [lit for lit in all_literals(statements) if lit.startswith("https://www.eater.com/a/")]
    assert sorted(urls) == sorted(r.url for r in rows)


def test_spec_default_batch_size_is_50() -> None:
    assert len(render([row(i) for i in range(51)])) == 2


def test_spec_every_statement_under_1_5_mb() -> None:
    big = "x" * 200_000
    rows = [row(i, body=big + str(i)) for i in range(20)]
    statements = render(rows)
    assert len(statements) > 1
    for statement in statements:
        assert len(statement.encode("utf-8")) < MAX_STATEMENT_BYTES
    literals = all_literals(statements)
    assert all(big + str(i) in literals for i in range(20))


def test_spec_creator_id_rendered_as_number_or_null() -> None:
    statement = render([row(1, creator_id=11), row(2)])[0]
    text = norm(statement)
    assert re.search(r"\b11\b", text)
    assert "null" in text


def test_spec_empty_rows_render_no_statements() -> None:
    assert render([]) == []


def test_spec_duplicate_url_in_one_call_is_rejected_or_rendered_once() -> None:
    # Postgres refuses "on conflict do update" touching the same row twice in one
    # statement, so duplicates must never reach one insert.
    rows = [row(1), row(1, body="changed body")]
    try:
        statements = render(rows)
    except ValueError:
        return
    urls = [lit for lit in all_literals(statements) if lit == "https://www.eater.com/a/1"]
    assert len(urls) == 1
