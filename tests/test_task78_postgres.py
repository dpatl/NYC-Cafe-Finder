"""Acceptance tests for task 78, executed on a real Postgres (criteria 1 and 2).

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set (CI's service container),
never against Supabase. Uses the task 54 harness: a fresh schema built from
``SCHEMA_MIGRATIONS``, dropped after. Seeded ids start at 780001; urls are invented.

Covered:

- ``harvest.prepare`` output, run in file order, inserts one ``harvest_requests`` row per
  item and links every loaded document to the row naming its item; a re-run changes
  nothing (no second request row, same link).
- ``render_documents_sql`` sets ``documents.harvest_request_id`` on insert and UPDATES it
  when a changed body is written by another request (follow-up (a)); an unchanged body
  or a refused downgrade keeps the link of the request that produced the stored body; a
  legacy row (``allow_legacy=True``) that rewrites the body clears the stale link (task 80;
  task 78 kept it).
- ``LOCATOR_SQL`` reports ``on_screen_text`` as ``locate_quote`` does for the new body
  layout, and still ``transcript`` for a stored (pre task 78) body.
- ``extract.prepare`` SQL stores the locators on the loaded mentions.
"""

from __future__ import annotations

import importlib
import json
import uuid
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from pipeline.provenance.locator import locate_quote
from pipeline.provenance.locator_sql import LOCATOR_SQL
from tests.task78_support import CREATORS, TIKTOK_FEED_IDS, raw_page, requests_file, run_prepare
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

URL = "https://www.reddit.com/r/AskNYC/comments/t78pg/"
KEY_A = "t78:pg:request-a"
KEY_B = "t78:pg:request-b"


@pytest.fixture()
def db() -> Iterator[Any]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t78_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        conn.execute(f"create schema {schema}")
        conn.execute(f"set search_path to {schema}")
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        yield conn
    finally:
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


def _one(conn: Any, sql: str, *params: Any) -> Any:
    return conn.execute(sql, params).fetchone()


def _run_out(conn: Any, out: Path) -> None:
    for path in sorted(out.glob("[0-9]*.sql")):
        conn.execute(path.read_text(encoding="utf-8"))


def _request(conn: Any, key: str) -> int:
    row = _one(
        conn,
        "insert into harvest_requests (request_key, provider, capability, query_or_params)"
        " values (%s, 'scrapecreators', 'reddit/post-comments', '{\"post_id\": \"t78pg\"}')"
        " returning id",
        key,
    )
    return int(row[0])


def _row(body: str, key: str | None, kept: int = 3) -> Any:
    from pipeline.harvest.document import make_row

    row = make_row(
        source_type="reddit",
        source_name="reddit",
        url=URL,
        creator_id=None,
        title="t78",
        body=body,
        published_at=None,
        media_kind=None,
        raw_meta={"comments_kept": kept},
    )
    return replace(row, harvest_request_key=key)


def _load(conn: Any, row: Any, **kw: Any) -> None:
    from pipeline.harvest.sql import render_documents_sql

    for statement in render_documents_sql([row], **kw):
        conn.execute(statement)


def _link(conn: Any) -> Any:
    return _one(conn, "select harvest_request_id from documents where url = %s", URL)[0]


# --- prepare output end to end -----------------------------------------------------------


def test_criterion_1_prepare_output_links_every_document_to_its_item_request(
    db: Any, tmp_path: Path
) -> None:
    code, out = run_prepare(tmp_path, "tiktok", [raw_page("tiktok")])
    assert code == 0
    for creator in CREATORS:
        db.execute(
            "insert into content_creators (id, name, tiktok_handle, instagram_handle)"
            " overriding system value values (%s, 't78', %s, %s)",
            (creator["id"], creator["tiktok_handle"], creator["instagram_handle"]),
        )
    _run_out(db, out)
    rows = db.execute(
        "select d.raw_meta ->> 'aweme_id', r.query_or_params::text, r.request_key"
        " from documents d join harvest_requests r on r.id = d.harvest_request_id"
    ).fetchall()
    assert sorted(r[0] for r in rows) == sorted(TIKTOK_FEED_IDS)
    for aweme_id, query, _key in rows:
        assert aweme_id in query
    assert _one(db, "select count(*) from documents where harvest_request_id is null")[0] == 0
    keys = {r["request_key"] for r in requests_file(out)}
    assert {r[2] for r in rows} == keys


def test_criterion_1_prepare_output_is_rerunnable(db: Any, tmp_path: Path) -> None:
    code, out = run_prepare(tmp_path, "reddit", [raw_page("reddit")])
    assert code == 0
    _run_out(db, out)
    before = db.execute(
        "select d.url, d.harvest_request_id from documents d order by d.url"
    ).fetchall()
    _run_out(db, out)
    after = db.execute(
        "select d.url, d.harvest_request_id from documents d order by d.url"
    ).fetchall()
    assert before == after
    assert _one(db, "select count(*) from harvest_requests")[0] == 1


# --- the loader sets or updates the link ----------------------------------------------


def test_criterion_1_insert_sets_the_link(db: Any) -> None:
    a = _request(db, KEY_A)
    _load(db, _row("first body", KEY_A))
    assert _link(db) == a


def test_criterion_1_rewritten_body_updates_the_link(db: Any) -> None:
    _request(db, KEY_A)
    b = _request(db, KEY_B)
    _load(db, _row("first body", KEY_A))
    _load(db, _row("second, richer body", KEY_B, kept=5))
    assert _one(db, "select body from documents where url = %s", URL)[0] == "second, richer body"
    assert _link(db) == b


def test_criterion_1_unchanged_body_keeps_the_link(db: Any) -> None:
    a = _request(db, KEY_A)
    _request(db, KEY_B)
    _load(db, _row("same body", KEY_A))
    _load(db, _row("same body", KEY_B))
    assert _link(db) == a


def test_criterion_1_refused_downgrade_keeps_the_link(db: Any) -> None:
    a = _request(db, KEY_A)
    _request(db, KEY_B)
    _load(db, _row("body with five comments", KEY_A, kept=5))
    _load(db, _row("body with one comment", KEY_B, kept=1))
    assert _one(db, "select body from documents where url = %s", URL)[0] == (
        "body with five comments"
    )
    assert _link(db) == a


def test_criterion_1_legacy_rewrite_clears_the_stale_link(db: Any) -> None:
    # Task 80 changed this rule: a body no recorded request wrote must not keep the old
    # request's link (task 78 asserted the link was kept).
    _request(db, KEY_A)
    _load(db, _row("first body", KEY_A))
    _load(db, _row("legacy rewrite", None, kept=5), allow_legacy=True)
    assert _link(db) is None


# --- on_screen_text in LOCATOR_SQL ---------------------------------------------------------

NEW_BODY = (
    "greenpoint work spot\n\n"
    "Transcript:\nhonestly the best latte i had all week\n\n"
    "On-screen text:\nThis Greenpoint spot has outlets along the back wall.\n"
    "Wifi is fast and nobody rushes you.\n\n"
    "Slide notes: quiet corner with big windows"
)
OLD_BODY = "greenpoint work spot\n\nTranscript:\nWifi is fast and nobody rushes you."
CASES = [
    (NEW_BODY, "outlets along the back wall"),
    (NEW_BODY, "nobody rushes you"),
    (NEW_BODY, "the best latte"),
    (NEW_BODY, "quiet corner with big windows"),
    (NEW_BODY, "greenpoint work spot"),
    (OLD_BODY, "nobody rushes you"),
]


def test_criterion_d_locator_sql_reports_on_screen_text() -> None:
    psycopg = importlib.import_module("psycopg")
    rows = [
        {
            "mention_id": i,
            "attribute": "a",
            "evidence": quote,
            "body": body,
            "source_type": "video",
            "source_name": "tiktok",
        }
        for i, (body, quote) in enumerate(CASES)
    ]
    sql = (
        "with locator_input as (select * from jsonb_to_recordset(%s::jsonb) as r("
        "mention_id int, attribute text, evidence text, body text, source_type text,"
        " source_name text)), " + LOCATOR_SQL.strip().removeprefix("with ")
    )
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        got = conn.execute(sql + " order by 1", (json.dumps(rows),)).fetchall()
    sections = [r[3] for r in got]
    expected = [
        locate_quote(body=b, quote=q, source_type="video", source_name="tiktok")["section"]
        for b, q in CASES
    ]
    assert sections == expected
    assert sections[:2] == ["on_screen_text", "on_screen_text"]
    assert sections[5] == "transcript"


# --- mention locators land in cafe_mentions ---------------------------------------------


def test_criterion_2_loaded_mentions_carry_locators(db: Any, tmp_path: Path) -> None:
    from tests.mention_load_support import fixture_cafes
    from tests.test_task78_mention_locators import DOCUMENTS, FEED_KEY, run_extract

    for cafe in fixture_cafes():
        db.execute(
            "insert into cafes (id, name) overriding system value values (%s, %s)",
            (cafe.id, cafe.name),
        )
    for doc in DOCUMENTS:
        db.execute(
            "insert into documents (id, source_type, source_name, url, body, raw_meta)"
            " overriding system value values (%s, %s, %s, %s, %s, %s::jsonb)",
            (
                doc["id"],
                doc["source_type"],
                doc["source_name"],
                doc["url"],
                doc["body"],
                json.dumps(doc["raw_meta"]),
            ),
        )
    out = run_extract(tmp_path)
    for path in sorted(out.glob("*.sql")):
        db.execute(path.read_text(encoding="utf-8"))
    rows = db.execute(
        "select e.key, e.value -> 'locator' from cafe_mentions m,"
        " jsonb_each(m.attributes) e where m.superseded_at is null"
    ).fetchall()
    assert rows, "no mention was loaded"
    for key, locator in rows:
        assert isinstance(locator, dict) and locator.get("found") is True, key
    outlets = [loc for key, loc in rows if key == "outlets"]
    assert outlets == [{"found": True, "section": "caption", "request_key": FEED_KEY}]
