"""Command line entry point: ``python -m pipeline list``, ``run <step>``, ``trace`` and
``places-compare``.

``places-compare [--json]`` (task 474) compares the ``places_build_*`` shadow tables with the
live tables (``pipeline.places.compare``). It only reads. Exit codes: 0 it ran, differences or
not; 1 a read failed or there is not exactly one build; 2 usage; 3 missing settings.

``trace --cafe <id|name> [--attr <attribute>] [--json]`` (task 78) prints the
provenance chain of every datapoint of one cafe (``pipeline.provenance.trace``). It
needs the same settings as ``run`` and only reads. Exit codes: 0 ok (also for a cafe
with no datapoints), 1 the cafe is unknown or ambiguous or a read failed, 2 usage, 3
missing settings.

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

from pipeline.db import get_client
from pipeline.healthcheck import PRODUCT_TABLES
from pipeline.places import compare as places_compare
from pipeline.provenance.trace import TraceError, datapoints, find_cafe, render_text
from pipeline.settings import MissingSettingError, Settings, load_settings
from pipeline.steps import (
    STEPS,
    InvalidStepResultError,
    StepContext,
    StepResult,
    discover_steps,
    field_problem,
)

discover_steps()  # registers every step module in pipeline/steps (task 19)

USAGE = (
    "usage: python -m pipeline {list | run <step> |"
    " trace --cafe <id|name> [--attr <attribute>] [--json] | places-compare [--json]}"
)
COMPARE_USAGE = "usage: python -m pipeline places-compare [--json]"
TRACE_USAGE = "usage: python -m pipeline trace --cafe <id|name> [--attr <attribute>] [--json]"
REDACTED = "[REDACTED]"

EXIT_OK = 0
EXIT_STEP_FAILED = 1
EXIT_USAGE = 2
EXIT_MISSING_SETTINGS = 3

HELP = f"""{USAGE}

commands:
  list        print the registered step names
  run <step>  run one step; prints one JSON line on stdout
  trace       print where each datapoint of a cafe came from (read-only):
              --cafe <id|name>  the cafe (an id, or its name; ambiguous names list ids)
              --attr <name>     only this attribute (wifi, outlets, ...)
              --json            one JSON object instead of text
  places-compare  compare the built cafes with the live ones (read-only):
              --json            one JSON object instead of text

exit codes:
  {EXIT_OK}  ok: the step passed (or list/--help succeeded)
  {EXIT_STEP_FAILED}  step failed: returned ok=false, raised, or returned an invalid result;
     trace: unknown or ambiguous cafe, or a failed read
     places-compare: a failed read, or not exactly one build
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
    lines += [
        f"> {_md_escape(_redact(line, secret))}" for line in result.summary.splitlines() or [""]
    ]
    lines.append("")
    raw_counts = result.data.get("counts")
    counts: Mapping[object, object] = raw_counts if isinstance(raw_counts, Mapping) else {}
    tables: list[object] = list(PRODUCT_TABLES) if name == HEALTHCHECK_STEP else []
    tables += [table for table in counts if table not in tables]
    if tables:
        lines += ["| table | rows |", "| --- | --- |"]
        lines += [
            f"| {_md_escape(_redact(str(table), secret))} | {_count_cell(counts.get(table))} |"
            for table in tables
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


def _trace_args(args: list[str]) -> tuple[str, str | None, bool] | str:
    """``(cafe, attribute, as_json)`` from ``trace`` arguments, or a usage message."""
    values: dict[str, str] = {}
    as_json = False
    i = 0
    while i < len(args):
        arg = args[i]
        name, eq, inline = arg.partition("=")
        if arg == "--json":
            as_json = True
        elif name in ("--cafe", "--attr"):
            if eq:
                values[name] = inline
            elif i + 1 < len(args):
                i += 1
                values[name] = args[i]
            else:
                return f"{name} needs a value"
        else:
            return f"unknown argument {arg!r}"
        i += 1
    cafe = values.get("--cafe", "").strip()
    if not cafe:
        return "--cafe is required"
    attribute = values.get("--attr")
    return cafe, (attribute.strip() or None) if attribute is not None else None, as_json


def _trace(
    args: list[str],
    env: Mapping[str, str],
    client_factory: Callable[[Settings], Client],
) -> int:
    parsed = _trace_args(args)
    if isinstance(parsed, str):
        print(f"{parsed}\n{TRACE_USAGE}", file=sys.stderr)
        return EXIT_USAGE
    cafe_arg, attribute, as_json = parsed
    try:
        settings = load_settings(env)
    except MissingSettingError as exc:
        print(f"{exc}. {SETTINGS_HINT}", file=sys.stderr)
        return EXIT_MISSING_SETTINGS
    secret = settings.supabase_service_key
    try:
        client = client_factory(settings)
        cafe = find_cafe(client, cafe_arg)
        points = datapoints(client, cafe["id"], attribute)
    except TraceError as exc:
        print(_redact(f"trace: {exc}", secret), file=sys.stderr)
        return EXIT_STEP_FAILED
    except Exception as exc:  # a failed read: the type only, never response text
        print(_redact(f"trace failed: {type(exc).__name__}", secret), file=sys.stderr)
        return EXIT_STEP_FAILED
    if as_json:
        text = json.dumps(
            {"cafe": cafe, "datapoints": points}, ensure_ascii=False, sort_keys=True, default=str
        )
    else:
        text = render_text(cafe, points)
    print(_redact(text, secret))
    return EXIT_OK


def _places_compare(
    args: list[str],
    env: Mapping[str, str],
    client_factory: Callable[[Settings], Client],
) -> int:
    """``places-compare [--json]``: read-only; errors never carry response text or the key."""
    if args not in ([], ["--json"]):
        print(COMPARE_USAGE, file=sys.stderr)
        return EXIT_USAGE
    try:
        settings = load_settings(env)
    except MissingSettingError as exc:
        print(f"{exc}. {SETTINGS_HINT}", file=sys.stderr)
        return EXIT_MISSING_SETTINGS
    secret = settings.supabase_service_key
    try:
        report = places_compare.compare(*places_compare.read_tables(client_factory(settings)))
        if args:
            text = json.dumps(report, ensure_ascii=False, allow_nan=False)
        else:
            text = places_compare.render_text(report)
    except places_compare.CompareError as exc:
        print(_redact(f"places-compare: {exc}", secret), file=sys.stderr)
        return EXIT_STEP_FAILED
    except Exception as exc:  # the type only, never response text
        print(_redact(f"places-compare failed: {type(exc).__name__}", secret), file=sys.stderr)
        return EXIT_STEP_FAILED
    print(_redact(text, secret))
    return EXIT_OK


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
    if args and args[0] == "trace":
        return _trace(args[1:], source, client_factory)
    if args and args[0] == "places-compare":
        return _places_compare(args[1:], source, client_factory)
    if len(args) == 2 and args[0] == "run":
        return _run(args[1], source, client_factory)

    print(_help(), file=sys.stderr)
    return EXIT_USAGE
