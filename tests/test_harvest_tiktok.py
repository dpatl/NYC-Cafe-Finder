"""Acceptance tests for task 32: ``pipeline.harvest.tiktok.from_tiktok``.

Covers criterion 3 plus the spec's video-post and creator-map rules.

Assumed interface: ``from_tiktok(item, transcript, creator_ids) -> DocumentRow`` where
``item`` is one element of a scrapecreators ``tiktok/user-videos`` ``aweme_list``
(the handle is ``author.unique_id``, photo posts carry ``image_post_info``),
``transcript`` is ``str | None`` and ``creator_ids`` maps a lowercase handle to a
``content_creators.id``.
"""

from __future__ import annotations

import json
from typing import Any

from tests.harvest_support import load_json, module, sha256_hex

CREATORS = {"wheretoworknyc": 11, "someoneelse": 99}
TRANSCRIPT = "First stop has outlets under every table and the wifi is fast."


def from_tiktok(item: Any, transcript: str | None, creator_ids: Any) -> Any:
    return module("pipeline.harvest.tiktok").from_tiktok(item, transcript, creator_ids)


def _photo() -> Any:
    return load_json("tiktok_user_videos.json")["aweme_list"][0]


def _video() -> Any:
    return load_json("tiktok_user_videos.json")["aweme_list"][1]


def test_criterion_3_photo_post_url_matches_existing_rows() -> None:
    row = from_tiktok(_photo(), None, CREATORS)
    assert row.url == "https://www.tiktok.com/@wheretoworknyc/photo/7712591503838776589"


def test_criterion_3_photo_post_media_kind_and_creator_id() -> None:
    row = from_tiktok(_photo(), None, CREATORS)
    assert row.media_kind == "photo"
    assert row.creator_id == 11


def test_criterion_3_transcript_section_when_transcript_given() -> None:
    row = from_tiktok(_photo(), TRANSCRIPT, CREATORS)
    assert "Transcript:" in row.body
    assert row.body.index("3 laptop friendly cafes in Williamsburg") < row.body.index("Transcript:")
    assert row.body.index("Transcript:") < row.body.index(TRANSCRIPT)


def test_criterion_3_no_transcript_section_without_transcript() -> None:
    row = from_tiktok(_photo(), None, CREATORS)
    assert "Transcript:" not in row.body
    assert "3 laptop friendly cafes in Williamsburg with outlets" in row.body


def test_spec_tiktok_source_fields_and_hash() -> None:
    row = from_tiktok(_photo(), TRANSCRIPT, CREATORS)
    assert row.source_type == "video"
    assert row.source_name == "tiktok"
    assert row.content_hash == sha256_hex(row.body)


def test_spec_tiktok_video_post_url_and_media_kind() -> None:
    row = from_tiktok(_video(), None, CREATORS)
    assert row.url == "https://www.tiktok.com/@wheretoworknyc/video/7713000000000000001"
    assert row.media_kind == "video"


def test_spec_tiktok_unknown_handle_gives_null_creator() -> None:
    row = from_tiktok(_photo(), None, {"someoneelse": 99})
    assert row.creator_id is None


def test_spec_tiktok_raw_meta_has_post_id_and_no_cdn_or_nickname() -> None:
    row = from_tiktok(_photo(), None, CREATORS)
    meta = json.dumps(row.raw_meta)
    assert "7712591503838776589" in meta
    assert "Where To Work NYC" not in meta
    assert "6900000000000000001" not in meta  # author uid
    assert "tiktokcdn" not in meta  # signed media urls expire; never stored


def test_spec_tiktok_conversion_is_deterministic_and_hash_stable() -> None:
    a = from_tiktok(_photo(), TRANSCRIPT, CREATORS)
    b = from_tiktok(_photo(), TRANSCRIPT, CREATORS)
    assert a == b
    c = from_tiktok(_photo(), TRANSCRIPT + " Extra.", CREATORS)
    assert c.content_hash != a.content_hash
