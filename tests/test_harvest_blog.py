"""Acceptance tests for task 32: ``pipeline.harvest.blog.from_blog``.

Covers criterion 4 through the converter (the url is canonicalised) and the spec's
boilerplate-stripping rules.

Assumed interface: ``from_blog(url, markdown, title, published_at) -> DocumentRow``;
``markdown`` is ``firecrawl_scrape`` markdown. ``published_at`` is passed as ``None``
here because the spec leaves its type open.
"""

from __future__ import annotations

from typing import Any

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
