"""One scrapecreators ``tiktok/user-videos`` item as a ``documents`` row.

Body: the caption, then a ``Transcript:`` section when a transcript is given, then an
``On-screen text:`` section when the post has sticker (TTS) text (task 78), then
photo-post text (``image_post_info`` title and any per-image alt or OCR text). Posts
with ``image_post_info`` (or, when that is missing, ``aweme_type`` 150) are
``photo``, the rest ``video``. ``raw_meta`` keeps the
post id, handle, post time, engagement counts and image count; never the nickname,
user ids or (expiring, signed) CDN urls. Caption, transcript and photo text go
through ``pipeline.harvest.privacy.SocialScrubber``; then caption lines that read as a
block header are rewritten (``guard_caption``, task 183). Since task 68 (owner decision,
2026-12-02) accounts stay as written: ``text_extra`` tags ("@Salt Bread Ko", "@Per
Nilsson") and untagged ``@handles`` are not scrubbed, so ``text_extra`` offsets are no
longer read. The creator's own ``@handle`` and nickname stay too (review round 2); emails
become ``[email]`` and hidden characters are stripped. ``raw_meta`` still never
holds the nickname.

Transcripts (task 48) and on-screen text (task 78). Two sources:

- Text-to-speech (TTS) sticker text, read from the item itself by ``tts_text``:
  ``content_model.standard_biz.tts_voice_info.tts_voice_reuse_params[].text_str``.
  The 2026-12-02 probe found ``tts_voice_reuse_params`` sent as a string (``""`` when
  the video has no TTS voice), so a JSON-encoded list is read as well as a list. Since
  task 78 it goes under its own ``On-screen text:`` section, so a locator can say
  ``on_screen_text``; a TTS line already said in the given transcript (compared
  without case, punctuation or spacing, since auto-captions transcribe the TTS voice)
  is not repeated there (``on_screen_lines``). A post with sticker text and no spoken
  transcript has no ``Transcript:`` section, but ``raw_meta.has_transcript`` stays
  ``true`` (as before task 78), so re-preparing a stored sticker-only post is not a
  transcript downgrade.
- The auto-caption WebVTT. Decision (orchestrator, 2026-12-02): fetch it as text
  only, immediately after each ``tiktok/video`` call, because its signed link
  (``video.cla_info.caption_infos[].url``, else ``url_list[0]``) expires
  (``expire``, epoch seconds). ``caption_url`` picks an English track
  (``language_code``/``lang`` ``en``, ``eng-US``, ``en-GB``...; the probe saw
  ``language_code`` ``en`` with ``lang`` ``eng-US``), else the default language
  (``cla_info.original_language_info``), else the first track with a url.
  ``caption_transcript`` skips an expired link without a request and otherwise
  calls ``pipeline.harvest.webvtt.fetch_caption_text``; a failure is never fatal and
  only its reason is reported. ``add_caption_transcripts`` does this for a saved
  response (``python -m pipeline.harvest.captions``) and writes the text into the
  response's ``transcripts`` mapping that ``prepare`` already reads. The link itself
  is never stored. Video, cover and download links are never fetched, so no video
  is downloaded. Slide-image OCR stays a separate decision.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable, Mapping

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row
from pipeline.harvest.privacy import SocialScrubber
from pipeline.harvest.webvtt import CaptionText, HttpGet, default_http_get, fetch_caption_text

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


def tts_text(item: Mapping[str, object]) -> str | None:
    """Every non-blank TTS ``text_str``, one per line in order; None when there is none."""
    biz = _map(_map(item.get("content_model")).get("standard_biz"))
    params = _map(biz.get("tts_voice_info")).get("tts_voice_reuse_params")
    if isinstance(params, str):
        try:
            params = json.loads(params) if params.strip() else []
        except ValueError:
            return None
    texts = [_str(_map(p).get("text_str")) for p in params] if isinstance(params, list) else []
    joined = "\n".join(t for t in texts if t)
    return joined or None


def _tracks(item: Mapping[str, object]) -> tuple[list[Mapping[str, object]], str]:
    cla = _map(_map(item.get("video")).get("cla_info"))
    infos = cla.get("caption_infos")
    tracks = [_map(t) for t in infos] if isinstance(infos, list) else []
    original = _map(cla.get("original_language_info"))
    default = _str(original.get("language_code")) or _str(original.get("lang"))
    return tracks, default.lower()


def _track_url(track: Mapping[str, object]) -> str:
    url = _str(track.get("url"))
    urls = track.get("url_list")
    if not url and isinstance(urls, list) and urls:
        url = _str(urls[0])
    return url


def _codes(track: Mapping[str, object]) -> list[str]:
    return [_str(track.get(k)).lower() for k in ("language_code", "lang") if _str(track.get(k))]


def _is_english(code: str) -> bool:
    return re.split(r"[-_]", code, maxsplit=1)[0] in ("en", "eng")


def _caption_track(item: Mapping[str, object]) -> tuple[str, Mapping[str, object]] | None:
    tracks, default = _tracks(item)
    usable = [(url, t) for t in tracks if (url := _track_url(t))]
    for test in (_is_english, lambda code: bool(default) and code == default):
        for url, track in usable:
            if any(test(code) for code in _codes(track)):
                return url, track
    return usable[0] if usable else None


def caption_url(item: Mapping[str, object]) -> str | None:
    """The signed WebVTT url of the chosen caption track (English, else the default
    language, else the first track with a url); None without one. Never stored."""
    found = _caption_track(item)
    return found[0] if found else None


def _expire(track: Mapping[str, object]) -> float | None:
    value = track.get("expire")
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str) and value.strip().isdigit():
        return float(value)
    return None


def caption_transcript(
    item: Mapping[str, object], *, http_get: HttpGet = default_http_get, now: float
) -> CaptionText:
    """Fetch the chosen caption track as text; an expired link (``expire`` not after
    ``now``) or a missing track gives ``text=None`` with a reason and no request."""
    found = _caption_track(item)
    if found is None:
        return CaptionText(None, "no caption track")
    url, track = found
    expire = _expire(track)
    if expire is not None and expire <= now:
        return CaptionText(None, "caption link expired")
    return fetch_caption_text(url, http_get=http_get)


def _plain(text: str) -> str:
    return " ".join(re.sub(r"[^\w\s]", " ", text.lower()).split())


def merge_transcript(transcript: str | None, tts: str | None) -> str | None:
    """The given transcript, then each TTS line it does not already hold."""
    parts = [transcript.strip()] if transcript and transcript.strip() else []
    said = _plain(parts[0]) if parts else ""
    for line in (tts or "").splitlines():
        plain = _plain(line)
        if line.strip() and not (plain and plain in said):
            parts.append(line.strip())
            said = f"{said} {plain}"
    return "\n".join(parts) or None


def on_screen_lines(transcript: str | None, tts: str | None) -> str | None:
    """The TTS lines the spoken ``transcript`` does not already hold, one per line."""
    merged = merge_transcript(transcript, tts)
    if merged is None:
        return None
    spoken = transcript.strip() if transcript and transcript.strip() else ""
    rest = merged[len(spoken) :].strip() if spoken else merged
    return rest or None


_CAPTION_HEADER = re.compile(r"\s*(transcript|on-screen\s+text|comments)\s*:\s*", re.IGNORECASE)


def guard_caption(caption: str) -> str:
    """The caption with every line that reads as a block header (``Transcript:``,
    ``On-screen text:``, ``Comments:``, any case or spacing) rewritten without its
    colon, so a caption cannot open a locator block (task 183). Lines that only contain
    a header word (``Comments: open till 10pm``) are kept as written. Call it on the
    scrubbed text: NFKC can turn a fullwidth header into a real one."""
    lines = caption.split("\n")
    for i, line in enumerate(lines):
        match = _CAPTION_HEADER.fullmatch(line)
        if match:
            lines[i] = match.group(1)
    return "\n".join(lines)


def section_body(
    caption: str, transcript: str | None, extra: list[str], on_screen: str | None = None
) -> str:
    """Caption, ``Transcript:`` section, ``On-screen text:`` section, then extra text,
    separated by blank lines."""
    parts = [caption]
    if transcript and transcript.strip():
        parts.append("Transcript:\n" + transcript.strip())
    if on_screen and on_screen.strip():
        parts.append("On-screen text:\n" + on_screen.strip())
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
    desc = item.get("desc")
    scrub = SocialScrubber(handle)
    caption = guard_caption(scrub(_str(desc)))
    extra = [scrub(t) for t in _photo_text(info)] if isinstance(info, Mapping) else []
    tts = tts_text(item)
    spoken = scrub(transcript) if transcript and transcript.strip() else None
    on_screen = on_screen_lines(spoken, scrub(tts) if tts else None)
    stats = _map(item.get("statistics"))
    raw_meta: dict[str, object] = {
        "platform": "tiktok",
        "aweme_id": post_id,
        "handle": handle,
        "create_time": item.get("create_time"),
        "has_transcript": bool(spoken or on_screen),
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
        body=section_body(caption, spoken, extra, on_screen),
        published_at=iso_from_epoch(item.get("create_time")),
        media_kind=kind,
        raw_meta=raw_meta,
    )


def add_caption_transcripts(
    page: dict[str, object], *, http_get: HttpGet = default_http_get, now: float
) -> dict[str, str]:
    """Fetch captions for every post of a saved ``tiktok/video`` (or ``user-videos``)
    response that has no transcript yet, writing the text into ``page["transcripts"]``
    (``aweme_id`` -> text, which ``prepare`` reads). Returns ``aweme_id`` -> ``"ok"``
    or the reason there is no caption text; never a url."""
    items = page.get("aweme_list")
    if not isinstance(items, list):
        detail = page.get("aweme_detail")
        items = [detail] if isinstance(detail, Mapping) else []
    stored = page.get("transcripts")
    transcripts: dict[str, object] = dict(stored) if isinstance(stored, Mapping) else {}
    outcome: dict[str, str] = {}
    for item in items:
        post_id = _str(_map(item).get("aweme_id"))
        if not post_id:
            continue
        if _str(transcripts.get(post_id)) or (
            "aweme_detail" in page and _str(page.get("transcript"))
        ):
            outcome[post_id] = "already has a transcript"
            continue
        result = caption_transcript(_map(item), http_get=http_get, now=now)
        if result.text:
            transcripts[post_id] = result.text
            outcome[post_id] = "ok"
        else:
            outcome[post_id] = result.reason or "no caption text"
    if transcripts:
        page["transcripts"] = transcripts
    return outcome
