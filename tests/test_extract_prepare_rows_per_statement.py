"""Acceptance tests for task 47, criterion 3: ``pipeline.extract.prepare
--rows-per-statement N`` renders at most N ``cafe_mentions`` rows per statement,
200 when the option is not given.

The CLI is run as a subprocess on files in pytest tmp dirs, offline. Each test
document carries one valid Abraco mention, so each yields exactly one row. Rows are
counted in each ``insert into cafe_mentions`` statement as the lines of its
``values`` block that start a row tuple.
"""

from __future__ import annotations

import json
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path
from typing import Any

import pytest

from tests.mention_load_support import attr, fixture_cafes, mention_entry, mentions_file

REPO_ROOT = Path(__file__).resolve().parent.parent
BODY = (
    "Abraço in the East Village is tiny but the espresso is excellent. "
    "Great wifi and a few outlets by the window."
)


def _write(root: Path, n_documents: int) -> dict[str, Path]:
    urls = [f"https://example.com/blog/abraco-visit-{i}" for i in range(n_documents)]
    docs = [
        {
            "document_url": url,
            "mentions": [
                mention_entry("Abraco", {"wifi": attr("good", "Great wifi and a few outlets")})
            ],
        }
        for url in urls
    ]
    documents = [{"id": 1000 + i, "url": url, "body": BODY} for i, url in enumerate(urls)]
    paths = {
        "mentions": root / "mentions.json",
        "documents": root / "documents.json",
        "cafes": root / "cafes.json",
        "out": root / "out",
    }
    paths["mentions"].write_text(json.dumps(mentions_file(*docs)), encoding="utf-8")
    paths["documents"].write_text(json.dumps(documents), encoding="utf-8")
    paths["cafes"].write_text(json.dumps([asdict(c) for c in fixture_cafes()]), encoding="utf-8")
    return paths


def _run(paths: dict[str, Path], *extra: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            sys.executable,
            "-m",
            "pipeline.extract.prepare",
            "--mentions",
            str(paths["mentions"]),
            "--documents",
            str(paths["documents"]),
            "--cafes",
            str(paths["cafes"]),
            "--out",
            str(paths["out"]),
            *extra,
        ],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )


def _insert_row_counts(out: Path) -> list[int]:
    counts: list[int] = []
    for f in sorted(out.glob("[0-9][0-9][0-9][0-9].sql")):
        sql = f.read_text(encoding="utf-8")
        if not sql.lower().startswith("insert into cafe_mentions"):
            continue
        values = sql.split("\nvalues\n", 1)[1].split("\non conflict", 1)[0]
        counts.append(sum(1 for line in values.splitlines() if line.startswith("(")))
    return counts


def _stats(out: Path) -> dict[str, Any]:
    data = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


@pytest.mark.parametrize(("n", "expected"), [(3, [3, 3, 1]), (1, [1] * 7), (7, [7]), (50, [7])])
def test_criterion_3_rows_per_statement_caps_rows_in_each_statement(
    tmp_path: Path, n: int, expected: list[int]
) -> None:
    paths = _write(tmp_path, 7)
    result = _run(paths, "--rows-per-statement", str(n))
    assert result.returncode == 0, result.stderr
    assert _stats(paths["out"])["rows"] == 7
    assert _insert_row_counts(paths["out"]) == expected


def test_criterion_3_statement_count_in_stats_matches_files(tmp_path: Path) -> None:
    paths = _write(tmp_path, 7)
    result = _run(paths, "--rows-per-statement", "2")
    assert result.returncode == 0, result.stderr
    files = sorted(paths["out"].glob("[0-9][0-9][0-9][0-9].sql"))
    assert _stats(paths["out"])["statements"] == len(files)
    assert max(_insert_row_counts(paths["out"])) <= 2
    assert sum(_insert_row_counts(paths["out"])) == 7


def test_criterion_3_default_is_200_rows_per_statement(tmp_path: Path) -> None:
    paths = _write(tmp_path, 205)
    result = _run(paths)
    assert result.returncode == 0, result.stderr
    assert _insert_row_counts(paths["out"]) == [200, 5]


def test_criterion_3_option_is_documented_in_help() -> None:
    result = subprocess.run(
        [sys.executable, "-m", "pipeline.extract.prepare", "--help"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert result.returncode == 0
    assert "--rows-per-statement" in result.stdout
