"""A ``firecrawl_scrape`` markdown page as one ``documents`` row.

Navigation and footer boilerplate is stripped: short cookie or newsletter/subscribe
banners anywhere, and lines made only of markdown links or images (after list
markers) in the leading and trailing runs of the page. Link-only lines inside the
article (a list of ``- [Cafe](url)`` picks) are kept. Inside the kept article, images
(``![alt](url)``) are dropped and links inside prose (``[text](url)`` in a sentence)
become their text (task 37: real guide pages are mostly image and affiliate URLs,
which no evidence quote can cross, and image URLs and alt text carry photographer
credits). Lines left empty are dropped. Author and reader names are not article text:
the page is cut at a comments heading ("Leave a comment", "105 Comments", "## Comments")
anywhere after its first line (a plain "Comments" line is kept: it may be a nav item),
and at a
"Written by" / "About the author" heading or an "About this author" heading or link
line after its first third (never at prose that mentions an author). Photo credit lines
("Photo: ...", "photo credit: ..."), bylines ("By Jane Roe", "Jane Roe, Staff Writer"),
staff credits ("(Jane Roe for WSN)", "Courtesy of Jane Roe"), contact lines ("Contact
Jane Roe at <email>") and empty-text links are dropped; a "Photo by Jane Roe" clause is
cut from a caption, which goes whole when little else is left ("Frame."). Names from
author links become ``[name]``. Known cafe names (``keep_names``) are protected: a byline
or credit naming one ("Devocion Coffee, Editor") and an author slug equal to one
(``/author/joe-coffee``) are kept as text. Runs of blank lines collapse to one. Email
addresses become ``[email]``, ``@handles`` become ``@[user]`` (task 37: an author's
"follow me on IG @handle"), and social accounts named without their ``@`` ("x is a
great account") become ``@[user]``.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from urllib.parse import urlsplit

from pipeline.harvest.document import DocumentRow, canonical_url, make_row
from pipeline.harvest.privacy import (
    keep_name_forms,
    scrub_account_names,
    scrub_emails,
    scrub_handles,
)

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
    r"^[\s#*_]*(?:leave a (?:comment|reply)(?:\s+cancel reply)?"
    r"|\d+\s+(?:comments?|responses?|replies))[\s*_:]*$",
    re.IGNORECASE,
)
"""A comments heading that is never article text: cut at it anywhere after line 1."""
_BARE_COMMENTS = re.compile(r"^\s*(?:#{1,6}\s*|\*\*)(?:comments?|responses?)[\s*:]*$", re.I)
"""A bare "Comments" line cuts only as a heading (``#`` or bold); as plain text it may be
a nav item or a section name."""
_NAME = r"[A-Z][\w'’.-]*(?:\s+(?:and\s+|&\s+)?[A-Z][\w'’.-]*){0,5}"
_FULL_NAME = r"[A-Z][\w'’.-]*(?:\s+[A-Z][\w'’.-]*){1,3}"
"""Two to four capitalised words: a "Jane Roe, Staff Writer" byline names a person, so
"Devocion, Editor" (one word) is not one."""
_BYLINE = re.compile(
    rf"^[\s*_]*(?:[Bb]y\s+{_NAME}|{_FULL_NAME},\s+(?:[A-Z][a-z]+\s+)?(?:[Ww]riter|[Ee]ditor"
    rf"|[Rr]eporter|[Cc]ontributor|[Cc]olumnist|[Cc]orrespondent)s?)[\s*_]*$"
)
_STAFF_CREDIT = re.compile(
    rf"^[\s*_]*(?:\(\s*{_NAME}\s+for\s+[A-Z][\w&.]*\s*\)"
    rf"|[Cc]ourtesy\s+of\s+{_NAME}\.?|[Cc]ontact\s+{_NAME}\s+at\s+\S+@\S+?\.?)[\s*_]*$"
)
_AUTHOR_CUE = re.compile(r"\babout\s+(?:this|the)\s+authors?\b", re.IGNORECASE)
AUTHOR_CUE_MAX_TEXT = 60
"""An "About this author" cue counts only on a heading or link line whose text (links
replaced by their text) is at most this long, never in prose."""
_PHOTO_BY = re.compile(
    r"\b(?:[Pp]hotos?|[Pp]hotographs?|[Ii]mages?)\s+(?:by|courtesy(?:\s+of)?)\s+[A-Z]"
)
_PHOTO_BY_CLAUSE = re.compile(
    rf"\s*\(?\b(?:[Pp]hotos?|[Pp]hotographs?|[Ii]mages?)\s+(?:by|courtesy(?:\s+of)?)\s+{_NAME}"
    r"(?:\s+(?:for|via)\s+[A-Z][\w&.]*)?\.?\)?"
)
CAPTION_KEEP_WORDS = 4
"""A caption with a photographer credit keeps its other text when that text has at least
this many words ("Sey Coffee has outlets everywhere."); shorter captions ("Frame.") go."""
_WORD = re.compile(r"[^\W_]+")
PHOTO_CAPTION_MAX_CHARS = 200
_PHOTO_CREDIT = re.compile(
    r"^\s*(?:(?:photos?|images?)(?:\s+credits?)?|credits?)(?:\s+by)?\s*:\s*\S.{0,100}$", re.I
)
_AUTHOR_URL = re.compile(
    r"\]\((?:[^)\s]*)/(?:contributors?|authors?|writers?|staff(?:_name)?)/([a-z0-9]+(?:-[a-z0-9]+)+)/?\)",
    re.IGNORECASE,
)
_EMPTY_LINK = re.compile(r"(?<!!)\[\]\([^)]*\)")


def _is_comments_cut(line: str) -> bool:
    return bool(_COMMENTS_HEADING.match(line) or _BARE_COMMENTS.match(line))


def _is_author_cue(line: str) -> bool:
    """An "About this author" heading or link line ("[Know more about this author](...)"),
    not a sentence that mentions an author."""
    text = line.strip()
    if not _AUTHOR_CUE.search(text):
        return False
    shaped = text.startswith(("#", "[", "**")) or "](" in text
    plain = _TEXT_LINK.sub(lambda m: m.group(1), text).strip("#*[]\\ ")
    plain = re.sub(r"\]\([^)]*\)$", "", plain)
    return shaped and len(plain) <= AUTHOR_CUE_MAX_TEXT


def _cut_author_section(lines: list[str]) -> list[str]:
    """``lines`` up to a comments heading ("Leave a comment", "105 Comments", a "## Comments"
    heading) after the first line, then up to an author heading or "About this author"
    link line after the first third."""
    for i in range(1, len(lines)):
        if _is_comments_cut(lines[i]):
            lines = lines[:i]
            break
    for i in range(len(lines) // 3, len(lines)):
        if _AUTHOR_HEADING.match(lines[i]) or _is_author_cue(lines[i]):
            return lines[:i]
    return lines


def _named_cafe(match: re.Match[str] | None, keep: frozenset[str]) -> bool:
    """The credit or byline names a known cafe ("Devocion Coffee, Editor"), so it is text."""
    if match is None:
        return False
    words = " ".join(_WORD.findall(match.group(0).lower()))
    return any(re.search(rf"\b{re.escape(form)}\b", words) for form in keep)


def _is_credit(line: str, keep: frozenset[str] = frozenset()) -> bool:
    """A photo credit ("Photo: ..."), a byline ("**By Jane Roe**", "Jane Roe, Staff Writer")
    or a staff credit ("(Jane Roe for WSN)") that does not name a known cafe."""
    if _PHOTO_CREDIT.match(line):
        return True
    for pattern in (_BYLINE, _STAFF_CREDIT):
        m = pattern.match(line)
        if m is not None and not _named_cafe(m, keep):
            return True
    return False


def _drop_photo_credit(line: str) -> str:
    """``line`` without a "Photo by Jane Roe" clause; a short caption ("_Frame. Photo by
    Jane Roe._") goes whole, a longer one keeps its other text."""
    if len(line.strip()) > PHOTO_CAPTION_MAX_CHARS or not _PHOTO_BY.search(line):
        return line
    rest = _PHOTO_BY_CLAUSE.sub("", line).rstrip()
    if len(_WORD.findall(rest)) < CAPTION_KEEP_WORDS:
        return ""
    return rest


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


def _author_names(markdown: str, keep: frozenset[str] = frozenset()) -> re.Pattern[str] | None:
    """A pattern for the names in the page's author links (``/contributor/jane-roe``); a slug
    that is a known cafe name (``/author/joe-coffee``) is not taken for a person."""
    names = {m.group(1).lower() for m in _AUTHOR_URL.finditer(markdown)}
    names = {n for n in names if n.replace("-", " ") not in keep and n.replace("-", "") not in keep}
    if not names:
        return None
    alts = sorted((r"\s+".join(map(re.escape, n.split("-"))) for n in names), key=len, reverse=True)
    return re.compile(r"\b(?:" + "|".join(alts) + r")\b", re.IGNORECASE)


def clean_markdown(markdown: str, keep_names: Iterable[str] = ()) -> str:
    """``markdown`` without banners or edge link-only runs, blank runs collapsed; known
    cafe names in ``keep_names`` are never taken for account names. Names from the page's
    author links (``/contributor/<slug>``, ``/author/<slug>``) become ``[name]``."""
    keep = keep_name_forms(keep_names)
    authors = _author_names(markdown, keep)
    lines = [ln.rstrip() for ln in markdown.replace("\r\n", "\n").split("\n")]
    lines = _cut_author_section([ln for ln in lines if not _is_banner(ln)])
    start, end = 0, len(lines)
    while start < end and _is_edge_junk(lines[start]):
        start += 1
    while end > start and _is_edge_junk(lines[end - 1]):
        end -= 1
    out: list[str] = []
    for line in (_unlink(ln) for ln in lines[start:end]):
        if _is_credit(line, keep):
            continue
        if line and not (line := _drop_photo_credit(line)):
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
