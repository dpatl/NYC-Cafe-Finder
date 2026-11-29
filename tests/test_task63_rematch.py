"""Task 63: ``pipeline.extract.rematch`` re-matches stored mentions under the current
matcher.

Criterion 1: a re-match writes what the loader would write today, and a second pass
over the result finds 0 differences. Criterion 3: human-reviewed rows are never
touched, nothing is deleted, and the before/after counts are reported. The SQL is
also executed on a real Postgres when ``TEST_DATABASE_URL`` is set (as task 54).
"""

from __future__ import annotations

import importlib
import json
import os
import uuid
from collections.abc import Iterator
from dataclasses import asdict, replace
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract.load import build_mention_rows
from pipeline.extract.mentions import ValidationReport, ValidMention
from pipeline.extract.rematch import (
    EXIT_OK,
    EXIT_USAGE,
    MatchFields,
    StoredMention,
    build_report,
    differing_fields,
    main,
    plan_rematch,
    read_cafe_export,
    read_stored,
    render_rematch_sql,
)
from tests.mention_load_support import ABRACO_ID, fixture_cafes

URL = "https://example.com/doc"


def _valid(name: str, hint: str | None, borough: str | None = None) -> ValidMention:
    return ValidMention(
        document_url=URL,
        cafe_name=name,
        location_hint=hint,
        borough=borough,
        address_hint=None,
        sentiment="positive",
        attributes={"wifi": {"value": "good", "evidence": "great wifi"}},
    )


def _loaded(name: str, hint: str | None, borough: str | None = None) -> MatchFields:
    """The match fields ``build_mention_rows`` writes for one mention today."""
    report = ValidationReport(valid_mentions=[_valid(name, hint, borough)])
    (row,) = build_mention_rows(report, {URL: (1, "great wifi")}, fixture_cafes())
    return MatchFields(
        row.cafe_id,
        row.match_score,
        row.match_reasons,
        list(row.match_candidates),
        row.needs_review,
    )


def _export(
    id_: int,
    name: str,
    hint: str | None,
    fields: MatchFields,
    borough: str | None = None,
) -> dict[str, object]:
    reasons = dict(fields.match_reasons)
    reasons.setdefault("hint", {"location_hint": hint, "borough": borough, "address_hint": None})
    return {
        "id": id_,
        "raw_name": name,
        "location_hint": hint,
        "cafe_id": fields.cafe_id,
        "needs_review": fields.needs_review,
        "match_score": fields.match_score,
        "match_reasons": reasons,
        "match_candidates": fields.match_candidates,
    }


def _stale(name: str, hint: str | None) -> dict[str, object]:
    """A row written by an older matcher: wrong cafe, old rule, no candidates."""
    return _export(
        1,
        name,
        hint,
        MatchFields(
            cafe_id=999,
            match_score=55.0,
            match_reasons={
                "rule": "old_rule",
                "hint": {"location_hint": hint, "borough": None, "address_hint": None},
            },
            match_candidates=[],
            needs_review=True,
        ),
    )


def _stored(*rows: dict[str, object]) -> list[StoredMention]:
    return read_stored(json.loads(json.dumps(list(rows))))


def test_task63_criterion_1_rematch_writes_what_the_loader_writes_today() -> None:
    fresh = _loaded("Abraco", "East Village")
    assert fresh.cafe_id == ABRACO_ID and not fresh.needs_review
    plan = plan_rematch(_stored(_stale("Abraco", "East Village")), fixture_cafes())
    (change,) = plan.changes
    assert change.new == fresh
    assert change.transition == "old_rule -> name_in_neighborhood"
    assert set(change.fields) == {
        "cafe_id",
        "match_score",
        "match_reasons",
        "match_candidates",
        "needs_review",
    }


def test_task63_criterion_1_second_pass_over_the_result_finds_no_differences() -> None:
    first = plan_rematch(
        _stored(
            _stale("Abraco", "East Village"), {**_stale("Joe Coffee", "West Village"), "id": 2}
        ),
        fixture_cafes(),
    )
    assert len(first.changes) == 2
    applied = [
        _export(c.id, name, hint, c.new)
        for c, (name, hint) in zip(
            first.changes, [("Abraco", "East Village"), ("Joe Coffee", "West Village")], strict=True
        )
    ]
    again = plan_rematch(_stored(*applied), fixture_cafes())
    assert again.changes == []
    assert render_rematch_sql(again.changes) == []


def test_task63_current_rows_are_not_changed() -> None:
    row = _export(5, "Joe Coffee", "West Village", _loaded("Joe Coffee", "West Village"))
    plan = plan_rematch(_stored(row), fixture_cafes())
    assert plan.considered == 1 and plan.changes == []


def test_task63_match_score_compares_as_postgres_real() -> None:
    fields = _loaded("Abraco", "East Village")
    stored = replace(fields, match_score=66.66999816894531)  # 66.67 read back from real
    assert differing_fields(stored, replace(fields, match_score=66.67)) == ()
    assert differing_fields(stored, replace(fields, match_score=66.68)) == ("match_score",)


def test_task63_body_reasons_are_kept_and_keep_needs_review() -> None:
    fresh = _loaded("Abraco", "East Village")
    row = _stale("Abraco", "East Village")
    reasons = row["match_reasons"]
    assert isinstance(reasons, dict)
    reasons["negation_nearby"] = ["wifi"]
    reasons["weak_venue_line"] = ["name_only"]
    (change,) = plan_rematch(_stored(row), fixture_cafes()).changes
    assert change.new.cafe_id == ABRACO_ID
    assert change.new.needs_review is True
    assert change.new.match_reasons["negation_nearby"] == ["wifi"]
    assert change.new.match_reasons["weak_venue_line"] == ["name_only"]
    assert change.new.match_reasons["rule"] == fresh.match_reasons["rule"]


def test_task63_legacy_link_candidates_stay_first() -> None:
    legacy = {"cafe_id": ABRACO_ID, "reason": "legacy_link"}
    other = {"cafe_id": 777, "reason": "legacy_link"}
    row = _stale("Abraco", "East Village")
    row["match_candidates"] = [{"cafe_id": 5, "name": "x"}, legacy, other]
    (change,) = plan_rematch(_stored(row), fixture_cafes()).changes
    fresh = _loaded("Abraco", "East Village").match_candidates
    assert change.new.match_candidates[:2] == [legacy, other]
    # The fresh entry for the cafe a legacy entry already names is left out.
    assert change.new.match_candidates[2:] == [
        c for c in fresh if isinstance(c, dict) and c["cafe_id"] != ABRACO_ID
    ]


def test_task63_criterion_3_human_reviewed_rows_are_skipped() -> None:
    row = _stale("Abraco", "East Village")
    reasons = row["match_reasons"]
    assert isinstance(reasons, dict)
    reasons["rule"] = "human"
    plan = plan_rematch(_stored(row), fixture_cafes())
    assert plan.skipped_human == 1 and plan.considered == 0 and plan.changes == []
    assert plan.before == plan.after


def test_task63_criterion_3_report_counts_before_and_after_without_names() -> None:
    plan = plan_rematch(_stored(_stale("Abraco", "East Village")), fixture_cafes())
    report = build_report(plan)
    assert report["before"] == {"rows": 1, "linked": 1, "needs_review": 1, "auto_matched": 0}
    assert report["after"] == {"rows": 1, "linked": 1, "needs_review": 0, "auto_matched": 1}
    assert report["transitions"] == {"old_rule -> name_in_neighborhood": 1}
    assert [{k: v for k, v in c.items() if k != "values"} for c in _changes(report)] == [
        {
            "id": 1,
            "old": {"cafe_id": 999, "rule": "old_rule", "needs_review": True},
            "new": {"cafe_id": ABRACO_ID, "rule": "name_in_neighborhood", "needs_review": False},
            "fields": [
                "cafe_id",
                "match_score",
                "match_reasons",
                "match_candidates",
                "needs_review",
            ],
        }
    ]
    assert "Abra" not in json.dumps(report)


def _changes(report: dict[str, object]) -> list[dict[str, Any]]:
    changes = report["changes"]
    assert isinstance(changes, list)
    return changes


def test_task63_report_holds_old_and_new_values_of_every_changed_field() -> None:
    """A change outside cafe_id, rule and needs_review (score and candidates only) is
    still visible in the report, with the values stored before the update."""
    fresh = _loaded("Abraco", "East Village")
    stale = replace(
        fresh,
        match_score=55.0,
        match_reasons={**fresh.match_reasons, "name_score": 55.0},
        match_candidates=[{"cafe_id": 555, "name": "Other", "name_score": 81.0}],
    )
    row = _export(7, "Abraco", "East Village", stale)
    (entry,) = _changes(build_report(plan_rematch(_stored(row), fixture_cafes())))
    assert entry["old"] == entry["new"]  # cafe_id, rule and needs_review did not move
    assert entry["fields"] == ["match_score", "match_reasons", "match_candidates"]
    values = entry["values"]
    assert values["match_score"] == {"old": 55.0, "new": fresh.match_score}
    assert values["match_reasons"] == {
        "name_score": {"old": 55.0, "new": fresh.match_reasons["name_score"]}
    }
    assert values["match_candidates"]["old"] == [{"cafe_id": 555, "name_score": 81.0}]
    assert [c["cafe_id"] for c in values["match_candidates"]["new"]] == [
        c["cafe_id"] for c in fresh.match_candidates if isinstance(c, dict)
    ]
    assert "Other" not in json.dumps(values)


def test_task63_report_values_cover_cafe_id_and_needs_review() -> None:
    (entry,) = _changes(
        build_report(plan_rematch(_stored(_stale("Abraco", "East Village")), fixture_cafes()))
    )
    assert entry["values"]["cafe_id"] == {"old": 999, "new": ABRACO_ID}
    assert entry["values"]["needs_review"] == {"old": True, "new": False}
    assert entry["values"]["match_reasons"]["rule"] == {
        "old": "old_rule",
        "new": "name_in_neighborhood",
    }


def test_task63_sql_guards_and_batches() -> None:
    rows = [{**_stale("Abraco", "East Village"), "id": i} for i in (3, 1, 2)]
    plan = plan_rematch(_stored(*rows), fixture_cafes())
    statements = render_rematch_sql(plan.changes, rows_per_statement=2)
    assert len(statements) == 2
    assert statements[0].index("(1, ") < statements[0].index("(2, ")
    for sql in statements:
        assert sql.startswith("with v (") and sql.rstrip().endswith(";")
        assert "update cafe_mentions m" in sql
        assert "m.superseded_at is null" in sql
        assert "m.match_reasons->>'rule' is distinct from 'human'" in sql
        assert "is distinct from\n" in sql
        assert "delete" not in sql.lower() and "insert" not in sql.lower()
    with pytest.raises(ValueError):
        render_rematch_sql(plan.changes, rows_per_statement=0)


def test_task63_cafes_array_export_reads_like_objects() -> None:
    cafes = fixture_cafes()
    arrays = [[c.id, c.name, c.address, c.latitude, c.longitude, c.borough] for c in cafes]
    assert read_cafe_export(arrays) == [replace(c, phone=None, website=None) for c in cafes]


def test_task63_cli_writes_sql_and_report(tmp_path: Path, capsys: Any) -> None:
    mentions = tmp_path / "mentions.json"
    cafes = tmp_path / "cafes.json"
    mentions.write_text(json.dumps([_stale("Abraco", "East Village")]), encoding="utf-8")
    cafes.write_text(json.dumps([asdict(c) for c in fixture_cafes()]), encoding="utf-8")
    args = ["--mentions", str(mentions), "--cafes", str(cafes)]
    out = ["--sql", str(tmp_path / "r.sql"), "--report", str(tmp_path / "r.json")]
    assert main([*args, *out]) == EXIT_OK
    summary = json.loads(capsys.readouterr().out)
    assert summary["changed"] == 1 and summary["statements"] == 1
    assert (tmp_path / "r.sql").read_text(encoding="utf-8").count("update cafe_mentions") == 1
    assert json.loads((tmp_path / "r.json").read_text(encoding="utf-8"))["considered"] == 1


def test_task63_cli_rejects_bad_inputs(tmp_path: Path) -> None:
    cafes = tmp_path / "cafes.json"
    cafes.write_text("[]", encoding="utf-8")
    out = ["--sql", str(tmp_path / "r.sql"), "--report", str(tmp_path / "r.json")]
    missing = ["--mentions", str(tmp_path / "nope.json"), "--cafes", str(cafes)]
    assert main([*missing, *out]) == EXIT_USAGE
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps([{"id": 1}]), encoding="utf-8")
    assert main(["--mentions", str(bad), "--cafes", str(cafes), *out]) == EXIT_USAGE
    assert not (tmp_path / "r.sql").exists()


# --- the SQL executed on Postgres -----------------------------------------------------

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "supabase" / "migrations"
SCHEMA_MIGRATIONS = (
    "20261129001739_baseline_product_tables.sql",
    "20261129002723_qualitative_harvest_schema.sql",
)
DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")


@pytest.fixture()
def db() -> Iterator[Any]:
    """An autocommit connection whose search_path is a fresh migrated schema."""
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t63_{uuid.uuid4().hex[:12]}"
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


def _seed(db: Any, rows: list[dict[str, object]], superseded: frozenset[int]) -> None:
    for i in sorted({c.id for c in fixture_cafes()} | {999}):
        db.execute("insert into cafes (id, name) overriding system value values (%s, 'x')", (i,))
    db.execute(
        "insert into documents (id, source_type, url, body) overriding system value"
        " values (1, 'reddit', 'https://example.com/t63', 'body')"
    )
    for row in rows:
        db.execute(
            "insert into cafe_mentions (id, document_id, cafe_id, raw_name, location_hint,"
            " mention_key, match_score, match_reasons, match_candidates, needs_review,"
            " superseded_at) overriding system value"
            " values (%s, 1, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s,"
            " case when %s then now() end)",
            (
                row["id"],
                row["cafe_id"],
                row["raw_name"],
                row["location_hint"],
                f"k{row['id']}",
                row["match_score"],
                json.dumps(row["match_reasons"]),
                json.dumps(row["match_candidates"]),
                row["needs_review"],
                row["id"] in superseded,
            ),
        )


def _export_db(db: Any) -> list[dict[str, object]]:
    rows = db.execute(
        "select json_build_object('id', id, 'raw_name', raw_name,"
        " 'location_hint', location_hint, 'cafe_id', cafe_id, 'needs_review', needs_review,"
        " 'match_score', match_score, 'match_reasons', match_reasons,"
        " 'match_candidates', match_candidates)"
        " from cafe_mentions where superseded_at is null order by id"
    ).fetchall()
    return [r[0] for r in rows]


def _with_rule(row: dict[str, object], rule: str) -> dict[str, object]:
    reasons = row["match_reasons"]
    assert isinstance(reasons, dict)
    return {**row, "match_reasons": {**reasons, "rule": rule}}


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_task63_sql_on_postgres_updates_once_and_spares_human_and_superseded(db: Any) -> None:
    human = _with_rule({**_stale("Abraco", "East Village"), "id": 2}, "human")
    rows = [_stale("Abraco", "East Village"), human, {**_stale("Abraco", "East Village"), "id": 3}]
    _seed(db, rows, superseded=frozenset({3}))
    before = db.execute(
        "select id, cafe_id, match_reasons from cafe_mentions order by id"
    ).fetchall()
    # Plan as if every row were active and none human, so the SQL guards are what is tested.
    unguarded = [_with_rule(r, "old_rule") for r in rows]
    statements = render_rematch_sql(plan_rematch(_stored(*unguarded), fixture_cafes()).changes)
    counts = [db.execute(s).rowcount for s in statements]
    assert sum(counts) == 1
    after = db.execute(
        "select id, cafe_id, match_reasons from cafe_mentions order by id"
    ).fetchall()
    assert len(after) == 3
    assert after[0][1] == ABRACO_ID and after[0][2]["rule"] == "name_in_neighborhood"
    assert after[1:] == before[1:]
    assert sum(db.execute(s).rowcount for s in statements) == 0
    # A re-match of the stored result finds nothing left to change.
    assert plan_rematch(read_stored(_export_db(db)), fixture_cafes()).changes == []
