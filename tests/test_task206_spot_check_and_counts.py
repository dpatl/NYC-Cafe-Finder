"""Acceptance tests for task 206, criterion 7 (spot check) and step 5 (CODEBASE counts).

Spot check, pinned for the implementer:

- One file ``docs/profiles/spot_check_<YYYY-MM-DD>.md`` (a real date, on or after
  2026-12-28, the day of the live refresh).
- It has a markdown table whose header names the columns ``cafe_id``, ``category``,
  ``attribute`` and ``verdict`` (any order, case-insensitive, other columns allowed).
  One row per checked attribute per cafe, so a cafe can have several rows.
- ``category`` is ``conflicts`` (a profile with conflicts > 0), ``mentions``
  (``work_friendly_source = 'mentions'``) or ``random``. 15 distinct cafe ids, 5 per
  category, each cafe in one category only.
- ``verdict`` is ``match`` or ``mismatch`` on every row.
- Every ``mentions`` cafe has a row for attribute ``work_friendly`` or ``laptop_friendly``.
- A line ``Mismatches: <n>`` where n is the number of ``mismatch`` rows. When n > 0 the
  doc names each follow-up draft as ``task <id>``.

CODEBASE (``factory/CODEBASE.md``, the product table in section 1), after the live run:

- the ``cafes`` row gives ``work_friendly`` as 366 true, 9 false, 4,273 null, and no longer
  says "272 true, rest null";
- the ``cafe_profiles`` row gives 531 rows (all linked).
"""

from __future__ import annotations

import datetime as dt
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROFILES = ROOT / "docs" / "profiles"
CODEBASE = ROOT / "factory" / "CODEBASE.md"
CATEGORIES = ("conflicts", "mentions", "random")
REQUIRED_COLS = ("cafe_id", "category", "attribute", "verdict")


def _spot_check() -> Path:
    found = sorted(PROFILES.glob("spot_check_*.md")) if PROFILES.is_dir() else []
    assert len(found) == 1, f"expected one docs/profiles/spot_check_<date>.md, found {found}"
    return found[0]


def _cells(line: str) -> list[str]:
    return [c.strip().strip("`").strip() for c in line.strip().strip("|").split("|")]


def spot_rows(text: str) -> list[dict[str, str]]:
    """Rows of the first table whose header has the required columns."""
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if not line.lstrip().startswith("|"):
            continue
        header = [c.lower() for c in _cells(line)]
        if not all(c in header for c in REQUIRED_COLS):
            continue
        rows = []
        for body in lines[i + 2 :]:
            if not body.lstrip().startswith("|"):
                break
            cells = _cells(body)
            assert len(cells) == len(header), f"ragged row: {body!r}"
            rows.append(dict(zip(header, cells, strict=True)))
        return rows
    raise AssertionError(f"no table with columns {REQUIRED_COLS}")


def _rows() -> list[dict[str, str]]:
    return spot_rows(_spot_check().read_text(encoding="utf-8"))


def test_task206_criterion_7_spot_check_file_named_by_date() -> None:
    m = re.fullmatch(r"spot_check_(\d{4}-\d{2}-\d{2})\.md", _spot_check().name)
    assert m, _spot_check().name
    assert dt.date.fromisoformat(m.group(1)) >= dt.date(2026, 12, 28)


def test_task206_criterion_7_spot_check_lists_15_cafes() -> None:
    ids = {r["cafe_id"] for r in _rows()}
    assert all(re.fullmatch(r"[1-9]\d*", i) for i in ids), sorted(ids)
    assert len(ids) == 15, sorted(ids)


def test_task206_criterion_7_spot_check_5_per_category() -> None:
    by_cafe: dict[str, set[str]] = {}
    for r in _rows():
        by_cafe.setdefault(r["cafe_id"], set()).add(r["category"].lower())
    assert all(len(c) == 1 for c in by_cafe.values()), {
        k: v for k, v in by_cafe.items() if len(v) != 1
    }
    counts = {c: sum(1 for v in by_cafe.values() if v == {c}) for c in CATEGORIES}
    assert counts == {c: 5 for c in CATEGORIES}, counts


def test_task206_criterion_7_spot_check_verdict_on_every_row() -> None:
    rows = _rows()
    assert rows
    bad = [r for r in rows if r["verdict"].lower() not in ("match", "mismatch")]
    assert bad == []
    assert all(r["attribute"] for r in rows)


def test_task206_criterion_7_mentions_cafes_check_work_friendly() -> None:
    rows = _rows()
    mentions = {r["cafe_id"] for r in rows if r["category"].lower() == "mentions"}
    checked = {
        r["cafe_id"]
        for r in rows
        if r["category"].lower() == "mentions"
        and r["attribute"].lower() in ("work_friendly", "laptop_friendly")
    }
    assert mentions and mentions == checked, mentions - checked


def test_task206_criterion_7_mismatch_count_stated_and_followed_up() -> None:
    text = _spot_check().read_text(encoding="utf-8")
    m = re.search(r"^\W*mismatches\W*:\W*(\d+)\b", text, re.IGNORECASE | re.MULTILINE)
    assert m, "no 'Mismatches: <n>' line"
    n = int(m.group(1))
    assert n == sum(1 for r in _rows() if r["verdict"].lower() == "mismatch")
    if n:
        assert re.search(r"\btask\s+#?\d+", text, re.IGNORECASE), "mismatches need follow-up ids"


def test_task206_spot_check_parser_handles_backticks_and_extra_columns() -> None:
    sample = (
        "| # | `cafe_id` | Category | attribute | value | Verdict |\n"
        "|---|---|---|---|---|---|\n"
        "| 1 | `12` | mentions | work_friendly | true | match |\n"
        "| 2 | 13 | random | wifi | yes | mismatch |\n"
        "\nMismatches: 1\n"
    )
    rows = spot_rows(sample)
    assert [(r["cafe_id"], r["verdict"]) for r in rows] == [("12", "match"), ("13", "mismatch")]


# --- CODEBASE ---------------------------------------------------------------------------


def _table_row(table: str) -> str:
    text = CODEBASE.read_text(encoding="utf-8")
    m = re.search(rf"^\|\s*`{re.escape(table)}`\s*\|.*$", text, re.MULTILINE)
    assert m, f"no {table} row in CODEBASE"
    return m.group(0)


def _num(n: int) -> str:
    s = f"{n:,}"
    return rf"(?<![\d,])(?:{re.escape(s)}|{n})(?![\d,])"


def test_task206_codebase_cafes_work_friendly_counts() -> None:
    row = _table_row("cafes")
    assert "272 true, rest null" not in row
    assert re.search(_num(366) + r"\s+true", row), row
    assert re.search(_num(9) + r"\s+false", row), row
    assert re.search(_num(4273) + r"\s+null", row), row


def test_task206_codebase_cafe_profiles_row_count() -> None:
    row = _table_row("cafe_profiles")
    cells = _cells(row)
    assert re.search(_num(531), cells[1]), f"Rows cell should give 531: {cells[1]!r}"
