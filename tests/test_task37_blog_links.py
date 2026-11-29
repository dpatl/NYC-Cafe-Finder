"""Task 37: real guide pages are mostly image and link markup.

The live pages scraped for the task 37 harvest (The Infatuation, travel blogs) carried
image URLs with photographer credits and affiliate links in the middle of sentences,
so most of each body was URLs and no evidence quote could cross a linked name. The
blog converter now drops images and keeps only the text of links inside prose; a line
made only of links (a pick list, task 32) keeps them.
"""

from __future__ import annotations

from pipeline.harvest.blog import clean_markdown, from_blog

PAGE = """[Skip to main content](#main)
[Home](https://blog.example/)

# Laptop cafes in Brooklyn

![Interior of Blue Kettle](https://img.example/NYC_BlueKettle_Interior_JaneDoePhotos_01.jpg)

[**Blue Kettle**](https://blog.example/reviews/blue-kettle)

Amid the bustle of [Greenpoint](https://aff.example/re?u=https%3A%2F%2Fbooking.example), \
Blue Kettle has outlets at every table.

[![Hollow Stool](https://img.example/hs.jpg)](https://blog.example/hs)

- [Hollow Stool](https://blog.example/hollow-stool) (Bushwick)

[Privacy Policy](https://blog.example/privacy)
"""


def test_task37_spec_links_become_their_text_inside_sentences() -> None:
    body = clean_markdown(PAGE)
    assert "Amid the bustle of Greenpoint, Blue Kettle has outlets at every table." in body
    assert "**Blue Kettle**" in body
    assert "- Hollow Stool (Bushwick)" in body


def test_task37_spec_link_only_pick_lines_keep_their_links() -> None:
    body = clean_markdown("# Picks\n\n- [Abraco](https://abraco.example/)\n\nBoth have outlets.")
    assert "- [Abraco](https://abraco.example/)" in body


def test_task37_spec_images_and_urls_are_dropped() -> None:
    body = clean_markdown(PAGE)
    assert "img.example" not in body and "aff.example" not in body
    assert "JaneDoePhotos" not in body
    assert "Interior of Blue Kettle" not in body
    assert "![" not in body


def test_task37_spec_edge_link_lines_still_stripped_and_blank_runs_collapse() -> None:
    body = clean_markdown(PAGE)
    assert "Skip to main content" not in body
    assert "Privacy Policy" not in body
    assert body.startswith("# Laptop cafes in Brooklyn")
    assert "\n\n\n" not in body


def test_task37_spec_line_without_links_is_unchanged() -> None:
    text = "Odd Fox is a pleasant place (really) to work [sic] all day."
    assert clean_markdown(text) == text


def test_task37_spec_from_blog_body_uses_the_cleaned_text() -> None:
    row = from_blog("https://blog.example/brooklyn", PAGE, "Laptop cafes", None)
    assert "Blue Kettle has outlets at every table." in row.body
    assert "https://img.example" not in row.body


ARTICLE = "\n\n".join(
    [
        "# Laptop cafes in Queens",
        "Photo: Jane Roe",
        "Kinship has a long bar with outlets.",
        "Nha Minh is great for a few hours of work.",
        "Milk & Pull is the place for laptop loitering.",
        "### Written By",
        "**Jane Roe**",
        "Jane is a writer who lives in Queens.",
        "### Keep reading",
    ]
)


def test_task37_spec_author_section_and_photo_credits_are_dropped() -> None:
    body = clean_markdown(ARTICLE)
    assert "Jane Roe" not in body
    assert "Written By" not in body
    assert "Keep reading" not in body
    assert "Milk & Pull is the place for laptop loitering." in body
    assert "Kinship has a long bar with outlets." in body


def test_task37_spec_author_heading_in_first_half_does_not_cut_the_article() -> None:
    text = "\n\n".join(["Written by", "Kinship has outlets.", "Nha Minh has wifi.", "End."])
    body = clean_markdown(text)
    assert "Nha Minh has wifi." in body
    assert "End." in body


BYLINE_PAGE = "\n\n".join(
    [
        "# The best coffee shops for work",
        "photo credit: Kate Prevue",
        "![cafe](https://img.example/a.jpg)Photo: [Ann Lee](https://ann.example/)",
        "[](https://site.example/contributor/jane-roe)[](https://site.example/contributor/bo-li)",
        "Jane Roe & Bo Li",
        "Lazy Suzy has strong wifi. Jane roe loved the window seat.",
        "Odd Fox is pleasant for a fake commute.",
        "Kinship is for coffee snobs.",
    ]
)


def test_task37_spec_author_link_names_and_credit_lines_are_scrubbed() -> None:
    body = clean_markdown(BYLINE_PAGE)
    for name in ("Jane Roe", "Jane roe", "Bo Li", "Kate Prevue", "Ann Lee", "contributor"):
        assert name not in body, name
    assert "[name] & [name]" in body
    assert "Lazy Suzy has strong wifi." in body
    assert "Odd Fox is pleasant for a fake commute." in body


def test_task37_spec_blog_at_handles_are_scrubbed() -> None:
    body = clean_markdown("# Picks\n\nKeep up with me on IG @janeroeeats to see more. Mail me@x.io")
    assert "janeroeeats" not in body
    assert "on IG @[user] to see more." in body
    assert "[email]" in body


NEWS_PAGE = "\n".join(
    [
        "# Perk Up! Coffee Spots",
        "",
        "![](https://img.example/moon.jpg) _Silver Moon Bakery. Photo by Jane Roe._",
        "",
        "**By Jane Roe**",
        "",
        "Frame has free WiFi and plenty of outlets. Photo by request only, says the owner.",
        "",
        "Please add your favorite spots and feedback in the comments.",
        "",
        "##### **Leave a comment**",
        "",
        "105 Comments",
        "",
        "[Bo Li](https://news.example/post#comment-1)",
        "",
        "Bo Li loved Frame too.",
    ]
)


def test_task37_spec_news_bylines_captions_and_comments_are_dropped() -> None:
    body = clean_markdown(NEWS_PAGE)
    for text in ("Jane Roe", "Bo Li", "Leave a comment", "105 Comments", "Silver Moon Bakery."):
        assert text not in body, text
    assert "Frame has free WiFi and plenty of outlets." in body
    assert "feedback in the comments." in body


def test_task37_spec_comments_heading_on_the_first_line_does_not_empty_the_page() -> None:
    body = clean_markdown("Comments\n\nOdd Fox is pleasant for a fake commute.")
    assert "Odd Fox is pleasant for a fake commute." in body


STUDENT_PAPER = "\n".join(
    [
        "# 5 Manhattan cafes where you can actually study",
        "",
        "Jane Roe, Staff Writer",
        "",
        "(Bo Li for WSN)",
        "",
        "Kona Coffee Roasters is a peaceful paradise to sip coffee.",
        "",
        "_Contact Jane Roe at jroe@paper.example._",
    ]
)


def test_task37_spec_staff_bylines_staff_credits_and_contact_lines_are_dropped() -> None:
    body = clean_markdown(STUDENT_PAPER)
    for text in ("Jane Roe", "Bo Li", "WSN", "Contact", "[email]"):
        assert text not in body, text
    assert "Kona Coffee Roasters is a peaceful paradise to sip coffee." in body


def test_task37_spec_page_is_cut_at_an_about_this_author_link_after_the_first_third() -> None:
    lines = [
        "# Picks",
        "",
        "Stone Street Café has a garden.",
        "",
        "Butler bans laptops on weekends.",
    ]
    tail = ["[Know more about this author](https://site.example/#)", "## Jane", "Jane edits."]
    body = clean_markdown("\n".join(lines + tail + ["related"] * 3))
    assert "Butler bans laptops on weekends." in body
    assert "Jane" not in body
