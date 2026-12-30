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
cut from a caption, which goes whole when little else is left ("Frame.").

Task 440, anchored on glue or on the page's own byline, never on a guess at which words
are people: a name glued to a date ("Jane RoeJuly 30, 2025Food & Drink") or to "by"
("byJane RoeSeptember 2") and a "By Jane Roe | September 2, 2025" line are cut, and the
line goes when only a label of ``LABEL_MAX_WORDS`` words or fewer is left; an inline
"Photo: Jane Roe" (also "Photos:", "Image:", "Photo credit:") is cut like "Photo by". The
full names those bylines give are collected: after the first third of the page, a heading
or line that is only a link with such a name as its text starts the author's bio, dropped
up to the next heading; other mentions become ``[name]``, as do names from author
links. Known cafe names (``keep_names``) are protected: a byline
or credit naming one ("Devocion Coffee, Editor") and an author slug equal to one
(``/author/joe-coffee``) are kept as text, and a longer one holding an author's name
("Jane Roe Books") is not broken. Runs of blank lines collapse to one. Email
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
    rf"^[\s*_]*(?:[Bb]y\s+(?P<by>{_NAME})|(?P<role>{_FULL_NAME}),\s+(?:[A-Z][a-z]+\s+)?(?:[Ww]riter|[Ee]ditor"
    rf"|[Rr]eporter|[Cc]ontributor|[Cc]olumnist|[Cc]orrespondent)s?)[\s*_]*$"
)
_CAP_START = r"[^\W\d_a-z]"
"""A capital letter, accented ones included."""
_CAP_REST = r"[\w'’.\-\u0300-\u036f]*"
_CAP = _CAP_START + _CAP_REST
_CAP_LAZY = _CAP + "?"
_MORE = r"\s+(?:and\s+|&\s+)?"
_NAMES = rf"{_CAP}(?:{_MORE}{_CAP}){{0,3}}"
_NAMES_TO_DATE = rf"{_CAP_LAZY}(?:{_MORE}{_CAP_LAZY}){{0,3}}?(?<=[^\s\d_])"
"""A name matched lazily, so that "RoeJuly 30" ends at the month."""
_MONTH = (
    r"(?:January|February|March|April|May|June|July|August|September|October|November|December"
    r"|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"
)
_DATE = rf"{_MONTH}\.?\s+\d{{1,2}}(?:st|nd|rd|th)?(?!\d)(?:,?\s*\d{{4}})?"
_SEPARATOR = r"[|·•,–—-]"
_GLUED_DATE = re.compile(
    rf"^[\s*_]*(?P<name>{_CAP_LAZY}(?:\s+{_CAP_LAZY}){{0,3}}?)(?<=[^\s\d_]){_DATE}"
)
_GLUED_BY = re.compile(
    rf"^[\s*_]*[Bb]y(?={_CAP_START})(?:(?P<name>{_NAMES_TO_DATE}){_DATE}"
    rf"|(?P<bare>{_NAMES})(?=[\s*_]*$|\s*{_SEPARATOR}))"
)
_DATED_BY = re.compile(rf"^[\s*_]*[Bb]y\s+(?P<name>{_NAMES})\s*{_SEPARATOR}\s*{_DATE}[\s*_]*$")
LABEL_MAX_WORDS = 8
"""Text left on a byline's line with this many words or fewer is a label ("Food & Drink2
Comments"), dropped with the byline."""
_INLINE_WORD = rf"(?:(?<![^\W\d_]{{2}}\.){_MORE}{_CAP})"
"""A further word of a credited name; none after a sentence end ("Roe. The")."""
_INLINE_CREDIT = re.compile(
    r"\s*\(?\b(?:Photos?|Images?)(?:\s+[Cc]redits?)?\s*:\s*"
    rf"(?P<credit>{_CAP}{_INLINE_WORD}{{0,5}})(?:\s*(?:/|\bfor\b|\bvia\b)\s*{_NAMES})?\.?\)?"
)
_LINK_HEADING = re.compile(r"^\s*(?:#{1,6}\s*)?(?:\*\*)?\[(?P<text>[^\]]*)\]\([^)]*\)(?:\*\*)?\s*$")
_HEADING = re.compile(r"^\s*#{1,6}\s")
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


def _named_cafe(text: str, keep: frozenset[str]) -> bool:
    """The credit or byline names a known cafe ("Devocion Coffee, Editor"), so it is text."""
    lowered = text.lower()
    # Read twice: apostrophes split words ("austin s cafe") or vanish ("austins cafe").
    readings = (lowered, lowered.replace("'", "").replace("’", ""))
    words = [" ".join(_WORD.findall(reading)) for reading in readings]
    return any(re.search(rf"\b{re.escape(form)}\b", w) for form in keep for w in words)


def _byline(line: str, keep: frozenset[str]) -> tuple[str, str] | None:
    """For a byline that names no known cafe: the name it gives, and the article text left
    on ``line`` ("" when the whole line goes)."""
    if m := _GLUED_BY.match(line):
        name = m["name"] or m["bare"]
        if _named_cafe(f"by{name}", keep):
            return None
    elif m := _GLUED_DATE.match(line) or _DATED_BY.match(line):
        name = m["name"]
    elif m := _BYLINE.match(line):
        name = m["by"] or m["role"]
    else:
        return None
    if _named_cafe(name, keep):
        return None
    rest = line[m.end() :].lstrip(" \t*_|·•,–—-")
    return name, rest if len(rest.split()) > LABEL_MAX_WORDS else ""


def _byline_names(lines: Iterable[str], keep: frozenset[str]) -> frozenset[str]:
    """The full names (two to four words) the page's bylines give, lowercased."""
    out: set[str] = set()
    for line in lines:
        if found := _byline(line, keep):
            for name in re.split(r"\s+(?:and|&)\s+", found[0]):
                words = name.lower().split()
                if 2 <= len(words) <= 4:
                    out.add(" ".join(words))
    return frozenset(out)


def _cut_bios(lines: list[str], names: frozenset[str]) -> list[str]:
    """``lines`` without the byline authors' bios: after the first third, from a heading or
    line that is only a link named for an author up to the next heading."""
    out: list[str] = []
    in_bio = False
    for i, line in enumerate(lines):
        m = _LINK_HEADING.match(line)
        if m and i >= len(lines) // 3 and " ".join(m["text"].lower().split()) in names:
            in_bio = True
            continue
        if in_bio and not _HEADING.match(line):
            continue
        in_bio = False
        out.append(line)
    return out


def _is_credit(line: str, keep: frozenset[str] = frozenset()) -> bool:
    """A photo credit ("Photo: ..."), a byline ("**By Jane Roe**", "Jane Roe, Staff Writer")
    or a staff credit ("(Jane Roe for WSN)") that does not name a known cafe."""
    if _PHOTO_CREDIT.match(line):
        return True
    for pattern in (_BYLINE, _STAFF_CREDIT):
        m = pattern.match(line)
        if m is not None and not _named_cafe(m.group(0), keep):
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


def _drop_inline_credit(line: str, keep: frozenset[str]) -> str:
    """``line`` without a "Photo: Jane Roe" clause after caption text, unless a known cafe
    is named after the label; a short caption goes whole."""
    if len(line.strip()) > PHOTO_CAPTION_MAX_CHARS:
        return line
    m = _INLINE_CREDIT.search(line)
    if (
        m is None
        or not line[: m.start()].strip(" *_(")
        or _named_cafe(line[m.start("credit") :], keep)
    ):
        return line
    rest = (line[: m.start()] + line[m.end() :]).rstrip()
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


def _author_names(
    markdown: str, keep: frozenset[str] = frozenset(), bylines: frozenset[str] = frozenset()
) -> re.Pattern[str] | None:
    """A pattern for the names in ``bylines`` and in the page's author links
    (``/contributor/jane-roe``); a slug that is a known cafe name (``/author/joe-coffee``)
    is not taken for a person. Its ``cafe`` group matches a longer known cafe name holding
    one of them ("Jane Roe Books"), to be left as it is."""
    slugs = {m.group(1).lower() for m in _AUTHOR_URL.finditer(markdown)}
    slugs = {n for n in slugs if n.replace("-", " ") not in keep and n.replace("-", "") not in keep}
    words = [n.split("-") for n in slugs] + [n.split() for n in bylines]
    if not words:
        return None
    alts = sorted({r"\s+".join(map(re.escape, w)) for w in words}, key=len, reverse=True)
    name = r"(?<!\w)(?:" + "|".join(alts) + r")(?!\w)"
    cafes = [
        r"\s+".join(re.escape(w).replace("'", "['’]") for w in form.split())
        for form in sorted(keep, key=len, reverse=True)
        if re.search(name, form)
    ]
    if cafes:
        name = r"(?P<cafe>(?<!\w)(?:" + "|".join(cafes) + r")(?!\w))|" + name
    return re.compile(name, re.IGNORECASE)


def clean_markdown(markdown: str, keep_names: Iterable[str] = ()) -> str:
    """``markdown`` without banners or edge link-only runs, blank runs collapsed; known
    cafe names in ``keep_names`` are never taken for account names. Bylines and the byline
    authors' bios go; names from them and from the page's author links
    (``/contributor/<slug>``, ``/author/<slug>``) become ``[name]``."""
    keep = keep_name_forms(keep_names)
    lines = [ln.rstrip() for ln in markdown.replace("\r\n", "\n").split("\n")]
    lines = _cut_author_section([ln for ln in lines if not _is_banner(ln)])
    bylines = _byline_names((_unlink(ln) for ln in lines), keep)
    authors = _author_names(markdown, keep, bylines)
    lines = _cut_bios(lines, bylines)
    start, end = 0, len(lines)
    while start < end and _is_edge_junk(lines[start]):
        start += 1
    while end > start and _is_edge_junk(lines[end - 1]):
        end -= 1
    out: list[str] = []
    for line in (_unlink(ln) for ln in lines[start:end]):
        if found := _byline(line, keep):
            if not (line := found[1]):
                continue
        if _is_credit(line, keep):
            continue
        if line and not (line := _drop_inline_credit(_drop_photo_credit(line), keep)):
            continue
        if not line and (not out or not out[-1]):
            continue
        out.append(line)
    text = "\n".join(out)
    if authors is not None:
        text = authors.sub(lambda m: m.groupdict().get("cafe") or "[name]", text)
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
