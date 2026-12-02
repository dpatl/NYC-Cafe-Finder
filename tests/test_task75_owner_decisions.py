"""Tests for task 75: owner decisions of 2026-12-02, round 2.

Owner answers, verbatim: "1.) not a cafe 2.) close calls are allowed 3.) keep it for
now 4.) ok 5.) yes approve all and carry on."

Criteria (factory_tasks 75):

1. The guide says food-first venues (``restaurant``, ``fast_food``, ``grocery_deli``
   kinds) are ``not_a_cafe`` at the cafes level; the 3423 Aviator Grill and 4327
   Beecher's reasons are consistent with that.
2. Mentions 661 Queensboro, 120 Café Maud and 582 Citizens of Soho are active again;
   the guide has the relaxed close-call rule; every other task 69 supersede is
   re-checked with a per-row decision.
3. Owner answers 3 (Burp Castle stays) and 4 (chains stay unflagged) are in the guide.
4. The loader's ``legacy_link`` merge drops candidates for ``not_a_cafe`` cafes, as
   ``pipeline.extract.rematch`` does, and the rematch docstring tells the truth.
5. No rows deleted (every committed load is checked for ``delete``).

Files the implementer commits (names pinned here):

- ``supabase/loads/2026-12-02_task75_close_call_restore.sql``: one re-runnable
  ``update cafe_mentions`` that sets ``superseded_at = null`` for each restored
  mention, guarded on id, ``document_id`` and ``mention_key`` (the task 69 values),
  ``superseded_by is null`` and ``superseded_at is not null``.
- ``supabase/loads/2026-12-02_task75_close_call_manifest.json``: ``decisions``, one
  per task 69 supersede (``mention_id``, ``document_id``, ``raw_name``, ``decision``
  = ``restored`` or ``stays_superseded``, ``reason``), ``counts`` and
  ``verification`` (``active``: the ids found active after applying, and
  ``rerun_updated``: 0).
- ``supabase/loads/2026-12-02_task75_food_first_flags.sql`` and
  ``2026-12-02_task75_food_first_flags_manifest.json``: ``decisions`` for 3423 and
  4327 (``cafe_id``, ``name``, ``before``, ``after``, ``reason``, ``reason_kind``).

No network and no database, except the ``postgres``-marked test at the end, which runs
only with ``TEST_DATABASE_URL`` (CI's service container), never against Supabase.
"""

from __future__ import annotations

import ast
import importlib
import json
import os
import re
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract import rematch
from pipeline.extract.load import LEGACY_LINK_REASON, MentionRow, render_mentions_sql
from pipeline.matching.cafe_match import NOT_A_CAFE

ROOT = Path(__file__).resolve().parent.parent
GUIDE = ROOT / "docs" / "extraction_guide.md"
LOADS = ROOT / "supabase" / "loads"
MIGRATIONS = ROOT / "supabase" / "migrations"
T69_SQL = LOADS / "2026-12-02_restaurant_rule_supersede.sql"
T69_MANIFEST = LOADS / "2026-12-02_restaurant_rule_manifest.json"
T73_MANIFEST = LOADS / "2026-12-02_cafes_flag_revision_manifest.json"
RESTORE_SQL = LOADS / "2026-12-02_task75_close_call_restore.sql"
RESTORE_MANIFEST = LOADS / "2026-12-02_task75_close_call_manifest.json"
FLAG_SQL = LOADS / "2026-12-02_task75_food_first_flags.sql"
FLAG_MANIFEST = LOADS / "2026-12-02_task75_food_first_flags_manifest.json"
REMATCH_PY = ROOT / "pipeline" / "extract" / "rematch.py"

MUST_RESTORE = {661: "Queensboro", 120: "Café Maud", 582: "Citizens of Soho"}
T69_IDS = {717, 718, 719, 720, 721, 236, 242, 120, 273, 340, 504, 582, 661, 70}
AVIATOR_GRILL = 3423
BEECHERS = 4327
FOOD_FIRST_KINDS = frozenset({"restaurant", "fast_food", "grocery_deli"})
DECISIONS = {"restored", "stays_superseded"}
_FOOD_FIRST = re.compile(r"food[- ]first", re.I)


def _load(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    assert isinstance(data, dict), path
    return data


def _code(sql: str) -> str:
    return re.sub(r"--[^\n]*", "", sql)


def _no_delete_or_insert(sql: str) -> None:
    code = _code(sql).lower()
    assert not re.search(r"\bdelete\b", code), "a load must never delete"
    assert not re.search(r"\binsert\b", code), "a load must never insert"


def _guide() -> str:
    return GUIDE.read_text(encoding="utf-8")


def _paragraphs(text: str) -> list[str]:
    return [p for p in re.split(r"\n\s*\n", text) if p.strip()]


def _section(text: str, heading: str) -> str:
    start = text.index(heading)
    nxt = re.search(r"^#{2,3} ", text[start + len(heading) :], flags=re.MULTILINE)
    return text[start : start + len(heading) + (nxt.start() if nxt else len(text))]


def _restaurant_section() -> str:
    return _section(_guide(), "### Restaurants and other food-first venues")


def _t69_tuples() -> dict[int, tuple[int, str]]:
    sql = _code(T69_SQL.read_text(encoding="utf-8"))
    return {
        int(i): (int(doc), key.replace("''", "'"))
        for i, doc, key in re.findall(r"^\s+\((\d+), (\d+), '((?:[^']|'')*)'\)", sql, re.M)
    }


# --- criterion 1: food-first venues are not_a_cafe at the cafes level -----------------


def test_task75_c1_guide_says_food_first_venues_are_not_a_cafe_and_never_linked() -> None:
    def states_rule(p: str) -> bool:
        low = p.lower()
        return (
            "not_a_cafe" in p
            and bool(_FOOD_FIRST.search(p))
            and all(k in p for k in ("restaurant", "fast_food", "grocery_deli"))
            and "never" in low
            and "link" in low
        )

    assert any(states_rule(p) for p in _paragraphs(_guide())), (
        "no guide paragraph says food-first venues (restaurant, fast_food, grocery_deli) "
        "are not_a_cafe at the cafes level and a mention of one is never linked to that row"
    )


def test_task75_c1_not_a_cafe_sentence_no_longer_contradicts_food_first_flags() -> None:
    """The task 71 sentence says not_a_cafe is only for venues that could never pass the
    hotel, bar or public-space rules. A restaurant in a museum or on a pier could pass
    the public-space rule, so the sentence must now also name the food-first kinds."""
    sentences = [
        s for p in _paragraphs(_guide()) for s in re.split(r"(?<=[.;])\s+", p) if "not_a_cafe" in s
    ]
    only = [s for s in sentences if re.search(r"\bonly\b", s) and "never" in s.lower()]
    assert only, "the 'not_a_cafe is only for ...' sentence is gone"
    for s in only:
        assert _FOOD_FIRST.search(s) or "restaurant" in s, s


def _flag_decisions() -> dict[int, dict[str, Any]]:
    decisions = _load(FLAG_MANIFEST)["decisions"]
    ids = [d["cafe_id"] for d in decisions]
    assert len(ids) == len(set(ids)), "a cafe is decided twice"
    return {d["cafe_id"]: d for d in decisions}


def test_task75_c1_aviator_grill_and_beechers_are_decided_under_the_clarified_rule() -> None:
    decisions = _flag_decisions()
    names = {
        AVIATOR_GRILL: "Aviator Grill At Intrepid",
        BEECHERS: "Beecher's Handmade Cheese - LaGuardia Airport",
    }
    t73 = {d["cafe_id"]: d["after"] for d in _load(T73_MANIFEST)["decisions"]}
    for cafe_id, name in names.items():
        assert cafe_id in decisions, f"{cafe_id} {name} is not decided"
        d = decisions[cafe_id]
        assert d["name"] == name, d
        assert d["before"] == t73[cafe_id], d
        assert d["after"] == NOT_A_CAFE, (
            f"{name} is a food-first venue, so it is not_a_cafe under answer 1",
            d,
        )
        assert d["reason_kind"] in FOOD_FIRST_KINDS, d


def test_task75_c1_aviator_grill_and_beechers_reasons_are_consistent() -> None:
    decisions = _flag_decisions()
    for cafe_id in (AVIATOR_GRILL, BEECHERS):
        reason = decisions[cafe_id]["reason"]
        assert isinstance(reason, str) and len(reason.strip()) >= 10, reason
        assert _FOOD_FIRST.search(reason), f"{cafe_id}: reason does not cite the food-first rule"
        low = reason.lower()
        # Task 73 unflagged Aviator Grill because a museum or pier "can admit it"; under
        # the clarified rule the setting does not matter for a food-first cafes row.
        assert "can admit" not in low, reason
        assert "no rule can admit" not in low, reason
    kinds = {decisions[i]["reason_kind"] for i in (AVIATOR_GRILL, BEECHERS)}
    assert kinds <= FOOD_FIRST_KINDS


def test_task75_c1_flag_sql_flags_aviator_grill_rerunnably() -> None:
    sql = FLAG_SQL.read_text(encoding="utf-8")
    _no_delete_or_insert(sql)
    assert re.search(r"update\s+cafes\b", sql, re.I)
    assert "c.name = " in sql, "each update is guarded by the row's name"
    assert "is distinct from" in sql
    rows = [
        (int(i), n.replace("''", "'"))
        for i, n in re.findall(r"^\s+\((\d+), '((?:[^']|'')*)'", _code(sql), re.M)
    ]
    assert (AVIATOR_GRILL, "Aviator Grill At Intrepid") in rows
    changed = {(i, d["name"]) for i, d in _flag_decisions().items() if d["after"] != d["before"]}
    assert changed <= set(rows)
    assert not any(re.search(r"starbucks|dunkin", n, re.I) for _i, n in rows)


# --- criterion 2: close calls restored, other task 69 supersedes re-checked -----------


def _restore_rows() -> list[tuple[int, int, str]]:
    sql = _code(RESTORE_SQL.read_text(encoding="utf-8"))
    return [
        (int(i), int(doc), key.replace("''", "'"))
        for i, doc, key in re.findall(r"^\s+\((\d+), (\d+), '((?:[^']|'')*)'", sql, re.M)
    ]


def test_task75_c2_restore_sql_restores_661_120_582_with_task69_guards() -> None:
    rows = _restore_rows()
    ids = [i for i, _d, _k in rows]
    assert len(ids) == len(set(ids)), "a mention is restored twice"
    assert set(MUST_RESTORE) <= set(ids), sorted(set(MUST_RESTORE) - set(ids))
    t69 = _t69_tuples()
    for i, doc, key in rows:
        assert i in t69, f"{i} was not superseded by task 69"
        assert (doc, key) == t69[i], (i, doc, key, t69[i])


def test_task75_c2_restore_sql_is_rerunnable_and_never_deletes() -> None:
    sql = RESTORE_SQL.read_text(encoding="utf-8")
    _no_delete_or_insert(sql)
    code = _code(sql)
    assert re.search(r"update\s+cafe_mentions\b", code, re.I)
    assert re.search(r"superseded_at\s*=\s*null", code, re.I)
    for guard in (
        "m.document_id = ",
        "m.mention_key = ",
        "m.superseded_by is null",
        "m.superseded_at is not null",
    ):
        assert guard in code, guard


def _restore_decisions() -> list[dict[str, Any]]:
    decisions = _load(RESTORE_MANIFEST)["decisions"]
    assert isinstance(decisions, list)
    return decisions


def test_task75_c2_manifest_decides_every_task69_supersede_once() -> None:
    t69 = {d["mention_id"] for d in _load(T69_MANIFEST)["superseded"]}
    assert t69 == T69_IDS
    ids = [d["mention_id"] for d in _restore_decisions()]
    assert len(ids) == len(set(ids)), "a mention is decided twice"
    assert set(ids) == T69_IDS, {
        "undecided": sorted(T69_IDS - set(ids)),
        "not task 69": sorted(set(ids) - T69_IDS),
    }


def test_task75_c2_each_recheck_decision_has_a_reason() -> None:
    t69 = _t69_tuples()
    for d in _restore_decisions():
        i = d["mention_id"]
        assert d["decision"] in DECISIONS, d
        assert d["document_id"] == t69[i][0], d
        assert isinstance(d.get("raw_name"), str) and d["raw_name"], d
        assert isinstance(d.get("reason"), str) and len(d["reason"].strip()) >= 10, d


def test_task75_c2_owner_named_close_calls_are_restored() -> None:
    by_id = {d["mention_id"]: d for d in _restore_decisions()}
    for i, name in MUST_RESTORE.items():
        assert by_id[i]["decision"] == "restored", (i, name, by_id[i])
        assert by_id[i]["raw_name"] == name, by_id[i]


def test_task75_c2_restore_sql_writes_exactly_the_restored_decisions() -> None:
    restored = {d["mention_id"] for d in _restore_decisions() if d["decision"] == "restored"}
    assert {i for i, _d, _k in _restore_rows()} == restored


def test_task75_c2_manifest_counts_and_verification() -> None:
    manifest = _load(RESTORE_MANIFEST)
    decisions = _restore_decisions()
    restored = {d["mention_id"] for d in decisions if d["decision"] == "restored"}
    counts = manifest["counts"]
    assert counts["restored"] == len(restored)
    assert counts["stays_superseded"] == len(decisions) - len(restored)
    verification = manifest["verification"]
    assert set(verification["active"]) >= restored, "a restored mention is not active"
    assert set(MUST_RESTORE) <= set(verification["active"])
    assert verification["rerun_updated"] == 0


def test_task75_c2_guide_has_the_relaxed_close_call_rule() -> None:
    section = _restaurant_section()

    def states_rule(p: str) -> bool:
        low = p.lower()
        return "close call" in low and "laptop" in low and "space" in low

    rule = [p for p in _paragraphs(section) if states_rule(p)]
    assert rule, (
        "the restaurant section has no close-call paragraph saying a restaurant whose own "
        "text welcomes laptop work counts even without stated space"
    )
    named = " ".join(rule) + " " + section
    for name in MUST_RESTORE.values():
        assert name in named, name


def test_task75_c2_guide_no_longer_lists_the_close_calls_as_superseded() -> None:
    for p in _paragraphs(_restaurant_section()):
        low = p.lower()
        if "supersed" not in low:
            continue
        for name in MUST_RESTORE.values():
            if name in p:
                assert "restor" in low or "close call" in low, (
                    f"{name} is still described as superseded without its restore: {p[:200]}"
                )


# --- criterion 3: owner answers 3 and 4 in the guide ----------------------------------


def test_task75_c3_guide_records_burp_castle_kept_for_now() -> None:
    paras = [p for p in _paragraphs(_guide()) if "Burp Castle" in p]
    assert paras, "Burp Castle is gone from the guide"
    assert any("owner" in p.lower() and "for now" in p.lower() for p in paras), (
        "no paragraph records the owner's answer 'keep it for now' for Burp Castle"
    )
    for p in paras:
        assert "open owner question" not in p.lower(), p[:300]
        assert "open question" not in p.lower(), p[:300]


def test_task75_c3_guide_records_chains_stay_unflagged() -> None:
    def states_rule(p: str) -> bool:
        low = p.lower()
        return (
            "chain" in low
            and "owner" in low
            and ("unflagged" in low or "not flagged" in low or "match_exclude" in low)
        )

    assert any(states_rule(p) for p in _paragraphs(_guide())), (
        "no paragraph records the owner's answer that chains stay unflagged"
    )


# --- criterion 4: the loader drops legacy_link candidates for not_a_cafe cafes --------


def _row(candidates: list[dict[str, object]]) -> MentionRow:
    return MentionRow(
        document_id=1,
        cafe_id=None,
        raw_name="Work Cafe",
        location_hint=None,
        attributes={},
        sentiment="positive",
        evidence="laptops everywhere",
        extractor_version="v2-test",
        mention_key="work cafe|",
        match_score=0.0,
        match_reasons={"rule": "review_no_hint"},
        match_candidates=candidates,
        needs_review=True,
    )


def _candidates_clause(sql: str) -> str:
    start = sql.index("match_candidates = case")
    end = sql.index("needs_review = case", start)
    return sql[start:end]


def test_task75_c4_loader_legacy_link_merge_filters_not_a_cafe_cafes() -> None:
    (insert,) = [s for s in render_mentions_sql([_row([])]) if s.startswith("insert")]
    clause = _candidates_clause(insert)
    assert f"'{LEGACY_LINK_REASON}'" in clause
    assert "match_exclude" in clause, "the legacy_link merge never reads cafes.match_exclude"
    assert f"'{NOT_A_CAFE}'" in clause, "the legacy_link merge does not test for not_a_cafe"
    assert re.search(r"\bcafes\b", clause), "the legacy_link merge never looks up cafes"


def test_task75_c4_loader_still_keeps_legacy_link_for_ordinary_cafes() -> None:
    (insert,) = [s for s in render_mentions_sql([_row([])]) if s.startswith("insert")]
    clause = _candidates_clause(insert)
    # The stored legacy entries still come first, then the fresh ones.
    assert clause.index("cafe_mentions.match_candidates") < clause.index(
        "excluded.match_candidates"
    )


def _docstring_clauses() -> list[str]:
    doc = ast.get_docstring(ast.parse(REMATCH_PY.read_text(encoding="utf-8"))) or ""
    flat = re.sub(r"\s+", " ", doc)
    return [c for c in re.split(r"(?<=[.;])\s+", flat) if c.strip()]


def test_task75_c4_rematch_docstring_states_parity_truthfully() -> None:
    """The docstring said the merge works ``as the loader's upsert does`` in one clause
    and that a not_a_cafe entry is dropped (task 73) in the next, while the loader kept
    such entries. After this task one sentence must say the loader drops them too, and
    the loader's SQL must really do it."""
    assert rematch.__doc__ is not None
    clauses = [
        c
        for c in _docstring_clauses()
        if "loader" in c.lower() and "not_a_cafe" in c and "legacy_link" in c
    ]
    assert clauses, (
        "no docstring sentence says how the loader treats legacy_link entries for not_a_cafe cafes"
    )
    (insert,) = [s for s in render_mentions_sql([_row([])]) if s.startswith("insert")]
    assert f"'{NOT_A_CAFE}'" in _candidates_clause(insert), (
        "the docstring claims parity with the loader, but the loader's legacy_link merge "
        "does not drop not_a_cafe cafes"
    )


# --- criterion 4, executed on a real Postgres (CI only) --------------------------------

ENV_VAR = "TEST_DATABASE_URL"
DATABASE_URL = os.environ.get(ENV_VAR, "")
SCHEMA_MIGRATIONS = (
    "20261129001739_baseline_product_tables.sql",
    "20261129002723_qualitative_harvest_schema.sql",
    "20261202031621_cafes_match_exclude.sql",
)
LEGACY_1 = {"cafe_id": 1, "reason": LEGACY_LINK_REASON}
LEGACY_2 = {"cafe_id": 2, "reason": LEGACY_LINK_REASON}
FRESH_3 = {"cafe_id": 3, "score": 0.7, "reason": "name_fuzzy"}


@pytest.fixture()
def db() -> Iterator[Any]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t75_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        conn.execute(f"create schema {schema}")
        conn.execute(f"set search_path to {schema}")
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        conn.execute(
            "insert into cafes (id, name, match_exclude, match_exclude_reason)"
            " overriding system value values"
            " (1, 'Aviator Grill', 'not_a_cafe', 'museum restaurant'),"
            " (2, 'Abraco', null, null), (3, 'Work Cafe Annex', null, null)"
        )
        conn.execute(
            "insert into documents (id, source_type, url, body) overriding system value"
            " values (1, 'reddit', 'https://www.reddit.com/r/nyc/comments/t75/', 'body')"
        )
        conn.execute(
            "insert into cafe_mentions (document_id, cafe_id, raw_name, mention_key,"
            " match_reasons, match_candidates, needs_review)"
            " values (1, null, 'Work Cafe', 'work cafe|', %s::jsonb, %s::jsonb, true)",
            (json.dumps({"rule": "legacy"}), json.dumps([LEGACY_1, LEGACY_2])),
        )
        yield conn
    finally:
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


def _stored_candidates(conn: Any) -> Any:
    row = conn.execute(
        "select match_candidates from cafe_mentions where mention_key = 'work cafe|'"
    ).fetchone()
    assert row is not None
    return row[0]


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set")
def test_task75_c4_loader_upsert_drops_legacy_link_for_not_a_cafe_on_postgres(db: Any) -> None:
    statements = render_mentions_sql([_row([FRESH_3])])
    for s in statements:
        db.execute(s)
    first = _stored_candidates(db)
    assert first == [LEGACY_2, FRESH_3], first
    for s in statements:
        db.execute(s)
    assert _stored_candidates(db) == first, "the upsert is not idempotent"


# --- round 2 (reviewer CHANGES): one stated precedence for food-first rows ------------

CAFE_MAUD_ROW = 3695
CAFE_MAUD_MENTION = 120
ARCHWAY = 3895
_FOOD_FIRST_HEADING = "**Food-first venues at the cafes level**"
_QUALIFIER = re.compile(r"\b(unless|except|exception)", re.I)


def _food_first_paragraph() -> str:
    paras = [p for p in _paragraphs(_guide()) if _FOOD_FIRST_HEADING in p]
    assert len(paras) == 1, f"expected one {_FOOD_FIRST_HEADING} paragraph, found {len(paras)}"
    return re.sub(r"\s+", " ", paras[0])


def _sentences(text: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.;])\s+", text) if s.strip()]


def test_task75_r2_food_first_paragraph_states_the_precedence_with_an_exception() -> None:
    para = _food_first_paragraph()
    low = para.lower()
    assert "unless" in low, "the precedence ('flagged unless ...') is not stated"
    assert "exception" in low, "the kept close-call row is not called a recorded exception"
    assert "restaurant rule" in low and "close call" in low, para
    assert str(CAFE_MAUD_ROW) in para and "Café Maud" in para, para
    assert re.search(rf"\b{CAFE_MAUD_MENTION}\b", para), "mention 120 is not named"


def test_task75_r2_food_first_paragraph_has_no_unqualified_absolutes() -> None:
    """'whatever its setting' and 'never linked' may stay only in a sentence that also
    carries the exception; on their own they contradict the Café Maud row."""
    for s in _sentences(_food_first_paragraph()):
        low = s.lower()
        absolute = "whatever its setting" in low or (
            re.search(r"\bnever\b", low) and re.search(r"\blink", low)
        )
        if absolute:
            assert _QUALIFIER.search(s), f"unqualified absolute contradicts the exception: {s}"


def test_task75_r2_manifest_records_cafe_maud_as_an_unflagged_exception() -> None:
    decisions = _flag_decisions()
    assert CAFE_MAUD_ROW in decisions, "3695 Café Maud has no decision in the flags manifest"
    d = decisions[CAFE_MAUD_ROW]
    assert d["name"] == "Café Maud", d
    assert d["before"] is None and d["after"] is None, d
    reason = d["reason"]
    assert isinstance(reason, str) and len(reason.strip()) >= 10, d
    assert re.search(rf"\b{CAFE_MAUD_MENTION}\b", reason) or "close call" in reason.lower(), d


def test_task75_r2_guide_says_the_bar_rule_wins_for_a_bar_and_grill() -> None:
    def states_rule(p: str) -> bool:
        low = re.sub(r"\s+", " ", p.lower())
        return (
            re.search(r"bar (&|and) grill|bar-and-grill", low) is not None
            and "bar rule" in low
            and ("unflagged" in low or "not flagged" in low)
        )

    assert any(states_rule(p) for p in _paragraphs(_guide())), (
        "no guide paragraph says a bar & grill row (such as 3895 The Archway Bar & Grill) "
        "is judged by the bar rule and stays unflagged"
    )


def test_task75_r2_archway_bar_and_grill_stays_unflagged() -> None:
    decisions = _flag_decisions()
    if ARCHWAY in decisions:
        assert decisions[ARCHWAY]["after"] is None, decisions[ARCHWAY]
    rows = [
        int(i)
        for i in re.findall(r"^\s+\((\d+), '", _code(FLAG_SQL.read_text(encoding="utf-8")), re.M)
    ]
    assert ARCHWAY not in rows


def _flag_sql_values() -> dict[int, tuple[str, str, str]]:
    code = _code(FLAG_SQL.read_text(encoding="utf-8"))
    lit = r"'((?:[^']|'')*)'"
    return {
        int(i): tuple(v.replace("''", "'") for v in (name, kind, reason))
        for i, name, kind, reason in re.findall(rf"^\s+\((\d+), {lit}, {lit}, {lit}\)", code, re.M)
    }


def test_task75_r2_flag_sql_stores_a_food_first_reason_for_beechers() -> None:
    values = _flag_sql_values()
    assert BEECHERS in values, "4327 is not in the flags SQL"
    name, kind, reason = values[BEECHERS]
    assert name == "Beecher's Handmade Cheese - LaGuardia Airport"
    assert kind == NOT_A_CAFE
    assert _FOOD_FIRST.search(reason), f"4327 stored reason does not cite food-first: {reason!r}"
    manifest_reason = _flag_decisions()[BEECHERS].get("match_exclude_reason")
    assert manifest_reason == reason, "manifest and SQL disagree on 4327's stored reason"


def test_task75_r2_flag_sql_stays_rerunnable_on_the_reason() -> None:
    sql = FLAG_SQL.read_text(encoding="utf-8")
    _no_delete_or_insert(sql)
    code = _code(sql)
    assert "c.name = f.name" in code
    assert "c.match_exclude_reason is distinct from f.reason" in code
    assert re.search(r"match_exclude_reason\s*=\s*f\.reason", code)
