"""A firecrawl-maps ``businesses/reviews`` batch for one cafe as one ``documents`` row.

Body: one entry per review with text, ``[r<n>] (<rating>/5, <YYYY-MM-DD>) <text>``,
followed by `` Owner response: <text>`` when the owner answered. Reviewer names,
photos and profile urls are never stored. In every review and response text, every
reviewer's full name in the batch (any letter case) becomes ``[name]``, and so does
each capitalised part of a name as written (``Will`` but not ``will``, so "I will
come back" survives a reviewer called Will Grace). Google Maps contributor profile
links become ``[profile]``.

The url is ``<maps_url>#reviews-<YYYY-MM>``: one document per cafe per fetch month,
taken from ``fetched_at_ms`` when given (the response's ``observed_at_ms``), else
from the newest review.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime

from pipeline.harvest.document import DocumentRow, make_row

_NAME_SPLIT = re.compile(r"[\s\-.]+")
_PROFILE = re.compile(r"\S*/maps/contrib/\S*|\S*google\.[a-z.]+/contrib/\S*", re.IGNORECASE)
MIN_PART_CHARS = 2


def _str(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _num(value: object) -> int | float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return value


def _date(ms: object) -> datetime | None:
    n = _num(ms)
    return None if n is None else datetime.fromtimestamp(n / 1000, tz=UTC)


class _NameScrubber:
    """Replaces every reviewer name of a batch (see the module docstring)."""

    def __init__(self, names: Sequence[str]) -> None:
        full = sorted({n for n in names if n}, key=lambda n: (-len(n), n))
        parts = sorted(
            {
                p
                for n in full
                for p in _NAME_SPLIT.split(n)
                if len(p) >= MIN_PART_CHARS and p[:1].isupper()
            },
            key=lambda p: (-len(p), p),
        )
        self._full = self._compile(full, re.IGNORECASE)
        self._parts = self._compile(parts, 0)

    @staticmethod
    def _compile(words: Sequence[str], flags: int) -> re.Pattern[str] | None:
        if not words:
            return None
        alternation = "|".join(re.escape(w) for w in words)
        return re.compile(rf"(?<!\w)(?:{alternation})(?!\w)", flags)

    def __call__(self, text: str) -> str:
        text = _PROFILE.sub("[profile]", text)
        for pattern in (self._full, self._parts):
            if pattern is not None:
                text = pattern.sub("[name]", text)
        return text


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
) -> DocumentRow:
    """One ``documents`` row holding every review with text for ``cafe_id``."""
    maps_url = _str(place.get("maps_url")).split("#", 1)[0]
    if not maps_url:
        raise ValueError("place without maps_url")
    entries: list[str] = []
    review_ids: list[str] = []
    dates: list[datetime] = []
    scrub = _NameScrubber([_str(r.get("author_name")) for r in reviews])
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
            review_ids.append(rid)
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
