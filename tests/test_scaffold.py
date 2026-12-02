"""Acceptance tests for task 1: scaffold the Python project and checks."""

from __future__ import annotations

import copy
import json
import re
import tomllib
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent

EXPECTED_CHECKS = {
    "lint": "uv run ruff check . && uv run ruff format --check .",
    "typecheck": "uv run mypy",
    "test": "uv run pytest",
}

# Values in factory/config.json that this task must leave unchanged.
EXPECTED_PROJECT = "nyc-cafe-finder"
EXPECTED_SUPABASE_PROJECT_ID = "uxyvxepuscjnqdboptzg"

# `cost` and `tags` are expected to change (TRACING.md: update prices when they change,
# extend the tag vocabulary as needed), so they are checked for shape, not for values.
REQUIRED_TAG_KEYS = ("area", "type")


def _is_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _cost_problems(cost: object) -> list[str]:
    """Return what is structurally wrong with a config `cost` block (empty if valid)."""
    if not isinstance(cost, dict):
        return [f"cost is {type(cost).__name__}, expected an object"]
    problems: list[str] = []
    prices = cost.get("usd_per_million_tokens")
    if not isinstance(prices, dict) or not prices:
        problems.append("cost.usd_per_million_tokens must be a non-empty object")
        prices = {}
    for model, rates in prices.items():
        if not isinstance(model, str) or not model.strip():
            problems.append(f"model name {model!r} must be a non-empty string")
        if not isinstance(rates, dict):
            problems.append(f"prices for {model!r} must be an object")
            continue
        for side in ("input", "output"):
            if side not in rates:
                problems.append(f"{model}.{side} price missing")
            elif not _is_number(rates[side]) or rates[side] < 0:
                problems.append(f"{model}.{side} price {rates[side]!r} must be a number >= 0")
    default_model = cost.get("default_model")
    if not isinstance(default_model, str) or not default_model.strip():
        problems.append("cost.default_model must be a non-empty string")
    elif default_model not in prices:
        problems.append(f"cost.default_model {default_model!r} has no prices")
    share = cost.get("assumed_input_share")
    if not isinstance(share, int | float) or isinstance(share, bool) or not 0 <= share <= 1:
        problems.append(f"cost.assumed_input_share {share!r} must be a number in [0, 1]")
    if "note" in cost and not isinstance(cost["note"], str):
        problems.append("cost.note must be a string")
    return problems


def _tags_problems(tags: object) -> list[str]:
    """Return what is structurally wrong with a config `tags` block (empty if valid)."""
    if not isinstance(tags, dict):
        return [f"tags is {type(tags).__name__}, expected an object"]
    problems = [f"tags.{key} missing" for key in REQUIRED_TAG_KEYS if key not in tags]
    for key, values in tags.items():
        if not isinstance(values, list) or not values:
            problems.append(f"tags.{key} must be a non-empty list")
            continue
        for value in values:
            if not isinstance(value, str) or not value.strip():
                problems.append(f"tags.{key} value {value!r} must be a non-empty string")
            elif value != value.lower() or ":" in value or " " in value:
                problems.append(f"tags.{key} value {value!r} must be lowercase, no ':' or spaces")
        if len(values) != len({json.dumps(v) for v in values}):
            problems.append(f"tags.{key} has duplicate values")
    return problems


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
    # Task 7: py.typed has no effect while `[tool.uv] package = false`, so it may be
    # deleted; if it stays, CODEBASE.md's Packaging decision must explain it
    # (pinned in tests/test_task7_packaging_decision.py).
    py_typed = REPO_ROOT / "pipeline" / "py.typed"
    if py_typed.exists():
        assert py_typed.is_file()


# Criterion 6: config.json checks are set; project and supabase_project_id unchanged;
# cost and tags well formed (task 10 loosened these from exact values to structure).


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


def test_criterion_6_config_cost_is_well_formed() -> None:
    assert _cost_problems(_load_config()["cost"]) == []


def test_criterion_6_config_tags_are_well_formed() -> None:
    assert _tags_problems(_load_config()["tags"]) == []


# Task 10, criterion 1: an ordinary price or tag update does not fail the suite, while a
# malformed config still does. Each case runs a mutated copy of the real config through
# the same check functions as the tests above.


def _mutate_price(config: dict[str, Any]) -> None:
    rates = config["cost"]["usd_per_million_tokens"][config["cost"]["default_model"]]
    rates["input"] = 3.25
    rates["output"] = 0


def _add_model(config: dict[str, Any]) -> None:
    config["cost"]["usd_per_million_tokens"]["claude-new-model-9"] = {"input": 1, "output": 5}
    config["cost"]["default_model"] = "claude-new-model-9"


def _add_tag_values(config: dict[str, Any]) -> None:
    config["tags"]["area"].append("pricing")
    config["tags"]["source"] = [*config["tags"].get("source", []), "youtube"]


def _add_tag_key(config: dict[str, Any]) -> None:
    config["tags"]["priority"] = ["p0", "p1"]


def _edit_note_and_share(config: dict[str, Any]) -> None:
    config["cost"]["note"] = "Prices read 2027-01-01."
    config["cost"]["assumed_input_share"] = 0.8


VALID_UPDATES = {
    "price_change": _mutate_price,
    "new_model": _add_model,
    "new_tag_values": _add_tag_values,
    "new_tag_key": _add_tag_key,
    "note_and_share_edit": _edit_note_and_share,
}


def _negative_price(c: dict[str, Any]) -> None:
    c["cost"]["usd_per_million_tokens"][c["cost"]["default_model"]]["input"] = -1


def _string_price(c: dict[str, Any]) -> None:
    c["cost"]["usd_per_million_tokens"][c["cost"]["default_model"]]["output"] = "40"


def _bool_price(c: dict[str, Any]) -> None:
    c["cost"]["usd_per_million_tokens"][c["cost"]["default_model"]]["output"] = True


def _missing_output_price(c: dict[str, Any]) -> None:
    del c["cost"]["usd_per_million_tokens"][c["cost"]["default_model"]]["output"]


def _empty_prices(c: dict[str, Any]) -> None:
    c["cost"]["usd_per_million_tokens"] = {}


def _unknown_default_model(c: dict[str, Any]) -> None:
    c["cost"]["default_model"] = "no-such-model"


def _missing_default_model(c: dict[str, Any]) -> None:
    del c["cost"]["default_model"]


def _share_out_of_range(c: dict[str, Any]) -> None:
    c["cost"]["assumed_input_share"] = 1.5


def _cost_not_object(c: dict[str, Any]) -> None:
    c["cost"] = ["not", "an", "object"]


def _tags_value_not_list(c: dict[str, Any]) -> None:
    c["tags"]["area"] = "infra"


def _tags_non_string(c: dict[str, Any]) -> None:
    c["tags"]["type"].append(7)


def _tags_uppercase(c: dict[str, Any]) -> None:
    c["tags"]["area"].append("Frontend")


def _tags_duplicate(c: dict[str, Any]) -> None:
    c["tags"]["type"].append(c["tags"]["type"][0])


def _tags_missing_type(c: dict[str, Any]) -> None:
    del c["tags"]["type"]


def _tags_empty_list(c: dict[str, Any]) -> None:
    c["tags"]["area"] = []


MALFORMED_UPDATES = {
    "negative_price": _negative_price,
    "string_price": _string_price,
    "bool_price": _bool_price,
    "missing_output_price": _missing_output_price,
    "empty_prices": _empty_prices,
    "unknown_default_model": _unknown_default_model,
    "missing_default_model": _missing_default_model,
    "share_out_of_range": _share_out_of_range,
    "cost_not_object": _cost_not_object,
    "tags_value_not_list": _tags_value_not_list,
    "tags_non_string": _tags_non_string,
    "tags_uppercase": _tags_uppercase,
    "tags_duplicate": _tags_duplicate,
    "tags_missing_type": _tags_missing_type,
    "tags_empty_list": _tags_empty_list,
}


def _config_problems(config: dict[str, Any]) -> list[str]:
    return _cost_problems(config.get("cost")) + _tags_problems(config.get("tags"))


@pytest.mark.parametrize("name", sorted(VALID_UPDATES))
def test_task10_criterion_1_ordinary_price_or_tag_update_passes(name: str) -> None:
    config = copy.deepcopy(_load_config())
    VALID_UPDATES[name](config)
    assert _config_problems(config) == []


@pytest.mark.parametrize("name", sorted(MALFORMED_UPDATES))
def test_task10_criterion_1_malformed_cost_or_tags_still_fails(name: str) -> None:
    config = copy.deepcopy(_load_config())
    MALFORMED_UPDATES[name](config)
    assert _config_problems(config) != []


def test_task10_mutations_do_not_touch_the_real_config() -> None:
    before = (REPO_ROOT / "factory" / "config.json").read_bytes()
    for mutate in (*VALID_UPDATES.values(), *MALFORMED_UPDATES.values()):
        mutate(copy.deepcopy(_load_config()))
    assert (REPO_ROOT / "factory" / "config.json").read_bytes() == before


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
