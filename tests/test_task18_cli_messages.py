"""Acceptance tests for task 18: clearer CLI and step-summary messages.

Spec behaviours, each with tests below (criterion 1), and the key never appearing in
any new output (criterion 2):

- A: on ``ok=false`` print one plain stderr line ``"<step> failed: <summary>"``.
- B: on a raised exception print a redacted traceback to stderr (the key value is
  replaced, in every form a traceback can show it).
- C: the missing-settings message says how to set the variables (shell or GitHub
  Actions secrets).
- D: ``--help`` lists the valid steps and the exit codes.
- E: the step summary shows every product table, with ``error`` for a failed count.
- F: the step summary escapes ``|`` and quotes the summary text (Markdown blockquote).

Everything goes through ``pipeline.cli.main`` with a fake client: no network, no real
key, no Supabase writes.
"""

from __future__ import annotations

import json
import re
import socket
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from tests.test_healthcheck import REAL_COUNTS, make_client

SECRET = "sk-task18-SECRETVALUE"
# A key whose JSON-escaped and repr() forms both differ from its raw form.
ESCAPING_SECRET = 'k"ey\\task18-with-quote'
ESCAPING_TAIL = "task18-with-quote"  # present in every encoded form of ESCAPING_SECRET
URL = "https://example.supabase.co"
REDACTED = "[REDACTED]"
PRODUCT_TABLES = ("cafes", "content_creators", "documents", "cafe_mentions")

FAIL_STEP = "_t18_fails"
FAIL_MULTILINE_STEP = "_t18_fails_multiline"
FAIL_KEY_STEP = "_t18_fails_with_key"
RAISE_STEP = "_t18_raises_chained_with_key"
RAISE_KEYERROR_STEP = "_t18_raises_keyerror_with_key"
PIPE_STEP = "_t18_pipes"
T18_STEPS = (
    FAIL_STEP,
    FAIL_MULTILINE_STEP,
    FAIL_KEY_STEP,
    RAISE_STEP,
    RAISE_KEYERROR_STEP,
    PIPE_STEP,
)

FAIL_SUMMARY = "2 of 4 sources unreadable"


@dataclass
class FakeFactory:
    counts: Mapping[str, int | None]
    errors: dict[str, Exception] = field(default_factory=dict)
    calls: list[Any] = field(default_factory=list)

    def __call__(self, settings: Any) -> Any:
        self.calls.append(settings)
        return make_client(self.counts, self.errors)


def valid_env(key: str = SECRET, **extra: str) -> dict[str, str]:
    return {"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": key, **extra}


@pytest.fixture(autouse=True)
def _offline_and_clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _inner_helper_that_raises(key: str) -> None:
    try:
        raise ValueError(f"cause mentions {key}")
    except ValueError as cause:
        raise RuntimeError(f"boom with key {key}") from cause


@pytest.fixture
def t18_steps() -> Iterator[None]:
    """Register task 18 test steps, then restore the global registry exactly."""
    import pipeline.cli  # noqa: F401 - registers the built-in steps before the snapshot
    from pipeline.steps import STEPS, StepResult, step

    before = dict(STEPS)

    @step(FAIL_STEP)
    def _fails(ctx: Any) -> StepResult:
        return StepResult(ok=False, summary=FAIL_SUMMARY, data={})

    @step(FAIL_MULTILINE_STEP)
    def _fails_multiline(ctx: Any) -> StepResult:
        return StepResult(ok=False, summary="first line\nsecond line", data={})

    @step(FAIL_KEY_STEP)
    def _fails_key(ctx: Any) -> StepResult:
        return StepResult(
            ok=False, summary=f"rejected key {ctx.settings.supabase_service_key}", data={}
        )

    @step(RAISE_STEP)
    def _raises(ctx: Any) -> StepResult:
        _inner_helper_that_raises(ctx.settings.supabase_service_key)
        raise AssertionError("unreachable")

    @step(RAISE_KEYERROR_STEP)
    def _raises_keyerror(ctx: Any) -> StepResult:
        raise KeyError(ctx.settings.supabase_service_key)

    @step(PIPE_STEP)
    def _pipes(ctx: Any) -> StepResult:
        return StepResult(
            ok=True,
            summary="# not a heading | has a pipe\nsecond | line",
            data={"counts": {"weird|table": 5}},
        )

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
    factory: FakeFactory | None = None,
) -> tuple[int, str, str]:
    from pipeline.cli import main

    code = main(argv, env=env, client_factory=factory or FakeFactory(REAL_COUNTS))
    out, err = capsys.readouterr()
    return code, out, err


def json_line(out: str) -> dict[str, Any]:
    lines = out.splitlines()
    assert len(lines) == 1, f"expected exactly one stdout line, got {lines!r}"
    parsed = json.loads(lines[0])
    assert isinstance(parsed, dict)
    return parsed


def assert_no_secret_form(text: str, key: str) -> None:
    """``key`` is absent raw, JSON-escaped and repr()-escaped."""
    forms = {key, json.dumps(key)[1:-1], repr(key)[1:-1], json.dumps(repr(key))[1:-1]}
    for form in forms:
        assert form not in text, f"key leaked as {form!r} in {text!r}"


def table_rows(markdown: str) -> list[list[str]]:
    """Cells of every Markdown table row, split on unescaped pipes."""
    rows: list[list[str]] = []
    for line in markdown.splitlines():
        stripped = line.strip()
        if not stripped.startswith("|"):
            continue
        cells = re.split(r"(?<!\\)\|", stripped)[1:-1]
        cells = [c.strip() for c in cells]
        if all(set(c) <= set("-: ") for c in cells):
            continue  # delimiter row
        rows.append(cells)
    return rows


def row_for(rows: list[list[str]], name: str) -> list[str]:
    for cells in rows:
        if cells and cells[0].strip("`*") == name:
            return cells
    raise AssertionError(f"no table row for {name!r} in {rows!r}")


# ---------------------------------------------------------------------------------------
# A: on ok=false, one plain stderr line "<step> failed: <summary>".


def test_criterion_1a_ok_false_prints_one_plain_failed_line(
    capsys: pytest.CaptureFixture[str], t18_steps: None
) -> None:
    code, out, err = run_main(["run", FAIL_STEP], capsys, env=valid_env())

    assert code == 1
    assert json_line(out)["ok"] is False
    assert err.splitlines() == [f"{FAIL_STEP} failed: {FAIL_SUMMARY}"]


def test_criterion_1a_healthcheck_zero_cafes_prints_failed_line_with_its_summary(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory({**REAL_COUNTS, "cafes": 0})

    code, out, err = run_main(["run", "healthcheck"], capsys, env=valid_env(), factory=factory)

    assert code == 1
    summary = json_line(out)["summary"]
    assert err.splitlines() == [f"healthcheck failed: {summary}"]


def test_criterion_1a_multiline_summary_still_one_stderr_line(
    capsys: pytest.CaptureFixture[str], t18_steps: None
) -> None:
    code, _, err = run_main(["run", FAIL_MULTILINE_STEP], capsys, env=valid_env())

    assert code == 1
    lines = err.splitlines()
    assert len(lines) == 1, lines
    assert lines[0].startswith(f"{FAIL_MULTILINE_STEP} failed: ")
    assert "first line" in lines[0] and "second line" in lines[0]


def test_criterion_1a_ok_true_prints_nothing_on_stderr(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, _, err = run_main(["run", "healthcheck"], capsys, env=valid_env())

    assert code == 0
    assert err == ""


def test_criterion_2_failed_line_redacts_key(
    capsys: pytest.CaptureFixture[str], t18_steps: None
) -> None:
    code, out, err = run_main(["run", FAIL_KEY_STEP], capsys, env=valid_env())

    assert code == 1
    assert err.splitlines() == [f"{FAIL_KEY_STEP} failed: rejected key {REDACTED}"]
    assert SECRET not in err
    assert SECRET not in out


# ---------------------------------------------------------------------------------------
# B: on a raised exception, a redacted traceback on stderr.


def test_criterion_1b_raised_exception_prints_traceback(
    capsys: pytest.CaptureFixture[str], t18_steps: None
) -> None:
    code, out, err = run_main(["run", RAISE_STEP], capsys, env=valid_env())

    assert code == 1
    assert json_line(out)["ok"] is False
    assert "Traceback (most recent call last)" in err
    # A real traceback: it names the frame that raised and the chained cause.
    assert "_inner_helper_that_raises" in err
    assert "RuntimeError" in err
    assert "ValueError" in err


def test_criterion_2_traceback_replaces_key_with_redacted_marker(
    capsys: pytest.CaptureFixture[str], t18_steps: None
) -> None:
    code, out, err = run_main(["run", RAISE_STEP], capsys, env=valid_env())

    assert code == 1
    assert "Traceback (most recent call last)" in err
    assert SECRET not in err
    assert SECRET not in out
    assert f"boom with key {REDACTED}" in err
    assert f"cause mentions {REDACTED}" in err


def test_criterion_2_traceback_never_prints_escaping_key_in_any_form(
    capsys: pytest.CaptureFixture[str], t18_steps: None, tmp_path: Path
) -> None:
    """KeyError shows its argument via repr(), so the key appears repr-escaped."""
    summary_file = tmp_path / "summary.md"
    code, out, err = run_main(
        ["run", RAISE_KEYERROR_STEP],
        capsys,
        env=valid_env(key=ESCAPING_SECRET, GITHUB_STEP_SUMMARY=str(summary_file)),
    )

    assert code == 1
    assert "Traceback (most recent call last)" in err
    assert "KeyError" in err
    for text in (err, out, summary_file.read_text(encoding="utf-8")):
        assert_no_secret_form(text, ESCAPING_SECRET)
        assert ESCAPING_TAIL not in text
    assert REDACTED in err


# ---------------------------------------------------------------------------------------
# C: the missing-settings message says how to set the variables.


def test_criterion_1c_missing_settings_explains_shell_and_actions_secrets(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = FakeFactory(REAL_COUNTS)

    code, out, err = run_main(["run", "healthcheck"], capsys, env={}, factory=factory)

    assert code == 3
    assert factory.calls == []
    assert out == ""
    lower = err.lower()
    assert "SUPABASE_URL" in err and "SUPABASE_SERVICE_KEY" in err
    assert "export SUPABASE_" in err or "shell" in lower, err
    assert "actions" in lower and "secret" in lower, err


def test_criterion_2_missing_settings_message_never_shows_present_key(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, out, err = run_main(["run", "healthcheck"], capsys, env={"SUPABASE_SERVICE_KEY": SECRET})

    assert code == 3
    assert "SUPABASE_URL" in err
    assert "actions" in err.lower() and "secret" in err.lower()
    assert SECRET not in err
    assert SECRET not in out


# ---------------------------------------------------------------------------------------
# D: --help lists the valid steps and the exit codes.

EXIT_CODE_WORDS = {
    0: ("ok", "success", "passed"),
    1: ("fail",),
    2: ("usage", "unknown"),
    3: ("missing", "setting"),
}


@pytest.mark.parametrize("flag", ["--help", "-h"])
def test_criterion_1d_help_lists_valid_steps(
    flag: str, capsys: pytest.CaptureFixture[str], t18_steps: None
) -> None:
    from pipeline.steps import STEPS

    factory = FakeFactory(REAL_COUNTS)
    code, out, _ = run_main([flag], capsys, env={}, factory=factory)

    assert code == 0
    assert factory.calls == []
    for name in ("healthcheck", "osm_refresh", "overture_refresh", *T18_STEPS):
        assert name in STEPS
        assert name in out, f"{name} missing from help:\n{out}"


@pytest.mark.parametrize("flag", ["--help", "-h"])
def test_criterion_1d_help_lists_exit_codes(flag: str, capsys: pytest.CaptureFixture[str]) -> None:
    code, out, _ = run_main([flag], capsys, env={})

    assert code == 0
    assert "exit" in out.lower()
    lines = out.lower().splitlines()
    for exit_code, words in EXIT_CODE_WORDS.items():
        assert any(
            re.search(rf"\b{exit_code}\b", line) and any(w in line for w in words) for line in lines
        ), f"exit code {exit_code} not explained in help:\n{out}"


# ---------------------------------------------------------------------------------------
# E: the step summary shows every product table, with "error" for a failed count.


def test_criterion_1e_summary_table_lists_every_product_table_when_healthy(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    code, _, _ = run_main(
        ["run", "healthcheck"], capsys, env=valid_env(GITHUB_STEP_SUMMARY=str(summary_file))
    )

    assert code == 0
    rows = table_rows(summary_file.read_text(encoding="utf-8"))
    for table in PRODUCT_TABLES:
        assert row_for(rows, table)[1:] == [str(REAL_COUNTS[table])]


@pytest.mark.parametrize("failed", ["documents", "cafes"])
def test_criterion_1e_failed_count_shows_error_row(
    failed: str, capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    factory = FakeFactory(REAL_COUNTS, errors={failed: RuntimeError(f"down {SECRET}")})

    code, _, _ = run_main(
        ["run", "healthcheck"],
        capsys,
        env=valid_env(GITHUB_STEP_SUMMARY=str(summary_file)),
        factory=factory,
    )

    text = summary_file.read_text(encoding="utf-8")
    assert code == 1
    rows = table_rows(text)
    for table in PRODUCT_TABLES:
        cells = row_for(rows, table)
        if table == failed:
            assert any("error" in c.lower() for c in cells[1:]), cells
        else:
            assert str(REAL_COUNTS[table]) in cells[1:], cells
    assert SECRET not in text


def test_criterion_1e_none_count_shows_error_row(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    factory = FakeFactory({**REAL_COUNTS, "cafe_mentions": None})

    run_main(
        ["run", "healthcheck"],
        capsys,
        env=valid_env(GITHUB_STEP_SUMMARY=str(summary_file)),
        factory=factory,
    )

    cells = row_for(table_rows(summary_file.read_text(encoding="utf-8")), "cafe_mentions")
    assert any("error" in c.lower() for c in cells[1:]), cells


# ---------------------------------------------------------------------------------------
# F: escape | and quote the summary text in the Markdown.


def test_criterion_1f_pipe_in_table_cell_is_escaped(
    capsys: pytest.CaptureFixture[str], t18_steps: None, tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    code, _, _ = run_main(
        ["run", PIPE_STEP], capsys, env=valid_env(GITHUB_STEP_SUMMARY=str(summary_file))
    )

    text = summary_file.read_text(encoding="utf-8")
    assert code == 0
    assert "weird\\|table" in text
    cells = row_for(table_rows(text), "weird\\|table")
    assert cells[1:] == ["5"], cells


def test_criterion_1f_summary_text_is_quoted_with_pipes_escaped(
    capsys: pytest.CaptureFixture[str], t18_steps: None, tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    run_main(["run", PIPE_STEP], capsys, env=valid_env(GITHUB_STEP_SUMMARY=str(summary_file)))

    lines = summary_file.read_text(encoding="utf-8").splitlines()
    first = [ln for ln in lines if "not a heading" in ln]
    second = [ln for ln in lines if "second" in ln and "line" in ln]
    assert len(first) == 1 and len(second) == 1, lines
    for line in (first[0], second[0]):
        assert line.startswith(">"), f"summary line not quoted: {line!r}"
        assert re.search(r"(?<!\\)\|", line) is None, f"unescaped pipe: {line!r}"
    # The summary's "#" is inside the quote, so it cannot render as a heading.
    assert not any(ln.startswith("# not a heading") for ln in lines)


def test_criterion_1f_healthcheck_summary_is_quoted(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    _, out, _ = run_main(
        ["run", "healthcheck"], capsys, env=valid_env(GITHUB_STEP_SUMMARY=str(summary_file))
    )

    summary = json_line(out)["summary"]
    lines = summary_file.read_text(encoding="utf-8").splitlines()
    quoted = [ln for ln in lines if summary in ln]
    assert quoted and all(ln.startswith(">") for ln in quoted), lines
    assert summary not in [ln.strip() for ln in lines], "summary written unquoted"


def test_criterion_2_quoted_summary_and_table_redact_key(
    capsys: pytest.CaptureFixture[str], t18_steps: None, tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    code, out, err = run_main(
        ["run", FAIL_KEY_STEP], capsys, env=valid_env(GITHUB_STEP_SUMMARY=str(summary_file))
    )

    text = summary_file.read_text(encoding="utf-8")
    assert code == 1
    assert any(ln.startswith(">") and REDACTED in ln for ln in text.splitlines()), text
    for blob in (text, out, err):
        assert SECRET not in blob


def test_task18_temp_steps_are_not_left_registered() -> None:
    from pipeline.steps import STEPS

    for name in T18_STEPS:
        assert name not in STEPS


# ---------------------------------------------------------------------------------------
# Round 2 (review findings).

PIPE_SECRET = "sb_secret_ab|cd_0123456789xyz"
PIPE_SECRET_ESCAPED = "sb_secret_ab\\|cd_0123456789xyz"
PIPE_KEY_STEP = "_t18_pipe_key"
NAN_STEP = "_t18_nan_data"
ROUND2_STEPS = (PIPE_KEY_STEP, NAN_STEP)


@pytest.fixture
def round2_steps() -> Iterator[None]:
    """Register the round 2 steps, then restore the global registry exactly."""
    import pipeline.cli  # noqa: F401 - registers the built-in steps before the snapshot
    from pipeline.steps import STEPS, StepResult, step

    before = dict(STEPS)

    @step(PIPE_KEY_STEP)
    def _pipe_key(ctx: Any) -> StepResult:
        key = ctx.settings.supabase_service_key
        return StepResult(
            ok=False,
            summary=f"rejected key {key} | retry",
            data={"counts": {f"tbl_{key}": 7}},
        )

    @step(NAN_STEP)
    def _nan(ctx: Any) -> StepResult:
        return StepResult(ok=True, summary="has NaN", data={"value": float("nan")})

    try:
        yield
    finally:
        STEPS.clear()
        STEPS.update(before)


def test_review_must_fix_key_with_pipe_never_leaks_into_step_summary(
    capsys: pytest.CaptureFixture[str], round2_steps: None, tmp_path: Path
) -> None:
    """Redaction must happen before `|` escaping, or the escaped key leaks."""
    summary_file = tmp_path / "summary.md"
    code, _, _ = run_main(
        ["run", PIPE_KEY_STEP],
        capsys,
        env=valid_env(key=PIPE_SECRET, GITHUB_STEP_SUMMARY=str(summary_file)),
    )

    text = summary_file.read_text(encoding="utf-8")
    assert code == 1
    assert "ab\\|cd" not in text, text
    assert PIPE_SECRET_ESCAPED not in text, text
    assert PIPE_SECRET not in text, text
    assert "0123456789xyz" not in text, text
    # Both the quoted summary and the table name show the marker instead.
    lines = text.splitlines()
    assert any(ln.startswith(">") and REDACTED in ln for ln in lines), text
    assert any(ln.startswith("|") and REDACTED in ln for ln in lines), text


def test_review_must_fix_key_with_pipe_never_leaks_into_stdout_or_stderr(
    capsys: pytest.CaptureFixture[str], round2_steps: None, tmp_path: Path
) -> None:
    summary_file = tmp_path / "summary.md"
    code, out, err = run_main(
        ["run", PIPE_KEY_STEP],
        capsys,
        env=valid_env(key=PIPE_SECRET, GITHUB_STEP_SUMMARY=str(summary_file)),
    )

    assert code == 1
    for blob in (out, err):
        assert PIPE_SECRET not in blob, blob
        assert PIPE_SECRET_ESCAPED not in blob, blob
        assert "ab\\|cd" not in blob, blob
        assert "0123456789xyz" not in blob, blob
    assert err.splitlines() == [f"{PIPE_KEY_STEP} failed: rejected key {REDACTED} | retry"]


def test_review_follow_up_json_encode_failure_prints_one_stderr_line(
    capsys: pytest.CaptureFixture[str], round2_steps: None
) -> None:
    code, out, err = run_main(["run", NAN_STEP], capsys, env=valid_env())

    assert code == 1
    assert json_line(out)["ok"] is False
    lines = err.splitlines()
    assert len(lines) == 1, f"expected one stderr line, got {lines!r}"
    assert lines[0].startswith(f"{NAN_STEP} failed: "), lines


def test_round2_temp_steps_are_not_left_registered() -> None:
    from pipeline.steps import STEPS

    for name in ROUND2_STEPS:
        assert name not in STEPS
