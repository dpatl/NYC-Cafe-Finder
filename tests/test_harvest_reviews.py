"""Acceptance tests for task 32: ``pipeline.harvest.reviews.from_reviews``.

Covers criterion 5 plus the spec's url and ``raw_meta`` rules.

Assumed interface: ``from_reviews(place, reviews, cafe_id) -> DocumentRow`` where
``place`` is one firecrawl-maps ``businesses/search`` result (``maps_url``,
``feature_id``, ``place_id``, ``rating``, ``review_count``) and ``reviews`` the
``reviews`` list of a ``businesses/reviews`` response.
"""

from __future__ import annotations

import re
from typing import Any

from tests.harvest_support import REVIEWER_NAMES, all_text, load_json, module, sha256_hex

CAFE_ID = 1234


def _row() -> Any:
    place = load_json("maps_place.json")
    reviews = load_json("maps_reviews.json")["reviews"]
    return module("pipeline.harvest.reviews").from_reviews(place, reviews, CAFE_ID)


def test_criterion_5_one_document_with_r1_to_r3() -> None:
    row = _row()
    assert row.source_type == "review"
    for n in (1, 2, 3):
        assert f"[r{n}]" in row.body
    assert "[r4]" not in row.body
    body = row.body
    assert body.index("[r1]") < body.index("[r2]") < body.index("[r3]")


def test_criterion_5_review_entries_have_rating_and_text() -> None:
    body = _row().body
    assert re.search(r"\[r1\] \(5(\.0)?/5, [^)]+\) Plenty of outlets along the wall", body)
    assert re.search(r"\[r2\] \(3(\.0)?/5, [^)]+\) Coffee is great but it gets loud", body)
    assert re.search(r"\[r3\] \(4(\.0)?/5, [^)]+\) Laptops welcome on weekdays", body)


def test_criterion_5_no_reviewer_name_in_body_or_raw_meta() -> None:
    text = all_text(_row())
    for name in REVIEWER_NAMES:
        assert name not in text, f"{name!r} leaked into the document"


def test_spec_reviews_url_is_place_url_with_month_fragment() -> None:
    url = _row().url
    base = load_json("maps_place.json")["maps_url"]
    assert url.startswith(base + "#reviews-")
    assert re.fullmatch(re.escape(base) + r"#reviews-\d{4}-(0[1-9]|1[0-2])", url)


def test_spec_reviews_source_fields_raw_meta_and_hash() -> None:
    row = _row()
    assert row.source_name == "google_maps"
    assert row.media_kind == "text"
    assert row.creator_id is None
    assert row.content_hash == sha256_hex(row.body)
    meta = row.raw_meta
    assert meta["cafe_id"] == CAFE_ID
    flat = repr(meta)
    assert "ChIJinventedPlaceId0001" in flat or "0x89c2599c7e0e1b2f:0x1a2b3c4d5e6f7a8b" in flat
    assert "4.6" in flat
    assert "812" in flat


def test_spec_reviews_conversion_is_deterministic() -> None:
    assert _row() == _row()
