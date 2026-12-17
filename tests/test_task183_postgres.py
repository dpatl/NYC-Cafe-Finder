"""Task 183, criterion 2 in SQL: ``LOCATOR_SQL`` puts every quote of the caption-header
sweep (``tests/test_task183_caption_headers.py``) in the same section as the converters
intend, and agrees with ``locate_quote``.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
"""

from __future__ import annotations

import pytest

from pipeline.provenance.locator import locate_quote
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task182_postgres import _sql_locate
from tests.test_task183_caption_headers import (
    ALL_VARIANTS,
    REAL_CAPTIONS,
    SPOKEN,
    STICKER,
    Case,
    all_cases,
    monid_row,
    tiktok_row,
)

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]


def _check(cases: list[Case]) -> None:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    flat = [(case.body, quote) for case in cases for quote, _ in case.expected]
    wanted = [section for case in cases for _, section in case.expected]
    got = _sql_locate(flat)
    assert len(got) == len(flat)
    wrong = []
    for mention_id, _attr, found, section, _permalink in got:
        body, quote = flat[mention_id]
        py = locate_quote(body=body, quote=quote, source_type="video", source_name="tiktok")
        if not found or section != wanted[mention_id] or section != py["section"]:
            wrong.append(
                f"{quote!r}: sql={section} python={py['section']} want={wanted[mention_id]}"
            )
    assert not wrong, f"{len(wrong)} wrong, e.g.:\n" + "\n".join(wrong[:15])


def test_criterion_2_sql_caption_header_lines_stay_caption() -> None:
    cases = []
    spoken = [(s, "transcript") for s in SPOKEN]
    sneaky = [("sqlsneaky the wifi is bad", "caption")]
    for header, variant in ALL_VARIANTS:
        caption = f"{REAL_CAPTIONS[1]}\n\n{variant}\nsqlsneaky the wifi is bad"
        for row, expected in (
            (monid_row(caption), sneaky + spoken),
            (tiktok_row(caption), sneaky + spoken + [(STICKER, "on_screen_text")]),
            (monid_row(f"cozy\n\n{variant}"), spoken),
            (tiktok_row(f"cozy\n\n{variant}", sticker=False), spoken),
        ):
            cases.append(Case(f"{header} {variant!r}", row.body, tuple(expected)))
    _check(cases)


def test_criterion_2_sql_sweep_matches_the_python_sweep() -> None:
    _check(all_cases())
