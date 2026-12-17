"""Acceptance tests for task 83, criterion 1, executed on a real Postgres.

Pinned for the implementer: a migration ``supabase/migrations/<version>_section_request_view.sql``
(applied with ``apply_migration``, the committed copy byte-equal) replaces
``attribute_evidence`` so its harvest columns come from the request named by
``attributes.<attr>.locator.request_key`` when that key names a ``harvest_requests`` row,
else from ``documents.harvest_request_id``. A new column ``harvest_source`` says which:
``'section'`` (the locator's request), ``'document'`` (the document's), or null when the
row has neither. Every ``harvest_*`` column of a row (provider, capability, query,
external id, request id, fetched_at, credits, factory task and run, notes) comes from the
same request. ``trace_cafe`` returns the same rows, columns included. The view stays
``security_invoker``; ``trace_cafe`` stays ``security invoker`` (never definer).

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
Uses the task 54 harness: a fresh schema from ``SCHEMA_MIGRATIONS``, dropped after.
Seeded ids start at 830001; urls and request keys are invented, except the real-data case,
which runs the committed task 77 and task 79 loads over the manifest's TikTok documents.
"""

from __future__ import annotations

import importlib
import json
import uuid
from collections.abc import Iterator, Mapping
from typing import Any

import pytest

from tests.task79_support import DOC89_CAPTION_KEY, LOAD, MANIFEST, TRANSCRIPT_KEY
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

CAFE = 830001
DOC = 830001  # a TikTok video whose body has a caption and a transcript
BARE_DOC = 830002  # a document with no recorded request
DOC_REQ, CAPTION_REQ = 830001, 830002
DOC_KEY = "t83:test:scrapecreators:tiktok/video"
CAPTION_KEY = "t83:test:scrapecreators:tiktok/user-videos"
TIKTOK_URL = "https://www.tiktok.com/@t83creator/video/7800000000000000083"
CAPTION_QUOTE = "outlets at every table"
SPOKEN_QUOTE = "the wifi is fast here"

HARVEST_COLUMNS = (
    "harvest_provider",
    "harvest_capability",
    "harvest_query",
    "external_request_id",
    "harvest_request_id",
    "harvest_fetched_at",
    "harvest_credits",
    "harvest_factory_task_id",
    "harvest_factory_run_id",
    "harvest_notes",
)
# Columns the task 77 view already had; consumers (trace, scripts) read them by name.
TASK77_COLUMNS = (
    "cafe_id",
    "cafe_name",
    "attribute",
    "value",
    "quote",
    "locator",
    "document_url",
    "source_type",
    "platform",
    "account_handle",
    "account_url",
    "creator_name",
    "published_at",
    "collected_at",
    "mention_id",
    "match_rule",
    "needs_review",
    "document_id",
    *HARVEST_COLUMNS,
)


@pytest.fixture()
def schema_conn() -> Iterator[tuple[Any, str]]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    # Task 182 adds a later migration (the monid provider check) after this one.
    task83 = [n for n in SCHEMA_MIGRATIONS if n.endswith("_section_request_view.sql")]
    assert len(task83) == 1, SCHEMA_MIGRATIONS
    assert (MIGRATIONS / task83[0]).is_file(), "task 83 migration not committed"
    psycopg = importlib.import_module("psycopg")
    schema = f"t83_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        conn.execute(f"create schema {schema}")
        conn.execute(f"set search_path to {schema}")
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        yield conn, schema
    finally:
        conn.execute("reset role")
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


@pytest.fixture()
def db(schema_conn: tuple[Any, str]) -> Any:
    return schema_conn[0]


def _rows(conn: Any, sql: str, *params: object) -> list[dict[str, Any]]:
    cur = conn.execute(sql, params)
    names = [d.name for d in cur.description]
    return [dict(zip(names, row, strict=True)) for row in cur.fetchall()]


def _scalar(conn: Any, sql: str, *params: object) -> Any:
    row = conn.execute(sql, params).fetchone()
    assert row is not None
    return row[0]


def _request(conn: Any, rid: int, key: str, capability: str, run: int, query: object) -> None:
    conn.execute(
        "insert into harvest_requests (id, provider, capability, query_or_params,"
        " external_request_id, fetched_at, credits, factory_task_id, factory_run_id, notes,"
        " request_key) overriding system value values (%s, 'scrapecreators', %s, %s::jsonb,"
        " %s, %s::timestamptz, %s, %s, %s, %s, %s)",
        (
            rid,
            capability,
            json.dumps(query),
            f"ext-{rid}",
            f"2026-11-{run % 28 + 1:02d}T12:00:00Z",
            run / 100,
            run // 10,
            run,
            f"note for {key}",
            key,
        ),
    )


def _seed_base(conn: Any) -> None:
    conn.execute(
        "insert into cafes (id, name) overriding system value values (%s, 'T83 Cafe')", (CAFE,)
    )
    _request(conn, DOC_REQ, DOC_KEY, "tiktok/video", 461, {"url": TIKTOK_URL})
    _request(conn, CAPTION_REQ, CAPTION_KEY, "tiktok/user-videos", 383, {"handle": "t83creator"})
    conn.execute(
        "insert into documents (id, source_type, source_name, url, body, harvest_request_id)"
        " overriding system value values (%s, 'video', 'tiktok', %s, %s, %s)",
        (DOC, TIKTOK_URL, f"{CAPTION_QUOTE}\n\nTranscript:\n{SPOKEN_QUOTE}", DOC_REQ),
    )
    conn.execute(
        "insert into documents (id, source_type, source_name, url, body)"
        " overriding system value values (%s, 'video', 'tiktok', %s, 'no request recorded')",
        (BARE_DOC, TIKTOK_URL + "?bare"),
    )


def _mention(
    conn: Any, mid: int, doc: int, attrs: Mapping[str, Any], *, superseded: bool = False
) -> None:
    conn.execute(
        "insert into cafe_mentions (id, document_id, cafe_id, raw_name, mention_key, attributes,"
        " match_reasons, needs_review, superseded_at) overriding system value values"
        " (%s, %s, %s, 'T83 Cafe', %s, %s::jsonb, '{\"rule\": \"name_exact\"}'::jsonb, false,"
        " case when %s then now() end)",
        (mid, doc, CAFE, f"t83-{mid}", json.dumps(attrs), superseded),
    )


def _attr(quote: str, locator: object) -> dict[str, Any]:
    out: dict[str, Any] = {"value": "yes", "evidence": quote}
    if locator is not _ABSENT:
        out["locator"] = locator
    return out


_ABSENT = object()


def _evidence(conn: Any, attribute: str | None = None) -> list[dict[str, Any]]:
    sql = "select * from attribute_evidence where cafe_id = %s"
    params: tuple[Any, ...] = (CAFE,)
    if attribute:
        sql += " and attribute = %s"
        params += (attribute,)
    return _rows(conn, sql + " order by attribute, mention_id", *params)


def _one(conn: Any, attribute: str) -> dict[str, Any]:
    rows = _evidence(conn, attribute)
    assert len(rows) == 1, f"{attribute}: {len(rows)} attribute_evidence rows"
    return rows[0]


def _request_row(conn: Any, rid: int) -> dict[str, Any]:
    row = _rows(conn, "select * from harvest_requests where id = %s", rid)[0]
    return {
        "harvest_provider": row["provider"],
        "harvest_capability": row["capability"],
        "harvest_query": row["query_or_params"],
        "external_request_id": row["external_request_id"],
        "harvest_request_id": row["id"],
        "harvest_fetched_at": row["fetched_at"],
        "harvest_credits": row["credits"],
        "harvest_factory_task_id": row["factory_task_id"],
        "harvest_factory_run_id": row["factory_run_id"],
        "harvest_notes": row["notes"],
    }


def _harvest(row: Mapping[str, Any]) -> dict[str, Any]:
    return {k: row[k] for k in HARVEST_COLUMNS}


NULL_HARVEST = dict.fromkeys(HARVEST_COLUMNS)


# --- criterion 1: section request preferred ---------------------------------------------


def test_criterion_1_caption_quote_on_transcript_document_gets_the_section_request(
    db: Any,
) -> None:
    _seed_base(db)
    _mention(
        db,
        830101,
        DOC,
        {
            "outlets": _attr(
                CAPTION_QUOTE, {"found": True, "section": "caption", "request_key": CAPTION_KEY}
            )
        },
    )
    row = _one(db, "outlets")
    assert row["harvest_source"] == "section"
    assert _harvest(row) == _request_row(db, CAPTION_REQ), "every harvest_* column from it"
    assert row["harvest_capability"] == "tiktok/user-videos"
    assert row["document_id"] == DOC, "the document columns are still the document's"


def test_criterion_1_transcript_quote_without_key_gets_the_document_request(db: Any) -> None:
    _seed_base(db)
    _mention(
        db,
        830102,
        DOC,
        {"wifi": _attr(SPOKEN_QUOTE, {"found": True, "section": "transcript"})},
    )
    row = _one(db, "wifi")
    assert row["harvest_source"] == "document"
    assert _harvest(row) == _request_row(db, DOC_REQ)


def test_criterion_1_caption_and_transcript_in_one_mention_each_get_their_own_request(
    db: Any,
) -> None:
    _seed_base(db)
    _mention(
        db,
        830103,
        DOC,
        {
            "outlets": _attr(
                CAPTION_QUOTE,
                {"found": True, "section": "caption", "request_key": CAPTION_KEY},
            ),
            "wifi": _attr(
                SPOKEN_QUOTE, {"found": True, "section": "transcript", "request_key": DOC_KEY}
            ),
            "noise": _attr("quiet", {"found": True, "section": "transcript"}),
        },
    )
    outlets, wifi, noise = _one(db, "outlets"), _one(db, "wifi"), _one(db, "noise")
    assert (outlets["harvest_source"], outlets["harvest_request_id"]) == ("section", CAPTION_REQ)
    assert (wifi["harvest_source"], wifi["harvest_request_id"]) == ("section", DOC_REQ)
    assert (noise["harvest_source"], noise["harvest_request_id"]) == ("document", DOC_REQ)


def test_criterion_1_section_request_used_when_document_has_none(db: Any) -> None:
    _seed_base(db)
    _mention(
        db,
        830104,
        BARE_DOC,
        {"outlets": _attr(CAPTION_QUOTE, {"section": "caption", "request_key": CAPTION_KEY})},
    )
    row = _one(db, "outlets")
    assert row["harvest_source"] == "section"
    assert _harvest(row) == _request_row(db, CAPTION_REQ)


def test_criterion_1_adversarial_unknown_request_key_falls_back_to_the_document(
    db: Any,
) -> None:
    _seed_base(db)
    _mention(
        db,
        830105,
        DOC,
        {"outlets": _attr(CAPTION_QUOTE, {"section": "caption", "request_key": "t83:no-such"})},
    )
    row = _one(db, "outlets")  # exactly one row: no fan-out, no drop
    assert row["harvest_source"] == "document"
    assert _harvest(row) == _request_row(db, DOC_REQ), "no column may mix the two requests"


def test_criterion_1_adversarial_unknown_key_and_no_document_request_gives_nulls(
    db: Any,
) -> None:
    _seed_base(db)
    _mention(
        db,
        830106,
        BARE_DOC,
        {"outlets": _attr(CAPTION_QUOTE, {"section": "caption", "request_key": "t83:no-such"})},
    )
    row = _one(db, "outlets")
    assert row["harvest_source"] is None, "neither request exists"
    assert _harvest(row) == NULL_HARVEST


@pytest.mark.parametrize(
    "locator",
    [
        {"section": "caption", "request_key": None},
        {"section": "caption", "request_key": ""},
        {"section": "caption", "request_key": 830002},
        {"section": "caption", "request_key": {"key": CAPTION_KEY}},
        {"section": "caption", "request_key": [CAPTION_KEY]},
        {"section": "caption"},
        {},
        None,
        "caption",
        [CAPTION_KEY],
        _ABSENT,
    ],
    ids=[
        "key-null",
        "key-empty",
        "key-number-equal-to-a-request-id",
        "key-object",
        "key-array",
        "no-key",
        "empty-locator",
        "locator-null",
        "locator-string",
        "locator-array",
        "locator-absent",
    ],
)
def test_criterion_1_adversarial_malformed_locator_falls_back_cleanly(
    db: Any, locator: object
) -> None:
    _seed_base(db)
    _mention(db, 830107, DOC, {"outlets": _attr(CAPTION_QUOTE, locator)})
    row = _one(db, "outlets")
    assert row["harvest_source"] == "document", locator
    assert _harvest(row) == _request_row(db, DOC_REQ), locator


def test_criterion_1_adversarial_non_object_attribute_values_do_not_break_the_view(
    db: Any,
) -> None:
    _seed_base(db)
    _mention(
        db,
        830108,
        DOC,
        {
            "odd": "just a string",
            "num": 3,
            "outlets": _attr(CAPTION_QUOTE, {"section": "caption", "request_key": CAPTION_KEY}),
        },
    )
    rows = {r["attribute"]: r for r in _evidence(db)}
    assert set(rows) == {"odd", "num", "outlets"}, "one row per attribute, as before"
    assert rows["odd"]["harvest_source"] == "document"
    assert rows["num"]["harvest_source"] == "document"
    assert rows["outlets"]["harvest_source"] == "section"


def test_criterion_1_superseded_mentions_stay_out(db: Any) -> None:
    _seed_base(db)
    _mention(
        db,
        830109,
        DOC,
        {"outlets": _attr(CAPTION_QUOTE, {"section": "caption", "request_key": CAPTION_KEY})},
        superseded=True,
    )
    assert _evidence(db) == []


def test_criterion_1_trace_cafe_returns_the_view_rows_with_harvest_source(db: Any) -> None:
    _seed_base(db)
    _mention(
        db,
        830110,
        DOC,
        {
            "outlets": _attr(CAPTION_QUOTE, {"section": "caption", "request_key": CAPTION_KEY}),
            "wifi": _attr(SPOKEN_QUOTE, {"section": "transcript"}),
            "seating": _attr("big tables", {"section": "caption", "request_key": "t83:gone"}),
        },
    )
    traced = _rows(db, "select * from trace_cafe(%s)", CAFE)
    assert "harvest_source" in traced[0]
    view = _evidence(db)
    key = ("attribute", "mention_id")
    assert sorted(traced, key=lambda r: [r[k] for k in key]) == sorted(
        view, key=lambda r: [r[k] for k in key]
    )
    by_attr = {r["attribute"]: r for r in traced}
    assert by_attr["outlets"]["harvest_source"] == "section"
    assert by_attr["outlets"]["harvest_request_id"] == CAPTION_REQ
    assert by_attr["wifi"]["harvest_source"] == "document"
    assert by_attr["seating"]["harvest_source"] == "document"
    only = _rows(db, "select * from trace_cafe(%s, %s)", CAFE, "outlets")
    assert len(only) == 1
    assert (only[0]["harvest_source"], only[0]["harvest_request_id"]) == ("section", CAPTION_REQ)


def test_criterion_1_view_keeps_every_task77_column(db: Any) -> None:
    cols = {
        r["column_name"]
        for r in _rows(
            db,
            "select column_name from information_schema.columns"
            " where table_schema = current_schema() and table_name = 'attribute_evidence'",
        )
    }
    missing = [c for c in (*TASK77_COLUMNS, "harvest_source") if c not in cols]
    assert not missing, f"attribute_evidence lacks {missing}"


def test_criterion_1_view_stays_security_invoker_and_trace_cafe_is_not_definer(
    db: Any,
) -> None:
    options = _scalar(
        db,
        "select reloptions from pg_class where oid = 'attribute_evidence'::regclass",
    )
    assert options and "security_invoker=true" in options, options
    definer = _scalar(
        db,
        "select prosecdef from pg_proc where oid = 'trace_cafe(bigint, text)'::regprocedure",
    )
    assert definer is False, "trace_cafe must run with the caller's rights"


def test_criterion_1_adversarial_caller_without_harvest_rights_cannot_read_through_view(
    schema_conn: tuple[Any, str],
) -> None:
    """security_invoker in practice: a role that may read the mention tables but not
    harvest_requests is refused, through the view and through trace_cafe."""
    db, schema = schema_conn
    psycopg = importlib.import_module("psycopg")
    _seed_base(db)
    _mention(
        db,
        830111,
        DOC,
        {"outlets": _attr(CAPTION_QUOTE, {"section": "caption", "request_key": CAPTION_KEY})},
    )
    role = f"t83_{uuid.uuid4().hex[:10]}"
    db.execute(f"create role {role} nologin")
    try:
        db.execute(f"grant usage on schema {schema} to {role}")
        db.execute(
            "grant select on cafe_mentions, documents, cafes, content_creators,"
            f" attribute_evidence to {role}"
        )
        db.execute(f"set role {role}")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            db.execute("select * from attribute_evidence").fetchall()
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            db.execute("select * from trace_cafe(%s)", (CAFE,)).fetchall()
    finally:
        db.execute("reset role")
        db.execute(f"drop owned by {role}")
        db.execute(f"drop role {role}")


# --- criterion 1, real data: the task 77 + task 79 loads --------------------------------


def _load_real(db: Any) -> dict[int, dict[str, Any]]:
    assert LOAD.is_file() and MANIFEST.is_file(), "task 79 load or manifest not committed"
    from tests import test_task79_postgres as t79

    docs = t79._seed(db)
    t79._run_load(db)
    return docs


def test_criterion_1_real_data_doc89_caption_shows_its_user_videos_request(db: Any) -> None:
    from tests import test_task79_postgres as t79

    _load_real(db)
    rows = _rows(
        db,
        "select * from attribute_evidence where document_id = 89 and quote = %s",
        t79._caption(89),
    )
    assert len(rows) == 1
    row = rows[0]
    want = _scalar(db, "select id from harvest_requests where request_key = %s", DOC89_CAPTION_KEY)
    assert row["harvest_source"] == "section"
    assert row["harvest_request_id"] == want
    assert row["harvest_capability"] == "tiktok/user-videos"
    assert row["harvest_factory_run_id"] == 383
    doc_req = _scalar(db, "select harvest_request_id from documents where id = 89")
    assert doc_req != want, "fixture check: the document request differs from the section's"


def test_criterion_1_real_data_doc88_transcript_shows_its_tiktok_video_request(db: Any) -> None:
    from tests import test_task79_postgres as t79

    _load_real(db)
    rows = _rows(
        db,
        "select * from trace_cafe(%s) where document_id = 88 and quote = %s",
        t79.CAFE,
        t79._spoken(88),
    )
    assert len(rows) == 1
    want = _scalar(db, "select id from harvest_requests where request_key = %s", TRANSCRIPT_KEY)
    assert rows[0]["harvest_source"] == "section"
    assert rows[0]["harvest_request_id"] == want
    assert rows[0]["harvest_capability"] == "tiktok/video"
    assert rows[0]["harvest_factory_run_id"] == 461


def test_criterion_1_sweep_every_active_attribute_uses_section_then_document_request(
    db: Any,
) -> None:
    """Over every loaded row: the view's request is the locator's when the key resolves,
    else the document's; harvest_source names it; one view row per active attribute."""
    _load_real(db)
    expected = _rows(
        db,
        "select m.id as mention_id, e.key as attribute,"
        " d.harvest_request_id as doc_req,"
        " (select r.id from harvest_requests r where jsonb_typeof(e.value) = 'object'"
        "   and jsonb_typeof(e.value -> 'locator') = 'object'"
        "   and r.request_key = e.value -> 'locator' ->> 'request_key') as sec_req"
        " from cafe_mentions m cross join lateral jsonb_each(m.attributes) e"
        " join documents d on d.id = m.document_id where m.superseded_at is null",
    )
    got = {
        (r["mention_id"], r["attribute"]): r
        for r in _rows(
            db,
            "select mention_id, attribute, harvest_request_id, harvest_source,"
            " harvest_capability from attribute_evidence",
        )
    }
    assert len(got) == len(expected), "one view row per active attribute"
    sections = 0
    for e in expected:
        row = got[(e["mention_id"], e["attribute"])]
        if e["sec_req"] is not None:
            sections += 1
            assert (row["harvest_source"], row["harvest_request_id"]) == ("section", e["sec_req"])
        elif e["doc_req"] is not None:
            assert (row["harvest_source"], row["harvest_request_id"]) == ("document", e["doc_req"])
        else:
            assert (row["harvest_source"], row["harvest_request_id"]) == (None, None)
    assert sections > 0, "the loads produced no locator keys to sweep"


def test_criterion_1_python_trace_agrees_with_the_sql_harvest_source(db: Any) -> None:
    """``pipeline.provenance.trace.datapoints`` and the SQL path name the same request."""
    from tests import test_task79_postgres as t79

    _load_real(db)
    points = t79._points(db)
    sql = {
        (r["mention_id"], r["attribute"]): r
        for r in _rows(db, "select * from trace_cafe(%s)", t79.CAFE)
    }
    assert points
    for p in points:
        row = sql[(p["mention_id"], p["attribute"])]
        assert p["harvest_source"] == row["harvest_source"], p
        assert p["harvest_request_id"] == row["harvest_request_id"], p
