"""Acceptance tests for task 476, criterion 4 and spec item 4: dry-run dispatch of the places steps.

Pinned for the implementer: ``.github/workflows/pipeline.yml`` gets a ``workflow_dispatch``
input ``dry_run`` of ``type: boolean``, default ``false``. The pipeline run step (and only that
step: not the workflow or the job) sets ``PLACES_BUILD_DRY_RUN`` and ``PLACES_PUBLISH_DRY_RUN``
from it. Both steps read unset, empty or ``0`` as a real run and ANY other value as a dry run,
so ``${{ inputs.dry_run }}`` alone is wrong: an unticked box gives the string ``false``, which is
a dry run. A comment (or the ``step`` input's description) documents the order
``dohmh_land`` / ``overture_refresh`` / ``osm_refresh`` -> ``places_build`` -> ``places_publish``.
No new trigger and no new cron (opportunity 10 owns scheduling).

That a real dispatch from Actions prints counts and writes nothing (criterion 4) needs the live
run; see the report test in ``tests/test_task476_docs.py``.
"""

from __future__ import annotations

import re
from typing import Any

import pytest
import yaml

from pipeline.steps.places_build import DRY_RUN_ENV as BUILD_DRY_RUN_ENV
from pipeline.steps.places_publish import DRY_RUN_ENV as PUBLISH_DRY_RUN_ENV
from tests.test_pipeline_workflow import (
    WORKFLOW_PATH,
    _crons,
    _env_maps,
    _jobs,
    _pipeline_steps,
    _triggers,
    _workflow,
    _workflow_text,
)

DRY_ENVS = (BUILD_DRY_RUN_ENV, PUBLISH_DRY_RUN_ENV)
ORDER = ("dohmh_land", "overture_refresh", "osm_refresh", "places_build", "places_publish")


# --- a small evaluator of GitHub Actions expressions ------------------------------------
#
# Enough for the forms a boolean input is mapped with: literals, ``inputs.x``,
# ``github.event.inputs.x``, ``!``, ``==``, ``!=``, ``&&``, ``||``, parentheses and
# ``fromJSON``/``format``. Semantics as documented by GitHub: ``&&``/``||`` return an operand,
# falsy is false, 0, '', null; ``==`` on strings ignores case; mixed types compare as numbers.

_TOKEN = re.compile(
    r"\s*(?:(?P<str>'(?:[^']|'')*')|(?P<num>-?\d+(?:\.\d+)?)|(?P<op>&&|\|\||==|!=|!|\(|\)|,)"
    r"|(?P<name>[A-Za-z_][A-Za-z0-9_\-]*(?:\.[A-Za-z_][A-Za-z0-9_\-]*)*))"
)


class _Unsupported(Exception):
    pass


def _tokens(text: str) -> list[tuple[str, str]]:
    out, pos = [], 0
    text = text.strip()
    while pos < len(text):
        m = _TOKEN.match(text, pos)
        if not m or m.end() == pos:
            raise _Unsupported(f"cannot read {text[pos:]!r}")
        kind = m.lastgroup
        assert kind is not None
        out.append((kind, m.group(kind)))
        pos = m.end()
    return out


def _truthy(v: Any) -> bool:
    return v not in (None, False, 0, "", 0.0)


def _num(v: Any) -> float:
    if v is None:
        return 0.0
    if isinstance(v, bool):
        return float(v)
    if isinstance(v, int | float):
        return float(v)
    try:
        return float(str(v).strip() or 0)
    except ValueError:
        return float("nan")


def _eq(a: Any, b: Any) -> bool:
    if isinstance(a, str) and isinstance(b, str):
        return a.lower() == b.lower()
    if type(a) is type(b):
        return bool(a == b)
    return _num(a) == _num(b)


def _as_string(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


class _Expr:
    def __init__(self, text: str, context: dict[str, Any]) -> None:
        self.toks, self.i, self.ctx = _tokens(text), 0, context

    def peek(self) -> tuple[str, str] | None:
        return self.toks[self.i] if self.i < len(self.toks) else None

    def take(self, value: str | None = None) -> tuple[str, str]:
        tok = self.peek()
        if tok is None or (value is not None and tok[1] != value):
            raise _Unsupported(f"expected {value!r}, found {tok!r}")
        self.i += 1
        return tok

    def parse(self) -> Any:
        value = self.or_()
        if self.peek() is not None:
            raise _Unsupported(f"trailing {self.peek()!r}")
        return value

    def or_(self) -> Any:
        left = self.and_()
        while self.peek() == ("op", "||"):
            self.take()
            right = self.and_()
            left = left if _truthy(left) else right
        return left

    def and_(self) -> Any:
        left = self.cmp()
        while self.peek() == ("op", "&&"):
            self.take()
            right = self.cmp()
            left = right if _truthy(left) else left
        return left

    def cmp(self) -> Any:
        left = self.unary()
        while self.peek() in (("op", "=="), ("op", "!=")):
            op = self.take()[1]
            right = self.unary()
            left = _eq(left, right) if op == "==" else not _eq(left, right)
        return left

    def unary(self) -> Any:
        if self.peek() == ("op", "!"):
            self.take()
            return not _truthy(self.unary())
        return self.atom()

    def atom(self) -> Any:
        kind, value = self.take()
        if kind == "str":
            return value[1:-1].replace("''", "'")
        if kind == "num":
            return float(value)
        if value == "(":
            inner = self.or_()
            self.take(")")
            return inner
        if kind == "name":
            low = value.lower()
            if low in ("true", "false"):
                return low == "true"
            if low == "null":
                return None
            if self.peek() == ("op", "("):
                return self.call(low)
            node: Any = self.ctx
            for part in value.split("."):
                node = node.get(part) if isinstance(node, dict) else None
            return node
        raise _Unsupported(f"unexpected {value!r}")

    def call(self, name: str) -> Any:
        self.take("(")
        args = [self.or_()]
        while self.peek() == ("op", ","):
            self.take()
            args.append(self.or_())
        self.take(")")
        if name == "fromjson":
            text = _as_string(args[0]).strip()
            return {"true": True, "false": False, "null": None}.get(text, _num(text))
        if name == "format":
            out = _as_string(args[0])
            for k, arg in enumerate(args[1:]):
                out = out.replace("{" + str(k) + "}", _as_string(arg))
            return out
        raise _Unsupported(f"function {name}()")


def render(value: Any, context: dict[str, Any]) -> str:
    """The string an env value becomes in the runner, ``${{ }}`` parts evaluated."""
    text = str(value)

    def sub(m: re.Match[str]) -> str:
        return _as_string(_Expr(m.group(1), context).parse())

    return re.sub(r"\$\{\{(.*?)\}\}", sub, text, flags=re.S)


def dispatch(dry_run: bool, step: str = "places_build") -> dict[str, Any]:
    """The context of a manual run: ``inputs`` typed, ``github.event.inputs`` as strings."""
    inputs = {"step": step, "dry_run": dry_run}
    return {
        "inputs": inputs,
        "github": {
            "event_name": "workflow_dispatch",
            "event": {"inputs": {"step": step, "dry_run": "true" if dry_run else "false"}},
        },
    }


SCHEDULE: dict[str, Any] = {"inputs": {}, "github": {"event_name": "schedule", "event": {}}}


def reads_as_dry_run(value: str) -> bool:
    """How ``places_build`` and ``places_publish`` read their env var."""
    return value not in ("", "0")


def _dispatch_inputs() -> dict[str, Any]:
    dispatch_trigger = _triggers()["workflow_dispatch"]
    assert isinstance(dispatch_trigger, dict), "workflow_dispatch has no inputs"
    inputs = dispatch_trigger.get("inputs")
    assert isinstance(inputs, dict)
    return inputs


def _run_step_env() -> dict[str, Any]:
    (step,) = _pipeline_steps()
    env = step.get("env")
    assert isinstance(env, dict)
    return env


# --- the input ---------------------------------------------------------------------------


def test_task476_criterion_4_dispatch_has_a_boolean_dry_run_input_off_by_default() -> None:
    inputs = _dispatch_inputs()
    assert "dry_run" in inputs, f"workflow_dispatch inputs are {sorted(inputs)}; add `dry_run`"
    spec = inputs["dry_run"]
    assert isinstance(spec, dict)
    assert spec.get("type") == "boolean", f"dry_run type is {spec.get('type')!r}"
    assert spec.get("default") is False, f"dry_run default is {spec.get('default')!r}"
    assert str(spec.get("description", "")).strip(), "dry_run has no description"


def test_task476_criterion_4_step_input_still_defaults_to_healthcheck() -> None:
    step = _dispatch_inputs()["step"]
    assert isinstance(step, dict) and step.get("default") == "healthcheck"


# --- the wiring --------------------------------------------------------------------------


@pytest.mark.parametrize("name", DRY_ENVS)
def test_task476_criterion_4_run_step_sets_each_dry_run_env_from_the_input(name: str) -> None:
    env = _run_step_env()
    assert name in env, f"the pipeline run step does not set {name}"
    assert "inputs.dry_run" in str(env[name]), f"{name} = {env[name]!r} does not read dry_run"


@pytest.mark.parametrize("name", DRY_ENVS)
def test_task476_criterion_4_dry_run_env_is_set_on_the_run_step_only(name: str) -> None:
    maps = [env for env in _env_maps() if name in env]
    assert len(maps) == 1, f"{name} is set in {len(maps)} env mappings, expected the run step's"
    assert maps[0] is _run_step_env() or maps[0] == _run_step_env()
    wf_env = _workflow().get("env") or {}
    assert name not in wf_env
    for job in _jobs().values():
        assert name not in (job.get("env") or {}), f"{name} in a job-level env"


@pytest.mark.parametrize("name", DRY_ENVS)
@pytest.mark.parametrize("step", ["places_build", "places_publish"])
def test_task476_criterion_4_ticked_dry_run_reads_as_a_dry_run(name: str, step: str) -> None:
    value = render(_run_step_env()[name], dispatch(True, step))
    assert reads_as_dry_run(value), f"dry_run ticked gives {name}={value!r}: a real run"


@pytest.mark.parametrize("name", DRY_ENVS)
@pytest.mark.parametrize("step", ["places_build", "places_publish"])
def test_task476_criterion_4_unticked_dry_run_is_a_real_run(name: str, step: str) -> None:
    # `${{ inputs.dry_run }}` renders `false` here, which both steps read as a dry run.
    value = render(_run_step_env()[name], dispatch(False, step))
    assert not reads_as_dry_run(value), (
        f"dry_run unticked gives {name}={value!r}; the steps need '', unset or '0' for a real run"
    )


@pytest.mark.parametrize("name", DRY_ENVS)
def test_task476_criterion_4_scheduled_run_is_not_a_dry_run(name: str) -> None:
    value = render(_run_step_env()[name], SCHEDULE)
    assert not reads_as_dry_run(value), f"on the schedule {name}={value!r}"


def test_task476_criterion_4_both_steps_get_the_same_mode() -> None:
    env = _run_step_env()
    for ctx in (dispatch(True), dispatch(False), SCHEDULE):
        modes = {reads_as_dry_run(render(env[name], ctx)) for name in DRY_ENVS}
        assert len(modes) == 1, f"build and publish disagree on dry run for {ctx['inputs']}"


def test_task476_criterion_4_dry_run_reaches_the_script_only_through_env() -> None:
    (step,) = _pipeline_steps()
    run = str(step["run"])
    assert "${{" not in run
    # The CLI has no dry-run flag; the steps read the env var.
    assert "--dry" not in run
    assert "python -m pipeline run" in run


# --- documented order, no new trigger ----------------------------------------------------


def _doc_text() -> str:
    """Comments of pipeline.yml and the dispatch input descriptions."""
    comments = [
        line.split("#", 1)[1]
        for line in _workflow_text().splitlines()
        if "#" in line and not re.search(r"\$\{\{[^}]*#", line)
    ]
    descriptions = [str(spec.get("description", "")) for spec in _dispatch_inputs().values()]
    return "\n".join(comments + descriptions)


def test_task476_spec_4_workflow_documents_the_places_order() -> None:
    text = _doc_text()
    positions = {}
    for name in ORDER:
        m = re.search(rf"(?<![A-Za-z0-9_]){name}(?![A-Za-z0-9_])", text)
        assert m, f"pipeline.yml comments do not name {name}"
        positions[name] = m.start()
    refresh = max(positions[n] for n in ORDER[:3])
    assert refresh < positions["places_build"] < positions["places_publish"], (
        f"documented order is not refresh/land -> places_build -> places_publish: {positions}"
    )


def test_task476_spec_4_order_mentions_the_dry_run_first() -> None:
    text = _doc_text().lower()
    assert re.search(r"dry[ _-]?run", text), "the documented order does not mention a dry run"


def test_task476_no_new_trigger() -> None:
    assert set(_triggers()) == {"schedule", "workflow_dispatch"}


def test_task476_no_new_cron() -> None:
    assert _crons() == ["17 9 * * *"], "scheduling belongs to opportunity 10"


def test_task476_scheduled_step_is_still_healthcheck() -> None:
    step = _run_step_env().get("STEP")
    assert render(step, SCHEDULE) == "healthcheck"


# --- the evaluator itself (so the wiring tests above are trustworthy) --------------------


@pytest.mark.parametrize(
    ("expr", "ctx", "expected"),
    [
        ("${{ inputs.dry_run }}", dispatch(False), "false"),
        ("${{ inputs.dry_run }}", SCHEDULE, ""),
        ("${{ inputs.dry_run && '1' || '' }}", dispatch(True), "1"),
        ("${{ inputs.dry_run && '1' || '' }}", dispatch(False), ""),
        ("${{ inputs.dry_run && '1' || '0' }}", SCHEDULE, "0"),
        ("${{ github.event.inputs.dry_run == 'true' && '1' || '' }}", dispatch(True), "1"),
        ("${{ github.event.inputs.dry_run == 'TRUE' && '1' || '' }}", dispatch(True), "1"),
        ("${{ github.event.inputs.dry_run }}", dispatch(False), "false"),
        ("${{ fromJSON(github.event.inputs.dry_run) && '1' || '0' }}", dispatch(False), "0"),
        ("${{ !inputs.dry_run && '0' || '1' }}", dispatch(True), "1"),
        ("${{ format('{0}', inputs.dry_run) }}", dispatch(True), "true"),
        ("${{ inputs.step || 'healthcheck' }}", SCHEDULE, "healthcheck"),
    ],
)
def test_task476_expression_evaluator(expr: str, ctx: dict[str, Any], expected: str) -> None:
    assert render(expr, ctx) == expected


def test_task476_workflow_still_parses() -> None:
    assert WORKFLOW_PATH.is_file()
    assert isinstance(yaml.safe_load(_workflow_text()), dict)
