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
A ``text_extra`` mention with ``start``/``end`` caption offsets names the text the
tag was rendered as. Offsets are read as UTF-16 code units (as TikTok sends them) and
as code points; a reading counts when it starts with ``@``, and every reading except
a UTF-16 one that is the only hit must also not end in whitespace or cut inside a word
(its last character and the next one both word characters). When both count
and differ, both names are used. Offsets that land on ``@`` under neither reading are
read with each blank line counted as one unit (the convention of the misaligned live
posts), then matched by nearby text: an ``@`` within ``TAG_WINDOW`` UTF-16 units of
``start`` followed by the tag's ``unique_id`` (ignoring case, spaces and
punctuation) or else the display name (the span's length, starting on a word and not
cutting inside one); with
no such text the tag is skipped. The name found is dropped whole after ``@`` ("@Sam
Rivera", "@Salt Bread NYC" -> "@[user]") in the caption, transcript and photo text,
together with any of its words right after an ``@[user]``. Since task 66 a tag that
``kept_identifiers`` does not keep is a person's: each word of its display name
(stopwords and ``SHORT_WORDS`` excluded) is also scrubbed in any case everywhere,
even on a 📍 line. A venue survives only as a kept tag.

A one-word name found by the offsets that is the start of a longer handle at the tag's
own position ("@pebblehaus" in "@pebblehaus.nyc", task 64) is widened to that whole
handle, crossing one ``.`` or ``_`` per segment, so the handle is kept or scrubbed
whole. ``kept_identifiers`` decides per tag: a ``unique_id`` or one-word name that is a
``keep_names`` cafe handle, or a multi-word name that is a cafe name, is kept on its
own; the tag's other names are then scrubbed as a person's (by their parts too).
Kept names stay whole, except that a person's word inside one becomes ``[name]``.
Private-use characters are stripped after the names are read from the offsets.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import TypeGuard

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row
from pipeline.harvest.privacy import HANDLE_END, SocialScrubber, kept_identifiers

_ALT_KEYS = ("alt_text", "accessibility_caption", "ocr_text")
_STATS = ("digg_count", "comment_count", "share_count", "play_count", "collect_count")
TITLE_CHARS = 200
PHOTO_AWEME_TYPE = 150
_TAG_KEYS = ("unique_id", "user_unique_id", "userUniqueId")
_AT = ("@", "\uff20")
TAG_WINDOW = 2
# Short function words of a tagged display name that survive in prose ("Tess of
# Elmhurst" leaves "a cup of tea" alone, task 66). Words that are also common name
# parts ("An", "Do", "So") are left out, so they are still scrubbed. TikTok only:
# Instagram and review name parts keep their own rules.
SHORT_WORDS = frozenset(
    {
        "of", "at", "on", "in", "to", "by", "or", "as", "is", "it", "my", "our", "your",
        "its", "not", "but", "are", "was", "from", "into", "via", "per",
    }
)  # fmt: skip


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


def _word_char(char: str) -> bool:
    return char.isalnum() or char == "_"


def _bounded(span: str, after: str) -> bool:
    """Whether ``span`` ends where a name can end: false when it ends in whitespace
    (a too-long span such as "@abc Kiko " before "Hudson") or cuts inside a word (its
    last character and ``after``, the text right after it, are both word characters).
    A name that ends in an emoji or punctuation ("@Jess Lee 🌸", "@Jess Lee.") counts."""
    if not span or span[-1].isspace():
        return False
    return not (_word_char(span[-1]) and after and _word_char(after[0]))


def _utf16_after(desc: str, end: int) -> str:
    """The character starting at UTF-16 index ``end`` ("" at the end or mid-pair)."""
    units = desc.encode("utf-16-le")
    return units[2 * end : 2 * end + 4].decode("utf-16-le", errors="ignore")[:1]


def _tag_spans(desc: str, start: int, end: int) -> list[str]:
    """The texts a ``text_extra`` tag may point at: TikTok sends UTF-16 code unit
    offsets, and some posts carry code points. A reading counts when it starts with
    ``@``; a UTF-16 reading that is the only one starting with ``@`` is taken as is.
    Otherwise each reading must also pass ``_bounded`` (so a code-point reading that
    lands on a later ``@`` cannot swallow the words after it), and when both count and
    differ, both names are used. A UTF-16 reading that ends in whitespace next to a
    failing code-point reading is left to ``_tag_names``' last resort."""
    utf16 = _utf16_span(desc, start, end)
    if utf16 is None or not utf16.startswith(_AT):
        utf16 = None
    points = desc[start:end] if 0 <= start < end <= len(desc) else ""
    if not points.startswith(_AT) or points == utf16:
        points = ""
    if utf16 is not None and not points:
        return [utf16]
    spans: list[str] = []
    if utf16 is not None and _bounded(utf16, _utf16_after(desc, end)):
        spans.append(utf16)
    if points and _bounded(points, desc[end : end + 1]):
        spans.append(points)
    return spans


def _blank_line_span(desc: str, start: int, end: int) -> str | None:
    """The span read as UTF-16 units of the caption with each blank line (two
    newlines) counted as one unit, as some live posts send them; None unless it starts
    with ``@`` and passes ``_bounded``."""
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
    if span is None or not span.startswith(_AT):
        return None
    return span if _bounded(span, _utf16_after(desc, original[end])) else None


def _trailing_space_name(desc: str, start: int, end: int) -> list[str]:
    """Last resort for a tag no other reading found: the UTF-16 reading trimmed, when
    it starts with ``@`` and ends in whitespace ("@Bo Li " next to a code-point reading
    "@Kiko C"). A reading that cuts inside a word is never taken."""
    span = _utf16_span(desc, start, end)
    if not span or not span.startswith(_AT) or not span[-1].isspace():
        return []
    return [span[1:].strip()]


def _squash(text: str) -> str:
    """Lowercase letters and digits only ("Loafly App |" -> "loaflyapp")."""
    return "".join(c for c in text.lower() if c.isalnum())


def _shown_name(desc: str, at: int, length: int) -> str | None:
    """The ``length - 1`` units after the ``@`` at UTF-16 index ``at``, when they start
    with a word character and pass ``_bounded``."""
    name = _utf16_span(desc, at + 1, at + length)
    if not name or not _word_char(name[0]):
        return None
    return name if _bounded(name, _utf16_after(desc, at + length)) else None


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
    tag's ``unique_id`` or, failing that, the display name (the span's length); the
    ``unique_id`` goes first so a too-long ``end`` cannot swallow the next word. None
    when none matches, so the tag is skipped."""
    units = desc.encode("utf-16-le")
    count = len(units) // 2
    for delta in sorted(range(-TAG_WINDOW, TAG_WINDOW + 1), key=lambda d: (abs(d), d)):
        at = start + delta
        if not 0 <= at < count or _utf16_span(desc, at, at + 1) not in _AT:
            continue
        tail = _utf16_span(desc, at + 1, count) or ""
        name = _unique_id_name(tail, unique_ids) or _shown_name(desc, at, end - start)
        if name:
            return name
    return None


def _code_point_index(desc: str, utf16: int) -> int:
    """The code point index of UTF-16 index ``utf16`` (the end when past it)."""
    pos = 0
    for i, char in enumerate(desc):
        if pos >= utf16:
            return i
        pos += len(char.encode("utf-16-le")) // 2
    return len(desc)


def _whole_handle(desc: str, name: str, anchors: Iterable[int]) -> str:
    """``name`` widened to the whole handle it starts at one of ``anchors`` (code point
    indexes of the tag's ``@``, within ``TAG_WINDOW``): "pebblehaus" -> "pebblehaus.nyc"
    for "@pebblehaus.nyc". Each added segment is one ``.`` or ``_`` then letters or
    digits, so "@cafe...amazing" is not widened. ``name`` itself when it is not one word
    or no such handle starts there."""
    if not name or any(c.isspace() for c in name):
        return name
    pattern = rf"(?<![\w.@])[@\uff20]{re.escape(name)}((?:[._][^\W_]+)+){HANDLE_END}"
    near = list(anchors)
    for match in re.finditer(pattern, desc, re.IGNORECASE):
        if any(abs(match.start() - a) <= TAG_WINDOW for a in near):
            return name + match.group(1)
    return name


def _tag_names(desc: str, tags: list[object], own: str) -> list[str]:
    """Display names that ``text_extra`` offsets point at (``@Sam Rivera`` -> ``Sam
    Rivera``), matching misaligned offsets by nearby text, skipping the creator's own
    handle and tags with no matching text."""
    return [n for _, names in _tag_groups(desc, tags, own) for n in names]


def _tag_groups(
    desc: str, tags: list[object], own: str
) -> list[tuple[Mapping[str, object], list[str]]]:
    """Each ``text_extra`` tag with the names ``_tag_names`` finds for it."""
    groups: list[tuple[Mapping[str, object], list[str]]] = []
    for tag in tags:
        start, end = _map(tag).get("start"), _map(tag).get("end")
        if not (_offset(start) and _offset(end)) or start >= end:
            groups.append((_map(tag), []))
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
        if not found:
            found = _trailing_space_name(desc, start, end)
        anchors = (start, _code_point_index(desc, start))
        found = [_whole_handle(desc, n, anchors) for n in found if n]
        groups.append((_map(tag), [n for n in found if normalize_handle(n) != own]))
    return groups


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
    keep ("meet @ devocion") and that keep a tag named like one (task 64); other tagged
    names and handles are scrubbed."""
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
    keep = frozenset(keep_names)
    handles: list[str] = []
    people: list[str] = []
    kept_handles: list[str] = []
    kept_names: list[str] = []
    for tag, names in _tag_groups(desc if isinstance(desc, str) else "", tags, handle):
        ids = [_str(tag.get(key)) for key in _TAG_KEYS]
        one_word = [n for n in names if not any(c.isspace() for c in n)]
        multi = [n for n in names if n not in one_word]
        kh, kn = kept_identifiers([*ids, *one_word], multi, keep, tag)
        kept_handles.extend(kh)
        kept_names.extend(kn)
        handles.extend(i for i in ids if i and i not in kh)
        # Task 66: every name not kept is a person's, scrubbed by its parts.
        people.extend(n for n in names if n not in kh and n not in kn)
    scrub = SocialScrubber(
        handle,
        [_str(author.get("nickname"))],
        handles,
        tag_person_names=people,
        short_words=SHORT_WORDS,
        keep_names=keep,
        kept_handles=kept_handles,
        kept_names=kept_names,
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
