"""The ``healthcheck`` step: count rows in the product tables."""

from __future__ import annotations

from pipeline.healthcheck import key_role, run_healthcheck
from pipeline.steps import StepContext, StepResult, step


@step("healthcheck")
def healthcheck(ctx: StepContext) -> StepResult:
    """Wrap ``run_healthcheck``; ``ok`` mirrors the report, the key role is informational."""
    report = run_healthcheck(ctx.client)
    role = key_role(ctx.settings.supabase_service_key)
    counts = ", ".join(f"{table}={n}" for table, n in report.counts.items())
    if report.ok:
        summary = f"All product tables readable: {counts}."
    else:
        summary = f"{len(report.problems)} problem(s): " + " ".join(report.problems)
    summary += f" Key role: {role}."
    return StepResult(
        ok=report.ok,
        summary=summary,
        data={"key_role": role, "counts": dict(report.counts), "problems": list(report.problems)},
    )
