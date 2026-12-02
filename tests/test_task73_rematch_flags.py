"""Tests for task 73: rematch after the ``match_exclude`` flags, and the flag revision.

Criteria (factory_tasks 73):

1. Rematch applied; no active mention has a ``not_a_cafe`` row as ``cafe_id`` or in
   ``match_candidates``; protected rules (``human``, ``review_document``) untouched.
2. Each borderline ``not_a_cafe`` row is decided with a reason in a manifest.
3. Each possible missed non-cafe or generic name is decided per row; flags consistent.
4. Every ``not_a_cafe`` row has a reason kind from an allowed list.

Files the implementer commits (names pinned here):

- ``supabase/loads/2026-12-02_cafes_flag_revision.sql`` and its manifest
  ``2026-12-02_cafes_flag_revision_manifest.json``: one ``decisions`` entry per named
  row (``cafe_id``, ``name``, ``group``, ``before``, ``after``, ``reason``, and
  ``reason_kind`` when ``after`` is ``not_a_cafe``), ``reason_kinds`` (``cafe_id`` and
  ``reason_kind`` for every row still ``not_a_cafe`` from task 71) and ``counts``.
- ``supabase/loads/2026-12-02_task73_rematch_mentions.sql`` and
  ``2026-12-02_task73_rematch_report.json``: the ``python -m pipeline.extract.rematch``
  output, run on the cafes export taken after the flag revision, plus a
  ``verification`` block of live counts read after applying it.

The final flag state is the task 71 manifest overlaid with this task's decisions.
Unit tests use invented cafes and mentions. No network, no database.
"""

from __future__ import annotations

import json
import re
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract.load import LEGACY_LINK_REASON, PROTECTED_RULES
from pipeline.extract.rematch import plan_rematch, read_stored, render_rematch_sql
from pipeline.matching.cafe_match import GENERIC_NAME, NOT_A_CAFE, ExistingCafe
from tests.mention_load_support import area_centroid, cafe, fixture_cafes

ROOT = Path(__file__).resolve().parent.parent
LOADS = ROOT / "supabase" / "loads"
T71_MANIFEST = LOADS / "2026-12-02_cafes_match_exclude_manifest.json"
REVISION_SQL = LOADS / "2026-12-02_cafes_flag_revision.sql"
REVISION_MANIFEST = LOADS / "2026-12-02_cafes_flag_revision_manifest.json"
REMATCH_SQL = LOADS / "2026-12-02_task73_rematch_mentions.sql"
REMATCH_REPORT = LOADS / "2026-12-02_task73_rematch_report.json"

FLAGS = {None, NOT_A_CAFE, GENERIC_NAME}

# Names as they are in cafes on 2026-12-02 (the SQL guards each update by id and name).
BORDERLINE: dict[int, str] = {
    1641: "SPYSCAPE",
    3423: "Aviator Grill At Intrepid",
    4327: "Beecher's Handmade Cheese - LaGuardia Airport",
    2000: "THE CARNEGIE CIGAR CLUB AND LOUNGE",
    3893: "D'barbaros Billiards Inc",
    475: "CIRCLE LINE LIBERTY (Sat and Sun in Fall)",
    476: "CIRCLE LINE STATEN ISLAND",
}
MISSED_NON_CAFE: dict[int, str] = {
    454: "CHEROKEE DELI",
    894: "HERITAGE DELI",
    4605: "Brooklyn Deli",
    4427: "Jassar Gourmet Deli",
    2354: "Abracadabra Magic Deli",
    979: "JASMIN LOUNGE",
    1452: "PELHAM BAY LOUNGE",
    1533: "RED BEAR LOUNGE",
    1574: "SABABA LOUNGE",
    4318: "Sir D's Lounge",
    3721: "Gem Spa",
    2263: "ReServe Inc.",
    1191: "LUCKY 88 STORE INC.",
    2352: "Crown Fried Chicken & Coffee Shop",
    2100: "TSAOCAA / BBQ CHICKEN",
    2995: "Chelsea Bagel & Pizzeria",
}
MISSED_GENERIC: dict[int, str] = {
    2282: "Office Hours",
    2551: "Office Hours",
    2879: "Canteen",
    4409: "Green Cafe",
    4511: "Green Cafe",
    4634: "Green Cafe",
    2969: "Cafe Green",
    1379: "NY COFFEE BAR",
    3564: "Fresh Kitchen",
}
GROUPS = {
    "borderline": BORDERLINE,
    "missed_non_cafe": MISSED_NON_CAFE,
    "missed_generic": MISSED_GENERIC,
}
NAMED: dict[int, str] = {**BORDERLINE, **MISSED_NON_CAFE, **MISSED_GENERIC}
SPYSCAPE = 1641
MISSED_DELIS = {454, 894, 4605, 4427, 2354}
FLAGGED_DELIS = {2909, 3327, 4072}  # already not_a_cafe after task 71

# Venue kinds a not_a_cafe row may have: kinds that can never pass the hotel, bar or
# public-space rules of docs/extraction_guide.md. Restaurants are kept because task 71
# flagged them and the guide's sentence names only the hotel, bar and public-space rules.
ALLOWED_REASON_KINDS = frozenset(
    {
        "office",  # corporate office, staff kitchen or cafeteria, catering contractor
        "retail_shop",  # clothing, housewares, pharmacy, florist, watch or cheese shop
        "fast_food",
        "restaurant",
        "gas_station",
        "members_club",  # sports, social or card club
        "grocery_deli",
        "personal_service",  # salon, yoga studio, play space
        "wholesale",  # importer, caterer
        "not_a_venue",  # neighbourhood or street name, placeholder, TV series
        "other_non_food",
    }
)
FORBIDDEN_REASON_KINDS = frozenset(
    {"hotel", "bar", "museum", "food_hall", "food_court", "public_space", "atrium", "pier"}
)


def _load(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    assert isinstance(data, dict), path
    return data


def _no_delete(sql: str) -> None:
    code = re.sub(r"--[^\n]*", "", sql).lower()
    assert not re.search(r"\bdelete\b", code)
    assert not re.search(r"\binsert\b", code)


def _decisions() -> list[dict[str, Any]]:
    decisions = _load(REVISION_MANIFEST)["decisions"]
    assert isinstance(decisions, list)
    return decisions


def _t71_flags() -> dict[int, str]:
    return {r["cafe_id"]: r["match_exclude"] for r in _load(T71_MANIFEST)["rows"]}


def _final_flags() -> dict[int, str]:
    """Task 71's flags overlaid with this task's decisions (null rows dropped)."""
    flags: dict[int, str | None] = dict(_t71_flags())
    for d in _decisions():
        flags[d["cafe_id"]] = d["after"]
    return {i: f for i, f in flags.items() if f is not None}


def _final(kind: str) -> set[int]:
    return {i for i, f in _final_flags().items() if f == kind}


def _reason_kinds() -> dict[int, str]:
    """Every ``reason_kind`` the flag manifests give, later manifests winning."""
    kinds: dict[int, str] = {}
    for r in _load(T71_MANIFEST)["rows"]:
        if "reason_kind" in r:
            kinds[r["cafe_id"]] = r["reason_kind"]
    manifest = _load(REVISION_MANIFEST)
    for r in manifest.get("reason_kinds", []):
        kinds[r["cafe_id"]] = r["reason_kind"]
    for d in manifest["decisions"]:
        if "reason_kind" in d:
            kinds[d["cafe_id"]] = d["reason_kind"]
    return kinds


# --- unit: the rematch with flagged cafes ---------------------------------------------

WORK_ID = 7301
SHOP_ID = 7302


def _cafes(work_flag: str | None, shop_flag: str | None = None) -> list[ExistingCafe]:
    wburg = area_centroid("Williamsburg")
    return [
        *fixture_cafes(),
        replace(cafe(WORK_ID, "WORK CAFE", wburg, "85 N 6th St"), match_exclude=work_flag),
        replace(cafe(SHOP_ID, "Coffee Shop", wburg, "90 N 6th St"), match_exclude=shop_flag),
    ]


def _stored(
    id_: int,
    *,
    cafe_id: int | None,
    rule: str,
    needs_review: bool,
    candidates: list[dict[str, object]],
    name: str = "Work Cafe",
) -> dict[str, object]:
    return {
        "id": id_,
        "raw_name": name,
        "location_hint": "Williamsburg",
        "cafe_id": cafe_id,
        "needs_review": needs_review,
        "match_score": 100.0,
        "match_reasons": {
            "rule": rule,
            "name_score": 100.0,
            "hint": {
                "location_hint": "Williamsburg",
                "borough": None,
                "address_hint": "85 N 6th St",
            },
        },
        "match_candidates": candidates,
    }


def _plan(rows: list[dict[str, object]], cafes: list[ExistingCafe]) -> Any:
    return plan_rematch(read_stored(rows), cafes)


def _new(plan: Any, id_: int) -> Any:
    for c in plan.changes:
        if c.id == id_:
            return c.new
    return None


def _ids(candidates: list[object]) -> list[object]:
    return [c.get("cafe_id") for c in candidates if isinstance(c, dict)]


def test_task73_rematch_drops_a_not_a_cafe_link_and_candidate() -> None:
    row = _stored(
        1,
        cafe_id=WORK_ID,
        rule="auto_address",
        needs_review=False,
        candidates=[{"cafe_id": WORK_ID, "name": "WORK CAFE", "name_score": 100.0}],
    )
    new = _new(_plan([row], _cafes(NOT_A_CAFE)), 1)
    assert new is not None, "a stale link to a not_a_cafe row must change"
    assert new.cafe_id != WORK_ID
    assert WORK_ID not in _ids(new.match_candidates)


def test_task73_rematch_drops_a_legacy_link_candidate_to_a_not_a_cafe_row() -> None:
    """Criterion 1 says no active mention lists a not_a_cafe row in match_candidates; a
    stored ``legacy_link`` entry for one is no exception."""
    row = _stored(
        2,
        cafe_id=None,
        rule="review_no_hint",
        needs_review=True,
        candidates=[{"cafe_id": WORK_ID, "reason": LEGACY_LINK_REASON}],
    )
    plan = _plan([row], _cafes(NOT_A_CAFE))
    new = _new(plan, 2)
    assert new is not None, "the legacy_link candidate to a not_a_cafe row was kept"
    assert WORK_ID not in _ids(new.match_candidates)


def test_task73_rematch_keeps_a_legacy_link_candidate_to_a_cafe() -> None:
    row = _stored(
        3,
        cafe_id=None,
        rule="review_no_hint",
        needs_review=True,
        candidates=[{"cafe_id": WORK_ID, "reason": LEGACY_LINK_REASON}],
    )
    plan = _plan([row], _cafes(None))
    new = _new(plan, 3)
    after = row["match_candidates"] if new is None else new.match_candidates
    assert isinstance(after, list)
    assert {"cafe_id": WORK_ID, "reason": LEGACY_LINK_REASON} in after


def test_task73_rematch_never_auto_links_a_generic_name_row() -> None:
    row = _stored(
        4,
        cafe_id=WORK_ID,
        rule="auto_address",
        needs_review=False,
        candidates=[{"cafe_id": WORK_ID, "name": "WORK CAFE", "name_score": 100.0}],
    )
    new = _new(_plan([row], _cafes(GENERIC_NAME)), 4)
    assert new is not None, "an auto link to a generic_name row must change"
    assert new.needs_review
    assert new.rule == "review_flagged_generic"


@pytest.mark.parametrize("rule", sorted(PROTECTED_RULES))
def test_task73_rematch_leaves_protected_rules_untouched(rule: str) -> None:
    row = _stored(
        5,
        cafe_id=WORK_ID,
        rule=rule,
        needs_review=False,
        candidates=[{"cafe_id": WORK_ID, "name": "WORK CAFE", "name_score": 100.0}],
    )
    other = _stored(
        6,
        cafe_id=WORK_ID,
        rule="auto_address",
        needs_review=False,
        candidates=[{"cafe_id": WORK_ID, "name": "WORK CAFE", "name_score": 100.0}],
    )
    plan = _plan([row, other], _cafes(NOT_A_CAFE))
    assert 5 not in [c.id for c in plan.changes]
    assert 6 in [c.id for c in plan.changes]
    sql = "\n".join(render_rematch_sql(plan.changes))
    assert not re.search(r"^\s+\(5, ", sql, re.M)
    assert f"m.match_reasons->>'rule' is distinct from '{rule}'" in sql


# --- the flag revision manifest ---------------------------------------------------


def test_task73_revision_manifest_decides_each_named_row_once() -> None:
    decisions = _decisions()
    ids = [d["cafe_id"] for d in decisions]
    assert len(ids) == len(set(ids)), "a row is decided twice"
    missing = sorted(set(NAMED) - set(ids))
    assert not missing, f"undecided rows: {missing}"


def test_task73_each_decision_has_group_names_flags_and_a_reason() -> None:
    t71 = _t71_flags()
    for d in _decisions():
        i = d["cafe_id"]
        if i not in NAMED:
            assert d.get("reason", "").strip(), d
            continue
        group = next(g for g, rows in GROUPS.items() if i in rows)
        assert d["group"] == group, d
        assert d["name"] == NAMED[i], d
        assert d["before"] == t71.get(i), d
        assert d["after"] in FLAGS, d
        assert isinstance(d["reason"], str) and len(d["reason"].strip()) >= 10, d


def test_task73_borderline_rows_are_not_a_cafe_or_unflagged() -> None:
    for d in _decisions():
        if d["cafe_id"] in BORDERLINE:
            assert d["before"] == NOT_A_CAFE, d
            assert d["after"] in {None, NOT_A_CAFE}, d


def test_task73_missed_generic_names_are_generic_or_unflagged() -> None:
    for d in _decisions():
        if d["cafe_id"] in MISSED_GENERIC:
            assert d["after"] in {None, GENERIC_NAME}, d


def test_task73_spyscape_ends_unflagged_because_the_guide_sentence_wins() -> None:
    (spy,) = [d for d in _decisions() if d["cafe_id"] == SPYSCAPE]
    assert spy["after"] is None, spy
    assert SPYSCAPE not in _final_flags()


def test_task73_deli_flags_are_consistent() -> None:
    kinds = _reason_kinds()
    final = _final(NOT_A_CAFE)
    for i in (MISSED_DELIS | FLAGGED_DELIS) & final:
        assert kinds.get(i) == "grocery_deli", (i, kinds.get(i))
    reversed_ = FLAGGED_DELIS - final
    decided = {d["cafe_id"] for d in _decisions()}
    assert reversed_ <= decided, f"deli flags cleared without a decision: {reversed_}"


def test_task73_revision_counts_match_the_final_state() -> None:
    counts = _load(REVISION_MANIFEST)["counts"]
    assert counts["not_a_cafe"] == len(_final(NOT_A_CAFE))
    assert counts["generic_name"] == len(_final(GENERIC_NAME))
    changed = [d for d in _decisions() if d["after"] != d["before"]]
    assert counts["changed"] == len(changed)


# --- the flag revision SQL --------------------------------------------------------


def _revision_sql_rows() -> list[tuple[int, str]]:
    sql = REVISION_SQL.read_text(encoding="utf-8")
    code = re.sub(r"--[^\n]*", "", sql)
    return [
        (int(i), name.replace("''", "'"))
        for i, name in re.findall(r"^\s+\((\d+), '((?:[^']|'')*)'", code, re.M)
    ]


def test_task73_revision_sql_is_rerunnable_and_never_deletes() -> None:
    sql = REVISION_SQL.read_text(encoding="utf-8")
    _no_delete(sql)
    assert re.search(r"update\s+cafes\b", sql, re.I)
    assert "c.name = " in sql, "each update is guarded by the row's name"
    assert "is distinct from" in sql or "is not null" in sql


def test_task73_revision_sql_writes_exactly_the_changed_decisions() -> None:
    rows = _revision_sql_rows()
    assert len(rows) == len(set(rows)), "a row appears twice in the SQL"
    changed = {(d["cafe_id"], d["name"]) for d in _decisions() if d["after"] != d["before"]}
    assert set(rows) == changed


def test_task73_revision_sql_unflags_spyscape() -> None:
    sql = re.sub(r"--[^\n]*", "", REVISION_SQL.read_text(encoding="utf-8"))
    assert (SPYSCAPE, "SPYSCAPE") in _revision_sql_rows()
    assert re.search(r"match_exclude\s*=\s*null", sql, re.I)


# --- criterion 4: allowed reason kinds ------------------------------------------------


def test_task73_allowed_list_excludes_rule_admissible_venue_kinds() -> None:
    assert not ALLOWED_REASON_KINDS & FORBIDDEN_REASON_KINDS
    for word in ("hotel", "bar", "museum", "hall", "court", "public", "atrium", "pier", "plaza"):
        assert not any(word in k.split("_") for k in ALLOWED_REASON_KINDS), word


def test_task73_every_not_a_cafe_row_has_an_allowed_reason_kind() -> None:
    kinds = _reason_kinds()
    final = _final(NOT_A_CAFE)
    assert final, "no not_a_cafe rows in the combined manifests"
    missing = sorted(final - kinds.keys())
    assert not missing, f"not_a_cafe rows without a reason_kind: {missing}"
    bad = {i: kinds[i] for i in final if kinds[i] not in ALLOWED_REASON_KINDS}
    assert not bad, f"reason_kind outside the allowed list: {bad}"


def test_task73_reason_kinds_cover_only_current_not_a_cafe_rows() -> None:
    final = _final(NOT_A_CAFE)
    listed = {r["cafe_id"] for r in _load(REVISION_MANIFEST).get("reason_kinds", [])}
    stale = sorted(listed - final)
    assert not stale, f"reason_kinds lists rows that are not not_a_cafe: {stale}"


# --- the rematch SQL and report ---------------------------------------------------

_VALUE_ROW = re.compile(
    r"^\s+\((\d+), (null|\d+)::bigint, [^,]+::real, '((?:[^']|'')*)'::jsonb, "
    r"'((?:[^']|'')*)'::jsonb, (true|false)\)",
    re.M,
)


def _rematch_rows() -> list[tuple[int, int | None, dict[str, Any], list[Any], bool]]:
    sql = REMATCH_SQL.read_text(encoding="utf-8")
    return [
        (
            int(i),
            None if cid == "null" else int(cid),
            json.loads(reasons.replace("''", "'")),
            json.loads(cands.replace("''", "'")),
            nr == "true",
        )
        for i, cid, reasons, cands, nr in _VALUE_ROW.findall(sql)
    ]


def test_task73_rematch_sql_is_guarded_and_never_deletes() -> None:
    sql = REMATCH_SQL.read_text(encoding="utf-8")
    _no_delete(sql)
    statements = [s for s in sql.split("\n\n") if "update cafe_mentions" in s]
    for s in statements:
        assert "m.superseded_at is null" in s
        for rule in sorted(PROTECTED_RULES):
            assert f"m.match_reasons->>'rule' is distinct from '{rule}'" in s, rule
        assert "is distinct from\n" in s


def test_task73_rematch_sql_never_links_or_lists_a_not_a_cafe_row() -> None:
    not_a_cafe = _final(NOT_A_CAFE)
    generic = _final(GENERIC_NAME)
    for id_, cafe_id, reasons, candidates, needs_review in _rematch_rows():
        assert cafe_id not in not_a_cafe, (id_, cafe_id)
        listed = {int(c["cafe_id"]) for c in candidates if isinstance(c, dict) and c.get("cafe_id")}
        assert not listed & not_a_cafe, (id_, sorted(listed & not_a_cafe))
        assert reasons.get("rule") not in PROTECTED_RULES, id_
        if cafe_id in generic:
            assert needs_review, (id_, cafe_id)


def test_task73_rematch_report_agrees_with_its_sql() -> None:
    report = _load(REMATCH_REPORT)
    for key in ("considered", "skipped_human_reviewed", "skipped_review_document", "changed"):
        assert isinstance(report[key], int), key
    changes = report["changes"]
    assert report["changed"] == len(changes)
    assert sorted(int(c["id"]) for c in changes) == sorted(r[0] for r in _rematch_rows())
    not_a_cafe = _final(NOT_A_CAFE)
    for c in changes:
        assert c["new"]["cafe_id"] not in not_a_cafe, c["id"]
        assert c["old"]["rule"] not in PROTECTED_RULES, c["id"]
        assert c["new"]["rule"] not in PROTECTED_RULES, c["id"]


def test_task73_rematch_ran_on_the_revised_flags() -> None:
    report = _load(REMATCH_REPORT)
    assert report["flag_manifest"] == "supabase/loads/2026-12-02_cafes_flag_revision_manifest.json"


def test_task73_rematch_report_verifies_the_live_state() -> None:
    verification = _load(REMATCH_REPORT)["verification"]
    for key in (
        "active_not_a_cafe_cafe_id",
        "active_not_a_cafe_candidates",
        "active_generic_name_auto_linked",
        "protected_rows_changed",
        "rerun_changed",
    ):
        assert verification[key] == 0, (key, verification.get(key))
