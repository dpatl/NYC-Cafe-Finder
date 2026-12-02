"""One scrapecreators ``tiktok/user-videos`` item as a ``documents`` row.

Body: the caption, then a ``Transcript:`` section when a transcript is given, then
photo-post text (``image_post_info`` title and any per-image alt or OCR text). Posts
with ``image_post_info`` (or, when that is missing, ``aweme_type`` 150) are
``photo``, the rest ``video``. ``raw_meta`` keeps the
post id, handle, post time, engagement counts and image count; never the nickname,
user ids or (expiring, signed) CDN urls. Caption, transcript and photo text go
through ``pipeline.harvest.privacy.SocialScrubber``. Since task 68 (owner decision,
2026-12-02) accounts stay as written: ``text_extra`` tags ("@Salt Bread Ko", "@Per
Nilsson") and untagged ``@handles`` are not scrubbed, so ``text_extra`` offsets are no
longer read. The creator's own ``@handle`` is kept, the creator's nickname becomes
``[name]``, emails become ``[email]`` and hidden characters are stripped.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row
from pipeline.harvest.privacy import SocialScrubber

_ALT_KEYS = ("alt_text", "accessibility_caption", "ocr_text")
_STATS = ("digg_count", "comment_count", "share_count", "play_count", "collect_count")
TITLE_CHARS = 200
PHOTO_AWEME_TYPE = 150


def _str(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _map(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def normalize_handle(handle: str) -> str:
    """Lowercase, without a leading ``@``."""
    return handle.strip().lstrip("@").lower()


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
    """One ``documents`` row for a TikTok post; ``creator_ids`` maps lowercase handles.
    ``keep_names`` (known cafe names) is accepted for the ``prepare`` interface but no
    longer changes the text: since task 68 no account is hidden."""
    post_id = _str(item.get("aweme_id"))
    handle = normalize_handle(_str(_map(item.get("author")).get("unique_id")))
    if not post_id or not handle:
        raise ValueError("tiktok item without aweme_id or author.unique_id")
    info = item.get("image_post_info")
    is_photo = isinstance(info, Mapping) or item.get("aweme_type") == PHOTO_AWEME_TYPE
    kind = "photo" if is_photo else "video"
    author = _map(item.get("author"))
    desc = item.get("desc")
    scrub = SocialScrubber(handle, [_str(author.get("nickname"))])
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
