"""Acceptance tests for task 374 on a real Postgres: ``creator_candidates``, the rendered
``candidates.sql`` and ``promote.sql``.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.

Harness: task 275's Supabase-like schema (``tests/test_task275_default_privileges_postgres``):
``anon``, ``authenticated`` and ``service_role`` exist; the owner stand-in ``t275_postgres``
is not a superuser and has the live default ACLs, after task 275's migration (new tables give
the clients nothing). Task 372's migration is applied, then the live shapes of 2026-12-29
(``tests/fixtures/task374/``: 55 creators, the 193 tiktok/instagram documents, one active
cafe-linked mention per document that has one live, and unlinked or superseded mentions on
others), then this task's committed migration, run as the owner as ``apply_migration`` runs
it. The SQL files come from the CLI (``python -m pipeline.creators.discover``) or from
``pipeline.creators.sql.render_promote_sql``; both are run as the owner, each file as one
``execute`` call, as ``execute_sql`` runs it.

Covered: criteria 1, 4, 5 and 6; re-running every file; a failure part-way leaving nothing;
rows 1-55 unchanged; a sweep over every live author; and the live check script
``supabase/checks/creator_candidates_live_check.sql`` run on the harness.

Pinned here: the Instagram rule (criterion 6) matches a document's ``account_handle`` the way
``link_creator_documents()`` does (without leading '@', ignoring case) and only on
``source_name = 'instagram'``; an "active cafe-linked mention" is a ``cafe_mentions`` row with
``cafe_id`` set and ``superseded_at`` null. A new creator's ``name`` is the candidate's
``display_name``, or its handle when there is none.
"""

from __future__ import annotations

import importlib
import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from tests.creators_support import (
    CREATORS,
    DOCUMENTS,
    PLATFORM_COLUMNS,
    export_row,
    iso_days_ago,
    mod,
    run_discover,
    write_inputs,
)
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    OWNER,
    _as,
    _in_schema,
    _one,
    _scalar,
    _stand_ins,
    built,
    migrated,
)

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

ROOT = Path(__file__).resolve().parents[1]
MIGRATION_NAME = "creator_candidates"
LINK_MIGRATION = "creator_handles_unique"
LIVE_CHECK = ROOT / "supabase" / "checks" / "creator_candidates_live_check.sql"
INSUFFICIENT_PRIVILEGE = "42501"
UNIQUE_VIOLATION = "23505"
CHECK_VIOLATION = "23514"
NOT_NULL_VIOLATION = "23502"
FK_VIOLATION = "23503"
CAFE_ID = 275001  # inserted by task 275's harness
DESCRIPTION_PREFIX = "Added by opportunity 129 discovery: "


# ---------------------------------------------------------------------------
# Harness.
# ---------------------------------------------------------------------------


def _migration_sql(name: str, schema: str) -> str:
    text = (MIGRATIONS / _one(name)).read_text(encoding="utf-8")
    return _stand_ins(_in_schema(text, schema))


def _run(conn: Any, schema: str, sql: str) -> None:
    """One file as one call (an implicit transaction, as execute_sql runs it)."""
    conn.execute(_in_schema(sql, schema))


def _insert_creator(conn: Any, row: dict[str, Any]) -> None:
    stamp = f"{row.get('seeded', '2026-12-29')} 08:19:58+00"
    conn.execute(
        "insert into content_creators (id, name, niche, tiktok_handle, instagram_handle,"
        " youtube_handle, description, created_at, updated_at)"
        " overriding system value values (%s, %s, 'cafes', %s, %s, %s, %s, %s, %s)",
        (
            row["id"],
            row["name"],
            row.get("tiktok_handle"),
            row.get("instagram_handle"),
            row.get("youtube_handle"),
            f"description {row['id']}",
            stamp,
            stamp,
        ),
    )


def _insert_document(conn: Any, row: dict[str, Any]) -> None:
    conn.execute(
        "insert into documents (id, source_type, source_name, url, account_handle, creator_id,"
        " title, body, raw_meta, published_at, collected_at, processed_at)"
        " overriding system value values (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s,"
        " '2026-12-20 12:00:00+00', '2026-12-21 12:00:00+00')",
        (
            row["id"],
            row.get("source_type", "video"),
            row["source_name"],
            row["url"],
            row["account_handle"],
            row.get("creator_id"),
            f"title {row['id']}",
            row.get("body", ""),
            json.dumps({"handle": row["account_handle"], "platform": row["source_name"]}),
            row.get("published_at"),
        ),
    )


def _mention(conn: Any, doc_id: int, *, cafe: bool = True, superseded: bool = False) -> None:
    conn.execute(
        "insert into cafe_mentions (document_id, cafe_id, raw_name, needs_review, superseded_at)"
        " values (%s, %s, 'T374 Cafe', false, %s)",
        (doc_id, CAFE_ID if cafe else None, "2026-12-01 00:00:00+00" if superseded else None),
    )


def _sync_ids(conn: Any) -> None:
    for table in ("content_creators", "documents"):
        conn.execute(
            f"select setval(pg_get_serial_sequence('{table}', 'id'),"
            f" greatest((select max(id) from {table}), 1))"
        )


@pytest.fixture()
def base(migrated: tuple[Any, str]) -> tuple[Any, str]:  # noqa: F811
    """Tasks 275 and 372 applied, the live rows loaded; this task's migration NOT applied."""
    conn, schema = migrated
    conn.execute(_migration_sql(LINK_MIGRATION, schema))
    for creator in CREATORS:
        _insert_creator(conn, creator)
    for doc in DOCUMENTS:
        _insert_document(conn, doc)
        if doc["has_active_cafe_mention"]:
            _mention(conn, doc["id"])
        elif doc["id"] % 3 == 0:
            _mention(conn, doc["id"], superseded=True)  # a linked mention, superseded
        else:
            _mention(conn, doc["id"], cafe=False)  # a mention matched to no cafe
    _sync_ids(conn)
    return migrated


@pytest.fixture()
def db(base: tuple[Any, str]) -> tuple[Any, str]:
    """``base`` with this task's migration applied (as the owner)."""
    conn, schema = base
    conn.execute(_migration_sql(MIGRATION_NAME, schema))
    return base


def _sqlstate(conn: Any, sql: str, params: tuple[Any, ...] = ()) -> str | None:
    psycopg = importlib.import_module("psycopg")
    conn.execute("begin")
    try:
        conn.execute(sql, params)
        return None
    except psycopg.Error as exc:
        return str(exc.sqlstate)
    finally:
        conn.execute("rollback")


def _rows(conn: Any, table: str) -> dict[int, dict[str, Any]]:
    rows = conn.execute(f"select id, to_jsonb(t) from {table} t order by id").fetchall()
    return {r[0]: r[1] for r in rows}


def _candidates(conn: Any) -> dict[tuple[str, str], dict[str, Any]]:
    rows = conn.execute("select to_jsonb(c) from creator_candidates c order by id").fetchall()
    return {(r[0]["platform"], r[0]["handle"]): r[0] for r in rows}


def _count(conn: Any, table: str) -> int:
    return int(_scalar(conn, f"select count(*) from {table}"))


def _add_candidate(
    conn: Any,
    platform: str,
    handle: str,
    score: float,
    *,
    status: str = "candidate",
    display_name: str | None = None,
    creator_id: int | None = None,
    evidence: str = "3 videos, 2 naming a cafe, latest 2026-12-01",
    naming: float = 0.5,
) -> None:
    conn.execute(
        "insert into creator_candidates (platform, handle, display_name, score, score_parts,"
        " sources, evidence, evidence_urls, status, creator_id)"
        " values (%s, %s, %s, %s, %s::jsonb, %s, %s, %s::jsonb, %s, %s)",
        (
            platform,
            handle,
            display_name,
            score,
            json.dumps({"nyc_focus": 1, "naming": naming, "recency": 1, "items_seen": 3}),
            ["documents"],
            evidence,
            json.dumps([f"https://example.invalid/{platform}/{handle}"]),
            status,
            creator_id,
        ),
    )


def _promote_sql(threshold: float = 0.5) -> str:
    sql = mod("sql").render_promote_sql(threshold)
    assert isinstance(sql, str) and sql.strip()
    return str(sql)


def _promote(conn: Any, schema: str, threshold: float = 0.5) -> None:
    _run(conn, schema, _promote_sql(threshold))


def _creator_with(conn: Any, platform: str, handle: str) -> list[dict[str, Any]]:
    col = PLATFORM_COLUMNS[platform]
    rows = conn.execute(
        f"select to_jsonb(c) from content_creators c where lower({col}) = lower(%s)", (handle,)
    ).fetchall()
    return [r[0] for r in rows]


def _discover(tmp: Path, documents: list[dict[str, Any]], **kw: Any) -> Path:
    inputs = write_inputs(tmp / "in", documents, observations=kw.get("observations"))
    out = tmp / "out"
    args: list[str | Path] = ["--documents", inputs["documents"], "--cafes", inputs["cafes"]]
    if "observations" in inputs:
        args += ["--observations", inputs["observations"]]
    if "threshold" in kw:
        args += ["--threshold", str(kw["threshold"])]
    result = run_discover(*args, "--out", out)
    assert result.returncode == 0, (result.stdout, result.stderr)
    return out


def _live_export() -> list[dict[str, Any]]:
    return [export_row(d) for d in DOCUMENTS]


def _without(row: dict[str, Any], *keys: str) -> dict[str, Any]:
    return {k: v for k, v in row.items() if k not in keys}


# ---------------------------------------------------------------------------
# Criterion 1: the table.
# ---------------------------------------------------------------------------


def test_task374_criterion_1_migration_applies_twice_without_error(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "abc", 0.5)
    before = _candidates(conn)
    conn.execute(_migration_sql(MIGRATION_NAME, schema))
    conn.execute(_migration_sql(MIGRATION_NAME, schema))
    assert _candidates(conn) == before


def test_task374_criterion_1_duplicate_platform_handle_fails(db: tuple[Any, str]) -> None:
    conn, _ = db
    _add_candidate(conn, "tiktok", "abc", 0.5)
    state = _sqlstate(
        conn,
        "insert into creator_candidates (platform, handle, score, score_parts, sources, evidence)"
        " values ('tiktok', 'abc', 0.7, '{}', '{documents}', 'x')",
    )
    assert state == UNIQUE_VIOLATION


def test_task374_criterion_1_same_handle_on_another_platform_is_allowed(
    db: tuple[Any, str],
) -> None:
    conn, _ = db
    _add_candidate(conn, "tiktok", "abc", 0.5)
    _add_candidate(conn, "instagram", "abc", 0.5)
    _add_candidate(conn, "youtube", "abc", 0.5)
    assert _count(conn, "creator_candidates") == 3


_INSERT = (
    "insert into creator_candidates (platform, handle, score, score_parts, sources, evidence,"
    " status, creator_id) values (%s, %s, %s, %s::jsonb, %s, %s, %s, %s)"
)
_GOOD: tuple[Any, ...] = ("tiktok", "x1", 0.5, "{}", ["documents"], "x", "candidate", None)


@pytest.mark.parametrize(
    ("label", "index", "value", "state"),
    [
        ("platform twitter", 0, "twitter", CHECK_VIOLATION),
        ("platform TikTok", 0, "TikTok", CHECK_VIOLATION),
        ("platform empty", 0, "", CHECK_VIOLATION),
        ("platform null", 0, None, None),  # see below: null platform must fail one way or another
        ("score 1.2", 2, 1.2, CHECK_VIOLATION),
        ("score 1.001", 2, 1.001, CHECK_VIOLATION),
        ("score -0.001", 2, -0.001, CHECK_VIOLATION),
        ("score null", 2, None, NOT_NULL_VIOLATION),
        ("handle null", 1, None, NOT_NULL_VIOLATION),
        ("score_parts null", 3, None, NOT_NULL_VIOLATION),
        ("sources null", 4, None, NOT_NULL_VIOLATION),
        ("evidence null", 5, None, NOT_NULL_VIOLATION),
        ("status deleted", 6, "deleted", CHECK_VIOLATION),
        ("status null", 6, None, NOT_NULL_VIOLATION),
        ("creator missing", 7, 999999, FK_VIOLATION),
    ],
)
def test_task374_criterion_1_bad_values_are_rejected(
    db: tuple[Any, str], label: str, index: int, value: Any, state: str | None
) -> None:
    conn, _ = db
    params = list(_GOOD)
    params[index] = value
    got = _sqlstate(conn, _INSERT, tuple(params))
    if state is None:
        assert got in (CHECK_VIOLATION, NOT_NULL_VIOLATION), (label, got)
    else:
        assert got == state, (label, got)


@pytest.mark.parametrize("score", [0, 0.0, 0.5, 1, 1.0, 0.999])
def test_task374_criterion_1_scores_in_range_are_accepted(
    db: tuple[Any, str], score: float
) -> None:
    conn, _ = db
    params = list(_GOOD)
    params[2] = score
    assert _sqlstate(conn, _INSERT, tuple(params)) is None


def test_task374_criterion_1_defaults(db: tuple[Any, str]) -> None:
    conn, _ = db
    conn.execute(
        "insert into creator_candidates (platform, handle, score, score_parts, sources, evidence)"
        " values ('tiktok', 'defaults', 0.5, '{}', '{documents}', 'x')"
    )
    row = _candidates(conn)[("tiktok", "defaults")]
    assert row["status"] == "candidate"
    assert row["evidence_urls"] == []
    assert row["creator_id"] is None
    assert row["first_seen_at"] and row["last_scored_at"]
    assert isinstance(row["id"], int)


def test_task374_criterion_1_score_is_numeric_4_3(db: tuple[Any, str]) -> None:
    conn, _ = db
    row = conn.execute(
        "select data_type, numeric_precision, numeric_scale from information_schema.columns"
        " where table_schema = current_schema() and table_name = 'creator_candidates'"
        " and column_name = 'score'"
    ).fetchone()
    assert row == ("numeric", 4, 3)


@pytest.mark.parametrize("role", ["anon", "authenticated"])
@pytest.mark.parametrize(
    "sql",
    [
        "select * from creator_candidates",
        "select count(*) from creator_candidates",
        "insert into creator_candidates (platform, handle, score, score_parts, sources, evidence)"
        " values ('tiktok', 'anon', 0.5, '{}', '{documents}', 'x')",
        "update creator_candidates set status = 'rejected'",
        "delete from creator_candidates",
        "truncate creator_candidates",
    ],
)
def test_task374_criterion_1_clients_cannot_read_or_write(
    db: tuple[Any, str], role: str, sql: str
) -> None:
    conn, _ = db
    _add_candidate(conn, "tiktok", "abc", 0.5)
    assert _as(conn, role, sql) == ("error", INSUFFICIENT_PRIVILEGE)
    assert _count(conn, "creator_candidates") == 1


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_task374_criterion_1_clients_hold_no_privilege_at_all(
    db: tuple[Any, str], role: str
) -> None:
    conn, _ = db
    for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
        assert not _scalar(
            conn, "select has_table_privilege(%s, 'creator_candidates', %s)", (role, privilege)
        ), privilege
    seq = _scalar(conn, "select pg_get_serial_sequence('creator_candidates', 'id')")
    assert seq is not None, "id must be an identity column"
    for privilege in ("USAGE", "SELECT", "UPDATE"):
        assert not _scalar(
            conn, "select has_sequence_privilege(%s, %s, %s)", (role, seq, privilege)
        )


def test_task374_criterion_1_rls_enabled_and_no_policy(db: tuple[Any, str]) -> None:
    conn, _ = db
    assert _scalar(
        conn, "select relrowsecurity from pg_class where oid = 'creator_candidates'::regclass"
    )
    assert (
        _scalar(
            conn, "select count(*) from pg_policy where polrelid = 'creator_candidates'::regclass"
        )
        == 0
    )


def test_task374_spec_service_role_can_read_and_write(db: tuple[Any, str]) -> None:
    conn, _ = db
    _add_candidate(conn, "tiktok", "abc", 0.5)
    assert _as(conn, "service_role", "select count(*) from creator_candidates") == ("ok", [(1,)])
    status, _rows_or_count = _as(
        conn,
        "service_role",
        "insert into creator_candidates (platform, handle, score, score_parts, sources, evidence)"
        " values ('tiktok', 'svc', 0.5, '{}', '{documents}', 'x')",
    )
    assert status == "ok"


def test_task374_spec_migration_changes_no_creator_or_document(base: tuple[Any, str]) -> None:
    conn, schema = base
    before = (_rows(conn, "content_creators"), _rows(conn, "documents"))
    conn.execute(_migration_sql(MIGRATION_NAME, schema))
    assert (_rows(conn, "content_creators"), _rows(conn, "documents")) == before


# ---------------------------------------------------------------------------
# Criterion 4: candidates.sql is idempotent; sources are the distinct union.
# ---------------------------------------------------------------------------


def test_task374_criterion_4_candidates_sql_twice_same_rows(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    conn, schema = db
    out = _discover(tmp_path, _live_export())
    sql = (out / "candidates.sql").read_text("utf-8")
    _run(conn, schema, sql)
    first = _candidates(conn)
    assert len(first) == 64
    _run(conn, schema, sql)
    second = _candidates(conn)
    assert len(second) == 64
    for key, row in first.items():
        assert _without(second[key], "last_scored_at") == _without(row, "last_scored_at"), key
        assert second[key]["last_scored_at"] >= row["last_scored_at"]


def test_task374_criterion_4_second_run_sources_are_the_distinct_union(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    conn, schema = db
    docs = [export_row(d) for d in DOCUMENTS if d["account_handle"] == "paipaimill"]
    assert docs
    first = _discover(tmp_path / "a", docs)
    observations = [
        {
            "platform": "tiktok",
            "handle": "@PaiPaiMill",
            "display_name": "Pai Pai",
            "url": f"https://www.tiktok.com/@paipaimill/video/9{i}",
            "text": "café grumpy in greenpoint",
            "posted_at": iso_days_ago(3 + i),
            "source": "monid_search",
        }
        for i in range(2)
    ]
    second = _discover(tmp_path / "b", docs, observations=observations)
    _run(conn, schema, (first / "candidates.sql").read_text("utf-8"))
    assert _candidates(conn)[("tiktok", "paipaimill")]["sources"] == ["documents"]
    for _ in range(2):
        _run(conn, schema, (second / "candidates.sql").read_text("utf-8"))
        rows = _candidates(conn)
        assert len(rows) == 1
        sources = rows[("tiktok", "paipaimill")]["sources"]
        assert sorted(sources) == ["documents", "monid_search"]
        assert len(sources) == len(set(sources)), sources
    # A later documents-only run keeps what the search route added.
    _run(conn, schema, (first / "candidates.sql").read_text("utf-8"))
    assert sorted(_candidates(conn)[("tiktok", "paipaimill")]["sources"]) == [
        "documents",
        "monid_search",
    ]


def test_task374_criterion_4_rows_are_well_formed(db: tuple[Any, str], tmp_path: Path) -> None:
    conn, schema = db
    out = _discover(tmp_path, _live_export())
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    rows = _candidates(conn)
    for (platform, handle), row in rows.items():
        assert platform in PLATFORM_COLUMNS
        assert handle == handle.lower() and not handle.startswith("@") and handle.strip() == handle
        assert 0 <= float(row["score"]) <= 1
        assert set(row["score_parts"]) >= {"nyc_focus", "naming", "recency", "items_seen"}
        assert row["sources"] == ["documents"]
        assert row["evidence"].strip(), handle
        assert isinstance(row["evidence_urls"], list) and 1 <= len(row["evidence_urls"]) <= 5
        assert all(isinstance(u, str) and u.startswith("https://") for u in row["evidence_urls"])
        assert row["status"] == "candidate" and row["creator_id"] is None


def test_task374_criterion_4_scores_match_the_python_scorer(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    conn, schema = db
    out = _discover(tmp_path, _live_export())
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    rows = _candidates(conn)
    score = mod("score")
    observations = mod("documents_route").observations_from_documents(_live_export())
    today = datetime.now(UTC).date()
    for c in mod("candidates").aggregate(observations):
        stored = rows[(c.platform, c.handle)]
        assert float(stored["score"]) == pytest.approx(float(score.score(c, today).score), abs=1e-3)


def test_task374_criterion_4_rescoring_never_changes_status_creator_or_first_seen(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    conn, schema = db
    out = _discover(tmp_path, _live_export())
    sql = (out / "candidates.sql").read_text("utf-8")
    _run(conn, schema, sql)
    conn.execute(
        "update creator_candidates set status = 'promoted', creator_id = 45, score = 0.111,"
        " first_seen_at = '2026-01-01 00:00:00+00', last_scored_at = '2026-01-01 00:00:00+00'"
        " where platform = 'tiktok' and handle = 'paipaimill'"
    )
    conn.execute(
        "update creator_candidates set status = 'rejected'"
        " where platform = 'tiktok' and handle = 'stampedbyhaby'"
    )
    _run(conn, schema, sql)
    rows = _candidates(conn)
    pai = rows[("tiktok", "paipaimill")]
    assert (pai["status"], pai["creator_id"]) == ("promoted", 45)
    assert pai["first_seen_at"].startswith("2026-01-01")
    assert not pai["last_scored_at"].startswith("2026-01-01"), "last_scored_at must move"
    assert float(pai["score"]) != 0.111, "score must be refreshed"
    assert rows[("tiktok", "stampedbyhaby")]["status"] == "rejected"


def test_task374_criterion_4_quotes_and_unicode_round_trip(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    conn, schema = db
    nasty: list[dict[str, Any]] = [
        {
            "account_handle": "o'brien_nyc",
            "source_name": "tiktok",
            "url": "https://www.tiktok.com/@o'brien_nyc/video/1",
            "published_at": iso_days_ago(5),
            "body": "Joe's café ☕ in Williamsburg'; drop table creator_candidates; -- $$ \\ %s",
            "has_active_cafe_mention": True,
        },
        {
            "account_handle": "@Zoë.Café",
            "source_name": "instagram",
            "url": "https://www.instagram.com/reel/t374zoe/",
            "published_at": None,
            "body": "",
            "has_active_cafe_mention": False,
        },
    ]
    out = _discover(tmp_path, nasty)
    sql = (out / "candidates.sql").read_text("utf-8")
    _run(conn, schema, sql)
    _run(conn, schema, sql)
    rows = _candidates(conn)
    assert set(rows) == {("tiktok", "o'brien_nyc"), ("instagram", "zoë.café")}
    assert _count(conn, "creator_candidates") == 2


def test_task374_criterion_4_candidates_sql_touches_no_product_row(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    conn, schema = db
    before = (_rows(conn, "content_creators"), _rows(conn, "documents"))
    out = _discover(tmp_path, _live_export())
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    assert (_rows(conn, "content_creators"), _rows(conn, "documents")) == before


def test_task374_criterion_4_failed_candidates_sql_leaves_nothing(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    psycopg = importlib.import_module("psycopg")
    conn, schema = db
    conn.execute(
        "create function t374_refuse() returns trigger language plpgsql as $$"
        " begin if new.handle = 'stampedbyhaby' then raise exception 't374 refused'; end if;"
        " return new; end $$"
    )
    conn.execute(
        "create trigger t374_refuse before insert or update on creator_candidates"
        " for each row execute function t374_refuse()"
    )
    out = _discover(tmp_path, _live_export())
    with pytest.raises(psycopg.errors.RaiseException):
        _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    assert _count(conn, "creator_candidates") == 0, "a failed load left rows behind"
    conn.execute("drop trigger t374_refuse on creator_candidates")
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    assert _count(conn, "creator_candidates") == 64


# ---------------------------------------------------------------------------
# Criterion 5: promote.sql.
# ---------------------------------------------------------------------------


def test_task374_criterion_5_above_threshold_creates_one_creator(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "newfan.one", 0.6, display_name="New Fan One")
    creators_before = _count(conn, "content_creators")
    _promote(conn, schema)
    assert _count(conn, "content_creators") == creators_before + 1
    made = _creator_with(conn, "tiktok", "newfan.one")
    assert len(made) == 1
    creator = made[0]
    assert creator["niche"] == "cafes"
    assert creator["tiktok_handle"] == "newfan.one"
    assert creator["instagram_handle"] is None and creator["youtube_handle"] is None
    assert creator["name"] == "New Fan One"
    assert (
        creator["description"]
        == DESCRIPTION_PREFIX + "3 videos, 2 naming a cafe, latest 2026-12-01"
    )
    row = _candidates(conn)[("tiktok", "newfan.one")]
    assert (row["status"], row["creator_id"]) == ("promoted", creator["id"])


def test_task374_criterion_5_name_falls_back_to_handle(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "nameless.fan", 0.6)
    _promote(conn, schema)
    assert _creator_with(conn, "tiktok", "nameless.fan")[0]["name"] == "nameless.fan"


def test_task374_criterion_5_below_threshold_stays_candidate(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "lowfan", 0.4)
    before = _count(conn, "content_creators")
    _promote(conn, schema)
    row = _candidates(conn)[("tiktok", "lowfan")]
    assert (row["status"], row["creator_id"]) == ("candidate", None)
    assert _count(conn, "content_creators") == before
    assert _creator_with(conn, "tiktok", "lowfan") == []


@pytest.mark.parametrize(
    ("score", "threshold", "promoted"),
    [
        (0.5, 0.5, True),
        (0.499, 0.5, False),
        (0.501, 0.5, True),
        (0.6, 0.7, False),
        (0.7, 0.7, True),
        (1.0, 1.0, True),
        (0.0, 0.0, True),
    ],
)
def test_task374_criterion_5_threshold_boundaries(
    db: tuple[Any, str], score: float, threshold: float, promoted: bool
) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "edgefan", score)
    _promote(conn, schema, threshold)
    row = _candidates(conn)[("tiktok", "edgefan")]
    assert (row["status"] == "promoted") is promoted
    assert (len(_creator_with(conn, "tiktok", "edgefan")) == 1) is promoted


def test_task374_criterion_5_existing_creator_12_is_linked_and_unchanged(
    db: tuple[Any, str],
) -> None:
    conn, schema = db
    before = _rows(conn, "content_creators")
    _add_candidate(conn, "tiktok", "stamped.by.ana", 0.9, display_name="Someone Else")
    _promote(conn, schema)
    row = _candidates(conn)[("tiktok", "stamped.by.ana")]
    assert (row["status"], row["creator_id"]) == ("promoted", 12)
    assert _rows(conn, "content_creators") == before, "creator 12 (or any creator) changed"


def test_task374_criterion_5_existing_creator_stored_with_capitals_is_linked(
    db: tuple[Any, str],
) -> None:
    conn, schema = db
    _insert_creator(conn, {"id": 56, "name": "creator 56", "tiktok_handle": "Cafe.Twin"})
    _sync_ids(conn)
    before = _rows(conn, "content_creators")
    _add_candidate(conn, "tiktok", "cafe.twin", 0.9)
    _promote(conn, schema)
    assert _candidates(conn)[("tiktok", "cafe.twin")]["creator_id"] == 56
    assert _rows(conn, "content_creators") == before


def test_task374_criterion_5_handle_of_another_platform_makes_a_new_creator(
    db: tuple[Any, str],
) -> None:
    """Creator 1's INSTAGRAM handle as a TIKTOK candidate: a new tiktok creator, 1 untouched."""
    conn, schema = db
    before = _rows(conn, "content_creators")
    _add_candidate(conn, "tiktok", "newyorkespresso", 0.9)
    _promote(conn, schema)
    row = _candidates(conn)[("tiktok", "newyorkespresso")]
    assert row["status"] == "promoted" and row["creator_id"] not in (None, 1)
    after = _rows(conn, "content_creators")
    assert {k: v for k, v in after.items() if k in before} == before
    assert len(after) == len(before) + 1


def test_task374_criterion_5_youtube_candidate_is_promoted(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "youtube", "cafe.tube.nyc", 0.8)
    _promote(conn, schema)
    made = _creator_with(conn, "youtube", "cafe.tube.nyc")
    assert len(made) == 1 and made[0]["tiktok_handle"] is None
    assert _candidates(conn)[("youtube", "cafe.tube.nyc")]["creator_id"] == made[0]["id"]


def test_task374_criterion_5_rejected_and_promoted_rows_are_left_alone(
    db: tuple[Any, str],
) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "rejected.fan", 0.95, status="rejected")
    _add_candidate(conn, "tiktok", "done.fan", 0.95, status="promoted", creator_id=45)
    before = _count(conn, "content_creators")
    _promote(conn, schema)
    rows = _candidates(conn)
    assert (
        rows[("tiktok", "rejected.fan")]["status"],
        rows[("tiktok", "rejected.fan")]["creator_id"],
    ) == (
        "rejected",
        None,
    )
    assert rows[("tiktok", "done.fan")]["creator_id"] == 45
    assert _count(conn, "content_creators") == before
    assert _creator_with(conn, "tiktok", "rejected.fan") == []
    assert _creator_with(conn, "tiktok", "done.fan") == []


def test_task374_criterion_5_running_promote_again_adds_0_creators(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "newfan.one", 0.6)
    _add_candidate(conn, "tiktok", "stamped.by.ana", 0.9)
    _add_candidate(conn, "tiktok", "lowfan", 0.4)
    _promote(conn, schema)
    state = (_rows(conn, "content_creators"), _candidates(conn), _rows(conn, "documents"))
    _promote(conn, schema)
    _promote(conn, schema)
    assert (_rows(conn, "content_creators"), _candidates(conn), _rows(conn, "documents")) == state


def test_task374_criterion_5_promote_links_the_new_creators_documents(db: tuple[Any, str]) -> None:
    conn, schema = db
    _insert_document(
        conn,
        {
            "id": 990001,
            "source_name": "tiktok",
            "url": "https://www.tiktok.com/@newfan.one/video/1",
            "account_handle": "newfan.one",
            "creator_id": None,
        },
    )
    _insert_document(
        conn,
        {
            "id": 990002,
            "source_name": "tiktok",
            "url": "https://www.tiktok.com/@newfan.one/video/2",
            "account_handle": "@NewFan.One",
            "creator_id": 15,  # already linked elsewhere: kept
        },
    )
    _add_candidate(conn, "tiktok", "newfan.one", 0.6)
    _promote(conn, schema)
    creator_id = _candidates(conn)[("tiktok", "newfan.one")]["creator_id"]
    docs = _rows(conn, "documents")
    assert docs[990001]["creator_id"] == creator_id
    assert docs[990002]["creator_id"] == 15


def test_task374_criterion_5_failure_part_way_leaves_nothing(db: tuple[Any, str]) -> None:
    psycopg = importlib.import_module("psycopg")
    conn, schema = db
    for handle in ("fan.a", "fan.b", "fan.c"):
        _add_candidate(conn, "tiktok", handle, 0.8)
    conn.execute(
        "create function t374_refuse_creator() returns trigger language plpgsql as $$"
        " begin if new.tiktok_handle = 'fan.b' then raise exception 't374 refused'; end if;"
        " return new; end $$"
    )
    conn.execute(
        "create trigger t374_refuse_creator before insert on content_creators"
        " for each row execute function t374_refuse_creator()"
    )
    before = (_rows(conn, "content_creators"), _candidates(conn), _rows(conn, "documents"))
    with pytest.raises(psycopg.errors.RaiseException):
        _promote(conn, schema)
    assert (_rows(conn, "content_creators"), _candidates(conn), _rows(conn, "documents")) == before
    conn.execute("drop trigger t374_refuse_creator on content_creators")
    _promote(conn, schema)
    assert all(r["status"] == "promoted" for r in _candidates(conn).values())


def test_task374_criterion_5_rows_1_to_55_unchanged(db: tuple[Any, str], tmp_path: Path) -> None:
    conn, schema = db
    before = {k: v for k, v in _rows(conn, "content_creators").items() if 1 <= k <= 55}
    assert len(before) == 55
    out = _discover(tmp_path, _live_export())
    for _ in range(2):
        _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
        _run(conn, schema, (out / "promote.sql").read_text("utf-8"))
    conn.execute(_migration_sql(MIGRATION_NAME, schema))
    after = {k: v for k, v in _rows(conn, "content_creators").items() if 1 <= k <= 55}
    assert after == before


# ---------------------------------------------------------------------------
# Criterion 6: Instagram candidates need a document with an active cafe-linked mention.
# ---------------------------------------------------------------------------


def _ig_doc(conn: Any, doc_id: int, handle: str, source_name: str = "instagram") -> None:
    _insert_document(
        conn,
        {
            "id": doc_id,
            "source_name": source_name,
            "url": f"https://www.instagram.com/reel/t374{doc_id}/",
            "account_handle": handle,
            "creator_id": None,
        },
    )


def test_task374_criterion_6_instagram_without_cafe_document_is_not_promoted(
    db: tuple[Any, str],
) -> None:
    conn, schema = db
    _add_candidate(conn, "instagram", "ig.fan", 0.9)
    before = _count(conn, "content_creators")
    _promote(conn, schema)
    row = _candidates(conn)[("instagram", "ig.fan")]
    assert (row["status"], row["creator_id"]) == ("candidate", None)
    assert _count(conn, "content_creators") == before


def test_task374_criterion_6_instagram_with_cafe_document_is_promoted(db: tuple[Any, str]) -> None:
    conn, schema = db
    _ig_doc(conn, 991001, "ig.fan")
    _mention(conn, 991001)
    _add_candidate(conn, "instagram", "ig.fan", 0.9)
    _promote(conn, schema)
    row = _candidates(conn)[("instagram", "ig.fan")]
    made = _creator_with(conn, "instagram", "ig.fan")
    assert len(made) == 1 and made[0]["tiktok_handle"] is None
    assert (row["status"], row["creator_id"]) == ("promoted", made[0]["id"])
    assert _rows(conn, "documents")[991001]["creator_id"] == made[0]["id"], "link ran after"


@pytest.mark.parametrize(
    ("label", "handle", "source_name", "cafe", "superseded"),
    [
        ("document on tiktok, not instagram", "ig.fan", "tiktok", True, False),
        ("mention superseded", "ig.fan", "instagram", True, True),
        ("mention matched to no cafe", "ig.fan", "instagram", False, False),
        ("prefix handle", "ig.fa", "instagram", True, False),
        ("superstring handle", "ig.fan2", "instagram", True, False),
        ("zero-width suffix", "ig.fan\u200b", "instagram", True, False),
    ],
)
def test_task374_criterion_6_documents_that_do_not_qualify(
    db: tuple[Any, str],
    label: str,
    handle: str,
    source_name: str,
    cafe: bool,
    superseded: bool,
) -> None:
    conn, schema = db
    _ig_doc(conn, 991101, handle, source_name)
    _mention(conn, 991101, cafe=cafe, superseded=superseded)
    _add_candidate(conn, "instagram", "ig.fan", 0.9)
    before = _count(conn, "content_creators")
    _promote(conn, schema)
    assert _candidates(conn)[("instagram", "ig.fan")]["status"] == "candidate", label
    assert _count(conn, "content_creators") == before, label


@pytest.mark.parametrize("handle", ["@IG.Fan", "IG.FAN", "@ig.fan"])
def test_task374_criterion_6_document_handle_case_and_at_variants_qualify(
    db: tuple[Any, str], handle: str
) -> None:
    conn, schema = db
    _ig_doc(conn, 991201, handle)
    _mention(conn, 991201)
    _add_candidate(conn, "instagram", "ig.fan", 0.9)
    _promote(conn, schema)
    assert _candidates(conn)[("instagram", "ig.fan")]["status"] == "promoted"


def test_task374_criterion_6_one_qualifying_document_among_many_is_enough(
    db: tuple[Any, str],
) -> None:
    conn, schema = db
    for i in range(3):
        _ig_doc(conn, 991301 + i, "ig.fan")
        _mention(conn, 991301 + i, cafe=False)
    _mention(conn, 991302)
    _add_candidate(conn, "instagram", "ig.fan", 0.9)
    _promote(conn, schema)
    assert _candidates(conn)[("instagram", "ig.fan")]["status"] == "promoted"


def test_task374_criterion_6_existing_instagram_creator_without_cafe_document_not_linked(
    db: tuple[Any, str],
) -> None:
    """Creator 1 (instagram newyorkespresso) has no document: its candidate stays."""
    conn, schema = db
    before = _rows(conn, "content_creators")
    _add_candidate(conn, "instagram", "newyorkespresso", 0.9)
    _promote(conn, schema)
    row = _candidates(conn)[("instagram", "newyorkespresso")]
    assert (row["status"], row["creator_id"]) == ("candidate", None)
    assert _rows(conn, "content_creators") == before


def test_task374_criterion_6_existing_instagram_creator_with_cafe_document_is_linked(
    db: tuple[Any, str],
) -> None:
    """Creator 2 (alllynyc) has live document 172 with an active cafe-linked mention."""
    conn, schema = db
    before = _rows(conn, "content_creators")
    _add_candidate(conn, "instagram", "alllynyc", 0.9)
    _promote(conn, schema)
    row = _candidates(conn)[("instagram", "alllynyc")]
    assert (row["status"], row["creator_id"]) == ("promoted", 2)
    assert _rows(conn, "content_creators") == before


def test_task374_criterion_6_rule_is_instagram_only(db: tuple[Any, str]) -> None:
    """A tiktok candidate with no document at all is still promoted on its score."""
    conn, schema = db
    _add_candidate(conn, "tiktok", "nodocs.fan", 0.6)
    _promote(conn, schema)
    assert _candidates(conn)[("tiktok", "nodocs.fan")]["status"] == "promoted"


# ---------------------------------------------------------------------------
# Sweep: the whole live sample through both files, twice.
# ---------------------------------------------------------------------------


def _has_cafe_doc(conn: Any, handle: str) -> bool:
    return bool(
        _scalar(
            conn,
            "select exists (select 1 from documents d join cafe_mentions m on m.document_id = d.id"
            " where d.source_name = 'instagram' and lower(ltrim(d.account_handle, '@')) = %s"
            " and m.cafe_id is not null and m.superseded_at is null)",
            (handle,),
        )
    )


def test_task374_sweep_live_sample_promotes_by_the_rules_only(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    """Every live author, scored today, through candidates.sql and promote.sql (twice).

    Property: promoted <=> status was 'candidate', score >= 0.5, naming > 0 (criterion 8) and
    (not instagram, or an instagram document with an active cafe-linked mention); a promoted
    candidate that already had a creator on its platform is linked to that creator; every
    other promoted candidate has a creator made for it; creators 1-55 do not change; no
    handle repeats on a platform; a second run changes nothing.
    """
    conn, schema = db
    before = _rows(conn, "content_creators")
    existing = {
        (platform, c[col].lower()): c["id"]
        for c in CREATORS
        for platform, col in PLATFORM_COLUMNS.items()
        if c.get(col)
    }
    out = _discover(tmp_path, _live_export())
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    scored = _candidates(conn)
    _run(conn, schema, (out / "promote.sql").read_text("utf-8"))
    after = _candidates(conn)
    creators = _rows(conn, "content_creators")

    wrong: dict[tuple[str, str], str] = {}
    made = 0
    for key, row in after.items():
        platform, handle = key
        eligible = (
            float(scored[key]["score"]) >= 0.5
            and float(scored[key]["score_parts"]["naming"]) > 0  # criterion 8
            and (platform != "instagram" or _has_cafe_doc(conn, handle))
        )
        if (row["status"] == "promoted") != eligible:
            wrong[key] = f"status {row['status']}, eligible {eligible}"
            continue
        if not eligible:
            if row["creator_id"] is not None:
                wrong[key] = "creator_id set without promotion"
            continue
        if key in existing:
            if row["creator_id"] != existing[key]:
                wrong[key] = f"linked to {row['creator_id']}, not {existing[key]}"
        else:
            made += 1
            creator = creators.get(row["creator_id"])
            col = PLATFORM_COLUMNS[platform]
            if creator is None or (creator[col] or "").lower() != handle:
                wrong[key] = f"creator {row['creator_id']} does not hold the handle"
    assert wrong == {}, wrong
    assert {k: v for k, v in creators.items() if k in before} == before
    assert len(creators) == len(before) + made
    dupes = conn.execute(
        "select platform, h, count(*) from (select 'tiktok' platform, lower(tiktok_handle) h"
        " from content_creators union all select 'instagram', lower(instagram_handle)"
        " from content_creators union all select 'youtube', lower(youtube_handle)"
        " from content_creators) x where h is not null group by 1, 2 having count(*) > 1"
    ).fetchall()
    assert dupes == []

    state = (_rows(conn, "content_creators"), _candidates(conn), _rows(conn, "documents"))
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    _run(conn, schema, (out / "promote.sql").read_text("utf-8"))
    again = (_rows(conn, "content_creators"), _candidates(conn), _rows(conn, "documents"))
    assert again[0] == state[0], "a second run changed content_creators"
    assert again[2] == state[2], "a second run changed documents"
    assert {k: _without(v, "last_scored_at") for k, v in again[1].items()} == {
        k: _without(v, "last_scored_at") for k, v in state[1].items()
    }


def test_task374_sweep_live_instagram_authors(db: tuple[Any, str], tmp_path: Path) -> None:
    """Live: 4 instagram authors (creators 2, 3, 4, 6). 2, 3 and 4 have a cafe-linked
    document, 6 (manhattanmemos) does not, so 6 is never promoted whatever its score."""
    conn, schema = db
    out = _discover(tmp_path, _live_export(), threshold=0.0)
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    _run(conn, schema, (out / "promote.sql").read_text("utf-8"))
    rows = {k: v for k, v in _candidates(conn).items() if k[0] == "instagram"}
    assert set(rows) == {
        ("instagram", h)
        for h in ("alllynyc", "brewishamericanprincess", "newyorkcoffeeshops", "manhattanmemos")
    }
    assert rows[("instagram", "manhattanmemos")]["status"] == "candidate"
    assert rows[("instagram", "manhattanmemos")]["creator_id"] is None
    linked = {
        h: rows[("instagram", h)]["creator_id"]
        for h in ("alllynyc", "brewishamericanprincess", "newyorkcoffeeshops")
    }
    assert linked == {"alllynyc": 2, "brewishamericanprincess": 3, "newyorkcoffeeshops": 4}


# ---------------------------------------------------------------------------
# The live check script, run on the harness.
# ---------------------------------------------------------------------------

_BLOCK_HEAD = re.compile(r"^-- (\d+[a-z]?)\. ", re.MULTILINE)


def _blocks() -> dict[str, str]:
    text = LIVE_CHECK.read_text(encoding="utf-8")
    heads = list(_BLOCK_HEAD.finditer(text))
    return {
        m.group(1): text[m.start() : heads[i + 1].start() if i + 1 < len(heads) else len(text)]
        for i, m in enumerate(heads)
    }


def _run_block(conn: Any, schema: str, key: str) -> list[tuple[Any, ...]]:
    cur = conn.execute(_in_schema(_blocks()[key], schema))
    return list(cur.fetchall()) if cur.description else []


def test_task374_live_check_has_every_block() -> None:
    assert set(_blocks()) >= {"0", "0b", "1", "2", "3", "4", "5", "6", "7"}


def test_task374_live_check_reads_only_outside_its_do_blocks() -> None:
    text = re.sub(r"--[^\n]*", "", LIVE_CHECK.read_text(encoding="utf-8")).lower()
    outside = re.sub(r"do \$\$.*?\$\$;", "", text, flags=re.DOTALL)
    outside = re.sub(r"'[^']*'", "''", outside)  # privilege names in literals are not writes
    assert not re.search(
        r"\b(insert|update|delete|truncate|drop|alter|create|grant|revoke)\b", outside
    )
    for key in ("6", "7"):
        body = _blocks()[key].lower()
        assert "do $$" in body
        assert "raise exception 't374 live check ok" in body, f"block {key} must always roll back"


def test_task374_live_check_before_the_migration(base: tuple[Any, str]) -> None:
    conn, schema = base
    assert _run_block(conn, schema, "0") == [(False, 55)]
    count, fingerprint = _run_block(conn, schema, "0b")[0]
    assert count == 55 and fingerprint


def test_task374_live_check_read_blocks_after_the_migration(base: tuple[Any, str]) -> None:
    conn, schema = base
    fingerprint = _run_block(conn, schema, "0b")[0]
    conn.execute(_migration_sql(MIGRATION_NAME, schema))
    assert _run_block(conn, schema, "0") == [(True, 55)]
    assert _run_block(conn, schema, "0b")[0] == fingerprint
    columns = _run_block(conn, schema, "2")
    assert [c[0] for c in columns] == [
        "id",
        "platform",
        "handle",
        "display_name",
        "score",
        "score_parts",
        "sources",
        "evidence",
        "evidence_urls",
        "status",
        "creator_id",
        "first_seen_at",
        "last_scored_at",
    ]
    by_name = {c[0]: c for c in columns}
    assert by_name["score"][3:5] == (4, 3)
    assert by_name["sources"][2] == "_text"
    assert by_name["handle"][5] == "NO" and by_name["display_name"][5] == "YES"
    kinds = sorted(r[1] for r in _run_block(conn, schema, "3"))
    assert kinds.count("p") == 1 and kinds.count("u") >= 1 and kinds.count("f") == 1
    assert kinds.count("c") >= 3, kinds
    defs = " ".join(r[2] for r in _run_block(conn, schema, "3"))
    assert "UNIQUE (platform, handle)" in defs
    assert re.search(r"REFERENCES (\w+\.)?content_creators\(id\)", defs), defs
    assert _run_block(conn, schema, "4") == [(True, 0, [], True)]
    assert _run_block(conn, schema, "5") == [(0,)]


@pytest.mark.parametrize(
    ("key", "message"),
    [
        ("6", "T374 LIVE CHECK OK: constraints"),
        ("7", "T374 LIVE CHECK OK: clients refused"),
    ],
)
def test_task374_live_check_do_blocks_pass_and_roll_back(
    db: tuple[Any, str], key: str, message: str
) -> None:
    psycopg = importlib.import_module("psycopg")
    conn, schema = db
    before = (_rows(conn, "content_creators"), _candidates(conn))
    conn.execute("reset role")  # live, postgres is a member of anon and authenticated
    try:
        with pytest.raises(psycopg.errors.RaiseException) as raised:
            _run_block(conn, schema, key)
    finally:
        conn.execute(f"set role {OWNER}")
    assert str(raised.value).startswith(message), str(raised.value)
    assert (_rows(conn, "content_creators"), _candidates(conn)) == before


def test_task374_live_check_block_7_reports_a_client_grant(db: tuple[Any, str]) -> None:
    psycopg = importlib.import_module("psycopg")
    conn, schema = db
    conn.execute("grant select on creator_candidates to anon")
    conn.execute("reset role")
    try:
        with pytest.raises(psycopg.errors.RaiseException) as raised:
            _run_block(conn, schema, "7")
    finally:
        conn.execute(f"set role {OWNER}")
    assert str(raised.value).startswith("T374 LIVE CHECK FAILED"), str(raised.value)
    assert "anon can select" in str(raised.value)


def test_task374_live_check_block_6_reports_a_missing_check(db: tuple[Any, str]) -> None:
    psycopg = importlib.import_module("psycopg")
    conn, schema = db
    for name in conn.execute(
        "select conname from pg_constraint where conrelid = 'creator_candidates'::regclass"
        " and contype = 'c' and pg_get_constraintdef(oid) like '%%platform%%'"
    ).fetchall():
        conn.execute(f"alter table creator_candidates drop constraint {name[0]}")
    with pytest.raises(psycopg.errors.RaiseException) as raised:
        _run_block(conn, schema, "6")
    assert str(raised.value).startswith("T374 LIVE CHECK FAILED"), str(raised.value)
    assert "twitter" in str(raised.value)


# ---------------------------------------------------------------------------
# Criterion 8: a candidate that has never named a cafe is never promoted.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("score", "threshold"),
    [(0.6, 0.5), (0.9, 0.5), (1.0, 0.5), (0.6, 0.0), (0.0, 0.0)],
)
def test_task374_criterion_8_naming_0_is_never_promoted(
    db: tuple[Any, str], score: float, threshold: float
) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "nyc.only.fan", score, naming=0)
    before = _rows(conn, "content_creators")
    _promote(conn, schema, threshold)
    row = _candidates(conn)[("tiktok", "nyc.only.fan")]
    assert (row["status"], row["creator_id"]) == ("candidate", None)
    assert _rows(conn, "content_creators") == before


def test_task374_criterion_8_smallest_naming_above_0_is_promoted(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "rare.namer", 0.6, naming=0.001)
    _promote(conn, schema)
    assert _candidates(conn)[("tiktok", "rare.namer")]["status"] == "promoted"


def test_task374_criterion_8_existing_creator_with_naming_0_is_not_linked(
    db: tuple[Any, str],
) -> None:
    conn, schema = db
    before = _rows(conn, "content_creators")
    _add_candidate(conn, "tiktok", "stamped.by.ana", 0.9, naming=0)
    _promote(conn, schema)
    row = _candidates(conn)[("tiktok", "stamped.by.ana")]
    assert (row["status"], row["creator_id"]) == ("candidate", None)
    assert _rows(conn, "content_creators") == before


def test_task374_criterion_8_instagram_with_cafe_document_but_naming_0_not_promoted(
    db: tuple[Any, str],
) -> None:
    conn, schema = db
    _ig_doc(conn, 992001, "ig.fan")
    _mention(conn, 992001)
    _add_candidate(conn, "instagram", "ig.fan", 0.9, naming=0)
    _promote(conn, schema)
    assert _candidates(conn)[("instagram", "ig.fan")]["status"] == "candidate"


def test_task374_criterion_8_mixed_batch_only_namers_promoted(db: tuple[Any, str]) -> None:
    conn, schema = db
    _add_candidate(conn, "tiktok", "namer.a", 0.6, naming=0.25)
    _add_candidate(conn, "tiktok", "silent.b", 0.6, naming=0)
    _add_candidate(conn, "youtube", "silent.c", 0.8, naming=0)
    _promote(conn, schema)
    _promote(conn, schema)
    status = {k[1]: v["status"] for k, v in _candidates(conn).items()}
    assert status == {"namer.a": "promoted", "silent.b": "candidate", "silent.c": "candidate"}
    assert _creator_with(conn, "tiktok", "silent.b") == []
    assert _creator_with(conn, "youtube", "silent.c") == []


def test_task374_criterion_8_untracked_live_authors_are_not_promoted(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    """The 15 untracked TikTok authors of 2026-12-29 (no cafe-linked document) stay
    candidates with naming 0, even those whose NYC and recency parts reach 0.5."""
    conn, schema = db
    untracked = {d["account_handle"] for d in DOCUMENTS if d["creator_id"] is None}
    assert len(untracked) == 15
    out = _discover(tmp_path, _live_export())
    for _ in range(2):
        _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
        _run(conn, schema, (out / "promote.sql").read_text("utf-8"))
    rows = _candidates(conn)
    for handle in sorted(untracked):
        row = rows[("tiktok", handle)]
        assert float(row["score_parts"]["naming"]) == 0, handle
        assert (row["status"], row["creator_id"]) == ("candidate", None), handle
        assert _creator_with(conn, "tiktok", handle) == [], handle
    high = [h for h in untracked if float(rows[("tiktok", h)]["score"]) >= 0.5]
    assert high, "the live sample has untracked authors at or above 0.5 (the case this guards)"


# ---------------------------------------------------------------------------
# Criterion 9 end to end: generic names in search captions give naming 0.
# ---------------------------------------------------------------------------


def test_task374_criterion_9_generic_captions_score_naming_0_and_stay(
    db: tuple[Any, str], tmp_path: Path
) -> None:
    conn, schema = db
    captions = [
        "best cafe in nyc",
        "Café vibes in Brooklyn",
        "coffee and espresso in the west village",
        "NA and Rex and 茶水站 in queens",
    ]
    observations = [
        {
            "platform": "tiktok",
            "handle": "generic.fan",
            "display_name": None,
            "url": f"https://www.tiktok.com/@generic.fan/video/{i}",
            "text": text,
            "posted_at": iso_days_ago(5 + i),
            "source": "monid_search",
        }
        for i, text in enumerate(captions)
    ] + [
        {
            "platform": "tiktok",
            "handle": "grumpy.fan",
            "display_name": None,
            "url": "https://www.tiktok.com/@grumpy.fan/video/1",
            "text": "café grumpy in greenpoint, nyc",
            "posted_at": iso_days_ago(5),
            "source": "monid_search",
        }
    ]
    out = _discover(tmp_path, [], observations=observations)
    _run(conn, schema, (out / "candidates.sql").read_text("utf-8"))
    _run(conn, schema, (out / "promote.sql").read_text("utf-8"))
    rows = _candidates(conn)
    generic = rows[("tiktok", "generic.fan")]
    assert float(generic["score_parts"]["naming"]) == 0
    assert float(generic["score"]) >= 0.5, "NYC and recent: high score, still not promoted"
    assert (generic["status"], generic["creator_id"]) == ("candidate", None)
    grumpy = rows[("tiktok", "grumpy.fan")]
    assert float(grumpy["score_parts"]["naming"]) == 1
    assert grumpy["status"] == "promoted"
