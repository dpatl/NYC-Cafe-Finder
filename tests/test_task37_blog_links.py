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
