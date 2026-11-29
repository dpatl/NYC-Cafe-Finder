"""Acceptance tests for task 5: CI workflow runs lint, typecheck and tests."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "ci.yml"


def _workflow_text() -> str:
    assert WORKFLOW_PATH.is_file(), f"{WORKFLOW_PATH.relative_to(REPO_ROOT)} does not exist"
    return WORKFLOW_PATH.read_text(encoding="utf-8")


def _workflow() -> dict[Any, Any]:
    data = yaml.safe_load(_workflow_text())
    assert isinstance(data, dict), "ci.yml does not parse to a mapping"
    return data


def _triggers() -> dict[str, Any]:
    wf = _workflow()
    # YAML 1.1 parses the bare key `on` as boolean True.
    raw = wf["on"] if "on" in wf else wf.get(True)
    assert raw is not None, "workflow has no `on` triggers"
    if isinstance(raw, str):
        return {raw: None}
    if isinstance(raw, list):
        return {str(t): None for t in raw}
    assert isinstance(raw, dict)
    return {str(k): v for k, v in raw.items()}


def _checks_job() -> dict[str, Any]:
    jobs = _workflow().get("jobs")
    assert isinstance(jobs, dict), "workflow has no jobs"
    assert "checks" in jobs, f"no job named `checks` (jobs: {sorted(jobs)})"
    job = jobs["checks"]
    assert isinstance(job, dict)
    return job


def _steps() -> list[dict[str, Any]]:
    steps = _checks_job().get("steps")
    assert isinstance(steps, list) and steps, "job `checks` has no steps"
    return [s for s in steps if isinstance(s, dict)]


def _run_values() -> list[str]:
    return [str(s["run"]).strip() for s in _steps() if "run" in s]


def _config_checks() -> dict[str, str]:
    with (REPO_ROOT / "factory" / "config.json").open(encoding="utf-8") as f:
        checks: dict[str, str] = json.load(f)["checks"]
    return checks


# Criterion 1: ci.yml parses as YAML; triggers include pull_request and push limited to main.


def test_criterion_1_workflow_parses_as_yaml() -> None:
    assert isinstance(_workflow(), dict)


def test_criterion_1_triggers_include_pull_request() -> None:
    assert "pull_request" in _triggers()


def test_criterion_1_push_trigger_limited_to_main() -> None:
    triggers = _triggers()
    assert "push" in triggers, "no push trigger"
    push = triggers["push"]
    assert isinstance(push, dict), "push trigger is not limited to any branch"
    branches = push.get("branches")
    assert branches in (["main"], "main"), f"push branches are {branches!r}, expected ['main']"


# Criterion 2: top-level permissions is exactly {contents: read}.


def test_criterion_2_permissions_contents_read_only() -> None:
    assert _workflow().get("permissions") == {"contents": "read"}


# Criterion 3: job `checks` runs on ubuntu-latest with timeout-minutes <= 15.


def test_criterion_3_checks_job_runs_on_ubuntu_latest() -> None:
    assert _checks_job().get("runs-on") == "ubuntu-latest"


def test_criterion_3_checks_job_timeout_at_most_15_minutes() -> None:
    timeout = _checks_job().get("timeout-minutes")
    assert isinstance(timeout, int) and not isinstance(timeout, bool), (
        f"timeout-minutes is {timeout!r}, expected an integer"
    )
    assert 0 < timeout <= 15


# Criterion 4: a step runs `uv sync --frozen`.


def test_criterion_4_step_runs_uv_sync_frozen() -> None:
    assert any(run == "uv sync --frozen" for run in _run_values()), (
        f"no step runs `uv sync --frozen`; run values: {_run_values()}"
    )


# Criterion 5: each config.json check has a step whose `run` equals that command string.


@pytest.mark.parametrize("check", ["lint", "typecheck", "test"])
def test_criterion_5_step_run_matches_config_check(check: str) -> None:
    expected = _config_checks()[check]
    matches = [run for run in _run_values() if run == expected]
    assert len(matches) == 1, (
        f"expected exactly one step with run == {expected!r} (checks.{check}); "
        f"run values: {_run_values()}"
    )


# Criterion 6: the file contains neither `secrets.` nor `SUPABASE`.


def test_criterion_6_no_secrets_or_supabase_in_workflow() -> None:
    text = _workflow_text()
    assert "secrets." not in text
    assert "SUPABASE" not in text


# Criterion 7: README contains a badge link to actions/workflows/ci.yml.


def test_criterion_7_readme_has_ci_badge() -> None:
    readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    assert "actions/workflows/ci.yml" in readme
    assert "badge.svg" in readme, "README links to ci.yml but shows no badge image"
