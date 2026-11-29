"""Acceptance tests for task 1: scaffold the Python project and checks."""

from __future__ import annotations

import json
import re
import tomllib
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent

EXPECTED_CHECKS = {
    "lint": "uv run ruff check . && uv run ruff format --check .",
    "typecheck": "uv run mypy",
    "test": "uv run pytest",
}

# Values in factory/config.json that this task must leave unchanged.
EXPECTED_PROJECT = "nyc-cafe-finder"
EXPECTED_SUPABASE_PROJECT_ID = "uxyvxepuscjnqdboptzg"
EXPECTED_COST: dict[str, Any] = {
    "default_model": "claude-fable-5-2",
    "assumed_input_share": 0.9,
    "usd_per_million_tokens": {
        "claude-fable-5-2": {"input": 8, "output": 40},
        "claude-opus-5-5": {"input": 4, "output": 20},
        "claude-sonnet-5-5": {"input": 2, "output": 10},
    },
    "note": "Hypothetical API list prices, read 2026-11-27. Update when prices change.",
}
EXPECTED_TAGS: dict[str, list[str]] = {
    "area": ["infra", "ingestion", "extraction", "matching", "data-model", "frontend", "ops"],
    "type": ["feature", "fix", "chore", "investigation", "test"],
    "source": ["tiktok", "instagram", "reddit", "blogs", "reviews", "health-dept"],
}


def _load_config() -> dict[str, Any]:
    with (REPO_ROOT / "factory" / "config.json").open(encoding="utf-8") as f:
        data: dict[str, Any] = json.load(f)
    return data


def _gitignore_lines() -> set[str]:
    text = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
    return {line.strip() for line in text.splitlines() if line.strip()}


def _load_pyproject() -> dict[str, Any]:
    with (REPO_ROOT / "pyproject.toml").open("rb") as f:
        return tomllib.load(f)


# Criterion 5: `import pipeline` works and `pipeline.__version__ == "0.1.0"`.


def test_criterion_5_pipeline_package_imports() -> None:
    import pipeline

    assert pipeline.__name__ == "pipeline"


def test_criterion_5_pipeline_version_is_0_1_0() -> None:
    import pipeline

    assert pipeline.__version__ == "0.1.0"


def test_criterion_5_pipeline_is_marked_typed() -> None:
    assert (REPO_ROOT / "pipeline" / "py.typed").is_file()


# Criterion 6: config.json checks are set; project, supabase_project_id, cost, tags unchanged.


def test_criterion_6_config_checks_are_the_spec_commands() -> None:
    checks = _load_config()["checks"]
    for key, expected in EXPECTED_CHECKS.items():
        value = checks[key]
        assert isinstance(value, str), f"checks.{key} is {value!r}, expected a string"
        assert value.strip(), f"checks.{key} is empty"
        assert value == expected, f"checks.{key} is {value!r}, expected {expected!r}"


def test_criterion_6_config_identity_unchanged() -> None:
    config = _load_config()
    assert config["project"] == EXPECTED_PROJECT
    assert config["supabase_project_id"] == EXPECTED_SUPABASE_PROJECT_ID


def test_criterion_6_config_cost_unchanged() -> None:
    assert _load_config()["cost"] == EXPECTED_COST


def test_criterion_6_config_tags_unchanged() -> None:
    assert _load_config()["tags"] == EXPECTED_TAGS


# Criterion 7: .gitignore contains .env, .venv/ and *.mp4 (and the other spec entries).


def test_criterion_7_gitignore_has_required_entries() -> None:
    lines = _gitignore_lines()
    for entry in (".env", ".venv/", "*.mp4"):
        assert entry in lines, f"{entry!r} missing from .gitignore"


def test_criterion_7_gitignore_blocks_all_video_and_audio_files() -> None:
    lines = _gitignore_lines()
    for entry in ("*.mp4", "*.mov", "*.webm", "*.mkv", "*.m4a", "*.mp3", "*.wav"):
        assert entry in lines, f"{entry!r} missing from .gitignore"


def test_criterion_7_gitignore_has_caches_and_env_variants() -> None:
    lines = _gitignore_lines()
    for entry in (
        "__pycache__/",
        ".mypy_cache/",
        ".ruff_cache/",
        ".pytest_cache/",
        ".env.*",
    ):
        assert entry in lines, f"{entry!r} missing from .gitignore"


# Criterion 8: supabase/migrations/ exists; no web/ folder; .github/ holds only the CI workflow.


def test_criterion_8_supabase_migrations_dir_exists() -> None:
    assert (REPO_ROOT / "supabase" / "migrations").is_dir()


def test_criterion_8_no_web_folder() -> None:
    assert not (REPO_ROOT / "web").exists()


def test_criterion_8_github_folder_holds_only_ci_and_pipeline_workflows() -> None:
    # Task 1 forbade .github/; task 5 adds .github/workflows/ci.yml and task 4 adds
    # .github/workflows/pipeline.yml.
    github = REPO_ROOT / ".github"
    if not github.exists():
        return
    files = {p.relative_to(REPO_ROOT).as_posix() for p in github.rglob("*") if p.is_file()}
    allowed = {".github/workflows/ci.yml", ".github/workflows/pipeline.yml"}
    assert files <= allowed, f"unexpected files in .github/: {sorted(files)}"


# Supporting checks for criteria 1-4: the files and config the commands rely on.


def test_criteria_1_lock_and_python_version_files_present() -> None:
    assert (REPO_ROOT / "uv.lock").is_file()
    assert (REPO_ROOT / ".python-version").read_text(encoding="utf-8").strip() == "3.12"


def test_criteria_1_pyproject_metadata() -> None:
    project = _load_pyproject()["project"]
    assert project["name"] == "nyc-cafe-finder-pipeline"
    assert project["requires-python"] == ">=3.12,<3.13"
    # Task 2 adds `supabase`; task 13 declares `postgrest`; task 25 adds `rapidfuzz`;
    # task 28 adds `duckdb`.
    # No others are expected yet.
    deps = project.get("dependencies", [])
    names = {re.split(r"[\s<>=!~;\[]", str(req), maxsplit=1)[0].lower() for req in deps}
    allowed = {"supabase", "postgrest", "rapidfuzz", "duckdb"}
    assert names <= allowed, f"unexpected runtime dependencies: {sorted(names)}"


def test_criteria_1_pyproject_dev_group_has_tools() -> None:
    dev = _load_pyproject()["dependency-groups"]["dev"]
    names = {re.split(r"[\s<>=!~;\[]", str(req), maxsplit=1)[0].lower() for req in dev}
    for tool in ("ruff", "mypy", "pytest", "pyyaml", "types-pyyaml"):
        assert tool in names, f"{tool} missing from dev group"


def test_criteria_2_ruff_config() -> None:
    ruff = _load_pyproject()["tool"]["ruff"]
    assert ruff["target-version"] == "py312"
    assert ruff["line-length"] == 100
    select = set(ruff["lint"]["select"])
    assert {"E", "F", "I", "UP", "B"} <= select


def test_criteria_3_mypy_strict_on_pipeline_and_tests() -> None:
    mypy = _load_pyproject()["tool"]["mypy"]
    assert mypy["strict"] is True
    assert set(mypy["files"]) == {"pipeline", "tests"}


def test_criteria_4_pytest_testpaths() -> None:
    pytest_cfg = _load_pyproject()["tool"]["pytest"]["ini_options"]
    assert pytest_cfg["testpaths"] == ["tests"]
