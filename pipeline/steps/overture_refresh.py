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
from collections.abc import Mapping, Sequence, Set
from typing import Any

import duckdb

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.places.candidate import CafeCandidate
from pipeline.places.nyc import NYC_BBOX
from pipeline.places.overture import from_overture
from pipeline.places.overture_parquet import enable_s3, query_places, release_from_env, release_url
from pipeline.places.plan import Review, SourceKey, build_plan
from pipeline.places.prepare import check_candidate
from pipeline.places.writer import apply_plan, queue_missing_reviews
from pipeline.steps import StepContext, StepResult, step

PAGE_SIZE = 1000
CAFE_COLUMNS = "id,name,address,phone,website,latitude,longitude,opening_hours"
SOURCE_COLUMNS = "source,source_id,cafe_id"
REVIEW_COLUMNS = "source,source_id"
SOURCE = "overture"


def _fetch_all(
    client: Any, table: str, columns: str, eq: Mapping[str, str] | None = None, null: str = ""
) -> list[Mapping[str, Any]]:
    """Every row of ``table`` matching ``eq`` (and ``null`` is null), ordered by id.

    Reads ``PAGE_SIZE`` ranges until a page comes back empty, so a server cap below
    ``PAGE_SIZE`` cannot end the read early.
    """
    rows: list[Mapping[str, Any]] = []
    start = 0
    while True:
        query = client.table(table).select(columns)
        for column, value in (eq or {}).items():
            query = query.eq(column, value)
        if null:
            query = query.is_(null, "null")
        page = query.order("id").range(start, start + PAGE_SIZE - 1).execute()
        data = list(page.data or [])
        if not data:
            return rows
        rows.extend(r for r in data if isinstance(r, Mapping))
        start += len(data)


def _opt_str(row: Mapping[str, Any], key: str) -> str | None:
    value = row.get(key)
    return value if isinstance(value, str) else None


def _opt_float(row: Mapping[str, Any], key: str) -> float | None:
    value = row.get(key)
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def _existing(rows: list[Mapping[str, Any]]) -> list[ExistingCafe]:
    cafes: list[ExistingCafe] = []
    for r in rows:
        cafe_id, name = r.get("id"), r.get("name")
        if isinstance(cafe_id, bool) or not isinstance(cafe_id, int) or not isinstance(name, str):
            continue
        cafes.append(
            ExistingCafe(
                id=cafe_id,
                name=name,
                address=_opt_str(r, "address"),
                phone=_opt_str(r, "phone"),
                website=_opt_str(r, "website"),
                latitude=_opt_float(r, "latitude"),
                longitude=_opt_float(r, "longitude"),
                opening_hours=_opt_str(r, "opening_hours"),
            )
        )
    return cafes


def _linked(rows: list[Mapping[str, Any]]) -> dict[SourceKey, int | None]:
    linked: dict[SourceKey, int | None] = {}
    for r in rows:
        source, source_id, cafe_id = r.get("source"), r.get("source_id"), r.get("cafe_id")
        if not isinstance(source, str) or not isinstance(source_id, str):
            continue
        valid_id = isinstance(cafe_id, int) and not isinstance(cafe_id, bool)
        linked[(source, source_id)] = cafe_id if valid_id else None
    return linked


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
        existing = _existing(_fetch_all(ctx.client, "cafes", CAFE_COLUMNS))
        linked = _linked(_fetch_all(ctx.client, "cafe_sources", SOURCE_COLUMNS, {"source": SOURCE}))
        reviewed = _keys(
            _fetch_all(ctx.client, "cafe_match_reviews", REVIEW_COLUMNS, {"source": SOURCE})
        )
    except Exception as exc:  # reported by type only
        return _failed(release, "database read", exc)

    unreviewed = {k for k, cafe_id in linked.items() if cafe_id is None and k not in reviewed}
    linked = {k: v for k, v in linked.items() if k not in unreviewed}
    plan = build_plan(candidates, existing, linked, unreviewed)
    stats = {**plan.stats, "skipped_invalid": invalid}
    errors: list[str] = []
    written = apply_plan(ctx.client, plan, errors)
    # A new cafe's key left unlinked (its link failed) is matched again next run.
    to_link = {k for n in plan.new_cafes for k in n.source_keys}
    healed, remaining = _heal_unreviewed(ctx.client, plan.reviews, errors, to_link)
    ok = not errors and remaining == 0
    summary = (
        f"Overture {release}: {len(candidates)} candidates, {written['new_cafes']} new cafes, "
        f"{written['source_rows']} source rows, {written['reviews']} reviews written, "
        f"{healed} missing reviews healed."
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
        },
    )


def _keys(rows: list[Mapping[str, Any]]) -> set[SourceKey]:
    keys: set[SourceKey] = set()
    for r in rows:
        source, source_id = r.get("source"), r.get("source_id")
        if isinstance(source, str) and isinstance(source_id, str):
            keys.add((source, source_id))
    return keys


def _heal_unreviewed(
    client: Any,
    plan_reviews: Sequence[Review],
    errors: list[str],
    skip: Set[SourceKey] = frozenset(),
    source: str = SOURCE,
) -> tuple[int, int]:
    """Queue a review for unlinked keys that have none; return (healed, remaining).

    Keys in ``skip`` (meant to be linked to a new cafe) are never healed; while
    unlinked they count as remaining. ``source`` picks the ``cafe_sources`` rows checked.

    ``remaining`` is -1 when the check itself could not read the tables.
    """
    try:
        unlinked = _keys(
            _fetch_all(client, "cafe_sources", SOURCE_COLUMNS, {"source": source}, null="cafe_id")
        )
        reviewed = _keys(
            _fetch_all(client, "cafe_match_reviews", REVIEW_COLUMNS, {"source": source})
        )
    except Exception as exc:  # reported by type only
        errors.append(f"review check: {type(exc).__name__}")
        return 0, -1
    missing = unlinked - reviewed
    heal = sorted(missing - skip)
    if not heal:
        return 0, len(missing)
    healed = queue_missing_reviews(client, heal, plan_reviews, errors)
    return healed, len(missing) - healed
