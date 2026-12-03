"""Acceptance tests for task 77, criteria 3, 4 and 5, executed on a real Postgres.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set (CI's service container),
never against Supabase. Uses the task 54 harness: a fresh schema built from
``SCHEMA_MIGRATIONS`` (which now ends with ``*_provenance_schema.sql``), dropped after.

Seeded rows use ids from 900001 and invented ``t77`` urls, so the committed loads' rows
for live documents and mentions (guarded by id and url) match nothing here and only
their generic parts act: the legacy_unknown fallback of the harvest backfill and the
cafe_field_sources backfill from ``cafes`` columns.

Covered:

- ``trace_cafe(cafe_id, attribute)`` returns the full chain for a seeded wifi attribute
  (cafe, attribute, value, quote, locator, document, account, creator, harvest request,
  mention, match rule), and ``attribute_evidence`` holds the same rows: active mentions
  only, one row per attribute, documents without a request still listed.
- ``cafe_field_provenance`` names the source of a cafe field.
- After ``2026-12-03_task77_harvest_requests_backfill.sql`` every document has a
  harvest_request; unrecoverable ones share one explicit legacy_unknown request per
  source, with a note and no invented external id; a re-run changes nothing.
- ``2026-12-03_task77_cafe_field_sources_backfill.sql`` records every listed field of a
  cafe, re-runnably.
- ``2026-12-03_task77_attribute_locators.sql`` runs and never changes a value or quote.
"""

from __future__ import annotations

import importlib
import json
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

ROOT = Path(__file__).resolve().parent.parent
LOADS = ROOT / "supabase" / "loads"
HARVEST_LOAD = LOADS / "2026-12-03_task77_harvest_requests_backfill.sql"
LOCATOR_LOAD = LOADS / "2026-12-03_task77_attribute_locators.sql"
FIELDS_LOAD = LOADS / "2026-12-03_task77_cafe_field_sources_backfill.sql"

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

GRUMPY = 900001
ABRACO = 900002
CREATOR = 900001
TIKTOK_DOC = 900001
REDDIT_DOC = 900002
WIFI_QUOTE = "the west brooklyn has free wifi until 2am"
OUTLETS_QUOTE = "outlets under every bench"
WIFI_LOCATOR = {"found": True, "section": "transcript"}
TIKTOK_URL = "https://www.tiktok.com/@t77creator/video/7700000000000000077"
ACCOUNT_URL = "https://www.tiktok.com/@t77creator"
REDDIT_URL = "https://www.reddit.com/r/nyc/comments/t77post/"
QUERY = {"handle": "t77creator", "amount": 10}


def test_task77_harness_includes_the_provenance_migration() -> None:
    # Task 83 appended ``*_section_request_view.sql`` after it.
    found = [n for n in SCHEMA_MIGRATIONS if n.endswith("_provenance_schema.sql")]
    assert len(found) == 1, SCHEMA_MIGRATIONS
    assert (MIGRATIONS / found[0]).is_file(), "provenance migration not committed"


@pytest.fixture()
def db() -> Iterator[Any]:
    """An autocommit connection whose search_path is a fresh migrated schema."""
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t77_{uuid.uuid4().hex[:12]}"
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


def _rows(conn: Any, sql: str, *params: object) -> list[dict[str, Any]]:
    cur = conn.execute(sql, params)
    names = [d.name for d in cur.description]
    return [dict(zip(names, row, strict=True)) for row in cur.fetchall()]


def _scalar(conn: Any, sql: str, *params: object) -> Any:
    row = conn.execute(sql, params).fetchone()
    assert row is not None
    return row[0]


def _json(value: Any) -> Any:
    """A jsonb column arrives decoded; a json-as-text column (or a plain text ``value``
    such as ``good``) is accepted too."""
    if not isinstance(value, str):
        return value
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return value


def _seed_chain(db: Any) -> int:
    db.execute(
        "insert into content_creators (id, name, tiktok_handle) overriding system value"
        " values (%s, 'T77 Creator', 't77creator')",
        (CREATOR,),
    )
    db.execute(
        "insert into cafes (id, name) overriding system value"
        " values (%s, 'Grumpy'), (%s, 'Abraco')",
        (GRUMPY, ABRACO),
    )
    request_id = _scalar(
        db,
        "insert into harvest_requests (provider, capability, query_or_params,"
        " external_request_id, fetched_at, credits, factory_task_id, factory_run_id, notes)"
        " values ('scrapecreators', 'tiktok/user-videos', %s::jsonb, 'req-t77-0001',"
        " '2026-12-01T10:00:00Z', 1, 77, 466, 'seeded') returning id",
        json.dumps(QUERY),
    )
    db.execute(
        "insert into documents (id, source_type, source_name, url, creator_id, body,"
        " published_at, harvest_request_id, account_handle, account_url)"
        " overriding system value values"
        " (%s, 'video', 'tiktok', %s, %s, %s, '2026-11-20T12:00:00Z', %s, 't77creator', %s),"
        " (%s, 'reddit', 'reddit', %s, null, 'quiet in the mornings', null, null, null, null)",
        (
            TIKTOK_DOC,
            TIKTOK_URL,
            CREATOR,
            f"caption\n\nTranscript:\nso {WIFI_QUOTE}\n\n{OUTLETS_QUOTE}",
            request_id,
            ACCOUNT_URL,
            REDDIT_DOC,
            REDDIT_URL,
        ),
    )
    active = {
        "wifi": {"value": "good", "evidence": WIFI_QUOTE, "locator": WIFI_LOCATOR},
        "outlets": {"value": "many", "evidence": OUTLETS_QUOTE},
    }
    mentions = [
        # (id, document, cafe, key, attributes, superseded, rule, needs_review)
        (900001, TIKTOK_DOC, GRUMPY, "grumpy", active, False, "name_exact", False),
        (
            900002,
            TIKTOK_DOC,
            GRUMPY,
            "grumpy-old",
            {"wifi": {"value": "bad", "evidence": "caption"}},
            True,
            "name_exact",
            False,
        ),
        (900003, TIKTOK_DOC, GRUMPY, "grumpy-venue", {}, False, "name_exact", False),
        (
            900004,
            REDDIT_DOC,
            GRUMPY,
            "grumpy-reddit",
            {"noise": {"value": "quiet", "evidence": "quiet in the mornings"}},
            False,
            "name_fuzzy",
            True,
        ),
        (
            900005,
            TIKTOK_DOC,
            ABRACO,
            "abraco",
            {"wifi": {"value": "none", "evidence": "caption"}},
            False,
            "name_exact",
            False,
        ),
    ]
    for mid, doc, cafe, key, attrs, superseded, rule, review in mentions:
        db.execute(
            "insert into cafe_mentions (id, document_id, cafe_id, raw_name, mention_key,"
            " attributes, match_reasons, needs_review, superseded_at)"
            " overriding system value values (%s, %s, %s, 'Grumpy', %s, %s::jsonb, %s::jsonb, %s,"
            " case when %s then now() end)",
            (
                mid,
                doc,
                cafe,
                key,
                json.dumps(attrs),
                json.dumps({"rule": rule}),
                review,
                superseded,
            ),
        )
    return int(request_id)


# --- criterion 5: trace_cafe and attribute_evidence ----------------------------------------


def test_task77_criterion_5_trace_cafe_returns_full_chain_for_wifi(db: Any) -> None:
    request_id = _seed_chain(db)
    rows = _rows(db, "select * from trace_cafe(%s, 'wifi')", GRUMPY)
    assert len(rows) == 1, rows
    row = rows[0]
    assert row["cafe_id"] == GRUMPY
    assert row["cafe_name"] == "Grumpy"
    assert row["attribute"] == "wifi"
    assert _json(row["value"]) == "good"
    assert row["quote"] == WIFI_QUOTE
    assert _json(row["locator"]) == WIFI_LOCATOR
    assert row["document_url"] == TIKTOK_URL
    assert row["source_type"] == "video"
    assert row["platform"] == "tiktok"
    assert row["account_handle"] == "t77creator"
    assert row["account_url"] == ACCOUNT_URL
    assert row["creator_name"] == "T77 Creator"
    assert row["published_at"] is not None
    assert row["collected_at"] is not None
    assert row["harvest_provider"] == "scrapecreators"
    assert row["harvest_capability"] == "tiktok/user-videos"
    assert _json(row["harvest_query"]) == QUERY
    assert row["external_request_id"] == "req-t77-0001"
    assert row["mention_id"] == 900001
    assert row["match_rule"] == "name_exact"
    assert row["needs_review"] is False
    assert request_id > 0


def test_task77_criterion_5_trace_cafe_without_attribute_lists_every_active_attribute(
    db: Any,
) -> None:
    _seed_chain(db)
    rows = _rows(db, "select * from trace_cafe(%s)", GRUMPY)
    got = sorted((r["attribute"], r["mention_id"]) for r in rows)
    # Superseded mention 900002 and venue-only mention 900003 add nothing.
    assert got == [("noise", 900004), ("outlets", 900001), ("wifi", 900001)]
    noise = next(r for r in rows if r["attribute"] == "noise")
    assert noise["harvest_provider"] is None, "a document without a request is still listed"
    assert noise["document_url"] == REDDIT_URL
    assert noise["needs_review"] is True


def test_task77_criterion_5_attribute_evidence_view_matches_trace_cafe(db: Any) -> None:
    _seed_chain(db)
    view = _rows(db, "select * from attribute_evidence where cafe_id = %s", GRUMPY)
    traced = _rows(db, "select * from trace_cafe(%s)", GRUMPY)

    def key(r: dict[str, Any]) -> tuple[Any, ...]:
        return (r["mention_id"], r["attribute"])

    assert sorted(map(key, view)) == sorted(map(key, traced))
    everything = _rows(db, "select mention_id, attribute from attribute_evidence")
    assert sorted(map(key, everything)) == [
        (900001, "outlets"),
        (900001, "wifi"),
        (900004, "noise"),
        (900005, "wifi"),
    ]


def test_task77_criterion_5_cafe_field_provenance_names_the_source(db: Any) -> None:
    request_id = _seed_chain(db)
    db.execute(
        "insert into cafe_field_sources (cafe_id, field, value, source, source_record_id,"
        " fetched_at, harvest_request_id) values"
        " (%s, 'website', 'https://grumpy.example', 'places', 'place-t77', now(), %s)",
        (GRUMPY, request_id),
    )
    rows = _rows(db, "select * from cafe_field_provenance where cafe_id = %s", GRUMPY)
    website = [r for r in rows if r["field"] == "website"]
    assert len(website) == 1, rows
    row = website[0]
    assert (row["value"], row["source"], row["source_record_id"]) == (
        "https://grumpy.example",
        "places",
        "place-t77",
    )
    assert row["harvest_provider"] == "scrapecreators"


@pytest.mark.parametrize(
    "field",
    ["name", "address", "borough", "phone", "website", "opening_hours", "latitude", "longitude"],
)
def test_task77_criterion_4_cafe_field_sources_accepts_listed_fields(db: Any, field: str) -> None:
    _seed_chain(db)
    db.execute(
        "insert into cafe_field_sources (cafe_id, field, value, source)"
        " values (%s, %s, 'x', 'dohmh')",
        (GRUMPY, field),
    )


# --- criterion 3: every document links to a harvest_request ---------------------------------


def _seed_unlinked_documents(db: Any) -> None:
    db.execute(
        "insert into documents (id, source_type, source_name, url, body, raw_meta)"
        " overriding system value values"
        " (900101, 'reddit', 'reddit', 'https://www.reddit.com/r/nyc/comments/t77a/', 'a',"
        '  \'{"platform": "reddit", "post_id": "t77a"}\'),'
        " (900102, 'reddit', 'reddit', 'https://www.reddit.com/r/nyc/comments/t77b/', 'b',"
        '  \'{"platform": "reddit", "post_id": "t77b"}\'),'
        " (900103, 'video', 'tiktok', 'https://www.tiktok.com/@t77x/video/7700000000000000101',"
        "  'c', '{\"platform\": \"tiktok\"}'),"
        " (900104, 'blog', 't77.example', 'https://t77.example/best-cafes', 'd', '{}')"
    )


def _links(db: Any) -> dict[int, int | None]:
    return {
        r["id"]: r["harvest_request_id"]
        for r in _rows(db, "select id, harvest_request_id from documents")
    }


def test_task77_criterion_3_every_document_has_a_harvest_request_after_backfill(db: Any) -> None:
    request_id = _seed_chain(db)
    _seed_unlinked_documents(db)
    db.execute(HARVEST_LOAD.read_text(encoding="utf-8"))
    links = _links(db)
    assert all(v is not None for v in links.values()), links
    assert links[TIKTOK_DOC] == request_id, "a document already linked keeps its request"


def test_task77_criterion_3_unrecoverable_documents_share_explicit_legacy_unknown(db: Any) -> None:
    _seed_unlinked_documents(db)
    db.execute(HARVEST_LOAD.read_text(encoding="utf-8"))
    links = _links(db)
    assert links[900101] == links[900102], "one legacy_unknown request per source"
    legacy = _rows(
        db,
        "select provider, capability, external_request_id, notes from harvest_requests"
        " where id = %s",
        links[900101],
    )[0]
    assert "legacy_unknown" in (legacy["provider"], legacy["capability"]), legacy
    assert legacy["external_request_id"] is None, "never invent request ids"
    assert legacy["notes"] and legacy["notes"].strip(), "legacy_unknown carries a note"
    assert links[900103] != links[900101], "tiktok and reddit are separate sources"


def test_task77_criterion_3_harvest_backfill_is_re_runnable(db: Any) -> None:
    _seed_chain(db)
    _seed_unlinked_documents(db)
    sql = HARVEST_LOAD.read_text(encoding="utf-8")
    db.execute(sql)
    first_links = _links(db)
    first_count = _scalar(db, "select count(*) from harvest_requests")
    db.execute(sql)
    assert _links(db) == first_links
    assert _scalar(db, "select count(*) from harvest_requests") == first_count


# --- criterion 4: cafe_field_sources backfill ----------------------------------------------

FIELD_VALUES: dict[str, object] = {
    "name": "Grumpy Chelsea",
    "address": "224 W 20th St",
    "borough": "Manhattan",
    "phone": "2122555511",
    "website": "https://grumpy.example",
    "opening_hours": "Mo-Su 07:00-19:30",
    "latitude": 40.7425,
    "longitude": -73.9978,
}


def test_task77_criterion_4_fields_backfill_records_every_listed_field(db: Any) -> None:
    db.execute(
        "insert into cafes (id, camis, name, address, borough, phone, website, opening_hours,"
        " latitude, longitude, source) overriding system value values"
        " (900201, '90000077', %s, %s, %s, %s, %s, %s, %s, %s, 'dohmh')",
        tuple(FIELD_VALUES.values()),
    )
    sql = FIELDS_LOAD.read_text(encoding="utf-8")
    db.execute(sql)
    rows = _rows(db, "select field, value, source from cafe_field_sources where cafe_id = 900201")
    by_field: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        by_field.setdefault(r["field"], []).append(r)
    for field, expected in FIELD_VALUES.items():
        assert field in by_field, f"no cafe_field_sources row for {field}"
        values = [r["value"] for r in by_field[field]]
        if isinstance(expected, float):
            assert any(float(v) == pytest.approx(expected) for v in values), (field, values)
        else:
            assert expected in values, (field, values)
        assert all(r["source"] for r in by_field[field])
    count = _scalar(db, "select count(*) from cafe_field_sources")
    db.execute(sql)
    assert _scalar(db, "select count(*) from cafe_field_sources") == count, "not re-runnable"


# --- criterion 2: the locator load never changes values or quotes ---------------------------


def test_task77_criterion_2_locator_load_keeps_values_and_evidence(db: Any) -> None:
    _seed_chain(db)

    def snapshot() -> list[tuple[Any, ...]]:
        return [
            (r["id"], k, v.get("value"), v.get("evidence"), r["evidence"], r["cafe_id"])
            for r in _rows(db, "select id, attributes, evidence, cafe_id from cafe_mentions")
            for k, v in sorted(_json(r["attributes"]).items())
        ]

    before = snapshot()
    db.execute(LOCATOR_LOAD.read_text(encoding="utf-8"))
    assert snapshot() == before
