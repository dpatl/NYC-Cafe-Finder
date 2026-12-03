"""Acceptance tests for task 41: harden load-prep before the first live load.

Criteria covered (one section each):

1. Text containing a backslash renders as an ``E'...'`` string (backslashes and quotes
   doubled) and round-trips through the test SQL-literal decoder, whatever
   ``standard_conforming_strings`` is set to.
2. A record that fails validation (NUL, NaN, lone surrogate) is refused by
   ``pipeline.places.prepare.check_candidate`` (or never becomes a candidate), while good
   records pass. Task 78 retired the prepare CLI (it refuses to run; see
   ``tests/test_task78_review_round3.py``), so this is now checked on the helper the
   refresh steps use.
3. A ``permanently_closed`` place that matches nothing produces no rows and is counted
   as ``skipped_closed``.
4. A bar whose alternates (or hierarchy) contain ``coffee_shop``/``cafe`` is linked to an
   existing cafe it matches at accept level, but never creates a new cafe.
5. "All checks exit 0" is run by the validator (ruff, mypy, pytest). Spec item 5 (the
   ``prepare.py`` loading procedure) was retired with the CLI in task 78.

Assumed interfaces (unchanged from task 26): ``build_plan`` / ``render_sql`` via
``tests.load_prep_support``, ``pipeline.places.sql.text_literal`` and
``jsonb_literal``. Everything is offline.
"""

from __future__ import annotations

import json
import math
import socket
from pathlib import Path
from typing import Any

import pytest

from tests.load_prep_support import (
    BASE_LAT,
    BASE_LON,
    M_PER_DEG_LAT,
    all_literals,
    build_plan,
    cafe,
    cand,
    key,
    render_sql,
    sql_literal_tokens,
    sql_literals,
    sql_module,
)

REPO_ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """No test here touches the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _both_modes(sql: str) -> list[str]:
    """Literals decoded with standard_conforming_strings on; asserts off decodes the same."""
    on = sql_literals(sql)
    off = sql_literals(sql, standard_conforming_strings=False)
    assert on == off, "rendered SQL depends on standard_conforming_strings"
    return on


# --- Criterion 1: backslashes render as E-strings and round-trip -------------------------


def _e_encode(value: str) -> str:
    """Independent reference encoder for the decoder self-test."""
    return "E'" + value.replace("\\", "\\\\").replace("'", "''") + "'"


@pytest.mark.parametrize(
    "value",
    ["ends with a backslash\\", "a\\b", "\\\\double", "quote ' and \\ both", "\\'", "''\\"],
)
def test_task41_criterion_1_support_decoder_round_trips_e_strings(value: str) -> None:
    sql = f"select {_e_encode(value)}, 'plain ''x''';"
    tokens = sql_literal_tokens(sql)
    assert tokens == [(True, value), (False, "plain 'x'")]
    assert sql_literals(sql, standard_conforming_strings=False) == [value, "plain 'x'"]


def test_task41_criterion_1_decoder_off_mode_rejects_trailing_backslash() -> None:
    """With the setting off, a standard literal ending in a backslash never terminates."""
    sql = "select 'abc\\';"
    assert sql_literals(sql) == ["abc\\"]
    with pytest.raises(AssertionError):
        sql_literals(sql, standard_conforming_strings=False)


@pytest.mark.parametrize("value", ["Cafe \\", "C:\\path\\", "it's \\ here", "\\'\\"])
def test_task41_criterion_1_text_literal_with_backslash_is_e_string(value: str) -> None:
    literal = sql_module().text_literal(value)
    assert literal.startswith("E'"), literal
    assert _both_modes(f"select {literal};") == [value]
    assert sql_literal_tokens(f"select {literal};") == [(True, value)]


def test_task41_criterion_1_value_ending_in_backslash_round_trips_through_render_sql() -> None:
    name = "Backslash Cafe \\"
    plan = build_plan([cand("ovt-bs\\", name, north_m=10_000, website="https://x.test/a\\")])
    statements = render_sql(plan)
    literals: list[str] = []
    for s in statements:
        literals.extend(_both_modes(s))
    assert name in literals
    assert "ovt-bs\\" in literals
    for s in statements:
        for is_e, value in sql_literal_tokens(s):
            if "\\" in value:
                assert is_e, f"backslash value rendered as a standard literal: {value!r}"


def test_task41_criterion_1_jsonb_with_backslash_round_trips() -> None:
    raw = {"id": "ovt-json", "name": 'Back\\slash "quoted" it\'s', "path": "a\\"}
    plan = build_plan([cand("ovt-json", "Json Cafe", north_m=10_000, raw=raw)])
    statements = render_sql(plan)
    decoded: list[object] = []
    for s in statements:
        for is_e, value in sql_literal_tokens(s):
            if value.startswith("{"):
                if "\\" in value:
                    assert is_e
                decoded.append(json.loads(value))
        _both_modes(s)
    assert raw in decoded


def test_task41_criterion_1_jsonb_literal_with_backslash_is_e_string() -> None:
    literal = sql_module().jsonb_literal({"k": "v\\"})
    assert literal.startswith("E'"), literal
    (value,) = _both_modes(f"select {literal};")
    assert json.loads(value) == {"k": "v\\"}


# --- Criterion 2: one bad record does not abort the run ---------------------------------


def _place(pid: str, name: str, north_m: float, **extra: Any) -> dict[str, Any]:
    record: dict[str, Any] = {
        "id": pid,
        "name": name,
        "category": "coffee_shop",
        "category_hierarchy": ["food_and_drink", "beverage_shop", "coffee_shop"],
        "confidence": 0.9,
        "operating_status": "open",
        "latitude": BASE_LAT + north_m / M_PER_DEG_LAT,
        "longitude": BASE_LON,
        "addresses": [{"freeform": None, "postcode": "10003"}],
        "phones": [],
        "websites": [],
    }
    record.update(extra)
    return record


BAD_RECORDS: dict[str, dict[str, Any]] = {
    "nul_in_name": _place("ovt-bad", "Bad\x00Cafe", 8_000),
    "nul_in_raw_only": _place("ovt-bad", "Bad Cafe", 8_000, brand={"names": {"primary": "B\x00"}}),
    "nan_in_raw": _place("ovt-bad", "Bad Cafe", 8_000, extra=math.nan),
    "lone_surrogate_in_name": _place("ovt-bad", "Bad \ud800 Cafe", 8_000),
}


def _candidate_or_none(record: dict[str, Any]) -> Any:
    from pipeline.places.overture import from_overture
    from pipeline.places.prepare import check_candidate

    candidate = from_overture(record)
    if candidate is None:
        return None
    try:
        check_candidate(candidate)
    except ValueError:
        return None
    return candidate


@pytest.mark.parametrize("case", sorted(BAD_RECORDS))
def test_task41_criterion_2_bad_record_is_refused_by_check_candidate(case: str) -> None:
    assert _candidate_or_none(BAD_RECORDS[case]) is None


def test_task41_criterion_2_good_records_pass_check_candidate() -> None:
    for pid, name, north in (
        ("ovt-good-1", "First Good Roasters", 2_000),
        ("ovt-good-2", "Second Good Coffee", 4_000),
        ("ovt-good-3", "Third Good Espresso", 6_000),
    ):
        candidate = _candidate_or_none(_place(pid, name, north))
        assert candidate is not None, pid
        assert candidate.source_id == pid


# --- Criterion 3: permanently closed places that match nothing are skipped --------------


def _all_keys(plan: Any) -> set[tuple[str, str]]:
    keys = {key(r) for r in plan.source_rows}
    keys |= {k for n in plan.new_cafes for k in n.source_keys}
    keys |= {(r.source, r.source_id) for r in plan.reviews}
    return keys


def test_task41_criterion_3_closed_unmatched_place_produces_no_rows() -> None:
    closed = cand("ovt-closed", "Gone Coffee", north_m=10_000, status="permanently_closed")
    plan = build_plan([closed], [cafe(101, "Abraco")])
    assert ("overture", "ovt-closed") not in _all_keys(plan)
    assert plan.new_cafes == ()
    assert plan.reviews == ()
    assert "ovt-closed" not in all_literals(render_sql(plan))


def test_task41_criterion_3_closed_unmatched_place_increments_skipped_closed() -> None:
    closed = [
        cand("ovt-closed-1", "Gone Coffee", north_m=10_000, status="permanently_closed"),
        cand("ovt-closed-2", "Also Gone", north_m=20_000, status="permanently_closed"),
    ]
    plan = build_plan([*closed, cand("ovt-open", "Still Open", north_m=15_000)])
    assert plan.stats.get("skipped_closed") == 2
    assert plan.stats.get("review_low_confidence", 0) == 0
    assert ("overture", "ovt-open") in _all_keys(plan)


def test_task41_criterion_3_skipped_closed_is_zero_when_nothing_is_closed() -> None:
    plan = build_plan([cand("ovt-open", "Still Open", north_m=30_000)])
    assert plan.stats.get("skipped_closed") == 0


# --- Criterion 4: bars with coffee alternates link but never create cafes ----------------


@pytest.mark.parametrize(
    ("alternates", "hierarchy"),
    [
        (("coffee_shop",), ()),
        (("cafe", "cocktail_bar"), ()),
        ((), ("eat_and_drink", "bar", "cafe")),
    ],
    ids=["alternate_coffee_shop", "alternate_cafe", "hierarchy_cafe"],
)
def test_task41_criterion_4_bar_with_coffee_role_near_same_name_cafe_is_linked(
    alternates: tuple[str, ...], hierarchy: tuple[str, ...]
) -> None:
    bar = cand(
        "ovt-book-club",
        "Book Club Bar",
        north_m=10,
        confidence=0.95,
        category="bar",
        alternates=alternates,
        hierarchy=hierarchy,
    )
    plan = build_plan([bar], [cafe(201, "Book Club Bar")])
    rows = [r for r in plan.source_rows if key(r) == ("overture", "ovt-book-club")]
    assert len(rows) == 1, plan.stats
    assert rows[0].cafe_id == 201
    assert plan.stats.get("accept") == 1
    assert plan.new_cafes == ()
    assert plan.reviews == ()


@pytest.mark.parametrize(
    ("alternates", "hierarchy"),
    [(("coffee_shop",), ()), ((), ("eat_and_drink", "bar", "cafe"))],
    ids=["alternate_coffee_shop", "hierarchy_cafe"],
)
def test_task41_criterion_4_same_bar_far_from_any_cafe_creates_no_new_cafe(
    alternates: tuple[str, ...], hierarchy: tuple[str, ...]
) -> None:
    bar = cand(
        "ovt-book-club",
        "Book Club Bar",
        north_m=10_000,
        confidence=0.95,
        category="bar",
        alternates=alternates,
        hierarchy=hierarchy,
    )
    plan = build_plan([bar], [cafe(201, "Book Club Bar")])
    assert plan.new_cafes == ()
    assert plan.stats.get("new_cafes") == 0
    assert all(r.cafe_id is None for r in plan.source_rows if key(r) == key(bar))
    for statement in render_sql(plan):
        assert "insert into cafes " not in " ".join(statement.lower().split())


def test_task41_criterion_4_bar_without_coffee_role_is_still_not_linked() -> None:
    bar = cand("ovt-plain-bar", "Book Club Bar", north_m=10, confidence=0.95, category="bar")
    plan = build_plan([bar], [cafe(201, "Book Club Bar")])
    assert ("overture", "ovt-plain-bar") not in _all_keys(plan)
    assert plan.stats.get("skipped_not_cafe_like") == 1
