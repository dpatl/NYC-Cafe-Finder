"""Task 56 spec: live misaligned posts count each blank line as one UTF-16 unit.

Invented captions shaped like the live ones (docs 36, 39, 77, 83): hashtag and
mention lengths are right, and every ``"\\n\\n"`` before a tag shifts its offsets back
by one, so a tag after three blank lines is three units off, outside the 2-unit
window.
"""

from __future__ import annotations

from typing import Any

from tests.harvest_support import module


def _row(desc: str, start: int, end: int) -> Any:
    item = {
        "aweme_id": "7700000000000056200",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": desc,
        "text_extra": [{"type": 0, "user_unique_id": None, "start": start, "end": end}],
        "create_time": 1764000000,
    }
    return module("pipeline.harvest.tiktok").from_tiktok(item, None, {})


def _blank_line_start(desc: str, sub: str) -> int:
    before = desc[: desc.index(sub)]
    return len(before.encode("utf-16-le")) // 2 - before.count("\n\n")


def test_task56_spec_blank_line_offsets_three_units_off_drop_the_whole_tag() -> None:
    desc = (
        "📍KESTREL BUN \n\nWhere? Canal Hall\n\nGreat wifi 🔥\n\n"
        "@Kestrel Bun \n\nNote: the Kestrel Bun"
    )
    start = _blank_line_start(desc, "@Kestrel")
    row = _row(desc, start, start + len("@Kestrel Bun"))
    assert "\n\n@[user] \n\n" in row.body
    assert "@[user] Bun" not in row.body
    assert row.body.endswith("Note: the Kestrel Bun")


def test_task56_spec_blank_line_reading_needs_an_at_sign() -> None:
    desc = "quiet room\n\nwifi and outlets near the window\n\nopen late"
    row = _row(desc, 10, 20)
    assert row.body == desc
