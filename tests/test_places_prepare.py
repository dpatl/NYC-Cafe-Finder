"""Acceptance tests for task 26: ``python -m pipeline.places.prepare``.

Covers criteria 8 and 9 plus the spec's documentation, manifest, determinism and
``.gitignore`` items. Everything runs on files in pytest tmp dirs; the CLI is run as a
subprocess exactly as the agent will run it.

Assumed input formats (the spec leaves them to the documented ``json_agg`` queries):

- ``--places``: a directory of ``*.json`` pages, each an Alexandria ``places_in_bbox``
  response holding the records under ``"places"`` (same shape as
  ``tests/fixtures/overture_places.json``).
- ``--existing``: a JSON array of ``cafes`` rows with ``id``, ``name``, ``address``,
  ``phone``, ``website``, ``latitude``, ``longitude`` (extra keys allowed).
- ``--linked``: a JSON array of ``cafe_sources`` rows with ``source``, ``source_id``,
  ``cafe_id``; JSON ``null`` (``json_agg`` over zero rows) means empty.

Outputs: ``0001.sql``, ``0002.sql``, ... and ``stats.json`` in ``--out``; one JSON line
on stdout; exit code 2 when an input directory is missing.
"""

from __future__ import annotations

import importlib
import json
import re
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
BASE_LAT = 40.7270
BASE_LON = -73.9862
M_PER_DEG_LAT = 111_195.0


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 9: these tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _place(
    pid: str,
    name: str,
    north_m: float,
    *,
    postcode: str = "10003",
    confidence: float = 0.9,
    lat: float | None = None,
    lon: float = BASE_LON,
) -> dict[str, Any]:
    return {
        "id": pid,
        "name": name,
        "category": "coffee_shop",
        "category_hierarchy": ["food_and_drink", "beverage_shop", "coffee_shop"],
        "confidence": confidence,
        "operating_status": "open",
        "latitude": BASE_LAT + north_m / M_PER_DEG_LAT if lat is None else lat,
        "longitude": lon,
        "addresses": [{"freeform": None, "postcode": postcode}],
        "phones": [],
        "websites": [],
    }


def _write_inputs(root: Path, *, linked: object = None) -> dict[str, Path]:
    places = root / "places"
    places.mkdir()
    page1 = {
        "places": [
            _place("ovt-accept", "Abraco", 10, confidence=0.95),
            _place("ovt-review", "Ninth Street Espresso Bar", 5150),
            _place("ovt-new", "Brand New Roasters", 10_000),
        ]
    }
    page2 = {
        "places": [
            _place("ovt-low", "Tiny Beans", 15_000, confidence=0.5),
            _place("ovt-out", "Hoboken Grind", 0, postcode="07030", lat=40.744, lon=-74.032),
            _place("ovt-linked", "Linked Place", -10_000),
            _place("ovt-accept", "Abraco", 12, confidence=0.80),
        ]
    }
    (places / "page-001.json").write_text(json.dumps(page1), encoding="utf-8")
    (places / "page-002.json").write_text(json.dumps(page2), encoding="utf-8")
    existing = [
        {
            "id": 101,
            "name": "Abraco",
            "address": None,
            "phone": None,
            "website": None,
            "latitude": BASE_LAT,
            "longitude": BASE_LON,
        },
        {
            "id": 102,
            "name": "Ninth Street Espresso",
            "address": None,
            "phone": "2125550100",
            "website": None,
            "latitude": BASE_LAT + 5000 / M_PER_DEG_LAT,
            "longitude": BASE_LON,
        },
    ]
    cafes = root / "cafes.json"
    cafes.write_text(json.dumps(existing), encoding="utf-8")
    sources = root / "sources.json"
    if linked is None:
        linked = [{"source": "overture", "source_id": "ovt-linked", "cafe_id": 101}]
    sources.write_text(json.dumps(linked), encoding="utf-8")
    out = root / "out"
    out.mkdir()
    return {"places": places, "existing": cafes, "linked": sources, "out": out}


def _run(paths: dict[str, Path]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            sys.executable,
            "-m",
            "pipeline.places.prepare",
            "--source",
            "overture",
            "--places",
            str(paths["places"]),
            "--existing",
            str(paths["existing"]),
            "--linked",
            str(paths["linked"]),
            "--out",
            str(paths["out"]),
        ],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=120,
    )


def _sql_files(out: Path) -> list[Path]:
    return sorted(p for p in out.iterdir() if p.suffix == ".sql")


# Criterion 8: numbered .sql files, stats.json and one JSON line; exit 2 on missing dir.


def test_task26_criterion_8_writes_numbered_sql_and_stats(tmp_path: Path) -> None:
    paths = _write_inputs(tmp_path)
    proc = _run(paths)
    assert proc.returncode == 0, proc.stderr
    files = _sql_files(paths["out"])
    assert files, "no .sql files written"
    assert [p.name for p in files] == [f"{i:04d}.sql" for i in range(1, len(files) + 1)]
    for p in files:
        assert p.read_text(encoding="utf-8").strip()
    stats = json.loads((paths["out"] / "stats.json").read_text(encoding="utf-8"))
    assert isinstance(stats, dict)


def test_task26_criterion_8_prints_exactly_one_json_line(tmp_path: Path) -> None:
    proc = _run(_write_inputs(tmp_path))
    assert proc.returncode == 0, proc.stderr
    lines = [line for line in proc.stdout.splitlines() if line.strip()]
    assert len(lines) == 1, proc.stdout
    summary = json.loads(lines[0])
    assert isinstance(summary, dict)


def test_task26_criterion_8_manifest_has_decision_counts_and_review_queue(
    tmp_path: Path,
) -> None:
    paths = _write_inputs(tmp_path)
    proc = _run(paths)
    assert proc.returncode == 0, proc.stderr
    stats = json.loads((paths["out"] / "stats.json").read_text(encoding="utf-8"))
    expected = {
        "accept": 1,
        "review": 1,
        "new": 1,
        "review_low_confidence": 1,
        "skipped_outside_nyc": 1,
        "duplicates": 1,
        "review_queue": 2,
    }
    assert {k: stats.get(k) for k in expected} == expected


def test_task26_criterion_8_missing_places_dir_exits_2(tmp_path: Path) -> None:
    paths = _write_inputs(tmp_path)
    paths["places"] = tmp_path / "does-not-exist"
    proc = _run(paths)
    assert proc.returncode == 2
    assert _sql_files(paths["out"]) == []
    assert not (paths["out"] / "stats.json").exists()


def test_task26_criterion_8_null_linked_file_means_no_links(tmp_path: Path) -> None:
    paths = _write_inputs(tmp_path, linked=[])
    (paths["linked"]).write_text("null", encoding="utf-8")
    proc = _run(paths)
    assert proc.returncode == 0, proc.stderr
    stats = json.loads((paths["out"] / "stats.json").read_text(encoding="utf-8"))
    # ovt-linked is no longer linked, so it is a qualifying new cafe.
    assert stats.get("new") == 2


def test_task26_spec_prepare_output_is_byte_identical_across_runs(tmp_path: Path) -> None:
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    a = _write_inputs(tmp_path / "a")
    b = _write_inputs(tmp_path / "b")
    assert _run(a).returncode == 0
    assert _run(b).returncode == 0
    names_a = sorted(p.name for p in a["out"].iterdir())
    names_b = sorted(p.name for p in b["out"].iterdir())
    assert names_a == names_b
    for name in names_a:
        assert (a["out"] / name).read_bytes() == (b["out"] / name).read_bytes()


def test_task26_spec_sql_files_reference_no_input_paths(tmp_path: Path) -> None:
    paths = _write_inputs(tmp_path)
    assert _run(paths).returncode == 0
    for p in _sql_files(paths["out"]):
        assert str(tmp_path) not in p.read_text(encoding="utf-8")


def test_task26_spec_module_docstring_documents_json_agg_queries() -> None:
    module = importlib.import_module("pipeline.places.prepare")
    doc = module.__doc__ or ""
    assert len(re.findall(r"json_agg", doc)) >= 2
    assert "cafe_sources" in doc and "cafes" in doc


def test_task26_spec_gitignore_blocks_scratch_and_overture_json() -> None:
    text = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
    lines = {line.strip() for line in text.splitlines() if line.strip()}
    assert "scratch/" in lines
    assert "*.overture.json" in lines
