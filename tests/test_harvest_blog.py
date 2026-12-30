"""Acceptance tests for task 32: ``pipeline.harvest.blog.from_blog``.

Covers criterion 4 through the converter (the url is canonicalised) and the spec's
boilerplate-stripping rules.

Assumed interface: ``from_blog(url, markdown, title, published_at) -> DocumentRow``;
``markdown`` is ``firecrawl_scrape`` markdown. ``published_at`` is passed as ``None``
here because the spec leaves its type open.
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any

import pytest

from tests.harvest_support import load_text, module, sha256_hex

TITLE = "The Best Cafes to Work From in Manhattan"


def _row(url: str = "https://WWW.Eater.com/a/b/?utm=x#top") -> Any:
    blog = module("pipeline.harvest.blog")
    return blog.from_blog(url, load_text("blog_eater.md"), TITLE, None)


def test_criterion_4_blog_converter_uses_canonical_url() -> None:
    assert _row().url == "https://www.eater.com/a/b"
    assert _row("https://www.eater.com/a/b").url == _row().url


def test_spec_blog_keeps_article_paragraphs() -> None:
    body = _row().body
    assert "Abraco in the East Village has a back counter with outlets" in body
    assert "Devocion in Flatiron is bright and roomy" in body


def test_spec_blog_strips_link_only_lines_and_banners() -> None:
    body = _row().body
    for junk in (
        "Skip to main content",
        "Newsletters",
        "Privacy Policy",
        "Terms of Use",
        "We use cookies",
        "Subscribe to our newsletter",
    ):
        assert junk not in body, f"boilerplate {junk!r} kept"


def test_spec_blog_source_fields_and_hash() -> None:
    row = _row()
    assert row.source_type == "blog"
    assert row.source_name in {"www.eater.com", "eater.com"}
    assert row.media_kind == "text"
    assert row.title == TITLE
    assert row.creator_id is None
    assert row.content_hash == sha256_hex(row.body)


def test_spec_blog_conversion_is_deterministic() -> None:
    assert _row() == _row()


# Task 440: glued bylines, inline photo credits and the byline author's bio. Every
# person name below is invented. Guard cases (cafe text that must survive) already pass
# before the change; they pin what the new rules must not take.

UWS_URL = "https://www.ilovetheupperwestside.com/a-window-seat-at-the-strands-new-cafe-on-broadway/"
W42_URL = (
    "https://w42st.com/post/enjoy-a-flavor-of-jamaican-cuisine-and-hospitality"
    "-as-cafe-424-opens-in-hells-kitchen/"
)
AUTHOR_URL = "https://news.example/people/jr"
CAPTION = "The front room at Example Cafe on a weekday"
FILLER = [f"Cafe number {n} has wifi and outlets by the window." for n in range(9)]
BIO = "She writes about food and lives in Queens with two cats."
REPO = Path(__file__).resolve().parent.parent


def _clean(markdown: str, keep_names: tuple[str, ...] = ()) -> str:
    body = module("pipeline.harvest.blog").clean_markdown(markdown, keep_names)
    assert isinstance(body, str)
    return body


def _line(line: str, keep_names: tuple[str, ...] = ()) -> str:
    """The body of a page whose second paragraph is ``line``, without the other two."""
    head, tail = "# Example Cafe opens", "The cafe has outlets."
    body = _clean(f"{head}\n\n{line}\n\n{tail}", keep_names)
    assert body.startswith(head) and body.endswith(tail)
    return body.removeprefix(head).removesuffix(tail).strip()


def _page(byline: str, *late: str) -> str:
    return "\n\n".join(["# Example Cafe opens", byline, *FILLER, *late])


def _snapshot_names() -> list[str]:
    """Real cafe names (public business names), from the committed task 44 snapshot."""
    path = REPO / "tests" / "fixtures" / "cafes_snapshot_task44.json"
    return sorted({c["name"] for c in json.loads(path.read_text(encoding="utf-8"))["cafes"]})


# Rule 1: name glued to a date.


@pytest.mark.parametrize(
    "line",
    [
        "Jane RoeJuly 30, 2025Food & Drink2 Comments",
        "Jane RoeJuly 30, 2025",
        "Jane RoeJuly 30",
        "Jane RoeJul 30, 2025",
        "JaneJuly 30, 2025",
        "Jane Ann Van RoeJuly 30, 2025",
        "Sam McRoeJuly 30, 2025",
        "Ana O’Roe-DiazJuly 30, 2025News",
        "Zoë RoéJuly 30, 2025",
        "Émile RoeJuly 30, 2025",
        "Zoe\u0308 Nun\u0303ezJuly 30, 2025",
        "Jane\u00a0RoeJuly 30, 2025",
    ],
)
def test_task440_criterion_1_name_glued_to_a_date_is_dropped(line: str) -> None:
    assert _line(line) == ""


@pytest.mark.parametrize(
    "line",
    [
        "May ChenJune 3, 2025",
        "June ParkJune 3, 2025",
        "Ann MarchMarch 3, 2025",
        "Jan MayerMay 3, 2025",
        "April RoeSep 3, 2025Food & Drink",
    ],
)
def test_task440_criterion_4_name_holding_a_month_word_is_dropped(line: str) -> None:
    assert _line(line) == ""


def test_task440_criterion_3_linked_glued_byline_leaves_no_name() -> None:
    assert _line(f"[Jane Roe]({AUTHOR_URL})July 30, 2025") == ""


def test_task440_criterion_6_prose_after_a_glued_date_is_kept_past_eight_words() -> None:
    eight = "Openings News Food Drink Coffee Reviews Broadway Manhattan"
    nine = "The cafe has outlets at every table by windows"
    assert (len(eight.split()), len(nine.split())) == (8, 9)
    assert _line(f"Jane RoeJuly 30, 2025{eight}") == ""
    assert _line(f"Jane RoeJuly 30, 2025{nine}") == nine


@pytest.mark.parametrize(
    "line",
    [
        "Opened by July 30, 2025, the cafe has outlets.",
        "July 30, 2025",
        "The cafe opened on July 30, 2025",
        "New Cafe Fred Opens On BroadwayJuly 30, 2025",
        # Line shapes that stored blog documents really have.
        "Updated December 6, 2026 · 10 places picked by Example App",
        "Posted on Published: September 19, 2023 \\\\- Last updated: March 9, 2025",
    ],
)
def test_task440_criterion_5_dates_that_are_not_glued_bylines_are_unchanged(line: str) -> None:
    assert _line(line) == line


# Rules 2 and 3: "by" glued to a name, and "By <name> | <date>".


@pytest.mark.parametrize(
    "line",
    [
        "byJane RoeSeptember 2",
        "ByJane Roe",
        "byJane RoeSeptember 2, 2022September 2, 2022",
        "byJane RoeSeptember 2, 2022Food & Drink",
        f"by[Jane Roe]({AUTHOR_URL})September 2, 2022",
        "byMay ChenJune 3, 2025",
    ],
)
def test_task440_criterion_1_name_glued_to_by_is_dropped(line: str) -> None:
    assert _line(line) == ""


def test_task440_spec_prose_after_a_glued_by_is_kept() -> None:
    prose = "The cafe has outlets at every table by the big front windows."
    assert _line(f"byJane RoeSeptember 2, 2025{prose}") == prose


@pytest.mark.parametrize(
    "line",
    [
        "By Jane Roe | September 2, 2025",
        "By Jane Roe · September 2, 2025",
        "By Jane Roe • September 2, 2025",
        "By Jane Roe - September 2, 2025",
        "By Jane Roe – September 2, 2025",
        "By Jane Roe — September 2, 2025",
        "By Jane Roe, September 2, 2025",
        "By Jane Roe | Sep 2, 2025",
        "by Jane Roe | September 2, 2025",
        "By Jane Roe and Sam Rivera | September 2, 2025",
        "**By Jane Roe | September 2, 2025**",
        f"By [Jane Roe]({AUTHOR_URL}) | September 2, 2025",
    ],
)
def test_task440_criterion_3_by_name_separator_date_is_dropped(line: str) -> None:
    assert _line(line) == ""


@pytest.mark.parametrize(
    "line",
    [
        "Bygone Coffee has outlets.",
        "By Friday, September 5, the cafe will have outlets at every table.",
        "By the window there are outlets.",
        "Passersby Coffee has outlets.",
    ],
)
def test_task440_spec_prose_that_starts_like_a_byline_is_unchanged(line: str) -> None:
    assert _line(line) == line


# Rule 4: inline photo credits.


@pytest.mark.parametrize("label", ["Photo", "Photos", "Image", "Photo credit"])
@pytest.mark.parametrize("name", ["Jane Roe", "Lee O’Roe", f"[Jane Roe]({AUTHOR_URL})"])
def test_task440_criterion_2_inline_credit_goes_and_the_caption_stays(
    label: str, name: str
) -> None:
    left = _line(f"{CAPTION}. {label}: {name}")
    assert left.rstrip(".") == CAPTION


def test_task440_criterion_1_inline_photo_credit_name_is_absent() -> None:
    body = _line(f"{CAPTION}. Photo: Jane Roe")
    assert "Jane Roe" not in body and "Photo:" not in body
    assert CAPTION in body


def test_task440_spec_short_caption_with_an_inline_credit_goes_whole() -> None:
    assert _line("Frame at noon. Photo: Jane Roe") == ""
    assert _line("Frame at noon today. Photo: Jane Roe").rstrip(".") == "Frame at noon today"


def test_task440_spec_inline_credit_applies_up_to_the_caption_length_limit() -> None:
    limit = module("pipeline.harvest.blog").PHOTO_CAPTION_MAX_CHARS
    credit = ". Photo: Jane Roe"
    text = ("The cafe has outlets " * 20)[: limit - len(credit) - 1] + "x"
    at_limit = text + credit
    assert len(at_limit) == limit
    assert "Jane Roe" not in _line(at_limit)
    assert text in _line(at_limit)
    assert _line("x" + at_limit) == "x" + at_limit


@pytest.mark.parametrize(
    "line",
    [
        "The sign at the bar says photo: no flash allowed, please.",
        "The photo wall at Example Cafe has outlets below it.",
    ],
)
def test_task440_spec_prose_about_photos_is_unchanged(line: str) -> None:
    assert _line(line) == line


# Rule 5: the byline author's bio.

BYLINES = {
    "old by": "By Jane Roe",
    "old role": "Jane Roe, Staff Writer",
    "glued date": "Jane RoeJuly 30, 2025Food & Drink2 Comments",
    "glued by": "byJane RoeSeptember 2",
    "separator": "By Jane Roe | September 2, 2025",
    "linked": f"[Jane Roe]({AUTHOR_URL})July 30, 2025",
}


@pytest.mark.parametrize("byline", BYLINES.values(), ids=BYLINES.keys())
@pytest.mark.parametrize("marks", ["## ", "##### ", ""])
def test_task440_criterion_2_late_author_heading_and_bio_are_dropped(
    byline: str, marks: str
) -> None:
    more = "Second Cafe has a long bar with outlets."
    body = _clean(
        _page(byline, f"{marks}[Jane Roe]({AUTHOR_URL})", BIO, "Jane bakes.", "## More", more)
    )
    assert "Jane" not in body
    assert "[name]" not in body
    assert BIO not in body
    assert "## More" in body and more in body
    assert all(line in body for line in FILLER)


def test_task440_spec_bio_without_a_following_heading_runs_to_the_end() -> None:
    body = _clean(_page("By Jane Roe", f"## [Jane Roe]({AUTHOR_URL})", BIO, "Jane bakes."))
    assert body.rstrip().endswith(FILLER[-1])


def test_task440_spec_author_heading_in_the_first_third_does_not_start_a_bio() -> None:
    page = "\n\n".join(
        ["# Picks", "By Jane Roe", f"## [Jane Roe]({AUTHOR_URL})", "Odd Fox has wifi.", *FILLER]
    )
    body = _clean(page)
    assert "Odd Fox has wifi." in body
    assert "Jane Roe" not in body


def test_task440_spec_other_mentions_of_the_byline_name_become_a_placeholder() -> None:
    body = _clean(_page("Jane RoeJuly 30, 2025", "Jane Roe loved it. So did JANE ROE's dog."))
    assert "[name] loved it. So did [name]'s dog." in body


def test_task440_spec_a_longer_word_starting_with_the_name_is_not_replaced() -> None:
    line = "Jane Roebling Cafe has outlets."
    assert line in _clean(_page("Jane RoeJuly 30, 2025", line))


@pytest.mark.parametrize(
    ("byline", "heading"),
    [
        ("By Jane Roe", "### [Example Cafe](https://cafe.example)"),
        ("Jane RoeJuly 30, 2025", "### [Example Cafe](https://cafe.example)"),
        ("By Frame", "### [Frame](https://frame.example)"),
    ],
)
def test_task440_criterion_5_late_cafe_heading_and_its_text_are_kept(
    byline: str, heading: str
) -> None:
    text = "It has outlets at every table."
    name = heading[heading.index("[") + 1 : heading.index("]")]
    body = _clean(_page(byline, heading, text))
    assert f"### {name}" in body
    assert text in body


def test_task440_spec_heading_that_only_starts_with_the_byline_name_is_not_a_bio() -> None:
    text = "It has outlets at every table."
    assert text in _clean(_page("By Jane Roe", "### [Jane Roe Cafe](https://jr.example)", text))


# Known cafe names are protected in every rule.


@pytest.mark.parametrize(
    "line",
    [
        "Devocion CoffeeJuly 30, 2025",
        "The bar at the front window. Photo: Devocion Coffee",
        "byDevocion CoffeeSeptember 2",
        "By Devocion Coffee | September 2, 2025",
    ],
)
def test_task440_criterion_5_known_cafe_names_are_kept(line: str) -> None:
    assert "Devocion Coffee" in _line(line, ("Devocion Coffee",))


def test_task440_spec_known_cafe_as_byline_does_not_start_a_bio() -> None:
    text = "It has outlets at every table."
    page = _page(
        "By Devocion Coffee | September 2, 2025", "### [Devocion Coffee](https://d.example)", text
    )
    body = _clean(page, ("Devocion Coffee",))
    assert "### Devocion Coffee" in body
    assert text in body


def test_task440_spec_known_cafe_holding_the_byline_name_is_not_replaced() -> None:
    line = "Jane Roe Books has outlets."
    body = _clean(_page("By Jane Roe", line, "Jane Roe left."), ("Jane Roe Books",))
    assert line in body
    assert "[name] left." in body


def test_task440_sweep_real_cafe_names_survive_every_rule() -> None:
    """The names include apostrophes ("Austin's Cafe"), "&", digits and upper case."""
    names = _snapshot_names()
    assert len(names) > 100
    keep = tuple(names)
    lost = [
        (name, line)
        for name in names
        for line in (
            f"{name}July 30, 2025",
            f"The bar at the front window. Photo: {name}",
            f"{name} has outlets at every table.",
        )
        if name not in _line(line, keep)
    ]
    assert lost == []


def test_task440_sweep_real_cafe_picks_survive_without_known_names() -> None:
    names = _snapshot_names()
    picks = [
        part
        for n, name in enumerate(names)
        for part in (f"### [{name}](https://cafe.example/{n})", f"Pick {n} has outlets.")
    ]
    body = _clean("\n\n".join(["# Picks", "Jane RoeJuly 30, 2025", *picks]))
    lines = body.split("\n")
    assert "Jane Roe" not in body
    assert [n for n in names if f"### {n}" not in lines] == []
    assert [n for n in range(len(names)) if f"Pick {n} has outlets." not in lines] == []


@pytest.mark.parametrize("markdown", ["", "   ", "\n\n", "\u200b"])
def test_task440_spec_empty_pages_do_not_fail(markdown: str) -> None:
    assert _clean(markdown).strip("\u200b \n") == ""


# The two real page shapes (trimmed scrapes, invented names).

FIXTURE_PAGES = {
    "blog_uws_cafe_fred.md": (
        UWS_URL,
        ("Jane", "Roe"),
        "studied journalism",
        (
            "Both the new sign and café officially launched last week.",
            "There are two stools by the counter and a handful more on the other side of the door.",
        ),
    ),
    "blog_w42st_cafe_424.md": (
        W42_URL,
        ("Sam", "Rivera", "O’Roe"),
        "contributing writer",
        (
            "It’s her first venture in Manhattan and she’s had to pick up some new skills"
            " along the way too.",
            "The owner (known as the chef) at Cafe 424 on W54th Street",
            "Currently in soft-launch mode and open from Wednesday to Saturday 10am to 7pm,",
        ),
    ),
}


@pytest.mark.parametrize("name", FIXTURE_PAGES)
def test_task440_criterion_7_real_page_shapes_convert_without_people(name: str) -> None:
    url, people, bio, sentences = FIXTURE_PAGES[name]
    blog = module("pipeline.harvest.blog")
    markdown = load_text(name)
    assert bio in markdown, "the fixture must hold the bio the converter drops"
    row = blog.from_blog(url, markdown, "A cafe opens", None)
    for sentence in sentences:
        assert sentence in row.body, sentence
    for text in (*people, "Photo:", bio):
        assert text not in row.body, text
    assert row == blog.from_blog(url, markdown, "A cafe opens", None)


@pytest.mark.parametrize("name", FIXTURE_PAGES)
def test_task440_criterion_9_fixtures_are_trimmed_and_hold_invented_names(name: str) -> None:
    markdown = load_text(name)
    assert len(markdown) < 4000, "commit a trimmed fixture, not the whole page"
    slugs = set(re.findall(r"/author/([\w-]+)", markdown))
    assert slugs and slugs <= {"jane-roe", "sam-rivera"}
    assert set(re.findall(r"Photo: (.+)", markdown)) <= {"Lee O’Roe"}


def test_task440_criterion_9_no_raw_scrape_is_tracked() -> None:
    tracked = subprocess.run(
        ["git", "ls-files"], cwd=REPO, capture_output=True, text=True, check=True
    ).stdout.splitlines()
    stems = ("uws_cafe_fred", "w42st_cafe_424")
    found = {p for p in tracked if any(s in p for s in stems)}
    assert found <= {f"tests/fixtures/firecrawl/{n}" for n in FIXTURE_PAGES}
