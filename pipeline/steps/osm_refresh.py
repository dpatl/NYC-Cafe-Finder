"""The ``osm_refresh`` step: load NYC cafes from OpenStreetMap through Overpass.

Fetches ``OVERPASS_QUERY`` with ``pipeline.places.overpass.fetch`` (one retry on 429
or 504), maps elements with ``from_osm``, reads the existing ``cafes`` and the ``osm``
rows of ``cafe_sources`` and ``cafe_match_reviews``, builds the plan with
``build_plan`` and writes it with ``apply_plan``, then heals unlinked ``osm`` keys
with no review, exactly as ``overture_refresh`` does for ``overture``. The shared
helpers live in ``pipeline.steps._places_refresh``.

``data`` holds ``stats`` (the plan's, plus ``skipped_invalid``), ``written`` (the
writer's counts), ``unreviewed_healed``, ``unreviewed_remaining`` and ``errors``
(``"<what>: <ExceptionType>"``). A failed fetch is ``ok=False`` with the error type
and status only (never the response body) and writes nothing. Re-running against
the written state adds no cafes and no reviews.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any

from pipeline.places.candidate import CafeCandidate
from pipeline.places.osm import OVERPASS_QUERY, from_osm
from pipeline.places.overpass import OVERPASS_URL, OverpassError, fetch
from pipeline.places.plan import NewCafe, build_plan
from pipeline.places.prepare import check_candidate
from pipeline.places.provenance import field_source_rows, record_field_sources, record_request
from pipeline.places.writer import apply_plan
from pipeline.steps import StepContext, StepResult, step
from pipeline.steps._places_refresh import (
    CAFE_COLUMNS,
    REVIEW_COLUMNS,
    SOURCE_COLUMNS,
    existing,
    fetch_all,
    heal_field_sources,
    heal_unreviewed,
    keys,
    linked,
)

SOURCE = "osm"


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
    return StepResult(
        ok=False,
        summary=f"OSM: {error}; nothing written.",
        data={"stats": {}, "written": {}, "errors": [error]},
    )


@step("osm_refresh")
def osm_refresh(ctx: StepContext) -> StepResult:
    """Fetch, plan and write the OSM cafes; ``ok`` is false on any failed batch."""
    try:
        candidates, invalid = _candidates(fetch(OVERPASS_QUERY))
    except Exception as exc:  # reported without the response body
        return _failed("overpass fetch", exc)
    try:
        cafes = existing(fetch_all(ctx.client, "cafes", CAFE_COLUMNS))
        known = linked(fetch_all(ctx.client, "cafe_sources", SOURCE_COLUMNS, {"source": SOURCE}))
        reviewed = keys(
            fetch_all(ctx.client, "cafe_match_reviews", REVIEW_COLUMNS, {"source": SOURCE})
        )
    except Exception as exc:  # reported by type only
        return _failed("database read", exc)

    fetched_at = datetime.now(UTC).isoformat()
    try:
        request_id = record_request(
            ctx.client,
            "overpass",
            "interpreter",
            {"url": OVERPASS_URL, "query": OVERPASS_QUERY},
            fetched_at,
        )
    except Exception as exc:  # reported by type only; no provenance, no load
        return _failed("harvest request", exc)

    unreviewed = {k for k, cafe_id in known.items() if cafe_id is None and k not in reviewed}
    known = {k: v for k, v in known.items() if k not in unreviewed}
    plan = build_plan(candidates, cafes, known, unreviewed)
    stats = {**plan.stats, "skipped_invalid": invalid}
    errors: list[str] = []
    created: list[tuple[NewCafe, int]] = []
    filled: list[tuple[int, str, str]] = []
    written = apply_plan(ctx.client, plan, errors, created, filled)
    field_rows = field_source_rows(plan, created, filled, SOURCE, request_id, fetched_at)
    field_sources = record_field_sources(ctx.client, field_rows, errors)
    field_sources_healed = heal_field_sources(ctx.client, SOURCE, request_id, errors)
    to_link = {k for n in plan.new_cafes for k in n.source_keys}
    healed, remaining = heal_unreviewed(ctx.client, plan.reviews, errors, to_link, SOURCE)
    ok = not errors and remaining == 0
    summary = (
        f"OSM: {len(candidates)} candidates, {written['new_cafes']} new cafes, "
        f"{written['source_rows']} source rows, {written['reviews']} reviews written, "
        f"{healed} missing reviews healed, {field_sources_healed} missing field sources healed."
    )
    if remaining:
        summary += f" {remaining} unlinked source row(s) still without a review."
    if errors:
        summary += f" {len(errors)} failed batch(es): " + "; ".join(sorted(set(errors))) + "."
    return StepResult(
        ok=ok,
        summary=summary,
        data={
            "stats": stats,
            "written": written,
            "unreviewed_healed": healed,
            "unreviewed_remaining": remaining,
            "errors": errors,
            "provenance": {
                "harvest_request_id": request_id,
                "field_sources": field_sources,
                "field_sources_healed": field_sources_healed,
            },
        },
    )
