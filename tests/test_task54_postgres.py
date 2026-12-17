"""Acceptance tests for task 54, criteria 1 and 2 (and the task 49 review follow-up),
checked by execution on a real Postgres.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, so a local
``uv run pytest`` stays green without a server. CI sets it next to a postgres
service container (see ``tests/test_task54_ci_postgres.py``).

Each test gets a fresh schema named ``t54_<random>`` built from the committed
migrations (``supabase/migrations``), sets ``search_path`` to it, and drops it
afterwards. The rendered SQL uses unqualified table names, so it runs in that
schema. A url naming Supabase is refused: these tests never touch the live DB.

Driver: ``psycopg`` 3 (a dev dependency the implementer adds), imported at run time.

Covered:

- ``DOWNGRADE_GUARD`` over a truth table of stored/new ``raw_meta`` pairs, executed
  through ``render_documents_sql``; each verdict must also agree with
  ``should_replace`` (the Python layer) for the same pair.
- ``prepare --allow-downgrade-urls``: the unguarded variant lets a listed downgrade
  land, still keeps the content-hash guard, and leaves unlisted urls guarded.
- ``pipeline.extract.load.render_mentions_sql``: insert, the ``legacy_link`` merge of
  ``match_candidates`` (stored legacy entries first, fresh ones for other cafes
  after), the ``rule = 'human'`` guard, re-run idempotence and ``processed_at``.
"""

from __future__ import annotations

import importlib
import json
import os
import uuid
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract.load import MentionRow, render_mentions_sql
from pipeline.harvest.document import DocumentRow, content_hash
from pipeline.harvest.prepare import EXIT_OK, main
from pipeline.harvest.reddit import from_reddit_response
from pipeline.harvest.sql import render_documents_sql, should_replace

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "supabase" / "migrations"


def _versioned(name: str) -> str:
    """The committed ``<14-digit version>_<name>.sql``; the version is the one
    ``apply_migration`` gave, so it is looked up. A missing file keeps a placeholder
    name, so the fixture fails loudly instead of building a partial schema."""
    found = sorted(p.name for p in MIGRATIONS.glob(f"*_{name}.sql"))
    return found[-1] if found else f"<missing>_{name}.sql"


SCHEMA_MIGRATIONS = (
    "20261129001739_baseline_product_tables.sql",
    # cafes.website / cafes.opening_hours and cafe_sources (task 77 reads them).
    "20261129001750_cafe_sources_and_reviews.sql",
    "20261129002723_qualitative_harvest_schema.sql",
    "20261202031621_cafes_match_exclude.sql",
    # Task 77: harvest_requests, documents provenance columns, cafe_field_sources,
    # attribute_evidence, cafe_field_provenance, trace_cafe.
    _versioned("provenance_schema"),
    # Task 83: attribute_evidence / trace_cafe prefer the locator's section request and
    # expose harvest_source ('section' | 'document').
    _versioned("section_request_view"),
    # Task 182: provider 'monid' in the harvest_requests provider check.
    _versioned("harvest_requests_provider_monid"),
)
ENV_VAR = "TEST_DATABASE_URL"
DATABASE_URL = os.environ.get(ENV_VAR, "")

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]


@pytest.fixture()
def db() -> Iterator[Any]:
    """An autocommit connection whose search_path is a fresh migrated schema."""
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t54_{uuid.uuid4().hex[:12]}"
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


def _run(conn: Any, statements: list[str]) -> None:
    for statement in statements:
        conn.execute(statement)


def _one(conn: Any, sql: str, *params: object) -> Any:
    row = conn.execute(sql, params).fetchone()
    assert row is not None
    return row


# --- the downgrade guard truth table --------------------------------------------------

URL = "https://www.reddit.com/r/nyc/comments/t54guard/"


def _row(body: str, raw_meta: Mapping[str, object]) -> DocumentRow:
    return DocumentRow(
        source_type="reddit",
        source_name="reddit",
        url=URL,
        creator_id=None,
        title="Laptop cafes?",
        body=body,
        published_at=None,
        media_kind="text",
        raw_meta=dict(raw_meta),
        content_hash=content_hash(body),
    )


def _stored_export(row: DocumentRow) -> dict[str, Any]:
    exported = {
        "url": row.url,
        "body": row.body,
        "raw_meta": dict(row.raw_meta),
        "content_hash": row.content_hash,
    }
    loaded: dict[str, Any] = json.loads(json.dumps(exported))
    return loaded


# (case id, stored raw_meta, new raw_meta, update lands)
TRUTH_TABLE: list[tuple[str, dict[str, object], dict[str, object], bool]] = [
    ("no-keys", {}, {}, True),
    ("fewer-comments", {"comments_kept": 5}, {"comments_kept": 2}, False),
    (
        "fewer-comments-same-seen",
        {"comments_seen": 200, "comments_kept": 5},
        {"comments_seen": 200, "comments_kept": 2},
        False,
    ),
    ("more-comments", {"comments_kept": 2}, {"comments_kept": 5}, True),
    ("equal-comments", {"comments_kept": 5}, {"comments_kept": 5}, True),
    ("zero-to-some", {"comments_kept": 0}, {"comments_kept": 3}, True),
    ("new-lacks-count", {"comments_kept": 5}, {}, True),
    ("stored-lacks-count", {}, {"comments_kept": 2}, True),
    ("stored-count-null", {"comments_kept": None}, {"comments_kept": 2}, True),
    ("stored-count-string", {"comments_kept": "5"}, {"comments_kept": 2}, True),
    ("lost-transcript", {"has_transcript": True}, {"has_transcript": False}, False),
    ("transcript-key-dropped", {"has_transcript": True}, {}, False),
    ("transcript-null", {"has_transcript": True}, {"has_transcript": None}, False),
    ("kept-transcript", {"has_transcript": True}, {"has_transcript": True}, True),
    ("gained-transcript", {"has_transcript": False}, {"has_transcript": True}, True),
    ("never-transcript", {"has_transcript": False}, {"has_transcript": False}, True),
    ("stored-transcript-unknown", {}, {"has_transcript": False}, True),
    ("stored-transcript-string", {"has_transcript": "true"}, {"has_transcript": False}, True),
    (
        "more-comments-but-lost-transcript",
        {"comments_kept": 5, "has_transcript": True},
        {"comments_kept": 6, "has_transcript": False},
        False,
    ),
    (
        "fewer-comments-kept-transcript",
        {"comments_kept": 5, "has_transcript": True},
        {"comments_kept": 4, "has_transcript": True},
        False,
    ),
    (
        "both-better",
        {"comments_kept": 5, "has_transcript": False},
        {"comments_kept": 6, "has_transcript": True},
        True,
    ),
]


@pytest.mark.parametrize(
    ("stored_meta", "new_meta", "lands"),
    [pytest.param(s, n, lands, id=case) for case, s, n, lands in TRUTH_TABLE],
)
def test_criterion_2_downgrade_guard_truth_table_on_postgres(
    db: Any, stored_meta: dict[str, object], new_meta: dict[str, object], lands: bool
) -> None:
    stored = _row("stored body: Devocion has outlets", stored_meta)
    new = _row("refetched body: Devocion has outlets and wifi", new_meta)
    _run(db, render_documents_sql([stored], allow_legacy=True))
    _run(db, render_documents_sql([new], allow_legacy=True))
    body, meta = _one(db, "select body, raw_meta from documents where url = %s", URL)
    assert (body == new.body) is lands
    assert meta == (new_meta if lands else stored_meta)
    # The SQL guard and should_replace must give the same verdict.
    assert should_replace(_stored_export(stored), new) is lands


def test_criterion_2_guard_update_resets_processed_at_only_when_it_lands(db: Any) -> None:
    stored = _row("stored body", {"comments_kept": 5})
    _run(db, render_documents_sql([stored], allow_legacy=True))
    db.execute("update documents set processed_at = now() where url = %s", (URL,))
    _run(db, render_documents_sql([_row("smaller body", {"comments_kept": 1})], allow_legacy=True))
    assert _one(db, "select processed_at from documents where url = %s", URL)[0] is not None
    _run(db, render_documents_sql([_row("bigger body", {"comments_kept": 9})], allow_legacy=True))
    assert _one(db, "select processed_at from documents where url = %s", URL)[0] is None


def test_criterion_2_equal_hash_refetch_is_a_no_op_on_postgres(db: Any) -> None:
    stored = _row("same body", {"comments_kept": 5})
    _run(db, render_documents_sql([stored], allow_legacy=True))
    db.execute("update documents set processed_at = now() where url = %s", (URL,))
    _run(db, render_documents_sql([stored], allow_legacy=True))
    assert _one(db, "select processed_at from documents where url = %s", URL)[0] is not None


# --- --allow-downgrade-urls executed --------------------------------------------------

POST: dict[str, Any] = {
    "id": "t54allow",
    "subreddit": "nyc",
    "title": "Laptop cafes?",
    "num_comments": 200,
}
OTHER: dict[str, Any] = {**POST, "id": "t54other", "title": "Quiet cafes?"}


def _comments(post: dict[str, Any], n: int) -> list[dict[str, Any]]:
    return [
        {
            "id": f"{post['id']}c{i}",
            "body": f"Cafe number {i} has good wifi and outlets",
            "author": f"user{i}",
            "parent_id": f"t3_{post['id']}",
            "score": 100 - i,
        }
        for i in range(n)
    ]


def _reddit(post: dict[str, Any], n: int) -> DocumentRow:
    return from_reddit_response(post, _comments(post, n))


def _prepare_statements(
    tmp_path: Path, posts: list[tuple[dict[str, Any], int]], allow: list[str]
) -> list[str]:
    raw = tmp_path / "raw"
    raw.mkdir()
    for i, (post, n) in enumerate(posts):
        page = {"post": post, "comments": _comments(post, n)}
        (raw / f"{i:02d}.json").write_text(json.dumps(page), encoding="utf-8")
    allow_file = tmp_path / "allow.txt"
    allow_file.write_text("".join(f"{u}\n" for u in allow), encoding="utf-8")
    out = tmp_path / "out"
    args = ["--kind", "reddit", "--raw", str(raw), "--out", str(out)]
    code = main([*args, "--allow-downgrade-urls", str(allow_file)])
    assert code == EXIT_OK
    return [p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql"))]


def _kept(db: Any, url: str) -> Any:
    return _one(db, "select raw_meta->'comments_kept' from documents where url = %s", url)[0]


def test_criterion_1_listed_downgrade_lands_on_postgres(db: Any, tmp_path: Path) -> None:
    stored = _reddit(POST, 5)
    _run(db, render_documents_sql([stored], allow_legacy=True))
    _run(db, _prepare_statements(tmp_path, [(POST, 2)], [stored.url]))
    assert _kept(db, stored.url) == 2
    assert _one(db, "select body from documents where url = %s", stored.url)[0] == (
        _reddit(POST, 2).body
    )


def test_criterion_1_unlisted_downgrade_is_still_refused_on_postgres(
    db: Any, tmp_path: Path
) -> None:
    listed, unlisted = _reddit(POST, 5), _reddit(OTHER, 5)
    _run(db, render_documents_sql([listed, unlisted], allow_legacy=True))
    _run(db, _prepare_statements(tmp_path, [(POST, 2), (OTHER, 2)], [listed.url]))
    assert _kept(db, listed.url) == 2
    assert _kept(db, unlisted.url) == 5


def test_criterion_1_listed_equal_refetch_keeps_the_content_hash_guard(
    db: Any, tmp_path: Path
) -> None:
    stored = _reddit(POST, 3)
    _run(db, render_documents_sql([stored], allow_legacy=True))
    db.execute("update documents set processed_at = now() where url = %s", (stored.url,))
    _run(db, _prepare_statements(tmp_path, [(POST, 3)], [stored.url]))
    processed = _one(db, "select processed_at from documents where url = %s", stored.url)[0]
    assert processed is not None


# --- render_mentions_sql executed (task 49 review) ------------------------------------

DOC_ID = 1


def _seed_mentions_fixture(db: Any) -> None:
    db.execute(
        "insert into cafes (id, name) overriding system value values"
        " (1, 'Devocion'), (2, 'Abraco'), (3, 'Devocion Annex')"
    )
    db.execute(
        "insert into documents (id, source_type, url, body) overriding system value"
        " values (%s, 'reddit', 'https://www.reddit.com/r/nyc/comments/t54m/', 'body')",
        (DOC_ID,),
    )


def _mention(
    key: str,
    cafe_id: int | None,
    candidates: list[dict[str, object]],
    evidence: str = "outlets everywhere",
) -> MentionRow:
    return MentionRow(
        document_id=DOC_ID,
        cafe_id=cafe_id,
        raw_name="Devocion",
        location_hint=None,
        attributes={"outlets": {"value": True, "evidence": evidence}},
        sentiment="positive",
        evidence=evidence,
        extractor_version="v2-test",
        mention_key=key,
        match_score=0.9,
        match_reasons={"rule": "name_exact"},
        match_candidates=candidates,
        needs_review=False,
    )


def _stored_mention(
    db: Any, key: str, cafe_id: int, reasons: dict[str, object], candidates: list[Any]
) -> None:
    db.execute(
        "insert into cafe_mentions (document_id, cafe_id, raw_name, mention_key,"
        " match_reasons, match_candidates, needs_review)"
        " values (%s, %s, 'Devocion', %s, %s::jsonb, %s::jsonb, true)",
        (DOC_ID, cafe_id, key, json.dumps(reasons), json.dumps(candidates)),
    )


def _mention_row(db: Any, key: str) -> Any:
    return _one(
        db,
        "select cafe_id, attributes, match_candidates, needs_review, match_reasons"
        " from cafe_mentions where document_id = %s and mention_key = %s",
        DOC_ID,
        key,
    )


LEGACY_1 = {"cafe_id": 1, "reason": "legacy_link"}
FRESH_1 = {"cafe_id": 1, "score": 0.95, "reason": "name_exact"}
FRESH_3 = {"cafe_id": 3, "score": 0.7, "reason": "name_fuzzy"}


def test_task49_mentions_sql_inserts_rows_and_marks_documents_processed(db: Any) -> None:
    _seed_mentions_fixture(db)
    _run(db, render_mentions_sql([_mention("devocion", 1, [FRESH_1])]))
    cafe_id, attributes, candidates, needs_review, _ = _mention_row(db, "devocion")
    assert cafe_id == 1
    assert attributes == {"outlets": {"value": True, "evidence": "outlets everywhere"}}
    assert candidates == [FRESH_1]
    assert needs_review is False
    processed = _one(db, "select processed_at from documents where id = %s", DOC_ID)[0]
    assert processed is not None


def test_task49_mentions_upsert_keeps_stored_legacy_link_candidates_first(db: Any) -> None:
    _seed_mentions_fixture(db)
    stale = {"cafe_id": 2, "score": 0.4, "reason": "name_fuzzy"}
    _stored_mention(db, "devocion", 1, {"rule": "legacy"}, [LEGACY_1, stale])
    _run(db, render_mentions_sql([_mention("devocion", 1, [FRESH_1, FRESH_3])]))
    _, _, candidates, _, _ = _mention_row(db, "devocion")
    # Legacy entry kept first; fresh entry for cafe 1 dropped (legacy names it);
    # the stale non-legacy stored entry replaced by the fresh ones.
    assert candidates == [LEGACY_1, FRESH_3]


def test_task49_mentions_upsert_without_legacy_link_takes_fresh_candidates(db: Any) -> None:
    _seed_mentions_fixture(db)
    _stored_mention(db, "devocion", 2, {"rule": "name_fuzzy"}, [{"cafe_id": 2, "reason": "x"}])
    _run(db, render_mentions_sql([_mention("devocion", 1, [FRESH_1, FRESH_3])]))
    cafe_id, _, candidates, _, _ = _mention_row(db, "devocion")
    assert cafe_id == 1
    assert candidates == [FRESH_1, FRESH_3]


def test_task49_mentions_upsert_is_idempotent_with_legacy_link(db: Any) -> None:
    _seed_mentions_fixture(db)
    _stored_mention(db, "devocion", 1, {"rule": "legacy"}, [LEGACY_1])
    statements = render_mentions_sql([_mention("devocion", 1, [FRESH_1, FRESH_3])])
    _run(db, statements)
    first = _mention_row(db, "devocion")
    _run(db, statements)
    assert _mention_row(db, "devocion") == first
    assert first[2] == [LEGACY_1, FRESH_3]
    count = _one(db, "select count(*) from cafe_mentions where document_id = %s", DOC_ID)[0]
    assert count == 1


def test_task49_mentions_upsert_leaves_human_reviewed_match_alone(db: Any) -> None:
    _seed_mentions_fixture(db)
    human: dict[str, object] = {"rule": "human"}
    _stored_mention(db, "devocion", 2, human, [LEGACY_1])
    _run(db, render_mentions_sql([_mention("devocion", 1, [FRESH_3], evidence="fast wifi")]))
    cafe_id, attributes, candidates, needs_review, reasons = _mention_row(db, "devocion")
    assert (cafe_id, candidates, needs_review, reasons) == (2, [LEGACY_1], True, human)
    assert attributes == {"outlets": {"value": True, "evidence": "fast wifi"}}


def test_task49_mentions_sql_splits_into_several_statements_that_all_run(db: Any) -> None:
    _seed_mentions_fixture(db)
    rows = [_mention(f"cafe-{i}", 1, [FRESH_1]) for i in range(5)]
    statements = render_mentions_sql(rows, rows_per_statement=2)
    assert len(statements) == 4  # three inserts and the processed_at update
    _run(db, statements)
    count = _one(db, "select count(*) from cafe_mentions where document_id = %s", DOC_ID)[0]
    assert count == 5
