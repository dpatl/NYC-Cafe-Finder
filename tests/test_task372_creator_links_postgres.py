"""Acceptance tests for task 372 on a real Postgres: unique creator handles per platform and
``link_creator_documents()``.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.

Harness: task 275's Supabase-like schema (``tests/test_task275_default_privileges_postgres``):
``anon``, ``authenticated`` and ``service_role`` exist; the owner stand-in ``t275_postgres`` is
NOT a superuser and builds the schema from the committed migrations, with the live default
ACLs (ALL on new functions to anon, authenticated and service_role, so a new function is
executable by the clients unless the migration revokes it). Task 275's migration is applied,
then the live shapes of 2026-12-29 are loaded (``tests/fixtures/task372/``: the 20 creators
and 338 documents, of which 66 tiktok documents have no creator_id), then this task's
committed migration is run as the owner, as ``apply_migration`` runs it.

Covered: criteria 1 to 5, re-running the migration and the function, a failed migration and
a failed link leaving nothing behind, the live first call (0 rows), rows 1-20 unchanged, a
sweep over every document (live shapes plus case, '@' and lookalike variations), and the live
check script ``supabase/checks/creator_handles_unique_live_check.sql`` run on the harness.
"""

from __future__ import annotations

import importlib
import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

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
MIGRATION_NAME = "creator_handles_unique"
FUNCTION = "link_creator_documents"
LIVE = json.loads(
    (ROOT / "tests" / "fixtures" / "task372" / "live_shapes_2026-12-29.json").read_text("utf-8")
)
CREATORS: list[dict[str, Any]] = LIVE["creators"]
DOCUMENTS: list[dict[str, Any]] = LIVE["documents"]
PLATFORM_COLUMNS = {
    "tiktok": "tiktok_handle",
    "instagram": "instagram_handle",
    "youtube": "youtube_handle",
}
LIVE_CHECK = ROOT / "supabase" / "checks" / "creator_handles_unique_live_check.sql"
INSUFFICIENT_PRIVILEGE = "42501"
NOBODY = "t372_nobody"


# ---------------------------------------------------------------------------
# Harness.
# ---------------------------------------------------------------------------


def _task_sql(schema: str) -> str:
    text = (MIGRATIONS / _one(MIGRATION_NAME)).read_text(encoding="utf-8")
    return _stand_ins(_in_schema(text, schema))


def _insert_creator(conn: Any, row: dict[str, Any]) -> None:
    conn.execute(
        "insert into content_creators (id, name, niche, tiktok_handle, instagram_handle,"
        " youtube_handle, created_at, updated_at)"
        " overriding system value values (%s, %s, 'cafes', %s, %s, %s,"
        " '2026-11-27 00:08:03.698857+00', '2026-11-27 00:08:03.698857+00')",
        (
            row["id"],
            row["name"],
            row.get("tiktok_handle"),
            row.get("instagram_handle"),
            row.get("youtube_handle"),
        ),
    )


def _insert_document(conn: Any, row: dict[str, Any]) -> None:
    conn.execute(
        "insert into documents (id, source_type, source_name, url, account_handle, creator_id,"
        " title, body, raw_meta, collected_at, processed_at)"
        " overriding system value values (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb,"
        " '2026-12-01 12:00:00+00', '2026-12-02 12:00:00+00')",
        (
            row["id"],
            row["source_type"],
            row["source_name"],
            row["url"],
            row["account_handle"],
            row["creator_id"],
            f"title {row['id']}",
            f"body {row['id']}",
            json.dumps({"handle": row["account_handle"], "platform": row["source_name"]}),
        ),
    )


def _sync_ids(conn: Any) -> None:
    """Move the identity sequences past ids inserted with ``overriding system value``."""
    for table in ("content_creators", "documents"):
        conn.execute(
            f"select setval(pg_get_serial_sequence('{table}', 'id'),"
            f" greatest((select max(id) from {table}), 1))"
        )


def _load_live(conn: Any) -> None:
    for creator in CREATORS:
        _insert_creator(conn, creator)
    for doc in DOCUMENTS:
        _insert_document(conn, doc)
    _sync_ids(conn)


@pytest.fixture()
def live_before(migrated: tuple[Any, str]) -> tuple[Any, str]:  # noqa: F811
    """Task 275 applied and the live rows loaded; this task's migration NOT applied yet."""
    conn, _schema = migrated
    _load_live(conn)
    return migrated


@pytest.fixture()
def linked_db(live_before: tuple[Any, str]) -> tuple[Any, str]:
    """``live_before`` with this task's migration applied (as the owner)."""
    conn, schema = live_before
    conn.execute(_task_sql(schema))
    return live_before


@pytest.fixture()
def fresh(migrated: tuple[Any, str]) -> Iterator[tuple[Any, str]]:  # noqa: F811
    """This task's migration on a database with only the 20 live creators (no documents)."""
    conn, schema = migrated
    for creator in CREATORS:
        _insert_creator(conn, creator)
    _sync_ids(conn)
    conn.execute(_task_sql(schema))
    yield migrated


def _link(conn: Any) -> int:
    value = _scalar(conn, f"select {FUNCTION}()")
    assert isinstance(value, int) and not isinstance(value, bool), value
    return value


def _documents(conn: Any) -> dict[int, dict[str, Any]]:
    rows = conn.execute("select id, to_jsonb(d) from documents d order by id").fetchall()
    return {r[0]: r[1] for r in rows}


def _creators(conn: Any) -> dict[int, dict[str, Any]]:
    rows = conn.execute("select id, to_jsonb(c) from content_creators c order by id").fetchall()
    return {r[0]: r[1] for r in rows}


def _creator_of(conn: Any, doc_id: int) -> Any:
    return _scalar(conn, "select creator_id from documents where id = %s", (doc_id,))


def _doc(
    doc_id: int, source_name: str | None, handle: str | None, creator_id: int | None = None
) -> dict[str, Any]:
    source_type = {"reddit": "reddit", None: "other"}.get(source_name, "video")
    if source_name and "." in source_name:
        source_type = "blog"
    return {
        "id": doc_id,
        "source_type": source_type,
        "source_name": source_name,
        "account_handle": handle,
        "creator_id": creator_id,
        "url": f"https://t372.invalid/doc/{doc_id}",
    }


def _expected_creator(doc: dict[str, Any], creators: list[dict[str, Any]]) -> int | None:
    """The spec's rule, in Python: only a null creator_id is filled, by platform handle."""
    if doc["creator_id"] is not None:
        return int(doc["creator_id"])
    col = PLATFORM_COLUMNS.get(doc["source_name"] or "")
    handle = doc["account_handle"]
    if col is None or handle is None:
        return None
    key = handle.lstrip("@").lower()
    found = [c["id"] for c in creators if c.get(col) is not None and c[col].lower() == key]
    assert len(found) <= 1, f"two creators share {key!r} on {col}: unique index missing"
    return found[0] if found else None


def _sqlstate(conn: Any, sql: str, params: tuple[Any, ...] = ()) -> str | None:
    """Run ``sql`` in a rolled-back transaction; its error sqlstate, or None if it worked."""
    psycopg = importlib.import_module("psycopg")
    conn.execute("begin")
    try:
        conn.execute(sql, params)
        return None
    except psycopg.Error as exc:
        return str(exc.sqlstate)
    finally:
        conn.execute("rollback")


# ---------------------------------------------------------------------------
# Criterion 1: unique per platform, case-insensitive; nulls allowed.
# ---------------------------------------------------------------------------

UNIQUE_VIOLATION = "23505"


def test_task372_criterion_1_tiktok_handle_differing_in_case_is_refused(
    fresh: tuple[Any, str],
) -> None:
    conn, _ = fresh
    state = _sqlstate(
        conn, "insert into content_creators (name, tiktok_handle) values ('x', 'Stamped.By.Ana')"
    )
    assert state == UNIQUE_VIOLATION


@pytest.mark.parametrize(
    ("col", "existing", "variant"),
    [
        ("tiktok_handle", "stamped.by.ana", "STAMPED.BY.ANA"),
        ("tiktok_handle", "stamped.by.ana", "stamped.by.ana"),
        ("instagram_handle", "newyorkespresso", "NewYorkEspresso"),
        ("instagram_handle", "via.ilyou", "Via.Ilyou"),
        ("youtube_handle", "cafe.tube.nyc", "Cafe.Tube.NYC"),
    ],
)
def test_task372_criterion_1_duplicate_differing_in_case_refused_on_each_platform(
    fresh: tuple[Any, str], col: str, existing: str, variant: str
) -> None:
    conn, _ = fresh
    if col == "youtube_handle":  # no live creator has a youtube handle
        conn.execute(
            "insert into content_creators (name, youtube_handle) values ('yt', %s)", (existing,)
        )
    state = _sqlstate(
        conn, f"insert into content_creators (name, {col}) values ('dup', %s)", (variant,)
    )
    assert state == UNIQUE_VIOLATION, f"{variant!r} accepted next to {existing!r} on {col}"


def test_task372_criterion_1_update_into_a_duplicate_is_refused(fresh: tuple[Any, str]) -> None:
    conn, _ = fresh
    state = _sqlstate(
        conn, "update content_creators set tiktok_handle = 'Stamped.By.Ana' where id = 13"
    )
    assert state == UNIQUE_VIOLATION


@pytest.mark.parametrize("col", sorted(PLATFORM_COLUMNS.values()))
def test_task372_criterion_1_two_null_handles_on_a_platform_are_allowed(
    fresh: tuple[Any, str], col: str
) -> None:
    conn, _ = fresh
    # Live already has 10 null tiktok, 10 null instagram and 20 null youtube handles.
    assert _scalar(conn, f"select count(*) from content_creators where {col} is null") >= 10
    for name in ("null a", "null b"):
        conn.execute("insert into content_creators (name) values (%s)", (name,))
    assert _scalar(conn, f"select count(*) from content_creators where {col} is null") >= 12


def test_task372_criterion_1_same_handle_on_two_platforms_is_allowed(
    fresh: tuple[Any, str],
) -> None:
    """Unique PER PLATFORM: one creator's tiktok handle may be another's instagram handle."""
    conn, _ = fresh
    conn.execute(
        "insert into content_creators (name, instagram_handle, youtube_handle)"
        " values ('other', 'stamped.by.ana', 'Stamped.By.Ana')"
    )


@pytest.mark.parametrize(
    "handle",
    ["stamped.by", "stamped.by.ana2", "stampedbyana", "stamped_by_ana", "xstamped.by.ana"],
)
def test_task372_criterion_1_prefixes_and_lookalikes_are_distinct_handles(
    fresh: tuple[Any, str], handle: str
) -> None:
    conn, _ = fresh
    conn.execute("insert into content_creators (name, tiktok_handle) values ('x', %s)", (handle,))


def test_task372_criterion_1_indexes_are_partial_unique_on_lower(fresh: tuple[Any, str]) -> None:
    conn, _ = fresh
    rows = conn.execute(
        "select ix.indisunique, pg_get_expr(ix.indexprs, ix.indrelid),"
        " pg_get_expr(ix.indpred, ix.indrelid)"
        " from pg_index ix where ix.indrelid = 'content_creators'::regclass"
        " and ix.indexprs is not null order by 2"
    ).fetchall()
    assert len(rows) == 3, rows
    for (unique, expr, pred), col in zip(rows, sorted(PLATFORM_COLUMNS.values()), strict=True):
        assert unique is True
        assert re.fullmatch(rf"lower\({col}\)", expr), expr
        assert re.fullmatch(rf"\(?{col} IS NOT NULL\)?", pred), pred


# ---------------------------------------------------------------------------
# Criterion 2: re-runnable; and a failed apply leaves nothing behind.
# ---------------------------------------------------------------------------


def test_task372_criterion_2_running_the_migration_twice_raises_no_error(
    linked_db: tuple[Any, str],
) -> None:
    conn, schema = linked_db
    _link(conn)
    before = (_documents(conn), _creators(conn))
    conn.execute(_task_sql(schema))
    conn.execute(_task_sql(schema))
    assert (_documents(conn), _creators(conn)) == before, "re-applying changed rows"
    count = _scalar(
        conn,
        "select count(*) from pg_index where indrelid = 'content_creators'::regclass"
        " and indexprs is not null",
    )
    assert count == 3, "re-running must not add indexes under new names"
    assert _scalar(conn, f"select count(*) from pg_proc where proname = '{FUNCTION}'") == 1
    assert _link(conn) == 0


def test_task372_criterion_2_rerun_keeps_execute_revoked(linked_db: tuple[Any, str]) -> None:
    conn, schema = linked_db
    conn.execute(_task_sql(schema))
    assert _as(conn, "anon", f"select {FUNCTION}()") == ("error", INSUFFICIENT_PRIVILEGE)


def test_task372_spec_migration_on_existing_duplicates_fails_and_leaves_nothing(
    migrated: tuple[Any, str],  # noqa: F811
) -> None:
    """If the live check (block 0) were skipped and duplicates existed, nothing half-applies."""
    psycopg = importlib.import_module("psycopg")
    conn, schema = migrated
    conn.execute(
        "insert into content_creators (name, tiktok_handle) values ('a', 'Dup.Handle'),"
        " ('b', 'dup.handle')"
    )
    with pytest.raises(psycopg.errors.UniqueViolation):
        conn.execute(_task_sql(schema))
    assert (
        _scalar(
            conn,
            "select count(*) from pg_index where indrelid = 'content_creators'::regclass"
            " and indexprs is not null",
        )
        == 0
    ), "an index survived the failed migration"
    assert _scalar(conn, f"select to_regprocedure('{schema}.{FUNCTION}()')") is None


# ---------------------------------------------------------------------------
# Criteria 3 and 4: the link.
# ---------------------------------------------------------------------------


def _criterion_3_docs(conn: Any) -> tuple[int, int, int]:
    rows = [
        _doc(910001, "tiktok", "@Stamped.By.Ana"),
        _doc(910002, "tiktok", "@Stamped.By.Ana", 15),
        _doc(910003, "instagram", "stamped.by.ana"),
    ]
    for row in rows:
        _insert_document(conn, row)
    return 910001, 910002, 910003


def test_task372_criterion_3_links_only_the_unlinked_tiktok_document(
    fresh: tuple[Any, str],
) -> None:
    conn, _ = fresh
    a, b, c = _criterion_3_docs(conn)
    assert _link(conn) == 1
    assert _creator_of(conn, a) == 12
    assert _creator_of(conn, b) == 15, "a non-null creator_id must never change"
    assert _creator_of(conn, c) is None, "creator 12 has no instagram handle"


def test_task372_criterion_3_touches_no_other_column(fresh: tuple[Any, str]) -> None:
    conn, _ = fresh
    _criterion_3_docs(conn)
    before = _documents(conn)
    _link(conn)
    after = _documents(conn)
    assert before.keys() == after.keys()
    for doc_id, row in before.items():
        old = {k: v for k, v in row.items() if k != "creator_id"}
        new = {k: v for k, v in after[doc_id].items() if k != "creator_id"}
        assert old == new, f"document {doc_id}: columns other than creator_id changed"


def test_task372_criterion_4_second_call_returns_0_and_changes_nothing(
    fresh: tuple[Any, str],
) -> None:
    conn, _ = fresh
    _criterion_3_docs(conn)
    assert _link(conn) == 1
    before = (_documents(conn), _creators(conn))
    assert _link(conn) == 0
    assert (_documents(conn), _creators(conn)) == before


def test_task372_criterion_3_returns_0_on_an_empty_documents_table(
    fresh: tuple[Any, str],
) -> None:
    conn, _ = fresh
    assert _link(conn) == 0


def test_task372_spec_a_failed_link_leaves_nothing_half_written(fresh: tuple[Any, str]) -> None:
    """A row that cannot be written part-way through aborts the call; no row is linked."""
    psycopg = importlib.import_module("psycopg")
    conn, _ = fresh
    for i, handle in enumerate(["wheretoworknyc", "@Stamped.By.Ana", "MiriYumNYC", "liveyoungy"]):
        _insert_document(conn, _doc(920001 + i, "tiktok", handle))
    conn.execute(
        "create function t372_refuse() returns trigger language plpgsql as $$"
        " begin if new.id = 920003 then raise exception 't372 refused'; end if;"
        " return new; end $$"
    )
    conn.execute(
        "create trigger t372_refuse before update on documents"
        " for each row execute function t372_refuse()"
    )
    before = _documents(conn)
    with pytest.raises(psycopg.errors.RaiseException):
        _link(conn)
    assert _documents(conn) == before
    conn.execute("drop trigger t372_refuse on documents")
    assert _link(conn) == 4


# ---------------------------------------------------------------------------
# Criterion 5: who may execute.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(("role", "allowed"), [("anon", False), ("authenticated", False)])
def test_task372_criterion_5_clients_cannot_execute(
    fresh: tuple[Any, str], role: str, allowed: bool
) -> None:
    conn, schema = fresh
    assert (
        _scalar(
            conn,
            "select has_function_privilege(%s, %s, 'execute')",
            (role, f"{schema}.{FUNCTION}()"),
        )
        is allowed
    )
    _criterion_3_docs(conn)
    assert _as(conn, role, f"select {FUNCTION}()") == ("error", INSUFFICIENT_PRIVILEGE)
    assert _creator_of(conn, 910001) is None


def test_task372_criterion_5_service_role_can_execute_and_link(fresh: tuple[Any, str]) -> None:
    conn, schema = fresh
    assert _scalar(
        conn,
        "select has_function_privilege('service_role', %s, 'execute')",
        (f"{schema}.{FUNCTION}()",),
    )
    _criterion_3_docs(conn)
    assert _as(conn, "service_role", f"select {FUNCTION}()") == ("ok", [(1,)])


def test_task372_criterion_5_public_does_not_hold_execute(fresh: tuple[Any, str]) -> None:
    conn, schema = fresh
    conn.execute("reset role")
    conn.execute(
        f"do $$ begin if not exists (select 1 from pg_roles where rolname = '{NOBODY}')"
        f" then create role {NOBODY} nologin; end if; end $$"
    )
    conn.execute(f"set role {OWNER}")
    conn.execute(f"grant usage on schema {schema} to {NOBODY}")
    assert not _scalar(
        conn, "select has_function_privilege(%s, %s, 'execute')", (NOBODY, f"{schema}.{FUNCTION}()")
    )
    holds = _scalar(
        conn,
        "select exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl,"
        " acldefault('f', p.proowner))) a where p.oid = %s::regprocedure and a.grantee = 0)",
        (f"{schema}.{FUNCTION}()",),
    )
    assert holds is False


def test_task372_spec_function_is_security_invoker_returning_integer(
    fresh: tuple[Any, str],
) -> None:
    conn, schema = fresh
    row = conn.execute(
        "select prosecdef, prorettype::regtype::text, pronargs from pg_proc"
        " where oid = %s::regprocedure",
        (f"{schema}.{FUNCTION}()",),
    ).fetchone()
    assert row == (False, "integer", 0)


# ---------------------------------------------------------------------------
# Live shapes: migration on the 20 creators and 338 documents; sweep.
# ---------------------------------------------------------------------------


def test_task372_live_shapes_migration_applies_and_first_call_links_0(
    live_before: tuple[Any, str],
) -> None:
    """Live on 2026-12-29 no unlinked document matches a creator: the first call links 0."""
    conn, schema = live_before
    docs_before, creators_before = _documents(conn), _creators(conn)
    conn.execute(_task_sql(schema))
    assert _link(conn) == 0
    assert _documents(conn) == docs_before
    assert _creators(conn) == creators_before


def test_task372_live_shapes_rows_1_to_20_unchanged(live_before: tuple[Any, str]) -> None:
    conn, schema = live_before
    before = {k: v for k, v in _creators(conn).items() if 1 <= k <= 20}
    assert len(before) == 20
    conn.execute(_task_sql(schema))
    _criterion_3_docs(conn)
    _link(conn)
    _link(conn)
    conn.execute(_task_sql(schema))
    after = {k: v for k, v in _creators(conn).items() if 1 <= k <= 20}
    assert after == before


EXTRA_CREATORS = [
    # A handle shared across platforms by two creators: the platform decides.
    {"id": 21, "name": "creator 21", "tiktok_handle": "cafe.twin"},
    # Creator handles stored with capitals: matched case-insensitively, as the index is.
    {
        "id": 22,
        "name": "creator 22",
        "instagram_handle": "Cafe.Twin",
        "youtube_handle": "Cafe.Twin",
    },
]

ADVERSARIAL_DOCS = [
    _doc(930001, "tiktok", "@@Stamped.By.Ana"),  # ltrim strips every leading '@'
    _doc(930002, "tiktok", "stamped.by"),  # prefix
    _doc(930003, "tiktok", "stamped.by.ana2"),  # superstring
    _doc(930004, "tiktok", "stampedbyana"),  # dots removed
    _doc(930005, "tiktok", "stamped.by.ana\u200b"),  # trailing zero-width space
    _doc(930006, "tiktok", "\u200bstamped.by.ana"),  # leading zero-width space
    _doc(930007, "tiktok", "stamped.by.ana\u2615"),  # emoji suffix
    _doc(930008, "tiktok", ""),  # empty
    _doc(930009, "tiktok", "@"),  # only '@'
    _doc(930010, "tiktok", None),  # null handle
    _doc(930011, "tiktok", "newyorkespresso"),  # creator 1's INSTAGRAM handle on tiktok
    _doc(930012, "instagram", "wheretoworknyc"),  # creator 11's TIKTOK handle on instagram
    _doc(930013, "youtube", "stamped.by.ana"),  # no creator has it on youtube
    _doc(930014, "reddit", "stamped.by.ana"),  # not a creator platform
    _doc(930015, None, "stamped.by.ana"),  # no source_name
    _doc(930016, "stamped.by.ana", "stamped.by.ana"),  # a blog named like the handle
    _doc(930017, "tiktok", "STAMPED.BY.ANA", 15),  # already linked elsewhere: kept
    _doc(930018, "tiktok", "@CAFE.TWIN"),  # -> 21 (tiktok)
    _doc(930019, "instagram", "cafe.twin"),  # -> 22 (instagram, stored 'Cafe.Twin')
    _doc(930020, "youtube", "@cafe.twin"),  # -> 22 (youtube)
    _doc(930021, "tiktok", "stampedbyanya"),  # live lookalike author: not creator 12
    _doc(930022, "tiktok", "cafe\u0301.twin"),  # combining accent: a different handle
]


def _variations() -> list[dict[str, Any]]:
    """For every live creator handle: '@' + upper case, and Title case, unlinked."""
    out: list[dict[str, Any]] = []
    next_id = 940001
    for creator in CREATORS:
        for platform, col in PLATFORM_COLUMNS.items():
            handle = creator.get(col)
            if handle is None:
                continue
            for variant in (f"@{handle.upper()}", handle.title()):
                out.append(_doc(next_id, platform, variant))
                next_id += 1
    return out


def test_task372_sweep_every_document_gets_exactly_the_spec_creator(
    linked_db: tuple[Any, str],
) -> None:
    """Over the live shapes plus variations: no wrong link, no missed link, nothing else moves.

    Property: a document keeps a non-null creator_id; a null one is filled with the single
    creator whose handle for that document's platform equals lower(ltrim(handle, '@')),
    and stays null otherwise. The count returned equals the rows filled.
    """
    conn, _ = linked_db
    for creator in EXTRA_CREATORS:
        _insert_creator(conn, creator)
    _sync_ids(conn)
    variations = _variations()
    assert len(variations) == 40
    for doc in [*ADVERSARIAL_DOCS, *variations]:
        _insert_document(conn, doc)
    creators = [*CREATORS, *EXTRA_CREATORS]
    every = [*DOCUMENTS, *ADVERSARIAL_DOCS, *variations]
    expected = {d["id"]: _expected_creator(d, creators) for d in every}
    newly = sum(1 for d in every if d["creator_id"] is None and expected[d["id"]] is not None)
    assert newly == 40 + 4  # the variations, plus '@@', '@CAFE.TWIN', 'cafe.twin', '@cafe.twin'

    before = _documents(conn)
    assert _link(conn) == newly
    after = _documents(conn)
    wrong = {
        doc_id: (after[doc_id]["creator_id"], want)
        for doc_id, want in expected.items()
        if after[doc_id]["creator_id"] != want
    }
    assert wrong == {}, f"(got, want) by document id: {wrong}"
    for doc_id, row in before.items():
        assert {k: v for k, v in row.items() if k != "creator_id"} == {
            k: v for k, v in after[doc_id].items() if k != "creator_id"
        }, f"document {doc_id}: another column changed"
    assert _link(conn) == 0
    assert _documents(conn) == after


@pytest.mark.parametrize(
    ("doc_id", "want"),
    [
        (930001, 12),
        (930011, None),
        (930012, None),
        (930013, None),
        (930017, 15),
        (930018, 21),
        (930019, 22),
        (930020, 22),
        (930021, None),
    ],
)
def test_task372_ambiguous_authors_resolve_by_platform(
    linked_db: tuple[Any, str], doc_id: int, want: int | None
) -> None:
    conn, _ = linked_db
    for creator in EXTRA_CREATORS:
        _insert_creator(conn, creator)
    _sync_ids(conn)
    for doc in ADVERSARIAL_DOCS:
        _insert_document(conn, doc)
    _link(conn)
    assert _creator_of(conn, doc_id) == want


def test_task372_live_unlinked_tiktok_documents_stay_unlinked(linked_db: tuple[Any, str]) -> None:
    """The 66 live tiktok documents without a creator are by authors not in content_creators."""
    conn, _ = linked_db
    unlinked = [
        d["id"] for d in DOCUMENTS if d["source_name"] == "tiktok" and d["creator_id"] is None
    ]
    assert len(unlinked) == 66
    _link(conn)
    got = conn.execute(
        "select count(*) from documents where id = any(%s) and creator_id is null", (unlinked,)
    ).fetchone()
    assert got == (66,)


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


def test_task372_live_check_has_every_block() -> None:
    assert set(_blocks()) >= {"0", "0b", "1", "2", "3", "4", "5", "6", "7"}


def test_task372_live_check_reads_only_outside_its_do_blocks() -> None:
    text = re.sub(r"--[^\n]*", "", LIVE_CHECK.read_text(encoding="utf-8")).lower()
    outside = re.sub(r"do \$\$.*?\$\$;", "", text, flags=re.DOTALL)
    assert not re.search(
        r"\b(insert|update|delete|truncate|drop|alter|create|grant|revoke)\b", outside
    )
    for key in ("6", "7"):
        body = _blocks()[key].lower()
        assert "do $$" in body
        assert body.rstrip().endswith("end;\n$$;") or body.rstrip().endswith("$$;")
        assert "raise exception 't372 live check ok" in body, f"block {key} must always roll back"


def _run_block(conn: Any, schema: str, key: str) -> list[tuple[Any, ...]]:
    cur = conn.execute(_in_schema(_blocks()[key], schema))
    return list(cur.fetchall()) if cur.description else []


def test_task372_live_check_read_blocks_on_the_harness(linked_db: tuple[Any, str]) -> None:
    conn, schema = linked_db
    assert _run_block(conn, schema, "0") == []
    count, fingerprint = _run_block(conn, schema, "0b")[0]
    assert count == 20 and fingerprint
    indexes = _run_block(conn, schema, "2")
    assert len(indexes) == 3 and all(row[1] is True for row in indexes), indexes
    fn = _run_block(conn, schema, "3")
    assert len(fn) == 1, fn
    assert fn[0][1:] == ("integer", False, False, False, True, False), fn
    assert _run_block(conn, schema, "4") == []
    assert _run_block(conn, schema, "5") == []
    assert _run_block(conn, schema, "0b")[0] == (count, fingerprint)


@pytest.mark.parametrize(
    ("key", "message"),
    [
        ("6", "T372 LIVE CHECK OK: unique per platform"),
        ("7", "T372 LIVE CHECK OK: first call 1, second call 0"),
    ],
)
def test_task372_live_check_do_blocks_pass_and_roll_back(
    linked_db: tuple[Any, str], key: str, message: str
) -> None:
    psycopg = importlib.import_module("psycopg")
    conn, schema = linked_db
    before = (_documents(conn), _creators(conn))
    with pytest.raises(psycopg.errors.RaiseException) as raised:
        _run_block(conn, schema, key)
    assert str(raised.value).startswith(message), str(raised.value)
    assert (_documents(conn), _creators(conn)) == before, "the live check left rows behind"


def test_task372_live_check_block_0_finds_duplicates_before_the_migration(
    live_before: tuple[Any, str],
) -> None:
    conn, schema = live_before
    assert _run_block(conn, schema, "0") == []
    conn.execute("insert into content_creators (name, tiktok_handle) values ('x', 'LiveYoungy')")
    rows = _run_block(conn, schema, "0")
    assert [(r[0], r[1]) for r in rows] == [("tiktok", "liveyoungy")]


def test_task372_live_check_block_6_reports_a_missing_index(
    live_before: tuple[Any, str],
) -> None:
    """Without the migration the duplicate is accepted, and block 6 says FAILED."""
    psycopg = importlib.import_module("psycopg")
    conn, schema = live_before
    before = _creators(conn)
    with pytest.raises(psycopg.errors.RaiseException) as raised:
        _run_block(conn, schema, "6")
    assert str(raised.value).startswith("T372 LIVE CHECK FAILED"), str(raised.value)
    assert _creators(conn) == before
