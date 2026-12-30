"""Acceptance tests for task 19: pipeline steps are discovered automatically.

Criterion 1: a new module in ``pipeline/steps/`` appears in ``python -m pipeline list``
without editing ``cli.py``. Tests work on a temporary copy of the ``pipeline`` package
(it is an uninstalled package, task 7) run in a subprocess, so nothing is written to
the real ``pipeline/steps`` and the global ``STEPS`` registry of this process is not
touched. No network: ``list`` reads no settings and ``run`` gets a fake client.

Criterion 2 ("all checks exit 0") is covered by the orchestrator's check run.
"""

from __future__ import annotations

import json
import os
import pkgutil
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
STEPS_DIR = REPO_ROOT / "pipeline" / "steps"
EXISTING_STEPS = {
    "healthcheck",
    "osm_refresh",
    "overture_refresh",
    "places_build",  # task 469
    "places_publish",  # task 473
    "profiles_refresh",
    "creators_link",  # task 372
    "dohmh_land",  # task 470
}  # as task 22
PROBE_STEP = "task19_probe"
PROBE_MODULE = f'''"""A step dropped in by the task 19 tests."""

from pipeline.steps import StepContext, StepResult, step


@step("{PROBE_STEP}")
def probe(ctx: StepContext) -> StepResult:
    return StepResult(ok=True, summary="probe ran", data={{"probe": 1}})
'''
HELPER_MODULE = '''"""A private helper with no step, dropped in by the task 19 tests."""

VALUE = 1
'''
HAND_IMPORT = re.compile(r"^import pipeline\.steps\.\w+.*$\n?", re.MULTILINE)


def _copy_pipeline(tmp_path: Path) -> Path:
    """A copy of the ``pipeline`` package under ``tmp_path``; returns its steps dir."""
    shutil.copytree(
        REPO_ROOT / "pipeline",
        tmp_path / "pipeline",
        ignore=shutil.ignore_patterns("__pycache__"),
    )
    return tmp_path / "pipeline" / "steps"


def _python(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    """Run ``python *args`` with ``root`` as the only place ``pipeline`` is found."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("SUPABASE_")}
    env.pop("GITHUB_STEP_SUMMARY", None)
    env["PYTHONPATH"] = str(root)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return subprocess.run(
        [sys.executable, *args],
        cwd=root,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )


def _listed(root: Path) -> list[str]:
    proc = _python(root, "-m", "pipeline", "list")
    assert proc.returncode == 0, proc.stderr
    return proc.stdout.split()


@pytest.fixture
def copy_root(tmp_path: Path) -> Path:
    _copy_pipeline(tmp_path)
    return tmp_path


def test_criterion1_new_step_module_appears_in_list_without_editing_cli(copy_root: Path) -> None:
    cli = copy_root / "pipeline" / "cli.py"
    cli_before = cli.read_bytes()
    (copy_root / "pipeline" / "steps" / "zz_task19_probe.py").write_text(PROBE_MODULE)

    listed = _listed(copy_root)

    assert cli.read_bytes() == cli_before
    assert PROBE_STEP in listed
    assert EXISTING_STEPS <= set(listed)


def test_criterion1_new_step_module_runs_without_editing_cli(copy_root: Path) -> None:
    (copy_root / "pipeline" / "steps" / "zz_task19_probe.py").write_text(PROBE_MODULE)
    script = (
        "import sys\n"
        "from pipeline.cli import main\n"
        "env = {'SUPABASE_URL': 'https://example.supabase.co',\n"
        "       'SUPABASE_SERVICE_KEY': 'sb_secret_fabricated_task19_0000'}\n"
        f"sys.exit(main(['run', {PROBE_STEP!r}], env=env, client_factory=lambda s: object()))\n"
    )

    proc = _python(copy_root, "-c", script)

    assert proc.returncode == 0, proc.stderr
    line = json.loads(proc.stdout.strip().splitlines()[-1])
    assert line["step"] == PROBE_STEP
    assert line["ok"] is True
    assert line["data"] == {"probe": 1}


def test_criterion1_built_in_steps_register_without_hand_imports_in_cli(copy_root: Path) -> None:
    """Removing any ``import pipeline.steps.<module>`` line from cli.py loses no step."""
    cli = copy_root / "pipeline" / "cli.py"
    cli.write_text(HAND_IMPORT.sub("", cli.read_text()))

    assert set(_listed(copy_root)) == EXISTING_STEPS


def test_criterion1_private_helper_module_is_not_a_step_and_breaks_nothing(
    copy_root: Path,
) -> None:
    steps = copy_root / "pipeline" / "steps"
    (steps / "_task19_helper.py").write_text(HELPER_MODULE)
    (steps / "zz_task19_probe.py").write_text(PROBE_MODULE)

    assert set(_listed(copy_root)) == EXISTING_STEPS | {PROBE_STEP}


def test_criterion1_every_public_steps_module_is_imported_by_the_cli() -> None:
    """Guard on the real package: no public module under pipeline/steps is left unloaded."""
    public = sorted(
        m.name for m in pkgutil.iter_modules([str(STEPS_DIR)]) if not m.name.startswith("_")
    )
    script = (
        "import sys, json\n"
        "import pipeline.cli\n"
        f"print(json.dumps([n for n in {public!r} if 'pipeline.steps.' + n not in sys.modules]))\n"
    )

    proc = _python(REPO_ROOT, "-c", script)

    assert proc.returncode == 0, proc.stderr
    assert public, "expected step modules under pipeline/steps"
    assert json.loads(proc.stdout) == []


def test_criterion1_real_list_shows_exactly_the_existing_steps() -> None:
    """Consistent with task 22's guard: discovery adds no step of its own."""
    assert sorted(_listed(REPO_ROOT)) == sorted(EXISTING_STEPS)
