"""Task 58 review fix: a UTF-16 tag reading that cuts inside a word must not block the
``unique_id`` search when the code-point reading of the same offsets fails too.

Round 1 took any UTF-16 reading as a lone hit once the code-point reading failed the
boundary rule, so "@Jess Le" (end cut inside "Lee") was taken and "Lee" leaked; main
finds "Jess Lee" from the ``unique_id``. Invented captions; no network or database.
"""

from __future__ import annotations

import re
from typing import Any

from tests.harvest_support import module


def _row(desc: str, uid: str, start: int, end: int) -> Any:
    item = {
        "aweme_id": "7700000000000058101",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": desc,
        "text_extra": [{"type": 0, "user_unique_id": uid, "start": start, "end": end}],
        "create_time": 1764000000,
    }
    return module("pipeline.harvest.tiktok").from_tiktok(item, None, {})


def _utf16_at(text: str, sub: str) -> int:
    return len(text[: text.index(sub)].encode("utf-16-le")) // 2


def _has_word(text: str, word: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text) is not None


def test_utf16_reading_cut_inside_a_word_falls_back_to_the_unique_id() -> None:
    desc = "🥐" * 10 + " @Jess Lee @Kiko Cafe rocks"
    start = _utf16_at(desc, "@Jess")
    end = start + 8
    units = desc.encode("utf-16-le")[2 * start : 2 * end].decode("utf-16-le")
    assert units == "@Jess Le"
    assert desc[start:end].startswith("@")
    body = str(_row(desc, "jesslee", start, end).body)
    assert not _has_word(body, "Lee"), f"'Lee' leaked: {body!r}"
    assert not _has_word(body, "Jess"), f"'Jess' leaked: {body!r}"
    assert _has_word(body, "Cafe"), body
    assert body == "🥐" * 10 + " @[user] @[user] Cafe rocks"
