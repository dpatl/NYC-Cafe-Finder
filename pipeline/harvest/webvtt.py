"""TikTok auto-caption WebVTT files as plain text (task 48).

Decision (task 48, orchestrator, 2026-12-02): fetch the auto-caption WebVTT, as text
only, right after each scrapecreators ``tiktok/video`` call. Reasons:

- ``tiktok/video`` returns no transcript, but most talking videos carry an
  auto-generated caption track (``video.cla_info.caption_infos[]``) whose WebVTT file
  is the speech as text: the best signal for cafe details said aloud (outlets, wifi,
  noise) and free, with no model to run and nothing to download but a few KB of text.
- The links are signed and expire (``expire``, epoch seconds; about 30 days after the
  call in the 2026-12-02 probe), so they are fetched at harvest time and never
  stored. Neither the link nor its signature reaches ``documents`` or a log line:
  failure reasons name only an HTTP status or an exception type.
- Only the caption file is ever requested. Video, cover and download links are never
  read, a url whose path ends in a video extension is refused before any request,
  and the default fetcher stops after the first bytes when the body does not start
  with ``WEBVTT``, so no media is downloaded or kept.
- A failed fetch (expired link, 403, timeout, an XML error page, empty captions) is
  never fatal: it gives ``text=None`` with a reason and the post is still harvested
  from its caption and any text-to-speech text.

``vtt_to_text`` drops the header, ``NOTE``/``STYLE``/``REGION`` blocks, cue ids,
timings and settings, strips tags (``<c>``, ``<v Name>``, inline timestamps), decodes
entities, and drops a line repeated from the cue just before (rolling captions); a
phrase said again later is kept. ``http_get(url, headers, timeout) -> (status, body)``
is injected so tests stay offline.
"""

from __future__ import annotations

import html
import re
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from urllib.parse import urlsplit

HttpGet = Callable[[str, Mapping[str, str], float], tuple[int, bytes]]

TIMEOUT_SECONDS = 20.0
MAX_BYTES = 1_000_000
USER_AGENT = "nyc-cafe-finder"
VIDEO_EXTENSIONS = (".mp4", ".mov", ".webm", ".m4v", ".mkv", ".avi", ".m3u8", ".ts", ".flv")
_SKIPPED_BLOCKS = ("NOTE", "STYLE", "REGION")
_TAG = re.compile(r"<[^>]*>")
_SIGNATURE = b"WEBVTT"


@dataclass(frozen=True)
class CaptionText:
    """Caption text, or None with the reason it is missing (never the url)."""

    text: str | None
    reason: str | None


def _is_header(line: str) -> bool:
    return line == "WEBVTT" or line.startswith(("WEBVTT ", "WEBVTT\t"))


def _skipped(block: list[str]) -> bool:
    first = block[0]
    return any(first == key or first.startswith((key + " ", key + "\t")) for key in _SKIPPED_BLOCKS)


def _cue_lines(block: list[str]) -> list[str]:
    timing = next((i for i, line in enumerate(block) if "-->" in line), None)
    if timing is None:
        return []
    lines = []
    for raw in block[timing + 1 :]:
        line = " ".join(html.unescape(_TAG.sub(" ", raw)).split())
        if line:
            lines.append(line)
    return lines


def vtt_to_text(text: str) -> str:
    """Plain spoken text of a WebVTT file, one line per caption line; ``""`` when the
    file is empty, says nothing, or is not WebVTT (an expired link's error page)."""
    lines = text.lstrip("﻿").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    if not lines or not _is_header(lines[0].strip()):
        return ""
    blocks: list[list[str]] = []
    current: list[str] = []
    for line in lines:
        if line.strip():
            current.append(line.strip())
        elif current:
            blocks.append(current)
            current = []
    if current:
        blocks.append(current)
    out: list[str] = []
    previous: list[str] = []
    for block in blocks[1:]:
        if _skipped(block):
            continue
        cue = _cue_lines(block)
        out.extend(line for line in cue if line not in previous)
        previous = cue
    return "\n".join(out)


def _is_video_url(url: str) -> bool:
    try:
        path = urlsplit(url).path.lower()
    except ValueError:
        return True
    return path.endswith(VIDEO_EXTENSIONS)


def default_http_get(url: str, headers: Mapping[str, str], timeout: float) -> tuple[int, bytes]:
    """GET with ``urllib``; an ``HTTPError`` becomes its status. Reads the first bytes
    and stops there unless they start a WebVTT file, so a media body is never
    downloaded; a caption file is read up to ``MAX_BYTES``."""
    request = urllib.request.Request(url, headers=dict(headers), method="GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status = int(response.status)
            head = response.read(len(_SIGNATURE) + 3)
            if not head.lstrip(b"\xef\xbb\xbf").startswith(_SIGNATURE):
                return status, head
            return status, head + response.read(MAX_BYTES)
    except urllib.error.HTTPError as error:
        return int(error.code), b""


def fetch_caption_text(url: str, *, http_get: HttpGet = default_http_get) -> CaptionText:
    """Fetch one caption file and return its text; never raises for a bad url, an HTTP
    error, a request exception or a body that is not WebVTT."""
    if not url.lower().startswith(("https://", "http://")):
        return CaptionText(None, "not an http(s) caption url")
    if _is_video_url(url):
        return CaptionText(None, "refused: a video file url, not a caption")
    try:
        status, body = http_get(url, {"User-Agent": USER_AGENT}, TIMEOUT_SECONDS)
    except Exception as error:  # any request failure is recorded, never fatal
        return CaptionText(None, f"request failed: {type(error).__name__}")
    if status != 200:
        return CaptionText(None, f"http {status}")
    if b"\x00" in body:
        return CaptionText(None, "not webvtt: binary body")
    decoded = body.decode("utf-8", errors="replace")
    if not _is_header(decoded.lstrip("﻿").split("\n", 1)[0].strip()):
        return CaptionText(None, "not webvtt: expired link or error page")
    spoken = vtt_to_text(decoded)
    if not spoken.strip():
        return CaptionText(None, "captions hold no text")
    return CaptionText(spoken, None)
