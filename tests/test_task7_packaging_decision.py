"""Acceptance tests for task 7: decide whether ``pipeline`` is an installed package.

Spec: ``[tool.uv] package = false`` means ``pipeline`` is never installed and
``py.typed`` has no effect; imports work only from the repo root. Either add a
build backend, or document in CODEBASE.md that the pipeline runs from the repo root.

Decision (orchestrator, 2026-12-02): keep ``package = false`` and add no build
backend, because CI and Actions both run ``python -m pipeline ...`` from the repo
root. These tests pin that decision:

- criterion 1: pyproject keeps ``package = false`` and has no ``[build-system]``;
  CODEBASE.md has a "Packaging decision" section saying the pipeline runs from the
  repo root; ``py.typed`` is either deleted or that section says why it stays;
  ``import pipeline`` works in a fresh interpreter started at the repo root and
  fails from elsewhere (so it is not secretly installed).
- criterion 2 (lint, typecheck, test exit 0) is covered by the checks stage.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
CODEBASE = REPO_ROOT / "factory" / "CODEBASE.md"
PY_TYPED = REPO_ROOT / "pipeline" / "py.typed"


def _pyproject() -> dict[str, Any]:
    with (REPO_ROOT / "pyproject.toml").open("rb") as f:
        return tomllib.load(f)


def _packaging_section() -> str:
    """Return the body of the 'Packaging decision' section of CODEBASE.md, or ''."""
    text = CODEBASE.read_text(encoding="utf-8")
    match = re.search(
        r"^(#{2,4})\s[^\n]*packaging decision[^\n]*\n(.*?)(?=^#{2,4}\s|\Z)",
        text,
        flags=re.IGNORECASE | re.MULTILINE | re.DOTALL,
    )
    return match.group(2) if match else ""


def _clean_env() -> dict[str, str]:
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    env.pop("PYTHONSTARTUP", None)
    return env


def _run_python(code: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-c", code],
        cwd=cwd,
        env=_clean_env(),
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


# Criterion 1: the decision is "not installed, run from the repo root".


def test_task7_criterion_1_pyproject_keeps_uv_package_false() -> None:
    assert _pyproject().get("tool", {}).get("uv", {}).get("package") is False


def test_task7_criterion_1_pyproject_has_no_build_system() -> None:
    assert "build-system" not in _pyproject()


def test_task7_criterion_1_codebase_has_packaging_decision_section() -> None:
    assert _packaging_section().strip(), (
        "factory/CODEBASE.md needs a heading containing 'Packaging decision'"
    )


def test_task7_criterion_1_packaging_decision_says_run_from_repo_root() -> None:
    body = _packaging_section().lower()
    assert "repo root" in body or "repository root" in body
    assert "python -m pipeline" in body
    assert "package = false" in body


def test_task7_criterion_1_py_typed_deleted_or_explained() -> None:
    if not PY_TYPED.exists():
        return
    body = _packaging_section()
    assert "py.typed" in body, (
        "pipeline/py.typed still exists, so the Packaging decision section must say "
        "why it stays (it has no effect while package = false)"
    )


def test_task7_criterion_1_layout_row_does_not_claim_py_typed_types_package() -> None:
    # The layout table said "typed via `py.typed`", which the spec says is false.
    text = CODEBASE.read_text(encoding="utf-8")
    assert "typed via `py.typed`" not in text


def test_task7_criterion_1_import_pipeline_works_from_repo_root() -> None:
    result = _run_python("import pipeline; print(pipeline.__file__)", REPO_ROOT)
    assert result.returncode == 0, result.stderr
    imported = Path(result.stdout.strip()).resolve()
    assert imported == (REPO_ROOT / "pipeline" / "__init__.py").resolve()


def test_task7_criterion_1_pipeline_is_not_installed_into_the_venv(tmp_path: Path) -> None:
    result = _run_python("import pipeline", tmp_path)
    assert result.returncode != 0
    assert "ModuleNotFoundError" in result.stderr
