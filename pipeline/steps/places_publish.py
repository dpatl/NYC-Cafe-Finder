"""Step ``places_publish`` (task 473): merge the stored build into the live tables.

Reads the ``build_id`` of ``places_build_cafes`` and calls the SQL function
``places_publish``, which does the whole merge in one transaction and refuses a build that
is not whole. The step itself writes nothing. There is no "latest" build to choose: rows of
two builds mean a ``places_build`` run failed or is running, and nothing is published.

Dry run: set ``PLACES_PUBLISH_DRY_RUN=1``; the function counts and rolls back. Unset, empty
or ``0`` is a real run; any other value is treated as a dry run.

``data`` has ``build_id`` and, after an answer, ``counts`` (live table -> inserted, updated,
deleted, id_conflicts) and ``id_conflicts`` (keys whose live link the build would move).
``ok`` is false on any conflict or error.
"""

from __future__ import annotations

import os
from typing import Any

from pipeline.steps import StepContext, StepResult, step

DRY_RUN_ENV = "PLACES_PUBLISH_DRY_RUN"
SHADOW_TABLE = "places_build_cafes"
RPC = "places_publish"
LIVE_TABLES = ("cafes", "cafe_sources", "cafe_field_sources", "cafe_match_reviews")
COUNT_KEYS = ("inserted", "updated", "deleted", "id_conflicts")


def _build_ids(client: Any) -> list[str]:
    """Up to two distinct build ids of the shadow cafes, whatever the server's row cap."""
    first = client.table(SHADOW_TABLE).select("build_id").limit(1).execute().data
    if not first:
        return []
    one = first[0]["build_id"]
    other = client.table(SHADOW_TABLE).select("build_id").neq("build_id", one).limit(1)
    return [one, *(row["build_id"] for row in other.execute().data)]


def _well_formed(answer: object) -> bool:
    if not isinstance(answer, dict) or not isinstance(answer.get("id_conflicts"), list):
        return False
    counts = answer.get("counts")
    return isinstance(counts, dict) and all(
        isinstance(counts.get(table), dict)
        and all(type(counts[table].get(key)) is int for key in COUNT_KEYS)
        for table in LIVE_TABLES
    )


def _failed(why: str, data: dict[str, object] | None = None) -> StepResult:
    return StepResult(ok=False, summary=f"places_publish: {why}", data=data or {})


@step("places_publish")
def places_publish(ctx: StepContext) -> StepResult:
    dry_run = os.environ.get(DRY_RUN_ENV, "") not in ("", "0")
    try:
        build_ids = _build_ids(ctx.client)
    except Exception as exc:  # reported by type only
        return _failed(f"reading {SHADOW_TABLE} failed: {type(exc).__name__}")
    if not build_ids:
        return _failed("no build to publish")
    if len(build_ids) > 1:
        return _failed("the shadow tables hold more than one build; nothing published")

    data: dict[str, object] = {"build_id": build_ids[0]}
    try:
        answer: Any = (
            ctx.client.rpc(RPC, {"build_id": build_ids[0], "dry_run": dry_run}).execute().data
        )
    except Exception as exc:  # reported by type only
        return _failed(f"the merge failed: {type(exc).__name__}", data)
    if not _well_formed(answer):
        return _failed("the function's answer has no readable counts", data)

    counts, conflicts = answer["counts"], answer["id_conflicts"]
    data |= {"counts": counts, "id_conflicts": conflicts}
    text = "; ".join(
        f"{table} inserted={counts[table]['inserted']} updated={counts[table]['updated']}"
        for table in LIVE_TABLES
    )
    mode = " dry run, nothing written" if dry_run else ""
    if conflicts:
        text += f"; {len(conflicts)} id conflict(s), those links left as they are"
    return StepResult(ok=not conflicts, summary=f"places_publish{mode}: {text}", data=data)
