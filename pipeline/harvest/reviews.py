"""A firecrawl-maps ``businesses/reviews`` batch for one cafe as one ``documents`` row.

Body: one entry per review with text, ``[r<n>] (<rating>/5, <YYYY-MM-DD>) <text>``,
followed by `` Owner response: <text>`` when the owner answered. Reviewer names,
photos and profile urls are never stored. Every review and response text is scrubbed
with ``pipeline.harvest.privacy.PersonNameScrubber`` built from every reviewer name in
the batch (full names in any case; name parts as written in Title and UPPER case,
and after a greeting; stoplisted words such as Coffee or May skipped), ``@handles``
become ``@[user]`` and Google Maps contributor links become ``[profile]``. Words of
the place's own name are never scrubbed (a reviewer "Joe" cannot erase "Joe
Coffee"), and anonymous placeholders ("A Google User") are not treated as names.

Review text also names staff ("Staffa poured my latte"), whom the reviewer names do
not cover. ``extra_names`` (the raw file's ``scrub_names``, filled by the agent after
reading the batch) are scrubbed the same way as reviewer names (task 38).

``raw_meta.review_ids`` holds the sha256 hex digest of each Google review id, never
the raw id (stable, so a later fetch can still tell reviews apart). ``review_url`` is
never stored, and a ``#review-<id>`` fragment written in review text is cut to
``#review``.

The url is ``<maps_url>#reviews-<YYYY-MM>``: one document per cafe per fetch month,
taken from ``fetched_at_ms`` when given (the response's ``observed_at_ms``), else
from the newest review.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime

from pipeline.harvest.document import DocumentRow, make_row
from pipeline.harvest.privacy import PersonNameScrubber, normalize, scrub_emails, scrub_handles

_REVIEW_FRAGMENT = re.compile(r"(#review)-[\w-]+", re.IGNORECASE)
_PROFILE = re.compile(r"\S*/maps/contrib/\S*|\S*google\.[a-z.]+/contrib/\S*", re.IGNORECASE)


def _str(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _num(value: object) -> int | float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return value


def _date(ms: object) -> datetime | None:
    n = _num(ms)
    return None if n is None else datetime.fromtimestamp(n / 1000, tz=UTC)


class _Scrubber:
    """Scrubs every review and response text of one batch."""

    def __init__(self, names: Sequence[str], place_name: str) -> None:
        self._names = PersonNameScrubber(names, protect=[place_name])

    def __call__(self, text: str) -> str:
        text = _PROFILE.sub("[profile]", scrub_emails(normalize(text)))
        text = _REVIEW_FRAGMENT.sub(r"\1", text)
        return self._names(scrub_handles(text))


def hash_review_id(review_id: str) -> str:
    """The sha256 hex digest of a Google review id."""
    return hashlib.sha256(review_id.encode("utf-8")).hexdigest()


def _rating(value: object) -> str:
    n = _num(value)
    if n is None:
        return "?"
    return str(int(n)) if float(n).is_integer() else str(n)


def from_reviews(
    place: Mapping[str, object],
    reviews: Sequence[Mapping[str, object]],
    cafe_id: int,
    fetched_at_ms: int | None = None,
    extra_names: Sequence[str] = (),
) -> DocumentRow:
    """One ``documents`` row holding every review with text for ``cafe_id``.

    ``extra_names`` are further person names to scrub, such as staff named in reviews.
    """
    maps_url = _str(place.get("maps_url")).split("#", 1)[0]
    if not maps_url:
        raise ValueError("place without maps_url")
    entries: list[str] = []
    review_ids: list[str] = []
    dates: list[datetime] = []
    names = [_str(r.get("author_name")) for r in reviews] + [_str(n) for n in extra_names]
    scrub = _Scrubber(names, _str(place.get("name")))
    for review in reviews:
        text = scrub(_str(review.get("text")))
        if not text:
            continue
        when = _date(review.get("published_at_ms"))
        if when is not None:
            dates.append(when)
        day = when.date().isoformat() if when else "undated"
        entry = f"[r{len(entries) + 1}] ({_rating(review.get('rating'))}/5, {day}) {text}"
        response = review.get("owner_response")
        reply = _str(response.get("text")) if isinstance(response, Mapping) else ""
        if reply:
            entry += " Owner response: " + scrub(reply)
        entries.append(entry)
        rid = _str(review.get("review_id"))
        if rid:
            review_ids.append(hash_review_id(rid))
    fetched = _date(fetched_at_ms) or (max(dates) if dates else None)
    if fetched is None:
        raise ValueError("no fetch time and no dated review to name the month")
    raw_meta: dict[str, object] = {
        "platform": "google_maps",
        "cafe_id": cafe_id,
        "place_id": _str(place.get("place_id")) or None,
        "feature_id": _str(place.get("feature_id")) or None,
        "rating": _num(place.get("rating")),
        "review_count": _num(place.get("review_count")),
        "reviews_kept": len(entries),
        "review_ids": review_ids,
    }
    name = _str(place.get("name"))
    return make_row(
        source_type="review",
        source_name="google_maps",
        url=f"{maps_url}#reviews-{fetched:%Y-%m}",
        creator_id=None,
        title=f"Google Maps reviews: {name}" if name else "Google Maps reviews",
        body="\n\n".join(entries),
        published_at=max(dates).isoformat() if dates else None,
        media_kind="text",
        raw_meta=raw_meta,
    )
