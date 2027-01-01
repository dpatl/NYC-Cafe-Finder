"""Acceptance tests for task 476, criteria 1 to 5 as committed: the cut-over report and CODEBASE.md.

Pinned for the implementer:

- exactly one ``docs/places_cutover_<YYYY-MM-DD>.md``, written after the live run from the
  output of ``supabase/checks/places_cutover_compare_live_check.sql``. It names that check and
  the snapshot load, and states (with or without the thousands comma): 4,648 cafes present,
  5,703 linked keys on the same cafe, 4,868 reviews with the same status, 30,508 field sources
  with the same harvest_request_id, 1,067 mentions unchanged; match_exclude on 148 cafes, chain
  on 1,338, cafe 3474's name and work_friendly identical. Every ``value`` difference left is
  in a table row with a reason. It states the second ``places_publish`` as inserted 0,
  updated 0, deleted 0 for each of the four live tables, and the dispatch of ``places_build``
  with dry run from Actions: a run URL, or blocked with the Actions billing reason.
- ``factory/CODEBASE.md`` describes the flow sources -> landing -> ``places_build`` -> shadow
  -> ``places_publish`` -> ``cafes``, names the snapshot tables and the ``dry_run`` input, and
  no longer says the steps are "not in pipeline.yml", "never run live" or that a refresh must
  wait for the cut-over.

These fail until the live run is done and its report committed; the numbers themselves are the
live run's to prove.
"""

from __future__ import annotations

import re
from datetime import date

import pytest

from tests.task476_support import COMPARE_CHECK, DOCS, LOAD_GLOB, REPORT_GLOB, ROOT, SNAPSHOT

CODEBASE = ROOT / "factory" / "CODEBASE.md"
LIVE_TABLES = ("cafes", "cafe_sources", "cafe_field_sources", "cafe_match_reviews")
CRITERION_1 = {
    "cafes": 4648,
    "linked keys": 5703,
    "reviews": 4868,
    "field sources": 30508,
    "mentions": 1067,
}
CRITERION_2 = {"match_exclude": 148, "chain": 1338}
PLACEHOLDER = re.compile(r"\b(todo|tbd|fixme|xxx|unknown|not sure)\b|<[^>]*>|\?\?", re.I)


def _report() -> str:
    found = sorted(DOCS.glob(REPORT_GLOB))
    assert len(found) == 1, f"commit exactly one docs/{REPORT_GLOB}, found {found}"
    m = re.fullmatch(r"places_cutover_(\d{4}-\d{2}-\d{2})\.md", found[0].name)
    assert m, f"{found[0].name} is not places_cutover_<YYYY-MM-DD>.md"
    date.fromisoformat(m.group(1))
    return found[0].read_text(encoding="utf-8")


def _flat(text: str) -> str:
    return " ".join(text.split())


def _number(n: int) -> str:
    return rf"(?<![\d,.]){n:,}(?![\d,])|(?<![\d,.]){n}(?![\d,])".replace(",", ",?")


def _codebase() -> str:
    return CODEBASE.read_text(encoding="utf-8")


# --- the report ---------------------------------------------------------------------------


def test_task476_criterion_3_spec_3_report_names_the_check_and_the_snapshot() -> None:
    text = _report()
    assert COMPARE_CHECK.name in text, f"the report does not name {COMPARE_CHECK.name}"
    assert re.search(LOAD_GLOB.replace("*", r"\d{4}-\d{2}-\d{2}").replace(".", r"\."), text), (
        "the report does not name the snapshot load"
    )


@pytest.mark.parametrize(("what", "n"), list(CRITERION_1.items()))
def test_task476_criterion_1_report_states_the_number(what: str, n: int) -> None:
    text = _flat(_report())
    assert re.search(_number(n), text), f"the report does not state {n:,} {what}"


@pytest.mark.parametrize(("column", "n"), list(CRITERION_2.items()))
def test_task476_criterion_2_report_states_the_flag_count(column: str, n: int) -> None:
    text = _flat(_report())
    near = re.search(
        rf"{column}.{{0,120}}?({_number(n)})|({_number(n)}).{{0,120}}?{column}", text, re.I
    )
    assert near, f"the report does not put {n:,} next to {column}"


def test_task476_criterion_2_report_covers_cafe_3474_and_work_friendly() -> None:
    text = _flat(_report())
    assert re.search(r"(?<!\d)3474(?!\d)", text) and re.search(r"\bname\b", text, re.I)
    assert "work_friendly" in text


def test_task476_criterion_2_report_gives_a_reason_for_every_value_row() -> None:
    text = _report()
    rows = [line for line in text.splitlines() if line.strip().startswith("|")]
    value_rows = [r for r in rows if re.search(r"\|\s*value\s*\|", r)]
    for row in value_rows:
        cells = [c.strip() for c in row.strip().strip("|").split("|")]
        assert cells and cells[-1] and not PLACEHOLDER.search(cells[-1]), (
            f"a changed cafes value without a reason: {row}"
        )


def test_task476_criterion_3_report_states_the_second_publish_changed_nothing() -> None:
    text = _flat(_report())
    assert re.search(r"second", text, re.I), "the report does not mention the second publish"
    for table in LIVE_TABLES:
        m = re.search(rf"(?<![a-z_]){table}(?![a-z_])", text)
        assert m, f"the report does not name {table}"
    zeros = re.findall(
        r"inserted\W{0,3}0\b.{0,40}?updated\W{0,3}0\b.{0,40}?deleted\W{0,3}0\b", text, re.I
    )
    table_rows = [
        line
        for line in _report().splitlines()
        if line.strip().startswith("|")
        and any(re.search(rf"(?<![a-z_]){t}(?![a-z_])", line) for t in LIVE_TABLES)
        and re.fullmatch(r"\|?\s*`?[a-z_]+`?\s*(\|\s*0\s*){3,4}\|?\s*", line.strip())
    ]
    assert len(zeros) >= len(LIVE_TABLES) or len(table_rows) >= len(LIVE_TABLES), (
        "the report does not show inserted 0, updated 0, deleted 0 for each of the four tables"
    )


def test_task476_criterion_4_report_states_the_actions_dry_run() -> None:
    text = _flat(_report())
    run = re.search(r"github\.com/[\w.-]+/[\w.-]+/actions/runs/\d+", text)
    blocked = re.search(r"\bblocked\b", text, re.I) and re.search(r"\bbilling\b", text, re.I)
    assert run or blocked, "give the Actions run of places_build with dry_run, or the billing block"
    assert "places_build" in text


def test_task476_report_has_no_placeholder() -> None:
    text = _report()
    assert not PLACEHOLDER.search(text), PLACEHOLDER.search(text)


def test_task476_report_says_it_read_only() -> None:
    assert re.search(r"read[- ]only", _report(), re.I)


# --- CODEBASE.md --------------------------------------------------------------------------


def test_task476_criterion_5_codebase_describes_the_flow_in_order() -> None:
    text = _flat(_codebase())
    flow = re.search(
        r"sources?\W.{0,80}?landing.{0,80}?places_build.{0,80}?shadow.{0,80}?places_publish"
        r".{0,40}?cafes",
        text,
        re.I,
    )
    assert flow, (
        "CODEBASE.md has no line giving sources -> landing -> places_build -> shadow -> "
        "places_publish -> cafes"
    )


@pytest.mark.parametrize(
    "stale",
    [
        r"not scheduled until the cutover",
        r"do not run a refresh[^.]*before (that|the)[^.]*cutover",
        r"do not run it before the task 476 cutover",
        r"never run live yet",
    ],
)
def test_task476_criterion_5_codebase_drops_the_pre_cutover_wording(stale: str) -> None:
    text = _flat(_codebase())
    found = re.search(stale, text, re.I)
    assert not found, f"CODEBASE.md still says: {found.group(0) if found else ''!r}"


@pytest.mark.parametrize("heading", ["Places build step", "Places publish"])
def test_task476_criterion_5_build_and_publish_are_in_the_workflow_now(heading: str) -> None:
    m = re.search(rf"^###\s+{heading}\b.*?(?=^##)", _codebase(), re.M | re.S)
    assert m, f"CODEBASE.md has no section {heading!r}"
    assert not re.search(r"not in `?pipeline\.yml", m.group(0), re.I), (
        f"section {heading!r} still says the step is not in pipeline.yml"
    )


def test_task476_criterion_5_codebase_does_not_say_a_refresh_writes_cafes() -> None:
    for para in re.split(r"\n\s*\n|\n- ", _codebase()):
        flat = _flat(para)
        for step in ("overture_refresh", "osm_refresh", "dohmh_land"):
            m = re.search(
                rf"`?{step}`?[^.]{{0,120}}\b(writes|updates|inserts into|upserts into|links)\b"
                r"[^.]{0,40}`?(cafes|cafe_sources|cafe_match_reviews|cafe_field_sources)`?",
                flat,
            )
            if m and not re.search(r"\b(no|not|never|nothing)\b", m.group(0)):
                pytest.fail(f"CODEBASE.md says {step} writes a live table: {m.group(0)!r}")


def test_task476_spec_5_codebase_names_the_snapshot_tables_and_the_dry_run_input() -> None:
    text = _codebase()
    for table in SNAPSHOT:
        assert table in text, f"CODEBASE.md does not name {table}"
    assert COMPARE_CHECK.name in text
    assert re.search(r"`?dry_run`?[^.\n]{0,120}(input|workflow_dispatch|dispatch)", text), (
        "CODEBASE.md does not describe the dry_run dispatch input"
    )
    for env in ("PLACES_BUILD_DRY_RUN", "PLACES_PUBLISH_DRY_RUN"):
        assert env in text


def test_task476_spec_5_codebase_says_how_a_review_is_resolved() -> None:
    # Regression from the task 474 note: still there after the rewrite.
    text = _flat(_codebase())
    assert re.search(r"match_decisions`? row", text)
    assert re.search(
        r"cafe_match_reviews\.status`? has no effect|not by changing "
        r"`?cafe_match_reviews\.status",
        text,
    )
