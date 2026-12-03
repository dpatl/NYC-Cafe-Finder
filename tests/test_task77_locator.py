"""Acceptance tests for task 77, criterion 2 (offline part): the per-quote locator.

Every active mention attribute stores ``attributes.<attr>.locator`` (jsonb) saying where
its verbatim ``evidence`` quote sits in the document body. The locator is computed by a
pure helper, pinned here for the implementer:

``pipeline.provenance.locator.locate_quote(*, body, quote, source_type, source_name)
-> dict[str, object]``

- ``found``: bool, whether the quote is in the body. Matching folds case and runs of
  whitespace (10 live TikTok quotes, 2026-12-03, only match that way).
- ``section``: one of ``SECTIONS`` (``title``, ``description``, ``caption``,
  ``transcript``, ``on_screen_text``, ``post``, ``comment``, ``review``) when found,
  else ``None``.
- ``comment_permalink``: for a Reddit quote inside a comment, the permalink of that
  comment, read from its ``[c <permalink>] (+<score>)`` marker
  (``pipeline.harvest.reddit``). Absent (or ``None``) for any other quote.

Body layouts (from the harvest converters):

- TikTok and Instagram (``pipeline.harvest.tiktok.section_body``): the caption, then a
  ``Transcript:`` section when there is one, then the photo-post text (TikTok
  ``image_post_info`` title and alt text, Instagram accessibility caption), separated
  by blank lines. Text after the transcript section is ``description``.
- Reddit: the title, the selftext (``post``), then ``[c ...]`` comment entries; a
  comment runs until the next entry, blank lines inside it included.
- Reviews: ``[r<n>] (<rating>/5, <date>) <text>`` entries -> ``review``.
- Blogs: the article text -> ``post``.

All fixtures are invented; nothing here touches the network or Supabase.
"""

from __future__ import annotations

import json

import pytest

from pipeline.provenance.locator import SECTIONS, locate_quote

PERMALINK_A = "https://www.reddit.com/r/Brooklyn/comments/t77post/laptop_cafes/c77aaa/"
PERMALINK_B = "https://www.reddit.com/r/Brooklyn/comments/t77post/laptop_cafes/c77bbb/"
PERMALINK_C = "https://www.reddit.com/r/Brooklyn/comments/t77post/laptop_cafes/c77ccc/"

REDDIT_BODY = (
    "Laptop friendly coffee shops\n\n"
    "Looking for places in south Brooklyn where I can work all day.\n\n"
    f"[c {PERMALINK_A}] (+14) Padmore's in Bed Stuy is big and has a lot of plugs.\n\n"
    f"[c {PERMALINK_B}] (+9) Grumpy on Washington Ave is my pick.\n\n"
    "They've got a bathroom, good wifi, and lots of seating.\n\n"
    f"[c {PERMALINK_C}] (+3) ↳c77bbb Agreed, but it gets loud after 3pm."
)

TIKTOK_BODY = (
    "late night cafes in nyc where you can actually get work done\n\n"
    "\U0001f4cd Caffe Reggio\n\U0001f4cd The West Brooklyn\n\n"
    "#nyc #laptopfriendly\n\n"
    "Transcript:\n"
    "so the west brooklyn has free wifi until 2am\n"
    "and caffe reggio stays open til 3am\n\n"
    "where to work after 10pm\n\n"
    "outlets under every bench at the west brooklyn"
)

TIKTOK_NO_TRANSCRIPT = (
    "Bibble & Sip has the fastest wifi in midtown \U0001f4bb\n\n"
    "\U0001f4cd Bibble & Sip\n\n#nyccafes"
)

INSTAGRAM_BODY = (
    "Originally from Brussels and Paris, now in New York.\n"
    "Plenty of outlets along the window bar, and the wifi held up for a 2h call.\n\n"
    "☕️ Buddy Buddy NoHo\n340 Bowery\n\n"
    "#coffeenewyork #nyc"
)

INSTAGRAM_WITH_TRANSCRIPT = (
    "New spot in NoHo ☕️\n\n"
    "Transcript:\n"
    "the wifi password is on the receipt\n\n"
    "Photo by Buddy Buddy on January 03, 2026. May be an image of a laptop on a long table."
)

REVIEW_BODY = (
    "[r1] (5/5, 2026-11-21) Great place to work with good vibes. Lots of power chargers.\n\n"
    "[r2] (1/5, 2026-10-20) overpriced"
)

BLOG_BODY = (
    "# Best Coffee Shops to Work From\n\n"
    "## Little Skips\n\n"
    "Big room, plenty of tables, actual electrical outlets in visible places."
)


def _tiktok(quote: str, body: str = TIKTOK_BODY) -> dict[str, object]:
    return locate_quote(body=body, quote=quote, source_type="video", source_name="tiktok")


def _instagram(quote: str, body: str = INSTAGRAM_BODY) -> dict[str, object]:
    return locate_quote(body=body, quote=quote, source_type="video", source_name="instagram")


def _reddit(quote: str) -> dict[str, object]:
    return locate_quote(body=REDDIT_BODY, quote=quote, source_type="reddit", source_name="reddit")


def test_task77_criterion_2_sections_are_the_spec_list() -> None:
    assert set(SECTIONS) == {
        "title",
        "description",
        "caption",
        "transcript",
        "on_screen_text",
        "post",
        "comment",
        "review",
    }


# --- TikTok ------------------------------------------------------------------------------


def test_task77_criterion_2_tiktok_quote_in_caption() -> None:
    loc = _tiktok("cafes in nyc where you can actually get work done")
    assert loc["found"] is True
    assert loc["section"] == "caption"
    assert not loc.get("comment_permalink")


def test_task77_criterion_2_tiktok_caption_with_blank_lines_before_transcript() -> None:
    loc = _tiktok("#nyc #laptopfriendly")
    assert (loc["found"], loc["section"]) == (True, "caption")


def test_task77_criterion_2_tiktok_quote_in_transcript() -> None:
    loc = _tiktok("the west brooklyn has free wifi until 2am")
    assert (loc["found"], loc["section"]) == (True, "transcript")


def test_task77_criterion_2_tiktok_photo_text_after_transcript_is_description() -> None:
    loc = _tiktok("outlets under every bench at the west brooklyn")
    assert (loc["found"], loc["section"]) == (True, "description")


def test_task77_criterion_2_tiktok_transcript_ends_at_its_blank_line() -> None:
    # The transcript block is the text right after "Transcript:" up to the next blank line.
    assert _tiktok("caffe reggio stays open til 3am")["section"] == "transcript"
    assert _tiktok("where to work after 10pm")["section"] == "description"


def test_task77_criterion_2_tiktok_without_transcript_is_caption() -> None:
    loc = _tiktok("has the fastest wifi in midtown", body=TIKTOK_NO_TRANSCRIPT)
    assert (loc["found"], loc["section"]) == (True, "caption")


def test_task77_criterion_2_quote_found_despite_case_and_whitespace_differences() -> None:
    loc = _tiktok("So the West Brooklyn has free   wifi\nuntil 2am")
    assert (loc["found"], loc["section"]) == (True, "transcript")


# --- Instagram ---------------------------------------------------------------------------


def test_task77_criterion_2_instagram_quote_in_caption() -> None:
    loc = _instagram("the wifi held up for a 2h call")
    assert (loc["found"], loc["section"]) == (True, "caption")
    assert not loc.get("comment_permalink")


def test_task77_criterion_2_instagram_transcript_and_accessibility_caption() -> None:
    assert _instagram("the wifi password is on the receipt", INSTAGRAM_WITH_TRANSCRIPT)[
        "section"
    ] == ("transcript")
    assert _instagram("a laptop on a long table", INSTAGRAM_WITH_TRANSCRIPT)["section"] == (
        "description"
    )


# --- Reddit ------------------------------------------------------------------------------


def test_task77_criterion_2_reddit_comment_maps_to_its_permalink() -> None:
    loc = _reddit("Padmore's in Bed Stuy is big and has a lot of plugs")
    assert (loc["found"], loc["section"]) == (True, "comment")
    assert loc["comment_permalink"] == PERMALINK_A


def test_task77_criterion_2_reddit_comment_boundary_spans_blank_lines() -> None:
    # The second paragraph still belongs to comment B: a comment ends only at the next entry.
    loc = _reddit("good wifi, and lots of seating")
    assert (loc["found"], loc["section"]) == (True, "comment")
    assert loc["comment_permalink"] == PERMALINK_B


def test_task77_criterion_2_reddit_reply_maps_to_the_reply_not_its_parent() -> None:
    loc = _reddit("it gets loud after 3pm")
    assert loc["comment_permalink"] == PERMALINK_C


def test_task77_criterion_2_reddit_title_and_selftext() -> None:
    title = _reddit("Laptop friendly coffee shops")
    assert (title["found"], title["section"]) == (True, "title")
    assert not title.get("comment_permalink")
    post = _reddit("where I can work all day")
    assert (post["found"], post["section"]) == (True, "post")
    assert not post.get("comment_permalink")


# --- reviews and blogs -------------------------------------------------------------------


def test_task77_criterion_2_review_quote_is_review_section() -> None:
    loc = locate_quote(
        body=REVIEW_BODY,
        quote="Lots of power chargers.",
        source_type="review",
        source_name="google_maps",
    )
    assert (loc["found"], loc["section"]) == (True, "review")


def test_task77_criterion_2_blog_quote_is_post_section() -> None:
    loc = locate_quote(
        body=BLOG_BODY,
        quote="actual electrical outlets in visible places",
        source_type="blog",
        source_name="www.newyorkeatsguide.com",
    )
    assert (loc["found"], loc["section"]) == (True, "post")


# --- not found ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("body", "source_type", "source_name"),
    [
        (TIKTOK_BODY, "video", "tiktok"),
        (INSTAGRAM_BODY, "video", "instagram"),
        (REDDIT_BODY, "reddit", "reddit"),
        (BLOG_BODY, "blog", "example.com"),
    ],
)
def test_task77_criterion_2_quote_not_found(body: str, source_type: str, source_name: str) -> None:
    loc = locate_quote(
        body=body,
        quote="the matcha here is unbeatable",
        source_type=source_type,
        source_name=source_name,
    )
    assert loc["found"] is False
    assert loc["section"] is None
    assert not loc.get("comment_permalink")


def test_task77_criterion_2_empty_body_is_not_found() -> None:
    loc = locate_quote(body="", quote="good wifi", source_type="video", source_name="tiktok")
    assert (loc["found"], loc["section"]) == (False, None)


@pytest.mark.parametrize(
    "quote", ["Padmore's in Bed Stuy", "good wifi, and lots of seating", "not in the body"]
)
def test_task77_criterion_2_locator_is_json_for_jsonb(quote: str) -> None:
    loc = _reddit(quote)
    assert json.loads(json.dumps(loc)) == loc
    assert loc["section"] is None or loc["section"] in SECTIONS
