"""A scrapecreators ``reddit/post-comments`` response as one ``documents`` row.

Body: the title, the selftext, then every kept comment depth-first as
``[c <permalink>] (+<score>) <text>``, separated by blank lines. ``[deleted]`` and
``[removed]`` comments are dropped (their replies are kept). At most
``MAX_COMMENTS`` comments are kept, the highest-scored ones, and the body stays
within ``MAX_BODY_CHARS``: the lowest-scored comments are cut first, so what remains
is always a top-k by score.

Privacy: author names, user ids and flair are never read into the row, and
``u/<name>`` / ``/u/<name>`` mentions in any text become ``u/[user]``.
"""

from __future__ import annotations

import re
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row

MAX_COMMENTS = 300
MAX_BODY_CHARS = 120_000
REDDIT = "https://www.reddit.com"
_GONE = frozenset({"[deleted]", "[removed]"})
_MENTION = re.compile(r"(?<![A-Za-z0-9_/])(/?)u/[A-Za-z0-9_-]+")
_SEP = "\n\n"


def scrub_users(text: str) -> str:
    """Replace ``u/<name>`` and ``/u/<name>`` mentions with ``u/[user]``."""
    return _MENTION.sub(r"\1u/[user]", text)


@dataclass(frozen=True)
class _Comment:
    order: int
    permalink: str
    score: int
    entry: str


def _str(value: object) -> str:
    return value if isinstance(value, str) else ""


def _int(value: object) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) else 0


def _children(replies: object) -> list[object]:
    """Reply comments from Reddit's ``Listing`` shape, a bare list, or ``""``."""
    if isinstance(replies, list):
        return replies
    if isinstance(replies, Mapping):
        data = replies.get("data")
        if isinstance(data, Mapping):
            children = data.get("children")
            if isinstance(children, list):
                return children
    return []


def _walk(comments: Sequence[object]) -> Iterator[Mapping[str, object]]:
    """Comments depth-first, each before its replies; ``more`` stubs skipped."""
    for item in comments:
        if not isinstance(item, Mapping):
            continue
        kind = item.get("kind")
        data = item.get("data") if kind is not None else item
        if kind not in (None, "t1") or not isinstance(data, Mapping):
            continue
        yield data
        yield from _walk(_children(data.get("replies")))


def _permalink(c: Mapping[str, object]) -> str:
    link = _str(c.get("permalink")) or _str(c.get("url"))
    if link.startswith("/"):
        link = REDDIT + link
    return link.split("?", 1)[0].split("#", 1)[0]


def _collect(comments: Sequence[object]) -> tuple[list[_Comment], int]:
    kept: list[_Comment] = []
    seen = 0
    for c in _walk(comments):
        seen += 1
        text = _str(c.get("body")).strip()
        link = _permalink(c)
        if not text or text in _GONE or not link:
            continue
        score = _int(c.get("score"))
        entry = f"[c {link}] (+{score}) {scrub_users(text)}"
        kept.append(_Comment(order=len(kept), permalink=link, score=score, entry=entry))
    return kept, seen


def _select(comments: list[_Comment], budget: int) -> list[_Comment]:
    """Top comments by score that fit ``budget`` chars, back in depth-first order."""
    ranked = sorted(comments, key=lambda c: (-c.score, c.order))[:MAX_COMMENTS]
    chosen: list[_Comment] = []
    used = 0
    for c in ranked:
        cost = len(_SEP) + len(c.entry)
        if used + cost > budget:
            break
        chosen.append(c)
        used += cost
    return sorted(chosen, key=lambda c: c.order)


def _thread_url(post: Mapping[str, object]) -> str:
    sub, pid = _str(post.get("subreddit")), _str(post.get("id"))
    if sub and pid:
        return f"{REDDIT}/r/{sub}/comments/{pid}/"
    link = _str(post.get("permalink")) or _str(post.get("url"))
    if link.startswith("/"):
        link = REDDIT + link
    if not link:
        raise ValueError("reddit post without subreddit/id or permalink")
    return canonical_url(link)


def from_reddit(post: Mapping[str, object], comments: Sequence[object]) -> DocumentRow:
    """One ``documents`` row for a Reddit thread (see the module docstring)."""
    title = scrub_users(_str(post.get("title")).strip())
    selftext = scrub_users(_str(post.get("selftext")).strip())
    if selftext in _GONE:
        selftext = ""
    header = _SEP.join(part for part in (title, selftext) if part)[:MAX_BODY_CHARS]
    all_comments, seen = _collect(comments)
    chosen = _select(all_comments, MAX_BODY_CHARS - len(header))
    body = _SEP.join(part for part in (header, *(c.entry for c in chosen)) if part)
    raw_meta: dict[str, object] = {
        "platform": "reddit",
        "subreddit": _str(post.get("subreddit")),
        "post_id": _str(post.get("id")),
        "score": _int(post.get("score")),
        "num_comments": _int(post.get("num_comments")),
        "comments_seen": seen,
        "comments_kept": len(chosen),
        "comment_permalinks": [c.permalink for c in chosen],
    }
    return make_row(
        source_type="reddit",
        source_name="reddit",
        url=_thread_url(post),
        creator_id=None,
        title=title or None,
        body=body,
        published_at=iso_from_epoch(post.get("created_utc")),
        media_kind="text",
        raw_meta=raw_meta,
    )
