"""Acceptance tests for task 8: version bounds on the dev tools.

Spec: ruff, mypy and pytest get lower and upper bounds in pyproject (so
`uv lock --upgrade` cannot pull a release with new rules); `packaging` is declared
in the dev group because tests import it; a mis-sorted isort probe must fail.

Criteria:
1. Each dev dependency in pyproject has a version range.
2. `uv lock --check` and all checks exit 0. The offline part checked here: every
   bound is satisfied by the version locked in uv.lock, and the lock records the
   same dev specifiers as pyproject (what `uv lock --check` compares).
"""

from __future__ import annotations

import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

import pytest
from packaging.requirements import Requirement
from packaging.specifiers import SpecifierSet
from packaging.utils import canonicalize_name
from packaging.version import Version

REPO_ROOT = Path(__file__).resolve().parent.parent
PROJECT_NAME = "nyc-cafe-finder-pipeline"

TOOLS = ("ruff", "mypy", "pytest")
LOWER_OPS = frozenset({">=", ">", "==", "~=", "==="})
UPPER_OPS = frozenset({"<", "<=", "==", "~=", "==="})

# `supabase` (third-party) placed after `pipeline` (first-party): isort must reject it.
MIS_SORTED_PROBE = (
    "from pipeline.settings import Settings\n"
    "from supabase import Client\n"
    "\n"
    "_ = (Client, Settings)\n"
)
# Third-party block in reverse alphabetical order.
MIS_ORDERED_THIRD_PARTY_PROBE = (
    "from supabase import Client\n"
    "from postgrest import CountMethod\n"
    "\n"
    "from pipeline.settings import Settings\n"
    "\n"
    "_ = (CountMethod, Client, Settings)\n"
)


def _load_toml(name: str) -> dict[str, Any]:
    with (REPO_ROOT / name).open("rb") as f:
        return tomllib.load(f)


def _dev_requirements() -> dict[str, Requirement]:
    groups = _load_toml("pyproject.toml").get("dependency-groups", {})
    reqs = [Requirement(str(r)) for r in groups.get("dev", []) if isinstance(r, str)]
    return {canonicalize_name(r.name): r for r in reqs}


def _locked_versions() -> dict[str, Version]:
    lock = _load_toml("uv.lock")
    return {canonicalize_name(p["name"]): Version(p["version"]) for p in lock["package"]}


def _has_lower(spec: SpecifierSet) -> bool:
    return any(s.operator in LOWER_OPS for s in spec)


def _has_upper(spec: SpecifierSet) -> bool:
    return any(s.operator in UPPER_OPS for s in spec)


def _ruff_isort(source: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            sys.executable,
            "-m",
            "ruff",
            "check",
            "--select",
            "I",
            "--stdin-filename",
            "pipeline/_probe.py",
            "-",
        ],
        input=source,
        capture_output=True,
        text=True,
        cwd=REPO_ROOT,
        check=False,
    )


# Criterion 1: each dev dependency has a version range (ruff, mypy, pytest named in spec).


@pytest.mark.parametrize("tool", TOOLS)
def test_task8_criterion_1_tool_has_lower_bound(tool: str) -> None:
    req = _dev_requirements().get(tool)
    assert req is not None, f"{tool} is not in [dependency-groups] dev"
    assert _has_lower(req.specifier), f"{tool} requirement {str(req)!r} has no lower bound"


@pytest.mark.parametrize("tool", TOOLS)
def test_task8_criterion_1_tool_has_upper_bound(tool: str) -> None:
    req = _dev_requirements().get(tool)
    assert req is not None, f"{tool} is not in [dependency-groups] dev"
    assert _has_upper(req.specifier), f"{tool} requirement {str(req)!r} has no upper bound"


def test_task8_criterion_1_every_dev_dependency_has_a_range() -> None:
    reqs = _dev_requirements()
    assert reqs, "[dependency-groups] dev is empty"
    unbounded = sorted(
        str(r) for r in reqs.values() if not (_has_lower(r.specifier) and _has_upper(r.specifier))
    )
    assert not unbounded, f"dev dependencies without a lower and upper bound: {unbounded}"


def test_task8_criterion_1_packaging_declared_in_dev_group() -> None:
    req = _dev_requirements().get("packaging")
    assert req is not None, "packaging is imported by tests but not in [dependency-groups] dev"
    assert _has_lower(req.specifier) and _has_upper(req.specifier), (
        f"packaging requirement {str(req)!r} needs a lower and upper bound"
    )


# Criterion 2 (offline part): bounds agree with uv.lock.


@pytest.mark.parametrize("tool", (*TOOLS, "packaging"))
def test_task8_criterion_2_locked_version_satisfies_bounds(tool: str) -> None:
    req = _dev_requirements().get(tool)
    assert req is not None, f"{tool} is not in [dependency-groups] dev"
    locked = _locked_versions().get(tool)
    assert locked is not None, f"{tool} is not locked in uv.lock"
    assert req.specifier.contains(locked, prereleases=True), (
        f"locked {tool} {locked} does not satisfy {str(req)!r}"
    )


def test_task8_criterion_2_every_locked_dev_dependency_satisfies_its_range() -> None:
    locked = _locked_versions()
    bad = sorted(
        f"{name} {locked.get(name)} vs {req.specifier}"
        for name, req in _dev_requirements().items()
        if name not in locked or not req.specifier.contains(locked[name], prereleases=True)
    )
    assert not bad, f"dev dependencies whose locked version is out of range: {bad}"


def test_task8_criterion_2_lock_records_same_dev_specifiers_as_pyproject() -> None:
    lock = _load_toml("uv.lock")
    project = next(p for p in lock["package"] if p["name"] == PROJECT_NAME)
    recorded = project.get("metadata", {}).get("requires-dev", {}).get("dev", [])
    in_lock = {canonicalize_name(d["name"]): SpecifierSet(d.get("specifier", "")) for d in recorded}
    in_pyproject = {name: req.specifier for name, req in _dev_requirements().items()}
    assert in_lock == in_pyproject, (
        "uv.lock is stale for the dev group (run `uv lock`):\n"
        f"  lock:      { {k: str(v) for k, v in sorted(in_lock.items())} }\n"
        f"  pyproject: { {k: str(v) for k, v in sorted(in_pyproject.items())} }"
    )


# Spec item from the task 20 review: a mis-sorted isort probe that must fail.


def test_task8_isort_probe_rejects_third_party_after_first_party() -> None:
    result = _ruff_isort(MIS_SORTED_PROBE)
    assert result.returncode != 0, "ruff isort accepted supabase after pipeline"
    assert "I001" in result.stdout, result.stdout + result.stderr


def test_task8_isort_probe_rejects_unsorted_third_party_block() -> None:
    result = _ruff_isort(MIS_ORDERED_THIRD_PARTY_PROBE)
    assert result.returncode != 0, "ruff isort accepted an unsorted third-party block"
    assert "I001" in result.stdout, result.stdout + result.stderr
