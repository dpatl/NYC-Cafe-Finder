"""Acceptance tests for task 9: exclude `.claude/` from ruff.

`.claude/` holds files installed by the factory that this repo may not edit, so
ruff must not lint or format-check them. The behavioral probes feed source to ruff
on stdin with a `.claude/...` filename and `--force-exclude`, so no file is ever
created in the real `.claude/` directory.
"""

from __future__ import annotations

import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent

# Badly formatted and lint-failing (E402, F401) on purpose.
BAD_SOURCE = "x  =  1\nimport os\n"


def _ruff_config() -> dict[str, Any]:
    with (REPO_ROOT / "pyproject.toml").open("rb") as f:
        ruff: dict[str, Any] = tomllib.load(f)["tool"]["ruff"]
    return ruff


def _ruff(*args: str, stdin: str | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "ruff", *args],
        input=stdin,
        capture_output=True,
        text=True,
        cwd=REPO_ROOT,
        check=False,
    )


# Criterion 1: Ruff config excludes `.claude`.


def test_task9_criterion_1_ruff_extend_exclude_contains_claude() -> None:
    extend_exclude = _ruff_config().get("extend-exclude", [])
    assert ".claude" in extend_exclude, f"[tool.ruff] extend-exclude is {extend_exclude!r}"


def test_task9_criterion_1_default_excludes_not_replaced() -> None:
    # Use extend-exclude, not exclude, so ruff's defaults (.git, .venv, ...) still apply.
    assert "exclude" not in _ruff_config(), "[tool.ruff] should use extend-exclude, not exclude"


def test_task9_criterion_1_ruff_check_skips_claude_files() -> None:
    result = _ruff(
        "check",
        "--force-exclude",
        "--stdin-filename",
        ".claude/agents/_probe.py",
        "-",
        stdin=BAD_SOURCE,
    )
    assert result.returncode == 0, "ruff check linted a .claude/ file:\n" + result.stdout


def test_task9_criterion_1_ruff_format_check_skips_claude_files() -> None:
    result = _ruff(
        "format",
        "--check",
        "--force-exclude",
        "--stdin-filename",
        ".claude/commands/_probe.py",
        "-",
        stdin=BAD_SOURCE,
    )
    assert result.returncode == 0, (
        "ruff format --check checked a .claude/ file:\n" + result.stdout + result.stderr
    )


def test_task9_criterion_1_exclusion_is_scoped_to_claude() -> None:
    # The same bad source under pipeline/ must still fail, so the exclusion is not global.
    result = _ruff(
        "format",
        "--check",
        "--force-exclude",
        "--stdin-filename",
        "pipeline/_probe.py",
        "-",
        stdin=BAD_SOURCE,
    )
    assert result.returncode != 0, "ruff format --check no longer checks pipeline/"


# Criterion 2: All checks exit 0 (ruff part; mypy and pytest run the whole suite).


def test_task9_criterion_2_ruff_check_repo_exits_0() -> None:
    result = _ruff("check", ".")
    assert result.returncode == 0, result.stdout + result.stderr


def test_task9_criterion_2_ruff_format_check_repo_exits_0() -> None:
    result = _ruff("format", "--check", ".")
    assert result.returncode == 0, result.stdout + result.stderr
