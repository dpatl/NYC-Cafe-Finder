"""Retired CLI (task 78): ``python -m pipeline.places.prepare`` refuses to run.

It turned saved Alexandria ``places_in_bbox`` pages and a database snapshot into numbered
SQL files, but those loads recorded no provenance (no ``harvest_requests`` row, no
``cafe_field_sources``). Land places with the refresh steps instead (provenance of cafe
fields is written by ``places_build`` and ``places_publish``):
``python -m pipeline run overture_refresh`` (or ``osm_refresh``). Run with any arguments,
this module prints that on stderr, exits ``EXIT_RETIRED`` (2) and writes nothing (it
does not even create ``--out``).

``check_candidate`` stays: the refresh steps use it to skip a candidate that cannot be
rendered as SQL. ``from_overture`` is re-exported for older imports.
"""

from __future__ import annotations

import sys
from collections.abc import Sequence

from pipeline.places.candidate import CafeCandidate
from pipeline.places.overture import from_overture
from pipeline.places.sql import float_literal, jsonb_literal, text_literal

EXIT_RETIRED = 2
REFRESH_COMMAND = "python -m pipeline run overture_refresh"
RETIRED_MESSAGE = (
    "error: python -m pipeline.places.prepare is retired (task 78): its loads recorded no"
    f" provenance. Load places with `{REFRESH_COMMAND}` (or `python -m pipeline run"
    " osm_refresh`), which records a harvest_requests row and lands the places; cafes"
    " change only through places_build and places_publish. Nothing was written."
)

__all__ = ["EXIT_RETIRED", "REFRESH_COMMAND", "check_candidate", "from_overture", "main"]


def check_candidate(c: CafeCandidate) -> None:
    """Raise ValueError if any value of ``c`` (``raw`` included) cannot be rendered as SQL."""
    for text in (
        c.source,
        c.source_id,
        c.name,
        c.address,
        c.zipcode,
        c.borough,
        c.phone,
        c.website,
        c.primary_category,
        c.operating_status,
        c.brand,
        c.opening_hours,
        *c.alternate_categories,
        *c.category_hierarchy,
    ):
        text_literal(text)
    for number in (c.latitude, c.longitude, c.confidence):
        float_literal(number)
    jsonb_literal(c.raw)


def main(argv: Sequence[str] | None = None) -> int:
    """Refuse to run (see the module docstring); ``argv`` is ignored."""
    del argv
    print(RETIRED_MESSAGE, file=sys.stderr)
    return EXIT_RETIRED


if __name__ == "__main__":
    sys.exit(main())
