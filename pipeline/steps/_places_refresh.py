"""The landing shared by the refresh steps (``overture_refresh``, ``osm_refresh``).

``land`` records the fetch as one new ``harvest_requests`` row and upserts the fetched
places on ``source_id`` into the step's landing table: ``name`` and ``raw`` of the
candidate, ``harvest_request_id`` and ``last_seen_at``. ``first_seen_at`` is never sent,
so it is kept. Nothing is read or deleted: a place that is gone from the source stays.

A fetch with no valid place is not ok and writes nothing. Of two records with one id the
first lands and the other is counted as skipped. A failed batch stops the run as not ok;
the batches before it stay, and running the step again completes the load.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any

from postgrest.types import ReturnMethod

from pipeline.places.candidate import CafeCandidate
from pipeline.places.provenance import record_request
from pipeline.steps import StepResult

BATCH_SIZE = 500


def land(
    client: Any,
    table: str,
    label: str,
    provider: str,
    capability: str,
    query: Mapping[str, object],
    candidates: Sequence[CafeCandidate],
    invalid: int,
    extra: Mapping[str, object] | None = None,
) -> StepResult:
    """Upsert ``candidates`` into ``table``; errors are named by type only.

    ``invalid`` counts the fetched records that gave no candidate; ``extra`` is added to
    the result's ``data``.
    """
    data: dict[str, object] = dict(extra or {})
    places: dict[str, CafeCandidate] = {}
    for candidate in candidates:
        places.setdefault(candidate.source_id, candidate)
    skipped = invalid + len(candidates) - len(places)
    data |= {"landed": 0, "skipped": skipped}

    def failed(reason: str) -> StepResult:
        return StepResult(ok=False, summary=f"{label}: {reason}", data=data)

    if not places:
        return failed(f"the fetch holds no valid place ({skipped} skipped); nothing written.")
    now = datetime.now(UTC).isoformat()
    try:
        request_id = record_request(client, provider, capability, query, now)
    except Exception as exc:  # reported by type only; no provenance, no load
        return failed(f"harvest request: {type(exc).__name__}; nothing written.")
    data["harvest_request_id"] = request_id

    rows = [
        {
            "source_id": source_id,
            "name": candidate.name,
            "raw": dict(candidate.raw),
            "harvest_request_id": request_id,
            "last_seen_at": now,
        }
        for source_id, candidate in places.items()
    ]
    landed = 0
    for start in range(0, len(rows), BATCH_SIZE):
        batch = rows[start : start + BATCH_SIZE]
        try:
            client.table(table).upsert(
                batch, on_conflict="source_id", returning=ReturnMethod.minimal
            ).execute()
        except Exception as exc:  # reported by type only
            return failed(
                f"writing {table} failed after {landed} of {len(rows)} rows: {type(exc).__name__}."
            )
        landed += len(batch)
        data["landed"] = landed
    return StepResult(
        ok=True, summary=f"{label}: {landed} places landed, {skipped} records skipped.", data=data
    )


__all__ = ["land"]
