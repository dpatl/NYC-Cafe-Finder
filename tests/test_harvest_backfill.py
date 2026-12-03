"""Acceptance tests for task 42: backfill ``documents.content_hash`` for legacy rows.

The live backfill is a one-off data change; these tests cover the repo code that
renders it, offline. The live checks for criteria 1 to 3 are listed for the validator
as manual checks (they need the production database).

Assumed interface (named by the orchestrator):
``pipeline.harvest.backfill.render_content_hash_backfill(rows) -> str | list[str]``
where ``rows`` is a sequence of ``(id, body)`` pairs exported from ``documents``. It
returns plain per-row statements of the form
``update documents set content_hash = '<sha256 hex>' where id = <id> and content_hash
is null;`` (``public.documents`` is accepted too). The hash is
``pipeline.harvest.document.content_hash(body)``. Nothing else is set, and the body is
never written back. A string return is treated as one script; a list as statements
run in order.

The statements are executed against an in-memory SQLite copy of the ``documents``
columns (no network, no production rows), so the tests check behaviour, not text.
"""

from __future__ import annotations

import hashlib
import re
import sqlite3
from collections.abc import Sequence
from typing import Any

import pytest

from tests.harvest_support import DOCUMENT_COLUMNS, load_json, module
from tests.load_prep_support import norm, sql_literals

OTHER_COLUMNS = sorted(DOCUMENT_COLUMNS - {"content_hash"})
CREATORS = {"wheretoworknyc": 7}

# Bodies chosen to break naive escaping or hashing: quotes, backslashes, dollar
# quotes, comment markers, a semicolon, non-ASCII, emoji, CRLF and trailing space.
TRICKY_BODIES = {
    1: "Plain caption about outlets and wifi.",
    2: 'it\'s a "quote"; drop table documents; -- not a comment',
    3: "back\\slash \\' and \\\\ double, $$ dollar $$ $tag$ x $tag$",
    4: "Café ☕ naïve 東京 🧋 laptop-friendly",
    5: "line one\r\nline two\n\n  trailing space  ",
    6: "",
}


def render(rows: Sequence[tuple[int, str]]) -> list[str]:
    """The module's output as a list of SQL scripts."""
    result: Any = module("pipeline.harvest.backfill").render_content_hash_backfill(rows)
    if isinstance(result, str):
        return [result]
    assert isinstance(result, list), "expected a str or a list[str]"
    assert all(isinstance(s, str) for s in result)
    return list(result)


def content_hash(body: str) -> str:
    result: str = module("pipeline.harvest.document").content_hash(body)
    return result


def legacy_db(bodies: dict[int, str], hashes: dict[int, str] | None = None) -> sqlite3.Connection:
    """An in-memory ``documents`` table with legacy rows (``content_hash`` null).

    The table lives in a database attached as ``public`` so both ``documents`` and
    ``public.documents`` resolve.
    """
    conn = sqlite3.connect(":memory:")
    conn.execute("attach database ':memory:' as public")
    cols = ", ".join(
        f"{c} integer primary key" if c == "id" else f"{c} text" for c in sorted(DOCUMENT_COLUMNS)
    )
    conn.execute(f"create table public.documents ({cols})")
    for doc_id, body in bodies.items():
        conn.execute(
            "insert into public.documents (id, source_type, source_name, url, creator_id,"
            " title, body, published_at, collected_at, processed_at, raw_meta, media_kind,"
            " content_hash) values (?, 'video', 'tiktok', ?, 7, ?, ?, ?, ?, ?, '{}', 'photo', ?)",
            (
                doc_id,
                f"https://www.tiktok.com/@wheretoworknyc/photo/{7700000000000000000 + doc_id}",
                body[:20] or None,
                body,
                "2026-11-01T00:00:00+00:00",
                "2026-11-02T00:00:00+00:00",
                "2026-11-03T00:00:00+00:00",
                (hashes or {}).get(doc_id),
            ),
        )
    conn.commit()
    return conn


def run(conn: sqlite3.Connection, scripts: Sequence[str]) -> None:
    for script in scripts:
        conn.executescript(script)


def snapshot(conn: sqlite3.Connection) -> str:
    """md5 over every column except ``content_hash``, as the live check does."""
    rows = conn.execute(f"select {', '.join(OTHER_COLUMNS)} from documents order by id").fetchall()
    return hashlib.md5(repr(rows).encode("utf-8")).hexdigest()


def stored_hashes(conn: sqlite3.Connection) -> dict[int, str | None]:
    return dict(conn.execute("select id, content_hash from documents order by id").fetchall())


def updates(scripts: Sequence[str]) -> list[str]:
    """Every ``update ...`` statement, lowercased with whitespace collapsed."""
    text = " ".join(norm(s) for s in scripts)
    return [m.group(0) for m in re.finditer(r"update [^;]*;?", text)]


# --- Criterion 1: every row gets a non-null hash equal to content_hash(body) -------------


def test_task42_criterion_1_every_legacy_row_gets_python_content_hash() -> None:
    conn = legacy_db(TRICKY_BODIES)
    run(conn, render(list(TRICKY_BODIES.items())))
    hashes = stored_hashes(conn)
    assert set(hashes) == set(TRICKY_BODIES)
    for doc_id, body in TRICKY_BODIES.items():
        assert hashes[doc_id] is not None, f"row {doc_id} still has a null content_hash"
        assert hashes[doc_id] == content_hash(body), f"row {doc_id} hash differs"


def test_task42_criterion_1_hash_is_sha256_of_utf8_body() -> None:
    body = TRICKY_BODIES[4]
    conn = legacy_db({1: body})
    run(conn, render([(1, body)]))
    expected = hashlib.sha256(body.encode("utf-8")).hexdigest()
    assert stored_hashes(conn)[1] == expected


def test_task42_criterion_1_hash_literal_is_lowercase_hex_and_body_not_embedded() -> None:
    scripts = render(list(TRICKY_BODIES.items()))
    literals = [lit for s in scripts for lit in sql_literals(s)]
    assert sorted(literals) == sorted(content_hash(b) for b in TRICKY_BODIES.values())
    for lit in literals:
        assert re.fullmatch(r"[0-9a-f]{64}", lit)
    joined = "\n".join(scripts)
    for body in TRICKY_BODIES.values():
        if len(body) > 10:
            assert body not in joined, "the body must not be written back"


def test_task42_criterion_1_one_statement_per_row_keyed_by_id() -> None:
    rows = list(TRICKY_BODIES.items())
    stmts = updates(render(rows))
    assert len(stmts) == len(rows)
    for (doc_id, body), stmt in zip(rows, stmts, strict=True):
        assert re.search(rf"\bid = {doc_id}\b", stmt), stmt
        assert content_hash(body) in stmt


def test_task42_criterion_1_empty_input_renders_no_update() -> None:
    assert updates(render([])) == []


@pytest.mark.parametrize("bad_id", ["1; drop table documents", "1", 1.5, True, None])
def test_task42_criterion_1_non_integer_id_is_rejected(bad_id: Any) -> None:
    with pytest.raises((TypeError, ValueError)):
        render([(bad_id, "body")])


# --- Criterion 2: no other column changes ------------------------------------------------


def test_task42_criterion_2_other_columns_md5_snapshot_unchanged() -> None:
    conn = legacy_db(TRICKY_BODIES)
    before = snapshot(conn)
    run(conn, render(list(TRICKY_BODIES.items())))
    assert snapshot(conn) == before


def test_task42_criterion_2_set_clause_names_only_content_hash() -> None:
    for stmt in updates(render(list(TRICKY_BODIES.items()))):
        m = re.match(r"update (?:public\.)?documents set (.*?) where (.*)", stmt)
        assert m, f"not an update of documents: {stmt}"
        assigned = re.findall(r"([a-z_]+)\s*=", m.group(1))
        assert assigned == ["content_hash"], stmt
        assert "content_hash is null" in m.group(2), "must only fill null hashes"


def test_task42_criterion_2_existing_hash_is_never_overwritten() -> None:
    kept = "0" * 64
    conn = legacy_db({1: "old body", 2: "other body"}, hashes={1: kept})
    run(conn, render([(1, "old body"), (2, "other body")]))
    hashes = stored_hashes(conn)
    assert hashes[1] == kept
    assert hashes[2] == content_hash("other body")


def test_task42_criterion_2_rerun_is_a_no_op() -> None:
    conn = legacy_db(TRICKY_BODIES)
    scripts = render(list(TRICKY_BODIES.items()))
    run(conn, scripts)
    after_first = (snapshot(conn), stored_hashes(conn))
    changes = conn.total_changes
    run(conn, scripts)
    assert conn.total_changes == changes, "second run must update no row"
    assert (snapshot(conn), stored_hashes(conn)) == after_first


def test_task42_criterion_2_no_delete_insert_or_ddl() -> None:
    text = " ".join(norm(s) for s in render(list(TRICKY_BODIES.items())))
    for word in ("delete", "insert", "truncate", "drop", "alter", "create"):
        assert not re.search(rf"\b{word}\b", text), word


def test_task42_criterion_2_row_count_unchanged() -> None:
    conn = legacy_db(TRICKY_BODIES)
    run(conn, render(list(TRICKY_BODIES.items())))
    assert conn.execute("select count(*) from documents").fetchone()[0] == len(TRICKY_BODIES)


# --- Criterion 3: re-rendering an unchanged legacy TikTok document is a no-op -----------


def _tiktok_rows() -> list[Any]:
    items = load_json("tiktok_user_videos.json")["aweme_list"]
    tiktok = module("pipeline.harvest.tiktok")
    return [tiktok.from_tiktok(item, None, CREATORS) for item in items]


def test_task42_criterion_3_backfilled_hash_equals_reharvested_row_hash() -> None:
    fresh = _tiktok_rows()
    legacy = {i + 1: row.body for i, row in enumerate(fresh)}
    conn = legacy_db(legacy)
    run(conn, render(list(legacy.items())))
    hashes = stored_hashes(conn)
    for i, row in enumerate(fresh):
        assert hashes[i + 1] == row.content_hash, (
            "the do-update guard 'content_hash is distinct from excluded.content_hash'"
            " would fire for an unchanged caption"
        )


def test_task42_criterion_3_upsert_carries_the_backfilled_hash() -> None:
    row = _tiktok_rows()[0]
    backfilled = sql_literals(" ".join(render([(1, row.body)])))
    upsert = module("pipeline.harvest.sql").render_documents_sql([row], allow_legacy=True)
    upsert_literals = [lit for s in upsert for lit in sql_literals(s)]
    assert backfilled == [content_hash(row.body)]
    assert backfilled[0] in upsert_literals
    assert "where documents.content_hash is distinct from excluded.content_hash" in norm(upsert[0])


def test_task42_criterion_3_changed_caption_still_differs() -> None:
    row = _tiktok_rows()[0]
    conn = legacy_db({1: row.body + " (edited)"})
    run(conn, render([(1, row.body + " (edited)")]))
    assert stored_hashes(conn)[1] != row.content_hash
