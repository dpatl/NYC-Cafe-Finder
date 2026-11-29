"""Task 56 review: every offset reading but a lone UTF-16 hit must end on a word
boundary, and the nearby-text match prefers the ``unique_id`` over the span's length.

Reviewer probes (invented captions): a code-point reading that lands on a later ``@``,
a blank-line reading with a too-long span, and a misaligned tag whose ``end`` would
swallow the next word.
"""

from __future__ import annotations

import re
from typing import Any

from tests.harvest_support import module


def _row(desc: str, start: int, end: int, uid: str | None, transcript: str | None = None) -> Any:
    item = {
        "aweme_id": "7700000000000056300",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": desc,
        "text_extra": [{"type": 0, "user_unique_id": uid, "start": start, "end": end}],
        "create_time": 1764000000,
    }
    return module("pipeline.harvest.tiktok").from_tiktok(item, transcript, {})


def _utf16_at(text: str, sub: str) -> int:
    return len(text[: text.index(sub)].encode("utf-16-le")) // 2


def _has_word(text: str, word: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text) is not None


def test_task56_spec_code_point_reading_on_a_later_at_sign_keeps_the_next_words() -> None:
    desc = "🥐" * 12 + " @Sam Rivera @abc Kiko Hudson in Soho"
    start = _utf16_at(desc, "@Sam")
    row = _row(desc, start, start + len("@Sam Rivera"), "samriv", "we loved Kiko Hudson")
    assert "@[user] @[user] Kiko Hudson in Soho" in row.body
    assert "Transcript:\nwe loved Kiko Hudson" in row.body
    assert not _has_word(row.body, "Rivera")


def test_task56_spec_blank_line_reading_with_a_too_long_span_keeps_the_next_word() -> None:
    desc = "hi\n\n\n\nhey @ab Kiko Hudson good"
    at = _utf16_at(desc, "@ab") - desc[: desc.index("@ab")].count("\n\n")
    row = _row(desc, at, at + len("@ab Kiko H"), None)
    assert "@[user] Kiko Hudson good" in row.body


def test_task56_spec_nearby_unique_id_wins_over_a_too_long_end() -> None:
    desc = "8.1 on my @beli Kiko Hudson"
    at = _utf16_at(desc, "@beli")
    # Start one unit late, span as long as "@beli Kiko": the length match would take "Kiko".
    row = _row(desc, at + 1, at + 1 + len("@beli Kiko"), "beli")
    assert row.body == "8.1 on my @[user] Kiko Hudson"


# Round 2: a reading is rejected only when it cuts inside a word, so names ending in an
# emoji or punctuation still count.


def test_task56_spec_code_point_name_ending_in_emoji_is_dropped_whole() -> None:
    desc = "📍🥐🍵 Kiko @Jess Lee 🌸 so good"
    start = desc.index("@Jess")
    row = _row(desc, start, start + len("@Jess Lee 🌸"), None)
    assert row.body == "📍🥐🍵 Kiko @[user] so good"


def test_task56_spec_both_readings_name_ending_in_emoji_is_dropped_whole() -> None:
    # Code-point offsets; three emoji put the UTF-16 reading on the earlier "@a".
    desc = "📍🥐🍵 @a @Jess Lee 🌸 so good"
    start = desc.index("@Jess")
    end = start + len("@Jess Lee 🌸")
    utf16 = desc.encode("utf-16-le")[2 * start : 2 * end].decode("utf-16-le")
    assert utf16.startswith("@a") and desc[start:end] == "@Jess Lee 🌸"
    row = _row(desc, start, end, None)
    assert row.body == "📍🥐🍵 @[user] @[user] so good"


def test_task56_spec_code_point_name_ending_in_punctuation_is_dropped_whole() -> None:
    desc = "📍🥐🍵 Kiko @Jess Lee. hi"
    start = desc.index("@Jess")
    row = _row(desc, start, start + len("@Jess Lee."), None)
    assert row.body == "📍🥐🍵 Kiko @[user] hi"
    assert not _has_word(row.body, "Lee")


def test_task56_spec_code_point_reading_ending_in_whitespace_keeps_the_next_word() -> None:
    # Correct UTF-16 offsets for "@Sam Ruizz"; eleven emoji put the code-point reading
    # of the same numbers on "@abc Kiko " (ends in a space, before "Hudson").
    desc = "🥐" * 11 + " @Sam Ruizz @abc Kiko Hudson in Soho"
    start = _utf16_at(desc, "@Sam")
    end = start + len("@Sam Ruizz")
    assert desc.encode("utf-16-le")[2 * start : 2 * end].decode("utf-16-le") == "@Sam Ruizz"
    assert desc[start:end] == "@abc Kiko "
    row = _row(desc, start, end, None)
    assert "@[user] @[user] Kiko Hudson in Soho" in row.body
    assert not _has_word(row.body, "Ruizz")
