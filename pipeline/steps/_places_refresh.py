"""Helpers shared by the places refresh steps (``overture_refresh``, ``osm_refresh``).

``fetch_all`` reads every matching row past PostgREST's 1000-row cap;
``existing``, ``linked`` and ``keys`` turn rows into ``ExistingCafe`` values,
``(source, source_id) -> cafe_id`` and key sets; ``heal_unreviewed`` queues a
pending review for every unlinked ``cafe_sources`` key of a source that has none;
``heal_field_sources`` (task 79) writes the ``cafe_field_sources`` rows of cafes of a
source that have none (created by a run whose field-source upsert failed).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence, Set
from typing import Any

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.places.plan import Review, SourceKey, SourceRow
from pipeline.places.provenance import FIELDS, heal_field_source_rows, record_field_sources
from pipeline.places.writer import queue_missing_reviews

PAGE_SIZE = 1000
IN_CHUNK = 200
CAFE_COLUMNS = "id,name,address,phone,website,latitude,longitude,opening_hours"
SOURCE_COLUMNS = "source,source_id,cafe_id"
REVIEW_COLUMNS = "source,source_id"


def fetch_all(
    client: Any,
    table: str,
    columns: str,
    eq: Mapping[str, str] | None = None,
    null: str = "",
    within: tuple[str, Sequence[Any]] | None = None,
) -> list[Mapping[str, Any]]:
    """Every row of ``table`` matching ``eq`` (and ``null`` is null, and ``within``'s
    column in its values), ordered by id.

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
        if within is not None:
            query = query.in_(within[0], list(within[1]))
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


def existing(rows: list[Mapping[str, Any]]) -> list[ExistingCafe]:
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


def linked(rows: list[Mapping[str, Any]]) -> dict[SourceKey, int | None]:
    linked: dict[SourceKey, int | None] = {}
    for r in rows:
        source, source_id, cafe_id = r.get("source"), r.get("source_id"), r.get("cafe_id")
        if not isinstance(source, str) or not isinstance(source_id, str):
            continue
        valid_id = isinstance(cafe_id, int) and not isinstance(cafe_id, bool)
        linked[(source, source_id)] = cafe_id if valid_id else None
    return linked


def keys(rows: list[Mapping[str, Any]]) -> set[SourceKey]:
    keys: set[SourceKey] = set()
    for r in rows:
        source, source_id = r.get("source"), r.get("source_id")
        if isinstance(source, str) and isinstance(source_id, str):
            keys.add((source, source_id))
    return keys


def heal_unreviewed(
    client: Any,
    plan_reviews: Sequence[Review],
    errors: list[str],
    skip: Set[SourceKey],
    source: str,
) -> tuple[int, int]:
    """Queue a review for unlinked keys that have none; return (healed, remaining).

    Keys in ``skip`` (meant to be linked to a new cafe) are never healed; while
    unlinked they count as remaining. ``source`` picks the ``cafe_sources`` rows checked.

    ``remaining`` is -1 when the check itself could not read the tables.
    """
    try:
        unlinked = keys(
            fetch_all(client, "cafe_sources", SOURCE_COLUMNS, {"source": source}, null="cafe_id")
        )
        reviewed = keys(fetch_all(client, "cafe_match_reviews", REVIEW_COLUMNS, {"source": source}))
    except Exception as exc:  # reported by type only
        errors.append(f"review check: {type(exc).__name__}")
        return 0, -1
    missing = unlinked - reviewed
    heal = sorted(missing - skip)
    if not heal:
        return 0, len(missing)
    healed = queue_missing_reviews(client, heal, plan_reviews, errors)
    return healed, len(missing) - healed


def _chunks(ids: Sequence[int]) -> list[Sequence[int]]:
    return [ids[i : i + IN_CHUNK] for i in range(0, len(ids), IN_CHUNK)]


def _int(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _missing_fields(cafe: Mapping[str, Any], rows: Sequence[Mapping[str, Any]]) -> bool:
    """True when ``cafe`` has a non-null base field with no ``cafe_field_sources`` row."""
    have = {r.get("field") for r in rows}
    return any(cafe.get(f) not in (None, "") and f not in have for f in FIELDS)


def heal_field_sources(client: Any, source: str, request_id: int, errors: list[str]) -> int:
    """Write the missing field sources of ``source`` cafes, per field; returns rows written.

    Runs after the refresh's own ``cafe_field_sources`` upsert. Reads every cafe of
    ``source`` (paged past the response cap), their ``cafe_field_sources`` rows and
    linked ``cafe_sources`` records in chunks, and upserts what
    ``heal_field_source_rows`` lists with ``ignore_duplicates``, so a re-run writes
    nothing. A failed read or write is recorded in ``errors`` by type only.
    """
    try:
        cafes = fetch_all(client, "cafes", "id,source," + ",".join(FIELDS), {"source": source})
        by_id = {i: c for c in cafes if (i := _int(c.get("id"))) is not None}
        ids = sorted(by_id)
        rows_by_cafe: dict[int, list[Mapping[str, Any]]] = {}
        for chunk in _chunks(ids):
            for row in fetch_all(
                client,
                "cafe_field_sources",
                "id,cafe_id,field,harvest_request_id",
                within=("cafe_id", chunk),
            ):
                if (cafe_id := _int(row.get("cafe_id"))) is not None:
                    rows_by_cafe.setdefault(cafe_id, []).append(row)
        bare = [i for i in ids if _missing_fields(by_id[i], rows_by_cafe.get(i, ()))]
        linked_by_cafe: dict[int, list[SourceRow]] = {}
        for chunk in _chunks(bare):
            for row in fetch_all(
                client,
                "cafe_sources",
                "id,source,source_id,cafe_id,name,raw",
                {"source": source},
                within=("cafe_id", chunk),
            ):
                cafe_id, source_id = _int(row.get("cafe_id")), row.get("source_id")
                if cafe_id is None or not isinstance(source_id, str):
                    continue
                raw = row.get("raw")
                linked_by_cafe.setdefault(cafe_id, []).append(
                    SourceRow(
                        source=source,
                        source_id=source_id,
                        cafe_id=cafe_id,
                        name=str(row.get("name") or ""),
                        confidence=None,
                        raw=raw if isinstance(raw, Mapping) else {},
                    )
                )
    except Exception as exc:  # reported by type only
        errors.append(f"field source heal read: {type(exc).__name__}")
        return 0
    wanted = set(bare)
    rows = heal_field_source_rows(
        [c for c in cafes if _int(c.get("id")) in wanted],
        rows_by_cafe,
        linked_by_cafe,
        source,
        request_id,
    )
    return record_field_sources(client, rows, errors)


__all__ = [
    "CAFE_COLUMNS",
    "PAGE_SIZE",
    "REVIEW_COLUMNS",
    "SOURCE_COLUMNS",
    "existing",
    "fetch_all",
    "heal_field_sources",
    "heal_unreviewed",
    "keys",
    "linked",
]
