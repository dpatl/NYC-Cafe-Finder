"""A scrapecreators ``reddit/post-comments`` response as one ``documents`` row.

Body: the title, the selftext, then every kept comment depth-first as
``[c <permalink>] (+<score>) <text>``, separated by blank lines. ``[deleted]`` and
``[removed]`` comments are dropped (their replies are kept). At most
``MAX_COMMENTS`` comments are kept, the highest-scored ones, and the body stays
within ``MAX_BODY_CHARS``: the lowest-scored comments are cut first, so what remains
is always a top-k by score.

A reply names the comment it answers right after its score, as ``↳<parent id>``,
when that parent is kept too.

Privacy: author names, user ids and flair are never stored. In the title, selftext
and every comment, these all become ``u/[user]``: reddit profile urls
(``reddit.com/user/<name>``, ``reddit.com/u/<name>``, any subdomain, with or without
scheme), ``u/<name>`` and ``/u/<name>`` mentions in any letter case, and every
author name seen in the thread (post and comments, including deleted ones) as a
whole word in any letter case. Author names inside permalink slugs become ``user``.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row

MAX_COMMENTS = 300
MAX_BODY_CHARS = 120_000
REDDIT = "https://www.reddit.com"
_GONE = frozenset({"[deleted]", "[removed]"})
_PROFILE = re.compile(r"(?:https?://)?(?:[\w-]+\.)*reddit\.com/(?:u|user)/[\w-]+/?", re.IGNORECASE)
_MENTION = re.compile(r"(?<![\w/])(/?)u/[\w-]+", re.IGNORECASE)
_NOT_PEOPLE = frozenset({"[deleted]", "[removed]", "automoderator"})
MIN_NAME_CHARS = 3  # reddit usernames are at least 3 characters
PLACEHOLDER = "u/[user]"
_SEP = "\n\n"


def _names_pattern(names: Iterable[str], edge: str = r"[\w-]") -> re.Pattern[str] | None:
    unique = sorted(
        {n for n in names if len(n) >= MIN_NAME_CHARS and n.lower() not in _NOT_PEOPLE},
        key=lambda n: (-len(n), n),
    )
    if not unique:
        return None
    alternation = "|".join(re.escape(n) for n in unique)
    return re.compile(rf"(?<!{edge})(?:{alternation})(?!{edge})", re.IGNORECASE)


class _Scrubber:
    """``scrub_users`` with the thread's author names compiled once."""

    def __init__(self, names: Iterable[str]) -> None:
        names = list(names)
        self._pattern = _names_pattern(names)
        # In permalink slugs words are joined by underscores.
        self._slug = _names_pattern(names, edge="[A-Za-z0-9]")

    def link(self, url: str) -> str:
        """``url`` with author names in its slug replaced by ``user``."""
        return url if self._slug is None else self._slug.sub("user", url)

    def __call__(self, text: str) -> str:
        text = _PROFILE.sub(PLACEHOLDER, text)
        text = _MENTION.sub(lambda m: m.group(1) + PLACEHOLDER, text)
        if self._pattern is not None:
            text = self._pattern.sub(PLACEHOLDER, text)
        return text


def scrub_users(text: str, names: Iterable[str] = ()) -> str:
    """Replace profile urls, ``u/<name>`` mentions and the given names with ``u/[user]``."""
    return _Scrubber(names)(text)


@dataclass(frozen=True)
class _Comment:
    order: int
    comment_id: str
    parent_id: str
    permalink: str
    score: int
    text: str

    def entry(self, kept_ids: frozenset[str]) -> str:
        reply = f"\u21b3{self.parent_id} " if self.parent_id in kept_ids else ""
        return f"[c {self.permalink}] (+{self.score}) {reply}{self.text}"

    @property
    def max_len(self) -> int:
        """Entry length with a parent marker, an upper bound for the budget."""
        return len(self.entry(frozenset({self.parent_id})))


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


def _authors(post: Mapping[str, object], comments: Sequence[object]) -> list[str]:
    names = [_str(post.get("author"))]
    names.extend(_str(c.get("author")) for c in _walk(comments))
    return [n for n in names if n]


def _bare_id(fullname: str) -> str:
    return fullname.split("_", 1)[1] if fullname.startswith("t1_") else ""


def _collect(comments: Sequence[object], scrub: _Scrubber) -> tuple[list[_Comment], int]:
    kept: list[_Comment] = []
    seen = 0
    for c in _walk(comments):
        seen += 1
        text = _str(c.get("body")).strip()
        link = scrub.link(_permalink(c))
        if not text or text in _GONE or not link:
            continue
        kept.append(
            _Comment(
                order=len(kept),
                comment_id=_str(c.get("id")),
                parent_id=_bare_id(_str(c.get("parent_id"))),
                permalink=link,
                score=_int(c.get("score")),
                text=scrub(text),
            )
        )
    return kept, seen


def _select(comments: list[_Comment], budget: int) -> list[_Comment]:
    """Top comments by score that fit ``budget`` chars, back in depth-first order."""
    ranked = sorted(comments, key=lambda c: (-c.score, c.order))[:MAX_COMMENTS]
    chosen: list[_Comment] = []
    used = 0
    for c in ranked:
        cost = len(_SEP) + c.max_len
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
    scrub = _Scrubber(_authors(post, comments))
    title = scrub(_str(post.get("title")).strip())
    selftext = scrub(_str(post.get("selftext")).strip())
    if selftext in _GONE:
        selftext = ""
    header = _SEP.join(part for part in (title, selftext) if part)[:MAX_BODY_CHARS]
    all_comments, seen = _collect(comments, scrub)
    chosen = _select(all_comments, MAX_BODY_CHARS - len(header))
    kept_ids = frozenset(c.comment_id for c in chosen if c.comment_id)
    entries = [c.entry(kept_ids) for c in chosen]
    body = _SEP.join(part for part in (header, *entries) if part)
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
