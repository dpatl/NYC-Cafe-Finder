"""Acceptance tests for task 79, criteria 1 and 2, executed on a real Postgres.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set (CI's service container),
never against Supabase. Uses the task 54 harness: a fresh schema built from
``SCHEMA_MIGRATIONS``, dropped after.

The fixture seeds the manifest's TikTok documents with their real ids and urls (invented
bodies), runs the committed task 77 harvest-requests load (which creates the recorded
requests and links those documents), seeds active mentions whose locators carry the live
sections (``ACTIVE_TIKTOK_SECTIONS``), then runs the task 79 load. Covered:

- every document gets ``raw_meta.section_requests`` equal to the manifest's, keeping its
  other ``raw_meta`` keys; every active attribute gets ``locator.request_key`` equal to
  its document's key for that section, and none where the section is unrecoverable;
- values, evidence and the other locator fields are unchanged; superseded mentions and
  non-TikTok mentions are not touched; no row is inserted or deleted;
- a re-run changes nothing; a document whose url differs is not touched; a key already
  stored on a document or locator (written by a newer harvest) is kept;
- ``trace`` over the loaded rows (``trace_cafe`` + ``pipeline.provenance.trace``): a
  caption quote shows its ``tiktok/user-videos`` request, a transcript quote its
  ``tiktok/video`` request.
"""

from __future__ import annotations

import importlib
import json
import uuid
from collections.abc import Iterator, Mapping
from typing import Any

import pytest

from tests.task79_support import (
    ACTIVE_TIKTOK_SECTIONS,
    DOC89_CAPTION_KEY,
    LOAD,
    MANIFEST,
    TASK77_HARVEST_LOAD,
    TRANSCRIPT_KEY,
    manifest_documents,
)
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

CAFE = 790001
REDDIT_DOC = 790001
SUPERSEDED = 790900
REDDIT_MENTION = 790901
REDDIT_URL = "https://www.reddit.com/r/AskNYC/comments/t79post/"


def _caption(doc: int) -> str:
    return f"caption quote for document {doc} with outlets"


def _spoken(doc: int) -> str:
    return f"spoken quote for document {doc} about wifi"


def _body(doc: int) -> str:
    return f"{_caption(doc)}\n\n#nyc\n\nTranscript:\n{_spoken(doc)}"


@pytest.fixture()
def db() -> Iterator[Any]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    assert LOAD.is_file() and MANIFEST.is_file(), "task 79 load or manifest not committed"
    psycopg = importlib.import_module("psycopg")
    schema = f"t79_{uuid.uuid4().hex[:12]}"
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


def _attributes(doc: int) -> dict[str, Any]:
    attrs: dict[str, Any] = {}
    if (doc, "caption") in ACTIVE_TIKTOK_SECTIONS:
        attrs["outlets"] = {
            "value": "many",
            "evidence": _caption(doc),
            "locator": {"found": True, "section": "caption"},
        }
    if (doc, "transcript") in ACTIVE_TIKTOK_SECTIONS:
        attrs["wifi"] = {
            "value": "good",
            "evidence": _spoken(doc),
            "locator": {"found": True, "section": "transcript"},
        }
    return attrs


def _seed(db: Any, *, url_override: dict[int, str] | None = None) -> dict[int, dict[str, Any]]:
    """Documents, the task 77 requests, a cafe and mentions; returns the manifest docs."""
    docs = manifest_documents()
    override = url_override or {}
    db.execute(
        "insert into cafes (id, name) overriding system value values (%s, 'T79 Cafe')", (CAFE,)
    )
    for doc, entry in docs.items():
        db.execute(
            "insert into documents (id, source_type, source_name, url, body, raw_meta)"
            " overriding system value values (%s, 'video', 'tiktok', %s, %s, %s::jsonb)",
            (doc, override.get(doc, entry["url"]), _body(doc), json.dumps({"keep": f"m{doc}"})),
        )
    db.execute(
        "insert into documents (id, source_type, source_name, url, body)"
        " overriding system value values (%s, 'reddit', 'reddit', %s, 'quiet in the mornings')",
        (REDDIT_DOC, REDDIT_URL),
    )
    db.execute(TASK77_HARVEST_LOAD.read_text(encoding="utf-8"))
    mention = 790100
    for doc in docs:
        attrs = _attributes(doc)
        if not attrs:
            continue
        mention += 1
        _mention(db, mention, doc, f"t79-{doc}", attrs, superseded=False)
    if 89 in docs:
        _mention(db, SUPERSEDED, 89, "t79-old", _attributes(89), superseded=True)
    _mention(
        db,
        REDDIT_MENTION,
        REDDIT_DOC,
        "t79-reddit",
        {
            "noise": {
                "value": "quiet",
                "evidence": "quiet in the mornings",
                "locator": {"found": True, "section": "title"},
            }
        },
        superseded=False,
    )
    return docs


def _mention(
    db: Any, mid: int, doc: int, key: str, attrs: Mapping[str, Any], *, superseded: bool
) -> None:
    db.execute(
        "insert into cafe_mentions (id, document_id, cafe_id, raw_name, mention_key, attributes,"
        " match_reasons, needs_review, superseded_at) overriding system value values"
        " (%s, %s, %s, 'T79 Cafe', %s, %s::jsonb, '{\"rule\": \"name_exact\"}'::jsonb, false,"
        " case when %s then now() end)",
        (mid, doc, CAFE, key, json.dumps(attrs), superseded),
    )


def _run_load(db: Any) -> None:
    db.execute(LOAD.read_text(encoding="utf-8"))


def _state(db: Any) -> dict[str, Any]:
    return {
        "documents": _rows(
            db, "select id, url, body, raw_meta, harvest_request_id from documents order by id"
        ),
        "mentions": _rows(
            db, "select id, attributes, superseded_at from cafe_mentions order by id"
        ),
        "requests": _scalar(db, "select count(*) from harvest_requests"),
    }


def _strip_keys(attrs: Mapping[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for name, attr in attrs.items():
        attr = dict(attr)
        if isinstance(attr.get("locator"), dict):
            attr["locator"] = {k: v for k, v in attr["locator"].items() if k != "request_key"}
        out[name] = attr
    return out


# --- criterion 1: section_requests and locator request keys -----------------------------


def test_criterion_1_load_sets_manifest_section_requests_on_documents(db: Any) -> None:
    docs = _seed(db)
    _run_load(db)
    for row in _rows(db, "select id, raw_meta from documents where source_name = 'tiktok'"):
        entry = docs[row["id"]]
        meta = row["raw_meta"] or {}
        assert meta.get("keep") == f"m{row['id']}", "other raw_meta keys must be kept"
        if entry["section_requests"]:
            assert meta.get("section_requests") == entry["section_requests"], row["id"]
        else:
            assert "section_requests" not in meta or not meta["section_requests"], row["id"]


def test_criterion_1_load_adds_request_key_to_every_recoverable_locator(db: Any) -> None:
    docs = _seed(db)
    _run_load(db)
    rows = _rows(
        db,
        "select m.document_id, m.attributes from cafe_mentions m join documents d"
        " on d.id = m.document_id where d.source_name = 'tiktok' and m.superseded_at is null",
    )
    assert rows
    for row in rows:
        entry = docs[row["document_id"]]
        for name, attr in row["attributes"].items():
            section = attr["locator"]["section"]
            want = entry["section_requests"].get(section)
            got = attr["locator"].get("request_key")
            assert got == want, f"doc {row['document_id']} {name} ({section}): {got} != {want}"


def test_criterion_1_request_keys_resolve_to_recorded_requests(db: Any) -> None:
    _seed(db)
    _run_load(db)
    dangling = _rows(
        db,
        "select m.id, e.key from cafe_mentions m cross join lateral jsonb_each(m.attributes) e"
        " where e.value -> 'locator' ? 'request_key' and not exists (select 1 from"
        " harvest_requests r where r.request_key = e.value -> 'locator' ->> 'request_key')",
    )
    assert not dangling, f"locator keys with no harvest_requests row: {dangling}"


def test_criterion_1_load_never_changes_value_evidence_or_other_locator_fields(db: Any) -> None:
    _seed(db)
    before = {r["id"]: r["attributes"] for r in _state(db)["mentions"]}
    _run_load(db)
    after = {r["id"]: r["attributes"] for r in _state(db)["mentions"]}
    assert before.keys() == after.keys()
    for mid, attrs in after.items():
        assert _strip_keys(attrs) == before[mid], f"mention {mid} changed beyond request_key"


def test_criterion_1_load_leaves_superseded_and_non_tiktok_mentions_alone(db: Any) -> None:
    _seed(db)
    before = {r["id"]: r for r in _state(db)["mentions"]}
    _run_load(db)
    after = {r["id"]: r for r in _state(db)["mentions"]}
    assert after[SUPERSEDED] == before[SUPERSEDED]
    assert after[REDDIT_MENTION] == before[REDDIT_MENTION]


def test_criterion_1_load_inserts_and_deletes_nothing(db: Any) -> None:
    _seed(db)
    before = _state(db)
    _run_load(db)
    after = _state(db)
    assert after["requests"] == before["requests"], "no new harvest_requests rows"
    assert [r["id"] for r in after["documents"]] == [r["id"] for r in before["documents"]]
    assert [r["id"] for r in after["mentions"]] == [r["id"] for r in before["mentions"]]
    for b, a in zip(before["documents"], after["documents"], strict=True):
        assert (a["url"], a["body"], a["harvest_request_id"]) == (
            b["url"],
            b["body"],
            b["harvest_request_id"],
        ), f"document {a['id']}: only raw_meta may change"


def test_criterion_1_load_is_rerunnable(db: Any) -> None:
    _seed(db)
    _run_load(db)
    first = _state(db)
    _run_load(db)
    assert _state(db) == first


def test_criterion_1_adversarial_document_with_other_url_is_not_touched(db: Any) -> None:
    _seed(db, url_override={89: "https://www.tiktok.com/@someoneelse/video/1"})
    before = {r["id"]: r for r in _state(db)["documents"]}
    mentions_before = _rows(db, "select id, attributes from cafe_mentions where document_id = 89")
    _run_load(db)
    after = {r["id"]: r for r in _state(db)["documents"]}
    assert after[89] == before[89], "a document whose url differs must not be touched"
    assert _rows(db, "select id, attributes from cafe_mentions where document_id = 89") == (
        mentions_before
    )


def test_criterion_1_adversarial_newer_document_section_requests_are_kept(db: Any) -> None:
    _seed(db)
    newer = {"caption": "t78:scrapecreators:tiktok/user-videos:newer", "transcript": "t78:x"}
    db.execute(
        "update documents set raw_meta = raw_meta || jsonb_build_object('section_requests',"
        " %s::jsonb) where id = 89",
        (json.dumps(newer),),
    )
    _run_load(db)
    meta = _scalar(db, "select raw_meta from documents where id = 89")
    assert meta["section_requests"] == newer, "a key written by a newer harvest is kept"


def test_criterion_1_adversarial_existing_locator_request_key_is_kept(db: Any) -> None:
    _seed(db)
    mid = _scalar(
        db,
        "select id from cafe_mentions where document_id = 89 and superseded_at is null",
    )
    db.execute(
        "update cafe_mentions set attributes = jsonb_set(attributes,"
        " '{outlets,locator,request_key}', '\"t78:newer-extraction\"') where id = %s",
        (mid,),
    )
    _run_load(db)
    attrs = _scalar(db, "select attributes from cafe_mentions where id = %s", mid)
    assert attrs["outlets"]["locator"]["request_key"] == "t78:newer-extraction"


# --- criterion 2: trace over the loaded rows --------------------------------------------


class _Result:
    def __init__(self, data: list[dict[str, Any]]) -> None:
        self.data = data


class _Query:
    def __init__(self, conn: Any, sql: str, params: tuple[Any, ...]) -> None:
        self.conn, self.sql, self.params = conn, sql, params

    def select(self, *_: Any, **__: Any) -> _Query:
        return self

    def in_(self, column: str, values: list[Any]) -> _Query:
        assert column == "request_key"
        self.sql += " where request_key = any(%s)"
        self.params = (list(values),)
        return self

    def execute(self) -> _Result:
        return _Result(_rows(self.conn, self.sql, *self.params))


class _PgClient:
    """Read-only adapter: just what ``pipeline.provenance.trace.datapoints`` calls."""

    def __init__(self, conn: Any) -> None:
        self.conn = conn

    def rpc(self, name: str, params: Mapping[str, Any]) -> _Query:
        assert name == "trace_cafe"
        return _Query(
            self.conn,
            "select * from trace_cafe(%s, %s)",
            (params["p_cafe_id"], params.get("p_attribute")),
        )

    def table(self, name: str) -> _Query:
        assert name == "harvest_requests", name
        return _Query(self.conn, "select * from harvest_requests", ())


def _points(db: Any) -> list[dict[str, Any]]:
    from pipeline.provenance.trace import datapoints

    return datapoints(_PgClient(db), CAFE)


def test_criterion_2_trace_caption_quote_shows_its_user_videos_request(db: Any) -> None:
    _seed(db)
    _run_load(db)
    caption = [p for p in _points(db) if p["quote"] == _caption(89)]
    assert len(caption) == 1, "doc 89 caption datapoint missing"
    point = caption[0]
    assert point["harvest_request_key"] == DOC89_CAPTION_KEY
    assert point["harvest_capability"] == "tiktok/user-videos"
    assert point["harvest_factory_run_id"] == 383
    assert point["harvest_source"] == "section"


def test_criterion_2_trace_transcript_quote_shows_its_tiktok_video_request(db: Any) -> None:
    _seed(db)
    _run_load(db)
    spoken = [p for p in _points(db) if p["quote"] == _spoken(88)]
    assert len(spoken) == 1, "doc 88 transcript datapoint missing"
    point = spoken[0]
    assert point["harvest_request_key"] == TRANSCRIPT_KEY
    assert point["harvest_capability"] == "tiktok/video"
    assert point["harvest_factory_run_id"] == 461


def test_criterion_2_sweep_every_recovered_datapoint_traces_to_its_section_request(
    db: Any,
) -> None:
    docs = _seed(db)
    _run_load(db)
    points = _points(db)
    assert points
    by_quote = {(d, s): k for d, e in docs.items() for s, k in e["section_requests"].items()}
    tiktok = [p for p in points if p["document_id"] in docs]  # the Reddit mention is not swept
    seeded = sum(len(_attributes(d)) for d in docs)
    assert len(tiktok) == seeded, f"{len(tiktok)} TikTok datapoints, {seeded} seeded"
    for p in tiktok:
        doc = p["document_id"]
        assert p["quote"] in (_caption(doc), _spoken(doc)), p
        key = by_quote.get((doc, p["section"]))
        if key is None:
            assert p["harvest_source"] == "document", p
            continue
        assert p["harvest_source"] == "section"
        assert p["harvest_request_key"] == key
        want = "tiktok/video" if p["section"] == "transcript" else None
        if want:
            assert p["harvest_capability"] == want
