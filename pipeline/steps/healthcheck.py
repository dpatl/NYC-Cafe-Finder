"""The ``healthcheck`` step: count rows in the product tables."""

from __future__ import annotations

from pipeline.healthcheck import run_healthcheck
from pipeline.steps import StepContext, StepResult, step


@step("healthcheck")
def healthcheck(ctx: StepContext) -> StepResult:
    """Wrap ``run_healthcheck``; ``ok`` mirrors the report."""
    report = run_healthcheck(ctx.client)
    counts = ", ".join(f"{table}={n}" for table, n in report.counts.items())
    if report.ok:
        summary = f"All product tables readable: {counts}."
    else:
        summary = f"{len(report.problems)} problem(s): " + " ".join(report.problems)
    return StepResult(
        ok=report.ok,
        summary=summary,
        data={"counts": dict(report.counts), "problems": list(report.problems)},
    )
