"""Acceptance tests for task 58: a UTF-16 tag reading with a trailing space must not be
dropped just because the code-point reading of the same offsets also lands on ``@``.

Task 56 made every reading but a lone UTF-16 hit pass ``_bounded``. When the UTF-16
``end`` takes one trailing space ("@Bo Li ") and the code-point reading of the same
numbers lands on a later ``@`` and cuts inside a word ("@Kiko C"), both readings were
rejected, no nearby text matched the ``unique_id``, and the tag was skipped: the
surname "Li" leaked. On main before task 56 the caption read "@[user] @[user] Cafe".

Tested through the public ``pipeline.harvest.tiktok.from_tiktok`` with invented
captions; no network or database.
"""

from __future__ import annotations

import re
from typing import Any

from tests.harvest_support import module

UID = "bo.eats"


def _row(desc: str, start: int, end: int, transcript: str | None = None) -> Any:
    item = {
        "aweme_id": "7700000000000058001",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": desc,
        "text_extra": [{"type": 0, "user_unique_id": UID, "start": start, "end": end}],
        "create_time": 1764000000,
    }
    return module("pipeline.harvest.tiktok").from_tiktok(item, transcript, {})


def _utf16_at(text: str, sub: str) -> int:
    return len(text[: text.index(sub)].encode("utf-16-le")) // 2


def _utf16_slice(text: str, start: int, end: int) -> str:
    return text.encode("utf-16-le")[2 * start : 2 * end].decode("utf-16-le", errors="replace")


def _has_word(text: str, word: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text) is not None


def _caption(row: Any) -> str:
    return str(row.body).split("\n\nTranscript:")[0]


# Criterion 1: the reviewer case scrubs "Li" (and keeps "Cafe").


def test_criterion_1_reviewer_case_trailing_space_scrubs_li_and_keeps_cafe() -> None:
    desc = "🥐" * 7 + " @Bo Li @Kiko Cafe"
    start = _utf16_at(desc, "@Bo")
    end = start + 7
    # Guards the probe: both readings start with "@" and neither passes the boundary
    # rule on its own (trailing space; cut inside "Cafe").
    assert _utf16_slice(desc, start, end) == "@Bo Li "
    assert desc[start:end] == "@Kiko C"
    row = _row(desc, start, end)
    caption = _caption(row)
    assert not _has_word(caption, "Li"), f"'Li' leaked: {caption!r}"
    assert not _has_word(caption, "Bo"), f"'Bo' leaked: {caption!r}"
    assert _has_word(caption, "Cafe"), f"'Cafe' was scrubbed: {caption!r}"
    assert caption == "🥐" * 7 + " @[user] @[user] Cafe"


def test_criterion_1_reviewer_case_scrubs_the_tag_in_the_transcript_too() -> None:
    desc = "🥐" * 7 + " @Bo Li @Kiko Cafe"
    start = _utf16_at(desc, "@Bo")
    row = _row(desc, start, start + 7, "shoutout @Bo Li for the tip, Kiko Cafe rules")
    assert "Transcript:\nshoutout @[user] for the tip, Kiko Cafe rules" in row.body


def test_criterion_1_trailing_punctuation_then_space_scrubs_li_and_keeps_cafe() -> None:
    # Same shape with a comma after the name: eight emoji put the code-point reading
    # on "@Kiko C" again, and the UTF-16 reading "@Bo Li, " ends in a space.
    desc = "🥐" * 8 + " @Bo Li, @Kiko Cafe"
    start = _utf16_at(desc, "@Bo")
    end = start + 8
    assert _utf16_slice(desc, start, end) == "@Bo Li, "
    assert desc[start:end] == "@Kiko Ca"
    caption = _caption(_row(desc, start, end))
    assert not _has_word(caption, "Li"), f"'Li' leaked: {caption!r}"
    assert _has_word(caption, "Cafe"), f"'Cafe' was scrubbed: {caption!r}"
    assert "@[user] Li" not in caption


def test_criterion_1_trailing_punctuation_without_space_scrubs_li() -> None:
    # Regression guard: the UTF-16 reading "@Bo Li," already passes the boundary rule.
    desc = "🥐" * 8 + " @Bo Li, @Kiko Cafe"
    start = _utf16_at(desc, "@Bo")
    end = start + 7
    assert _utf16_slice(desc, start, end) == "@Bo Li,"
    assert desc[start:end].startswith("@")
    caption = _caption(_row(desc, start, end))
    assert not _has_word(caption, "Li"), f"'Li' leaked: {caption!r}"
    assert _has_word(caption, "Cafe"), f"'Cafe' was scrubbed: {caption!r}"


def test_criterion_1_lone_utf16_hit_with_trailing_space_scrubs_the_name() -> None:
    # Regression guard: the code-point reading does not start with "@", so the
    # UTF-16 reading is a lone hit and is taken even with its trailing space.
    desc = "🥐 @Bo Li hello"
    start = _utf16_at(desc, "@Bo")
    end = start + 7
    assert _utf16_slice(desc, start, end) == "@Bo Li "
    assert not desc[start:end].startswith("@")
    row = _row(desc, start, end)
    assert row.body == "🥐 @[user] hello"
