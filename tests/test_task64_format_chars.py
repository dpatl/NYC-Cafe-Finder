"""Task 64 data step: format characters (Unicode Cf) are stripped before scrubbing.

A zero-width space, soft hyphen, zero-width joiner, word joiner or BOM inside a name
or handle must not split it ("Ja\\u200bne Roe" -> "[name]"). A zero-width joiner
between two emoji is kept so the sequence stays readable. All names are invented.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence

import pytest

from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.privacy import strip_private_use
from pipeline.harvest.tiktok import from_tiktok

JANE: Mapping[str, object] = {"username": "janeroe", "full_name": "Jane Roe"}
FORMAT_CHARS = ["​", "­", "‍", "⁠", "﻿", "‮", "‌"]


def _ig(text: str, tagged: Sequence[Mapping[str, object]]) -> str:
    item = {
        "code": "DInvented64cf",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "clips",
        "media_type": 2,
        "caption": {"text": text},
        "usertags": {"in": [{"user": dict(u)} for u in tagged]},
        "accessibility_caption": text,
    }
    return from_instagram(item, {}, transcript=text).body


@pytest.mark.parametrize("cf", FORMAT_CHARS)
def test_task64_cf_inside_instagram_name_and_handle_is_scrubbed(cf: str) -> None:
    text = f"with Ja{cf}ne Roe and @jane{cf}roe and jane{cf}roe"
    body = _ig(text, [JANE])
    assert cf not in body, ascii(body)
    assert "jane" not in body.lower() and "roe" not in body.lower(), ascii(body)
    assert "[user]roe" not in body and "[name]ne" not in body, ascii(body)


@pytest.mark.parametrize("cf", FORMAT_CHARS)
def test_task64_cf_inside_tiktok_tag_and_transcript_is_scrubbed(cf: str) -> None:
    desc = f"with @Ja{cf}ne Roe and @jane{cf}roe here"
    shown = f"@Ja{cf}ne Roe"
    start = len(desc[: desc.index(shown)].encode("utf-16-le")) // 2
    tag = {"type": 0, "user_id": "7", "start": start, "end": start + len(shown),
           "user_unique_id": "janeroe"}  # fmt: skip
    item = {"aweme_id": "77064", "author": {"unique_id": "wheretoworknyc", "nickname": "W W"},
            "desc": desc, "text_extra": [tag]}  # fmt: skip
    body = from_tiktok(item, f"shoutout jane{cf}roe and @Ja{cf}ne Roe", {}).body
    assert cf not in body, ascii(body)
    assert "jane" not in body.lower() and "roe" not in body.lower(), ascii(body)


def test_task64_cf_emoji_zwj_sequence_kept_readable() -> None:
    assert strip_private_use("coder \U0001f469‍\U0001f4bb here") == (
        "coder \U0001f469‍\U0001f4bb here"
    )
    assert strip_private_use("Ja‍ne") == "Jane"
    body = _ig("laptop life \U0001f469‍\U0001f4bb☕", [])
    assert "\U0001f469‍\U0001f4bb" in body
