"""Acceptance tests for task 32: ``pipeline.harvest.instagram.from_instagram``.

Spec-only (no numbered criterion names Instagram): canonical ``/reel/`` and ``/p/``
urls, caption plus accessibility caption, creator map, transcript section.

Assumed interface: ``from_instagram(item, creator_ids, transcript=None) ->
DocumentRow`` where ``item`` is one element of a scrapecreators
``instagram/user-reels`` ``items`` list (``code`` shortcode, ``caption.text``,
``user.username``, ``media_type`` 2 = video, 1 = photo; ``product_type`` ``clips`` =
reel) and ``creator_ids`` maps a lowercase handle to a ``content_creators.id``.
"""

from __future__ import annotations

import json
from typing import Any

from tests.harvest_support import load_json, module, sha256_hex

CREATORS = {"newyorkespresso": 1}


def instagram() -> Any:
    return module("pipeline.harvest.instagram")


def _reel() -> Any:
    return load_json("instagram_user_reels.json")["items"][0]


def _photo() -> Any:
    return load_json("instagram_user_reels.json")["items"][1]


def test_spec_instagram_reel_url_media_kind_and_creator() -> None:
    row = instagram().from_instagram(_reel(), CREATORS)
    assert row.url == "https://www.instagram.com/reel/DAbC1x2YzQ9/"
    assert row.media_kind == "video"
    assert row.creator_id == 1
    assert row.source_type == "video"
    assert row.source_name == "instagram"
    assert row.content_hash == sha256_hex(row.body)


def test_spec_instagram_photo_post_url_and_media_kind() -> None:
    row = instagram().from_instagram(_photo(), CREATORS)
    assert row.url == "https://www.instagram.com/p/DAbC9z8YxW7/"
    assert row.media_kind == "photo"


def test_spec_instagram_body_has_caption_then_accessibility_caption() -> None:
    body = instagram().from_instagram(_reel(), CREATORS).body
    caption = "Best oat latte in Greenpoint and the big window seats are perfect for reading"
    alt = "A person sitting by a large window holding a latte"
    assert caption in body
    assert alt in body
    assert body.index(caption) < body.index(alt)


def test_spec_instagram_transcript_section_when_given() -> None:
    row = instagram().from_instagram(_reel(), CREATORS, transcript="Outlets by the window.")
    assert "Transcript:" in row.body
    assert row.body.index("Transcript:") < row.body.index("Outlets by the window.")


def test_spec_instagram_unknown_handle_gives_null_creator() -> None:
    assert instagram().from_instagram(_reel(), {}).creator_id is None


def test_spec_instagram_raw_meta_has_post_id_and_no_full_name() -> None:
    meta = json.dumps(instagram().from_instagram(_reel(), CREATORS).raw_meta)
    assert "DAbC1x2YzQ9" in meta or "3500000000000000001" in meta
    assert "Invented Name" not in meta
