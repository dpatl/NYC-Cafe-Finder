"""Task 182, criterion 2: ``locate_quote`` learns a ``comment`` section for TikTok.

Pinned: in a TikTok (``source_type`` ``video`` / ``source_name`` ``tiktok``) body, a quote
after a ``Comments:`` header line (a block that starts after a blank line, like
``Transcript:`` and ``On-screen text:``) locates as ``comment``, with the
``section_requests["comment"]`` request key and no ``comment_permalink`` (only Reddit
comments have one). Everything before the header keeps its task 77/78 section. The
minimal layout below (one comment per line) must work whatever separator the converter
chooses; the converter's own layout is checked in ``test_task182_monid_prepare.py`` and
against ``LOCATOR_SQL`` in ``test_task182_postgres.py``. Reddit, review, blog and stored
TikTok bodies without a ``Comments:`` block are unchanged (live data, 2026-12-17: no
stored document body has a ``Comments:`` header line, so no stored locator moves).
"""

from __future__ import annotations

import pytest

from pipeline.provenance.locator import SECTIONS, locate_quote
from tests.test_task77_locator import REDDIT_BODY, TIKTOK_BODY

CAPTION = "my fav spot to wfh in brooklyn! #wfhcafe"
SPOKEN = "outlets under almost every table by the window"
STICKER = "Wifi is fast and nobody rushes you."
COMMENT_A = "@viewer_1: the back room is quiet after 3pm"
COMMENT_B = "@viewer_2: no outlets at the bar seats \u2615"

FULL = (
    f"{CAPTION}\n\nTranscript:\n{SPOKEN}\n\nOn-screen text:\n{STICKER}\n\n"
    f"Comments:\n{COMMENT_A}\n{COMMENT_B}"
)
NO_TRANSCRIPT = f"{CAPTION}\n\nComments:\n{COMMENT_A}\n{COMMENT_B}"
TRANSCRIPT_ONLY = f"{CAPTION}\n\nTranscript:\n{SPOKEN}\n\nComments:\n{COMMENT_A}\n{COMMENT_B}"
KEYS = {
    "caption": "monid:/free/tiktok/search:1:aaaa",
    "transcript": "monid:/free/tiktok/transcript:1:bbbb",
    "on_screen_text": "monid:/free/tiktok/search:1:aaaa",
    "comment": "monid:/free/tiktok/comments:1:cccc",
}


def _tiktok(body: str, quote: str) -> dict[str, object]:
    return locate_quote(
        body=body,
        quote=quote,
        source_type="video",
        source_name="tiktok",
        section_requests=KEYS,
    )


def test_criterion_2_comment_is_a_section() -> None:
    assert "comment" in SECTIONS


@pytest.mark.parametrize("body", [FULL, NO_TRANSCRIPT, TRANSCRIPT_ONLY])
@pytest.mark.parametrize(
    "quote",
    [
        "the back room is quiet after 3pm",
        "THE BACK ROOM   IS QUIET",
        "no outlets at the bar seats",
        "@viewer_2: no outlets",
        "quiet after 3pm\n@viewer_2",
    ],
)
def test_criterion_2_quotes_in_comments_locate_as_comment(body: str, quote: str) -> None:
    locator = _tiktok(body, quote)
    assert locator["found"] is True
    assert locator["section"] == "comment"
    assert locator["request_key"] == KEYS["comment"]
    assert not locator.get("comment_permalink")


@pytest.mark.parametrize(
    ("body", "quote", "section"),
    [
        (FULL, "my fav spot to wfh", "caption"),
        (FULL, SPOKEN, "transcript"),
        (FULL, STICKER, "on_screen_text"),
        (NO_TRANSCRIPT, "#wfhcafe", "caption"),
        (TRANSCRIPT_ONLY, "every table by the window", "transcript"),
    ],
)
def test_criterion_2_sections_before_comments_unchanged(
    body: str, quote: str, section: str
) -> None:
    locator = _tiktok(body, quote)
    assert locator["section"] == section
    assert locator["request_key"] == KEYS[section]


def test_criterion_2_comments_word_inside_a_caption_is_not_a_header() -> None:
    body = "Comments: open late, read them below\n\nTranscript:\nhi there"
    assert _tiktok(body, "open late")["section"] == "caption"
    inline = f"{CAPTION} comments: wifi is great\n\nTranscript:\n{SPOKEN}"
    assert _tiktok(inline, "wifi is great")["section"] == "caption"


def test_criterion_2_comments_header_without_blank_line_is_not_a_header() -> None:
    body = f"{CAPTION}\n\nTranscript:\n{SPOKEN}\nComments:\nstill spoken words"
    assert _tiktok(body, "still spoken words")["section"] == "transcript"


def test_criterion_2_quote_not_in_body() -> None:
    assert _tiktok(FULL, "this sentence is nowhere") == {"found": False, "section": None}


def test_criterion_2_without_comment_key_no_request_key() -> None:
    locator = locate_quote(
        body=FULL,
        quote="the back room is quiet",
        source_type="video",
        source_name="tiktok",
        section_requests={"caption": "k1"},
    )
    assert locator["section"] == "comment"
    assert "request_key" not in locator


def test_criterion_2_stored_task77_tiktok_body_unchanged() -> None:
    assert _tiktok(TIKTOK_BODY, "so the west brooklyn has free wifi")["section"] == "transcript"


def test_criterion_2_reddit_comments_unchanged() -> None:
    locator = locate_quote(
        body=REDDIT_BODY,
        quote="Padmore's in Bed Stuy is big",
        source_type="reddit",
        source_name="reddit",
    )
    assert locator["section"] == "comment"
    assert str(locator["comment_permalink"]).endswith("/c77aaa/")


@pytest.mark.parametrize(
    ("source_type", "source_name"), [("blog", "example.com"), ("review", "google_maps")]
)
def test_criterion_2_non_social_bodies_ignore_comments_header(
    source_type: str, source_name: str
) -> None:
    locator = locate_quote(
        body=f"intro\n\nComments:\n{COMMENT_A}",
        quote="quiet after 3pm",
        source_type=source_type,
        source_name=source_name,
    )
    assert locator["section"] == ("post" if source_type == "blog" else "review")
