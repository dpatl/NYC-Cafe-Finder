"""One scrapecreators ``tiktok/user-videos`` item as a ``documents`` row.

Body: the caption, then a ``Transcript:`` section when a transcript is given, then
photo-post text (``image_post_info`` title and any per-image alt or OCR text). Posts
with ``image_post_info`` (or, when that is missing, ``aweme_type`` 150) are
``photo``, the rest ``video``. ``raw_meta`` keeps the
post id, handle, post time, engagement counts and image count; never the nickname,
user ids or (expiring, signed) CDN urls. Caption, transcript and photo text go
through ``pipeline.harvest.privacy.SocialScrubber``: the creator's own ``@handle``
is kept, every other ``@handle`` becomes ``@[user]``, tagged handles
(``text_extra``) written bare become ``[user]`` and the nickname becomes ``[name]``.
A ``text_extra`` mention with ``start``/``end`` caption offsets (UTF-16 code units,
as TikTok sends them, and code points; both names are used when both readings start
with ``@`` and differ) names the text the tag was rendered as. Offsets that land on
``@`` under neither reading are matched by nearby text: an ``@`` within
``TAG_WINDOW`` UTF-16 units of ``start`` followed by the display name (the span's
length, on word boundaries) or the tag's ``unique_id`` (ignoring case, spaces and
punctuation); with no such text the tag is skipped. Before that window search, the
offsets are also read with each blank line counted as one unit (the convention of the
misaligned live posts). The name found is dropped whole after ``@`` ("@Sam Rivera",
"@Salt Bread NYC" -> "@[user]") in the caption, transcript and photo text, together
with any of its words right after an ``@[user]``. It is not scrubbed by its parts
elsewhere, since creators often tag the venue they show.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import TypeGuard

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row
from pipeline.harvest.privacy import SocialScrubber

_ALT_KEYS = ("alt_text", "accessibility_caption", "ocr_text")
_STATS = ("digg_count", "comment_count", "share_count", "play_count", "collect_count")
TITLE_CHARS = 200
PHOTO_AWEME_TYPE = 150
_TAG_KEYS = ("unique_id", "user_unique_id", "userUniqueId")
_AT = ("@", "\uff20")
TAG_WINDOW = 2


def _str(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _map(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def normalize_handle(handle: str) -> str:
    """Lowercase, without a leading ``@``."""
    return handle.strip().lstrip("@").lower()


def _offset(value: object) -> TypeGuard[int]:
    return isinstance(value, int) and not isinstance(value, bool)


def _utf16_span(desc: str, start: int, end: int) -> str | None:
    """``desc[start:end]`` in UTF-16 code units, or None when out of range, reversed or
    splitting a surrogate pair."""
    units = desc.encode("utf-16-le")
    if not 0 <= start < end <= len(units) // 2:
        return None
    try:
        return units[2 * start : 2 * end].decode("utf-16-le")
    except UnicodeDecodeError:
        return None


def _tag_spans(desc: str, start: int, end: int) -> list[str]:
    """The texts a ``text_extra`` tag may point at: TikTok sends UTF-16 code unit
    offsets, and some posts carry code points; every reading that starts with ``@`` is
    kept, so when both do and differ (another ``@`` sits earlier) both names are used."""
    spans: list[str] = []
    utf16 = _utf16_span(desc, start, end)
    if utf16 is not None and utf16.startswith(_AT):
        spans.append(utf16)
    points = desc[start:end] if 0 <= start < end <= len(desc) else ""
    if points.startswith(_AT) and points not in spans:
        spans.append(points)
    return spans


def _blank_line_span(desc: str, start: int, end: int) -> str | None:
    """The span read as UTF-16 units of the caption with each blank line (two
    newlines) counted as one unit, as some live posts send them; None unless it starts
    with ``@``."""
    if "\n\n" not in desc:
        return None
    original: list[int] = []  # original UTF-16 index of each blank-line unit
    pos = i = 0
    while i < len(desc):
        if desc.startswith("\n\n", i):
            original.append(pos)
            pos, i = pos + 2, i + 2
            continue
        width = len(desc[i].encode("utf-16-le")) // 2
        original.extend(range(pos, pos + width))
        pos, i = pos + width, i + 1
    original.append(pos)
    if not 0 <= start < end < len(original):
        return None
    span = _utf16_span(desc, original[start], original[end])
    return span if span is not None and span.startswith(_AT) else None


def _squash(text: str) -> str:
    """Lowercase letters and digits only ("Loafly App |" -> "loaflyapp")."""
    return "".join(c for c in text.lower() if c.isalnum())


def _word_char(char: str) -> bool:
    return char.isalnum() or char == "_"


def _shown_name(desc: str, at: int, length: int) -> str | None:
    """The ``length - 1`` units after the ``@`` at UTF-16 index ``at``, when they start
    and end on a word boundary."""
    name = _utf16_span(desc, at + 1, at + length)
    if not name or not (_word_char(name[0]) and _word_char(name[-1])):
        return None
    after = _utf16_span(desc, at + length, at + length + 1) or ""
    return None if after and _word_char(after) else name


def _unique_id_name(tail: str, unique_ids: list[str]) -> str | None:
    """The shortest start of ``tail`` that equals a tagged ``unique_id`` ignoring case,
    spaces and punctuation, ending on a word boundary."""
    if not tail or not _word_char(tail[0]):
        return None
    for uid in unique_ids:
        squashed = ""
        for i, char in enumerate(tail):
            squashed += _squash(char)
            if not uid.startswith(squashed):
                break
            if squashed == uid and not (i + 1 < len(tail) and _word_char(tail[i + 1])):
                return tail[: i + 1].strip()
    return None


def _nearby_name(desc: str, start: int, end: int, unique_ids: list[str]) -> str | None:
    """For offsets that land on ``@`` under neither reading: the name after an ``@``
    within ``TAG_WINDOW`` UTF-16 units of ``start`` (nearest first) whose text is the
    display name (the span's length) or the tag's ``unique_id``; None when none
    matches, so the tag is skipped."""
    units = desc.encode("utf-16-le")
    count = len(units) // 2
    for delta in sorted(range(-TAG_WINDOW, TAG_WINDOW + 1), key=lambda d: (abs(d), d)):
        at = start + delta
        if not 0 <= at < count or _utf16_span(desc, at, at + 1) not in _AT:
            continue
        tail = _utf16_span(desc, at + 1, count) or ""
        name = _shown_name(desc, at, end - start) or _unique_id_name(tail, unique_ids)
        if name:
            return name
    return None


def _tag_names(desc: str, tags: list[object], own: str) -> list[str]:
    """Display names that ``text_extra`` offsets point at (``@Sam Rivera`` -> ``Sam
    Rivera``), matching misaligned offsets by nearby text, skipping the creator's own
    handle and tags with no matching text."""
    names: list[str] = []
    for tag in tags:
        start, end = _map(tag).get("start"), _map(tag).get("end")
        if not (_offset(start) and _offset(end)) or start >= end:
            continue
        spans = _tag_spans(desc, start, end)
        if not spans:
            blank_line = _blank_line_span(desc, start, end)
            spans = [blank_line] if blank_line else []
        found = [span[1:].strip() for span in spans]
        if not found:
            ids = [_squash(_str(_map(tag).get(key))) for key in _TAG_KEYS]
            nearby = _nearby_name(desc, start, end, [i for i in ids if i])
            found = [nearby] if nearby else []
        names.extend(n for n in found if n and normalize_handle(n) != own)
    return names


def _photo_text(info: Mapping[str, object]) -> list[str]:
    texts = [_str(info.get("title"))]
    images = info.get("images")
    for image in images if isinstance(images, list) else []:
        for key in _ALT_KEYS:
            texts.append(_str(_map(image).get(key)))
    return [t for t in texts if t]


def section_body(caption: str, transcript: str | None, extra: list[str]) -> str:
    """Caption, ``Transcript:`` section, then extra text, separated by blank lines."""
    parts = [caption]
    if transcript and transcript.strip():
        parts.append("Transcript:\n" + transcript.strip())
    parts.extend(extra)
    return "\n\n".join(p for p in parts if p)


def from_tiktok(
    item: Mapping[str, object],
    transcript: str | None,
    creator_ids: Mapping[str, int],
    keep_names: Iterable[str] = (),
) -> DocumentRow:
    """One ``documents`` row for a TikTok post; ``creator_ids`` maps lowercase handles
    and ``keep_names`` are known cafe names that the "@ name" and account-name rules
    keep ("meet @ devocion"); tagged names and handles are scrubbed whatever they are."""
    post_id = _str(item.get("aweme_id"))
    handle = normalize_handle(_str(_map(item.get("author")).get("unique_id")))
    if not post_id or not handle:
        raise ValueError("tiktok item without aweme_id or author.unique_id")
    info = item.get("image_post_info")
    is_photo = isinstance(info, Mapping) or item.get("aweme_type") == PHOTO_AWEME_TYPE
    kind = "photo" if is_photo else "video"
    author = _map(item.get("author"))
    extra_tags = item.get("text_extra")
    tags: list[object] = extra_tags if isinstance(extra_tags, list) else []
    desc = item.get("desc")
    scrub = SocialScrubber(
        handle,
        [_str(author.get("nickname"))],
        [_str(_map(t).get(key)) for t in tags for key in _TAG_KEYS],
        tag_display_names=_tag_names(desc if isinstance(desc, str) else "", tags, handle),
        keep_names=keep_names,
    )
    caption = scrub(_str(desc))
    extra = [scrub(t) for t in _photo_text(info)] if isinstance(info, Mapping) else []
    transcript = scrub(transcript) if transcript else transcript
    stats = _map(item.get("statistics"))
    raw_meta: dict[str, object] = {
        "platform": "tiktok",
        "aweme_id": post_id,
        "handle": handle,
        "create_time": item.get("create_time"),
        "has_transcript": bool(transcript and transcript.strip()),
        "statistics": {k: stats[k] for k in _STATS if isinstance(stats.get(k), int)},
    }
    if isinstance(info, Mapping):
        images = info.get("images")
        raw_meta["image_count"] = len(images) if isinstance(images, list) else 0
    duration = _map(item.get("video")).get("duration")
    if isinstance(duration, int) and duration > 0:
        raw_meta["duration_ms"] = duration
    return make_row(
        source_type="video",
        source_name="tiktok",
        url=canonical_url(f"https://www.tiktok.com/@{handle}/{kind}/{post_id}"),
        creator_id=creator_ids.get(handle),
        title=caption[:TITLE_CHARS] or None,
        body=section_body(caption, transcript, extra),
        published_at=iso_from_epoch(item.get("create_time")),
        media_kind=kind,
        raw_meta=raw_meta,
    )
