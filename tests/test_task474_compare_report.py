"""Acceptance tests for task 474, criteria 2 and 3: the committed live comparison and the load.

Pinned for the implementer:

- ``docs/places_build_compare_<YYYY-MM-DD>.json``: the output of ``places-compare --json`` (shape
  in ``tests/test_task474_places_compare.py``) after the last live build, with a ``reason`` added
  to every group of ``differences``. Only a ``field_source_request`` group may hold fewer
  ``items`` than its ``count`` (there can be thousands); its ``by_source`` still adds up.
- ``docs/places_build_compare_<YYYY-MM-DD>.md``, same date: names the JSON file, the ``build_id``,
  the four totals (4,648 cafes, 5,703 linked keys, 4,868 reviews, 1,067 linked mentions, with or
  without the comma), and each group's cause and count.
- exactly one ``supabase/loads/<date>_task474_overture_harvest_request.sql``: one ``update`` of
  ``overture_places`` that sets ``harvest_request_id`` only, ``where harvest_request_id is null``
  (``begin``/``commit`` allowed). Run in ``tests/test_task474_harvest_request_postgres.py``.
- any other ``supabase/loads/*_task474_*.sql`` only inserts into ``cafe_overrides``, ``on conflict
  ... do nothing``.

The report is about live data, so these tests hold the committed file to the criteria; that it is
what the live tables say needs a live re-run.
"""

from __future__ import annotations

import copy
import json
import re
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from tests.places_compare_support import OWNED
from tests.test_task206_criteria_queries import statements

ROOT = Path(__file__).resolve().parents[1]
LOADS = ROOT / "supabase" / "loads"
LOAD_GLOB = "*_task474_overture_harvest_request.sql"
COUNTS = {
    "cafes": 4648,
    "cafes_present": 4648,
    "linked_keys": 5703,
    "linked_keys_same": 5703,
    "reviews": 4868,
    "reviews_same": 4868,
    "linked_mentions": 1067,
    "linked_mentions_present": 1067,
}
MAY_REMAIN = {"value", "field_source_request"}
PLACEHOLDER = re.compile(r"\b(todo|tbd|fixme|unknown|unexplained|not sure|n/a)\b", re.IGNORECASE)
Report = dict[str, Any]


def report_problems(report: Report) -> list[str]:
    """Why ``report`` does not meet criteria 2 and 3."""
    problems = [
        f"counts.{name} is {report['counts'].get(name)}, not {want}"
        for name, want in COUNTS.items()
        if report["counts"].get(name) != want
    ]
    if report["unnamed_cafes"]:
        problems.append("unnamed cafes, but all 4,648 are to be present")
    if not re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", str(report["build_id"])):
        problems.append("build_id is not a uuid")
    seen: set[tuple[int, str]] = set()
    for group in report["differences"]:
        kind, count, items = group["kind"], group["count"], group["items"]
        label = f"{kind} / {group['cause']}"
        reason = group.get("reason")
        if not isinstance(reason, str) or len(reason.strip()) < 20 or PLACEHOLDER.search(reason):
            problems.append(f"{label}: no reason")
        if kind not in MAY_REMAIN:
            problems.append(f"{label}: may not remain")
        elif kind == "field_source_request":
            by_source = group["by_source"]
            if sum(by_source.values()) != count or len(items) > count:
                problems.append(f"{label}: by_source does not add up")
            # Live Overture field sources are on request 114, and so is overture_places by now.
            if by_source.get("overture"):
                problems.append(f"{label}: Overture rows are to be fixed, not explained")
        else:
            if count != len(items) or not items:
                problems.append(f"{label}: does not list its {count} cafes")
            for item in items:
                key = (item["cafe_id"], item["field"])
                if item["field"] not in OWNED:
                    problems.append(f"{key}: not build-owned")
                if key == (3474, "name"):
                    problems.append(f"{key}: has an override")
                if key in seen or not 1 <= key[0] <= 4648:
                    problems.append(f"{key}: repeated or no live cafe")
                if item["live"] == item["build"]:
                    problems.append(f"{key}: is no difference")
                seen.add(key)
    return problems


# --- the checker itself (passes today) ----------------------------------------------------

GOOD: Report = {
    "build_id": "11111111-1111-4111-8111-111111111111",
    "counts": {**COUNTS, "field_sources": 30508},
    "unnamed_cafes": [],
    "differences": [
        {
            "kind": "value",
            "cause": "spacing",
            "count": 1,
            "reason": "DOHMH now sends the name with one space.",
            "items": [{"cafe_id": 412, "field": "name", "live": "A B", "build": "A  B"}],
        },
        {
            "kind": "field_source_request",
            "cause": "newer request",
            "count": 13165,
            "by_source": {"dohmh": 13165},
            "reason": "dohmh_land recorded its own request for the extract.",
            "items": [],
        },
    ],
}


def _item(**changes: object) -> Callable[[Report], None]:
    return lambda r: r["differences"][0]["items"][0].update(changes)


def _group(index: int, **changes: object) -> Callable[[Report], None]:
    return lambda r: r["differences"][index].update(changes)


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        (lambda r: r["counts"].update(cafes_present=4647), "counts.cafes_present"),
        (lambda r: r["counts"].pop("linked_mentions"), "counts.linked_mentions"),
        (lambda r: r["unnamed_cafes"].append(5), "unnamed"),
        (lambda r: r.update(build_id=None), "build_id"),
        (_group(0, reason=" "), "no reason"),
        (_group(1, reason="TODO: find out why this differs"), "no reason"),
        (_group(0, kind="relinked_key"), "may not remain"),
        (_group(0, count=2), "does not list"),
        (_group(1, by_source={"dohmh": 1}), "add up"),
        (_group(1, by_source={"dohmh": 13164, "overture": 1}), "to be fixed"),
        (_item(field="chain"), "not build-owned"),
        (_item(field="match_exclude"), "not build-owned"),
        (_item(field="work_friendly"), "not build-owned"),
        (_item(cafe_id=3474), "override"),
        (_item(cafe_id=4649), "no live cafe"),
        (_item(build="A B"), "no difference"),
    ],
)
def test_task474_checker_of_the_report(change: Callable[[Report], None], problem: str) -> None:
    assert report_problems(GOOD) == []
    bad = copy.deepcopy(GOOD)
    change(bad)
    found = report_problems(bad)
    assert len(found) == 1 and problem in found[0], found


# --- criteria 2 and 3: the committed report ---------------------------------------------------


def _report_path() -> Path:
    found = sorted((ROOT / "docs").glob("places_build_compare_*.json"))
    assert len(found) == 1, f"commit one docs/places_build_compare_<date>.json, found {found}"
    day = found[0].stem.removeprefix("places_build_compare_")
    assert date(2026, 12, 30) <= date.fromisoformat(day), day
    return found[0]


def _report() -> Report:
    data = json.loads(_report_path().read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def test_task474_criteria_2_and_3_committed_comparison() -> None:
    assert report_problems(_report()) == []


def test_task474_criterion_2_markdown_agrees_with_the_json() -> None:
    path = _report_path()
    text = path.with_suffix(".md").read_text(encoding="utf-8")
    report = _report()
    assert path.name in text
    assert report["build_id"] in text
    plain = re.sub(r"(?<=\d),(?=\d{3}\b)", "", text)
    numbers = set(re.findall(r"\d+", plain))
    assert {str(n) for n in COUNTS.values()} <= numbers
    for group in report["differences"]:
        assert group["cause"] in text, group["cause"]
        assert str(group["count"]) in numbers, group["cause"]


# --- the load ---------------------------------------------------------------------------------


def load_path() -> Path:
    found = sorted(LOADS.glob(LOAD_GLOB))
    assert len(found) == 1, f"commit one supabase/loads/{LOAD_GLOB}, found {found}"
    return found[0]


def _normal(sql: str) -> list[str]:
    found = [re.sub(r"\s+", " ", stmt.lower()).strip() for stmt in statements(sql)]
    found = [re.sub(r'"?public"?\.', "", stmt) for stmt in found]
    return [stmt for stmt in found if stmt not in ("", "begin", "commit")]


def update_problems(sql: str) -> list[str]:
    """Why ``sql`` is not the one guarded update."""
    found = _normal(sql)
    if len(found) != 1:
        return [f"{len(found)} statements, not one"]
    parts = re.fullmatch(r"update overture_places(?: as)?(?: \w+)? set (.*?) where (.*)", found[0])
    if parts is None:
        return ["not an update of overture_places with a where"]
    problems = []
    if re.findall(r"(\w+)\s*=(?!=)", parts[1].split(" from ")[0].split("(")[0]) != [
        "harvest_request_id"
    ]:
        problems.append("does not set harvest_request_id alone")
    if not re.search(r"\bharvest_request_id is null\b", parts[2]):
        problems.append("not guarded by harvest_request_id is null")
    if re.search(r"\bor\b", parts[2]):
        problems.append("the guard may be bypassed by an or")
    return problems


UPDATE = "update public.overture_places set harvest_request_id = 114"


@pytest.mark.parametrize(
    ("sql", "problem"),
    [
        (f"{UPDATE} where harvest_request_id is null;", None),
        (f"begin; -- or\n{UPDATE}\nwhere harvest_request_id is null; commit;", None),
        (f"{UPDATE};", "not an update"),
        (f"{UPDATE} where source_id <> '';", "not guarded"),
        (f"{UPDATE} where harvest_request_id is null or true;", "or"),
        (f"{UPDATE}, name = '' where harvest_request_id is null;", "alone"),
        (f"{UPDATE} where harvest_request_id is null; delete from cafes;", "2 statements"),
        ("update cafes set name = '' where harvest_request_id is null;", "not an update"),
        ("", "0 statements"),
    ],
)
def test_task474_checker_of_the_load(sql: str, problem: str | None) -> None:
    found = update_problems(sql)
    assert (found == []) if problem is None else (len(found) == 1 and problem in found[0]), found


def test_task474_spec_the_load_is_one_guarded_update() -> None:
    assert update_problems(load_path().read_text(encoding="utf-8")) == []


def test_task474_spec_other_loads_of_this_task_only_add_overrides() -> None:
    """Passes today: there may be none."""
    for path in sorted(LOADS.glob("*_task474_*.sql")):
        if path.match(LOAD_GLOB):
            continue
        for stmt in _normal(path.read_text(encoding="utf-8")):
            assert stmt.startswith("insert into cafe_overrides"), (path.name, stmt[:80])
            assert re.search(r"\bon conflict\b.*\bdo nothing\b", stmt), (path.name, stmt[:80])
