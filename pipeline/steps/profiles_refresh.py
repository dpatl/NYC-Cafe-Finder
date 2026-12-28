"""The ``profiles_refresh`` step: rebuild ``cafe_profiles`` from the stored mentions.

The aggregation lives only in the SQL function ``refresh_cafe_profiles()``; this step
calls it and reports its counts. A re-run over unchanged mentions writes nothing.
"""

from __future__ import annotations

from pipeline.steps import StepContext, StepResult, step

COUNT_KEYS = (
    "inserted",
    "updated",
    "unlinked",
    "unchanged",
    "profiles",
    "work_friendly_set_true",
    "work_friendly_set_false",
    "work_friendly_unchanged",
    "work_friendly_evidence_lost",
)


@step("profiles_refresh")
def profiles_refresh(ctx: StepContext) -> StepResult:
    """Call ``refresh_cafe_profiles``; a failed or malformed call is not ok."""
    try:
        counts: object = ctx.client.rpc("refresh_cafe_profiles", {}).execute().data
    except Exception as exc:  # reported by type only
        return StepResult(ok=False, summary=f"profiles: refresh failed: {type(exc).__name__}")
    if not isinstance(counts, dict) or not all(type(counts.get(k)) is int for k in COUNT_KEYS):
        return StepResult(ok=False, summary="profiles: refresh returned no counts")
    data: dict[str, object] = {key: counts[key] for key in COUNT_KEYS}
    summary = (
        f"profiles: {counts['profiles']} ({counts['inserted']} new, "
        f"{counts['updated']} changed, {counts['unlinked']} unlinked); "
        f"work_friendly set: {counts['work_friendly_set_true']} true, "
        f"{counts['work_friendly_set_false']} false"
    )
    return StepResult(ok=True, summary=summary, data=data)
