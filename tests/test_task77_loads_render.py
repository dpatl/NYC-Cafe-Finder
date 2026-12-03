"""Task 77: the load renderers in ``pipeline.provenance.loads`` (offline)."""

from __future__ import annotations

import pytest

from pipeline.provenance.loads import (
    FIELD_SOURCES_SQL,
    DocumentLink,
    HarvestRequest,
    LocatorRow,
    jsonb_literal,
    render_document_links,
    render_legacy_unknown,
    render_locator_load,
    render_requests_insert,
    sql_literal,
)


def test_sql_literal_quotes_and_nulls() -> None:
    assert sql_literal(None) == "null"
    assert sql_literal(3) == "3"
    assert sql_literal(True) == "true"
    assert sql_literal("it's") == "'it''s'"
    assert jsonb_literal({"b": 1, "a": "x'y"}) == """'{"a": "x''y", "b": 1}'::jsonb"""


def _req(key: str) -> HarvestRequest:
    return HarvestRequest(
        key=key,
        provider="scrapecreators",
        capability="tiktok/user-videos",
        query={"handle": "h"},
        notes="n",
        credits=1,
        fetched_at="2026-11-29T00:00:00Z",
    )


def test_requests_insert_is_idempotent_and_rejects_duplicate_keys() -> None:
    sql = render_requests_insert([_req("a"), _req("b")])
    assert sql.rstrip().endswith("on conflict (request_key) do nothing;")
    assert "'2026-11-29T00:00:00Z'::timestamptz" in sql
    with pytest.raises(ValueError):
        render_requests_insert([_req("a"), _req("a")])


def test_document_links_only_fill_empty_columns() -> None:
    sql = render_document_links([DocumentLink(1, "https://x.test/1", "a", "h", "https://x.test/h")])
    assert "d.id = v.document_id and d.url = v.url" in sql
    assert "coalesce(d.harvest_request_id, r.id)" in sql
    assert "d.harvest_request_id is null" in sql


def test_legacy_unknown_links_only_unlinked_documents() -> None:
    sql = render_legacy_unknown()
    assert "on conflict (request_key) do nothing" in sql
    assert sql.count("d.harvest_request_id is null") == 2


def test_locator_load_guards() -> None:
    sql = render_locator_load(
        [LocatorRow(1, "wifi", "comment", "abc123"), LocatorRow(2, "*", "post")]
    )
    assert "(1, 'wifi', 'comment', 'abc123')" in sql
    assert "(2, '*', 'post', null)" in sql
    assert sql.count("superseded_at is null") == 2
    assert "c.stored is distinct from c.locator" in sql
    assert "regexp_instr(d.body" in sql


def test_field_sources_insert_is_idempotent() -> None:
    assert FIELD_SOURCES_SQL.rstrip().endswith("on conflict (cafe_id, field, source) do nothing;")
    assert "update" not in FIELD_SOURCES_SQL.lower()
