"""Write a ``LoadPlan`` to Supabase with supabase-py table calls (no SQL, no RPC).

``apply_plan`` mirrors ``pipeline.places.sql.render_sql``, in foreign-key order:

1. ``cafe_sources`` upserts for ``plan.source_rows``
   (``on_conflict="source,source_id"``; refreshes name, confidence, raw, link,
   ``updated_at``). The link values come from the snapshot the plan was built from.
2. New cafes: ``cafes`` inserts (never sending ``id``; ``phone`` here is the
   Overture phone of a cafe that did not exist), then ``cafe_sources`` upserts
   linking every source key of each new cafe to the id the insert returned.
3. Fills of ``website``/``opening_hours`` on existing cafes, one update per column
   filtered on the column being null, so a non-null value is never overwritten.
   ``phone`` is never written to an existing cafe (it belongs to DOHMH).
4. Pending reviews, last: upsert with ``ignore_duplicates`` on
   ``source,source_id,candidate_cafe_id`` (a nulls-not-distinct unique key).

A failed batch never raises: it is recorded as ``"<table>: <ExceptionType>"`` (never
the response text) in ``errors`` when a list is passed, counted in
``failed_batches``, and the remaining batches still run. The returned counts are the
rows sent in batches that succeeded.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any

from pipeline.places.plan import LoadPlan, NewCafe, Review, SourceRow

BATCH_SIZE = 500
SOURCES_CONFLICT = "source,source_id"
REVIEWS_CONFLICT = "source,source_id,candidate_cafe_id"
FILL_COLUMNS = ("website", "opening_hours")


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _source_payload(row: SourceRow, cafe_id: int | None, now: str) -> dict[str, Any]:
    return {
        "source": row.source,
        "source_id": row.source_id,
        "cafe_id": cafe_id,
        "name": row.name,
        "confidence": row.confidence,
        "raw": dict(row.raw),
        "updated_at": now,
    }


def _cafe_payload(cafe: NewCafe) -> dict[str, Any]:
    return {
        "source": cafe.source,
        "camis": None,
        "name": cafe.name,
        "address": cafe.address,
        "borough": cafe.borough,
        "zipcode": cafe.zipcode,
        "phone": cafe.phone,
        "website": cafe.website,
        "latitude": cafe.latitude,
        "longitude": cafe.longitude,
        "opening_hours": cafe.opening_hours,
    }


def _review_payload(review: Review) -> dict[str, Any]:
    return {
        "source": review.source,
        "source_id": review.source_id,
        "candidate_cafe_id": review.candidate_cafe_id,
        "score": review.score,
        "reasons": dict(review.reasons),
        "status": "pending",
    }


def _batches(rows: Sequence[Any], size: int = BATCH_SIZE) -> list[Sequence[Any]]:
    return [rows[i : i + size] for i in range(0, len(rows), size)]


class _Writer:
    """Runs batches, collecting failures by exception type."""

    def __init__(self, errors: list[str] | None) -> None:
        self.errors = errors if errors is not None else []
        self.failed = 0

    def run(self, table: str, query: Any) -> Any | None:
        """``query.execute()``, or None (recorded) if it raises."""
        try:
            return query.execute()
        except Exception as exc:  # recorded by type only; never the response text
            self.failed += 1
            self.errors.append(f"{table}: {type(exc).__name__}")
            return None


def _upsert_sources(client: Any, writer: _Writer, payload: Sequence[Mapping[str, Any]]) -> int:
    written = 0
    for batch in _batches(payload):
        rows = [dict(r) for r in batch]
        result = writer.run(
            "cafe_sources",
            client.table("cafe_sources").upsert(rows, on_conflict=SOURCES_CONFLICT),
        )
        if result is not None:
            written += len(rows)
    return written


def _insert_new_cafes(
    client: Any, writer: _Writer, cafes: Sequence[NewCafe], now: str
) -> tuple[int, list[dict[str, Any]]]:
    """Insert ``cafes``; return how many were created and the link rows for them."""
    created = 0
    links: list[dict[str, Any]] = []
    for batch in _batches(cafes):
        rows = [_cafe_payload(c) for c in batch]
        result = writer.run("cafes", client.table("cafes").insert(rows))
        if result is None:
            continue
        returned = list(getattr(result, "data", None) or [])
        if len(returned) != len(batch):
            writer.failed += 1
            writer.errors.append("cafes: UnexpectedInsertResponse")
            continue
        for cafe, row in zip(batch, returned, strict=True):
            cafe_id = row.get("id") if isinstance(row, Mapping) else None
            if isinstance(cafe_id, bool) or not isinstance(cafe_id, int):
                writer.failed += 1
                writer.errors.append("cafes: UnexpectedInsertResponse")
                continue
            created += 1
            links.extend(_source_payload(s, cafe_id, now) for s in cafe.sources)
    return created, links


def _fill_cafes(client: Any, writer: _Writer, plan: LoadPlan, now: str) -> int:
    filled = 0
    for update in plan.cafe_updates:
        for column in FILL_COLUMNS:
            value = update.values.get(column)
            if not value:
                continue
            result = writer.run(
                "cafes",
                client.table("cafes")
                .update({column: value, "updated_at": now})
                .eq("id", update.cafe_id)
                .is_(column, "null"),
            )
            if result is not None:
                filled += 1
    return filled


def _insert_reviews(client: Any, writer: _Writer, reviews: Sequence[Review]) -> int:
    written = 0
    for batch in _batches(reviews):
        rows = [_review_payload(r) for r in batch]
        result = writer.run(
            "cafe_match_reviews",
            client.table("cafe_match_reviews").upsert(
                rows, on_conflict=REVIEWS_CONFLICT, ignore_duplicates=True
            ),
        )
        if result is not None:
            written += len(rows)
    return written


def apply_plan(client: Any, plan: LoadPlan, errors: list[str] | None = None) -> dict[str, int]:
    """Write ``plan`` through ``client``; return counts of rows sent in successful batches.

    Keys: ``source_rows``, ``new_cafes``, ``cafe_fills``, ``reviews``,
    ``failed_batches``. Failures are appended to ``errors`` (if given) by type only.
    """
    writer = _Writer(errors)
    now = _now()
    sources = _upsert_sources(
        client, writer, [_source_payload(r, r.cafe_id, now) for r in plan.source_rows]
    )
    created, links = _insert_new_cafes(client, writer, plan.new_cafes, now)
    sources += _upsert_sources(client, writer, links)
    fills = _fill_cafes(client, writer, plan, now)
    reviews = _insert_reviews(client, writer, plan.reviews)
    return {
        "source_rows": sources,
        "new_cafes": created,
        "cafe_fills": fills,
        "reviews": reviews,
        "failed_batches": writer.failed,
    }


__all__ = ["BATCH_SIZE", "apply_plan"]
