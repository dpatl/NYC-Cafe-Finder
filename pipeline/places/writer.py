"""Write a ``LoadPlan`` to Supabase with supabase-py table calls (no SQL, no RPC).

``apply_plan`` mirrors ``pipeline.places.sql.render_sql``, in foreign-key order:

1. ``cafe_sources`` upserts for ``plan.source_rows`` (``on_conflict="source,source_id"``;
   refreshes name, confidence, raw, ``updated_at``). Linked rows and unlinked rows go
   in separate batches. An unlinked batch is two calls: an ``ignore_duplicates``
   upsert with ``cafe_id: null`` that only creates missing rows, then a refresh upsert
   with no ``cafe_id`` key at all. PostgREST updates exactly the columns sent, so an
   unlinked row never nulls an existing link (the SQL path's ``coalesce``).
2. New cafes: ``cafes`` inserts (never sending ``id``; ``phone`` here is the
   Overture phone of a cafe that did not exist). Each returned row is checked against
   what was sent (name, latitude, longitude); on any mismatch the batch is recorded as
   ``cafes: UnexpectedInsertResponse`` and not linked. Then ``cafe_sources`` upserts
   with ``ignore_duplicates`` link every source key of each new cafe to the returned
   id, so a key that already exists is never moved (the SQL path's ``do nothing``).
   A key in ``plan.relink`` (its row exists unlinked, with no review) is then linked
   by one ``cafe_sources`` update filtered on ``cafe_id`` being null.
3. Fills of ``website``/``opening_hours`` on existing cafes, one update per column
   filtered on the column being null, so a non-null value is never overwritten.
   ``phone`` is never written to an existing cafe (it belongs to DOHMH).
4. Pending reviews, last: upsert with ``ignore_duplicates`` on
   ``source,source_id,candidate_cafe_id`` (a nulls-not-distinct unique key).

``queue_missing_reviews`` heals unlinked keys that have no review: it re-sends the
current plan's reviews for a key, and writes a null-candidate pending review only for
a key the plan has none for (a review batch that failed in an earlier run).

Upserts use ``returning=minimal``. A failed batch never raises: it is recorded as
``"<table>: <ExceptionType>"`` (never the response text) in ``errors`` when a list
is passed, counted in ``failed_batches``, and the remaining batches still run. The
returned counts are the rows sent in batches that succeeded.
"""

from __future__ import annotations

import collections
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any

from postgrest.types import ReturnMethod

from pipeline.places.plan import LoadPlan, NewCafe, Review, SourceKey, SourceRow

BATCH_SIZE = 500
SOURCES_CONFLICT = "source,source_id"
REVIEWS_CONFLICT = "source,source_id,candidate_cafe_id"
FILL_COLUMNS = ("website", "opening_hours")
COORD_TOLERANCE = 1e-6
HEAL_RULE = "review_missing_healed"


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _source_payload(row: SourceRow, cafe_id: int | None, now: str) -> dict[str, Any]:
    """The upsert body for ``row``; without a ``cafe_id`` key when ``cafe_id`` is None."""
    payload: dict[str, Any] = {
        "source": row.source,
        "source_id": row.source_id,
        "name": row.name,
        "confidence": row.confidence,
        "raw": dict(row.raw),
        "updated_at": now,
    }
    if cafe_id is not None:
        payload["cafe_id"] = cafe_id
    return payload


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


def _batches(rows: Sequence[Any]) -> list[Sequence[Any]]:
    """``rows`` in slices of ``BATCH_SIZE`` (read at call time)."""
    size = BATCH_SIZE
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


def _upsert_sources(
    client: Any,
    writer: _Writer,
    payload: Sequence[Mapping[str, Any]],
    ignore_duplicates: bool = False,
) -> tuple[int, set[SourceKey]]:
    """Upsert ``payload``; rows with and without ``cafe_id`` never share a batch.

    Returns the rows written and the keys whose row may not exist (a failed linked
    batch, or a failed create of an unlinked batch).
    """
    written = 0
    failed: set[SourceKey] = set()
    linked = [dict(r) for r in payload if "cafe_id" in r]
    unlinked = [dict(r) for r in payload if "cafe_id" not in r]
    for batch in _batches(linked):
        if _upsert(client, writer, list(batch), ignore_duplicates):
            written += len(batch)
        else:
            failed.update(_key(r) for r in batch)
    for batch in _batches(unlinked):
        rows = list(batch)
        # Create missing keys unlinked (existing rows untouched), then refresh without
        # sending cafe_id, so an existing link is never cleared.
        created = _upsert(client, writer, [{**r, "cafe_id": None} for r in rows], True)
        if not created:
            failed.update(_key(r) for r in rows)
        elif ignore_duplicates or _upsert(client, writer, rows, False):
            written += len(rows)
    return written, failed


def _key(row: Mapping[str, Any]) -> SourceKey:
    return (str(row["source"]), str(row["source_id"]))


def _upsert(client: Any, writer: _Writer, rows: list[dict[str, Any]], ignore: bool) -> bool:
    result = writer.run(
        "cafe_sources",
        client.table("cafe_sources").upsert(
            rows,
            on_conflict=SOURCES_CONFLICT,
            ignore_duplicates=ignore,
            returning=ReturnMethod.minimal,
        ),
    )
    return result is not None


def _same_cafe(sent: Mapping[str, Any], got: object) -> bool:
    """True when the returned row ``got`` is the row ``sent`` (name and coordinates)."""
    if not isinstance(got, Mapping) or got.get("name") != sent["name"]:
        return False
    for key in ("latitude", "longitude"):
        value = got.get(key)
        if isinstance(value, bool) or not isinstance(value, int | float):
            return False
        if abs(float(value) - float(sent[key])) > COORD_TOLERANCE:
            return False
    cafe_id = got.get("id")
    return isinstance(cafe_id, int) and not isinstance(cafe_id, bool)


def _insert_new_cafes(
    client: Any,
    writer: _Writer,
    cafes: Sequence[NewCafe],
    now: str,
    created_ids: list[tuple[NewCafe, int]] | None = None,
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
        if len(returned) != len(batch) or not all(
            _same_cafe(sent, got) for sent, got in zip(rows, returned, strict=True)
        ):
            # Inserted, but the ids cannot be trusted: leave them unlinked; the next
            # run matches the new cafes as existing ones and links them.
            writer.failed += 1
            writer.errors.append("cafes: UnexpectedInsertResponse")
            continue
        for cafe, row in zip(batch, returned, strict=True):
            created += 1
            if created_ids is not None:
                created_ids.append((cafe, int(row["id"])))
            links.extend(_source_payload(s, int(row["id"]), now) for s in cafe.sources)
    return created, links


def _relink(
    client: Any, writer: _Writer, plan: LoadPlan, links: Sequence[Mapping[str, Any]], now: str
) -> int:
    """Link existing unlinked rows of ``plan.relink`` keys to their new cafe."""
    wanted = set(plan.relink)
    linked = 0
    for row in links:
        source, source_id = _key(row)
        if (source, source_id) not in wanted:
            continue
        result = writer.run(
            "cafe_sources",
            client.table("cafe_sources")
            .update({"cafe_id": row["cafe_id"], "updated_at": now})
            .eq("source", source)
            .eq("source_id", source_id)
            .is_("cafe_id", "null"),
        )
        if result is not None:
            linked += 1
    return linked


def _fill_cafes(
    client: Any,
    writer: _Writer,
    plan: LoadPlan,
    now: str,
    filled_values: list[tuple[int, str, str]] | None = None,
) -> int:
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
                if filled_values is not None and getattr(result, "data", None):
                    filled_values.append((update.cafe_id, column, value))
    return filled


def _insert_reviews(client: Any, writer: _Writer, reviews: Sequence[Review]) -> list[Review]:
    """Upsert ``reviews``; return those in batches that succeeded."""
    written: list[Review] = []
    for batch in _batches(reviews):
        rows = [_review_payload(r) for r in batch]
        result = writer.run(
            "cafe_match_reviews",
            client.table("cafe_match_reviews").upsert(
                rows,
                on_conflict=REVIEWS_CONFLICT,
                ignore_duplicates=True,
                returning=ReturnMethod.minimal,
            ),
        )
        if result is not None:
            written.extend(batch)
    return written


def apply_plan(
    client: Any,
    plan: LoadPlan,
    errors: list[str] | None = None,
    created: list[tuple[NewCafe, int]] | None = None,
    filled: list[tuple[int, str, str]] | None = None,
) -> dict[str, int]:
    """Write ``plan`` through ``client``; return counts of rows sent in successful batches.

    ``created`` (if given) receives ``(new cafe, its id)`` for every cafe inserted with a
    trusted id, and ``filled`` ``(cafe_id, column, value)`` for every fill that changed a
    row (task 78: the refresh steps record their ``cafe_field_sources`` from them).

    Keys: ``source_rows``, ``new_cafes``, ``cafe_fills``, ``relinked`` (existing
    unlinked ``plan.relink`` rows linked to their new cafe), ``reviews``,
    ``reviews_skipped_source_failed``, ``failed_batches``. A review whose
    ``cafe_sources`` row failed to write is not sent (the foreign key would sink its
    whole batch); it is counted in ``reviews_skipped_source_failed``. Failures are
    appended to ``errors`` (if given) by type only.
    """
    writer = _Writer(errors)
    now = _now()
    sources, failed_keys = _upsert_sources(
        client, writer, [_source_payload(r, r.cafe_id, now) for r in plan.source_rows]
    )
    created_count, links = _insert_new_cafes(client, writer, plan.new_cafes, now, created)
    link_rows, _ = _upsert_sources(client, writer, links, ignore_duplicates=True)
    relinked = _relink(client, writer, plan, links, now)
    fills = _fill_cafes(client, writer, plan, now, filled)
    sendable = [r for r in plan.reviews if (r.source, r.source_id) not in failed_keys]
    reviews = _insert_reviews(client, writer, sendable)
    return {
        "source_rows": sources + link_rows,
        "new_cafes": created_count,
        "cafe_fills": fills,
        "relinked": relinked,
        "reviews": len(reviews),
        "reviews_skipped_source_failed": len(plan.reviews) - len(sendable),
        "failed_batches": writer.failed,
    }


def queue_missing_reviews(
    client: Any,
    keys: Sequence[SourceKey],
    plan_reviews: Sequence[Review] = (),
    errors: list[str] | None = None,
) -> int:
    """Queue reviews for ``keys`` (unlinked rows with no review); return keys healed.

    A key the current plan has reviews for gets exactly those (candidate, score and
    reasons kept, e.g. after its review batch failed this run). Only a key the plan
    has no review for gets a pending null-candidate review (``HEAL_RULE``). A key
    counts as healed when every row sent for it landed; existing reviews are left
    alone (``ignore_duplicates``).
    """
    by_key: dict[SourceKey, list[Review]] = {}
    for review in plan_reviews:
        by_key.setdefault((review.source, review.source_id), []).append(review)
    wanted = sorted(set(keys))
    rows: list[Review] = []
    for source, source_id in wanted:
        rows.extend(
            by_key.get((source, source_id))
            or [Review(source, source_id, None, 0.0, {"rule": HEAL_RULE})]
        )
    landed = _insert_reviews(client, _Writer(errors), rows)
    sent = collections.Counter((r.source, r.source_id) for r in rows)
    got = collections.Counter((r.source, r.source_id) for r in landed)
    return sum(1 for k in wanted if got[k] == sent[k])


__all__ = ["BATCH_SIZE", "HEAL_RULE", "apply_plan", "queue_missing_reviews"]
