"""Task 59: ``pipeline.extract.prepare --extractor-version`` sets the stored version.

The mentions file keeps its ``agent-<model>-v1`` format (task 31 pins that), so a
re-extraction generation such as ``agent-claude-opus-5-5-v2`` is named on the
command line and reaches every rendered row, while the default stays the file's
own version.
"""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

import pytest

from pipeline.extract.prepare import EXIT_OK, EXIT_USAGE, main
from tests.mention_load_support import (
    EXTRACTOR_VERSION,
    attr,
    fixture_cafes,
    mention_entry,
    mentions_file,
)

URL = "https://example.com/blog/abraco-visit"
BODY = (
    "Abraço in the East Village is tiny but the espresso is excellent. "
    "Great wifi and a few outlets by the window."
)
V2 = "agent-claude-opus-5-5-v2"


def _paths(root: Path) -> list[str]:
    doc = {
        "document_url": URL,
        "mentions": [
            mention_entry("Abraco", {"wifi": attr("good", "Great wifi and a few outlets")})
        ],
    }
    (root / "mentions.json").write_text(json.dumps(mentions_file(doc)), encoding="utf-8")
    (root / "documents.json").write_text(
        json.dumps([{"id": 7, "url": URL, "body": BODY}]), encoding="utf-8"
    )
    (root / "cafes.json").write_text(
        json.dumps([asdict(c) for c in fixture_cafes()]), encoding="utf-8"
    )
    return [
        "--mentions",
        str(root / "mentions.json"),
        "--documents",
        str(root / "documents.json"),
        "--cafes",
        str(root / "cafes.json"),
        "--out",
        str(root / "out"),
    ]


def _inserts(out: Path) -> str:
    return "".join(
        f.read_text(encoding="utf-8")
        for f in sorted(out.glob("[0-9][0-9][0-9][0-9].sql"))
        if f.read_text(encoding="utf-8").startswith("insert into cafe_mentions")
    )


def test_task59_default_stores_the_files_extractor_version(tmp_path: Path) -> None:
    assert main(_paths(tmp_path)) == EXIT_OK
    sql = _inserts(tmp_path / "out")
    assert f"'{EXTRACTOR_VERSION}'" in sql


def test_task59_option_sets_the_stored_extractor_version(tmp_path: Path) -> None:
    assert main([*_paths(tmp_path), "--extractor-version", V2]) == EXIT_OK
    sql = _inserts(tmp_path / "out")
    assert f"'{V2}'" in sql
    assert f"'{EXTRACTOR_VERSION}'" not in sql
    # The upsert refreshes extractor_version on rows it updates in place.
    assert "extractor_version = excluded.extractor_version" in sql


@pytest.mark.parametrize(
    "version", ["agent-test-v0", "agent-v2", "agent-test-v", "Agent-test-v2", "agent-te st-v2"]
)
def test_task59_malformed_option_is_a_usage_error(tmp_path: Path, version: str) -> None:
    with pytest.raises(SystemExit) as exc:
        main([*_paths(tmp_path), "--extractor-version", version])
    assert exc.value.code == EXIT_USAGE
    assert not (tmp_path / "out").exists()
