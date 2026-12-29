"""The ``creators_link`` step: link documents to their creators by account handle.

The matching lives only in the SQL function ``link_creator_documents()``; this step calls
it and reports how many documents it linked. A re-run links nothing new.
"""

from __future__ import annotations

from pipeline.steps import StepContext, StepResult, step


@step("creators_link")
def creators_link(ctx: StepContext) -> StepResult:
    """Call ``link_creator_documents``; a failed or malformed call is not ok."""
    try:
        linked: object = ctx.client.rpc("link_creator_documents", {}).execute().data
    except Exception as exc:  # reported by type only
        return StepResult(ok=False, summary=f"creators: link failed: {type(exc).__name__}")
    if type(linked) is not int or linked < 0:
        return StepResult(ok=False, summary="creators: link returned no count")
    return StepResult(ok=True, summary=f"linked {linked} documents", data={"linked": linked})
