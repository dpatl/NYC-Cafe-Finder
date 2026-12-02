"""Acceptance tests for task 49, part 1: TikTok ``text_extra`` offsets are UTF-16.

TikTok sends ``text_extra`` ``start``/``end`` as UTF-16 code unit offsets into
``desc``. An astral-plane emoji (📍 🥐 🍵 🫶 🏽, each two UTF-16 units) before a tag
shifts a code-point slice, so the multi-word display name ("@Sam Rivera") was not
found and its later words leaked ("@[user] Rivera"). These tests go through the
public ``pipeline.harvest.tiktok.from_tiktok`` only.

Fixture: ``tests/fixtures/firecrawl/tiktok_utf16_offsets.json`` (invented posts, offsets
in UTF-16 units). Two entries point at text that is not an ``@`` mention under either
a UTF-16 or a code-point reading; those must be skipped without an error and without
dropping the text they point at.

Task 68 (owner decision, 2026-12-02): tagged accounts now stay visible as written, so
every case below expects the tag's text unchanged; the offset readings must still
never drop or garble text.
"""

from __future__ import annotations

import re
from typing import Any

import pytest

from tests.harvest_support import load_json, module

FIXTURE = "tiktok_utf16_offsets.json"
TRANSCRIPTS = {
    "7700000000000049001": "shoutout @Sam Rivera for the wifi tip",
    "7700000000000049002": "thanks @Sam Rivera and @Tess Quillon",
    "7700000000000049003": "we went to Crumbly Crust Ko for the salt bread",
}


def from_tiktok(item: Any, transcript: str | None, keep_names: tuple[str, ...] = ()) -> Any:
    return module("pipeline.harvest.tiktok").from_tiktok(
        item, transcript, {"wheretoworknyc": 11}, keep_names=keep_names
    )


def _item(aweme_id: str) -> Any:
    for item in load_json(FIXTURE)["aweme_list"]:
        if item["aweme_id"] == aweme_id:
            return item
    raise KeyError(aweme_id)


def _row(aweme_id: str, keep_names: tuple[str, ...] = ()) -> Any:
    return from_tiktok(_item(aweme_id), TRANSCRIPTS.get(aweme_id), keep_names)


def _text(row: Any) -> str:
    return f"{row.title or ''}\n{row.body}"


def _has_word(text: str, word: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text, re.IGNORECASE) is not None


def _utf16_slice(text: str, start: int, end: int) -> str:
    return text.encode("utf-16-le")[2 * start : 2 * end].decode("utf-16-le")


def test_criterion_1_fixture_offsets_are_utf16_units_that_code_points_would_miss() -> None:
    # Guards the fixture itself: every good tag lands on "@" only in UTF-16 units.
    for item in load_json(FIXTURE)["aweme_list"]:
        desc = item["desc"]
        for tag in item["text_extra"]:
            utf16 = _utf16_slice(desc, tag["start"], tag["end"])
            if utf16.startswith("@"):
                assert not desc[tag["start"] : tag["end"]].startswith("@")


def test_criterion_1_emoji_before_multi_word_tag_keeps_the_whole_display_name() -> None:
    row = _row("7700000000000049001")
    text = _text(row)
    for word in ("Sam", "Rivera"):
        assert _has_word(text, word), f"{word!r} lost: {text!r}"
    assert "with @Sam Rivera here" in row.body
    assert "Transcript:\nshoutout @Sam Rivera for the wifi tip" in row.body
    assert "📍🥐☕️✨ laptop day" in row.body
    assert "[name]" not in row.body and "[user]" not in row.body


def test_criterion_1_several_emoji_and_two_multi_word_tags_are_both_kept() -> None:
    row = _row("7700000000000049002")
    caption = row.body.split("\n\nTranscript:")[0]
    assert caption == _item("7700000000000049002")["desc"]
    assert "📍 Maison Pebble 🥐✨🍵" in row.body
    assert "Transcript:\nthanks @Sam Rivera and @Tess Quillon" in row.body


def test_criterion_1_emoji_before_multi_word_venue_tag_stays_visible() -> None:
    # Task 68: a tag that is not a known cafe stays visible as written.
    row = _row("7700000000000049003")
    caption = row.body.split("\n\nTranscript:")[0]
    assert "@Crumbly Crust NYC" in caption and "📍 Crumbly Crust Ko" in caption
    assert "[user]" not in row.body and "[name]" not in row.body
    assert "Transcript:\nwe went to Crumbly Crust Ko for the salt bread" in row.body


def test_criterion_1_emoji_before_multi_word_known_cafe_tag_is_kept_whole() -> None:
    # The UTF-16 reading finds the whole display name, so a known cafe (task 64 rule
    # (a)) is kept whole and the venue is not scrubbed by its parts elsewhere.
    row = _row("7700000000000049003", ("Crumbly Crust NYC",))
    caption = row.body.split("\n\nTranscript:")[0]
    assert "@Crumbly Crust NYC" in caption
    assert "[user]" not in row.body and "[name]" not in row.body
    assert "📍 Crumbly Crust Ko" in row.body
    assert "Transcript:\nwe went to Crumbly Crust Ko for the salt bread" in row.body


def test_criterion_1_offsets_not_on_at_sign_are_skipped_safely() -> None:
    row = _row("7700000000000049004")
    # The span the bad offsets point at is not treated as a tag and not dropped; task
    # 68 keeps the untagged "@Sam Rivera" visible too.
    assert row.body == "📍🥐 laptop coffee wifi and outlets with @Sam Rivera"


def test_criterion_1_good_tag_still_kept_next_to_a_misaligned_one() -> None:
    row = _row("7700000000000049005")
    assert row.body == "🍵🍵🍵 matcha laptop wifi with @Tess Quillon and @Sam Rivera ✨"


@pytest.mark.parametrize(
    ("start", "end"),
    [
        (1, 13),  # starts inside the surrogate pair of the leading 📍
        (0, 1),  # ends inside that surrogate pair
        (42, 10_000),  # end past the caption in UTF-16 units
        (53, 42),  # reversed
        (-2, 5),  # negative
    ],
)
def test_criterion_1_out_of_range_or_split_surrogate_offsets_are_skipped(
    start: int, end: int
) -> None:
    item = _item("7700000000000049001")
    item["text_extra"] = [{"type": 0, "user_unique_id": "samriv_nyc", "start": start, "end": end}]
    row = from_tiktok(item, None)
    assert row.body == "📍🥐☕️✨ laptop day, wifi and outlets with @Sam Rivera here"


def test_criterion_1_tag_ending_the_caption_after_emoji_is_kept() -> None:
    # The UTF-16 end is past the caption's code-point length, so a code-point check fails.
    item = _item("7700000000000049001")
    item["desc"] = "📍🥐🍵✨ @Sam Rivera"
    at = len(item["desc"][: item["desc"].index("@")].encode("utf-16-le")) // 2
    item["text_extra"] = [
        {"type": 0, "user_unique_id": "samriv_nyc", "start": at, "end": at + len("@Sam Rivera")}
    ]
    row = from_tiktok(item, None)
    assert row.body == "📍🥐🍵✨ @Sam Rivera"
