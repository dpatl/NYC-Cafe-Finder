"""Step registry: named units of pipeline work that ``python -m pipeline run`` executes.

A step is a function ``(StepContext) -> StepResult`` registered with ``@step("name")``.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

from supabase import Client

from pipeline.settings import Settings


class InvalidStepResultError(TypeError):
    """A ``StepResult`` field has the wrong type; the message names the field."""


@dataclass(frozen=True)
class StepResult:
    """What a step reports: whether it succeeded, one line of text, and details."""

    ok: bool
    summary: str
    data: dict[str, object] = field(default_factory=dict)

    def __post_init__(self) -> None:
        problem = field_problem(self)
        if problem is not None:
            raise InvalidStepResultError(problem)


def field_problem(result: StepResult) -> str | None:
    """The first wrong field type in ``result`` as one sentence, or None when all are valid.

    ``ok`` must be a ``bool``, ``summary`` a ``str`` and ``data`` a ``dict`` with ``str``
    keys. Values inside ``data`` are not checked. Used by ``__post_init__`` and again by
    the CLI, which catches values set after construction with ``object.__setattr__``.
    """
    ok, summary, data = result.ok, result.summary, result.data
    if type(ok) is not bool:
        return f"StepResult.ok must be bool, got {type(ok).__name__}"
    if not isinstance(summary, str):
        return f"StepResult.summary must be str, got {type(summary).__name__}"
    if not isinstance(data, dict):
        return f"StepResult.data must be dict, got {type(data).__name__}"
    for key in data:
        if not isinstance(key, str):
            return f"StepResult.data keys must be str, got a {type(key).__name__} key"
    return None


@dataclass(frozen=True)
class StepContext:
    """What a step gets to work with: settings and a Supabase client."""

    settings: Settings
    client: Client


StepFn = Callable[[StepContext], StepResult]

STEPS: dict[str, StepFn] = {}


def step(name: str) -> Callable[[StepFn], StepFn]:
    """Register the decorated function as step ``name``; a duplicate name is a ``ValueError``."""

    def register(fn: StepFn) -> StepFn:
        if name in STEPS:
            raise ValueError(f"step {name!r} is already registered")
        STEPS[name] = fn
        return fn

    return register


def discover_steps() -> None:
    """Import every public module in this package so its @step functions register.

    Modules whose names start with "_" are helpers and are skipped. A new step only
    needs a new module here; nothing else has to import it (task 19).
    """
    import importlib
    import pkgutil

    for module in pkgutil.iter_modules(__path__):
        if not module.name.startswith("_"):
            importlib.import_module(f"{__name__}.{module.name}")
