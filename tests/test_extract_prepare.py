"""Acceptance tests for task 33, criterion 9 and the spec for
``python -m pipeline.extract.prepare``.

The CLI is run as a subprocess, as the agent will run it, on files in pytest tmp
dirs. Assumed input formats (the spec leaves them to the documented export
queries):

- ``--mentions``: a ``MentionsFile`` JSON object.
- ``--documents``: a JSON array of ``{"id", "url", "body"}`` (extra keys allowed).
- ``--cafes``: a JSON array of ``cafes`` rows with ``id``, ``name``, ``address``,
  ``phone``, ``website``, ``latitude``, ``longitude`` (the shape
  ``pipeline.places.prepare --existing`` already reads).

Outputs in ``--out``: at least one ``*.sql`` file, ``stats.json`` and
``errors.json``; one JSON line on stdout. Assumed ``stats.json`` keys: ``valid``,
``dropped``, ``errors_by_reason`` (reason code -> count, the figures logged to
``factory_runs.metadata``), ``auto_matched``, ``review``, ``unmatched``.
"""

from __future__ import annotations

import importlib
import json
import socket
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path
from typing import Any

import pytest

from tests.mention_load_support import (
    DOC_IDS,
    LISTICLE_BODY,
    LISTICLE_URL,
    SINGLE_URL,
    attr,
    fixture_cafes,
    listicle_doc,
    mention_entry,
    mentions_file,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
STATS_KEYS = {"valid", "dropped", "errors_by_reason", "auto_matched", "review", "unmatched"}

TEN_BODY = (
    "Abraço in the East Village is a gem. The wifi is great, there are outlets at every "
    "table, plenty of seats inside, and it is quiet in the mornings. Here laptops are "
    "welcome, the prices are cheap, there are only pastries to eat, there is a bathroom, "
    "and it is usually empty after lunch."
)
VALID_ATTRIBUTES: dict[str, dict[str, object]] = {
    "wifi": attr("good", "The wifi is great"),
    "outlets": attr("many", "outlets at every table"),
    "seating": attr("ample", "plenty of seats inside"),
    "noise": attr("quiet", "quiet in the mornings"),
    "laptop_friendly": attr("yes", "laptops are welcome"),
    "price": attr("$", "the prices are cheap"),
    "food": attr("pastries", "only pastries to eat"),
    "bathroom": attr("yes", "there is a bathroom"),
    "crowding": attr("usually_empty", "usually empty after lunch"),
}
UNKNOWN_ATTRIBUTES: dict[str, dict[str, object]] = {
    "parking": attr("yes", "The wifi is great"),
    "pets": attr("yes", "The wifi is great"),
    "music_volume": attr("low", "The wifi is great"),
}


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """These tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _cafes_json() -> list[dict[str, object]]:
    return [asdict(c) for c in fixture_cafes()]


def _ten_attribute_file(invalid: int) -> dict[str, object]:
    names = list(VALID_ATTRIBUTES)[: 10 - invalid]
    attributes = {n: VALID_ATTRIBUTES[n] for n in names}
    attributes.update(dict(list(UNKNOWN_ATTRIBUTES.items())[:invalid]))
    assert len(attributes) == 10
    doc = {"document_url": SINGLE_URL, "mentions": [mention_entry("Abraco", attributes)]}
    return mentions_file(doc)


def _write(
    root: Path,
    file: object,
    documents: list[dict[str, object]] | None = None,
) -> dict[str, Path]:
    if documents is None:
        documents = [
            {"id": DOC_IDS[SINGLE_URL], "url": SINGLE_URL, "body": TEN_BODY},
            {"id": DOC_IDS[LISTICLE_URL], "url": LISTICLE_URL, "body": LISTICLE_BODY},
        ]
    paths = {
        "mentions": root / "mentions.json",
        "documents": root / "documents.json",
        "cafes": root / "cafes.json",
        "out": root / "out",
    }
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(json.dumps(documents), encoding="utf-8")
    paths["cafes"].write_text(json.dumps(_cafes_json()), encoding="utf-8")
    return paths


def _run(paths: dict[str, Path]) -> subprocess.CompletedProcess[str]:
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
        ],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


def _stats(paths: dict[str, Path]) -> dict[str, Any]:
    data = json.loads((paths["out"] / "stats.json").read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def _errors(paths: dict[str, Path]) -> list[Any]:
    data = json.loads((paths["out"] / "errors.json").read_text(encoding="utf-8"))
    assert isinstance(data, list)
    return data


def _sql(paths: dict[str, Path]) -> str:
    files = sorted(paths["out"].glob("*.sql"))
    assert files, "no .sql written"
    return "\n".join(f.read_text(encoding="utf-8") for f in files)


def _json_line(stdout: str) -> dict[str, Any]:
    lines = [line for line in stdout.splitlines() if line.strip()]
    assert len(lines) == 1, stdout
    data = json.loads(lines[0])
    assert isinstance(data, dict)
    return data


# --- Criterion 9 -----------------------------------------------------------------


def test_criterion_9_three_of_ten_invalid_attributes_exits_1(tmp_path: Path) -> None:
    paths = _write(tmp_path, _ten_attribute_file(3))
    result = _run(paths)
    assert result.returncode == 1, result.stderr
    assert _stats(paths)["errors_by_reason"] == {"unknown_attribute": 3}
    assert len(_errors(paths)) == 3


def test_criterion_9_one_of_ten_invalid_attribute_exits_0(tmp_path: Path) -> None:
    paths = _write(tmp_path, _ten_attribute_file(1))
    result = _run(paths)
    assert result.returncode == 0, result.stderr
    stats = _stats(paths)
    assert stats["errors_by_reason"] == {"unknown_attribute": 1}
    errors = _errors(paths)
    assert len(errors) == 1
    assert errors[0]["reason"] == "unknown_attribute"
    assert errors[0]["document_url"] == SINGLE_URL
    assert errors[0]["mention_index"] == 0
    assert errors[0]["attribute"] == "parking"
    assert "insert into cafe_mentions" in _sql(paths).lower()


@pytest.mark.parametrize("missing", ["mentions", "documents", "cafes"])
def test_criterion_9_missing_input_exits_2_and_writes_nothing(tmp_path: Path, missing: str) -> None:
    paths = _write(tmp_path, _ten_attribute_file(1))
    paths[missing].unlink()
    result = _run(paths)
    assert result.returncode == 2
    assert not paths["out"].exists() or not any(paths["out"].iterdir())


def test_criterion_9_writes_stats_and_errors_json(tmp_path: Path) -> None:
    paths = _write(tmp_path, _ten_attribute_file(1))
    assert _run(paths).returncode == 0
    assert (paths["out"] / "stats.json").is_file()
    assert (paths["out"] / "errors.json").is_file()


# --- Spec: stats, stdout, reason counts -----------------------------------------


def test_spec_stats_carry_every_documented_count(tmp_path: Path) -> None:
    paths = _write(tmp_path, mentions_file(_single_ten_doc(), listicle_doc()))
    result = _run(paths)
    assert result.returncode == 0, result.stderr
    stats = _stats(paths)
    assert STATS_KEYS <= set(stats)
    for key in STATS_KEYS - {"errors_by_reason"}:
        assert isinstance(stats[key], int) and not isinstance(stats[key], bool), key
    # Note: reason-code counts for factory_runs.metadata.
    assert stats["errors_by_reason"] == {"evidence_not_near_cafe": 1}


def _single_ten_doc() -> dict[str, object]:
    return {
        "document_url": SINGLE_URL,
        "mentions": [mention_entry("Abraco", dict(VALID_ATTRIBUTES))],
    }


def test_spec_one_json_line_on_stdout_with_the_stats(tmp_path: Path) -> None:
    paths = _write(tmp_path, _ten_attribute_file(1))
    result = _run(paths)
    assert result.returncode == 0, result.stderr
    line = _json_line(result.stdout)
    assert "errors_by_reason" in json.dumps(line)


def test_spec_repeated_document_url_is_rejected(tmp_path: Path) -> None:
    doc = _single_ten_doc()
    paths = _write(tmp_path, mentions_file(doc, doc))
    result = _run(paths)
    assert result.returncode != 0
    assert not paths["out"].exists() or not list(paths["out"].glob("*.sql"))


def test_spec_output_marks_documents_processed_and_never_inserts_cafes(tmp_path: Path) -> None:
    paths = _write(tmp_path, _ten_attribute_file(1))
    assert _run(paths).returncode == 0
    sql = " ".join(_sql(paths).lower().split())
    assert "update documents set processed_at = now()" in sql
    assert "insert into cafes" not in sql


def test_spec_rerun_is_byte_identical(tmp_path: Path) -> None:
    roots = [tmp_path / "a", tmp_path / "b"]
    for root in roots:
        root.mkdir()
    a, b = (_write(root, _ten_attribute_file(1)) for root in roots)
    assert _run(a).returncode == 0
    assert _run(b).returncode == 0
    assert _sql(a) == _sql(b)


def test_spec_docstring_documents_the_export_queries() -> None:
    doc = importlib.import_module("pipeline.extract.prepare").__doc__ or ""
    flat = " ".join(doc.lower().split())
    assert "from documents" in flat
    assert "from cafes" in flat
    assert "--mentions" in flat and "--documents" in flat and "--cafes" in flat
