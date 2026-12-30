"""The ``dohmh_land`` step: land the DOHMH records of ``_cafes_raw`` in ``dohmh_places``.

Reads ``_cafes_raw`` (one row: ``payload``, ``fetched_at``) and writes only
``harvest_requests`` and ``dohmh_places``. Every record with a ``camis`` and a ``dba``
lands as it is (coordinates are not needed here), ``name`` = ``dba``, ``raw`` = the record.

Request key: **reused**. It is made from the payload's ``fetched_at``, so there is one
``harvest_requests`` row per extract: a second run over the same payload adds none, a new
fetch adds one. The seed load's own row (``dohmh:cafes_seed:...``) is not touched.

Places are upserted on ``source_id``; ``first_seen_at`` is never sent, so it is kept. A
place that is no longer in the payload stays. A failed batch stops the run as not ok;
running the step again completes the load.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime

from postgrest.types import ReturnMethod

from pipeline.steps import StepContext, StepResult, step

BATCH_SIZE = 500


def _failed(reason: str) -> StepResult:
    return StepResult(ok=False, summary=f"dohmh_land: {reason}")


def _filled(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _places(payload: list[object]) -> tuple[dict[str, dict[str, object]], int] | None:
    """``camis -> record`` and the number of records left out.

    Left out: no ``camis`` or ``dba``, or an exact repeat. None when two different records
    share a ``camis``: there is no way to tell which is right.
    """
    places: dict[str, dict[str, object]] = {}
    skipped = 0
    for record in payload:
        if not isinstance(record, dict):
            skipped += 1
            continue
        camis, dba = record.get("camis"), record.get("dba")
        if not isinstance(camis, str) or not camis.strip() or not _filled(dba):
            skipped += 1
            continue
        source_id = camis.strip()
        if source_id in places:
            if places[source_id] != record:
                return None
            skipped += 1
        places[source_id] = record
    return places, skipped


@step("dohmh_land")
def dohmh_land(ctx: StepContext) -> StepResult:
    """Upsert the staged DOHMH extract into ``dohmh_places``; errors are named by type."""
    try:
        rows: object = ctx.client.table("_cafes_raw").select("payload,fetched_at").execute().data
    except Exception as exc:  # reported by type only
        return _failed(f"reading _cafes_raw failed: {type(exc).__name__}")
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], Mapping):
        return _failed("_cafes_raw does not hold exactly one row")
    payload, fetched_at = rows[0].get("payload"), rows[0].get("fetched_at")
    if not isinstance(payload, list) or not isinstance(fetched_at, str) or not fetched_at:
        return _failed("_cafes_raw has no payload array or no fetched_at")
    found = _places(payload)
    if found is None:
        return _failed("two different records share a camis; nothing written")
    places, skipped = found
    if not places:
        return _failed(f"no record with a camis and a dba ({skipped} skipped)")

    request = {
        "request_key": f"dohmh:dohmh_land:{fetched_at}".lower(),
        "provider": "dohmh",
        "capability": "NYC Open Data DOHMH restaurant inspections (coffee/tea seed)",
        "query_or_params": {"rows": len(payload), "staged_in": "_cafes_raw"},
        "fetched_at": fetched_at,
    }
    try:
        # A real upsert, not ignore_duplicates: a repeat must return the row and its id.
        written: object = (
            ctx.client.table("harvest_requests")
            .upsert(request, on_conflict="request_key")
            .execute()
            .data
        )
    except Exception as exc:  # reported by type only
        return _failed(f"writing harvest_requests failed: {type(exc).__name__}")
    row = written[0] if isinstance(written, list) and written else None
    request_id = row.get("id") if isinstance(row, Mapping) else None
    if type(request_id) is not int:
        return _failed("harvest_requests returned no id")

    now = datetime.now(UTC).isoformat()
    bodies = [
        {
            "source_id": source_id,
            "name": record["dba"],
            "raw": record,
            "harvest_request_id": request_id,
            "last_seen_at": now,
        }
        for source_id, record in places.items()
    ]
    landed = 0
    for start in range(0, len(bodies), BATCH_SIZE):
        batch = bodies[start : start + BATCH_SIZE]
        try:
            ctx.client.table("dohmh_places").upsert(
                batch, on_conflict="source_id", returning=ReturnMethod.minimal
            ).execute()
        except Exception as exc:  # reported by type only
            return _failed(
                f"writing dohmh_places failed after {landed} of {len(bodies)} rows:"
                f" {type(exc).__name__}"
            )
        landed += len(batch)
    return StepResult(
        ok=True,
        summary=f"dohmh_land: {landed} places landed, {skipped} records skipped",
        data={"landed": landed, "skipped": skipped, "harvest_request_id": request_id},
    )
