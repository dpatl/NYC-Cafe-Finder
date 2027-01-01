"""The ``overture_refresh`` step: land the NYC cafes of an Overture places release.

Reads the release named by ``OVERTURE_RELEASE`` (default
``pipeline.places.overture_parquet.DEFAULT_RELEASE``) with DuckDB over ``NYC_BBOX``,
maps records with ``from_overture`` and lands the valid ones in ``overture_places``
with ``pipeline.steps._places_refresh.land`` (task 475). It reads no table and writes no
live one: cafes change only through ``places_build`` and ``places_publish``.

``data`` holds ``release``, ``landed``, ``skipped`` and ``harvest_request_id``. A failed
release read is ``ok=False`` with the error type only and writes nothing.
"""

from __future__ import annotations

import os
from dataclasses import asdict

import duckdb

from pipeline.places.candidate import CafeCandidate
from pipeline.places.nyc import NYC_BBOX
from pipeline.places.overture import from_overture
from pipeline.places.overture_parquet import enable_s3, query_places, release_from_env, release_url
from pipeline.places.prepare import check_candidate
from pipeline.steps import StepContext, StepResult, step
from pipeline.steps._places_refresh import land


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


@step("overture_refresh")
def overture_refresh(ctx: StepContext) -> StepResult:
    """Read one Overture release and land it; ``ok`` is false on any failure."""
    release = release_from_env(os.environ)
    try:
        candidates, invalid = _candidates(release_url(release))
    except Exception as exc:  # reported by type only
        error = f"overture read: {type(exc).__name__}"
        return StepResult(
            ok=False,
            summary=f"Overture {release}: {error}; nothing written.",
            data={"release": release, "errors": [error]},
        )
    return land(
        ctx.client,
        "overture_places",
        f"Overture {release}",
        "overture",
        "places_parquet",
        {"release": release, "source": release_url(release), "bbox": asdict(NYC_BBOX)},
        candidates,
        invalid,
        {"release": release},
    )
