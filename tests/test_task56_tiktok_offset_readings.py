"""Acceptance tests for task 56: TikTok ``text_extra`` offsets read two ways, and
misaligned offsets matched by nearby text.

Task 49 reads ``start``/``end`` as UTF-16 code units with a code-point fallback. Two
gaps remain, both tested through the public ``pipeline.harvest.tiktok.from_tiktok``:

1. When both readings start with ``@`` and differ, the UTF-16 reading may hit an
   earlier ``@`` and the real tag's name tail leaks ("@[user] @[user] Rivera"). Both
   names must reach the scrubber.
2. Some posts carry offsets that land on ``@`` under neither reading, off by one or
   two units. When an ``@`` sits within 2 UTF-16 units of ``start`` and the text after
   it is the tag's display name (the span's length) or its ``unique_id`` (ignoring
   case, spaces and punctuation), the whole tag is dropped. Otherwise the tag is
   skipped and the text the offsets point at is never dropped.

Fixture: ``tests/fixtures/firecrawl/tiktok_misaligned_offsets.json`` (invented posts
shaped like the real misaligned ones: business display names after "on my", a tag on
its own line, a three-word sponsor name).
"""

from __future__ import annotations

import re
from typing import Any

from tests.harvest_support import load_json, module

FIXTURE = "tiktok_misaligned_offsets.json"
WINDOW = 2


def from_tiktok(item: Any, transcript: str | None = None, keep_names: tuple[str, ...] = ()) -> Any:
    return module("pipeline.harvest.tiktok").from_tiktok(
        item, transcript, {"wheretoworknyc": 11}, keep_names=keep_names
    )


def _item(aweme_id: str) -> Any:
    for item in load_json(FIXTURE)["aweme_list"]:
        if item["aweme_id"] == aweme_id:
            return item
    raise KeyError(aweme_id)


def _text(row: Any) -> str:
    return f"{row.title or ''}\n{row.body}"


def _has_word(text: str, word: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text, re.IGNORECASE) is not None


def _units(text: str) -> bytes:
    return text.encode("utf-16-le")


def _utf16_slice(text: str, start: int, end: int) -> str:
    return _units(text)[2 * start : 2 * end].decode("utf-16-le", errors="replace")


def _utf16_at(text: str, sub: str) -> int:
    return len(_units(text[: text.index(sub)])) // 2


def _probe_item(desc: str, start: int, end: int) -> dict[str, Any]:
    return {
        "aweme_id": "7700000000000056100",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": desc,
        "text_extra": [{"type": 0, "user_unique_id": "samriv_nyc", "start": start, "end": end}],
        "create_time": 1764000000,
        "statistics": {"digg_count": 10},
    }


# Criterion 1: both readings start with "@" and differ -> both names are scrubbed.


def test_criterion_1_probe_both_readings_on_at_sign_scrub_the_whole_name() -> None:
    # Reviewer probe: code-point offsets on "@Sam Rivera"; three emoji (two UTF-16 units
    # each) put the UTF-16 reading of the same numbers on the earlier "@a".
    desc = "📍🥐🍵 @a @Sam Rivera here"
    start = desc.index("@Sam")
    end = start + len("@Sam Rivera")
    assert _utf16_slice(desc, start, end).startswith("@")
    assert desc[start:end] == "@Sam Rivera"
    row = from_tiktok(_probe_item(desc, start, end))
    text = _text(row)
    assert not _has_word(text, "Rivera"), f"'Rivera' leaked: {text!r}"
    assert not _has_word(text, "Sam"), f"'Sam' leaked: {text!r}"
    assert "📍🥐🍵 @[user] @[user] here" in row.body


def test_criterion_1_both_readings_scrub_the_name_in_the_transcript_too() -> None:
    desc = "📍🥐🍵 @a @Sam Rivera here"
    start = desc.index("@Sam")
    row = from_tiktok(
        _probe_item(desc, start, start + len("@Sam Rivera")), "shoutout @Sam Rivera for the wifi"
    )
    assert not _has_word(_text(row), "Rivera")
    assert "Transcript:\nshoutout @[user] for the wifi" in row.body


def test_criterion_1_utf16_offsets_with_another_at_sign_still_drop_the_tag() -> None:
    # Correct UTF-16 offsets keep working when another "@" is nearby.
    desc = "📍🥐🍵 @a @Sam Rivera here"
    start = _utf16_at(desc, "@Sam")
    row = from_tiktok(_probe_item(desc, start, start + len("@Sam Rivera")))
    assert not _has_word(_text(row), "Rivera")
    assert "📍🥐🍵 @[user] @[user] here" in row.body


# Criterion 2: misaligned offsets matched by nearby text drop the whole tag.


def test_criterion_2_fixture_offsets_land_on_at_sign_under_neither_reading() -> None:
    # Guards the fixture: every tag is misaligned under both readings.
    for item in load_json(FIXTURE)["aweme_list"]:
        desc = item["desc"]
        for tag in item["text_extra"]:
            start, end = tag["start"], tag["end"]
            assert not _utf16_slice(desc, start, end).startswith("@"), item["aweme_id"]
            assert not desc[start:end].startswith("@"), item["aweme_id"]


def test_criterion_2_fixture_matched_tags_have_an_at_sign_within_two_units() -> None:
    for aweme_id in [f"770000000000005600{i}" for i in range(1, 6)]:
        item = _item(aweme_id)
        units = _units(item["desc"])
        start = item["text_extra"][0]["start"]
        near = [
            start + d
            for d in range(-WINDOW, WINDOW + 1)
            if d and units[2 * (start + d) : 2 * (start + d) + 2] == "@".encode("utf-16-le")
        ]
        assert near, aweme_id


def test_criterion_2_business_name_off_by_plus_one_is_dropped_whole() -> None:
    row = from_tiktok(_item("7700000000000056001"))
    assert "@[user] App" not in row.body
    assert not _has_word(_text(row), "Loafly")
    assert "9.5 on my @[user] | Cafe Lists ✨" in row.body
    assert "📍 Kestrel Roasters, Hudson Square" in row.body


def test_criterion_2_business_name_off_by_minus_two_is_dropped_whole() -> None:
    row = from_tiktok(_item("7700000000000056002"))
    assert "@[user] App" not in row.body
    assert "8.8 on my @[user] | Cafe Lists ✨" in row.body
    assert "📍 Ombra Cafe" in row.body


def test_criterion_2_tag_on_its_own_line_off_by_minus_one_is_dropped_whole() -> None:
    # Task 66: a tag that is not a known cafe is a person's, scrubbed by its parts.
    row = from_tiktok(_item("7700000000000056003"))
    assert "@[user] Pup" not in row.body
    assert "\n\n@[user] \n\n" in row.body
    for word in ("Masala", "Pup"):
        assert not _has_word(_text(row), word), f"{word!r} leaked: {row.body!r}"
    assert "and the smash bun are halal" in row.body


def test_criterion_2_tag_on_its_own_line_off_by_minus_one_known_cafe_kept_whole() -> None:
    # The nearby-text match finds the whole display name, so a known cafe (task 64
    # rule (a)) is kept whole and the venue is not scrubbed by its parts elsewhere.
    row = from_tiktok(_item("7700000000000056003"), keep_names=("MASALA PUP",))
    assert "\n\n@Masala Pup \n\n" in row.body
    assert "[user]" not in row.body and "[name]" not in row.body
    assert "📍MASALA PUP" in row.body
    assert "only the MASALA Pup and the smash bun are halal" in row.body


def test_criterion_2_three_word_sponsor_name_is_dropped_whole() -> None:
    row = from_tiktok(_item("7700000000000056004"))
    for word in ("Row", "Commons"):
        assert f"@[user] {word}" not in row.body
    assert "All from @[user] for your next work session!" in row.body


def test_criterion_2_nearby_text_matching_the_unique_id_drops_the_tag() -> None:
    # Start off by one and end three units too long; "Loafly App" equals the tag's
    # unique_id "loaflyapp" ignoring case and spaces.
    row = from_tiktok(_item("7700000000000056005"))
    assert "@[user] App" not in row.body
    assert "8.1 on my @[user] | Cafe Lists" in row.body


def test_criterion_2_misaligned_tag_is_dropped_in_the_transcript_too() -> None:
    row = from_tiktok(_item("7700000000000056001"), "rated it on @Loafly App today")
    assert "Transcript:\nrated it on @[user] today" in row.body


# Criterion 3 (task's "skipped" rule): no matching nearby text -> tag skipped, nothing
# that is not an "@" mention is dropped.


def test_criterion_3_nearby_at_sign_whose_text_does_not_match_is_skipped() -> None:
    row = from_tiktok(_item("7700000000000056006"))
    assert "🍵🍵 matcha with @[user] croissants and outlets everywhere" in row.body


def test_criterion_3_misaligned_tag_with_no_at_sign_nearby_drops_nothing() -> None:
    row = from_tiktok(_item("7700000000000056007"))
    assert row.body == "📍🥐 laptop coffee wifi and outlets near the window with friends"


def test_criterion_3_non_at_span_words_survive_elsewhere_in_the_post() -> None:
    # The words a misaligned span points at are not used as a tag name anywhere.
    item = _item("7700000000000056007")
    row = from_tiktok(item, "the outlets near the bar are free")
    assert "Transcript:\nthe outlets near the bar are free" in row.body
