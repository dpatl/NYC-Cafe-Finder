"""Acceptance tests for task 1: scaffold the Python project and checks."""

from __future__ import annotations

import ast
import copy
import json
import re
import shutil
import subprocess
import sys
import tomllib
import unicodedata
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


# Criterion 8: supabase/migrations/ exists; .github/ holds only the CI workflow.
# Task 1's rule that the repo has no web folder was dropped by task 122, because the
# project nyc-cafe-web owns `web/`. It is replaced by the guard further down that no
# Python file under pipeline/ imports the top-level module `web`.


def test_criterion_8_supabase_migrations_dir_exists() -> None:
    assert (REPO_ROOT / "supabase" / "migrations").is_dir()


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


# Task 122: task 1's "no web/ folder" rule is replaced by a guard that no Python file
# under pipeline/ imports the top-level module `web` (nyc-cafe-web owns web/). The guard
# is the pure helper `_web_imports(source) -> list[str]` (static absolute imports only)
# plus a sweep over pipeline/. These tests never read, list or require anything under
# the repo's own web/.


def _web_imports(source: str) -> list[str]:
    """Return the modules `source` imports that are `web` or `web.<something>`.

    Static absolute imports only, anywhere in the module (functions, classes, `if`
    and `try` blocks). Relative imports, lookalike names, `from x import web`,
    aliases named `web` and dynamic imports are not flagged.
    """
    modules: list[str] = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            names = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            names = [node.module]
        else:
            continue
        for name in names:
            # Python NFKC-normalises identifiers, so full-width letters still mean `web`.
            module = unicodedata.normalize("NFKC", name)
            if module == "web" or module.startswith("web."):
                modules.append(module)
    return modules


def _pipeline_web_importers(package_dir: Path) -> list[str]:
    """Return `<file>: <modules>` for every `*.py` under `package_dir` that imports `web`."""
    offenders: list[str] = []
    for path in sorted(package_dir.rglob("*.py")):
        found = _web_imports(path.read_text(encoding="utf-8"))
        if found:
            rel = path.relative_to(package_dir.parent).as_posix()
            offenders.append(f"{rel}: {', '.join(found)}")
    return offenders


def _write(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


# Criterion 4 inputs, then the same imports in the places a reviewer would look next.
WEB_IMPORT_SOURCES = {
    "import_web": "import web",
    "import_web_submodule": "import web.api",
    "import_web_as": "import web as w",
    "from_web_import": "from web import x",
    "from_web_submodule_import": "from web.api import x",
    "after_other_imports": "import os\nimport json\nfrom pathlib import Path\n\nimport web\n",
    "after_other_imports_from_form": (
        '"""Docstring."""\n\nfrom __future__ import annotations\n\n'
        "import os\n\nfrom web.api import x\n\nVALUE = os.sep\n"
    ),
    "deep_submodule": "import web.api.v1.routes",
    "submodule_as": "import web.api as api",
    "from_import_as": "from web import x as y",
    "from_import_star": "from web import *",
    "from_import_parenthesised": "from web.api import (\n    a,\n    b,\n)\n",
    "second_in_one_statement": "import os, web",
    "first_in_one_statement": "import web, os",
    "after_semicolon": "import os; import web",
    "backslash_continuation": "import \\\n    web\n",
    "trailing_comment": "import web  # the front end",
    "crlf_line_endings": "import os\r\nimport web\r\n",
    "leading_blank_lines": "\n\n\nimport web\n",
    "inside_function": "def load() -> None:\n    import web\n",
    "inside_async_function": "async def load() -> None:\n    from web import x\n",
    "inside_class_body": "class Loader:\n    import web.api\n",
    "inside_type_checking_block": (
        "from typing import TYPE_CHECKING\n\nif TYPE_CHECKING:\n    from web.types import Cafe\n"
    ),
    "inside_try_except": "try:\n    import web\nexcept ImportError:\n    web = None\n",
    "inside_else_branch": (
        "import sys\n\nif sys.platform == 'x':\n    pass\nelse:\n    import web\n"
    ),
    "nested_two_deep": "def outer() -> None:\n    def inner() -> None:\n        import web\n",
    "next_to_lookalikes": "import webbrowser\nimport websockets\nfrom . import web\nimport web\n",
    "next_to_relative_twin": "from .web import x\nfrom web import x as real\n",
    # Python NFKC-normalises identifiers, so this really imports `web`.
    "fullwidth_identifier": "import ｗｅｂ",
}

# Criterion 5 inputs, then near misses: lookalike names, relative forms, aliases and
# the word in text.
NOT_WEB_IMPORT_SOURCES = {
    "webbrowser": "import webbrowser",
    "websockets": "import websockets",
    "from_pipeline_web": "from pipeline.web import x",
    "import_pipeline_web": "import pipeline.web",
    "relative_from_dot_web": "from .web import x",
    "relative_from_dot_import_web": "from . import web",
    "string_literal": 'x = "import web"',
    "comment": "# import web",
    "empty": "",
    "whitespace_only": "   \n\t\n",
    "newline_only": "\n",
    "comments_only": "# import web\n# from web import x\n",
    "relative_two_dots": "from .. import web",
    "relative_two_dots_module": "from ..web import x",
    "relative_submodule": "from .web.api import x",
    "relative_three_dots": "from ...web import x",
    "web3": "import web3",
    "web_underscore": "import web_utils",
    "webvtt_real_pipeline_import": "from pipeline.harvest.webvtt import HttpGet",
    "from_webbrowser": "from webbrowser import open",
    "from_websockets_submodule": "from websockets.client import connect",
    "prefix_of_longer_dotted": "import webapp.web",
    "suffix_web": "import myweb",
    "web_as_last_part": "import os.web",
    "from_other_import_web": "from pipeline import web",
    "from_third_party_import_web": "from flask import web",
    "alias_named_web": "import json as web",
    "pipeline_web_alias_named_web": "import pipeline.web as web",
    "from_alias_named_web": "from pipeline.harvest import webvtt as web",
    "cyrillic_lookalike": "import wеb",
    "docstring": '"""Usage:\n\nimport web\nfrom web import x\n"""\n',
    "multiline_string": "TEXT = '''\nimport web\n'''\n",
    "f_string": 'name = "web"\nline = f"import {name}"\n',
    "bytes_literal": 'x = b"import web"',
    "variable_named_web": "web = 1\nprint(web)\n",
    "function_named_web": "def web() -> None:\n    return None\n",
    "attribute_use": "import pipeline\n\npipeline.web.run()\n",
    "inline_comment": "import os  # import web",
    "website_field": 'website = "https://example.com/web"\n',
    # Out of scope by the spec: dynamic imports are not static imports of `web`.
    "importlib_dynamic": 'import importlib\n\nmod = importlib.import_module("web")\n',
    "dunder_import_dynamic": 'mod = __import__("web")\n',
    "many_lookalikes_together": (
        "import webbrowser\nimport websockets\nimport pipeline.web\n"
        "from pipeline.web import x\nfrom .web import y\nfrom . import web\n"
        '# import web\nz = "import web"\n'
    ),
}


def test_task122_criterion_1_no_web_folder_test_is_gone() -> None:
    source = Path(__file__).read_text(encoding="utf-8")
    absent_assert = 'assert not (REPO_ROOT / "web")' + ".exists()"
    old_test = "def test_criterion_8_" + "no_web_folder"
    assert source.count(absent_assert) == 0, "the web/-is-absent assertion is still here"
    assert source.count(old_test) == 0, "test_criterion_8_no_web_folder is still here"


def test_task122_criterion_1_section_comment_no_longer_says_no_web_folder() -> None:
    source = Path(__file__).read_text(encoding="utf-8")
    assert "; no web/" + " folder;" not in source


@pytest.mark.parametrize("name", sorted(WEB_IMPORT_SOURCES))
def test_task122_criterion_4_absolute_import_of_web_is_flagged(name: str) -> None:
    found = _web_imports(WEB_IMPORT_SOURCES[name])
    assert isinstance(found, list)
    assert found, f"not flagged: {WEB_IMPORT_SOURCES[name]!r}"
    for module in found:
        assert isinstance(module, str)
        assert module == "web" or module.startswith("web."), f"{module!r} is not `web`"


@pytest.mark.parametrize("name", sorted(NOT_WEB_IMPORT_SOURCES))
def test_task122_criterion_5_other_source_is_not_flagged(name: str) -> None:
    assert _web_imports(NOT_WEB_IMPORT_SOURCES[name]) == []


def test_task122_criterion_4_and_5_snippets_do_not_overlap() -> None:
    assert not set(WEB_IMPORT_SOURCES.values()) & set(NOT_WEB_IMPORT_SOURCES.values())


def test_task122_criterion_5_every_clean_snippet_joined_is_still_clean() -> None:
    # Sweep: no combination effect across the not-flagged snippets in one module.
    joined = "\n".join(source for _, source in sorted(NOT_WEB_IMPORT_SOURCES.items()))
    assert _web_imports(joined) == []


def test_task122_criterion_4_each_flagged_snippet_bites_after_the_clean_ones() -> None:
    # Sweep: every flagged form is still caught when it follows all the lookalikes.
    clean = NOT_WEB_IMPORT_SOURCES["many_lookalikes_together"]
    missed = [
        name
        for name, source in sorted(WEB_IMPORT_SOURCES.items())
        if not _web_imports(f"{clean}\n{source}")
    ]
    assert missed == []


def test_task122_criterion_4_helper_gives_the_same_answer_twice() -> None:
    source = WEB_IMPORT_SOURCES["after_other_imports"]
    assert _web_imports(source) == _web_imports(source)


def test_task122_criterion_6_no_pipeline_file_imports_web() -> None:
    package_dir = REPO_ROOT / "pipeline"
    files = sorted(package_dir.rglob("*.py"))
    # The sweep must really cover the package, including modules whose own name
    # starts with "web" (pipeline/harvest/webvtt.py is imported by its siblings).
    assert package_dir / "__init__.py" in files
    assert package_dir / "harvest" / "webvtt.py" in files
    assert len(files) > 20
    offenders = _pipeline_web_importers(package_dir)
    assert offenders == [], f"pipeline/ must not import from web: {offenders}"


def test_task122_criterion_6_sweep_names_the_offending_file(tmp_path: Path) -> None:
    package_dir = tmp_path / "pipeline"
    _write(package_dir / "__init__.py", '__version__ = "0.1.0"\n')
    _write(package_dir / "clean.py", "import webbrowser\nfrom . import web\n")
    _write(package_dir / "_tmp_guard_check.py", "import web\n")
    offenders = _pipeline_web_importers(package_dir)
    assert len(offenders) == 1
    assert "pipeline/_tmp_guard_check.py" in offenders[0]


def test_task122_criterion_6_sweep_reaches_nested_packages(tmp_path: Path) -> None:
    package_dir = tmp_path / "pipeline"
    _write(package_dir / "__init__.py", "")
    _write(package_dir / "steps" / "deep" / "bad.py", "def run() -> None:\n    import web\n")
    _write(package_dir / "steps" / "other.py", "from web import y\n")
    _write(package_dir / "notes.txt", "import web\n")
    offenders = _pipeline_web_importers(package_dir)
    assert len(offenders) == 2
    assert "pipeline/steps/deep/bad.py" in offenders[0]
    assert "pipeline/steps/other.py" in offenders[1]


def test_task122_criterion_6_sweep_on_a_copy_of_the_real_package(tmp_path: Path) -> None:
    # The acceptance check itself: the real pipeline/ plus one bad file, in a temp copy.
    package_dir = tmp_path / "pipeline"
    ignore = shutil.ignore_patterns("__pycache__")
    shutil.copytree(REPO_ROOT / "pipeline", package_dir, ignore=ignore)
    assert _pipeline_web_importers(package_dir) == []
    _write(package_dir / "_tmp_guard_check.py", "import web\n")
    offenders = _pipeline_web_importers(package_dir)
    assert len(offenders) == 1
    assert "pipeline/_tmp_guard_check.py" in offenders[0]
    assert not (REPO_ROOT / "pipeline" / "_tmp_guard_check.py").exists()


def test_task122_criterion_3_sweep_ignores_a_sibling_web_folder(tmp_path: Path) -> None:
    # web/ is another project's folder: whatever is in it, the guard looks only at pipeline/.
    package_dir = tmp_path / "pipeline"
    _write(package_dir / "__init__.py", "")
    _write(package_dir / "web" / "__init__.py", "from . import web\n")
    _write(tmp_path / "web" / "package.json", "{}\n")
    _write(tmp_path / "web" / "app.py", "import pipeline\nimport web\nfrom web.api import x\n")
    _write(tmp_path / "web" / "broken.py", "this is not python (\n")
    assert _pipeline_web_importers(package_dir) == []


# Criteria 2, 3 and 6 end to end: this file, run by pytest in a throwaway copy of the
# files it reads, with and without a web/ folder. The repo's own tree is never touched.

_COPIED_FOR_SCAFFOLD_RUN = (
    ".gitignore",
    ".python-version",
    "pyproject.toml",
    "uv.lock",
    "factory/config.json",
    "factory/CODEBASE.md",
    "tests/__init__.py",
    "tests/test_scaffold.py",
)


def _copy_scaffold_inputs(target: Path) -> Path:
    for name in _COPIED_FOR_SCAFFOLD_RUN:
        destination = target / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO_ROOT / name, destination)
    ignore = shutil.ignore_patterns("__pycache__")
    shutil.copytree(REPO_ROOT / "pipeline", target / "pipeline", ignore=ignore)
    shutil.copytree(REPO_ROOT / "supabase" / "migrations", target / "supabase" / "migrations")
    if (REPO_ROOT / ".github").is_dir():
        shutil.copytree(REPO_ROOT / ".github", target / ".github")
    return target


def _run_scaffold_tests(root: Path) -> subprocess.CompletedProcess[str]:
    # `-k` leaves out the tests that start this run, so the copy never recurses.
    command = [sys.executable, "-m", "pytest", "tests/test_scaffold.py", "-q"]
    command += ["-p", "no:cacheprovider", "-k", "not in_a_copy"]
    return subprocess.run(command, cwd=root, capture_output=True, text=True, timeout=300)


def _failed_count(result: subprocess.CompletedProcess[str]) -> int:
    lines = result.stdout.strip().splitlines()
    found = re.search(r"\b(\d+) failed\b", lines[-1] if lines else "")
    return int(found.group(1)) if found else 0


def test_task122_criterion_2_scaffold_tests_pass_in_a_copy_without_web(tmp_path: Path) -> None:
    root = _copy_scaffold_inputs(tmp_path / "repo")
    assert not (root / "web").exists()
    result = _run_scaffold_tests(root)
    assert result.returncode == 0, result.stdout[-3000:] + result.stderr[-1000:]


def test_task122_criterion_3_scaffold_tests_pass_in_a_copy_with_web_package_json(
    tmp_path: Path,
) -> None:
    root = _copy_scaffold_inputs(tmp_path / "repo")
    _write(root / "web" / "package.json", "")
    result = _run_scaffold_tests(root)
    assert result.returncode == 0, result.stdout[-3000:] + result.stderr[-1000:]


def test_task122_criterion_3_scaffold_tests_pass_in_a_copy_with_web_app_py(tmp_path: Path) -> None:
    root = _copy_scaffold_inputs(tmp_path / "repo")
    _write(root / "web" / "package.json", "")
    _write(root / "web" / "app.py", "import pipeline\n")
    result = _run_scaffold_tests(root)
    assert result.returncode == 0, result.stdout[-3000:] + result.stderr[-1000:]


def test_task122_criterion_6_scaffold_tests_fail_in_a_copy_with_a_bad_pipeline_file(
    tmp_path: Path,
) -> None:
    root = _copy_scaffold_inputs(tmp_path / "repo")
    _write(root / "pipeline" / "_tmp_guard_check.py", "import web\n")
    result = _run_scaffold_tests(root)
    assert result.returncode == 1, result.stdout[-3000:] + result.stderr[-1000:]
    assert "_tmp_guard_check.py" in result.stdout
    # Only the sweep over the real pipeline/ fails, not the rest of the file.
    assert 1 <= _failed_count(result) <= 3, result.stdout[-3000:]


# Criterion 7: CODEBASE.md describes the new guard and who owns web/.


def _codebase_text() -> str:
    return (REPO_ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")


def _flat(text: str) -> str:
    return " ".join(text.split())


def test_task122_criterion_7_codebase_drops_the_old_web_statements() -> None:
    text = _codebase_text()
    assert text.count("that `web/` does not " + "exist") == 0
    assert _flat(text).count("that `web/` does not " + "exist") == 0
    assert [line for line in text.splitlines() if line.startswith("Not present: `web/`")] == []


def test_task122_criterion_7_codebase_says_scaffold_test_guards_imports_from_web() -> None:
    # The bullet on what test_scaffold.py guards (section 6, Conventions) names the new check.
    bullets = [
        _flat(bullet)
        for bullet in re.split(r"\n(?=- |#)", _codebase_text())
        if "`test_scaffold.py` checks" in _flat(bullet)
    ]
    assert len(bullets) == 1, "expected one bullet saying what `test_scaffold.py` checks"
    sentence = bullets[0].split("`test_pipeline_workflow.py`")[0]
    assert "`pipeline/`" in sentence
    assert "`web`" in sentence
    assert "import" in sentence


def test_task122_criterion_7_codebase_says_web_belongs_to_nyc_cafe_web() -> None:
    paragraphs = [_flat(part) for part in re.split(r"\n\s*\n", _codebase_text())]
    owned = [part for part in paragraphs if "`web/`" in part and "nyc-cafe-web" in part]
    assert owned, "no paragraph of CODEBASE.md says `web/` belongs to nyc-cafe-web"
    assert any("factory/PROJECTS.md" in part for part in owned)
