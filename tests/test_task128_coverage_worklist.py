"""Acceptance tests for task 128: the coverage worklist under docs/harvest/.

The deliverables are three committed files plus a CODEBASE.md entry. These tests
read only those files, so they run offline; what needs the live database
(the criteria query's result on the day, the independent-cafe count, the five
sampled ids, the unchanged row counts) is checked by the orchestrator and the
reviewer, not here.

Contract the tests read the files by (the spec fixes the rest):

- JSON `baseline` is an object holding the five integers under the criteria
  query's own column names (`c1_independent_cafes_linked`, `c2_two_source_types`,
  `c3_laptop_or_wifi`, `c4_needs_review`, `c4_active`); extra keys are allowed.
- JSON `created` starts with an ISO date (YYYY-MM-DD).
- An area's `zipcode` is a five-digit string, or null for cafes with no usable
  ZIP. `cafes.zipcode` holds ZIP+4 values on 793 of the 3,836 independent cafes
  (sampled 2026-12-08), 8 have no ZIP and 4 no borough: ZIP+4 folds into its
  five-digit area, and the cafes without a ZIP or borough stay in the file
  (null key) so the sums still equal the database counts.
- `neighbourhoods` is a list of names (or one string).
- An uncovered cafe's `address` may be null (13 independent cafes have none).
- In the Markdown, the areas table is the pipe table whose header has a "ZIP"
  column and a "without" column, in the spec's column order. Each of the three
  target lists sits under its own heading that names its borough(s); that
  heading, or a heading above it, contains the word "target". Inside a target
  list an area is named by its five-digit ZIP and no other five-digit number
  appears.
"""

from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parent.parent
HARVEST = ROOT / "docs" / "harvest"
SQL_FILE = HARVEST / "coverage_queries.sql"
MD_FILE = HARVEST / "2026-12_coverage_worklist.md"
JSON_FILE = HARVEST / "2026-12_coverage_worklist.json"
CODEBASE = ROOT / "factory" / "CODEBASE.md"

BASELINE_KEYS = (
    "c1_independent_cafes_linked",
    "c2_two_source_types",
    "c3_laptop_or_wifi",
    "c4_needs_review",
    "c4_active",
)
BOROUGHS = ("Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island")
TARGET_LISTS: tuple[frozenset[str], ...] = (
    frozenset({"Manhattan"}),
    frozenset({"Brooklyn"}),
    frozenset({"Queens", "Bronx", "Staten Island"}),
)
MIN_TABLE_CAFES = 10

# The criteria query, exactly as the task spec gives it (compared ignoring whitespace).
CRITERIA_QUERY = """
with am as (select m.cafe_id, m.needs_review, m.attributes, d.source_type
            from cafe_mentions m join documents d on d.id = m.document_id
            where m.superseded_at is null),
ind as (select id from cafes where chain is null and match_exclude is null
        and coalesce(is_airport, false) = false)
select (select count(distinct cafe_id) from am where cafe_id in (select id from ind)) as c1_independent_cafes_linked,
       (select count(*) from (select cafe_id from am where cafe_id is not null
                              group by 1 having count(distinct source_type) >= 2) x) as c2_two_source_types,
       (select count(distinct cafe_id) from am where cafe_id is not null
          and (attributes ? 'laptop_friendly' or attributes ? 'wifi')) as c3_laptop_or_wifi,
       (select count(*) from am where needs_review) as c4_needs_review,
       (select count(*) from am) as c4_active
"""  # noqa: E501


def _read(path: Path) -> str:
    assert path.is_file(), f"missing deliverable: {path.relative_to(ROOT)}"
    return path.read_text(encoding="utf-8")


def _squash(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def _is_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


@pytest.fixture(scope="module")
def sql_text() -> str:
    return _read(SQL_FILE)


@pytest.fixture(scope="module")
def md_text() -> str:
    return _read(MD_FILE)


@pytest.fixture(scope="module")
def worklist() -> dict[str, Any]:
    loaded = json.loads(_read(JSON_FILE))
    assert isinstance(loaded, dict), "the worklist JSON must be an object"
    return loaded


@pytest.fixture(scope="module")
def areas(worklist: dict[str, Any]) -> list[dict[str, Any]]:
    found = worklist.get("areas")
    assert isinstance(found, list) and found, "`areas` must be a non-empty list"
    for area in found:
        assert isinstance(area, dict), f"area is not an object: {area!r}"
        for key in ("independent", "covered"):
            assert _is_int(area.get(key)), f"area {key} must be an integer: {area.get(key)!r}"
        assert isinstance(area.get("uncovered_cafes"), list), "uncovered_cafes must be a list"
    return found


@pytest.fixture(scope="module")
def baseline(worklist: dict[str, Any]) -> dict[str, int]:
    found = worklist.get("baseline")
    assert isinstance(found, dict), "`baseline` must be an object"
    for key in BASELINE_KEYS:
        assert _is_int(found.get(key)), f"baseline.{key} must be an integer, got {found.get(key)!r}"
    return {key: found[key] for key in BASELINE_KEYS}


# --- Markdown helpers -------------------------------------------------------------


def _cells(line: str) -> list[str]:
    inner = line.strip().strip("|")
    return [re.sub(r"[*`_]", "", cell).strip() for cell in inner.split("|")]


def _number(cell: str) -> int:
    cleaned = cell.replace(",", "").strip()
    assert re.fullmatch(r"\d+", cleaned), f"expected a whole number in the table, got {cell!r}"
    return int(cleaned)


def _areas_table(md: str) -> list[list[str]]:
    """Data rows of the pipe table whose header has a ZIP and a "without" column."""
    lines = md.splitlines()
    for index, line in enumerate(lines):
        if not line.lstrip().startswith("|"):
            continue
        header = [cell.lower() for cell in _cells(line)]
        if not (any("zip" in cell for cell in header) and any("without" in c for c in header)):
            continue
        assert len(header) == 6, f"the areas table needs the spec's six columns, got {header}"
        assert "borough" in header[0] and "zip" in header[1], header
        assert index + 1 < len(lines) and re.fullmatch(r"[\s|:\-]+", lines[index + 1]), (
            "the areas table header must be followed by a separator row"
        )
        rows: list[list[str]] = []
        for row_line in lines[index + 2 :]:
            if not row_line.lstrip().startswith("|"):
                break
            row = _cells(row_line)
            assert len(row) == 6, f"areas table row has {len(row)} cells, expected 6: {row_line!r}"
            rows.append(row)
        return rows
    pytest.fail("no Markdown table with a ZIP column and a 'without' column was found")


def _sections(md: str) -> list[tuple[list[str], str]]:
    """Every heading as (path of heading texts from the top level down, body to next heading)."""
    out: list[tuple[list[str], list[str]]] = []
    stack: list[tuple[int, str]] = []
    in_fence = False
    for line in md.splitlines():
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        match = None if in_fence else re.match(r"^(#{1,6})\s+(.*?)\s*#*\s*$", line)
        if match:
            level = len(match.group(1))
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, match.group(2)))
            out.append(([text for _, text in stack], []))
        elif out:
            out[-1][1].append(line)
    return [(path, "\n".join(body)) for path, body in out]


def _boroughs_named(text: str) -> frozenset[str]:
    lowered = text.lower()
    return frozenset(b for b in BOROUGHS if b.lower() in lowered)


def _target_lists(md: str) -> dict[frozenset[str], str]:
    found: dict[frozenset[str], str] = {}
    for path, body in _sections(md):
        named = _boroughs_named(path[-1])
        if not named or not any("target" in text.lower() for text in path):
            continue
        assert named in TARGET_LISTS, f"unexpected target list heading: {path[-1]!r}"
        assert named not in found, f"two target lists for {sorted(named)}"
        found[named] = body
    return found


def _zip_tokens(text: str) -> list[str]:
    return re.findall(r"(?<![\d-])\d{5}(?!\d)", text)


def _big_areas(areas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [area for area in areas if area["independent"] >= MIN_TABLE_CAFES]


def _has_number(text: str, value: int) -> bool:
    forms = {str(value), f"{value:,}"}
    return any(
        re.search(rf"(?<!\d)(?<!\d[,.]){re.escape(form)}(?!\d|[,.]\d)", text) for form in forms
    )


# --- Criterion 1: the queries file and the baseline --------------------------------


def test_criterion_1_sql_file_contains_the_criteria_query_exactly(sql_text: str) -> None:
    assert _squash(CRITERIA_QUERY) in _squash(sql_text)


def test_criterion_1_sql_file_has_a_worklist_export_query(sql_text: str) -> None:
    rest = _squash(sql_text).replace(_squash(CRITERIA_QUERY), " ")
    assert "from cafes" in rest, "the worklist export query must select from cafes"
    for needle in (
        "chain is null",
        "match_exclude is null",
        "is_airport",
        "superseded_at is null",
        "cafe_mentions",
        "zipcode",
        "borough",
        "address",
    ):
        assert needle in rest, f"the worklist export query does not mention {needle!r}"


def test_criterion_1_each_query_has_a_one_line_comment(sql_text: str) -> None:
    comments = [line for line in sql_text.splitlines() if line.lstrip().startswith("--")]
    assert len(comments) >= 2, "each of the two queries needs its own `--` comment line"


def test_criterion_1_sql_file_is_read_only(sql_text: str) -> None:
    code = "\n".join(line.split("--", 1)[0] for line in sql_text.splitlines())
    writes = re.findall(
        r"\b(insert|update|delete|truncate|drop|alter|create|grant|copy|merge)\b", code.lower()
    )
    assert writes == [], f"the queries file must only read: found {sorted(set(writes))}"


def test_criterion_1_markdown_states_the_five_baseline_numbers(
    md_text: str, baseline: dict[str, int]
) -> None:
    for key, value in baseline.items():
        assert _has_number(md_text, value), (
            f"baseline {key} = {value} is not stated in the Markdown"
        )


def test_criterion_1_markdown_states_the_date_the_baseline_was_read(
    md_text: str, worklist: dict[str, Any]
) -> None:
    created = worklist.get("created")
    assert isinstance(created, str) and re.match(r"\d{4}-\d{2}-\d{2}", created), created
    assert re.search(r"\b20\d{2}-\d{2}-\d{2}\b", md_text), "the Markdown gives no ISO date"


def test_criterion_1_baseline_numbers_are_consistent(baseline: dict[str, int]) -> None:
    assert all(value >= 0 for value in baseline.values())
    assert baseline["c4_needs_review"] <= baseline["c4_active"]


# --- Criterion 2: JSON shape and sums ---------------------------------------------


def test_criterion_2_json_has_exactly_the_specified_shape(
    worklist: dict[str, Any], areas: list[dict[str, Any]]
) -> None:
    assert set(worklist) == {"created", "baseline", "areas"}
    area_keys = {
        "borough",
        "zipcode",
        "neighbourhoods",
        "independent",
        "covered",
        "uncovered_cafes",
    }
    for area in areas:
        assert set(area) == area_keys, f"area keys differ from the spec: {sorted(area)}"


def test_criterion_2_sum_of_covered_equals_baseline_c1(
    areas: list[dict[str, Any]], baseline: dict[str, int]
) -> None:
    assert sum(area["covered"] for area in areas) == baseline["c1_independent_cafes_linked"]


def test_criterion_2_area_counts_are_sane(areas: list[dict[str, Any]]) -> None:
    for area in areas:
        assert area["independent"] >= 1, f"empty area in the file: {area['zipcode']!r}"
        assert 0 <= area["covered"] <= area["independent"], area["zipcode"]


def test_criterion_2_areas_are_keyed_by_borough_and_five_digit_zip(
    areas: list[dict[str, Any]],
) -> None:
    for area in areas:
        zipcode, borough = area["zipcode"], area["borough"]
        assert zipcode is None or (isinstance(zipcode, str) and re.fullmatch(r"\d{5}", zipcode)), (
            f"zipcode must be five digits or null (fold ZIP+4 into its area): {zipcode!r}"
        )
        assert borough is None or borough in BOROUGHS, f"unknown borough {borough!r}"


def test_criterion_2_no_area_appears_twice(areas: list[dict[str, Any]]) -> None:
    keys = Counter((area["borough"], area["zipcode"]) for area in areas)
    assert [key for key, count in keys.items() if count > 1] == []


def test_criterion_2_every_table_sized_area_has_names_and_a_zip(
    areas: list[dict[str, Any]],
) -> None:
    for area in _big_areas(areas):
        assert area["zipcode"] is not None and area["borough"] is not None, area
        names = area["neighbourhoods"]
        listed = [names] if isinstance(names, str) else names
        assert isinstance(listed, list) and listed, f"no neighbourhood names for {area['zipcode']}"
        assert all(isinstance(name, str) and name.strip() for name in listed), listed


def test_criterion_2_json_areas_sorted_by_uncovered_descending(
    areas: list[dict[str, Any]],
) -> None:
    without = [area["independent"] - area["covered"] for area in areas]
    assert without == sorted(without, reverse=True)


# --- Criterion 3: uncovered cafes --------------------------------------------------


def test_criterion_3_uncovered_count_matches_independent_minus_covered(
    areas: list[dict[str, Any]],
) -> None:
    wrong = [
        (area["borough"], area["zipcode"])
        for area in areas
        if len(area["uncovered_cafes"]) != area["independent"] - area["covered"]
    ]
    assert wrong == []


def test_criterion_3_no_cafe_id_appears_twice_in_the_file(areas: list[dict[str, Any]]) -> None:
    ids = Counter(cafe.get("id") for area in areas for cafe in area["uncovered_cafes"])
    assert [cafe_id for cafe_id, count in ids.items() if count > 1] == []


def test_criterion_3_uncovered_cafes_carry_only_id_name_and_address(
    areas: list[dict[str, Any]],
) -> None:
    for area in areas:
        for cafe in area["uncovered_cafes"]:
            assert isinstance(cafe, dict) and set(cafe) == {"id", "name", "address"}, cafe
            assert _is_int(cafe["id"]) and cafe["id"] > 0, cafe
            assert isinstance(cafe["name"], str) and cafe["name"].strip(), cafe
            assert cafe["address"] is None or isinstance(cafe["address"], str), cafe


def test_criterion_3_names_and_addresses_are_clean_text(areas: list[dict[str, Any]]) -> None:
    # 115 independent cafe names are non-ASCII (accents, CJK): they must survive the
    # export as they are, with no replacement characters, mojibake or control characters.
    for area in areas:
        for cafe in area["uncovered_cafes"]:
            for text in (cafe["name"], cafe["address"]):
                if text is None:
                    continue
                assert "�" not in text and "Ã" + "©" not in text, cafe
                assert not any(unicodedata.category(ch) == "Cc" for ch in text), cafe


# --- Criterion 4: the Markdown table and the target lists --------------------------


def test_criterion_4_table_lists_every_area_with_ten_or_more_and_no_other(
    md_text: str, areas: list[dict[str, Any]]
) -> None:
    rows = _areas_table(md_text)
    listed = Counter((row[0].lower(), row[1]) for row in rows)
    expected = Counter((str(a["borough"]).lower(), str(a["zipcode"])) for a in _big_areas(areas))
    assert expected, "the JSON has no area with 10 or more independent cafes"
    assert listed == expected


def test_criterion_4_threshold_is_ten_inclusive(md_text: str, areas: list[dict[str, Any]]) -> None:
    listed = {(row[0].lower(), row[1]) for row in _areas_table(md_text)}
    for area in areas:
        key = (str(area["borough"]).lower(), str(area["zipcode"]))
        assert (key in listed) == (area["independent"] >= MIN_TABLE_CAFES), (
            f"{key} has {area['independent']} independent cafes"
        )


def test_criterion_4_table_numbers_match_the_json(
    md_text: str, areas: list[dict[str, Any]]
) -> None:
    by_key = {(str(a["borough"]).lower(), str(a["zipcode"])): a for a in _big_areas(areas)}
    for row in _areas_table(md_text):
        area = by_key.get((row[0].lower(), row[1]))
        assert area is not None, f"table row not in the JSON: {row}"
        assert _number(row[3]) == area["independent"], row
        assert _number(row[4]) == area["covered"], row
        assert _number(row[5]) == area["independent"] - area["covered"], row
        names = area["neighbourhoods"]
        for name in [names] if isinstance(names, str) else names:
            assert str(name).lower() in row[2].lower(), f"{name!r} missing from table row {row}"


def test_criterion_4_table_sorted_by_without_a_mention_descending(md_text: str) -> None:
    without = [_number(row[5]) for row in _areas_table(md_text)]
    assert without == sorted(without, reverse=True)


def test_criterion_4_per_borough_totals_match_the_json(
    md_text: str, areas: list[dict[str, Any]]
) -> None:
    for borough in BOROUGHS:
        mine = [area for area in areas if area["borough"] == borough]
        independent = sum(area["independent"] for area in mine)
        without = independent - sum(area["covered"] for area in mine)
        lines = [line for line in md_text.splitlines() if borough.lower() in line.lower()]
        assert any(
            _has_number(line, independent) and _has_number(line, without) for line in lines
        ), f"no line gives {borough}'s totals ({independent} independent, {without} without)"


def test_criterion_4_there_are_exactly_the_three_target_lists(md_text: str) -> None:
    assert set(_target_lists(md_text)) == set(TARGET_LISTS)


def test_criterion_4_target_lists_hold_every_table_area_exactly_once(
    md_text: str, areas: list[dict[str, Any]]
) -> None:
    lists = _target_lists(md_text)
    assert set(lists) == set(TARGET_LISTS)
    for boroughs, body in lists.items():
        expected = Counter(str(a["zipcode"]) for a in _big_areas(areas) if a["borough"] in boroughs)
        assert Counter(_zip_tokens(body)) == expected, (
            f"target list {sorted(boroughs)} does not hold each of its areas exactly once"
        )


def test_criterion_4_no_table_area_is_left_out_of_the_target_lists(
    md_text: str, areas: list[dict[str, Any]]
) -> None:
    total = sum(len(_zip_tokens(body)) for body in _target_lists(md_text).values())
    assert total == len(_big_areas(areas))
    assert all(area["borough"] in BOROUGHS for area in _big_areas(areas))


# --- CODEBASE.md entry (spec, "Create") --------------------------------------------


def test_codebase_md_has_the_coverage_worklist_entry() -> None:
    text = CODEBASE.read_text(encoding="utf-8")
    assert re.search(r"^#+\s.*Coverage worklist \(opportunity 21\)", text, re.MULTILINE), (
        'factory/CODEBASE.md needs a "Coverage worklist (opportunity 21)" heading'
    )
    for path in (SQL_FILE, MD_FILE, JSON_FILE):
        assert f"docs/harvest/{path.name}" in text, f"CODEBASE.md does not point at {path.name}"
