"""Where a verbatim evidence quote sits in its document body.

``locate_quote(body=..., quote=..., source_type=..., source_name=...,
section_requests=None)`` returns a json-ready dict stored as
``cafe_mentions.attributes.<attr>.locator``:

- ``found``: whether the quote is in the body, folding case and runs of whitespace
  (the extraction guide checks quotes the same way).
- ``section``: one of ``SECTIONS`` when found, else ``None``.
- ``comment_permalink``: only for a Reddit quote inside a comment, the permalink from
  that comment's ``[c <permalink>] (+<score>)`` marker.
- ``request_key`` (task 78): only when ``section_requests`` (``{section: request_key}``,
  stored by ``pipeline.harvest.prepare`` as ``documents.raw_meta.section_requests``)
  names the found section: the ``harvest_requests.request_key`` of the request that
  produced that section (a TikTok caption's ``tiktok/user-videos`` fetch, its
  transcript's ``tiktok/video`` fetch, a Monid comment's ``/free/tiktok/comments``
  run).

Body layouts come from the harvest converters:

- TikTok / Instagram (``pipeline.harvest.tiktok.section_body``): caption, then an
  optional ``Transcript:`` block, then an optional ``On-screen text:`` block (task 78:
  TikTok sticker text), each up to the next blank line, then photo-post text. The
  section is decided by the last block header before the quote: none means
  ``caption``; inside the block it is ``transcript`` or ``on_screen_text``; after the
  block's first blank line it is ``description``. Without any block the photo-post
  text cannot be told from the caption, so everything is ``caption``. Task 182: a
  ``Comments:`` block (Monid TikTok comments, ``pipeline.harvest.monid_tiktok``) comes
  last; everything after its header is ``comment`` (blank lines do not end it), with
  no ``comment_permalink``. The converter writes each comment on one line, so no
  comment text can open another block.
- Reddit (``pipeline.harvest.reddit``): the title (first paragraph), the selftext
  (``post``), then ``[c ...]`` comment entries; a comment runs until the next entry.
- Reviews: ``[r<n>] ...`` entries, all ``review``. Blogs: ``post``.

Bodies written before task 78 carry TikTok sticker text inside the ``Transcript:``
block, so those quotes still locate as ``transcript`` until the post is re-prepared.
``pipeline.provenance.locator_sql.LOCATOR_SQL`` implements the same section rules.
"""

from __future__ import annotations

import re
from collections.abc import Mapping

SECTIONS: tuple[str, ...] = (
    "title",
    "description",
    "caption",
    "transcript",
    "on_screen_text",
    "post",
    "comment",
    "review",
)

_COMMENT_MARKER = re.compile(r"(?:^|\n[ \t]*\n)(\[c (\S+)\] \(\+?-?\d+\))")
_BLANK_LINE = re.compile(r"\n[ \t]*\n")
_BLOCK_HEADER = re.compile(r"(?:^|\n[ \t]*\n)(Transcript|On-screen text|Comments):[ \t]*\n")
_BLOCK_SECTIONS = {
    "Transcript": "transcript",
    "On-screen text": "on_screen_text",
    "Comments": "comment",
}


def _normalise(text: str) -> tuple[str, list[int]]:
    """Lower-cased text with whitespace runs folded to one space, plus for each
    character of the result the offset of its source character."""
    out: list[str] = []
    offsets: list[int] = []
    in_space = False
    for i, ch in enumerate(text):
        if ch.isspace():
            if not in_space and out:
                out.append(" ")
                offsets.append(i)
            in_space = True
            continue
        in_space = False
        for low in ch.lower():
            out.append(low)
            offsets.append(i)
    if out and out[-1] == " ":
        out.pop()
        offsets.pop()
    return "".join(out), offsets


def find_quote(body: str, quote: str) -> int | None:
    """Offset in ``body`` where ``quote`` starts (case and whitespace folded), or None."""
    norm_quote, _ = _normalise(quote)
    if not norm_quote:
        return None
    norm_body, offsets = _normalise(body)
    at = norm_body.find(norm_quote)
    if at < 0:
        return None
    return offsets[at]


def _social_section(body: str, start: int) -> str:
    prefix = body[:start]
    last: re.Match[str] | None = None
    for header in _BLOCK_HEADER.finditer(prefix):
        last = header
    if last is None:
        return "caption"
    if last.group(1) == "Comments":
        return "comment"
    if _BLANK_LINE.search(prefix, last.end()):
        return "description"
    return _BLOCK_SECTIONS[last.group(1)]


def _reddit_section(body: str, start: int) -> tuple[str, str | None]:
    entry: re.Match[str] | None = None
    for marker in _COMMENT_MARKER.finditer(body):
        if marker.start(1) <= start:
            entry = marker
        else:
            break
    if entry is not None:
        return "comment", entry.group(2)
    first_break = _BLANK_LINE.search(body)
    if first_break is None or start < first_break.start():
        return "title", None
    return "post", None


def _section(body: str, start: int, source_type: str, source_name: str) -> tuple[str, str | None]:
    kind = source_type.lower()
    name = source_name.lower()
    if kind == "reddit" or name == "reddit":
        return _reddit_section(body, start)
    if kind == "review":
        return "review", None
    if kind == "video" or name in ("tiktok", "instagram"):
        return _social_section(body, start), None
    return "post", None


def locate_quote(
    *,
    body: str,
    quote: str,
    source_type: str,
    source_name: str,
    section_requests: Mapping[str, object] | None = None,
) -> dict[str, object]:
    """The locator of ``quote`` in ``body`` (see the module docstring)."""
    start = find_quote(body or "", quote or "")
    if start is None:
        return {"found": False, "section": None}
    section, permalink = _section(body, start, source_type or "", source_name or "")
    locator: dict[str, object] = {"found": True, "section": section}
    if permalink:
        locator["comment_permalink"] = permalink
    key = (section_requests or {}).get(section)
    if isinstance(key, str) and key:
        locator["request_key"] = key
    return locator
