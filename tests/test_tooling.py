"""Acceptance tests for tasks 13 and 20.

Task 13: ruff treats `supabase` as third-party; `postgrest` is declared.
Task 20: ruff runs from this interpreter's venv with no skip path; the postgrest
lower bound is checked by parsing the requirement.
"""

from __future__ import annotations

import re
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

from packaging.requirements import Requirement
from packaging.version import Version

REPO_ROOT = Path(__file__).resolve().parent.parent

# Imports grouped the way isort should group them once `supabase` is third-party:
# third-party (postgrest, supabase) in one block, first-party (pipeline) after it.
CORRECTLY_SORTED_PROBE = (
    "from postgrest import CountMethod\n"
    "from supabase import Client\n"
    "\n"
    "from pipeline.settings import Settings\n"
    "\n"
    "_ = (CountMethod, Client, Settings)\n"
)


def _load_toml(name: str) -> dict[str, Any]:
    with (REPO_ROOT / name).open("rb") as f:
        return tomllib.load(f)


def _req_names(reqs: list[Any]) -> set[str]:
    return {re.split(r"[\s<>=!~;\[]", str(req), maxsplit=1)[0].lower() for req in reqs}


def _isort_config() -> dict[str, Any]:
    lint = _load_toml("pyproject.toml")["tool"]["ruff"]["lint"]
    isort: dict[str, Any] = lint.get("isort", {})
    return isort


def _ruff(*args: str, stdin: str | None = None) -> subprocess.CompletedProcess[str]:
    """Run the ruff installed in this interpreter's environment (the dev group)."""
    return subprocess.run(
        [sys.executable, "-m", "ruff", *args],
        input=stdin,
        capture_output=True,
        text=True,
        cwd=REPO_ROOT,
        check=False,
    )


def _ruff_check_stdin(source: str, filename: str, *extra: str) -> subprocess.CompletedProcess[str]:
    return _ruff("check", *extra, "--stdin-filename", filename, "-", stdin=source)


# Criterion 1: Ruff isort config sets supabase as third-party; imports re-sorted.


def test_criterion_1_isort_known_third_party_has_supabase() -> None:
    known = _isort_config().get("known-third-party", [])
    assert "supabase" in known, f"[tool.ruff.lint.isort] known-third-party is {known!r}"


def test_criterion_1_isort_known_first_party_has_pipeline() -> None:
    known = _isort_config().get("known-first-party", [])
    assert "pipeline" in known, f"[tool.ruff.lint.isort] known-first-party is {known!r}"


def test_criterion_1_supabase_not_listed_as_first_party() -> None:
    known = _isort_config().get("known-first-party", [])
    assert "supabase" not in known


def test_criterion_1_ruff_groups_supabase_with_third_party_imports() -> None:
    result = _ruff_check_stdin(CORRECTLY_SORTED_PROBE, "pipeline/_probe.py", "--select", "I")
    assert result.returncode == 0, (
        "ruff isort does not accept supabase in the third-party block:\n" + result.stdout
    )


def test_criterion_1_repo_imports_are_sorted() -> None:
    result = _ruff("check", "--select", "I", ".")
    assert result.returncode == 0, result.stdout + result.stderr


# Criterion 2: `postgrest` is a declared dependency.


def test_criterion_2_postgrest_is_declared_runtime_dependency() -> None:
    deps = _load_toml("pyproject.toml")["project"].get("dependencies", [])
    assert "postgrest" in _req_names(deps), f"runtime dependencies are {deps!r}"


def test_criterion_2_postgrest_dependency_has_lower_bound() -> None:
    deps = _load_toml("pyproject.toml")["project"].get("dependencies", [])
    matching = [Requirement(str(d)) for d in deps if Requirement(str(d)).name == "postgrest"]
    assert matching, "postgrest not declared"
    req = matching[0]
    lower = [Version(s.version) for s in req.specifier if s.operator in (">=", "==", "~=")]
    assert lower, f"postgrest requirement {str(req)!r} has no lower bound"
    assert not req.specifier.contains(Version("0")), (
        f"postgrest requirement {str(req)!r} does not exclude 0"
    )


# Criterion 3 (offline part): uv.lock reflects the new dependency.


def test_criterion_3_lockfile_lists_postgrest_for_the_project() -> None:
    lock = _load_toml("uv.lock")
    project = next(p for p in lock["package"] if p["name"] == "nyc-cafe-finder-pipeline")
    names = {d["name"] for d in project.get("dependencies", [])}
    assert {"supabase", "postgrest"} <= names, f"locked project dependencies: {sorted(names)}"


# Task 20 guard: ruff is run through the venv and there is no way to skip.


def test_task_20_ruff_runs_via_sys_executable() -> None:
    result = _ruff("--version")
    assert result.returncode == 0, result.stderr
    assert result.stdout.startswith("ruff "), result.stdout


def test_task_20_tooling_tests_have_no_skip_or_uv_run() -> None:
    text = Path(__file__).read_text(encoding="utf-8")
    # Built from pieces so this test does not match its own source.
    forbidden = ["pytest" + ".skip", '"uv"' + ", " + '"run"']
    found = [f for f in forbidden if f in text]
    assert not found, f"tests/test_tooling.py must not contain {found!r}"
