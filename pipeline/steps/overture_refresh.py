"""The ``overture_refresh`` step: load NYC cafes from the Overture places release.

Reads the release named by ``OVERTURE_RELEASE`` (default
``pipeline.places.overture_parquet.DEFAULT_RELEASE``) with DuckDB over ``NYC_BBOX``,
maps records with ``from_overture``, reads the existing ``cafes`` and the
``overture`` rows of ``cafe_sources`` through the client (paging past PostgREST's
1000-row response cap), builds the plan with ``build_plan`` and writes it with
``apply_plan``.

Before planning, an unlinked ``overture`` key with no review row at all is dropped
from the linked keys, so it is matched again and gets its real candidates (a key that
now comes out new links its existing row, see ``LoadPlan.relink``).

Then it heals: every unlinked ``overture`` row of ``cafe_sources`` must have a
review. A key with no review row at all (a review batch failed after its source rows
were written; the next plan treats the key as already linked and would never queue
one) gets the current plan's reviews for it if there are any (candidate, score and
reasons kept), else a pending null-candidate review. A key whose only reviews are resolved
(for example rejected) is a decision and is left alone.

``data`` holds ``release``, ``stats`` (the plan's), ``written`` (the writer's
counts), ``unreviewed_healed``, ``unreviewed_remaining`` and ``errors``
(``"<table>: <ExceptionType>"``). Any failed read or batch, or a key still without a
review, makes ``ok`` false. Re-running against the written state adds no cafes and
no reviews.
"""

from __future__ import annotations

import os
from collections.abc import Sequence, Set
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Any

import duckdb

from pipeline.places.candidate import CafeCandidate
from pipeline.places.nyc import NYC_BBOX
from pipeline.places.overture import from_overture
from pipeline.places.overture_parquet import enable_s3, query_places, release_from_env, release_url
from pipeline.places.plan import NewCafe, Review, SourceKey, build_plan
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

SOURCE = "overture"


def _candidates(source_glob: str) -> tuple[list[CafeCandidate], int]:
    """Candidates read from ``source_glob`` and the number of invalid records skipped."""
    con = duckdb.connect()
    try:
        if source_glob.startswith("s3://"):
            enable_s3(con)
        candidates: list[CafeCandidate] = []
        invalid = 0
        for record in query_places(con, source_glob, NYC_BBOX):
            c = from_overture(record)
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
    finally:
        con.close()


def _failed(release: str, what: str, exc: Exception) -> StepResult:
    error = f"{what}: {type(exc).__name__}"
    return StepResult(
        ok=False,
        summary=f"Overture {release}: {error}; nothing written.",
        data={"release": release, "stats": {}, "written": {}, "errors": [error]},
    )


@step("overture_refresh")
def overture_refresh(ctx: StepContext) -> StepResult:
    """Read, plan and write one Overture release; ``ok`` is false on any failed batch."""
    release = release_from_env(os.environ)
    try:
        candidates, invalid = _candidates(release_url(release))
    except Exception as exc:  # reported by type only
        return _failed(release, "overture read", exc)
    try:
        cafes = existing(fetch_all(ctx.client, "cafes", CAFE_COLUMNS))
        known = linked(fetch_all(ctx.client, "cafe_sources", SOURCE_COLUMNS, {"source": SOURCE}))
        reviewed = keys(
            fetch_all(ctx.client, "cafe_match_reviews", REVIEW_COLUMNS, {"source": SOURCE})
        )
    except Exception as exc:  # reported by type only
        return _failed(release, "database read", exc)

    fetched_at = datetime.now(UTC).isoformat()
    try:
        request_id = record_request(
            ctx.client,
            "overture",
            "places_parquet",
            {"release": release, "source": release_url(release), "bbox": asdict(NYC_BBOX)},
            fetched_at,
        )
    except Exception as exc:  # reported by type only; no provenance, no load
        return _failed(release, "harvest request", exc)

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
    # A new cafe's key left unlinked (its link failed) is matched again next run.
    to_link = {k for n in plan.new_cafes for k in n.source_keys}
    healed, remaining = _heal_unreviewed(ctx.client, plan.reviews, errors, to_link)
    ok = not errors and remaining == 0
    summary = (
        f"Overture {release}: {len(candidates)} candidates, {written['new_cafes']} new cafes, "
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
            "release": release,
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


def _heal_unreviewed(
    client: Any,
    plan_reviews: Sequence[Review],
    errors: list[str],
    skip: Set[SourceKey] = frozenset(),
    source: str = SOURCE,
) -> tuple[int, int]:
    """``heal_unreviewed`` with ``source`` defaulting to ``overture`` (kept for callers)."""
    return heal_unreviewed(client, plan_reviews, errors, skip, source)
