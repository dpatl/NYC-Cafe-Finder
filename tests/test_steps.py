"""Acceptance tests for task 3: the step registry and the healthcheck step.

Public interface assumed (from the task spec):

- ``pipeline.steps``: ``StepResult(ok, summary, data)``, ``StepContext(settings, client)``,
  ``STEPS: dict[str, Callable[[StepContext], StepResult]]`` and ``@step("name")``,
  which registers a function and raises ``ValueError`` on a duplicate name.
- ``pipeline.steps.healthcheck``: registers the step ``healthcheck``.

The Supabase client is the fake from ``tests/test_healthcheck.py``. No network.
"""

from __future__ import annotations

import socket
from collections.abc import Iterator, Mapping
from typing import Any

import pytest

from pipeline.healthcheck import ZERO_CAFES_PROBLEM
from pipeline.settings import Settings
from tests.test_healthcheck import REAL_COUNTS, make_client

TEMP_STEP = "_test_duplicate_step"


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


@pytest.fixture
def restore_registry() -> Iterator[None]:
    """Leave the global registry exactly as it was, whatever the test registered."""
    from pipeline.steps import STEPS

    before = dict(STEPS)
    try:
        yield
    finally:
        STEPS.clear()
        STEPS.update(before)


def _context(counts: Mapping[str, int | None]) -> Any:
    from pipeline.steps import StepContext

    settings = Settings(supabase_url="https://x.supabase.co", supabase_service_key="k")
    return StepContext(settings=settings, client=make_client(counts))


# Spec: StepResult and StepContext carry the documented fields.


def test_spec_step_result_fields() -> None:
    from pipeline.steps import StepResult

    result = StepResult(ok=True, summary="fine", data={"n": 1})

    assert result.ok is True
    assert result.summary == "fine"
    assert result.data == {"n": 1}


def test_spec_step_context_fields() -> None:
    ctx = _context(REAL_COUNTS)

    assert ctx.settings.supabase_url == "https://x.supabase.co"
    assert ctx.client is not None


# Spec: @step registers a function under its name.


def test_spec_step_decorator_registers_function(restore_registry: None) -> None:
    from pipeline.steps import STEPS, StepResult, step

    @step(TEMP_STEP)
    def _temp(ctx: Any) -> Any:
        return StepResult(ok=True, summary="temp", data={})

    assert TEMP_STEP in STEPS
    result = STEPS[TEMP_STEP](_context(REAL_COUNTS))
    assert result.ok is True
    assert result.summary == "temp"


# Criterion 8: registering two steps with the same name raises ValueError.


def test_criterion_8_duplicate_step_name_raises_value_error(restore_registry: None) -> None:
    from pipeline.steps import StepResult, step

    @step(TEMP_STEP)
    def _first(ctx: Any) -> Any:
        return StepResult(ok=True, summary="first", data={})

    with pytest.raises(ValueError):

        @step(TEMP_STEP)
        def _second(ctx: Any) -> Any:
            return StepResult(ok=True, summary="second", data={})


def test_criterion_8_duplicate_of_builtin_healthcheck_raises(restore_registry: None) -> None:
    import pipeline.steps.healthcheck  # noqa: F401 - registers the step
    from pipeline.steps import STEPS, StepResult, step

    original = STEPS["healthcheck"]

    with pytest.raises(ValueError):

        @step("healthcheck")
        def _clash(ctx: Any) -> Any:
            return StepResult(ok=True, summary="clash", data={})

    assert STEPS["healthcheck"] is original


def test_criterion_8_registry_cleanup_left_no_temp_step() -> None:
    from pipeline.steps import STEPS

    assert TEMP_STEP not in STEPS


# Spec: the healthcheck step wraps run_healthcheck; ok mirrors the report and
# data carries the counts and problems.


def test_spec_healthcheck_step_is_registered() -> None:
    import pipeline.steps.healthcheck  # noqa: F401 - registers the step
    from pipeline.steps import STEPS

    assert "healthcheck" in STEPS


def test_spec_healthcheck_step_healthy_counts() -> None:
    import pipeline.steps.healthcheck  # noqa: F401 - registers the step
    from pipeline.steps import STEPS

    result = STEPS["healthcheck"](_context(REAL_COUNTS))

    assert result.ok is True
    assert result.data["counts"] == REAL_COUNTS
    assert result.data["problems"] == []
    assert isinstance(result.summary, str) and result.summary


def test_spec_healthcheck_step_zero_cafes_is_not_ok() -> None:
    import pipeline.steps.healthcheck  # noqa: F401 - registers the step
    from pipeline.steps import STEPS

    result = STEPS["healthcheck"](_context({**REAL_COUNTS, "cafes": 0}))

    assert result.ok is False
    counts: Any = result.data["counts"]
    assert counts["cafes"] == 0
    problems: Any = result.data["problems"]
    assert ZERO_CAFES_PROBLEM in list(problems)
