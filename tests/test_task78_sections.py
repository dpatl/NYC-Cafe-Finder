"""Acceptance tests for task 78: per-section provenance (review follow-ups (c) and (d)).

Pinned for the implementer:

- On-screen sticker text (TikTok TTS ``text_str``, ``pipeline.harvest.tiktok.tts_text``)
  gets its own section: ``from_tiktok`` writes it under an ``On-screen text:`` header
  (its own blank-line separated block, after the ``Transcript:`` block and before the
  photo-post text) instead of merging it into ``Transcript:``. A post with sticker text
  and no spoken transcript has no ``Transcript:`` block.
- ``locate_quote`` reports ``on_screen_text`` for a quote in that block (and
  ``LOCATOR_SQL`` agrees: ``tests/test_task78_postgres.py``).
- Stored bodies keep their meaning: a body written before task 78 (sticker lines inside
  ``Transcript:``) still locates those quotes as ``transcript``, every task 77 section is
  unchanged, and re-preparing a stored sticker-only post is not refused as a transcript
  downgrade (``should_replace``), so the migration path is simply re-prepare and load.
- Per-section request keys: ``locate_quote(..., section_requests={section: request_key})``
  adds ``"request_key"`` to a found locator, the key of the request that produced the
  section holding the quote. ``harvest.prepare`` stores that mapping on each document as
  ``raw_meta.section_requests``: a TikTok caption (and its sticker text) points at its
  ``tiktok/user-videos`` request, the transcript at the ``tiktok/video`` request named in
  the raw file's ``harvest.transcripts`` for that post. A ``tiktok/video`` response maps
  every section to its own request.
"""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import pytest

from pipeline.provenance.locator import SECTIONS, locate_quote
from tests.harvest_support import load_json
from tests.task78_support import (
    TIKTOK_FEED_IDS,
    TIKTOK_VIDEO_ID,
    TTS_LINES,
    block_network,
    raw_metas,
    requests_file,
    run_prepare,
    sql_text,
)
from tests.test_task77_locator import TIKTOK_BODY

SPOKEN = "honestly the best latte i had all week and the seats are comfy"
PHOTO_TITLE = "Slide notes: quiet corner with big windows"
LEGACY_TTS_ONLY_BODY = "greenpoint work spot \U0001f4bb\n\nTranscript:\n" + "\n".join(TTS_LINES)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _video_item() -> dict[str, Any]:
    item: dict[str, Any] = load_json("tiktok_video_captions.json")["aweme_detail"]
    return item


def _tiktok_row(item: dict[str, Any], transcript: str | None) -> Any:
    from pipeline.harvest.tiktok import from_tiktok

    return from_tiktok(item, transcript, {})


def _locate(body: str, quote: str, **extra: Any) -> dict[str, object]:
    return locate_quote(body=body, quote=quote, source_type="video", source_name="tiktok", **extra)


def _block(body: str, header: str) -> str:
    """The text of the block that starts with ``header`` (up to the next blank line)."""
    start = body.index(header + "\n") + len(header) + 1
    end = body.find("\n\n", start)
    return body[start:] if end < 0 else body[start:end]


# --- (d) on-screen sticker text gets its own section ----------------------------------


def test_criterion_d_on_screen_text_is_a_locator_section() -> None:
    assert "on_screen_text" in SECTIONS


def test_criterion_d_sticker_text_gets_its_own_block_after_the_transcript() -> None:
    body = _tiktok_row(_video_item(), SPOKEN).body
    assert "\n\nOn-screen text:\n" in body
    assert body.index("Transcript:\n") < body.index("On-screen text:\n")
    on_screen = _block(body, "On-screen text:")
    transcript = _block(body, "Transcript:")
    for line in TTS_LINES:
        assert line in on_screen
        assert line not in transcript, "sticker text is still merged into the transcript"
    assert SPOKEN in transcript


def test_criterion_d_sticker_only_post_has_no_transcript_block() -> None:
    body = _tiktok_row(_video_item(), None).body
    assert "Transcript:" not in body
    assert all(line in _block(body, "On-screen text:") for line in TTS_LINES)


def test_criterion_d_locator_reports_on_screen_text_transcript_and_caption() -> None:
    item = _video_item()
    body = _tiktok_row(item, SPOKEN).body
    assert _locate(body, "outlets along the back wall")["section"] == "on_screen_text"
    assert _locate(body, "nobody rushes you")["section"] == "on_screen_text"
    assert _locate(body, "the best latte i had all week")["section"] == "transcript"
    caption = str(item["desc"]).split("#")[0].strip()[:30]
    assert caption, "fixture caption is empty"
    assert _locate(body, caption)["section"] == "caption"


def test_criterion_d_sticker_only_quote_is_on_screen_text() -> None:
    body = _tiktok_row(_video_item(), None).body
    assert _locate(body, "Wifi is fast and nobody rushes you")["section"] == "on_screen_text"


def test_criterion_d_photo_text_after_on_screen_text_is_description() -> None:
    item = copy.deepcopy(load_json("tiktok_user_videos.json")["aweme_list"][0])
    assert isinstance(item.get("image_post_info"), dict)
    item["image_post_info"]["title"] = PHOTO_TITLE
    item["content_model"] = copy.deepcopy(_video_item()["content_model"])
    body = _tiktok_row(item, SPOKEN).body
    assert body.index("On-screen text:\n") < body.index(PHOTO_TITLE)
    assert _locate(body, "quiet corner with big windows")["section"] == "description"
    assert _locate(body, "outlets along the back wall")["section"] == "on_screen_text"


# --- stored bodies stay stable -----------------------------------------------------------


def test_criterion_d_legacy_bodies_keep_their_sections() -> None:
    assert _locate(TIKTOK_BODY, "free wifi until 2am")["section"] == "transcript"
    assert _locate(TIKTOK_BODY, "where to work after 10pm")["section"] == "description"
    assert _locate(TIKTOK_BODY, "late night cafes in nyc")["section"] == "caption"
    assert _locate(LEGACY_TTS_ONLY_BODY, "nobody rushes you")["section"] == "transcript"


def test_criterion_d_reprepared_sticker_only_post_is_not_a_downgrade() -> None:
    from pipeline.harvest.document import content_hash
    from pipeline.harvest.sql import should_replace

    new = _tiktok_row(_video_item(), None)
    stored = {
        "url": new.url,
        "body": LEGACY_TTS_ONLY_BODY,
        "raw_meta": {"platform": "tiktok", "aweme_id": TIKTOK_VIDEO_ID, "has_transcript": True},
        "content_hash": content_hash(LEGACY_TTS_ONLY_BODY),
    }
    assert should_replace(stored, new), "the migration to On-screen text would be refused"


# --- (c) per-section request keys -------------------------------------------------------

SECTION_REQUESTS = {
    "caption": "t78:scrapecreators:tiktok/user-videos:7714000000000000048",
    "on_screen_text": "t78:scrapecreators:tiktok/user-videos:7714000000000000048",
    "transcript": "t78:scrapecreators:tiktok/video:7714000000000000048",
}


def test_criterion_c_locator_carries_the_request_key_of_its_section() -> None:
    body = _tiktok_row(_video_item(), SPOKEN).body
    caption = _locate(body, "outlets along the back wall", section_requests=SECTION_REQUESTS)
    spoken = _locate(body, "the best latte i had all week", section_requests=SECTION_REQUESTS)
    assert caption["request_key"] == SECTION_REQUESTS["on_screen_text"]
    assert spoken["request_key"] == SECTION_REQUESTS["transcript"]


def test_criterion_c_reddit_locator_keeps_permalink_and_gets_request_key() -> None:
    from tests.test_task77_locator import PERMALINK_B, REDDIT_BODY

    got = locate_quote(
        body=REDDIT_BODY,
        quote="Grumpy on Washington Ave is my pick",
        source_type="reddit",
        source_name="reddit",
        section_requests={"comment": "t78:reddit:t77post", "title": "t78:reddit:t77post"},
    )
    assert got == {
        "found": True,
        "section": "comment",
        "comment_permalink": PERMALINK_B,
        "request_key": "t78:reddit:t77post",
    }


def test_criterion_c_missing_quote_gets_no_request_key() -> None:
    got = _locate(TIKTOK_BODY, "not in the body at all", section_requests=SECTION_REQUESTS)
    assert got["found"] is False
    assert "request_key" not in got


def test_criterion_c_without_section_requests_the_locator_is_unchanged() -> None:
    assert _locate(TIKTOK_BODY, "free wifi until 2am") == {"found": True, "section": "transcript"}


def _feed_page_with_transcript() -> dict[str, Any]:
    page: dict[str, Any] = load_json("tiktok_user_videos.json")
    post = TIKTOK_FEED_IDS[1]
    page["transcripts"] = {post: SPOKEN}
    page["harvest"] = {
        "provider": "scrapecreators",
        "capability": "tiktok/user-videos",
        "params": {"handle": "wheretoworknyc"},
        "transcripts": {
            post: {
                "provider": "scrapecreators",
                "capability": "tiktok/video",
                "params": {"url": f"https://www.tiktok.com/@wheretoworknyc/video/{post}"},
                "request_id": "req-t78-video-0001",
            }
        },
    }
    return page


def test_criterion_c_prepare_records_the_transcript_request_per_post(tmp_path: Path) -> None:
    code, out = run_prepare(tmp_path, "tiktok", [_feed_page_with_transcript()])
    assert code == 0
    records = requests_file(out)
    post = TIKTOK_FEED_IDS[1]
    video = [r for r in records if r["capability"] == "tiktok/video"]
    assert len(video) == 1, "the transcript's tiktok/video request is not recorded"
    assert video[0]["external_request_id"] == "req-t78-video-0001"
    assert post in {str(v) for v in video[0]["query_or_params"].values()} | {
        str(video[0]["query_or_params"])
    }


def test_criterion_c_prepare_maps_caption_and_transcript_to_their_requests(
    tmp_path: Path,
) -> None:
    code, out = run_prepare(tmp_path, "tiktok", [_feed_page_with_transcript()])
    assert code == 0
    records = requests_file(out)
    keys = {r["capability"]: r["request_key"] for r in records if TIKTOK_FEED_IDS[1] in str(r)}
    metas = {m.get("aweme_id"): m for m in raw_metas(sql_text(out))}
    mapping = metas[TIKTOK_FEED_IDS[1]].get("section_requests")
    assert isinstance(mapping, dict), "raw_meta.section_requests missing"
    assert mapping["caption"] == keys["tiktok/user-videos"]
    assert mapping["transcript"] == keys["tiktok/video"]
    other = metas[TIKTOK_FEED_IDS[0]].get("section_requests")
    assert isinstance(other, dict)
    assert "transcript" not in other
    assert other["caption"] != mapping["caption"], "one request per item, not per batch"


def test_criterion_c_tiktok_video_response_maps_every_section_to_itself(tmp_path: Path) -> None:
    page = load_json("tiktok_video_captions.json")
    page["transcript"] = SPOKEN
    code, out = run_prepare(tmp_path, "tiktok_video", [page])
    assert code == 0
    (record,) = requests_file(out)
    (meta,) = raw_metas(sql_text(out))
    mapping = meta.get("section_requests")
    assert isinstance(mapping, dict)
    for section in ("caption", "transcript", "on_screen_text"):
        assert mapping[section] == record["request_key"], section
