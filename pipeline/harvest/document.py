"""The ``DocumentRow`` value object, canonical urls and content hashes.

``canonical_url`` dispatches on the host:

- TikTok: ``https://www.tiktok.com/@<handle>/(video|photo)/<id>`` (handle lowercased),
  matching the existing ``documents`` rows.
- Instagram: ``https://www.instagram.com/(p|reel)/<shortcode>/`` (shortcode case kept,
  ``/reels/`` and ``/tv/`` folded into ``/reel/``).
- Reddit: ``https://www.reddit.com/r/<sub>/comments/<id>/`` (slug dropped).
- Anything else (blogs): lowercase scheme and host, no query string, no fragment, no
  trailing slash; path case is kept.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import urlsplit, urlunsplit

_TIKTOK = re.compile(r"/@([^/]+)/(video|photo)/(\d+)")
_INSTAGRAM = re.compile(r"/(p|reel|reels|tv)/([A-Za-z0-9_-]+)")
_REDDIT = re.compile(r"/r/([A-Za-z0-9_]+)/comments/([A-Za-z0-9]+)")


@dataclass(frozen=True)
class DocumentRow:
    """One ``documents`` row as the converters produce it (``id`` and timestamps are
    left to the database)."""

    source_type: str
    source_name: str | None
    url: str
    creator_id: int | None
    title: str | None
    body: str
    published_at: str | None
    media_kind: str | None
    raw_meta: Mapping[str, object]
    content_hash: str


def content_hash(body: str) -> str:
    """sha256 hex digest of ``body`` (UTF-8); transcripts are part of the body."""
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def make_row(
    *,
    source_type: str,
    source_name: str | None,
    url: str,
    creator_id: int | None,
    title: str | None,
    body: str,
    published_at: str | None,
    media_kind: str | None,
    raw_meta: Mapping[str, object],
) -> DocumentRow:
    """A ``DocumentRow`` with ``content_hash`` computed from ``body``."""
    return DocumentRow(
        source_type=source_type,
        source_name=source_name,
        url=url,
        creator_id=creator_id,
        title=title,
        body=body,
        published_at=published_at,
        media_kind=media_kind,
        raw_meta=raw_meta,
        content_hash=content_hash(body),
    )


def iso_from_epoch(seconds: object) -> str | None:
    """Unix seconds as an ISO 8601 UTC timestamp, or ``None`` when not a number."""
    if isinstance(seconds, bool) or not isinstance(seconds, int | float):
        return None
    return datetime.fromtimestamp(seconds, tz=UTC).isoformat()


def _host(netloc: str) -> str:
    return netloc.rsplit("@", 1)[-1].lower()


def canonical_url(url: str) -> str:
    """The canonical form of ``url`` by host (see the module docstring)."""
    parts = urlsplit(url.strip())
    host = _host(parts.netloc)
    path = parts.path
    if host == "tiktok.com" or host.endswith(".tiktok.com"):
        m = _TIKTOK.search(path)
        if m:
            return f"https://www.tiktok.com/@{m.group(1).lower()}/{m.group(2)}/{m.group(3)}"
    elif host == "instagram.com" or host.endswith(".instagram.com"):
        m = _INSTAGRAM.search(path)
        if m:
            kind = "p" if m.group(1) == "p" else "reel"
            return f"https://www.instagram.com/{kind}/{m.group(2)}/"
    elif host == "reddit.com" or host.endswith(".reddit.com"):
        m = _REDDIT.search(path)
        if m:
            return f"https://www.reddit.com/r/{m.group(1)}/comments/{m.group(2)}/"
    return urlunsplit((parts.scheme.lower(), host, path.rstrip("/"), "", ""))
