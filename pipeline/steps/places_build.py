"""Step ``places_build`` (task 469): build the cafes into the ``places_build_*`` shadow tables.

Reads the three landing tables and the four state tables, runs
``pipeline.places.build.build_cafes`` and replaces the rows of the four shadow tables with
the new build's, under one new ``build_id``. It never touches a live table.

Dry run: set the environment variable ``PLACES_BUILD_DRY_RUN=1`` to compute and report
``data["counts"]`` and write nothing (there is no command line flag). Unset, empty or ``0``
is a real run; any other value is treated as a dry run.

``data`` has ``counts``, ``unreadable`` (landing table -> rows left out because they cannot
be read), ``unnamed_cafes`` (ids of cafes left out of ``places_build_cafes`` because they
have no name: a pinned cafe with no record left and no name override), ``holds``
(``{"kept": n, "ended": {reason: n}}``, the rows of ``cafe_match_holds``; see
``pipeline.places.build.split_holds``) and, after a write, ``build_id``. A held record
that cannot be mapped counts as ``changed``, not as unreadable.

Writes: there is no transaction, so the new build is inserted before the earlier ones are
deleted, ``places_build_cafes`` last in and first out. A failed insert removes the new
build's rows again. After a failed run the tables can still hold rows of two builds, so a
reader must not publish when ``places_build_cafes`` has more than one ``build_id``.

A single ``build_id`` does not prove the build is whole: a failed first build whose cleanup
also failed, or two overlapping runs, can leave a partial build under one ``build_id``. A
publisher must therefore check completeness too, not only count build ids: for example every
built cafe has at least one source row, and every linked source row's cafe is built or is in
``data["unnamed_cafes"]``.
"""

from __future__ import annotations

import contextlib
import math
import os
import uuid
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from datetime import date
from typing import Any

from pipeline.places.build import (
    BuildOutput,
    DohmhRecord,
    Hold,
    MatchDecisionRow,
    Override,
    build_cafes,
    split_holds,
)
from pipeline.places.candidate import CafeCandidate
from pipeline.places.osm import from_osm
from pipeline.places.overture import from_overture
from pipeline.places.plan import SourceKey
from pipeline.steps import StepContext, StepResult, step

DRY_RUN_ENV = "PLACES_BUILD_DRY_RUN"
PAGE_SIZE = 1000
INSERT_CHUNK = 500
LANDING_COLUMNS = "source_id,raw,harvest_request_id"
_MAPPERS = {"overture": from_overture, "osm": from_osm}
_ID_COLLISION = "two cafes have the id"  # how build_cafes words it


class _ReadError(Exception):
    """A failed read; the message holds the table and the exception type only."""


def _read(client: Any, table: str, columns: str, *key: str) -> list[dict[str, Any]]:
    """Every row of ``table``, paged in the order of its unique ``key``.

    Reads until a page comes back empty, so a server cap below ``PAGE_SIZE`` is safe.
    """
    rows: list[dict[str, Any]] = []
    try:
        while True:
            query = client.table(table).select(columns)
            for column in key:
                query = query.order(column)
            page = query.range(len(rows), len(rows) + PAGE_SIZE - 1).execute().data
            if not page:
                return rows
            rows.extend(page)
    except Exception as exc:  # reported by type only
        raise _ReadError(f"reading {table} failed: {type(exc).__name__}") from None


# --- DOHMH rows, read as the live cafes were made from them ----------------------------


def _text(value: object) -> str | None:
    """``value`` with runs of spaces made one, or None when blank or not a string."""
    return (" ".join(value.split()) or None) if isinstance(value, str) else None


def _coordinate(value: object) -> float | None:
    """A finite, non-zero number (DOHMH writes a missing coordinate as ``"0"``)."""
    if isinstance(value, bool) or not isinstance(value, str | int | float):
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return number if math.isfinite(number) and number != 0 else None


def _day(value: object) -> str | None:
    try:
        return date.fromisoformat(str(value)[:10]).isoformat()
    except ValueError:
        return None


def _dohmh_record(camis: str, raw: object) -> DohmhRecord | None:
    """The record of one ``dohmh_places`` row, or None without a usable name."""
    if not isinstance(raw, Mapping) or (name := _text(raw.get("dba"))) is None:
        return None
    road = (_text(raw.get("building")), _text(raw.get("street")))
    borough = _text(raw.get("boro"))
    return DohmhRecord(
        camis=camis,
        name=name,
        address=" ".join(part for part in road if part) or None,
        borough=None if borough == "0" else borough,
        zipcode=_text(raw.get("zipcode")),
        phone=_text(raw.get("phone")),
        latitude=_coordinate(raw.get("latitude")),
        longitude=_coordinate(raw.get("longitude")),
        neighborhood_code=_text(raw.get("nta")),
        last_inspection_date=_day(raw.get("inspection_date")),
    )


# --- read and build --------------------------------------------------------------------


def _build(
    client: Any,
) -> tuple[BuildOutput, set[int], dict[str, int], dict[str, object]]:
    """The build of the seven input tables, the pinned cafe ids, the unreadable rows and
    the report on the holds."""
    dohmh_rows = _read(client, "dohmh_places", LANDING_COLUMNS, "source_id")
    overture_rows = _read(client, "overture_places", LANDING_COLUMNS, "source_id")
    osm_rows = _read(client, "osm_places", LANDING_COLUMNS, "source_id")
    identity_rows = _read(
        client, "cafe_identity", "source,source_id,cafe_id", "source", "source_id"
    )
    decision_rows = _read(
        client,
        "match_decisions",
        "source,source_id,candidate_cafe_id,decision",
        "source",
        "source_id",
        "candidate_cafe_id",
    )
    override_rows = _read(client, "cafe_overrides", "cafe_id,field,value", "cafe_id", "field")
    hold_rows = _read(
        client, "cafe_match_holds", "source,source_id,record,reviews", "source", "source_id"
    )

    dohmh = [_dohmh_record(r["source_id"], r["raw"]) for r in dohmh_rows]
    places: dict[str, list[CafeCandidate | None]] = {
        "overture": [from_overture(r["raw"]) for r in overture_rows],
        "osm": [from_osm(r["raw"]) for r in osm_rows],
    }
    unreadable = {
        "dohmh_places": sum(r is None for r in dohmh),
        **{f"{source}_places": sum(c is None for c in found) for source, found in places.items()},
    }
    identity: dict[SourceKey, int] = {
        (r["source"], r["source_id"]): r["cafe_id"] for r in identity_rows
    }
    landed = {source: [c for c in found if c is not None] for source, found in places.items()}
    decisions = [
        MatchDecisionRow(r["source"], r["source_id"], r["candidate_cafe_id"], r["decision"])
        for r in decision_rows
    ]
    holds = [
        Hold(r["source"], r["source_id"], _MAPPERS[r["source"]](r["record"]), r["reviews"])
        for r in hold_rows
    ]
    output = build_cafes(
        landed,
        identity,
        decisions,
        [Override(r["cafe_id"], r["field"], r["value"]) for r in override_rows],
        [r for r in dohmh if r is not None],
        harvest_request_ids={
            (source, r["source_id"]): r["harvest_request_id"]
            for source, rows in (
                ("dohmh", dohmh_rows),
                ("overture", overture_rows),
                ("osm", osm_rows),
            )
            for r in rows
        },
        holds=holds,
    )
    kept, ended = split_holds(landed, identity, decisions, holds)
    report: dict[str, object] = {"kept": len(kept), "ended": ended}
    return output, set(identity.values()), unreadable, report


def _repeated(keys: Iterable[object]) -> int:
    return sum(n > 1 for n in Counter(keys).values())


def _counts(
    output: BuildOutput, cafes: Sequence[Mapping[str, Any]], pinned: set[int]
) -> dict[str, int]:
    legacy = sum(c["id"] in pinned for c in cafes)
    links = sum(s.cafe_id is not None for s in output.sources)
    return {
        "cafes": len(cafes),
        "legacy": legacy,
        "new": len(cafes) - legacy,
        "links": links,
        "unlinked": len(output.sources) - links,
        "reviews": len(output.reviews),
        "field_sources": len(output.field_sources),
        "id_collisions": _repeated(c["id"] for c in cafes),
    }


# --- write -----------------------------------------------------------------------------


def _insert(client: Any, table: str, rows: Sequence[Mapping[str, Any]]) -> None:
    for start in range(0, len(rows), INSERT_CHUNK):
        client.table(table).insert(list(rows[start : start + INSERT_CHUNK])).execute()


def _delete(client: Any, table: str) -> Any:
    """A delete on ``table``, still to be filtered and executed."""
    return client.table(table).delete()


def _deletes(client: Any) -> tuple[Any, ...]:
    return (
        _delete(client, "places_build_cafes"),  # first, see the module docstring
        _delete(client, "places_build_sources"),
        _delete(client, "places_build_field_sources"),
        _delete(client, "places_build_reviews"),
    )


def _replace(
    client: Any,
    build_id: str,
    cafes: Sequence[Mapping[str, Any]],
    output: BuildOutput,
) -> None:
    """Insert the new build, then delete every other one."""

    def stamped(rows: Iterable[object]) -> list[dict[str, Any]]:
        return [{"build_id": build_id, **vars(row)} for row in rows]

    try:
        _insert(client, "places_build_sources", stamped(output.sources))
        _insert(client, "places_build_field_sources", stamped(output.field_sources))
        _insert(client, "places_build_reviews", stamped(output.reviews))
        _insert(client, "places_build_cafes", [{"build_id": build_id, **c} for c in cafes])
    except Exception:
        for query in _deletes(client):
            with contextlib.suppress(Exception):  # the insert's error is the one to report
                query.eq("build_id", build_id).execute()
        raise
    for query in _deletes(client):
        query.neq("build_id", build_id).execute()


@step("places_build")
def places_build(ctx: StepContext) -> StepResult:
    dry_run = os.environ.get(DRY_RUN_ENV, "") not in ("", "0")
    try:
        output, pinned, unreadable, holds = _build(ctx.client)
    except _ReadError as exc:
        return StepResult(ok=False, summary=f"places_build: {exc}; nothing written", data={})
    except ValueError as exc:  # the build refuses the landed rows or the hand-kept state
        counts = _counts(BuildOutput((), (), (), (), {}), (), set())
        counts["id_collisions"] = int(str(exc).startswith(_ID_COLLISION))
        return StepResult(
            ok=False,
            summary=f"places_build: build refused ({exc}); nothing written",
            data={"counts": counts},
        )

    unnamed = [c.id for c in output.cafes if c.name is None]
    cafes = [vars(c) for c in output.cafes if c.name is not None]
    counts = _counts(output, cafes, pinned)
    data: dict[str, object] = {
        "counts": counts,
        "unreadable": unreadable,
        "unnamed_cafes": unnamed,
        "holds": holds,
    }
    repeated = {
        "cafe id": counts["id_collisions"],
        "source key": _repeated((s.source, s.source_id) for s in output.sources),
        "field source": _repeated((f.cafe_id, f.field, f.source) for f in output.field_sources),
    }
    if any(repeated.values()):
        found = ", ".join(f"{n} repeated {what}" for what, n in repeated.items() if n)
        return StepResult(
            ok=False, summary=f"places_build: {found} in the build; nothing written", data=data
        )

    text = ", ".join(f"{name}={value}" for name, value in counts.items())
    if any(unreadable.values()):
        text += f"; {sum(unreadable.values())} unreadable landed row(s)"
    if unnamed:
        text += f"; {len(unnamed)} cafe(s) without a name left out"
    if dry_run:
        return StepResult(
            ok=True, summary=f"places_build dry run, nothing written: {text}", data=data
        )

    build_id = str(uuid.uuid4())
    try:
        _replace(ctx.client, build_id, cafes, output)
    except Exception as exc:  # reported by type only
        return StepResult(
            ok=False,
            summary=f"places_build: writing the shadow tables failed: {type(exc).__name__}",
            data=data,
        )
    data["build_id"] = build_id
    return StepResult(ok=True, summary=f"places_build: {text}", data=data)
