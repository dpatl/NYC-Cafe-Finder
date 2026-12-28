"""Acceptance tests for task 205 (work_friendly from confirmed laptop evidence), criteria 1
to 8, executed on a real Postgres.

Pinned for the implementer (from the spec): a migration
``supabase/migrations/<version>_cafe_profiles_work_friendly.sql``, applied after task 204's
``*_cafe_profiles.sql``, adds to ``cafe_profiles`` the columns ``work_friendly boolean``,
``work_friendly_source text`` (``'mentions'``, ``'seed'`` or null) and
``work_friendly_evidence jsonb`` (``{"rule": "v1", "yes": n, "limited": n, "no": n,
"mention_ids": [...]}``), and replaces ``refresh_cafe_profiles()`` so its counts gain
``work_friendly_set_true``, ``work_friendly_set_false``, ``work_friendly_unchanged`` and
``work_friendly_evidence_lost``.

The rule (owner answer 2026-12-27, option A): over confirmed links (active, ``cafe_id``
set, ``needs_review`` false) and distinct documents, a document is "yes", "limited" or "no"
by its ``laptop_friendly`` value, and a ``laptop_policy = "no_laptops"`` makes it a "no"
document (once per document). ``work_friendly`` is true only when "yes" documents strictly
outnumber "limited" + "no" documents. ``LIMITED_COUNTS_AGAINST`` below is the one place the
tests encode the Decision; switching to option B is a one-line change there.

Interpretations the tests make (see each test's docstring):

- ``work_friendly_set_true`` / ``work_friendly_set_false`` count the ``cafes`` rows whose
  ``work_friendly`` this refresh changed to true / false.
- ``work_friendly_evidence_lost`` is reported on the refresh where the evidence goes, like
  task 204's ``unlinked``: a further refresh with nothing changed reports 0 (criterion 6).
- Only the exact vocabulary values count; other strings (``"Yes"``, ``" yes"``, ``""``),
  JSON null and the legacy boolean shape are not laptop evidence.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
Each test gets a fresh schema from the task 54 harness migrations plus tasks 204 and 205.
Seeded ids start at 861001. The sweep uses ``tests/fixtures/task205/laptop_sample.json``
(values only, ids remapped; see its ``note``).
"""

from __future__ import annotations

import importlib
import json
import re
import uuid
from collections import defaultdict
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest

from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "task205" / "laptop_sample.json"
FIXTURE_204 = Path(__file__).resolve().parent / "fixtures" / "task204" / "mentions_sample.json"
SUPABASE_ROLES = ("anon", "authenticated", "service_role")
COUNT_KEYS_204 = {"inserted", "updated", "unlinked", "unchanged", "profiles"}
WF_KEYS = {
    "work_friendly_set_true",
    "work_friendly_set_false",
    "work_friendly_unchanged",
    "work_friendly_evidence_lost",
}
# Counts that report a change; a refresh over unchanged data reports 0 for each.
CHANGE_KEYS = (
    "inserted",
    "updated",
    "unlinked",
    "work_friendly_set_true",
    "work_friendly_set_false",
    "work_friendly_evidence_lost",
)

# The Decision (owner answer 2026-12-27): option A, "limited" counts against work_friendly.
# Option B would be False here; nothing else in this file encodes the choice.
LIMITED_COUNTS_AGAINST = True


def derive(yes: int, limited: int, no: int) -> bool:
    """work_friendly from distinct confirmed document counts, under the Decision above."""
    if LIMITED_COUNTS_AGAINST:
        return yes > limited + no
    return yes + limited > no


A, B, C, E, F, G = 861001, 861002, 861003, 861004, 861005, 861006  # cafes
D1, D2, D3, D4, D5, D6, D7, D8, D9 = range(861001, 861010)  # documents

_PUBLIC_PATH = re.compile(r"(set\s+search_path\s*(?:=|to)\s*)public\b", re.IGNORECASE)


def _one(pattern: str) -> str:
    found = sorted(p.name for p in MIGRATIONS.glob(pattern))
    assert len(found) == 1, f"expected one {pattern} migration, found {found}"
    return found[0]


def _sql_in(name: str, schema: str) -> str:
    """A committed migration with ``set search_path = public`` pointed at the test schema."""
    sql = (MIGRATIONS / name).read_text(encoding="utf-8")
    return _PUBLIC_PATH.sub(lambda m: m.group(1) + schema, sql)


def _work_friendly_sql(schema: str) -> str:
    return _sql_in(_one("*_cafe_profiles_work_friendly.sql"), schema)


def _build(conn: Any, schema: str, *, with_205: bool = True) -> None:
    conn.execute(f"create schema {schema}")
    conn.execute(f"set search_path to {schema}")
    roles = ", ".join(SUPABASE_ROLES)
    conn.execute(f"grant usage on schema {schema} to {roles}")
    conn.execute(f"alter default privileges in schema {schema} grant all on tables to {roles}")
    conn.execute(f"alter default privileges in schema {schema} grant all on functions to {roles}")
    for name in SCHEMA_MIGRATIONS:
        conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
    conn.execute(_sql_in(_one("*_cafe_profiles.sql"), schema))
    if with_205:
        conn.execute(_work_friendly_sql(schema))


def _connect() -> Any:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    for role in SUPABASE_ROLES:
        conn.execute(
            "do $$ begin if not exists (select 1 from pg_roles where rolname = '"
            + role
            + "') then create role "
            + role
            + " nologin; end if; end $$"
        )
    return conn


@pytest.fixture()
def schema_conn() -> Iterator[tuple[Any, str]]:
    conn = _connect()
    schema = f"t205_{uuid.uuid4().hex[:12]}"
    try:
        _build(conn, schema)
        yield conn, schema
    finally:
        conn.execute("reset role")
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


@pytest.fixture()
def db(schema_conn: tuple[Any, str]) -> Any:
    return schema_conn[0]


# --- seeding helpers ------------------------------------------------------------------


def _cafe(conn: Any, cafe_id: int, seed: bool | None = None) -> None:
    conn.execute(
        "insert into cafes (id, name, work_friendly) overriding system value"
        " values (%s, %s, %s) on conflict do nothing",
        (cafe_id, f"T205 Cafe {cafe_id}", seed),
    )


def _doc(conn: Any, doc_id: int) -> None:
    conn.execute(
        "insert into documents (id, source_type, source_name, url, body)"
        " overriding system value values (%s, 'reddit', 'reddit', %s, 'body')"
        " on conflict do nothing",
        (doc_id, f"https://www.reddit.com/r/nyc/comments/t205{doc_id}/"),
    )


_next_mention = iter(range(861001, 869000))


def _mention(
    conn: Any,
    doc: int,
    cafe: int | None,
    attrs: Mapping[str, object],
    *,
    confirmed: bool = True,
    superseded: bool = False,
    mention_id: int | None = None,
    raw: Mapping[str, object] | None = None,
) -> int:
    """Insert one mention; ``attrs`` are stored in the live shape {attr: {value, ...}},
    ``raw`` entries are stored as given (the legacy shape)."""
    mid = mention_id if mention_id is not None else next(_next_mention)
    _doc(conn, doc)
    if cafe is not None:
        _cafe(conn, cafe)
    stored: dict[str, object] = {
        k: {"value": v, "evidence": f"T205-QUOTE-{mid}-{k}", "locator": {"found": True}}
        for k, v in attrs.items()
    }
    stored.update(raw or {})
    conn.execute(
        "insert into cafe_mentions (id, document_id, cafe_id, raw_name, attributes, needs_review,"
        " superseded_at) overriding system value values (%s, %s, %s, %s, %s::jsonb, %s,"
        " case when %s then now() else null end)",
        (mid, doc, cafe, f"T205 raw {mid}", json.dumps(stored), not confirmed, superseded),
    )
    return mid


def _lf(conn: Any, doc: int, cafe: int | None, value: object, **kw: Any) -> int:
    return _mention(conn, doc, cafe, {"laptop_friendly": value}, **kw)


def _refresh(conn: Any) -> dict[str, Any]:
    row = conn.execute("select refresh_cafe_profiles()").fetchone()
    assert row is not None
    result = row[0]
    if isinstance(result, str):
        result = json.loads(result)
    assert isinstance(result, dict), result
    return result


def _profile(conn: Any, cafe_id: int) -> dict[str, Any]:
    cur = conn.execute("select * from cafe_profiles where cafe_id = %s", (cafe_id,))
    names = [d.name for d in cur.description]
    row = cur.fetchone()
    assert row is not None, f"no cafe_profiles row for {cafe_id}"
    return dict(zip(names, row, strict=True))


def _wf(conn: Any, cafe_id: int) -> bool | None:
    row = conn.execute("select work_friendly from cafes where id = %s", (cafe_id,)).fetchone()
    assert row is not None
    value: bool | None = row[0]
    return value


def _cafe_xmin(conn: Any, cafe_id: int) -> str:
    row = conn.execute("select xmin::text from cafes where id = %s", (cafe_id,)).fetchone()
    assert row is not None
    return str(row[0])


def _evidence(conn: Any, cafe_id: int) -> dict[str, Any]:
    ev = _profile(conn, cafe_id)["work_friendly_evidence"]
    if isinstance(ev, str):
        ev = json.loads(ev)
    assert isinstance(ev, dict), ev
    return ev


def _snapshot(conn: Any) -> tuple[list[Any], list[Any]]:
    cafes = conn.execute(
        "select id, xmin::text, work_friendly, updated_at from cafes order by id"
    ).fetchall()
    profiles = conn.execute(
        "select xmin::text, to_jsonb(p) from cafe_profiles p order by cafe_id"
    ).fetchall()
    return cafes, profiles


# --- criterion 1 ----------------------------------------------------------------------


def _seed_criterion_1(conn: Any) -> list[int]:
    return [
        _lf(conn, D1, A, "yes"),
        _lf(conn, D2, A, "yes"),
        _lf(conn, D3, A, "limited"),
    ]


def test_task205_criterion_1_two_yes_one_limited_sets_true(db: Any) -> None:
    ids = _seed_criterion_1(db)
    assert _wf(db, A) is None
    counts = _refresh(db)
    assert _wf(db, A) is True
    prof = _profile(db, A)
    assert prof["work_friendly"] is True
    assert prof["work_friendly_source"] == "mentions"
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (2, 1, 0)
    assert ev["rule"] == "v1"
    assert sorted(ev["mention_ids"]) == sorted(ids)
    assert (counts["work_friendly_set_true"], counts["work_friendly_set_false"]) == (1, 0)


def test_task205_criterion_1_counts_gain_the_four_work_friendly_keys(db: Any) -> None:
    _seed_criterion_1(db)
    counts = _refresh(db)
    assert COUNT_KEYS_204 | WF_KEYS <= set(counts), sorted(counts)
    for key in COUNT_KEYS_204 | WF_KEYS:
        assert type(counts[key]) is int, (key, counts[key])
        assert counts[key] >= 0, key


def test_task205_criterion_1_same_document_counts_once(db: Any) -> None:
    """Two mentions of the cafe in one document saying "yes" are one "yes" document."""
    _lf(db, D1, A, "yes")
    _lf(db, D1, A, "yes")
    _lf(db, D2, A, "no")
    _refresh(db)
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (1, 0, 1)
    assert _wf(db, A) is derive(1, 0, 1)


def test_task205_criterion_1_only_confirmed_active_links_count(db: Any) -> None:
    keep = _lf(db, D1, A, "yes")
    _lf(db, D2, A, "no", confirmed=False)
    _lf(db, D3, A, "no", superseded=True)
    _lf(db, D4, A, "limited", confirmed=True, superseded=True)
    _lf(db, D5, None, "no")
    _refresh(db)
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (1, 0, 0)
    assert ev["mention_ids"] == [keep]
    assert _wf(db, A) is True


def test_task205_criterion_1_other_cafe_in_same_document_is_not_counted(db: Any) -> None:
    _lf(db, D1, A, "yes")
    _lf(db, D1, B, "no")
    _lf(db, D2, B, "no")
    _refresh(db)
    assert _evidence(db, A)["no"] == 0
    assert _wf(db, A) is True
    assert _evidence(db, B)["yes"] == 0
    assert _wf(db, B) is False


def test_task205_criterion_1_only_work_friendly_changes_on_cafes(db: Any) -> None:
    _seed_criterion_1(db)
    _cafe(db, B)
    row = db.execute(
        "select string_agg(column_name, ', ' order by column_name) from information_schema.columns"
        " where table_name = 'cafes' and table_schema = current_schema()"
        " and column_name not in ('work_friendly', 'updated_at')"
    ).fetchone()
    assert row is not None and row[0]
    cols = row[0]
    before = db.execute(f"select id, {cols} from cafes order by id").fetchall()
    untouched = _cafe_xmin(db, B)
    _refresh(db)
    assert db.execute(f"select id, {cols} from cafes order by id").fetchall() == before
    assert _cafe_xmin(db, B) == untouched, "a cafe with no mention was rewritten"


@pytest.mark.parametrize(
    "value",
    [
        "Yes",
        "YES",
        " yes",
        "yes ",
        "",
        "   ",
        "maybe",
        "yes\u200b",
        "\u200byes",
        "y\u00e9s",
        "ye\u0301s",
        "yes \U0001f44d",
        "true",
        "yes, limited",
        "limited ",
        "No",
    ],
    ids=repr,
)
def test_task205_criterion_1_non_vocabulary_values_are_not_evidence(db: Any, value: str) -> None:
    """Only the exact vocabulary values "yes", "limited", "no" make a laptop document."""
    _lf(db, D1, A, value)
    _mention(db, D2, A, {"wifi": "good"})
    counts = _refresh(db)
    assert _wf(db, A) is None
    prof = _profile(db, A)
    assert prof["work_friendly"] is None
    assert prof["work_friendly_source"] is None
    assert counts["work_friendly_set_true"] == counts["work_friendly_set_false"] == 0


@pytest.mark.parametrize("value", [None, True, 1, ["yes"], {"v": "yes"}], ids=repr)
def test_task205_criterion_1_wrongly_typed_values_are_not_evidence(db: Any, value: object) -> None:
    _lf(db, D1, A, value)
    _refresh(db)
    assert _wf(db, A) is None
    assert _profile(db, A)["work_friendly_source"] is None


def test_task205_criterion_1_legacy_boolean_shape_is_not_evidence(db: Any) -> None:
    """The legacy shape ``{"laptop_friendly": true}`` (no ``value``) does not count."""
    _mention(db, D1, A, {}, raw={"laptop_friendly": True})
    _mention(db, D2, A, {"wifi": "good"})
    _refresh(db)
    assert _wf(db, A) is None
    assert _profile(db, A)["work_friendly_source"] is None


# --- criterion 2 (the Decision) -----------------------------------------------------------


def test_task205_criterion_2_tie_yes_and_limited_follows_the_rule_constant(db: Any) -> None:
    _lf(db, D1, A, "yes")
    _lf(db, D2, A, "limited")
    _refresh(db)
    expected = not LIMITED_COUNTS_AGAINST  # option A: False; option B: True
    assert _wf(db, A) is expected
    prof = _profile(db, A)
    assert prof["work_friendly"] is expected
    assert prof["work_friendly_source"] == "mentions"
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (1, 1, 0)


def test_task205_criterion_2_rule_constant_is_option_a() -> None:
    """Owner answer 2026-12-27: option A."""
    assert LIMITED_COUNTS_AGAINST is True
    assert derive(1, 1, 0) is False
    assert derive(2, 1, 0) is True


@pytest.mark.parametrize(
    ("yes", "limited", "no"),
    [
        (1, 0, 0),
        (0, 1, 0),
        (0, 0, 1),
        (0, 2, 0),
        (1, 0, 1),
        (2, 0, 1),
        (2, 1, 1),
        (3, 1, 1),
        (3, 1, 2),
        (4, 1, 2),
        (2, 2, 0),
        (3, 2, 0),
    ],
)
def test_task205_criterion_2_threshold_each_side(db: Any, yes: int, limited: int, no: int) -> None:
    docs = iter(range(861101, 861200))
    for value, n in (("yes", yes), ("limited", limited), ("no", no)):
        for _ in range(n):
            _lf(db, next(docs), A, value)
    _refresh(db)
    assert _wf(db, A) is derive(yes, limited, no)
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (yes, limited, no)
    assert len(ev["mention_ids"]) == yes + limited + no


# --- criterion 3 -------------------------------------------------------------------------


def test_task205_criterion_3_only_no_laptops_policy_sets_false(db: Any) -> None:
    mid = _mention(db, D1, A, {"laptop_policy": "no_laptops"})
    counts = _refresh(db)
    assert _wf(db, A) is False
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (False, "mentions")
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (0, 0, 1)
    assert ev["mention_ids"] == [mid]
    assert counts["work_friendly_set_false"] == 1


def test_task205_criterion_3_no_and_no_laptops_in_one_mention_count_once(db: Any) -> None:
    """Real shape (live data has one): laptop_friendly "no" with laptop_policy "no_laptops"."""
    _mention(db, D1, A, {"laptop_friendly": "no", "laptop_policy": "no_laptops"})
    _lf(db, D2, A, "yes")
    _lf(db, D3, A, "yes")
    _refresh(db)
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (2, 0, 1)
    assert _wf(db, A) is True


def test_task205_criterion_3_no_and_no_laptops_in_two_mentions_of_one_document(db: Any) -> None:
    _lf(db, D1, A, "no")
    _mention(db, D1, A, {"laptop_policy": "no_laptops"})
    _refresh(db)
    assert _evidence(db, A)["no"] == 1


def test_task205_criterion_3_two_yes_outnumber_one_no_laptops(db: Any) -> None:
    _lf(db, D1, A, "yes")
    _lf(db, D2, A, "yes")
    _mention(db, D3, A, {"laptop_policy": "no_laptops"})
    _refresh(db)
    assert _wf(db, A) is True
    assert _evidence(db, A)["no"] == 1


@pytest.mark.parametrize("policy", ["allowed", "time_limit", "weekends_no_laptops", "No_Laptops"])
def test_task205_criterion_3_other_policies_are_not_evidence(db: Any, policy: str) -> None:
    _mention(db, D1, A, {"laptop_policy": policy})
    _refresh(db)
    assert _wf(db, A) is None
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (None, None)


def test_task205_criterion_3_suggested_no_laptops_is_not_evidence(db: Any) -> None:
    _mention(db, D1, A, {"laptop_policy": "no_laptops"}, confirmed=False)
    _refresh(db)
    assert _wf(db, A) is None


def test_task205_criterion_3_policy_with_yes_value_is_counted_by_its_laptop_friendly(
    db: Any,
) -> None:
    """laptop_friendly "yes" with laptop_policy "time_limit" (real shape) is a "yes" document."""
    _mention(db, D1, A, {"laptop_friendly": "yes", "laptop_policy": "time_limit"})
    _refresh(db)
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (1, 0, 0)
    assert _wf(db, A) is True


# --- criterion 4 -------------------------------------------------------------------------


def test_task205_criterion_4_seed_true_without_laptop_evidence_stays_true(db: Any) -> None:
    _cafe(db, A, seed=True)
    _mention(db, D1, A, {"wifi": "good"})
    before = _cafe_xmin(db, A)
    _refresh(db)
    assert _wf(db, A) is True
    assert _cafe_xmin(db, A) == before
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (True, "seed")


def test_task205_criterion_4_seed_true_venue_only_mention_gets_seed_source(db: Any) -> None:
    _cafe(db, A, seed=True)
    _mention(db, D1, A, {})
    _refresh(db)
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (True, "seed")


def test_task205_criterion_4_seed_true_with_confirmed_yes_is_not_touched(db: Any) -> None:
    _cafe(db, A, seed=True)
    ids = [_lf(db, D1, A, "yes")]
    xmin = _cafe_xmin(db, A)
    stamp = db.execute("select updated_at from cafes where id = %s", (A,)).fetchone()
    counts = _refresh(db)
    assert _cafe_xmin(db, A) == xmin, "an update statement touched the seed cafes row"
    assert db.execute("select updated_at from cafes where id = %s", (A,)).fetchone() == stamp
    assert _wf(db, A) is True
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (True, "mentions")
    assert _evidence(db, A)["mention_ids"] == ids
    assert counts["work_friendly_set_true"] == 0


def test_task205_criterion_4_seed_true_with_confirmed_no_only_becomes_false(db: Any) -> None:
    _cafe(db, A, seed=True)
    _lf(db, D1, A, "no")
    counts = _refresh(db)
    assert _wf(db, A) is False
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (False, "mentions")
    assert counts["work_friendly_set_false"] == 1


def test_task205_criterion_4_seed_true_with_confirmed_limited_only_follows_rule(db: Any) -> None:
    _cafe(db, A, seed=True)
    _lf(db, D1, A, "limited")
    _refresh(db)
    assert _wf(db, A) is derive(0, 1, 0)


def test_task205_criterion_4_seed_false_without_evidence_is_copied_without_seed_source(
    db: Any,
) -> None:
    """Source 'seed' is only for a seed true; a stored false is copied with source null."""
    _cafe(db, A, seed=False)
    _mention(db, D1, A, {"wifi": "good"})
    _refresh(db)
    assert _wf(db, A) is False
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (False, None)


def test_task205_criterion_4_null_without_evidence_stays_null(db: Any) -> None:
    _mention(db, D1, A, {"wifi": "good"})
    _refresh(db)
    assert _wf(db, A) is None
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (None, None)
    assert prof["work_friendly_evidence"] is None


def test_task205_criterion_4_cafe_with_no_mention_is_untouched_and_unprofiled(db: Any) -> None:
    _cafe(db, F, seed=True)
    _lf(db, D1, A, "yes")
    before = _cafe_xmin(db, F)
    _refresh(db)
    assert _cafe_xmin(db, F) == before
    assert (
        db.execute("select count(*) from cafe_profiles where cafe_id = %s", (F,)).fetchone()[0] == 0
    )


# --- criterion 5 -------------------------------------------------------------------------


def test_task205_criterion_5_suggested_no_only_leaves_null(db: Any) -> None:
    _lf(db, D1, A, "no", confirmed=False)
    counts = _refresh(db)
    assert _wf(db, A) is None
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (None, None)
    assert counts["work_friendly_set_false"] == 0


def test_task205_criterion_5_seed_true_with_suggested_no_stays_seed(db: Any) -> None:
    _cafe(db, A, seed=True)
    _lf(db, D1, A, "no", confirmed=False)
    _lf(db, D2, A, "no", confirmed=False)
    _refresh(db)
    assert _wf(db, A) is True
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (True, "seed")


def test_task205_criterion_5_suggested_majority_does_not_outvote_confirmed(db: Any) -> None:
    _lf(db, D1, A, "yes")
    for doc in (D2, D3, D4):
        _lf(db, doc, A, "no", confirmed=False)
    _refresh(db)
    assert _wf(db, A) is True
    assert _evidence(db, A)["no"] == 0


def test_task205_criterion_5_suggested_link_later_confirmed_sets_value(db: Any) -> None:
    mid = _lf(db, D1, A, "no", confirmed=False)
    _refresh(db)
    assert _wf(db, A) is None
    db.execute("update cafe_mentions set needs_review = false where id = %s", (mid,))
    counts = _refresh(db)
    assert _wf(db, A) is False
    assert counts["work_friendly_set_false"] == 1


# --- criterion 6 -------------------------------------------------------------------------


def _seed_mixed(conn: Any) -> None:
    _seed_criterion_1(conn)  # A: true from mentions
    _lf(conn, D1, B, "yes")
    _lf(conn, D2, B, "limited")  # B: tie
    _mention(conn, D4, C, {"laptop_policy": "no_laptops"})  # C: false
    _cafe(conn, E, seed=True)
    _mention(conn, D5, E, {"wifi": "good"})  # E: seed
    _cafe(conn, F, seed=True)
    _lf(conn, D6, F, "yes")  # F: seed agreeing
    _lf(conn, D7, G, "no", confirmed=False)  # G: suggested only


def test_task205_criterion_6_second_refresh_changes_nothing(db: Any) -> None:
    _seed_mixed(db)
    first = _refresh(db)
    assert first["work_friendly_set_true"] + first["work_friendly_set_false"] >= 1
    before = _snapshot(db)
    second = _refresh(db)
    for key in CHANGE_KEYS:
        assert second[key] == 0, (key, second)
    assert second["unchanged"] == second["profiles"] == 6
    assert _snapshot(db) == before


def test_task205_criterion_6_third_refresh_also_changes_nothing(db: Any) -> None:
    _seed_mixed(db)
    _refresh(db)
    _refresh(db)
    before = _snapshot(db)
    third = _refresh(db)
    assert all(third[key] == 0 for key in CHANGE_KEYS), third
    assert _snapshot(db) == before


def test_task205_criterion_6_new_evidence_flips_only_that_cafe(db: Any) -> None:
    _seed_mixed(db)
    _refresh(db)
    cafes_before, _ = _snapshot(db)
    _lf(db, D8, A, "no")  # A: 2 yes vs 1 limited + 1 no
    counts = _refresh(db)
    assert _wf(db, A) is derive(2, 1, 1)
    assert counts["work_friendly_set_false"] == 1
    assert counts["work_friendly_set_true"] == 0
    assert counts["updated"] == 1
    cafes_after, _ = _snapshot(db)
    changed = [b[0] for b, a in zip(cafes_before, cafes_after, strict=True) if a != b]
    assert changed == [A]
    ev = _evidence(db, A)
    assert (ev["yes"], ev["limited"], ev["no"]) == (2, 1, 1)


def test_task205_criterion_6_evidence_flipping_back_sets_true(db: Any) -> None:
    _lf(db, D1, A, "no")
    _refresh(db)
    assert _wf(db, A) is False
    for doc in (D2, D3):
        _lf(db, doc, A, "yes")
    counts = _refresh(db)
    assert _wf(db, A) is True
    assert counts["work_friendly_set_true"] == 1


def test_task205_criterion_6_failure_part_way_writes_nothing(db: Any) -> None:
    """An error while updating one cafe rolls back every cafes and cafe_profiles write."""
    psycopg = importlib.import_module("psycopg")
    _lf(db, D1, A, "yes")
    _lf(db, D2, B, "no")
    _lf(db, D3, C, "yes")
    db.execute(
        "create function t205_fail() returns trigger language plpgsql as $$"
        f" begin if new.id = {B} then raise exception 't205 boom'; end if; return new; end $$"
    )
    db.execute(
        "create trigger t205_fail before update on cafes for each row execute function t205_fail()"
    )
    cafes_before, _ = _snapshot(db)
    with pytest.raises(psycopg.Error):
        _refresh(db)
    cafes_after, profiles_after = _snapshot(db)
    assert cafes_after == cafes_before
    assert profiles_after == []


# --- criterion 7 -------------------------------------------------------------------------


def test_task205_criterion_7_lost_evidence_keeps_value_and_is_counted(db: Any) -> None:
    yes = _lf(db, D1, A, "yes")
    _mention(db, D2, A, {"wifi": "good"})  # keeps A linked
    _refresh(db)
    before = _profile(db, A)
    assert (before["work_friendly"], before["work_friendly_source"]) == (True, "mentions")
    db.execute("update cafe_mentions set superseded_at = now() where id = %s", (yes,))
    counts = _refresh(db)
    assert counts["work_friendly_evidence_lost"] == 1
    assert _wf(db, A) is True
    after = _profile(db, A)
    assert (after["work_friendly"], after["work_friendly_source"]) == (True, "mentions")
    assert counts["work_friendly_set_true"] == counts["work_friendly_set_false"] == 0


def test_task205_criterion_7_lost_false_is_not_reverted_to_null(db: Any) -> None:
    no = _lf(db, D1, A, "no")
    _mention(db, D2, A, {"wifi": "good"})
    _refresh(db)
    db.execute("update cafe_mentions set needs_review = true where id = %s", (no,))
    counts = _refresh(db)
    assert counts["work_friendly_evidence_lost"] == 1
    assert _wf(db, A) is False
    assert _profile(db, A)["work_friendly_source"] == "mentions"


def test_task205_criterion_7_lost_evidence_on_seed_cafe_keeps_mentions_source(db: Any) -> None:
    """A seed true cafe that got source 'mentions' does not fall back to 'seed'."""
    _cafe(db, A, seed=True)
    yes = _lf(db, D1, A, "yes")
    _mention(db, D2, A, {"wifi": "good"})
    _refresh(db)
    db.execute("update cafe_mentions set cafe_id = null where id = %s", (yes,))
    counts = _refresh(db)
    assert counts["work_friendly_evidence_lost"] == 1
    prof = _profile(db, A)
    assert (prof["work_friendly"], prof["work_friendly_source"]) == (True, "mentions")


def test_task205_criterion_7_lost_evidence_is_reported_once(db: Any) -> None:
    """Like task 204's ``unlinked``: the next refresh with nothing changed reports 0 and
    writes nothing (criterion 6)."""
    yes = _lf(db, D1, A, "yes")
    _mention(db, D2, A, {"wifi": "good"})
    _refresh(db)
    db.execute("update cafe_mentions set superseded_at = now() where id = %s", (yes,))
    assert _refresh(db)["work_friendly_evidence_lost"] == 1
    before = _snapshot(db)
    again = _refresh(db)
    assert all(again[key] == 0 for key in CHANGE_KEYS), again
    assert _snapshot(db) == before
    assert _wf(db, A) is True


def test_task205_criterion_7_unlinked_cafe_keeps_its_value(db: Any) -> None:
    only = _lf(db, D1, A, "no")
    _refresh(db)
    db.execute("update cafe_mentions set superseded_at = now() where id = %s", (only,))
    counts = _refresh(db)
    assert counts["unlinked"] == 1
    assert _wf(db, A) is False
    assert _profile(db, A)["work_friendly"] is False


def test_task205_criterion_7_new_evidence_after_loss_is_used(db: Any) -> None:
    yes = _lf(db, D1, A, "yes")
    _mention(db, D2, A, {"wifi": "good"})
    _refresh(db)
    db.execute("update cafe_mentions set superseded_at = now() where id = %s", (yes,))
    _refresh(db)
    mid = _lf(db, D3, A, "no")
    counts = _refresh(db)
    assert _wf(db, A) is False
    assert counts["work_friendly_set_false"] == 1
    assert _evidence(db, A)["mention_ids"] == [mid]


# --- criterion 8 -------------------------------------------------------------------------


def _as(conn: Any, role: str, sql: str) -> tuple[str, int, list[Any]]:
    psycopg = importlib.import_module("psycopg")
    conn.execute(f"set role {role}")
    try:
        cur = conn.execute(sql)
        rows = cur.fetchall() if cur.description else []
        return "ok", cur.rowcount, rows
    except psycopg.Error:
        return "error", 0, []
    finally:
        conn.execute("reset role")


def _linked_and_unlinked(conn: Any) -> None:
    _cafe(conn, E, seed=True)
    _mention(conn, D5, E, {"wifi": "good"})
    _lf(conn, D1, A, "yes")
    gone = _lf(conn, D2, B, "no")
    _refresh(conn)
    conn.execute("update cafe_mentions set superseded_at = now() where id = %s", (gone,))
    _refresh(conn)


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_task205_criterion_8_clients_read_work_friendly_of_linked_rows(db: Any, role: str) -> None:
    _linked_and_unlinked(db)
    outcome, _, rows = _as(
        db,
        role,
        "select cafe_id, work_friendly, work_friendly_source from cafe_profiles order by cafe_id",
    )
    assert outcome == "ok"
    assert rows == [(A, True, "mentions"), (E, True, "seed")]


@pytest.mark.parametrize("role", ["anon", "authenticated"])
@pytest.mark.parametrize(
    "sql",
    [
        "update cafe_profiles set work_friendly = false, work_friendly_source = 'seed'",
        "update cafe_profiles set work_friendly_evidence = '{}'::jsonb",
        "update cafes set work_friendly = false",
    ],
    ids=["profile-value", "profile-evidence", "cafes"],
)
def test_task205_criterion_8_clients_cannot_write_work_friendly(
    db: Any, role: str, sql: str
) -> None:
    _linked_and_unlinked(db)
    before = _snapshot(db)
    outcome, n, _ = _as(db, role, sql)
    assert outcome == "error" or n == 0, (outcome, n)
    assert _snapshot(db) == before


def test_task205_criterion_8_columns_and_source_check(db: Any) -> None:
    psycopg = importlib.import_module("psycopg")
    cols = {
        r[0]: (r[1], r[2])
        for r in db.execute(
            "select column_name, data_type, is_nullable from information_schema.columns"
            " where table_name = 'cafe_profiles' and table_schema = current_schema()"
        ).fetchall()
    }
    assert cols["work_friendly"] == ("boolean", "YES")
    assert cols["work_friendly_source"] == ("text", "YES")
    assert cols["work_friendly_evidence"] == ("jsonb", "YES")
    _lf(db, D1, A, "yes")
    _refresh(db)
    for bad in ("other", "", "Mentions", "SEED", " seed", "seed "):
        with pytest.raises(psycopg.errors.CheckViolation):
            db.execute(
                "update cafe_profiles set work_friendly_source = %s where cafe_id = %s", (bad, A)
            )
    for good in ("seed", "mentions", None):
        db.execute(
            "update cafe_profiles set work_friendly_source = %s where cafe_id = %s", (good, A)
        )


def test_task205_criterion_8_function_keeps_task_204_security(db: Any) -> None:
    def scalar(sql: str) -> Any:
        return db.execute(sql).fetchone()[0]

    assert scalar(
        "select has_function_privilege('service_role', 'refresh_cafe_profiles()', 'execute')"
    )
    for role in ("anon", "authenticated"):
        assert not scalar(
            f"select has_function_privilege('{role}', 'refresh_cafe_profiles()', 'execute')"
        )
    assert not scalar(
        "select count(*) from pg_proc p, aclexplode(p.proacl) a"
        " where p.proname = 'refresh_cafe_profiles'"
        " and p.pronamespace = current_schema()::regnamespace"
        " and a.grantee = 0 and a.privilege_type = 'EXECUTE'"
    )
    procs = db.execute(
        "select prosecdef, proconfig, pg_get_function_result(oid) from pg_proc"
        " where proname = 'refresh_cafe_profiles'"
        " and pronamespace = current_schema()::regnamespace"
    ).fetchall()
    assert len(procs) == 1, "exactly one refresh_cafe_profiles (no overload)"
    prosecdef, proconfig, result_type = procs[0]
    assert prosecdef is False
    schema = db.execute("select current_schema()").fetchone()[0]
    paths = [c.replace(" ", "") for c in proconfig or [] if c.startswith("search_path")]
    assert len(paths) == 1 and schema in paths[0], proconfig
    assert result_type == "jsonb"
    policies = db.execute(
        "select cmd from pg_policies where tablename = 'cafe_profiles'"
        " and schemaname = current_schema()"
    ).fetchall()
    assert policies == [("SELECT",)]


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_task205_criterion_8_clients_still_cannot_run_the_refresh(db: Any, role: str) -> None:
    _lf(db, D1, A, "no")
    outcome, _, _ = _as(db, role, "select refresh_cafe_profiles()")
    assert outcome == "error"
    assert _wf(db, A) is None


def test_task205_criterion_9_migration_is_rerunnable(schema_conn: tuple[Any, str]) -> None:
    db, schema = schema_conn
    _seed_mixed(db)
    _refresh(db)
    before = _snapshot(db)
    db.execute(_work_friendly_sql(schema))
    after = _snapshot(db)
    assert [r[1] for r in after[1]] == [r[1] for r in before[1]]
    assert after[0] == before[0]
    counts = _refresh(db)
    assert all(counts[key] == 0 for key in CHANGE_KEYS), counts


def test_task205_criterion_9_migration_on_existing_profiles_keeps_rows() -> None:
    """Applied over task 204 profiles (the live situation): no profile row is lost."""
    conn = _connect()
    schema = f"t205_{uuid.uuid4().hex[:12]}"
    try:
        _build(conn, schema, with_205=False)
        _lf(conn, D1, A, "yes")
        _cafe(conn, E, seed=True)
        _mention(conn, D5, E, {"wifi": "good"})
        _refresh(conn)
        count = conn.execute("select count(*) from cafe_profiles").fetchone()[0]
        conn.execute(_work_friendly_sql(schema))
        assert conn.execute("select count(*) from cafe_profiles").fetchone()[0] == count
        _refresh(conn)
        assert _wf(conn, A) is True
        assert _profile(conn, E)["work_friendly_source"] == "seed"
    finally:
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


# --- task 204 behaviour is kept -----------------------------------------------------------


def _load_204_sample(conn: Any) -> None:
    for m in json.loads(FIXTURE_204.read_text(encoding="utf-8"))["mentions"]:
        _mention(
            conn,
            m["document_id"],
            m["cafe_id"],
            m["attributes"],
            confirmed=not m["needs_review"],
            superseded=m["superseded"],
            mention_id=m["id"],
        )


def test_task205_spec_task_204_profile_columns_and_counts_are_unchanged() -> None:
    """Over task 204's real sample, the replaced function writes the same task 204 columns
    and returns the same task 204 counts as task 204's function."""
    cols = (
        "cafe_id, linked, mention_count, document_count, confirmed_document_count,"
        " attributes, profile_version"
    )
    results = []
    conn = _connect()
    try:
        for with_205 in (False, True):
            schema = f"t205_{uuid.uuid4().hex[:12]}"
            try:
                _build(conn, schema, with_205=with_205)
                _load_204_sample(conn)
                counts = [_refresh(conn)]
                conn.execute(
                    "update cafe_mentions set superseded_at = now()"
                    " where id in (select id from cafe_mentions where superseded_at is null"
                    " order by id limit 25)"
                )
                counts.append(_refresh(conn))
                rows = conn.execute(f"select {cols} from cafe_profiles order by cafe_id").fetchall()
                results.append(([{k: c[k] for k in COUNT_KEYS_204} for c in counts], rows))
            finally:
                conn.execute(f"drop schema if exists {schema} cascade")
    finally:
        conn.close()
    assert results[0][0] == results[1][0]
    assert results[0][1] == results[1][1]


# --- sweep over the real sample -----------------------------------------------------------


def _load_sample(conn: Any) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(FIXTURE.read_text(encoding="utf-8"))
    for cafe, seed in data["seed_work_friendly"].items():
        _cafe(conn, int(cafe), seed=seed)
    for m in data["mentions"]:
        raw = {}
        if "legacy_laptop_friendly" in m:
            raw["laptop_friendly"] = m["legacy_laptop_friendly"]
        _mention(
            conn,
            m["document_id"],
            m["cafe_id"],
            m["attributes"],
            confirmed=not m["needs_review"],
            superseded=m["superseded"],
            mention_id=m["id"],
            raw=raw,
        )
    return data


def _oracle(data: dict[str, Any]) -> dict[int, dict[str, Any]]:
    """Per linked cafe: expected evidence (or None) from the spec's rule."""
    active = [m for m in data["mentions"] if not m["superseded"] and m["cafe_id"] is not None]
    linked = {m["cafe_id"] for m in active}
    docs: dict[int, dict[int, set[str]]] = defaultdict(lambda: defaultdict(set))
    ids: dict[int, set[int]] = defaultdict(set)
    for m in active:
        if m["needs_review"]:
            continue
        a = m["attributes"]
        kinds = set()
        if a.get("laptop_friendly") in ("yes", "limited", "no"):
            kinds.add(a["laptop_friendly"])
        if a.get("laptop_policy") == "no_laptops":
            kinds.add("no")
        if kinds:
            docs[m["cafe_id"]][m["document_id"]] |= kinds
            ids[m["cafe_id"]].add(m["id"])
    out: dict[int, dict[str, Any]] = {}
    for cafe in linked:
        per_doc = docs.get(cafe, {})
        assert all(len(k) == 1 for k in per_doc.values()), "sample has a two-valued document"
        if not per_doc:
            out[cafe] = {"evidence": None}
            continue
        n = {
            k: sum(1 for kinds in per_doc.values() if k in kinds) for k in ("yes", "limited", "no")
        }
        out[cafe] = {"evidence": n, "ids": ids[cafe], "derived": derive(**n)}
    return out


def test_task205_sweep_fixture_matches_the_live_totals() -> None:
    """The sample is every live laptop row: 107 cafes with confirmed evidence, 98 / 9 under A."""
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    oracle = _oracle(data)
    with_evidence = [o for o in oracle.values() if o["evidence"] is not None]
    assert len(with_evidence) == 107
    if LIMITED_COUNTS_AGAINST:
        assert sum(o["derived"] for o in with_evidence) == 98
    assert "T205" not in json.dumps(data)


def test_task205_sweep_real_sample_follows_the_rule(db: Any) -> None:
    data = _load_sample(db)
    seeds = {int(k): v for k, v in data["seed_work_friendly"].items()}
    oracle = _oracle(data)
    counts = _refresh(db)

    cafes = dict(db.execute("select id, work_friendly from cafes").fetchall())
    profiles = {
        r[0]: r[1:]
        for r in db.execute(
            "select cafe_id, work_friendly, work_friendly_source, work_friendly_evidence"
            " from cafe_profiles"
        ).fetchall()
    }
    assert set(profiles) == set(oracle)
    problems: list[str] = []
    set_true = set_false = 0
    for cafe, exp in oracle.items():
        wf, source, ev = profiles[cafe]
        seed = seeds[cafe]
        if exp["evidence"] is None:
            want = (seed, "seed" if seed is True else None)
            if (cafes[cafe], (wf, source)) != (seed, want):
                problems.append(f"{cafe}: no evidence, cafes={cafes[cafe]} profile={wf}/{source}")
            continue
        derived = exp["derived"]
        if cafes[cafe] is not derived or wf is not derived or source != "mentions":
            problems.append(f"{cafe}: derived {derived}, cafes={cafes[cafe]} profile={wf}/{source}")
        if seed is not derived:
            set_true += derived is True
            set_false += derived is False
        if isinstance(ev, str):
            ev = json.loads(ev)
        got = None if ev is None else (ev.get("yes"), ev.get("limited"), ev.get("no"))
        n = exp["evidence"]
        if got != (n["yes"], n["limited"], n["no"]) or ev.get("rule") != "v1":
            problems.append(f"{cafe}: evidence {ev} != {n}")
        elif set(ev.get("mention_ids", [])) != exp["ids"]:
            problems.append(f"{cafe}: mention_ids {ev.get('mention_ids')} != {sorted(exp['ids'])}")
    assert not problems, "\n".join(problems[:40])

    # The properties the spec cares about, over the whole sample.
    for cafe, seed in seeds.items():
        if seed is True and oracle.get(cafe, {}).get("evidence") is None:
            assert cafes[cafe] is True, f"seed {cafe} overwritten without evidence"
    suggested_only = {
        m["cafe_id"]
        for m in data["mentions"]
        if m["needs_review"] and not m["superseded"] and m["cafe_id"] is not None
    } - {c for c, o in oracle.items() if o["evidence"] is not None}
    assert all(cafes[c] is seeds[c] for c in suggested_only), "suggested link set a value"
    assert (counts["work_friendly_set_true"], counts["work_friendly_set_false"]) == (
        set_true,
        set_false,
    )
    assert counts["work_friendly_evidence_lost"] == 0

    before = _snapshot(db)
    again = _refresh(db)
    assert all(again[key] == 0 for key in CHANGE_KEYS), again
    assert _snapshot(db) == before


def test_task205_sweep_superseding_all_laptop_evidence_keeps_every_value(db: Any) -> None:
    data = _load_sample(db)
    oracle = _oracle(data)
    _refresh(db)
    values = dict(db.execute("select id, work_friendly from cafes").fetchall())
    laptop_ids = [i for o in oracle.values() if o["evidence"] is not None for i in o["ids"]]
    db.execute("update cafe_mentions set superseded_at = now() where id = any(%s)", (laptop_ids,))
    counts = _refresh(db)
    assert dict(db.execute("select id, work_friendly from cafes").fetchall()) == values
    still_linked = {
        r[0] for r in db.execute("select cafe_id from cafe_profiles where linked").fetchall()
    }
    had = {c for c, o in oracle.items() if o["evidence"] is not None}
    # Cafes still linked by another mention must be counted; whether a cafe that lost its
    # only mentions (now unlinked) is also counted is not pinned by the spec.
    assert len(had & still_linked) <= counts["work_friendly_evidence_lost"] <= len(had)
    assert len(had & still_linked) > 0
    assert counts["work_friendly_set_true"] == counts["work_friendly_set_false"] == 0
