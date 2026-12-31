"""The ``osm_refresh`` step: land NYC cafes from OpenStreetMap through Overpass.

Fetches ``OVERPASS_QUERY`` with ``pipeline.places.overpass.fetch`` (one retry on 429
or 504), maps elements with ``from_osm`` and lands the valid ones in ``osm_places``
with ``pipeline.steps._places_refresh.land`` (task 475). It reads no table and writes no
live one: cafes change only through ``places_build`` and ``places_publish``.

``data`` holds ``landed``, ``skipped`` and ``harvest_request_id``. A failed fetch is
``ok=False`` with the error type and status only (never the response body) and writes
nothing.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from pipeline.places.candidate import CafeCandidate
from pipeline.places.osm import OVERPASS_QUERY, from_osm
from pipeline.places.overpass import OVERPASS_URL, OverpassError, fetch
from pipeline.places.prepare import check_candidate
from pipeline.steps import StepContext, StepResult, step
from pipeline.steps._places_refresh import land


def _candidates(response: Mapping[str, Any]) -> tuple[list[CafeCandidate], int]:
    """Candidates from the Overpass ``elements`` and the number of elements skipped."""
    elements = response.get("elements")
    if not isinstance(elements, list):
        raise OverpassError("Overpass response has no elements list")
    candidates: list[CafeCandidate] = []
    invalid = 0
    for e in elements:
        c = from_osm(e)
        if c is not None:
            try:
                check_candidate(c)
            except ValueError:
                c = None
        if c is None:
            invalid += 1
        else:
            candidates.append(c)
    return candidates, invalid


def _failed(what: str, exc: Exception) -> StepResult:
    # OverpassError messages name only the status, never the body; others by type only.
    error = f"{what}: {exc}" if isinstance(exc, OverpassError) else f"{what}: {type(exc).__name__}"
    return StepResult(ok=False, summary=f"OSM: {error}; nothing written.", data={"errors": [error]})


@step("osm_refresh")
def osm_refresh(ctx: StepContext) -> StepResult:
    """Fetch the OSM cafes and land them; ``ok`` is false on any failure."""
    try:
        candidates, invalid = _candidates(fetch(OVERPASS_QUERY))
    except Exception as exc:  # reported without the response body
        return _failed("overpass fetch", exc)
    return land(
        ctx.client,
        "osm_places",
        "OSM",
        "overpass",
        "interpreter",
        {"url": OVERPASS_URL, "query": OVERPASS_QUERY},
        candidates,
        invalid,
    )
