"""Command line entry point: ``python -m pipeline list`` and ``python -m pipeline run <step>``.

Exit codes for ``run``: 0 step ok; 1 step returned ``ok=False``, raised, or returned a
result with a wrong field type; 2 unknown step or bad usage; 3 missing settings. ``run``
prints exactly one JSON line on stdout; a failed step adds one ``<step> failed: <summary>``
line on stderr, after a traceback when the step raised.
The service key never reaches stdout, stderr or the GitHub step summary: every
string written is redacted first.
"""

from __future__ import annotations

import json
import os
import sys
import time
import traceback
from collections.abc import Callable, Mapping

from supabase import Client

import pipeline.steps.healthcheck  # noqa: F401 - registers the built-in step
import pipeline.steps.osm_refresh  # noqa: F401 - registers the OSM load step
import pipeline.steps.overture_refresh  # noqa: F401 - registers the Overture load step
from pipeline.db import get_client
from pipeline.healthcheck import PRODUCT_TABLES
from pipeline.settings import MissingSettingError, Settings, load_settings
from pipeline.steps import (
    STEPS,
    InvalidStepResultError,
    StepContext,
    StepResult,
    field_problem,
)

USAGE = "usage: python -m pipeline {list | run <step>}"
REDACTED = "[REDACTED]"

EXIT_OK = 0
EXIT_STEP_FAILED = 1
EXIT_USAGE = 2
EXIT_MISSING_SETTINGS = 3

HELP = f"""{USAGE}

commands:
  list        print the registered step names
  run <step>  run one step; prints one JSON line on stdout

exit codes:
  {EXIT_OK}  ok: the step passed (or list/--help succeeded)
  {EXIT_STEP_FAILED}  step failed: returned ok=false, raised, or returned an invalid result
  {EXIT_USAGE}  usage error: unknown step or bad arguments
  {EXIT_MISSING_SETTINGS}  missing settings: SUPABASE_URL or SUPABASE_SERVICE_KEY not set"""

SETTINGS_HINT = (
    "Set them in your shell (export SUPABASE_URL=... SUPABASE_SERVICE_KEY=...) or, in "
    "GitHub Actions, as repository secrets (Settings > Secrets and variables > Actions) "
    "passed to the job's env."
)

HEALTHCHECK_STEP = "healthcheck"


def _redact(text: str, secret: str) -> str:
    """Remove ``secret`` from ``text``: raw, JSON-escaped, repr()-escaped and both."""
    if not secret:
        return text
    as_repr = repr(secret)[1:-1]
    forms = {secret, json.dumps(secret)[1:-1], as_repr, json.dumps(as_repr)[1:-1]}
    for form in sorted(forms, key=len, reverse=True):  # longest first: no partial leftovers
        text = text.replace(form, REDACTED)
    return text


def _one_line(text: str) -> str:
    return " ".join(text.splitlines())


def _md_escape(text: str) -> str:
    return text.replace("|", "\\|")


def _help() -> str:
    return f"{HELP}\n\n{_valid_steps()}"


def _valid_steps() -> str:
    return "valid steps: " + ", ".join(sorted(STEPS))


def _describe(exc: Exception) -> str:
    """``Type: message`` for ``exc``, or just the type name when ``str(exc)`` raises."""
    name = type(exc).__name__
    try:
        return f"{name}: {exc}"
    except Exception:
        return name


def _encode(name: str, result: StepResult, duration: float) -> str:
    """The one JSON line for ``result``; strict JSON, so NaN/inf or cycles raise ValueError."""
    return json.dumps(
        {
            "step": name,
            "ok": result.ok,
            "summary": result.summary,
            "data": result.data,
            "duration_seconds": duration,
        },
        default=str,
        allow_nan=False,
    )


def _count_cell(value: object) -> str:
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    return "error"


def _write_step_summary(path: str, name: str, result: StepResult, secret: str) -> None:
    lines = [
        f"### Pipeline step `{_md_escape(name)}`: {'passed' if result.ok else 'failed'}",
        "",
    ]
    lines += [f"> {_md_escape(line)}" for line in result.summary.splitlines() or [""]]
    lines.append("")
    raw_counts = result.data.get("counts")
    counts: Mapping[object, object] = raw_counts if isinstance(raw_counts, Mapping) else {}
    tables: list[object] = list(PRODUCT_TABLES) if name == HEALTHCHECK_STEP else []
    tables += [table for table in counts if table not in tables]
    if tables:
        lines += ["| table | rows |", "| --- | --- |"]
        lines += [
            f"| {_md_escape(str(table))} | {_count_cell(counts.get(table))} |" for table in tables
        ]
        lines.append("")
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(_redact("\n".join(lines) + "\n", secret))


def _run(
    name: str,
    env: Mapping[str, str],
    client_factory: Callable[[Settings], Client],
) -> int:
    if name not in STEPS:
        print(f"unknown step {name!r}; {_valid_steps()}", file=sys.stderr)
        return EXIT_USAGE
    try:
        settings = load_settings(env)
    except MissingSettingError as exc:
        print(f"{exc}. {SETTINGS_HINT}", file=sys.stderr)
        return EXIT_MISSING_SETTINGS
    secret = settings.supabase_service_key

    started = time.monotonic()
    try:
        client = client_factory(settings)
        result = STEPS[name](StepContext(settings=settings, client=client))
    except InvalidStepResultError as exc:  # a plain, field-naming report; no traceback
        message = _redact(str(exc), secret)
        result = StepResult(
            ok=False, summary=f"Step returned an invalid result: {message}", data={}
        )
    except Exception as exc:  # report any failure as a failed step
        trace = "".join(traceback.format_exception(exc))
        print(_redact(trace, secret), end="", file=sys.stderr)
        message = _redact(_describe(exc), secret)
        result = StepResult(ok=False, summary=f"Step raised {message}", data={})
    if not isinstance(result, StepResult):
        returned = type(result).__name__
        result = StepResult(ok=False, summary=f"Step returned {returned}, not StepResult", data={})
    problem = field_problem(result)  # catches fields set after construction
    if problem is not None:
        summary = f"Step returned an invalid result: {problem}"
        result = StepResult(ok=False, summary=summary, data={})
    duration = round(time.monotonic() - started, 3)

    try:
        line = _encode(name, result, duration)
    except Exception as exc:  # NaN/inf, cycles or a raising __str__: report, don't crash
        message = _redact(_describe(exc), secret)
        print(f"step {name!r} result is not valid JSON: {message}", file=sys.stderr)
        result = StepResult(
            ok=False, summary=f"Step result could not be encoded as JSON: {message}", data={}
        )
        line = _encode(name, result, duration)
    print(_redact(line, secret))
    if not result.ok:
        print(_redact(f"{name} failed: {_one_line(result.summary)}", secret), file=sys.stderr)

    summary_path = env.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        try:
            _write_step_summary(summary_path, name, result, secret)
        except Exception as exc:  # a summary is a nicety; never change the step's result
            print(f"could not write GITHUB_STEP_SUMMARY ({type(exc).__name__})", file=sys.stderr)
    return EXIT_OK if result.ok else EXIT_STEP_FAILED


def main(
    argv: list[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
    client_factory: Callable[[Settings], Client] = get_client,
) -> int:
    """Run the CLI with ``argv`` (default ``sys.argv[1:]``) and return the exit code."""
    args = sys.argv[1:] if argv is None else argv
    source: Mapping[str, str] = os.environ if env is None else env

    if args in (["-h"], ["--help"]):
        print(_help())
        return EXIT_OK
    if args == ["list"]:
        for name in sorted(STEPS):
            print(name)
        return EXIT_OK
    if len(args) == 2 and args[0] == "run":
        return _run(args[1], source, client_factory)

    print(_help(), file=sys.stderr)
    return EXIT_USAGE
