"""One Monid TikTok bundle (task 182) as a ``documents`` row.

``pipeline.harvest.monid`` writes one raw file per video in this shape, and
``prepare --kind tiktok`` reads it::

    {"monid": {"video_id": "<id>",
               "video": <the /free/tiktok/search or /free/tiktok/video run>,
               "transcript": <the /free/tiktok/transcript run> | null,
               "comments": <the /free/tiktok/comments run> | null}}

The video item is found in the video run's ``output.videos[]`` (search), ``output.video``
or ``output`` itself (``/free/tiktok/video`` returns the item as ``output``; live probe
2026-12-17). ``parse_bundle`` raises ``ValueError`` when ``video_id`` is missing or not in
the run, so ``prepare`` exits 1.

Body (``from_monid``): the caption (the video ``text``), then a ``Transcript:`` block
(the transcript ``segments``' text, one segment per line, or the run's ``text`` when no
segment has any; the live ``text`` is the segments joined, so never both), then a
``Comments:`` block, one kept comment per line. Every part goes through the shared
social scrubbing (``SocialScrubber``: hidden characters stripped, NFKC, emails as
``[email]``) and ``scrub_evidence`` (a link's signature and secret parameters removed).
Transcript lines and comments have their whitespace runs folded to one space, so no
segment or comment can hold a blank line or a block header of its own, and
``locate_quote`` (``comment`` after the ``Comments:`` header) reads them right.
Caption lines that read as a block header are rewritten after scrubbing
(``pipeline.harvest.tiktok.guard_caption``, task 183), so a caption cannot open a block.
Comments: blank or non-text ones are dropped, a repeated id is kept once, at most
``MAX_COMMENTS`` are kept (the most liked; ties and output keep Monid's order). The
author is not shown (task 182 allows it, but it adds nothing to a quote).

``raw_meta``: ``platform``, ``aweme_id``, ``handle``, ``posted_at``, ``has_transcript``
(bool, for the downgrade guard), ``statistics`` (int counts), ``duration_ms`` when known
and ``comments`` (``{"id", "likes"}`` per kept comment in body order). Never the display
name, ``thumbnailUrl``, hashtags or any url.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime

from pipeline.harvest.document import DocumentRow, canonical_url, make_row
from pipeline.harvest.privacy import SocialScrubber
from pipeline.harvest.tiktok import TITLE_CHARS, guard_caption, normalize_handle
from pipeline.provenance.scrub import scrub_evidence

MAX_COMMENTS = 20
_STATS = ("likes", "comments", "shares", "views")
_SPACE = re.compile(r"\s+")


@dataclass(frozen=True)
class MonidBundle:
    """A parsed bundle: the video item and the three runs (None when absent)."""

    video_id: str
    item: Mapping[str, object]
    video_run: Mapping[str, object]
    transcript_run: Mapping[str, object] | None
    comments_run: Mapping[str, object] | None


def _map(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def _str(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _id(value: object) -> str:
    if isinstance(value, bool):
        return ""
    if isinstance(value, int):
        return str(value)
    return _str(value)


def video_items(run: Mapping[str, object]) -> list[Mapping[str, object]]:
    """The video items a run holds: ``output.videos[]``, ``output.video`` or ``output``."""
    output = _map(run.get("output"))
    videos = output.get("videos")
    if isinstance(videos, list):
        return [v for v in videos if isinstance(v, Mapping)]
    single = output.get("video")
    if isinstance(single, Mapping):
        return [single]
    return [output] if _id(output.get("id")) else []


def parse_bundle(page: Mapping[str, object]) -> MonidBundle:
    """The bundle under ``page["monid"]``; ``ValueError`` when it is not usable."""
    block = page.get("monid")
    if not isinstance(block, Mapping):
        raise ValueError("monid: expected a JSON object")
    video_id = _id(block.get("video_id"))
    if not video_id:
        raise ValueError("monid: no video_id")
    run = block.get("video")
    if not isinstance(run, Mapping):
        raise ValueError(f"monid {video_id}: no video run")
    item = next((v for v in video_items(run) if _id(v.get("id")) == video_id), None)
    if item is None:
        raise ValueError(f"monid {video_id}: video not in its video run")
    transcript, comments = block.get("transcript"), block.get("comments")
    return MonidBundle(
        video_id=video_id,
        item=item,
        video_run=run,
        transcript_run=transcript if isinstance(transcript, Mapping) else None,
        comments_run=comments if isinstance(comments, Mapping) else None,
    )


def _clean(scrub: SocialScrubber, text: str) -> str:
    cleaned = scrub_evidence(scrub(text))
    return cleaned.strip() if isinstance(cleaned, str) else ""


def _one_line(scrub: SocialScrubber, text: object) -> str:
    if not isinstance(text, str):
        return ""
    return _SPACE.sub(" ", _clean(scrub, text)).strip()


def transcript_text(run: Mapping[str, object] | None, scrub: SocialScrubber) -> str | None:
    """The spoken words: one line per non-blank segment, else the run's ``text``."""
    output = _map((run or {}).get("output"))
    segments = output.get("segments")
    lines = [
        line
        for seg in (segments if isinstance(segments, list) else [])
        if (line := _one_line(scrub, _map(seg).get("text")))
    ]
    if not lines:
        whole = _one_line(scrub, output.get("text"))
        lines = [whole] if whole else []
    return "\n".join(lines) or None


def _likes(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def kept_comments(
    run: Mapping[str, object] | None, scrub: SocialScrubber
) -> list[tuple[str | None, int | None, str]]:
    """``(id, likes, text)`` per kept comment, in Monid's order (see the module docstring)."""
    raw = _map((run or {}).get("output")).get("comments")
    found: list[tuple[str | None, int | None, str]] = []
    seen: set[str] = set()
    for entry in raw if isinstance(raw, list) else []:
        if not isinstance(entry, Mapping):
            continue
        text = _one_line(scrub, entry.get("text"))
        if not text:
            continue
        cid = _id(entry.get("id")) or None
        if cid is not None:
            if cid in seen:
                continue
            seen.add(cid)
        found.append((cid, _likes(entry.get("likes")), text))
    ranked = sorted(range(len(found)), key=lambda i: -(found[i][1] or 0))
    keep = set(ranked[:MAX_COMMENTS])
    return [c for i, c in enumerate(found) if i in keep]


def _posted_at(value: object) -> str | None:
    text = _str(value)
    if not text:
        return None
    try:
        datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return text


def monid_body(caption: str, transcript: str | None, comments: Sequence[str]) -> str:
    """Caption, ``Transcript:`` block, ``Comments:`` block, separated by blank lines."""
    parts = [caption]
    if transcript:
        parts.append("Transcript:\n" + transcript)
    if comments:
        parts.append("Comments:\n" + "\n".join(comments))
    return "\n\n".join(p for p in parts if p)


def from_monid(bundle: MonidBundle, creator_ids: Mapping[str, int]) -> DocumentRow:
    """One ``documents`` row for a Monid bundle; ``creator_ids`` maps lowercase handles."""
    item = bundle.item
    handle = normalize_handle(_str(_map(item.get("author")).get("handle")))
    if not handle:
        raise ValueError(f"monid {bundle.video_id}: video without author.handle")
    scrub = SocialScrubber(handle)
    caption = guard_caption(_clean(scrub, _str(item.get("text"))))
    spoken = transcript_text(bundle.transcript_run, scrub)
    comments = kept_comments(bundle.comments_run, scrub)
    raw_meta: dict[str, object] = {
        "platform": "tiktok",
        "aweme_id": bundle.video_id,
        "handle": handle,
        "posted_at": _posted_at(item.get("postedAt")),
        "has_transcript": spoken is not None,
        "statistics": {
            k: item[k]
            for k in _STATS
            if isinstance(item.get(k), int) and not isinstance(item.get(k), bool)
        },
        "comments": [{"id": cid, "likes": likes} for cid, likes, _ in comments],
    }
    seconds = item.get("durationSeconds")
    if isinstance(seconds, int | float) and not isinstance(seconds, bool) and seconds > 0:
        raw_meta["duration_ms"] = int(seconds * 1000)
    return make_row(
        source_type="video",
        source_name="tiktok",
        url=canonical_url(f"https://www.tiktok.com/@{handle}/video/{bundle.video_id}"),
        creator_id=creator_ids.get(handle),
        title=caption[:TITLE_CHARS] or None,
        body=monid_body(caption, spoken, [text for _, _, text in comments]),
        published_at=_posted_at(item.get("postedAt")),
        media_kind="video",
        raw_meta=raw_meta,
    )
