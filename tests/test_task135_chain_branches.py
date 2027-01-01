"""Tests for task 135: set ``cafes.chain`` on chain branches still counted as independent.

Spec (factory_tasks 135): the independent set of opportunity 21 (``chain is null and
match_exclude is null and not airport``, 3,836 cafes) still holds branches of known chains
whose ``chain`` is null (cafe 4113 "Dunkin'"). Find the cafes whose normalised name matches
a chain already present in ``cafes.chain`` and set ``chain`` on them, dry run first.
Writes to ``cafes.chain`` only; no row deleted; no new chains decided by hand.

Owner decisions: chains stay cafes (no ``match_exclude``); "chain" means a value already in
``cafes.chain`` (no invented chains).

Criteria:

1. A committed dry-run file lists every cafe whose ``chain`` would be set, with the chain
   and the rule that matched.
2. After the run, no cafe whose normalised name equals an existing chain name has
   ``chain`` null (query returns 0), and ``select count(*) from cafes`` is unchanged.
   Read as: 0 outside the reviewed skips (``chains.REVIEWED_SKIPS``, listed in the dry
   run's ``skipped``). A plain normalised-name query after the load returns exactly those
   (347 CAFE COCO and 3000 Joe Coffee Shop); ``plan_chain_updates`` returns nothing.
3. A re-run changes 0 rows.
4. The criteria query in ``docs/harvest/coverage_queries.sql`` is re-run and the new
   independent count is recorded.

Interface pinned here (the implementer writes it):

``pipeline/matching/chains.py``

- ``RULE_CHAIN_NAME = "chain_name"``: the cafe's name normalises to the chain value itself
  ("Dunkin'" -> chain "Dunkin").
- ``RULE_BRANCH_NAME = "branch_name"``: the name normalises to the name of a cafe already
  labelled with that chain ("Dunkin Donuts" -> a row "DUNKIN DONUTS" has chain "Dunkin").
  When both hold, the rule is ``chain_name``.
- ``ChainCafe(id: int, name: str, chain: str | None)``: frozen dataclass, one cafes row.
- ``ChainUpdate(cafe_id: int, name: str, chain: str, rule: str)``: frozen dataclass.
- ``chain_key(name: str) -> str``: the pure normalisation the rule compares on.
- ``plan_chain_updates(cafes: Iterable[ChainCafe]) -> list[ChainUpdate]``: pure; sorted by
  ``cafe_id``; only rows whose ``chain`` is null; the chain written is the stored chain
  value; a name that would map to two different chains is not updated.
- ``render_chain_sql(updates: Sequence[ChainUpdate]) -> str``: one re-runnable statement
  that sets ``chain`` only where the id and name still match and ``chain is null``.

Files (names pinned here):

- ``supabase/loads/2026-12-28_task135_chain_dry_run.json``: ``task_id`` 135, ``status``
  (``dry_run`` until the orchestrator applies it, then ``applied``), ``rows`` (one per
  cafe to change: ``cafe_id``, ``name``, ``chain``, ``rule``), ``skipped`` (names that
  normalise like a chain but are a different business: ``cafe_id``, ``name``, ``chain``,
  ``reason``), ``counts`` (``rows``, ``by_chain``, ``by_rule``, ``in_worklist_json``) and,
  once applied, ``verification``.
- ``supabase/loads/2026-12-28_task135_cafes_chain.sql``: ``render_chain_sql`` of the rows.

Real data: ``tests/fixtures/cafes_chain_snapshot_task135.json`` is every ``cafes`` row
(id, name, chain, match_exclude, is_airport), read-only on 2026-12-28. On it an exact
normalised-name rule finds 682 chain-null rows; one of them, 347 "CAFE COCO" (a Queens
coffee shop, category coffee), is not the CoCo bubble tea chain.

No network and no Supabase. The ``postgres`` tests run only with ``TEST_DATABASE_URL``.
"""

from __future__ import annotations

import importlib
import json
import os
import re
import uuid
from collections import Counter, defaultdict
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from pipeline.matching.normalize import normalize_name

ROOT = Path(__file__).resolve().parent.parent
LOADS = ROOT / "supabase" / "loads"
MIGRATIONS = ROOT / "supabase" / "migrations"
SNAPSHOT = ROOT / "tests" / "fixtures" / "cafes_chain_snapshot_task135.json"
DRY_RUN = LOADS / "2026-12-28_task135_chain_dry_run.json"
LOAD_SQL = LOADS / "2026-12-28_task135_cafes_chain.sql"
COVERAGE_SQL = ROOT / "docs" / "harvest" / "coverage_queries.sql"
WORKLIST_JSON = ROOT / "docs" / "harvest" / "2026-12_coverage_worklist.json"
WORKLIST_MD = ROOT / "docs" / "harvest" / "2026-12_coverage_worklist.md"
CODEBASE = ROOT / "factory" / "CODEBASE.md"

RULES = {"chain_name", "branch_name"}
INDEPENDENT_BEFORE = 3836  # opportunity 21's independent set on 2026-12-28 (read-only)
CAFES_BEFORE = 4648

# Real branches the rule must label (id -> chain), from the snapshot.
MUST_TAG: dict[int, str] = {
    4113: "Dunkin",  # the sampled case in the spec: "Dunkin'"
    2222: "Dunkin",
    2226: "Starbucks",
    2252: "Tim Hortons",
    2296: "Cafe Grumpy",  # "Café Grumpy": accent
    2652: "Devocion",  # "Devoción": accent
    4587: "Moge Tee",  # "Möge Tee 愿茶": umlaut plus CJK
    3576: "Maman",  # "maman": lower case
    4533: "Gong Cha",  # "GONG CHA": upper case
    2351: "Dunkin",  # "Dunkin Donuts": a labelled branch name
    2460: "Starbucks",  # "Starbucks Coffee Company": a labelled branch name
    3244: "Coffee Project",  # "Coffee Project - New York": a labelled branch name
    2453: "CoCo",  # "Coco Fresh Tea & Juice": a labelled branch name
}
EXPECTED_RULE: dict[int, str] = {4113: "chain_name", 2252: "chain_name", 2351: "branch_name"}

# Real chain-null rows that share a chain word but are other businesses. Never labelled.
MUST_NOT_TAG: dict[int, str] = {
    347: "CAFE COCO",  # Queens coffee shop; normalises to "coco" like the CoCo chain
    282: "BREAD & JOE",
    570: "CUP OF JOE",
    3877: "Java Joe",
    1156: "LICENSE TO CHILL / JOE MERCHANT'S COFFEE & PROVISIONS",
    1463: "PETITE MAMAN",
    1464: "PETITE MAMAN",
    3036: "Butch & Coco",
    2526: "The Thinkubator Café",
    2473: "Emilia by Nai x Coffee Project NY",
    2960: "Academy at Coffee Project NY",
    3000: "Joe Coffee Shop",  # review: website and address are not Joe Coffee's
}


# --- helpers ---------------------------------------------------------------------------


def _chains() -> Any:
    """The module under test, imported per test so a missing module fails each test."""
    return importlib.import_module("pipeline.matching.chains")


def _snapshot_rows() -> list[list[Any]]:
    data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    rows = data["rows"]
    assert isinstance(rows, list) and len(rows) == CAFES_BEFORE
    return rows


def _cafes(rows: list[list[Any]]) -> list[Any]:
    mod = _chains()
    return [mod.ChainCafe(id=r[0], name=r[1], chain=r[2]) for r in rows]


def _cafe(mod: Any, cafe_id: int, name: str, chain: str | None = None) -> Any:
    return mod.ChainCafe(id=cafe_id, name=name, chain=chain)


def _plan(cafes: list[Any]) -> list[Any]:
    return list(_chains().plan_chain_updates(cafes))


def _by_id(updates: list[Any]) -> dict[int, Any]:
    out = {u.cafe_id: u for u in updates}
    assert len(out) == len(updates), "a cafe is updated more than once"
    return out


_PLAN_CACHE: list[Any] = []


def _snapshot_plan() -> dict[int, Any]:
    if not _PLAN_CACHE:
        _PLAN_CACHE.extend(_plan(_cafes(_snapshot_rows())))
    return _by_id(_PLAN_CACHE)


def _dry_run() -> dict[str, Any]:
    assert DRY_RUN.exists(), f"{DRY_RUN.relative_to(ROOT)} is not committed"
    data = json.loads(DRY_RUN.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def _code(sql: str) -> str:
    return re.sub(r"--[^\n]*", "", sql)


def _chain_values(rows: list[list[Any]]) -> set[str]:
    return {r[2] for r in rows if r[2]}


def _keys(rows: list[list[Any]]) -> dict[str, set[str]]:
    """normalize_name of every chain value and of every labelled name -> chains."""
    keys: dict[str, set[str]] = defaultdict(set)
    for _, name, chain, *_ in rows:
        if chain:
            keys[normalize_name(chain)].add(chain)
            keys[normalize_name(name)].add(chain)
    return keys


# --- the pure rule (synthetic adversarial cases) ---------------------------------------

TAGGED = [
    (1, "DUNKIN'", "Dunkin"),
    (2, "DUNKIN DONUTS", "Dunkin"),
    (3, "STARBUCKS COFFEE #7745", "Starbucks"),
    (4, "BLUE BOTTLE COFFEE", "Blue Bottle"),
    (5, "JOE COFFEE COMPANY", "Joe Coffee"),
    (6, "COFFEE PROJECT NEW YORK", "Coffee Project"),
    (7, "COCO FRESH TEA & JUICE", "CoCo"),
    (8, "COCO", "CoCo"),
    (9, "GONG CHA", "Gong Cha"),
    (10, "DEVOCION", "Devocion"),
]


def _world(*extra: tuple[int, str, str | None]) -> list[Any]:
    mod = _chains()
    return [_cafe(mod, i, n, c) for i, n, c in TAGGED] + [_cafe(mod, i, n, c) for i, n, c in extra]


def test_task135_criterion_1_rule_is_pure_and_names_chain_and_rule() -> None:
    mod = _chains()
    assert mod.RULE_CHAIN_NAME == "chain_name"
    assert mod.RULE_BRANCH_NAME == "branch_name"
    world = _world((100, "Dunkin'", None), (101, "Dunkin' Donuts", None))
    before = [(c.id, c.name, c.chain) for c in world]
    got = _by_id(_plan(world))
    assert [(c.id, c.name, c.chain) for c in world] == before, "the rule changed its input"
    assert set(got) == {100, 101}
    assert (got[100].chain, got[100].rule, got[100].name) == ("Dunkin", "chain_name", "Dunkin'")
    assert (got[101].chain, got[101].rule) == ("Dunkin", "branch_name")


def test_task135_criterion_1_chain_written_is_the_stored_chain_value() -> None:
    got = _by_id(_plan(_world((100, "starbucks", None), (101, "blue bottle coffee", None))))
    assert got[100].chain == "Starbucks" and got[101].chain == "Blue Bottle"


def test_task135_criterion_1_chain_name_wins_when_both_rules_hold() -> None:
    # "DEVOCION" is both the chain value and a labelled branch name.
    got = _by_id(_plan(_world((100, "Devocion", None))))
    assert got[100].rule == "chain_name"


@pytest.mark.parametrize(
    "name",
    [
        "Dunkin'",
        "DUNKIN",
        "dUnKiN",
        "Dunkin’",  # curly apostrophe
        "Dunkin' #363522",  # store number
        "Dunkin' (Gate B33)",  # parenthesised branch detail
        "  Dunkin'  ",
        "Dunkin\u200b",  # trailing zero-width space
        "Dunkin ☕",  # emoji
    ],
)
def test_task135_criterion_1_spelling_variants_of_a_chain_are_labelled(name: str) -> None:
    got = _by_id(_plan(_world((100, name, None))))
    assert 100 in got and got[100].chain == "Dunkin", name


@pytest.mark.parametrize("name", ["Devoción", "Devocio\u0301n", "DEVOCIÓN"])
def test_task135_criterion_1_accents_and_combining_marks_fold(name: str) -> None:
    got = _by_id(_plan(_world((100, name, None))))
    assert 100 in got and got[100].chain == "Devocion", name


@pytest.mark.parametrize(
    "name",
    [
        "Independent Blue Bottle-ish",
        "Blue Bottle-ish",
        "Not Starbucks",
        "Starbucks Alternative",
        "Blue Bottles",
        "Blue",
        "Bottle",
        "Gong",  # prefix of a chain name
        "Gong Cha Cha",  # chain name plus a word
        "Dunkin Bakery",
        "Cafe Coco",  # a coffee shop, not the CoCo bubble tea chain
        "CAFE COCO",
        "Cafe Joe",  # not Joe Coffee
        "Cup of Joe",
        "Project Cafe",  # not Coffee Project
        "The Project",
        "Coco Bakery",
        "",
        "   ",
        "#12",
        "Coffee",  # every word a stop word
        "Cafe",
    ],
)
def test_task135_criterion_1_lookalike_names_are_not_labelled(name: str) -> None:
    got = _by_id(_plan(_world((100, name, None))))
    assert 100 not in got, f"{name!r} was labelled {got[100].chain!r} by {got[100].rule}"


def test_task135_criterion_1_rows_with_a_chain_are_never_changed() -> None:
    # Already labelled, even with another chain: never overwritten.
    world = _world((100, "Dunkin'", "Starbucks"), (101, "Starbucks", "Starbucks"))
    assert _plan(world) == []


def test_task135_criterion_1_blank_chain_values_are_not_chains() -> None:
    mod = _chains()
    world = [_cafe(mod, 1, "SOMEWHERE", "   "), _cafe(mod, 2, "SOMEWHERE", "")]
    world += [_cafe(mod, 3, "Somewhere", None), _cafe(mod, 4, "", None)]
    assert _plan(world) == []


def test_task135_criterion_1_a_name_claimed_by_two_chains_is_not_labelled() -> None:
    mod = _chains()
    world = [
        _cafe(mod, 1, "MAMAN", "Maman"),
        _cafe(mod, 2, "MAMAN", "Maman Bakery"),  # contradictory labels for one name
        _cafe(mod, 3, "Maman", None),
        _cafe(mod, 4, "DUNKIN'", "Dunkin"),
        _cafe(mod, 5, "Dunkin'", None),
    ]
    got = _by_id(_plan(world))
    assert 3 not in got, "a name labelled with two chains must not be guessed"
    assert 5 in got


def test_task135_criterion_1_no_new_chains_are_invented() -> None:
    # Panera and Paris Baguette are chains in the guide but not in cafes.chain.
    got = _plan(_world((100, "Panera Bread", None), (101, "Paris Baguette", None)))
    assert got == []


def test_task135_criterion_1_output_is_sorted_and_order_independent() -> None:
    world = _world((300, "Dunkin'", None), (100, "Starbucks", None), (200, "Gong Cha", None))
    a = _plan(world)
    b = _plan(list(reversed(world)))
    assert [u.cafe_id for u in a] == [100, 200, 300]
    assert a == b


def test_task135_criterion_1_chain_key_is_pure_and_stable() -> None:
    key = _chains().chain_key
    assert key("Dunkin'") == key("DUNKIN") == key("dunkin’")
    assert key("Devoción") == key("DEVOCION")
    assert key("Starbucks #49550") == key("Starbucks")
    assert key("Blue Bottle-ish") != key("Blue Bottle")
    assert isinstance(key(""), str) and isinstance(key("   "), str)
    assert key("Dunkin'") == key("Dunkin'")


def test_task135_criterion_3_applying_the_plan_then_planning_again_changes_nothing() -> None:
    mod = _chains()
    world = _world((100, "Dunkin'", None), (101, "Dunkin Donuts", None), (102, "Cafe Coco", None))
    updates = _by_id(_plan(world))
    applied = [
        _cafe(mod, c.id, c.name, updates[c.id].chain if c.id in updates else c.chain) for c in world
    ]
    assert _plan(applied) == []


# --- render_chain_sql ------------------------------------------------------------------


def test_task135_criterion_3_sql_is_guarded_update_of_chain_only() -> None:
    mod = _chains()
    updates = [
        mod.ChainUpdate(cafe_id=4113, name="Dunkin'", chain="Dunkin", rule="chain_name"),
        mod.ChainUpdate(cafe_id=2252, name="Tim Hortons", chain="Tim Hortons", rule="chain_name"),
    ]
    sql = mod.render_chain_sql(updates)
    code = _code(sql).lower()
    for word in ("delete", "insert", "truncate", "drop", "alter", "create"):
        assert not re.search(rf"\b{word}\b", code), f"the load must not {word}"
    assert re.search(r"\bupdate\s+(public\.)?cafes\b", code)
    set_clause = re.search(r"\bset\b(.*?)\bfrom\b", code, re.S)
    assert set_clause, "expected update cafes set ... from (values ...)"
    assert re.findall(r"(\w+)\s*=", set_clause.group(1)) == ["chain"], set_clause.group(1)
    assert re.search(r"\bchain\s+is\s+null\b", code), "must only touch rows whose chain is null"
    assert "4113" in sql and "2252" in sql
    assert "'Dunkin'''" in sql, "the apostrophe in Dunkin' must be escaped"


# --- the real sample (sweep) -----------------------------------------------------------


def test_task135_criterion_1_sweep_every_change_is_an_exact_chain_or_branch_name() -> None:
    """No wrong auto-accept: every update is a chain-null row whose existing normalised name
    equals a chain value or a labelled branch name of that same chain."""
    rows = _snapshot_rows()
    by_id = {r[0]: r for r in rows}
    keys = _keys(rows)
    values = _chain_values(rows)
    plan = _snapshot_plan()
    assert plan, "the rule labels nothing on the real sample"
    for cafe_id, u in plan.items():
        row = by_id[cafe_id]
        assert row[2] is None, f"{cafe_id} already had chain {row[2]!r}"
        assert u.name == row[1]
        assert u.chain in values, f"{cafe_id}: {u.chain!r} is not an existing chain"
        assert u.rule in RULES
        assert u.chain in keys.get(normalize_name(row[1]), set()), (
            f"{cafe_id} {row[1]!r} -> {u.chain!r} is not an exact normalised-name match"
        )


def test_task135_criterion_1_sweep_real_branches_are_labelled() -> None:
    plan = _snapshot_plan()
    missing = {i: c for i, c in MUST_TAG.items() if i not in plan or plan[i].chain != c}
    assert not missing, f"branches not labelled (id -> expected chain): {missing}"
    for cafe_id, rule in EXPECTED_RULE.items():
        assert plan[cafe_id].rule == rule, (cafe_id, plan[cafe_id].rule)


def test_task135_criterion_1_sweep_lookalike_real_names_are_not_labelled() -> None:
    plan = _snapshot_plan()
    wrong = {i: (n, plan[i].chain) for i, n in MUST_NOT_TAG.items() if i in plan}
    assert not wrong, f"other businesses labelled as chains: {wrong}"


def test_task135_criterion_1_sweep_size_matches_the_exact_rule() -> None:
    """682 chain-null rows match exactly on 2026-12-28; only documented skips may drop out."""
    rows = _snapshot_rows()
    keys = _keys(rows)
    exact = {r[0] for r in rows if r[2] is None and keys.get(normalize_name(r[1]))}
    assert len(exact) == 682, len(exact)
    plan = _snapshot_plan()
    dropped = exact - set(plan)
    assert dropped <= set(MUST_NOT_TAG), f"exact matches left out without a reason: {dropped}"


# --- criterion 1: the committed dry-run file ------------------------------------------


def test_task135_criterion_1_dry_run_file_lists_every_change_with_chain_and_rule() -> None:
    data = _dry_run()
    assert data.get("task_id") == 135
    assert data.get("status") in {"dry_run", "applied"}
    rows = data.get("rows")
    assert isinstance(rows, list) and rows
    for r in rows:
        assert set(r) >= {"cafe_id", "name", "chain", "rule"}, r
        assert r["rule"] in RULES, r
        assert isinstance(r["chain"], str) and r["chain"].strip(), r
    ids = [r["cafe_id"] for r in rows]
    assert ids == sorted(ids) and len(ids) == len(set(ids))


def test_task135_criterion_1_dry_run_equals_the_rule_on_the_snapshot() -> None:
    plan = _snapshot_plan()
    rows = _dry_run()["rows"]
    got = {(r["cafe_id"], r["name"], r["chain"], r["rule"]) for r in rows}
    want = {(u.cafe_id, u.name, u.chain, u.rule) for u in plan.values()}
    assert got == want, (
        f"dry run and rule differ: only in file {sorted(got - want)[:5]},"
        f" only in rule {sorted(want - got)[:5]}"
    )


def test_task135_criterion_1_dry_run_explains_every_exact_match_it_skips() -> None:
    data = _dry_run()
    rows = _snapshot_rows()
    keys = _keys(rows)
    exact = {r[0] for r in rows if r[2] is None and keys.get(normalize_name(r[1]))}
    changed = {r["cafe_id"] for r in data["rows"]}
    skipped = {s["cafe_id"]: s for s in data.get("skipped", [])}
    assert exact - changed == set(skipped), "every exact match not changed needs a skip reason"
    for s in skipped.values():
        assert isinstance(s.get("reason"), str) and len(s["reason"].strip()) > 10, s
        assert s.get("name") and s.get("chain"), s
    assert 347 in skipped, "CAFE COCO (347) is the known lookalike"


def test_task135_criterion_1_dry_run_counts_add_up() -> None:
    data = _dry_run()
    rows = data["rows"]
    counts = data.get("counts", {})
    assert counts.get("rows") == len(rows)
    assert counts.get("by_chain") == dict(Counter(r["chain"] for r in rows))
    assert counts.get("by_rule") == dict(Counter(r["rule"] for r in rows))


def test_task135_criterion_1_dry_run_counts_worklist_branches() -> None:
    """The spec: chain branches sit on the harvest worklist. The dry run says how many."""
    work = json.loads(WORKLIST_JSON.read_text(encoding="utf-8"))
    listed = {c["id"] for a in work["areas"] for c in a["uncovered_cafes"]}
    changed = {r["cafe_id"] for r in _dry_run()["rows"]}
    assert _dry_run()["counts"].get("in_worklist_json") == len(listed & changed)
    assert 4113 in listed & changed, "the spec's sampled Dunkin' is on the worklist"


def test_task135_criterion_1_committed_sql_is_the_rendered_dry_run() -> None:
    mod = _chains()
    assert LOAD_SQL.exists(), f"{LOAD_SQL.relative_to(ROOT)} is not committed"
    updates = [
        mod.ChainUpdate(cafe_id=r["cafe_id"], name=r["name"], chain=r["chain"], rule=r["rule"])
        for r in _dry_run()["rows"]
    ]
    rendered = mod.render_chain_sql(updates)
    assert _code(rendered).strip() in _code(LOAD_SQL.read_text(encoding="utf-8")), (
        "the committed SQL is not render_chain_sql(dry run rows)"
    )


def test_task135_criterion_2_load_never_deletes_and_writes_chain_only() -> None:
    sql = LOAD_SQL.read_text(encoding="utf-8")
    code = _code(sql).lower()
    for word in ("delete", "insert", "truncate", "drop", "alter", "create", "merge"):
        assert not re.search(rf"\b{word}\b", code), f"the load must not {word}"
    assert len(re.findall(r"\bupdate\b", code)) == 1, "one update statement"
    assert re.findall(r"\bset\s+(\w+)\s*=", code) == ["chain"]


def test_task135_no_new_migration() -> None:
    """Task 135 writes data only (``cafes.chain`` exists): task 205's migration stays newest,
    so the newest-migration guards of tasks 77, 78, 182, 204 and 205 hold. Task 272's
    ``*_viewer_select_policies.sql`` (grants and policies only) comes after it."""
    migrations = sorted(
        p.name
        for p in MIGRATIONS.glob("*.sql")
        # Task 275's ``*_default_privileges.sql`` (grants only) comes after it too.
        # The factory's own ``*_factory_plan_reports.sql`` (factory state only) is left out too.
        # Task 372's ``*_creator_handles_unique.sql`` (creator indexes, link function) too.
        # Task 374's ``*_creator_candidates.sql`` (the service-only candidates table) too.
        if not p.name.endswith(
            (
                "_viewer_select_policies.sql",
                "_default_privileges.sql",
                "_factory_plan_reports.sql",
                "_creator_handles_unique.sql",
                "_creator_candidates.sql",
                # Task 467: the service-only places landing, state and shadow tables.
                "_places_build_tables.sql",
                # Task 473: the service-only places_publish() function.
                "_places_publish.sql",
                # Task 511: the service-only cafe_match_holds table.
                "_cafe_match_holds.sql",
                # Task 476: the service-only places_cutover_* snapshot tables.
                "_places_cutover_snapshot.sql",
            )
        )
    )
    assert migrations[-1].endswith("_cafe_profiles_work_friendly.sql"), migrations[-1]
    assert DRY_RUN.exists(), "the dry run is committed under supabase/loads/, not migrations"


# --- criterion 4: the worklist and criteria queries ------------------------------------


def _criteria_query() -> str:
    return COVERAGE_SQL.read_text(encoding="utf-8")


def test_task135_criterion_4_independent_definition_still_reads_chain_is_null() -> None:
    """Setting chain is what moves the count: both queries keep the opportunity 21 set."""
    code = re.sub(r"\s+", " ", _code(_criteria_query()).lower())
    assert code.count("chain is null and") >= 2, "both queries must keep `chain is null`"
    assert "match_exclude is null" in code and "is_airport" in code


def test_task135_criterion_4_snapshot_independent_count_drops_by_the_dry_run() -> None:
    rows = _snapshot_rows()
    ind = {r[0] for r in rows if r[2] is None and r[3] is None and not r[4]}
    assert len(ind) == INDEPENDENT_BEFORE
    changed = {r["cafe_id"] for r in _dry_run()["rows"]}
    after = ind - changed
    assert len(after) < INDEPENDENT_BEFORE - 600, len(after)


def _verification() -> dict[str, Any]:
    data = _dry_run()
    if data.get("status") != "applied":
        pytest.skip("live run not applied yet (orchestrator, after review): manual check")
    v = data.get("verification")
    assert isinstance(v, dict), "an applied run records verification"
    return v


def test_task135_criterion_2_applied_run_leaves_no_matching_null_and_same_count() -> None:
    v = _verification()
    assert v.get("cafes_count_before") == v.get("cafes_count_after"), v
    assert v.get("remaining_matches") == 0, v  # outside the reviewed skips (347, 3000)
    assert v.get("updated") == _dry_run()["counts"]["rows"], v


def test_task135_criterion_3_applied_rerun_changed_0_rows() -> None:
    assert _verification().get("rerun_updated") == 0


def test_task135_criterion_4_applied_run_records_the_new_independent_count() -> None:
    v = _verification()
    before, after = v.get("independent_before"), v.get("independent_after")
    assert isinstance(before, int) and isinstance(after, int) and after < before, v
    crit = v.get("criteria_query_after")
    assert isinstance(crit, dict) and "c1_independent_cafes_linked" in crit, v
    docs = WORKLIST_MD.read_text(encoding="utf-8") + CODEBASE.read_text(encoding="utf-8")
    assert "135" in docs and (f"{after:,}" in docs or str(after) in docs), (
        "the new independent count is not recorded in the worklist doc or CODEBASE.md"
    )


# --- criteria 2 and 3 on a real Postgres (CI only) -------------------------------------

ENV_VAR = "TEST_DATABASE_URL"
DATABASE_URL = os.environ.get(ENV_VAR, "")
SCHEMA_MIGRATIONS = (
    "20261129001739_baseline_product_tables.sql",
    "20261202031621_cafes_match_exclude.sql",
)


@pytest.fixture()
def db() -> Iterator[Any]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t135_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        conn.execute(f"create schema {schema}")
        conn.execute(f"set search_path to {schema}")
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        with conn.cursor() as cur:
            cur.executemany(
                "insert into cafes (id, name, chain, match_exclude, match_exclude_reason,"
                " is_airport) overriding system value values (%s, %s, %s, %s, %s, %s)",
                [
                    (r[0], r[1], r[2], r[3], "snapshot" if r[3] else None, r[4])
                    for r in _snapshot_rows()
                ],
            )
        yield conn
    finally:
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


def _table(conn: Any) -> dict[int, tuple[Any, ...]]:
    return {r[0]: r[1:] for r in conn.execute("select * from cafes order by id").fetchall()}


def _rowcount(conn: Any, sql: str) -> int:
    cur = conn.execute(sql)
    return int(cur.rowcount)


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set")
def test_task135_criteria_2_3_committed_load_on_postgres(db: Any) -> None:
    before = _table(db)
    cols = [d.name for d in db.execute("select * from cafes limit 0").description][1:]
    sql = LOAD_SQL.read_text(encoding="utf-8")
    dry = {r["cafe_id"]: r["chain"] for r in _dry_run()["rows"]}

    assert _rowcount(db, sql) == len(dry)
    after = _table(db)
    assert set(after) == set(before), "rows were added or deleted"
    chain_at = cols.index("chain")
    for cafe_id, row in after.items():
        old = before[cafe_id]
        if cafe_id in dry:
            assert old[chain_at] is None and row[chain_at] == dry[cafe_id], cafe_id
        else:
            assert row[chain_at] == old[chain_at], cafe_id
        others = [v for i, v in enumerate(row) if i != chain_at]
        assert others == [v for i, v in enumerate(old) if i != chain_at], (
            f"{cafe_id}: a column other than chain changed"
        )

    # Criterion 2: the rule finds nothing left; the count is unchanged.
    mod = _chains()
    stored = [
        mod.ChainCafe(id=r[0], name=r[1], chain=r[2])
        for r in db.execute("select id, name, chain from cafes order by id").fetchall()
    ]
    assert mod.plan_chain_updates(stored) == []
    # A plain normalised-name query: what is left is exactly the reviewed skips.
    left_rows = [[c.id, c.name, c.chain] for c in stored]
    keys = _keys(left_rows)
    left = {c.id for c in stored if c.chain is None and keys.get(normalize_name(c.name))}
    assert left == {s["cafe_id"] for s in _dry_run()["skipped"]} == {347, 3000}, left
    assert db.execute("select count(*) from cafes").fetchone()[0] == CAFES_BEFORE

    # Criterion 3: a re-run changes 0 rows.
    assert _rowcount(db, sql) == 0
    assert _table(db) == after


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set")
def test_task135_criterion_3_load_skips_a_row_whose_name_changed(db: Any) -> None:
    """A row renamed since the dry run (or labelled meanwhile) is left alone."""
    db.execute("update cafes set name = 'Renamed Cafe' where id = 4113")
    db.execute("update cafes set chain = 'Starbucks' where id = 2222")
    sql = LOAD_SQL.read_text(encoding="utf-8")
    n = len(_dry_run()["rows"])
    assert _rowcount(db, sql) == n - 2
    rows = dict(db.execute("select id, chain from cafes where id in (4113, 2222)").fetchall())
    assert rows == {4113: None, 2222: "Starbucks"}
