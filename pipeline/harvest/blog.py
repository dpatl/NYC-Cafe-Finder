"""A ``firecrawl_scrape`` markdown page as one ``documents`` row.

Navigation and footer boilerplate is stripped: short cookie or newsletter/subscribe
banners anywhere, and lines made only of markdown links or images (after list
markers) in the leading and trailing runs of the page. Link-only lines inside the
article (a list of ``- [Cafe](url)`` picks) are kept. Inside the kept article, images
(``![alt](url)``) are dropped and links inside prose (``[text](url)`` in a sentence)
become their text (task 37: real guide pages are mostly image and affiliate URLs,
which no evidence quote can cross, and image URLs and alt text carry photographer
credits). Lines left empty are dropped. Author and reader names are not article text:
the page is cut at a comments heading ("Leave a comment", "105 Comments") anywhere
after its first line, and at a "Written by" / "About the author" heading or an "About
this author" link after its first third (the author bios and "keep reading" that follow).
Photo credit lines ("Photo: ...", "photo credit: ..."), bylines ("By Jane Roe", "Jane
Roe, Staff Writer"), staff credits ("(Jane Roe for WSN)", "Courtesy of Jane Roe"),
contact lines ("Contact Jane Roe at ..."), short captions naming a photographer ("Photo
by Jane Roe") and empty-text links are dropped, and names from author links become
``[name]``. Runs of blank lines collapse to one. Email
addresses become ``[email]``, ``@handles`` become ``@[user]`` (task 37: an author's
"follow me on IG @handle"), and social accounts named without their ``@`` ("x is a
great account") become ``@[user]``.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from urllib.parse import urlsplit

from pipeline.harvest.document import DocumentRow, canonical_url, make_row
from pipeline.harvest.privacy import scrub_account_names, scrub_emails, scrub_handles

_LINK = re.compile(r"!?\[[^\]]*\]\([^)]*\)")
_IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_TEXT_LINK = re.compile(r"\[([^\]]*)\]\([^)]*\)")
_LIST_MARKER = re.compile(r"^\s*(?:[*+-]|\d+\.)\s+")
_LEFTOVER = re.compile(r"[\s|•·/,>-]*")
_BANNER = re.compile(
    r"\b(we use cookies|cookie policy|accept (all )?cookies|cookie settings"
    r"|subscribe to|sign up for our newsletter|subscribe now|our newsletter)\b",
    re.IGNORECASE,
)
BANNER_MAX_CHARS = 300
_AUTHOR_HEADING = re.compile(
    r"^\s*(?:#{1,6}\s*)?(?:written by|about the (?:authors?|contributors?)|meet the authors?)"
    r"\s*:?\s*$",
    re.IGNORECASE,
)
_COMMENTS_HEADING = re.compile(
    r"^[\s#*_]*(?:leave a (?:comment|reply)|\d+\s+(?:comments?|responses?|replies)|comments?"
    r"|responses?)[\s*_:]*$",
    re.IGNORECASE,
)
_NAME = r"[A-Z][\w'’.-]*(?:\s+(?:and\s+|&\s+)?[A-Z][\w'’.-]*){0,5}"
_BYLINE = re.compile(
    rf"^[\s*_]*(?:[Bb]y\s+{_NAME}|{_NAME},\s+(?:[A-Z][a-z]+\s+)?(?:[Ww]riter|[Ee]ditor"
    rf"|[Rr]eporter|[Cc]ontributor|[Cc]olumnist|[Cc]orrespondent)s?)[\s*_]*$"
)
_STAFF_CREDIT = re.compile(
    rf"^[\s*_]*(?:\(\s*{_NAME}\s+for\s+[A-Z][\w&.]*\s*\)"
    rf"|(?:[Cc]ourtesy\s+of|[Cc]ontact)\s+{_NAME}(?:\s+at\s+\S+@\S+?)?\.?)[\s*_]*$"
)
_AUTHOR_CUE = re.compile(r"\babout\s+(?:this|the)\s+authors?\b", re.IGNORECASE)
_PHOTO_BY = re.compile(
    r"\b(?:[Pp]hotos?|[Pp]hotographs?|[Ii]mages?)\s+(?:by|courtesy(?:\s+of)?)\s+[A-Z]"
)
PHOTO_CAPTION_MAX_CHARS = 200
_PHOTO_CREDIT = re.compile(
    r"^\s*(?:(?:photos?|images?)(?:\s+credits?)?|credits?)(?:\s+by)?\s*:\s*\S.{0,100}$", re.I
)
_AUTHOR_URL = re.compile(
    r"\]\((?:[^)\s]*)/(?:contributors?|authors?|writers?|staff(?:_name)?)/([a-z0-9]+(?:-[a-z0-9]+)+)/?\)",
    re.IGNORECASE,
)
_EMPTY_LINK = re.compile(r"(?<!!)\[\]\([^)]*\)")


def _cut_author_section(lines: list[str]) -> list[str]:
    """``lines`` up to an author heading or link after their first third, or a comments heading
    ("Leave a comment", "105 Comments") anywhere after the first line."""
    for i in range(1, len(lines)):
        if _COMMENTS_HEADING.match(lines[i]):
            lines = lines[:i]
            break
    for i in range(len(lines) // 3, len(lines)):
        if _AUTHOR_HEADING.match(lines[i]) or _AUTHOR_CUE.search(lines[i]):
            return lines[:i]
    return lines


def _is_credit(line: str) -> bool:
    """A photo credit ("Photo: ..."), a byline ("**By Jane Roe**") or a short caption
    naming a photographer ("_Frame. Photo by Jane Roe._")."""
    return (
        bool(_PHOTO_CREDIT.match(line))
        or bool(_BYLINE.match(line))
        or bool(_STAFF_CREDIT.match(line))
        or (len(line.strip()) <= PHOTO_CAPTION_MAX_CHARS and bool(_PHOTO_BY.search(line)))
    )


def _is_link_only(line: str) -> bool:
    text = _LIST_MARKER.sub("", line).strip()
    return (
        bool(text) and bool(_LINK.search(text)) and bool(_LEFTOVER.fullmatch(_LINK.sub("", text)))
    )


def _is_banner(line: str) -> bool:
    text = line.strip()
    return bool(text) and len(text) <= BANNER_MAX_CHARS and bool(_BANNER.search(text))


def _is_edge_junk(line: str) -> bool:
    return not line.strip() or _is_link_only(line)


def _unlink(line: str) -> str:
    """``line`` with images dropped and, in prose, links replaced by their text.

    A line made only of links (a ``- [Cafe](url)`` pick list) keeps its links."""
    if "](" not in line:
        return line
    text = _EMPTY_LINK.sub("", _IMAGE.sub("", line)).rstrip()
    if not _LIST_MARKER.sub("", text).strip():
        return ""
    if _is_link_only(text):
        return text
    return _TEXT_LINK.sub(lambda m: m.group(1), text)


def _author_names(markdown: str) -> re.Pattern[str] | None:
    """A pattern for the names in the page's author links (``/contributor/jane-roe``)."""
    names = {m.group(1).lower() for m in _AUTHOR_URL.finditer(markdown)}
    if not names:
        return None
    alts = sorted((r"\s+".join(map(re.escape, n.split("-"))) for n in names), key=len, reverse=True)
    return re.compile(r"\b(?:" + "|".join(alts) + r")\b", re.IGNORECASE)


def clean_markdown(markdown: str, keep_names: Iterable[str] = ()) -> str:
    """``markdown`` without banners or edge link-only runs, blank runs collapsed; known
    cafe names in ``keep_names`` are never taken for account names. Names from the page's
    author links (``/contributor/<slug>``, ``/author/<slug>``) become ``[name]``."""
    authors = _author_names(markdown)
    lines = [ln.rstrip() for ln in markdown.replace("\r\n", "\n").split("\n")]
    lines = _cut_author_section([ln for ln in lines if not _is_banner(ln)])
    start, end = 0, len(lines)
    while start < end and _is_edge_junk(lines[start]):
        start += 1
    while end > start and _is_edge_junk(lines[end - 1]):
        end -= 1
    out: list[str] = []
    for line in (_unlink(ln) for ln in lines[start:end]):
        if _is_credit(line):
            continue
        if not line and (not out or not out[-1]):
            continue
        out.append(line)
    text = "\n".join(out)
    if authors is not None:
        text = authors.sub("[name]", text)
    return scrub_account_names(scrub_handles(scrub_emails(text)), keep_names=keep_names)


def from_blog(
    url: str,
    markdown: str,
    title: str | None,
    published_at: str | None,
    keep_names: Iterable[str] = (),
) -> DocumentRow:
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
        body=clean_markdown(markdown, keep_names),
        published_at=published_at,
        media_kind="text",
        raw_meta={"host": host},
    )
