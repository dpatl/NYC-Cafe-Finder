"""A ``firecrawl_scrape`` markdown page as one ``documents`` row.

Navigation and footer boilerplate is stripped line by line: lines made only of
markdown links or images (after list markers), and short cookie or
newsletter/subscribe banners. Runs of blank lines collapse to one.
"""

from __future__ import annotations

import re
from urllib.parse import urlsplit

from pipeline.harvest.document import DocumentRow, canonical_url, make_row

_LINK = re.compile(r"!?\[[^\]]*\]\([^)]*\)")
_LIST_MARKER = re.compile(r"^\s*(?:[*+-]|\d+\.)\s+")
_LEFTOVER = re.compile(r"[\s|•·/,>-]*")
_BANNER = re.compile(
    r"\b(we use cookies|cookie policy|accept (all )?cookies|cookie settings"
    r"|subscribe to|sign up for our newsletter|subscribe now|our newsletter)\b",
    re.IGNORECASE,
)
BANNER_MAX_CHARS = 300


def _is_boilerplate(line: str) -> bool:
    text = _LIST_MARKER.sub("", line).strip()
    if not text:
        return False
    if _LINK.search(text) and _LEFTOVER.fullmatch(_LINK.sub("", text)):
        return True
    return len(text) <= BANNER_MAX_CHARS and bool(_BANNER.search(text))


def clean_markdown(markdown: str) -> str:
    """``markdown`` without link-only lines and banners, blank runs collapsed."""
    out: list[str] = []
    for line in markdown.replace("\r\n", "\n").split("\n"):
        if _is_boilerplate(line):
            continue
        line = line.rstrip()
        if not line and (not out or not out[-1]):
            continue
        out.append(line)
    return "\n".join(out).strip()


def from_blog(url: str, markdown: str, title: str | None, published_at: str | None) -> DocumentRow:
    """One ``documents`` row for a blog article."""
    canonical = canonical_url(url)
    host = urlsplit(canonical).netloc
    if not host:
        raise ValueError("blog url without a host")
    return make_row(
        source_type="blog",
        source_name=host,
        url=canonical,
        creator_id=None,
        title=title.strip() if title and title.strip() else None,
        body=clean_markdown(markdown),
        published_at=published_at,
        media_kind="text",
        raw_meta={"host": host},
    )
