"""Where a verbatim evidence quote sits in its document body.

``locate_quote(body=..., quote=..., source_type=..., source_name=...)`` returns a
json-ready dict stored as ``cafe_mentions.attributes.<attr>.locator``:

- ``found``: whether the quote is in the body, folding case and runs of whitespace
  (the extraction guide checks quotes the same way).
- ``section``: one of ``SECTIONS`` when found, else ``None``.
- ``comment_permalink``: only for a Reddit quote inside a comment, the permalink from
  that comment's ``[c <permalink>] (+<score>)`` marker.

Body layouts come from the harvest converters:

- TikTok / Instagram (``pipeline.harvest.tiktok.section_body``): caption, then an
  optional ``Transcript:`` block (up to the next blank line), then photo-post text.
  Text after the transcript block is ``description``. Without a transcript block the
  photo-post text cannot be told from the caption, so everything is ``caption``.
- Reddit (``pipeline.harvest.reddit``): the title (first paragraph), the selftext
  (``post``), then ``[c ...]`` comment entries; a comment runs until the next entry.
- Reviews: ``[r<n>] ...`` entries, all ``review``. Blogs: ``post``.

``on_screen_text`` is in the vocabulary for later sources; today's TikTok on-screen
text (TTS stickers) is merged into the ``Transcript:`` block by the converter, so it
is reported as ``transcript``.
"""

from __future__ import annotations

import re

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
_TRANSCRIPT_HEADER = re.compile(r"(?:^|\n[ \t]*\n)Transcript:[ \t]*\n")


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
    header = _TRANSCRIPT_HEADER.search(body)
    if header is None:
        return "caption"
    if start < header.start():
        return "caption"
    if start < header.end():
        return "transcript"
    end = _BLANK_LINE.search(body, header.end())
    if end is None or start < end.start():
        return "transcript"
    return "description"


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


def locate_quote(*, body: str, quote: str, source_type: str, source_name: str) -> dict[str, object]:
    """The locator of ``quote`` in ``body`` (see the module docstring)."""
    start = find_quote(body or "", quote or "")
    if start is None:
        return {"found": False, "section": None}
    section, permalink = _section(body, start, source_type, source_name)
    locator: dict[str, object] = {"found": True, "section": section}
    if permalink:
        locator["comment_permalink"] = permalink
    return locator
