"""Acceptance tests for task 3: the ``python -m pipeline`` step runner.

Public interface assumed (from the task spec):

    pipeline.cli.main(argv, *, env=None, client_factory=get_client) -> int

``env`` is the environment mapping the runner reads (settings and
``GITHUB_STEP_SUMMARY``); ``client_factory(settings)`` builds the Supabase client.
Every test passes a fake factory returning the fake client from
``tests/test_healthcheck.py``. No network, no real key.
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from tests.test_healthcheck import REAL_COUNTS, make_client

REPO_ROOT = Path(__file__).resolve().parent.parent
SECRET = "super-secret"
URL = "https://example.supabase.co"
RAISING_STEP = "_test_raises_boom"
LEAKING_STEP = "_test_raises_with_key"
JSON_KEYS = {"step", "ok", "summary", "data", "duration_seconds"}


@dataclass
class FakeFactory:
    """Records each call and returns a fake client with the given counts."""

    counts: Mapping[str, int | None]
    calls: list[Any] = field(default_factory=list)

    def __call__(self, settings: Any) -> Any:
        self.calls.append(settings)
        return make_client(self.counts)


def valid_env(**extra: str) -> dict[str, str]:
    return {"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": SECRET, **extra}


@pytest.fixture(autouse=True)
def _offline_and_clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """No Supabase vars or step summary from the real environment, and no network."""
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


@pytest.fixture
def temp_steps() -> Iterator[None]:
    """Register steps that raise, then restore the global registry exactly."""
    from pipeline.steps import STEPS, StepResult, step

    before = dict(STEPS)

    @step(RAISING_STEP)
    def _raises(ctx: Any) -> StepResult:
        raise RuntimeError("boom")

    @step(LEAKING_STEP)
    def _leaks(ctx: Any) -> StepResult:
        raise RuntimeError(f"boom with key {ctx.settings.supabase_service_key}")

    try:
        yield
    finally:
        STEPS.clear()
        STEPS.update(before)


def run_main(
    argv: list[str],
    capsys: pytest.CaptureFixture[str],
    *,
    env: dict[str, str],
    factory: Callable[[Any], Any],
) -> tuple[int, str, str]:
    from pipeline.cli import main

    code = main(argv, env=env, client_factory=factory)
    out, err = capsys.readouterr()
    return code, out, err


def single_json_line(out: str) -> dict[str, Any]:
    lines = out.splitlines()
    assert len(lines) == 1, f"expected exactly one stdout line, got {lines!r}"
    parsed = json.loads(lines[0])
    assert isinstance(parsed, dict)
    assert set(parsed) == JSON_KEYS, parsed
    return parsed


# Criterion 1: list returns 0, prints healthcheck, needs no environment.


def test_criterion_1_list_prints_healthcheck_with_no_env(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory(REAL_COUNTS)

    code, out, _ = run_main(["list"], capsys, env={}, factory=factory)

    assert code == 0
    assert "healthcheck" in out.splitlines()
    assert factory.calls == []


def test_criterion_1_list_is_sorted_one_per_line(
    capsys: pytest.CaptureFixture[str], temp_steps: None
) -> None:
    code, out, _ = run_main(["list"], capsys, env={}, factory=FakeFactory(REAL_COUNTS))

    names = [line for line in out.splitlines() if line.strip()]
    assert code == 0
    assert names == sorted(names)
    assert {"healthcheck", RAISING_STEP, LEAKING_STEP} <= set(names)


def test_criterion_1_list_with_default_env_and_no_vars(
    capsys: pytest.CaptureFixture[str],
) -> None:
    from pipeline.cli import main

    assert "SUPABASE_URL" not in os.environ
    assert main(["list"]) == 0
    assert "healthcheck" in capsys.readouterr().out.splitlines()


# Criterion 2: a healthy run returns 0 and prints exactly one JSON line.


def test_criterion_2_run_healthcheck_healthy_prints_one_json_line(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory(REAL_COUNTS)

    code, out, _ = run_main(["run", "healthcheck"], capsys, env=valid_env(), factory=factory)

    assert code == 0
    payload = single_json_line(out)
    assert payload["step"] == "healthcheck"
    assert payload["ok"] is True
    assert payload["data"]["counts"]["cafes"] == REAL_COUNTS["cafes"]
    assert isinstance(payload["summary"], str)
    assert isinstance(payload["duration_seconds"], int | float)
    assert payload["duration_seconds"] >= 0


def test_criterion_2_client_factory_gets_settings_from_env(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory(REAL_COUNTS)

    run_main(["run", "healthcheck"], capsys, env=valid_env(), factory=factory)

    assert len(factory.calls) == 1
    assert factory.calls[0].supabase_url == URL
    assert factory.calls[0].supabase_service_key == SECRET


# Criterion 3: 0 cafes returns 1 and ok is false.


def test_criterion_3_zero_cafes_returns_1_and_ok_false(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory({**REAL_COUNTS, "cafes": 0})

    code, out, _ = run_main(["run", "healthcheck"], capsys, env=valid_env(), factory=factory)

    assert code == 1
    payload = single_json_line(out)
    assert payload["step"] == "healthcheck"
    assert payload["ok"] is False


# Criterion 4: a step raising RuntimeError("boom") returns 1, reports on stderr
# and still prints the JSON line.


def test_criterion_4_raising_step_returns_1_and_reports(
    capsys: pytest.CaptureFixture[str], temp_steps: None
) -> None:
    code, out, err = run_main(
        ["run", RAISING_STEP], capsys, env=valid_env(), factory=FakeFactory(REAL_COUNTS)
    )

    assert code == 1
    assert "RuntimeError" in err
    assert "boom" in err
    payload = single_json_line(out)
    assert payload["step"] == RAISING_STEP
    assert payload["ok"] is False
    assert "RuntimeError" in payload["summary"]
    assert "boom" in payload["summary"]


def test_criterion_4_temp_steps_are_not_left_registered() -> None:
    from pipeline.steps import STEPS

    assert RAISING_STEP not in STEPS
    assert LEAKING_STEP not in STEPS


# Criterion 5: an unknown step returns 2 and stderr lists the valid steps.


def test_criterion_5_unknown_step_returns_2_and_lists_steps(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, out, err = run_main(
        ["run", "nope"], capsys, env=valid_env(), factory=FakeFactory(REAL_COUNTS)
    )

    assert code == 2
    assert "healthcheck" in err


@pytest.mark.parametrize("argv", [[], ["run"], ["frobnicate"]])
def test_criterion_5_bad_usage_exits_2(argv: list[str], capsys: pytest.CaptureFixture[str]) -> None:
    from pipeline.cli import main

    factory = FakeFactory(REAL_COUNTS)
    try:
        code: Any = main(argv, env=valid_env(), client_factory=factory)
    except SystemExit as exc:  # argparse style; `sys.exit(main())` behaves the same
        code = exc.code

    assert code == 2
    assert factory.calls == []


# Criterion 6: empty env returns 3, names both variables, never builds a client.


def test_criterion_6_missing_settings_returns_3_and_names_vars(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory(REAL_COUNTS)

    code, _, err = run_main(["run", "healthcheck"], capsys, env={}, factory=factory)

    assert code == 3
    assert "SUPABASE_URL" in err
    assert "SUPABASE_SERVICE_KEY" in err
    assert factory.calls == []


def test_criterion_6_one_missing_variable_returns_3(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory(REAL_COUNTS)

    code, _, err = run_main(
        ["run", "healthcheck"], capsys, env={"SUPABASE_URL": URL}, factory=factory
    )

    assert code == 3
    assert "SUPABASE_SERVICE_KEY" in err
    assert factory.calls == []


# Criterion 7: GITHUB_STEP_SUMMARY gets a Markdown summary appended.


def test_criterion_7_step_summary_is_appended(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    summary = tmp_path / "step_summary.md"
    summary.write_text("previous content\n", encoding="utf-8")

    code, _, _ = run_main(
        ["run", "healthcheck"],
        capsys,
        env=valid_env(GITHUB_STEP_SUMMARY=str(summary)),
        factory=FakeFactory(REAL_COUNTS),
    )

    text = summary.read_text(encoding="utf-8")
    assert code == 0
    assert text.startswith("previous content\n"), "summary must append, not overwrite"
    added = text[len("previous content\n") :]
    assert "healthcheck" in added
    assert str(REAL_COUNTS["cafes"]) in added


def test_criterion_7_no_summary_file_when_var_unset(
    capsys: pytest.CaptureFixture[str], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.chdir(tmp_path)

    code, _, _ = run_main(
        ["run", "healthcheck"], capsys, env=valid_env(), factory=FakeFactory(REAL_COUNTS)
    )

    assert code == 0
    assert list(tmp_path.iterdir()) == []


# Criterion 9: the key never appears in stdout, stderr or the summary file.


@pytest.mark.parametrize(
    ("case", "argv", "counts", "expected_code"),
    [
        ("success", ["run", "healthcheck"], REAL_COUNTS, 0),
        ("failure", ["run", "healthcheck"], {**REAL_COUNTS, "cafes": 0}, 1),
        ("exception", ["run", RAISING_STEP], REAL_COUNTS, 1),
        ("exception_leaking_key", ["run", LEAKING_STEP], REAL_COUNTS, 1),
    ],
)
def test_criterion_9_key_never_printed_or_written(
    case: str,
    argv: list[str],
    counts: Mapping[str, int | None],
    expected_code: int,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
    temp_steps: None,
) -> None:
    summary = tmp_path / "step_summary.md"
    summary.touch()

    code, out, err = run_main(
        argv,
        capsys,
        env=valid_env(GITHUB_STEP_SUMMARY=str(summary)),
        factory=FakeFactory(counts),
    )

    assert code == expected_code, case
    assert SECRET not in out, case
    assert SECRET not in err, case
    assert SECRET not in summary.read_text(encoding="utf-8"), case
    single_json_line(out)


# Spec: `python -m pipeline list` works as a module from the repo root.


def test_spec_python_m_pipeline_list_subprocess() -> None:
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in {"SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"}
    }
    proc = subprocess.run(
        [sys.executable, "-m", "pipeline", "list"],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )

    assert proc.returncode == 0, proc.stderr
    assert "healthcheck" in proc.stdout.splitlines()


# ---------------------------------------------------------------------------
# Task 17: `run` always prints exactly one valid JSON line.
#
# Each test registers a temporary step through the `task17_steps` fixture, which
# restores the global STEPS registry exactly afterwards.
# ---------------------------------------------------------------------------

NONE_STEP = "_test_returns_none"
DICT_STEP = "_test_returns_dict"
NAN_STEP = "_test_data_nan"
NESTED_NAN_STEP = "_test_data_nested_nan"
INF_STEP = "_test_data_inf"
CIRCULAR_STEP = "_test_data_circular"
ECHO_KEY_STEP = "_test_echoes_key"
RAISE_KEY_STEP = "_test_raises_with_escaped_key"
BAD_STR_STEP = "_test_data_raising_str"
RAISE_BAD_STR_STEP = "_test_raises_exception_with_raising_str"
TASK17_STEPS = (
    NONE_STEP,
    DICT_STEP,
    NAN_STEP,
    NESTED_NAN_STEP,
    INF_STEP,
    CIRCULAR_STEP,
    ECHO_KEY_STEP,
    RAISE_KEY_STEP,
    BAD_STR_STEP,
    RAISE_BAD_STR_STEP,
)


class _RaisingStr:
    """An object JSON can only encode via ``default=str``, whose ``__str__`` raises."""

    def __str__(self) -> str:
        raise RuntimeError("str exploded")

    def __repr__(self) -> str:
        raise RuntimeError("repr exploded")


class _UnprintableError(RuntimeError):
    """An exception whose ``__str__`` raises, so ``str(exc)`` cannot describe it."""

    def __str__(self) -> str:
        raise RuntimeError("exception str exploded")


# A key whose JSON-escaped form differs from its raw form: `k"ey\with-quote`.
ESCAPING_SECRET = 'k"ey\\with-quote'


@pytest.fixture
def task17_steps() -> Iterator[None]:
    """Register misbehaving steps, then restore the global registry exactly."""
    from pipeline.steps import STEPS, StepResult, step

    before = dict(STEPS)
    snapshot = {k: id(v) for k, v in STEPS.items()}

    @step(NONE_STEP)
    def _returns_none(ctx: Any) -> Any:
        return None

    @step(DICT_STEP)
    def _returns_dict(ctx: Any) -> Any:
        return {"ok": True, "summary": "not a StepResult", "data": {}}

    @step(NAN_STEP)
    def _nan(ctx: Any) -> StepResult:
        return StepResult(ok=True, summary="has NaN", data={"value": float("nan")})

    @step(NESTED_NAN_STEP)
    def _nested_nan(ctx: Any) -> StepResult:
        return StepResult(ok=True, summary="nested NaN", data={"rows": [{"score": float("nan")}]})

    @step(INF_STEP)
    def _inf(ctx: Any) -> StepResult:
        return StepResult(ok=True, summary="has inf", data={"value": float("inf")})

    @step(CIRCULAR_STEP)
    def _circular(ctx: Any) -> StepResult:
        data: dict[str, object] = {}
        data["self"] = data
        return StepResult(ok=True, summary="circular", data=data)

    @step(ECHO_KEY_STEP)
    def _echo_key(ctx: Any) -> StepResult:
        key = ctx.settings.supabase_service_key
        return StepResult(
            ok=True,
            summary=f"key is {key}",
            data={"echo": key, "nested": [key], key: "as a dict key"},
        )

    @step(RAISE_KEY_STEP)
    def _raise_key(ctx: Any) -> StepResult:
        raise RuntimeError(f"boom with key {ctx.settings.supabase_service_key}")

    @step(BAD_STR_STEP)
    def _bad_str(ctx: Any) -> StepResult:
        return StepResult(ok=True, summary="bad str", data={"thing": _RaisingStr()})

    @step(RAISE_BAD_STR_STEP)
    def _raise_bad_str(ctx: Any) -> StepResult:
        raise _UnprintableError

    # Registration really changed the registry, so the restore below has work to do.
    assert set(STEPS) == set(before) | set(TASK17_STEPS)
    try:
        yield
    finally:
        STEPS.clear()
        STEPS.update(before)
        # Task 21 criterion 2: the registry is restored exactly on teardown. Compare
        # against an independent snapshot (names and function identities taken before
        # registration) through a fresh module lookup, so a rebound or mutated registry
        # is caught instead of comparing ``before`` with itself.
        import pipeline.steps

        assert pipeline.steps.STEPS is STEPS
        assert {k: id(v) for k, v in pipeline.steps.STEPS.items()} == snapshot
        for name in TASK17_STEPS:
            assert name not in pipeline.steps.STEPS


def _reject_constant(name: str) -> Any:
    raise ValueError(f"non-standard JSON constant {name!r} in output")


def strict_single_json_line(out: str) -> dict[str, Any]:
    """Exactly one stdout line, valid strict JSON (no NaN/Infinity), with the usual keys."""
    lines = out.splitlines()
    assert len(lines) == 1, f"expected exactly one stdout line, got {lines!r}"
    parsed = json.loads(lines[0], parse_constant=_reject_constant)
    assert isinstance(parsed, dict)
    assert set(parsed) == JSON_KEYS, parsed
    return parsed


def run_main_no_raise(
    argv: list[str], capsys: pytest.CaptureFixture[str], env: dict[str, str]
) -> tuple[int, str, str]:
    """Like ``run_main`` but fails the test (instead of erroring) if ``main`` raises."""
    from pipeline.cli import main

    try:
        code = main(argv, env=env, client_factory=FakeFactory(REAL_COUNTS))
    except Exception as exc:  # the CLI must never crash with a traceback
        out, err = capsys.readouterr()
        pytest.fail(f"main raised {type(exc).__name__}: {exc}\nstdout={out!r}")
    out, err = capsys.readouterr()
    return code, out, err


# Task 17 criterion 1: a step returning None exits 1 and prints one JSON line, ok false.


def test_task17_criterion_1_step_returning_none_exits_1_with_one_json_line(
    capsys: pytest.CaptureFixture[str], task17_steps: None
) -> None:
    code, out, _ = run_main_no_raise(["run", NONE_STEP], capsys, valid_env())

    assert code == 1
    payload = strict_single_json_line(out)
    assert payload["step"] == NONE_STEP
    assert payload["ok"] is False
    assert isinstance(payload["summary"], str)
    assert payload["summary"]


def test_task17_criterion_1_step_returning_non_stepresult_exits_1(
    capsys: pytest.CaptureFixture[str], task17_steps: None
) -> None:
    code, out, _ = run_main_no_raise(["run", DICT_STEP], capsys, valid_env())

    assert code == 1
    payload = strict_single_json_line(out)
    assert payload["step"] == DICT_STEP
    assert payload["ok"] is False


def test_task17_criterion_1_none_with_step_summary_still_one_json_line(
    capsys: pytest.CaptureFixture[str], task17_steps: None, tmp_path: Path
) -> None:
    summary = tmp_path / "step_summary.md"
    summary.touch()

    code, out, _ = run_main_no_raise(
        ["run", NONE_STEP], capsys, valid_env(GITHUB_STEP_SUMMARY=str(summary))
    )

    assert code == 1
    assert strict_single_json_line(out)["ok"] is False


# Task 17 criterion 2: NaN or a circular reference in data exits 1 and prints one
# valid (strict) JSON line.


@pytest.mark.parametrize("name", [NAN_STEP, NESTED_NAN_STEP, INF_STEP])
def test_task17_criterion_2_nan_in_data_exits_1_with_strict_json_line(
    name: str, capsys: pytest.CaptureFixture[str], task17_steps: None
) -> None:
    code, out, _ = run_main_no_raise(["run", name], capsys, valid_env())

    assert code == 1
    assert "NaN" not in out
    assert "Infinity" not in out
    payload = strict_single_json_line(out)
    assert payload["step"] == name
    assert payload["ok"] is False


def test_task17_criterion_2_circular_data_exits_1_with_one_json_line(
    capsys: pytest.CaptureFixture[str], task17_steps: None
) -> None:
    code, out, _ = run_main_no_raise(["run", CIRCULAR_STEP], capsys, valid_env())

    assert code == 1
    payload = strict_single_json_line(out)
    assert payload["step"] == CIRCULAR_STEP
    assert payload["ok"] is False


def test_task17_criterion_2_circular_data_with_step_summary(
    capsys: pytest.CaptureFixture[str], task17_steps: None, tmp_path: Path
) -> None:
    summary = tmp_path / "step_summary.md"
    summary.touch()

    code, out, _ = run_main_no_raise(
        ["run", CIRCULAR_STEP], capsys, valid_env(GITHUB_STEP_SUMMARY=str(summary))
    )

    assert code == 1
    assert strict_single_json_line(out)["ok"] is False


# Task 17 criterion 3: redaction of a key containing `"` and `\` in the JSON line.


def test_task17_criterion_3_redact_removes_raw_and_json_escaped_key() -> None:
    from pipeline.cli import _redact

    escaped = json.dumps(ESCAPING_SECRET)[1:-1]
    assert escaped != ESCAPING_SECRET  # the escaped branch is really exercised
    text = f"raw={ESCAPING_SECRET} escaped={escaped}"

    redacted = _redact(text, ESCAPING_SECRET)

    assert ESCAPING_SECRET not in redacted
    assert escaped not in redacted
    assert redacted.startswith("raw=")


@pytest.mark.parametrize(("name", "expected_code"), [(ECHO_KEY_STEP, 0), (RAISE_KEY_STEP, 1)])
def test_task17_criterion_3_escaping_key_absent_from_json_line(
    name: str,
    expected_code: int,
    capsys: pytest.CaptureFixture[str],
    task17_steps: None,
    tmp_path: Path,
) -> None:
    summary = tmp_path / "step_summary.md"
    summary.touch()
    env = {
        "SUPABASE_URL": URL,
        "SUPABASE_SERVICE_KEY": ESCAPING_SECRET,
        "GITHUB_STEP_SUMMARY": str(summary),
    }
    escaped = json.dumps(ESCAPING_SECRET)[1:-1]

    code, out, err = run_main_no_raise(["run", name], capsys, env)

    assert code == expected_code
    assert ESCAPING_SECRET not in out
    assert escaped not in out
    assert ESCAPING_SECRET not in err
    assert escaped not in err
    written = summary.read_text(encoding="utf-8")
    assert ESCAPING_SECRET not in written
    assert escaped not in written
    payload = strict_single_json_line(out)
    assert payload["step"] == name


# Task 21 criterion 1: an object in data whose __str__ raises exits 1 and prints
# exactly one strict JSON line with ok false.


def test_task21_criterion_1_data_with_raising_str_exits_1_with_one_json_line(
    capsys: pytest.CaptureFixture[str], task17_steps: None
) -> None:
    code, out, _ = run_main_no_raise(["run", BAD_STR_STEP], capsys, valid_env())

    assert code == 1
    payload = strict_single_json_line(out)
    assert payload["step"] == BAD_STR_STEP
    assert payload["ok"] is False


def test_task21_criterion_1_raising_str_with_step_summary(
    capsys: pytest.CaptureFixture[str], task17_steps: None, tmp_path: Path
) -> None:
    summary = tmp_path / "step_summary.md"
    summary.touch()

    code, out, _ = run_main_no_raise(
        ["run", BAD_STR_STEP], capsys, valid_env(GITHUB_STEP_SUMMARY=str(summary))
    )

    assert code == 1
    payload = strict_single_json_line(out)
    assert payload["step"] == BAD_STR_STEP
    assert payload["ok"] is False


def test_task21_step_raising_exception_with_raising_str_exits_1_with_one_json_line(
    capsys: pytest.CaptureFixture[str], task17_steps: None
) -> None:
    code, out, err = run_main_no_raise(["run", RAISE_BAD_STR_STEP], capsys, valid_env())

    assert code == 1
    payload = strict_single_json_line(out)
    assert payload["step"] == RAISE_BAD_STR_STEP
    assert payload["ok"] is False
    assert "_UnprintableError" in err
