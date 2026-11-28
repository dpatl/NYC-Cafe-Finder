"""Step registry: named units of pipeline work that ``python -m pipeline run`` executes.

A step is a function ``(StepContext) -> StepResult`` registered with ``@step("name")``.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

from supabase import Client

from pipeline.settings import Settings


@dataclass(frozen=True)
class StepResult:
    """What a step reports: whether it succeeded, one line of text, and details."""

    ok: bool
    summary: str
    data: dict[str, object] = field(default_factory=dict)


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
