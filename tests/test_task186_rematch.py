"""Task 186, criterion 3: re-matching the task 132 mentions with the new areas.

Criterion 3: a read-only rematch dry run of the task 132 mentions (and all active
mentions) reports how many rows change rule, cafe_id or needs_review, every newly
auto-linked row hand-checked in the PR. The rematch SQL is committed under
``supabase/loads/`` with each row guarded by its current values and the previous values
recorded so it can be reverted; it is applied live only for hand-checked rows, and a
re-run updates 0 rows.

The live rematch is applied by the orchestrator, not here. These tests run
``pipeline.extract.rematch`` offline on ``tests/fixtures/task186_area_mentions.json``
(the 36 live active mentions whose hints name a task 186 area, 23 of them from task
132's five Reddit threads; ids, raw names, hints and stored match fields only) against
the committed whole-table cafes snapshot ``tests/fixtures/match_labels/cafes_snapshot.json``
(2026-12-08; every candidate id of the fixture is in it). The SQL is executed on a real
Postgres when ``TEST_DATABASE_URL`` is set (as tasks 54 and 63), never on Supabase.

Interfaces the implementer adds to ``pipeline.extract.rematch``:

- ``render_rematch_sql(changes, rows_per_statement)`` (exists) guards every row by its
  current values too: an ``update`` lands only where the row still holds the exported
  (old) ``cafe_id``, ``match_score``, ``match_reasons``, ``match_candidates`` and
  ``needs_review``, so the statement text carries the previous values;
- ``render_revert_sql(changes, rows_per_statement=ROWS_PER_STATEMENT)`` (new): the
  statements that put the old values back, guarded by the new values (a row changed
  again since is left alone) and by the same protected-rule guard;
- ``main(["--revert-sql", <path>, ...])`` (new, optional flag) writes them, in the same
  number of statements as ``--sql``.

Hand-checked expected auto-links (cafe addresses from the snapshot):

====  =====================  ==============  ====  ==============================
id    raw name               hint            cafe  cafe address
====  =====================  ==============  ====  ==============================
176   java girl              Lenox Hill      980   348 E 66th St (labelled same)
814   Coffee Inn             Lenox Hill      4217  1314 1st Ave (E 70th-71st)
991   L'Avion Cafe           Yorkville       1116  338 E 92nd St
999   Stella and Fly         Yorkville       1918  1705 1st Ave (E 88th)
1243  The Independent Cafe   Lincoln Square  3015  61 W 62nd St, Lincoln Center
1987  the kova               Bath Beach      2029  1653 Bath Ave
2311  Boogie Down Grind      Hunts Point     1995  1200 Seneca Ave
====  =====================  ==============  ====  ==============================

Each is the only name match in the matcher's index and sits 150-550 m from the
area's live-cafe reference point, inside any circle that passes criterion 1.
"""

from __future__ import annotations

import functools
import importlib
import json
import os
import re
import uuid
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract import rematch as rm
from pipeline.matching import neighborhoods as nb
from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.geo import haversine_m
from pipeline.matching.mention_match import HINT_SLACK_M
from pipeline.places.sql import jsonb_literal

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures"
AREA_MENTIONS = FIXTURES / "task186_area_mentions.json"
SNAPSHOT = FIXTURES / "match_labels" / "cafes_snapshot.json"
LOADS = ROOT / "supabase" / "loads"
MIGRATIONS = ROOT / "supabase" / "migrations"
SCHEMA_MIGRATIONS = (
    "20261129001739_baseline_product_tables.sql",
    "20261129002723_qualitative_harvest_schema.sql",
)
DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")

TASK = 132
TASK_132_ROWS = 23
EXPECTED_AUTO_LINKS: dict[int, int] = {
    176: 980,
    814: 4217,
    991: 1116,
    999: 1918,
    1243: 3015,
    1987: 2029,
    2311: 1995,
}
# Stored auto-links that already name the right cafe: they must stay.
STORED_AUTO_LINKS: dict[int, int] = {263: 886, 611: 417, 2851: 571}
# Mention 996 "Padoca bakery" hinted Yorkville: its one candidate is PADOCA BAKERY at
# 210 E 67th St, Lenox Hill, 1.6 km south. It may stay a suggestion, never an auto-link.
NEVER_AUTO: frozenset[int] = frozenset({996})
# Live area reference points (criterion 1, ``tests/test_task186_neighbourhoods.py``).
REFERENCE: dict[str, tuple[float, float]] = {
    "Yorkville": (40.7765, -73.9490),
    "Lenox Hill": (40.7665, -73.9600),
    "Lincoln Square": (40.7740, -73.9845),
    "Sutton Place": (40.7580, -73.9620),
    "Bath Beach": (40.6020, -74.0040),
    "Eltingville": (40.5445, -74.1650),
    "Great Kills": (40.5530, -74.1520),
    "Hunts Point": (40.8120, -73.8830),
    "Throggs Neck": (40.8210, -73.8210),
    "Navy Yard": (40.7010, -73.9720),
    "Brooklyn Bridge Park": (40.6965, -73.9965),
    "South Slope": (40.6615, -73.9860),
    "Montrose": (40.7072, -73.9395),
}


# --- helpers --------------------------------------------------------------------


def _fixture() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(AREA_MENTIONS.read_text(encoding="utf-8"))
    return data


def _export_rows(rows: Sequence[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """Rows in the rematch ``--mentions`` export shape (extra fixture keys dropped)."""
    keys = (
        "id",
        "raw_name",
        "location_hint",
        "cafe_id",
        "needs_review",
        "match_score",
        "match_reasons",
        "match_candidates",
    )
    source = _fixture()["mentions"] if rows is None else rows
    return [{k: json.loads(json.dumps(r[k])) for k in keys} for r in source]


@functools.cache
def _cafes() -> tuple[ExistingCafe, ...]:
    data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    return tuple(rm.read_cafe_export(data["cafes"]))


@functools.cache
def _cafe_by_id() -> dict[int, ExistingCafe]:
    return {c.id: c for c in _cafes()}


def _plan(rows: Sequence[dict[str, Any]] | None = None) -> rm.RematchPlan:
    return rm.plan_rematch(rm.read_stored(_export_rows(rows)), _cafes())


@functools.cache
def _fixture_plan_json() -> str:
    plan = _plan()
    return json.dumps(
        {
            str(c.id): {
                "cafe_id": c.new.cafe_id,
                "needs_review": c.new.needs_review,
                "rule": c.new.rule,
                "resolved_area": c.new.match_reasons.get("resolved_area"),
            }
            for c in plan.changes
        }
    )


def _after() -> dict[int, dict[str, Any]]:
    """id -> the new cafe_id, needs_review, rule and resolved_area of every row."""
    changed = {int(k): v for k, v in json.loads(_fixture_plan_json()).items()}
    out = {}
    for row in _fixture()["mentions"]:
        out[row["id"]] = changed.get(
            row["id"],
            {
                "cafe_id": row["cafe_id"],
                "needs_review": row["needs_review"],
                "rule": row["match_reasons"]["rule"],
                "resolved_area": row["match_reasons"]["resolved_area"],
            },
        )
    return out


def _area_of(row: dict[str, Any]) -> str:
    hint = row["location_hint"]
    area = nb.resolve_hint(hint)
    assert isinstance(area, nb.Neighborhood), (row["id"], hint, area)
    return area.name


def _applied(plan: rm.RematchPlan, rows: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """The export rows as they read after the plan's SQL has landed."""
    new = {c.id: c.new for c in plan.changes}
    out = []
    for row in _export_rows(rows):
        fields = new.get(row["id"])
        if fields is not None:
            row = {
                **row,
                "cafe_id": fields.cafe_id,
                "needs_review": fields.needs_review,
                "match_score": fields.match_score,
                "match_reasons": fields.match_reasons,
                "match_candidates": fields.match_candidates,
            }
        out.append(json.loads(json.dumps(row)))
    return out


def _with_rule(row: dict[str, Any], rule: str, new_id: int) -> dict[str, Any]:
    reasons = {**row["match_reasons"], "rule": rule}
    return {**row, "id": new_id, "match_reasons": reasons}


_VALUE_ID = re.compile(r"^\s*\((\d+),", re.MULTILINE)


def _ids_in(statements: Sequence[str]) -> set[int]:
    return {int(m) for s in statements for m in _VALUE_ID.findall(s)}


def _revert_sql(changes: Sequence[rm.Change], rows_per_statement: int = 50) -> list[str]:
    render = getattr(rm, "render_revert_sql", None)
    assert render is not None, "pipeline.extract.rematch.render_revert_sql is missing"
    statements: list[str] = render(changes, rows_per_statement=rows_per_statement)
    return statements


# --- Criterion 3: the fixture is the live state the task starts from -------------


def test_criterion_3_fixture_holds_the_task_132_rows_and_their_threads() -> None:
    data = _fixture()
    rows = [r for r in data["mentions"] if r["factory_task_id"] == TASK]
    assert len(rows) == TASK_132_ROWS
    assert {r["document_id"] for r in rows} == {291, 304, 307, 321, 356}
    assert all(data["threads"][str(r["document_id"])]["factory_task_id"] == TASK for r in rows)
    assert all(r["needs_review"] for r in rows)
    assert all(r["match_reasons"]["resolved_area"]["kind"] == "borough" for r in rows)


def test_criterion_3_fixture_holds_no_text_beyond_names_and_hints() -> None:
    allowed = {
        "id",
        "document_id",
        "factory_task_id",
        "raw_name",
        "location_hint",
        "cafe_id",
        "needs_review",
        "match_score",
        "match_reasons",
        "match_candidates",
    }
    for row in _fixture()["mentions"]:
        assert set(row) == allowed, row["id"]
        assert "evidence" not in json.dumps(row)


# --- Criterion 3: the dry run -------------------------------------------------------


def test_criterion_3_every_row_now_resolves_to_its_neighbourhood() -> None:
    after = _after()
    wrong = []
    for row in _fixture()["mentions"]:
        area = after[row["id"]]["resolved_area"]
        if not (isinstance(area, dict) and area.get("kind") == "neighborhood"):
            wrong.append((row["id"], row["location_hint"], area))
        elif area.get("name") != _area_of(row):
            wrong.append((row["id"], row["location_hint"], area))
    assert not wrong


@pytest.mark.parametrize(("mention_id", "cafe_id"), sorted(EXPECTED_AUTO_LINKS.items()))
def test_criterion_3_hand_checked_rows_become_auto_links(mention_id: int, cafe_id: int) -> None:
    got = _after()[mention_id]
    assert (got["cafe_id"], got["needs_review"]) == (cafe_id, False), got


@pytest.mark.parametrize(("mention_id", "cafe_id"), sorted(STORED_AUTO_LINKS.items()))
def test_criterion_3_stored_auto_links_stay(mention_id: int, cafe_id: int) -> None:
    got = _after()[mention_id]
    assert (got["cafe_id"], got["needs_review"]) == (cafe_id, False), got


def test_criterion_3_at_least_four_task_132_rows_leave_review() -> None:
    """814, 991, 999 and 1243 of the hand-checked links are task 132 rows."""
    after = _after()
    moved = [
        r["id"]
        for r in _fixture()["mentions"]
        if r["factory_task_id"] == TASK and not after[r["id"]]["needs_review"]
    ]
    assert len(moved) >= 4, moved


def test_criterion_3_report_counts_rule_cafe_and_review_changes() -> None:
    report: dict[str, Any] = rm.build_report(_plan())
    assert report["rule_changed"] >= len(EXPECTED_AUTO_LINKS)
    assert report["changed_by_field"].get("needs_review", 0) >= len(EXPECTED_AUTO_LINKS)
    assert report["after"]["auto_matched"] >= report["before"]["auto_matched"] + len(
        EXPECTED_AUTO_LINKS
    )
    for entry in report["changes"]:
        assert set(entry) >= {"id", "old", "new", "fields", "values"}


def test_sweep_no_row_is_auto_linked_to_a_cafe_outside_its_hinted_area() -> None:
    """Every row the dry run auto-links: the cafe is in the area's borough, inside the
    area's circle plus the matcher's slack, and within 1.5 km of the live reference."""
    after = _after()
    cafes = _cafe_by_id()
    wrong = []
    for row in _fixture()["mentions"]:
        got = after[row["id"]]
        if got["needs_review"] or got["cafe_id"] is None:
            continue
        hood = nb.resolve_hint(row["location_hint"])
        assert isinstance(hood, nb.Neighborhood)
        cafe = cafes[got["cafe_id"]]
        assert cafe.latitude is not None and cafe.longitude is not None
        d_hood = haversine_m(hood.lat, hood.lon, cafe.latitude, cafe.longitude)
        ref = REFERENCE[hood.name]
        d_ref = haversine_m(ref[0], ref[1], cafe.latitude, cafe.longitude)
        if (
            cafe.borough != hood.borough
            or d_hood > hood.radius_m + HINT_SLACK_M
            or d_ref > 1500
            or row["id"] in NEVER_AUTO
        ):
            wrong.append((row["id"], hood.name, got["cafe_id"], round(d_hood), round(d_ref)))
    assert not wrong


def test_sweep_no_auto_link_moves_to_another_cafe() -> None:
    """A row that was auto-linked keeps its cafe; one that gains an auto-link gains the
    cafe it suggested before, or had no cafe."""
    after = _after()
    wrong = []
    for row in _fixture()["mentions"]:
        got = after[row["id"]]
        if got["needs_review"] or got["cafe_id"] is None:
            continue
        if row["cafe_id"] is not None and row["cafe_id"] != got["cafe_id"]:
            wrong.append((row["id"], row["cafe_id"], got["cafe_id"]))
    assert not wrong


# --- Criterion 3: protected rows ---------------------------------------------------


def test_criterion_3_human_and_review_document_rows_are_never_in_the_sql() -> None:
    base = _fixture()["mentions"]
    rows = [
        *base,
        *(_with_rule(r, "human", 900000 + i) for i, r in enumerate(base)),
        *(_with_rule(r, "review_document", 910000 + i) for i, r in enumerate(base)),
    ]
    plan = _plan(rows)
    protected = {r["id"] for r in rows if r["id"] >= 900000}
    assert plan.skipped_human == len(base)
    assert not {c.id for c in plan.changes} & protected
    forward = rm.render_rematch_sql(plan.changes, rows_per_statement=7)
    revert = _revert_sql(plan.changes, rows_per_statement=7)
    assert not _ids_in(forward) & protected
    assert not _ids_in(revert) & protected
    for statement in [*forward, *revert]:
        for rule in ("human", "review_document"):
            assert f"m.match_reasons->>'rule' is distinct from '{rule}'" in statement


# --- Criterion 3: guarded by current values, revertible, idempotent -----------------


def test_criterion_3_forward_sql_records_every_rows_previous_values() -> None:
    """The committed SQL is its own revert record: each changed row's statement holds its
    old ``match_reasons`` and ``match_candidates`` (as ``jsonb_literal`` renders them)."""
    plan = _plan()
    assert plan.changes
    statements = rm.render_rematch_sql(plan.changes, rows_per_statement=5)
    for change in plan.changes:
        (statement,) = [s for s in statements if change.id in _ids_in([s])]
        assert jsonb_literal(change.old.match_reasons) in statement, change.id
        assert jsonb_literal(change.old.match_candidates) in statement, change.id
        assert jsonb_literal(change.new.match_reasons) in statement, change.id


def test_criterion_3_revert_sql_names_the_same_rows_in_the_same_batches() -> None:
    plan = _plan()
    forward = rm.render_rematch_sql(plan.changes, rows_per_statement=4)
    revert = _revert_sql(plan.changes, rows_per_statement=4)
    assert len(revert) == len(forward)
    assert _ids_in(revert) == _ids_in(forward) == {c.id for c in plan.changes}
    for change in plan.changes:
        (statement,) = [s for s in revert if change.id in _ids_in([s])]
        assert jsonb_literal(change.old.match_reasons) in statement, change.id
        assert jsonb_literal(change.new.match_reasons) in statement, change.id


def test_criterion_3_no_changes_render_no_forward_or_revert_sql() -> None:
    assert rm.render_rematch_sql([]) == []
    assert _revert_sql([]) == []


def test_criterion_3_a_second_dry_run_over_the_result_changes_nothing() -> None:
    rows = _fixture()["mentions"]
    plan = _plan(rows)
    again = rm.plan_rematch(rm.read_stored(_applied(plan, rows)), _cafes())
    assert again.changes == []
    assert rm.render_rematch_sql(again.changes) == []
    assert _revert_sql(again.changes) == []


def test_criterion_3_cli_writes_forward_and_revert_sql(tmp_path: Path) -> None:
    mentions = tmp_path / "mentions.json"
    mentions.write_text(json.dumps(_export_rows()), encoding="utf-8")
    cafes = tmp_path / "cafes.json"
    cafes.write_text(
        json.dumps(json.loads(SNAPSHOT.read_text(encoding="utf-8"))["cafes"]), encoding="utf-8"
    )
    sql, revert, report = tmp_path / "f.sql", tmp_path / "r.sql", tmp_path / "rep.json"
    code = rm.main(
        [
            "--mentions",
            str(mentions),
            "--cafes",
            str(cafes),
            "--sql",
            str(sql),
            "--revert-sql",
            str(revert),
            "--report",
            str(report),
            "--rows-per-statement",
            "8",
        ]
    )
    assert code == rm.EXIT_OK
    forward_text, revert_text = sql.read_text(encoding="utf-8"), revert.read_text(encoding="utf-8")
    assert forward_text.count("update cafe_mentions") == revert_text.count("update cafe_mentions")
    assert _ids_in([forward_text]) == _ids_in([revert_text])
    assert json.loads(report.read_text(encoding="utf-8"))["changed"] == len(_ids_in([revert_text]))


def test_criterion_3_committed_load_has_a_forward_and_a_revert_file() -> None:
    """The PR commits the live rematch under ``supabase/loads/`` (a name with
    ``task186`` and ``rematch``), with its revert next to it (``revert`` in the name),
    naming the same rows, none of them a fixture row that is protected."""
    forward = [p for p in LOADS.glob("*task186*rematch*.sql") if "revert" not in p.name]
    revert = [p for p in LOADS.glob("*task186*revert*.sql")]
    assert len(forward) == 1, forward
    assert len(revert) == 1, revert
    f_ids = _ids_in([forward[0].read_text(encoding="utf-8")])
    r_ids = _ids_in([revert[0].read_text(encoding="utf-8")])
    assert f_ids and f_ids == r_ids
    text = forward[0].read_text(encoding="utf-8")
    for rule in ("human", "review_document"):
        assert f"m.match_reasons->>'rule' is distinct from '{rule}'" in text


# --- On Postgres -------------------------------------------------------------------


@pytest.fixture()
def db() -> Iterator[Any]:
    """An autocommit connection whose search_path is a fresh migrated schema."""
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t186_{uuid.uuid4().hex[:12]}"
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


def _seed(db: Any, rows: Sequence[dict[str, Any]]) -> None:
    cafe_ids = {c.id for c in _cafes()}
    for i in sorted(cafe_ids):
        db.execute("insert into cafes (id, name) overriding system value values (%s, 'x')", (i,))
    for doc in sorted({r.get("document_id", 1) for r in rows}):
        db.execute(
            "insert into documents (id, source_type, url, body) overriding system value"
            " values (%s, 'reddit', %s, 'body')",
            (doc, f"https://example.com/t186/{doc}"),
        )
    for row in rows:
        db.execute(
            "insert into cafe_mentions (id, document_id, cafe_id, raw_name, location_hint,"
            " mention_key, match_score, match_reasons, match_candidates, needs_review)"
            " overriding system value"
            " values (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s)",
            (
                row["id"],
                row.get("document_id", 1),
                row["cafe_id"],
                row["raw_name"],
                row["location_hint"],
                f"k{row['id']}",
                row["match_score"],
                json.dumps(row["match_reasons"]),
                json.dumps(row["match_candidates"]),
                row["needs_review"],
            ),
        )


def _export_db(db: Any) -> list[dict[str, Any]]:
    rows = db.execute(
        "select json_build_object('id', id, 'raw_name', raw_name,"
        " 'location_hint', location_hint, 'cafe_id', cafe_id, 'needs_review', needs_review,"
        " 'match_score', match_score, 'match_reasons', match_reasons,"
        " 'match_candidates', match_candidates)"
        " from cafe_mentions where superseded_at is null order by id"
    ).fetchall()
    return [r[0] for r in rows]


def _state(db: Any) -> list[tuple[Any, ...]]:
    return list(
        db.execute(
            "select id, cafe_id, match_score, match_reasons, match_candidates, needs_review"
            " from cafe_mentions order by id"
        ).fetchall()
    )


def _run(db: Any, statements: Sequence[str]) -> int:
    return sum(db.execute(s).rowcount for s in statements)


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_criterion_3_postgres_apply_rerun_revert(db: Any) -> None:
    rows = _fixture()["mentions"]
    _seed(db, rows)
    original = _state(db)
    plan = rm.plan_rematch(rm.read_stored(_export_db(db)), _cafes())
    assert plan.changes
    forward = rm.render_rematch_sql(plan.changes, rows_per_statement=8)
    revert = _revert_sql(plan.changes, rows_per_statement=8)
    assert _run(db, forward) == len(plan.changes)
    assert _run(db, forward) == 0, "a re-run must update 0 rows"
    assert rm.plan_rematch(rm.read_stored(_export_db(db)), _cafes()).changes == []
    assert _run(db, revert) == len(plan.changes)
    assert _state(db) == original, "the revert must restore every previous value"
    assert _run(db, revert) == 0, "a second revert must update 0 rows"


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_criterion_3_postgres_rows_changed_since_the_export_are_left_alone(db: Any) -> None:
    """Guard by current values: a row a human reviewed after the export, and a row whose
    stored match moved for any other reason, are both untouched by the forward SQL."""
    rows = _fixture()["mentions"]
    _seed(db, rows)
    plan = rm.plan_rematch(rm.read_stored(_export_db(db)), _cafes())
    ids = sorted(c.id for c in plan.changes)
    assert len(ids) >= 3
    reviewed, moved = ids[0], ids[1]
    db.execute(
        'update cafe_mentions set match_reasons = match_reasons || \'{"rule": "human"}\','
        " needs_review = false where id = %s",
        (reviewed,),
    )
    db.execute("update cafe_mentions set match_score = 1 where id = %s", (moved,))
    before = {r[0]: r for r in _state(db)}
    assert _run(db, rm.render_rematch_sql(plan.changes, rows_per_statement=8)) == len(ids) - 2
    after = {r[0]: r for r in _state(db)}
    assert after[reviewed] == before[reviewed]
    assert after[moved] == before[moved]


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_criterion_3_postgres_revert_spares_rows_changed_after_the_rematch(db: Any) -> None:
    rows = _fixture()["mentions"]
    _seed(db, rows)
    plan = rm.plan_rematch(rm.read_stored(_export_db(db)), _cafes())
    ids = sorted(c.id for c in plan.changes)
    _run(db, rm.render_rematch_sql(plan.changes, rows_per_statement=8))
    db.execute(
        'update cafe_mentions set match_reasons = match_reasons || \'{"rule": "human"}\''
        " where id = %s",
        (ids[0],),
    )
    before = {r[0]: r for r in _state(db)}
    assert _run(db, _revert_sql(plan.changes, rows_per_statement=8)) == len(ids) - 1
    assert {r[0]: r for r in _state(db)}[ids[0]] == before[ids[0]]


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_criterion_3_postgres_protected_rows_are_never_updated(db: Any) -> None:
    base = _fixture()["mentions"]
    human = [_with_rule(r, "human", 900000 + i) for i, r in enumerate(base)]
    review_doc = [_with_rule(r, "review_document", 910000 + i) for i, r in enumerate(base)]
    for r in [*human, *review_doc]:
        r["document_id"] = 1
    _seed(db, [*base, *human, *review_doc])
    before = {r[0]: r for r in _state(db)}
    # Plan as if the protected rows were ordinary, so the SQL's own guard is what is tested.
    unguarded = [_with_rule(r, "review_borough_only", r["id"]) for r in [*human, *review_doc]]
    plan = rm.plan_rematch(rm.read_stored(_export_rows([*base, *unguarded])), _cafes())
    _run(db, rm.render_rematch_sql(plan.changes, rows_per_statement=8))
    after = {r[0]: r for r in _state(db)}
    for r in [*human, *review_doc]:
        assert after[r["id"]] == before[r["id"]], r["id"]
