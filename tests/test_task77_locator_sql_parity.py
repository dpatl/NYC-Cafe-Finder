"""Task 77: ``LOCATOR_SQL`` gives the same locator as ``locate_quote``.

The live locators were computed in the database with ``LOCATOR_SQL`` (the bodies are too
large to move through an agent session); this runs it on a real Postgres over the
invented ``locate_quote`` fixtures and compares. Marked ``postgres``; skipped unless
``TEST_DATABASE_URL`` is set, never against Supabase.
"""

from __future__ import annotations

import importlib
import json
from typing import Any

import pytest

from pipeline.provenance.locator import locate_quote
from pipeline.provenance.locator_sql import LOCATOR_SQL
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task77_locator import (
    BLOG_BODY,
    INSTAGRAM_BODY,
    INSTAGRAM_WITH_TRANSCRIPT,
    REDDIT_BODY,
    REVIEW_BODY,
    TIKTOK_BODY,
    TIKTOK_NO_TRANSCRIPT,
)

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

CASES: list[tuple[str, str, str, str]] = [
    # (body, quote, source_type, source_name)
    (TIKTOK_BODY, "cafes in nyc where you can actually get work done", "video", "tiktok"),
    (TIKTOK_BODY, "#nyc #laptopfriendly", "video", "tiktok"),
    (TIKTOK_BODY, "the west brooklyn has free wifi until 2am", "video", "tiktok"),
    (TIKTOK_BODY, "caffe reggio stays open til 3am", "video", "tiktok"),
    (TIKTOK_BODY, "where to work after 10pm", "video", "tiktok"),
    (TIKTOK_BODY, "outlets under every bench at the west brooklyn", "video", "tiktok"),
    (TIKTOK_BODY, "So the West Brooklyn has free   wifi\nuntil 2am", "video", "tiktok"),
    (TIKTOK_NO_TRANSCRIPT, "has the fastest wifi in midtown", "video", "tiktok"),
    (INSTAGRAM_BODY, "the wifi held up for a 2h call", "video", "instagram"),
    (INSTAGRAM_WITH_TRANSCRIPT, "the wifi password is on the receipt", "video", "instagram"),
    (INSTAGRAM_WITH_TRANSCRIPT, "a laptop on a long table", "video", "instagram"),
    (REDDIT_BODY, "Laptop friendly coffee shops", "reddit", "reddit"),
    (REDDIT_BODY, "where I can work all day", "reddit", "reddit"),
    (REDDIT_BODY, "Padmore's in Bed Stuy is big and has a lot of plugs", "reddit", "reddit"),
    (REDDIT_BODY, "good wifi, and lots of seating", "reddit", "reddit"),
    (REDDIT_BODY, "it gets loud after 3pm", "reddit", "reddit"),
    (REDDIT_BODY, "the matcha here is unbeatable", "reddit", "reddit"),
    (REVIEW_BODY, "Lots of power chargers.", "review", "google_maps"),
    (BLOG_BODY, "actual electrical outlets in visible places", "blog", "example.com"),
    (BLOG_BODY, "(visible) [places]? $1 + 2", "blog", "example.com"),
    ("", "good wifi", "video", "tiktok"),
]


def test_task77_locator_sql_matches_locate_quote() -> None:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    rows = [
        {
            "mention_id": i,
            "attribute": "a",
            "evidence": quote,
            "body": body,
            "source_type": st,
            "source_name": sn,
        }
        for i, (body, quote, st, sn) in enumerate(CASES)
    ]
    sql = (
        "with locator_input as (select * from jsonb_to_recordset(%s::jsonb) as r("
        "mention_id int, attribute text, evidence text, body text, source_type text,"
        " source_name text)), " + LOCATOR_SQL.strip().removeprefix("with ")
    )
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        got = conn.execute(sql + " order by 1", (json.dumps(rows),)).fetchall()
    assert len(got) == len(CASES)
    for mention_id, _attr, found, section, permalink in got:
        body, quote, st, sn = CASES[mention_id]
        expected: dict[str, Any] = locate_quote(
            body=body, quote=quote, source_type=st, source_name=sn
        )
        assert found == expected["found"], CASES[mention_id]
        assert section == expected["section"], CASES[mention_id]
        assert permalink == expected.get("comment_permalink"), CASES[mention_id]
