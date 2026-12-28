"""The ``healthcheck`` step: count rows and reject a publishable key."""

from __future__ import annotations

from pipeline.healthcheck import key_role, run_healthcheck
from pipeline.steps import StepContext, StepResult, step

PUBLISHABLE_PREFIX = "sb_publishable_"
# Says nothing taken from the key itself.
PUBLISHABLE_KEY_PROBLEM = (
    "A publishable (browser) key was supplied. Use the service role key in SUPABASE_SERVICE_KEY."
)


@step("healthcheck")
def healthcheck(ctx: StepContext) -> StepResult:
    """Wrap ``run_healthcheck``; a publishable key also fails, judged by its shape."""
    report = run_healthcheck(ctx.client)
    key = ctx.settings.supabase_service_key
    role = key_role(key)
    if role == "anon" or key.startswith(PUBLISHABLE_PREFIX):
        report.problems.append(PUBLISHABLE_KEY_PROBLEM)
        report.ok = False
    counts = ", ".join(f"{table}={n}" for table, n in report.counts.items())
    if report.ok:
        summary = f"All checked tables readable: {counts}."
    else:
        summary = f"{len(report.problems)} problem(s): " + " ".join(report.problems)
    summary += f" Key role: {role}."
    return StepResult(
        ok=report.ok,
        summary=summary,
        data={"key_role": role, "counts": dict(report.counts), "problems": list(report.problems)},
    )
