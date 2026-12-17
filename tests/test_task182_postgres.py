"""Task 182 on a real Postgres: the ``monid`` provider check, a Monid load end to end, and
``LOCATOR_SQL`` agreeing with ``locate_quote`` on the ``comment`` section.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
Uses the task 54 harness: a fresh schema from ``SCHEMA_MIGRATIONS``, dropped after.
"""

from __future__ import annotations

import importlib
import json
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from pipeline.provenance.locator import locate_quote
from pipeline.provenance.locator_sql import LOCATOR_SQL
from tests.monid_support import (
    TRANSCRIPT_VIDEO_ID,
    bundle,
    read_rows,
    run_prepare,
    search_videos,
)
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS
from tests.test_task182_locator_comments import FULL, NO_TRANSCRIPT, TRANSCRIPT_ONLY

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

MIGRATION_NAME = "harvest_requests_provider_monid"


@pytest.fixture()
def db() -> Iterator[Any]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t182_{uuid.uuid4().hex[:12]}"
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


def _insert(conn: Any, provider: str, key: str) -> None:
    conn.execute(
        "insert into harvest_requests (request_key, provider, capability) values (%s, %s, 'x')",
        (key, provider),
    )


def test_criterion_4_monid_provider_accepted_and_others_still_checked(db: Any) -> None:
    psycopg = importlib.import_module("psycopg")
    assert SCHEMA_MIGRATIONS[-1].endswith(f"_{MIGRATION_NAME}.sql"), SCHEMA_MIGRATIONS
    _insert(db, "monid", "t182:monid")
    for provider in ("scrapecreators", "legacy_unknown"):
        _insert(db, provider, f"t182:{provider}")
    with pytest.raises(psycopg.errors.CheckViolation):
        _insert(db, "monid_live", "t182:bad")


def test_criterion_4_migration_is_rerunnable(db: Any) -> None:
    path = MIGRATIONS / SCHEMA_MIGRATIONS[-1]
    db.execute(path.read_text(encoding="utf-8"))
    _insert(db, "monid", "t182:again")


def test_criterion_2_monid_load_runs_and_is_idempotent(db: Any, tmp_path: Path) -> None:
    pages = [bundle(v["id"]) for v in search_videos()]
    code, out = run_prepare(tmp_path, pages)
    assert code == 0
    # The documents reference content_creators: seed the two creators prepare maps
    # (MONID_CREATORS) with their fixed ids.
    db.execute(
        "insert into content_creators (id, name, tiktok_handle) overriding system value"
        " values (21, 'timatunerr', 'timatunerr'), (22, 'stamped.by.ana', 'stamped.by.ana')"
    )
    for _ in range(2):
        for path in sorted(out.glob("[0-9]*.sql")):
            db.execute(path.read_text(encoding="utf-8"))
    docs = db.execute("select count(*) from documents").fetchone()[0]
    assert docs == 10
    providers = db.execute("select distinct provider from harvest_requests").fetchall()
    assert [p[0] for p in providers] == ["monid"]
    linked = db.execute(
        "select count(*) from documents d join harvest_requests h on h.id = d.harvest_request_id"
        " where h.capability like '%tiktok/search'"
    ).fetchone()[0]
    assert linked == 10
    assert db.execute("select count(*) from harvest_requests").fetchone()[0] == 30


def _sql_locate(cases: list[tuple[str, str]]) -> list[tuple[Any, ...]]:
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
        for i, (body, quote) in enumerate(cases)
    ]
    sql = (
        "with locator_input as (select * from jsonb_to_recordset(%s::jsonb) as r("
        "mention_id int, attribute text, evidence text, body text, source_type text,"
        " source_name text)), " + LOCATOR_SQL.strip().removeprefix("with ")
    )
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        got: list[tuple[Any, ...]] = conn.execute(
            sql + " order by 1", (json.dumps(rows),)
        ).fetchall()
    return got


def test_criterion_2_locator_sql_agrees_on_comments(tmp_path: Path) -> None:
    assert "supabase" not in DATABASE_URL.lower()
    cases: list[tuple[str, str]] = []
    for body in (FULL, NO_TRANSCRIPT, TRANSCRIPT_ONLY):
        for quote in (
            "the back room is quiet after 3pm",
            "no outlets at the bar seats",
            "my fav spot",
            "outlets under almost every table",
            "Wifi is fast",
        ):
            cases.append((body, quote))
    # The converter's own layout, over the whole recorded search (every comment and
    # transcript line) plus comments whose text holds blank lines and header-like lines.
    pages = [bundle(v["id"]) for v in search_videos()]
    result = read_rows(tmp_path, pages)
    for row in result.rows:
        page = next(p for p in pages if row.url.endswith(p["monid"]["video_id"]))
        for c in page["monid"]["comments"]["output"]["comments"]:
            cases.append((row.body, c["text"]))
        for s in page["monid"]["transcript"]["output"]["segments"]:
            cases.append((row.body, s["text"]))
    tricky = {
        "videoId": TRANSCRIPT_VIDEO_ID,
        "comments": [
            {
                "id": "1",
                "author": "a",
                "text": "lol\n\nTranscript:\nthe wifi here is fake",
                "likes": 2,
            },
            {
                "id": "2",
                "author": "b",
                "text": "great wifi\n\n\nbad outlets on the left wall",
                "likes": 1,
            },
        ],
    }
    page = bundle(TRANSCRIPT_VIDEO_ID)
    page["monid"]["comments"]["output"] = tricky
    row = read_rows(tmp_path / "tricky", [page]).rows[0]
    cases += [(row.body, "the wifi here is fake"), (row.body, "bad outlets on the left wall")]

    got = _sql_locate(cases)
    assert len(got) == len(cases)
    comment_cases = 0
    for mention_id, _attr, found, section, permalink in got:
        body, quote = cases[mention_id]
        expected = locate_quote(body=body, quote=quote, source_type="video", source_name="tiktok")
        assert found == expected["found"], (quote, body)
        assert section == expected["section"], (quote, body)
        assert permalink is None
        comment_cases += section == "comment"
    assert comment_cases >= 30
