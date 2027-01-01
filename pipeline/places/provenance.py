"""Provenance of a places refresh (task 78): its ``harvest_requests`` row, and helpers
for the ``cafe_field_sources`` rows of base fields written on a cafe. Since task 475
the refresh steps only land records, so only ``record_request`` has a step caller.

Written through the supabase-py client, like ``pipeline.places.writer``:

- ``record_request`` inserts one ``harvest_requests`` row for the fetch a refresh ran
  (provider ``overpass`` with the Overpass query, or ``overture`` with the release) and
  returns its id. ``query_or_params`` goes through ``clean_params``, so no secret or
  signed url can reach it. Its ``request_key`` names the provider, capability and fetch
  time plus a random suffix: every run is a new fetch.
- ``field_source_rows`` lists, for each new cafe, one row per non-null base field
  (``FIELDS``) and, for each fill of an existing cafe, one row for the filled column:
  ``(cafe_id, field, value, source, source_record_id, fetched_at, harvest_request_id)``.
  ``source_record_id`` is the place id that supplied the value: the cafe's
  representative record for name, borough and coordinates, else the first linked record
  whose raw data holds the value (the representative one when none does).
- ``record_field_sources`` upserts them on ``(cafe_id, field, source)`` with
  ``ignore_duplicates``, so a re-run adds nothing and the first recorded source is
  kept. Failures are recorded by exception type only, as the writer does.
- ``heal_field_source_rows`` (task 79) lists rows for cafes of a given
  source that have no ``cafe_field_sources`` row from an earlier run (a cafe created
  by a run whose field-source upsert failed): one row per non-null base field the cafe
  does not have yet, the value its column as text, ``source_record_id`` a linked record
  of that source (the representative one, the record named like the cafe, for name,
  borough and coordinates; else the first, representative first, whose raw data holds
  the value), and this
  run's request with a note saying the row was healed.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Mapping, Sequence
from typing import Any

from postgrest.types import ReturnMethod

from pipeline.places.plan import LoadPlan, NewCafe, SourceRow
from pipeline.provenance.requests import clean_params

FIELDS = (
    "name",
    "address",
    "borough",
    "phone",
    "website",
    "opening_hours",
    "latitude",
    "longitude",
)
HEAD_FIELDS = frozenset({"name", "borough", "latitude", "longitude"})
FIELD_SOURCES_CONFLICT = "cafe_id,field,source"
BATCH_SIZE = 500


def record_request(
    client: Any,
    provider: str,
    capability: str,
    query: Mapping[str, object],
    fetched_at: str,
) -> int:
    """Insert this run's ``harvest_requests`` row; returns its id (raises on failure)."""
    params = clean_params(dict(query))
    key = f"{provider}:{capability}:{fetched_at}:{uuid.uuid4().hex[:8]}".lower()
    row = {
        "request_key": key,
        "provider": provider,
        "capability": capability,
        "query_or_params": params,
        "fetched_at": fetched_at,
    }
    result = client.table("harvest_requests").insert(row).execute()
    data = list(getattr(result, "data", None) or [])
    request_id = data[0].get("id") if data and isinstance(data[0], Mapping) else None
    if isinstance(request_id, bool) or not isinstance(request_id, int):
        raise RuntimeError("harvest_requests insert returned no id")
    return request_id


def _text(value: object) -> str | None:
    if value is None or (isinstance(value, str) and not value):
        return None
    return str(value)


def _donor(sources: Sequence[SourceRow], value: str, fallback: str | None) -> str | None:
    needle = value.lower()
    for source in sources:
        if needle in json.dumps(dict(source.raw), ensure_ascii=False, default=str).lower():
            return source.source_id
    return fallback


def field_source_rows(
    plan: LoadPlan,
    created: Sequence[tuple[NewCafe, int]],
    filled: Sequence[tuple[int, str, str]],
    source: str,
    request_id: int,
    fetched_at: str,
) -> list[dict[str, Any]]:
    """The ``cafe_field_sources`` rows of the cafes created and the fills that landed."""
    rows: list[dict[str, Any]] = []

    def add(cafe_id: int, name: str, value: str, record_id: str | None) -> None:
        rows.append(
            {
                "cafe_id": cafe_id,
                "field": name,
                "value": value,
                "source": source,
                "source_record_id": record_id,
                "fetched_at": fetched_at,
                "harvest_request_id": request_id,
            }
        )

    for cafe, cafe_id in created:
        for name in FIELDS:
            value = _text(getattr(cafe, name))
            if value is None:
                continue
            record = (
                cafe.source_id
                if name in HEAD_FIELDS
                else _donor(cafe.sources, value, cafe.source_id)
            )
            add(cafe_id, name, value, record)
    for cafe_id, name, value in filled:
        linked = [r for r in plan.source_rows if r.cafe_id == cafe_id and r.source == source]
        add(cafe_id, name, value, _donor(linked, value, linked[0].source_id if linked else None))
    return rows


HEAL_NOTE = (
    "healed: this field had no cafe_field_sources row when the heal pass ran;"
    " harvest_request_id is the run that healed it"
)


def _representative(cafe: Mapping[str, Any], linked: Sequence[SourceRow]) -> str:
    name = cafe.get("name")
    for source in linked:
        if source.name == name:
            return source.source_id
    return linked[0].source_id


def heal_field_source_rows(
    cafes: Sequence[Mapping[str, Any]],
    rows_by_cafe: Mapping[int, Sequence[Mapping[str, Any]]],
    linked_by_cafe: Mapping[int, Sequence[SourceRow]],
    source: str,
    request_id: int,
) -> list[dict[str, Any]]:
    """Rows that heal each non-null field of ``cafes`` of ``source`` that has no row yet.

    ``rows_by_cafe`` holds each cafe's existing ``cafe_field_sources`` rows; a field with
    a row (whatever request or source wrote it) is never written again, and the cafe's
    other fields are healed per field. A cafe with no linked record of ``source`` is never
    attributed to it.
    """
    out: list[dict[str, Any]] = []
    for cafe in cafes:
        cafe_id = cafe.get("id")
        if isinstance(cafe_id, bool) or not isinstance(cafe_id, int):
            continue
        if cafe.get("source") != source:
            continue
        existing = rows_by_cafe.get(cafe_id, ())
        linked = linked_by_cafe.get(cafe_id, ())
        if not linked:
            continue
        have = {r.get("field") for r in existing}
        head = _representative(cafe, linked)
        # The representative record first, as in ``NewCafe.sources``.
        ordered = sorted(linked, key=lambda r: r.source_id != head)
        for name in FIELDS:
            value = _text(cafe.get(name))
            if value is None or name in have:
                continue
            record = head if name in HEAD_FIELDS else _donor(ordered, value, head)
            out.append(
                {
                    "cafe_id": cafe_id,
                    "field": name,
                    "value": value,
                    "source": source,
                    "source_record_id": record,
                    "fetched_at": None,
                    "harvest_request_id": request_id,
                    "notes": HEAL_NOTE,
                }
            )
    return out


def record_field_sources(client: Any, rows: Sequence[Mapping[str, Any]], errors: list[str]) -> int:
    """Upsert ``rows`` (existing keys kept); returns the rows sent in batches that landed."""
    written = 0
    for i in range(0, len(rows), BATCH_SIZE):
        batch = [dict(r) for r in rows[i : i + BATCH_SIZE]]
        try:
            client.table("cafe_field_sources").upsert(
                batch,
                on_conflict=FIELD_SOURCES_CONFLICT,
                ignore_duplicates=True,
                returning=ReturnMethod.minimal,
            ).execute()
        except Exception as exc:  # recorded by type only; never the response text
            errors.append(f"cafe_field_sources: {type(exc).__name__}")
            continue
        written += len(batch)
    return written
