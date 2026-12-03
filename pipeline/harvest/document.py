"""The ``DocumentRow`` value object, canonical urls and content hashes.

``canonical_url`` dispatches on the host:

- TikTok: ``https://www.tiktok.com/@<handle>/(video|photo)/<id>`` (handle lowercased),
  matching the existing ``documents`` rows.
- Instagram: ``https://www.instagram.com/(p|reel)/<shortcode>/`` (shortcode case kept,
  ``/reels/`` and ``/tv/`` folded into ``/reel/``).
- Reddit: ``https://www.reddit.com/r/<sub>/comments/<id>/`` (slug dropped).
- Short links (``vm.tiktok.com``, ``redd.it``, ...) cannot be resolved offline: they
  fall through to the generic rule, so callers build TikTok urls from the post id
  and handle (as ``from_tiktok`` does) rather than from a share link.
- Anything else (blogs): lowercase scheme and host, no query string, no fragment, no
  trailing slash, no default port, no userinfo; path case is kept.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import urlsplit, urlunsplit

from pipeline.provenance.scrub import scrub

_TIKTOK = re.compile(r"/@([^/]+)/(video|photo)/(\d+)")
_INSTAGRAM = re.compile(r"/(p|reel|reels|tv)/([A-Za-z0-9_-]+)")
_REDDIT = re.compile(r"/r/([A-Za-z0-9_]+)/comments/([A-Za-z0-9]+)")
_UNSTORABLE = re.compile("[\x00\ud800-\udfff]")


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
    # Task 78: the ``harvest_requests.request_key`` of the request that produced this
    # body (``render_documents_sql`` refuses a row without one unless ``allow_legacy``),
    # and the account the document belongs to (``documents.account_handle`` / ``_url``).
    harvest_request_key: str | None = None
    account_handle: str | None = None
    account_url: str | None = None


def content_hash(body: str) -> str:
    """sha256 hex digest of ``body`` (UTF-8); transcripts are part of the body."""
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def clean_text(value: str) -> str:
    """``value`` without NUL characters and lone surrogates (Postgres text refuses both)."""
    return _UNSTORABLE.sub("", value)


def _clean_json(value: object) -> object:
    if isinstance(value, str):
        return clean_text(value)
    if isinstance(value, Mapping):
        return {clean_text(str(k)): _clean_json(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_clean_json(v) for v in value]
    return value


def _opt_clean(value: str | None) -> str | None:
    return None if value is None else clean_text(value)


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
    harvest_request_key: str | None = None,
) -> DocumentRow:
    """A ``DocumentRow`` with ``content_hash`` computed from ``body``.

    NUL characters and lone surrogates are stripped from every text field (and every
    string in ``raw_meta``) first, so one odd character never fails a whole run. Task 80:
    ``raw_meta`` then goes through the shared provenance scrubber
    (``pipeline.provenance.scrub.scrub``), so no secret reaches ``documents.raw_meta``.
    """
    clean_body = clean_text(body)
    meta = scrub(_clean_json(raw_meta))
    return DocumentRow(
        source_type=source_type,
        source_name=_opt_clean(source_name),
        url=clean_text(url),
        creator_id=creator_id,
        title=_opt_clean(title),
        body=clean_body,
        published_at=_opt_clean(published_at),
        media_kind=media_kind,
        raw_meta=meta if isinstance(meta, dict) else {},
        content_hash=content_hash(clean_body),
        harvest_request_key=harvest_request_key,
    )


def iso_from_epoch(seconds: object) -> str | None:
    """Unix seconds as an ISO 8601 UTC timestamp, or ``None`` when not a number."""
    if isinstance(seconds, bool) or not isinstance(seconds, int | float):
        return None
    return datetime.fromtimestamp(seconds, tz=UTC).isoformat()


def _host(netloc: str, scheme: str) -> str:
    host = netloc.rsplit("@", 1)[-1].lower()
    default = {"https": ":443", "http": ":80"}.get(scheme)
    if default and host.endswith(default):
        host = host[: -len(default)]
    return host


def canonical_url(url: str) -> str:
    """The canonical form of ``url`` by host (see the module docstring)."""
    parts = urlsplit(url.strip())
    host = _host(parts.netloc, parts.scheme.lower())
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
