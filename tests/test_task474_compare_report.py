"""Acceptance tests for task 474, criteria 6 and 7: the committed live comparison; and the loads.

Pinned for the implementer:

- one ``docs/places_build_compare_<YYYY-MM-DD>.json``: the output of ``places-compare --json``, or
  of ``compare()`` fed by read-only selects (shape in ``tests/test_task474_places_compare.py``), on
  a build made after the seed, with a ``reason`` added to every group of ``differences``. Only a
  ``field_source_request`` group may hold fewer ``items`` than its ``count`` (there can be
  thousands); its ``by_source`` still adds up. The first attempt's report is not kept.
- ``docs/places_build_compare_<YYYY-MM-DD>.md``, same date: names the JSON file, the ``build_id``,
  the four totals (4,648 cafes, 5,703 linked keys, 4,868 reviews, 1,067 linked mentions, with or
  without the comma), each group's cause and count, and that the tables were read "read-only".
- exactly one ``supabase/loads/<date>_task474_overture_harvest_request.sql``: one ``update`` of
  ``overture_places`` that sets ``harvest_request_id`` only, ``where harvest_request_id is null``
  (``begin``/``commit`` allowed). Run in ``tests/test_task474_harvest_request_postgres.py``.
- exactly one ``supabase/loads/<date>_task474_match_holds.sql``: the seed. Pure SQL (a ``do``
  block is fine) that computes its rows from the tables; ``cafe_match_holds`` is the only table it
  names as a target, and it inserts ``on conflict ... do nothing``. Run in
  ``tests/test_task474_match_holds_seed_postgres.py``.
- the load of the first attempt that keeps the websites of cafes 267 and 642. It is the only other
  ``supabase/loads/*_task474_*.sql`` besides the next one and only inserts into
  ``cafe_overrides``, ``on conflict ... do nothing``. Both loads of the first attempt are already
  applied live and keep their names.
- ``2027-01-01_task474_exact_held_scores.sql``: added after review round 1 by owner decision (the
  rounded held scores are corrected in place). It is applied live and updates
  ``cafe_match_holds`` alone.

The report is about live data, so these tests hold the committed file to the criteria; that it is
what the live tables say needs a live re-run.
"""

from __future__ import annotations

import copy
import json
import re
from collections import Counter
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
SEED_GLOB = "*_task474_match_holds.sql"
APPLIED = (
    "2026-12-30_task474_overture_harvest_request.sql",
    "2026-12-30_task474_closed_record_websites.sql",
)
CORRECTION = "2027-01-01_task474_exact_held_scores.sql"
COUNTS = {
    "cafes": 4648,
    "cafes_present": 4648,
    "linked_keys": 5703,
    "linked_keys_same": 5703,
    "reviews": 4868,
    "reviews_same": 4868,
    "linked_mentions": 1067,
    "linked_mentions_present": 1067,
    "extra_cafes": 0,
    "extra_links": 0,
    "extra_reviews": 0,
}
# The accepted difference: DOHMH field sources on request 735 in the build and 113 live.
DOHMH_FIELD_SOURCES = 13165
# Builds of the first attempt, made before the seed.
OLD_BUILDS = {"6eea0066-e8b7-457c-9f7f-d42dfbcdcf15", "f2d8c373-9fea-4641-8840-cdb62aa2e9ee"}
OVERRIDDEN = {(3474, "name"), (267, "website"), (642, "website")}
MAY_REMAIN = {"value", "field_source_request"}
PLACEHOLDER = re.compile(
    r"\b(todo|tbd|fixme|unknown|unexplained|not sure|n/a|not acceptable)\b"
    # "open" as a mark, not as in "operating_status open".
    r"|^\W*open\b|\bopen\W*$|\bopen[,:;]|\b(still|left|remains?|is|are) open\b|\bopen question",
    re.IGNORECASE,
)
Report = dict[str, Any]


def report_problems(report: Report) -> list[str]:
    """Why ``report`` does not meet criteria 6 and 7."""
    problems = [
        f"counts.{name} is {report['counts'].get(name)}, not {want}"
        for name, want in COUNTS.items()
        if report["counts"].get(name) != want
    ]
    if report["unnamed_cafes"]:
        problems.append("unnamed cafes, but all 4,648 are to be present")
    if not re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", str(report["build_id"])):
        problems.append("build_id is not a uuid")
    if report["build_id"] in OLD_BUILDS:
        problems.append("the build was made before the seed")
    requests: Counter[str] = Counter()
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
            requests.update(by_source)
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
                if key in OVERRIDDEN:
                    problems.append(f"{key}: has an override")
                if key in seen or not 1 <= key[0] <= 4648:
                    problems.append(f"{key}: repeated or no live cafe")
                if item["live"] == item["build"]:
                    problems.append(f"{key}: is no difference")
                seen.add(key)
    if requests["dohmh"] != DOHMH_FIELD_SOURCES:
        problems.append(f"{requests['dohmh']} DOHMH field sources, not {DOHMH_FIELD_SOURCES}")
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
        (_group(0, reason="Open, same cause as the missing reviews above."), "no reason"),
        (_group(0, reason="The cause of this difference is still open."), "no reason"),
        (_group(0, kind="extra_cafe"), "may not remain"),
        (_group(0, kind="extra_link"), "may not remain"),
        (_group(0, kind="extra_review"), "may not remain"),
        (lambda r: r["counts"].update(extra_cafes=7), "counts.extra_cafes"),
        (lambda r: r["counts"].update(extra_links=12), "counts.extra_links"),
        (lambda r: r["counts"].pop("extra_reviews"), "counts.extra_reviews"),
        (lambda r: r.update(build_id=min(OLD_BUILDS)), "before the seed"),
        (_group(1, count=13166), "add up"),
        (_group(1, count=13166, by_source={"dohmh": 13165, "overture": 1}), "to be fixed"),
        (_group(1, count=13164, by_source={"dohmh": 13164}), "DOHMH field sources"),
        (lambda r: r["differences"].pop(), "DOHMH field sources"),
        (_item(field="chain"), "not build-owned"),
        (_item(field="match_exclude"), "not build-owned"),
        (_item(field="work_friendly"), "not build-owned"),
        (_item(cafe_id=3474), "override"),
        (_item(cafe_id=267, field="website"), "override"),
        (_item(cafe_id=642, field="website"), "override"),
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


@pytest.mark.parametrize(
    "reason",
    [
        "Overture now has operating_status open for this record.",
        "The opening hours come from the other linked record.",
    ],
)
def test_task474_checker_lets_an_explained_reason_say_open(reason: str) -> None:
    good = copy.deepcopy(GOOD)
    good["differences"][0]["reason"] = reason
    assert report_problems(good) == []


# --- criteria 6 and 7: the committed report ---------------------------------------------------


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


def test_task474_criteria_6_and_7_committed_comparison() -> None:
    assert report_problems(_report()) == []


def test_task474_criterion_6_markdown_agrees_with_the_json() -> None:
    path = _report_path()
    text = path.with_suffix(".md").read_text(encoding="utf-8")
    report = _report()
    assert path.name in text
    assert report["build_id"] in text
    assert "read-only" in text.lower()  # how the tables were read
    plain = re.sub(r"(?<=\d),(?=\d{3}\b)", "", text)
    numbers = set(re.findall(r"\d+", plain))
    assert {str(n) for n in COUNTS.values()} <= numbers
    for group in report["differences"]:
        assert group["cause"] in text, group["cause"]
        assert str(group["count"]) in numbers, group["cause"]


# --- the load ---------------------------------------------------------------------------------


def load_path(pattern: str = LOAD_GLOB) -> Path:
    found = sorted(LOADS.glob(pattern))
    assert len(found) == 1, f"commit one supabase/loads/{pattern}, found {found}"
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


def test_task474_spec_the_task_has_the_two_applied_loads_and_the_seed() -> None:
    found = {path.name for path in LOADS.glob("*_task474_*.sql")}
    assert found == {*APPLIED, load_path(SEED_GLOB).name, CORRECTION}


def test_task474_spec_other_loads_of_this_task_only_add_overrides() -> None:
    for path in sorted(LOADS.glob("*_task474_*.sql")):
        if path.match(LOAD_GLOB) or path.match(SEED_GLOB) or path.name == CORRECTION:
            continue
        for stmt in _normal(path.read_text(encoding="utf-8")):
            assert stmt.startswith("insert into cafe_overrides"), (path.name, stmt[:80])
            assert re.search(r"\bon conflict\b.*\bdo nothing\b", stmt), (path.name, stmt[:80])


def test_task474_the_score_correction_only_updates_the_holds() -> None:
    found = _normal((LOADS / CORRECTION).read_text(encoding="utf-8"))
    assert found[0] == "set local extra_float_digits = 1"
    assert len(found) == 2 and " update cafe_match_holds " in found[1], found
    assert not re.search(r"\b(insert|delete|merge|truncate)\b", found[1])


def seed_problems(sql: str) -> list[str]:
    """Why ``sql`` is not a seed of ``cafe_match_holds`` alone, computed from the tables."""
    text = re.sub(r"/\*.*?\*/", " ", re.sub(r"--[^\n]*", " ", sql), flags=re.DOTALL)
    text = re.sub(r"'(?:[^']|'')*'", "''", text)  # a message may use any word
    text = re.sub(r'"?\bpublic"?\.', "", re.sub(r"\s+", " ", text.lower()))
    problems = []
    targets = re.findall(r"\binsert into \"?(\w+)", text)
    if set(targets) != {"cafe_match_holds"}:
        problems.append(f"inserts into {sorted(set(targets))}")
    if len(re.findall(r"\bon conflict\b[^;]*?\bdo nothing\b", text)) != len(targets):
        problems.append("an insert without on conflict do nothing")
    text = re.sub(r"\bfor (no key )?update\b", " ", text)  # a row lock writes nothing
    others = r"\b(update|delete|merge|truncate|alter|create|drop|copy|grant|revoke|execute|call)\b"
    if found := sorted(set(re.findall(others, text))):
        problems.append(f"does more than insert: {found}")
    if len(sql) > 20_000:
        problems.append("holds rows; it should compute them from the tables")
    return problems


SEED = (
    "insert into public.cafe_match_holds (source, source_id, record, reviews, held_by)"
    " select 1 on conflict (source, source_id) do nothing;"
)


@pytest.mark.parametrize(
    ("sql", "problem"),
    [
        (SEED, None),
        (f"do $$ begin raise exception 'update it; delete it'; {SEED} end $$; -- drop", None),
        (SEED.replace(" on conflict (source, source_id) do nothing", ""), "without on conflict"),
        (SEED.replace("do nothing", "do update set reviews = excluded.reviews"), "on conflict"),
        (f"{SEED} delete from cafe_match_reviews;", "more than insert"),
        (f"{SEED} insert into cafes (name) values ('x') on conflict do nothing;", "inserts into"),
        (f"{SEED} -- {'x' * 20_000}", "holds rows"),
        ("", "inserts into"),
    ],
)
def test_task474_checker_of_the_seed(sql: str, problem: str | None) -> None:
    found = seed_problems(sql)
    assert (found == []) if problem is None else any(problem in p for p in found), found


def test_task474_criterion_4_the_seed_only_inserts_holds() -> None:
    assert seed_problems(load_path(SEED_GLOB).read_text(encoding="utf-8")) == []
