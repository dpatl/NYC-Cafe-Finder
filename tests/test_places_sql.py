"""Acceptance tests for task 26: ``pipeline.places.sql.render_sql``.

Covers criteria 3 (SQL side), 5, 6, 7 and 9 plus the spec notes on idempotency
(``updated_at = now()`` in every do-update, review upserts against the nulls-not-distinct
unique, review rows after their ``cafe_sources`` row because of the foreign key) and
determinism. Plans come from ``build_plan`` (see ``tests/test_places_plan.py`` for the
assumed plan interface); assertions are on the rendered SQL text only.

Assumed interface: ``render_sql(plan, batch_size=200) -> list[str]``, one idempotent
statement per element, values as single-quoted literals (quotes doubled; ``E''``
literals are tolerated), jsonb as ``'...'::jsonb``. Invalid values (NaN, infinity, NUL
characters) raise ``ValueError`` from ``build_plan`` or ``render_sql``.
"""

from __future__ import annotations

import json
import math
import re
import socket
from typing import Any

import pytest

from tests.load_prep_support import (
    all_literals,
    build_plan,
    cafe,
    cand,
    insert_segments,
    norm,
    quoted,
    render_sql,
    update_cafes_segments,
)

MAX_STATEMENT_BYTES = 1_500_000
_ON_CONFLICT_SOURCE = re.compile(r"on conflict \(\s*source\s*,\s*source_id\s*\)")
_REVIEW_TARGET = re.compile(r"on conflict \(([^)]*)\)")


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 9: these tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _full_plan() -> Any:
    """Every kind of row: accept (with a fill), review, low-confidence review, new, twin."""
    existing = [
        cafe(101, "Abraco", north_m=0, phone="2125550100"),
        cafe(102, "Ninth Street Espresso", north_m=5000),
        cafe(103, "Linked Place", north_m=-10_000),
    ]
    candidates = [
        cand("ovt-accept", "Abraco", north_m=10, website="abraconyc.com", phone="2125550199"),
        cand("ovt-review", "Ninth Street Espresso Bar", north_m=5150),
        cand("ovt-new", "Brand New Roasters", north_m=10_000),
        cand("ovt-low", "Tiny Beans", north_m=15_000, confidence=0.5),
        cand("ovt-twin-a", "Little Wing", north_m=20_000, confidence=0.9),
        cand("ovt-twin-b", "Little Wing", north_m=20_010, confidence=0.85),
        cand("ovt-linked", "Linked Place", north_m=-10_000),
    ]
    return build_plan(candidates, existing, {("overture", "ovt-linked"): 103})


def _json_literals(sql: list[str]) -> list[Any]:
    out: list[Any] = []
    for lit in all_literals(sql):
        if lit.startswith("{"):
            try:
                out.append(json.loads(lit))
            except ValueError:
                continue
    return out


def _new_cafe_plan(name: str, raw: dict[str, object] | None = None) -> Any:
    return build_plan([cand("ovt-x", name, raw=raw)], [], {})


# Criterion 5: escaping.


def test_task26_criterion_5_quotes_are_doubled_in_name_literal() -> None:
    name = 'Joe\'s "Best" Café'
    sql = render_sql(_new_cafe_plan(name))
    joined = "\n".join(sql)
    assert "'Joe''s \"Best\" Café'" in joined
    # Every literal terminates (no stray quote) and the name decodes back exactly.
    assert name in all_literals(sql)


def test_task26_criterion_5_quotes_in_jsonb_raw_are_doubled() -> None:
    raw: dict[str, object] = {"id": "ovt-x", "name": 'Joe\'s "Best" Café', "note": "it's"}
    sql = render_sql(_new_cafe_plan("Joe's", raw=raw))
    assert "::jsonb" in "\n".join(sql)
    assert raw in _json_literals(sql)


def test_task26_criterion_5_backslashes_survive_round_trip() -> None:
    name = "C:\\Beans\\"
    raw: dict[str, object] = {"id": "ovt-x", "path": "a\\b", "name": name}
    sql = render_sql(_new_cafe_plan(name, raw=raw))
    literals = all_literals(sql)
    assert name in literals
    assert raw in _json_literals(sql)


def test_task26_criterion_5_unicode_is_preserved() -> None:
    name = "☕ Café Ñandú 🥐"
    sql = render_sql(_new_cafe_plan(name))
    assert name in all_literals(sql)


@pytest.mark.parametrize("bad", ["Nul\x00Cafe"])
def test_task26_criterion_5_nul_in_name_raises_value_error(bad: str) -> None:
    with pytest.raises(ValueError):
        render_sql(_new_cafe_plan(bad))


def test_task26_criterion_5_nul_in_raw_raises_value_error() -> None:
    with pytest.raises(ValueError):
        render_sql(_new_cafe_plan("Fine Name", raw={"id": "ovt-x", "bad": "a\x00b"}))


@pytest.mark.parametrize("value", [math.nan, math.inf, -math.inf])
def test_task26_criterion_5_non_finite_confidence_raises_value_error(value: float) -> None:
    with pytest.raises(ValueError):
        plan = build_plan([cand("ovt-nan", "Nan Cafe", confidence=value)], [], {})
        render_sql(plan)


def test_task26_criterion_5_nan_in_raw_raises_value_error() -> None:
    with pytest.raises(ValueError):
        render_sql(_new_cafe_plan("Fine Name", raw={"id": "ovt-x", "score": math.nan}))


# Criterion 6: on-conflict targets and not-exists guards, on the SQL text.


def test_task26_criterion_6_every_cafe_sources_insert_has_on_conflict_source_key() -> None:
    sql = render_sql(_full_plan())
    seen = 0
    for statement in sql:
        for table, segment in insert_segments(statement):
            if table == "cafe_sources":
                seen += 1
                assert _ON_CONFLICT_SOURCE.search(segment), segment[:300]
    assert seen >= 2


def test_task26_criterion_6_every_new_cafe_statement_has_not_exists_guard() -> None:
    plan = _full_plan()
    sql = render_sql(plan)
    cafe_statements = [s for s in sql if any(t == "cafes" for t, _ in insert_segments(s))]
    assert cafe_statements, "no statement inserts into cafes"
    for statement in cafe_statements:
        text = norm(statement)
        inserts = sum(1 for t, _ in insert_segments(statement) if t == "cafes")
        assert text.count("not exists") >= inserts
        assert "cafe_sources" in text
    for new in plan.new_cafes:
        owner = [s for s in cafe_statements if quoted(new.source_id) in s]
        assert owner, f"no new-cafe statement names its source key {new.source_id}"


def test_task26_criterion_6_cafe_sources_do_update_sets_updated_at_now() -> None:
    sql = render_sql(_full_plan())
    for statement in sql:
        for table, segment in insert_segments(statement):
            if table in ("cafe_sources", "cafes") and "do update" in segment:
                assert re.search(r"updated_at = now\(\)", segment), segment[:300]


def test_task26_spec_reviews_upsert_on_the_nulls_not_distinct_key() -> None:
    sql = render_sql(_full_plan())
    seen = 0
    for statement in sql:
        for table, segment in insert_segments(statement):
            if table != "cafe_match_reviews":
                continue
            seen += 1
            assert "on conflict" in segment
            target = _REVIEW_TARGET.search(segment)
            if target:
                cols = [c.strip() for c in target.group(1).split(",")]
                assert cols == ["source", "source_id", "candidate_cafe_id"]
    assert seen >= 1


def test_task26_spec_each_review_follows_its_cafe_sources_row() -> None:
    plan = _full_plan()
    sql = render_sql(plan)
    order: list[tuple[str, str]] = [seg for s in sql for seg in insert_segments(s)]
    for review in plan.reviews:
        lit = quoted(review.source_id).lower()
        src = [i for i, (t, seg) in enumerate(order) if t == "cafe_sources" and lit in seg]
        rev = [i for i, (t, seg) in enumerate(order) if t == "cafe_match_reviews" and lit in seg]
        assert src and rev, review.source_id
        assert min(src) < min(rev)


def test_task26_criterion_4_twin_sources_linked_in_the_new_cafe_statement() -> None:
    sql = render_sql(_full_plan())
    owners = [
        s
        for s in sql
        if any(t == "cafes" for t, _ in insert_segments(s))
        and quoted("ovt-twin-a") in s
        and quoted("ovt-twin-b") in s
    ]
    assert len(owners) >= 1
    for s in sql:
        for table, segment in insert_segments(s):
            if table == "cafe_match_reviews":
                assert "ovt-twin" not in segment


# Criterion 3 (SQL side): the cafes update fills website only, guarded by null.


def test_task26_criterion_3_update_sets_website_only_and_never_phone() -> None:
    existing = [cafe(201, "Joe Coffee Company", phone="2125550100", website=None)]
    candidates = [
        cand(
            "ovt-joe",
            "Joe Coffee Company",
            north_m=5,
            phone="2125550199",
            website="joecoffeecompany.com",
            raw={"id": "ovt-joe"},
        )
    ]
    sql = render_sql(build_plan(candidates, existing, {}))
    updates = update_cafes_segments(sql)
    assert updates, "no update cafes statement rendered"
    relevant = [u for u in updates if "'joecoffeecompany.com'" in u]
    assert relevant
    for u in updates:
        assert "phone" not in u
        assert "2125550199" not in u
    for u in relevant:
        assert re.search(r"website is null", u) or "coalesce(" in u
        assert "201" in u


def test_task26_spec_cafes_update_sets_updated_at_now() -> None:
    sql = render_sql(_full_plan())
    updates = update_cafes_segments(sql)
    assert updates
    for u in updates:
        assert re.search(r"updated_at = now\(\)", u)


# Criterion 7: batching and size limit.


def _linked_plan(count: int, blob: str = "") -> Any:
    candidates = [
        cand(
            f"ovt-{i:05d}",
            f"Cafe Number {i}",
            north_m=float(i % 50) * 400.0,
            raw={"id": f"ovt-{i:05d}", "blob": blob},
        )
        for i in range(count)
    ]
    linked: dict[tuple[str, str], int | None] = {
        ("overture", f"ovt-{i:05d}"): 10_000 + i for i in range(count)
    }
    return build_plan(candidates, [], linked)


def test_task26_criterion_7_thousand_records_make_five_plus_statements_under_limit() -> None:
    sql = render_sql(_linked_plan(1000), batch_size=200)
    assert len(sql) >= 5
    for s in sql:
        assert len(s.encode("utf-8")) < MAX_STATEMENT_BYTES
    joined = "\n".join(sql)
    for i in range(1000):
        assert quoted(f"ovt-{i:05d}") in joined


def test_task26_criterion_7_large_raw_payloads_still_split_under_limit() -> None:
    # 200 rows x ~12 KB each is ~2.4 MB: batch_size alone would exceed the limit.
    sql = render_sql(_linked_plan(400, blob="x" * 12_000), batch_size=200)
    for s in sql:
        assert len(s.encode("utf-8")) < MAX_STATEMENT_BYTES
    joined = "\n".join(sql)
    for i in range(400):
        assert quoted(f"ovt-{i:05d}") in joined


# Determinism.


def test_task26_spec_render_is_byte_identical_for_same_input() -> None:
    first = render_sql(_full_plan())
    second = render_sql(_full_plan())
    assert [s.encode("utf-8") for s in first] == [s.encode("utf-8") for s in second]
