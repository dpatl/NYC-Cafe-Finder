"""A scrapecreators ``reddit/post-comments`` response as one ``documents`` row.

Body: the title, the selftext, then every kept comment depth-first as
``[c <permalink>] (+<score>) <text>``, separated by blank lines. ``[deleted]`` and
``[removed]`` comments are dropped (their replies are kept). At most
``MAX_COMMENTS`` comments are kept, the highest-scored ones, and the body stays
within ``MAX_BODY_CHARS``: the lowest-scored comments are cut first, so what remains
is always a top-k by score.

A reply names the comment it answers right after its score, as ``↳<parent id>``,
when that parent is kept too.

Privacy (rules in ``pipeline.harvest.privacy``): author names, user ids and flair
are never stored. Text is NFKC-normalised and markdown escapes removed, then reddit
profile urls and ``u/<name>`` mentions (any case) become ``u/[user]``, ``@handles``
become ``@[user]``, and every author name seen in the thread (post and comments,
including deleted ones) becomes ``u/[user]`` as a whole word in any case, except
stoplisted ordinary words (an author called ``coffee``). Author names in permalink
slugs become ``user``. Posts on user profiles (``r/u_<name>``) raise
``ProfilePostError`` (a ``ValueError``): their url itself names the user.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass

from pipeline.harvest.document import DocumentRow, iso_from_epoch, make_row
from pipeline.harvest.privacy import (
    UsernameScrubber,
    normalize,
    scrub_handles,
    scrub_reddit_refs,
    unescape_markdown,
)

MAX_COMMENTS = 300
MAX_BODY_CHARS = 120_000
REDDIT = "https://www.reddit.com"
_GONE = frozenset({"[deleted]", "[removed]"})
_THREAD = re.compile(r"/r/([A-Za-z0-9_]+)/comments/([A-Za-z0-9]+)/")
_NOT_PEOPLE = frozenset({"[deleted]", "[removed]", "automoderator"})
MIN_NAME_CHARS = 3  # reddit usernames are at least 3 characters
_SEP = "\n\n"


class ProfilePostError(ValueError):
    """The post lives on a user profile (``r/u_<name>``): its url names the user."""


class _Scrubber:
    """Reddit text scrubbing with the thread's author names compiled once."""

    def __init__(self, names: Iterable[str]) -> None:
        self._names = UsernameScrubber(
            (n for n in names if n.lower() not in _NOT_PEOPLE), min_chars=MIN_NAME_CHARS
        )

    def __call__(self, text: str) -> str:
        text = unescape_markdown(normalize(text, "NFKC"))
        text = scrub_handles(scrub_reddit_refs(text))
        return self._names(text)

    def link(self, url: str) -> str:
        """``url`` with author names in its slug replaced by ``user``."""
        return self._names.slug(url)


def scrub_users(text: str, names: Iterable[str] = ()) -> str:
    """Profile urls, ``u/`` mentions, ``@handles`` and the given names scrubbed."""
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


def _permalink(c: Mapping[str, object], sub: str, post_id: str) -> str:
    """The comment's permalink; rebuilt from ids when it is not a thread url."""
    link = _str(c.get("permalink")) or _str(c.get("url"))
    if link.startswith("/"):
        link = REDDIT + link
    link = link.split("?", 1)[0].split("#", 1)[0]
    m = _THREAD.search(link)
    if link.startswith(REDDIT + "/r/") and m and m.group(1) == sub and m.group(2) == post_id:
        return link
    cid = _str(c.get("id"))
    return f"{REDDIT}/r/{sub}/comments/{post_id}/_/{cid}/" if cid else ""


def _authors(post: Mapping[str, object], comments: Sequence[object]) -> list[str]:
    names = [_str(post.get("author"))]
    names.extend(_str(c.get("author")) for c in _walk(comments))
    return [n for n in names if n]


def _bare_id(fullname: str) -> str:
    return fullname.split("_", 1)[1] if fullname.startswith("t1_") else ""


def _collect(
    comments: Sequence[object], scrub: _Scrubber, sub: str, post_id: str
) -> tuple[list[_Comment], int]:
    kept: list[_Comment] = []
    seen = 0
    for c in _walk(comments):
        seen += 1
        text = _str(c.get("body")).strip()
        link = scrub.link(_permalink(c, sub, post_id))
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


def _thread(post: Mapping[str, object]) -> tuple[str, str]:
    """``(subreddit, post id)``; a profile post raises ``ProfilePostError``."""
    sub, pid = _str(post.get("subreddit")), _str(post.get("id"))
    if not (sub and pid):
        link = _str(post.get("permalink")) or _str(post.get("url"))
        m = _THREAD.search(link + "/")
        if not m:
            raise ValueError("reddit post without subreddit and id or a thread permalink")
        sub, pid = m.group(1), m.group(2)
    if sub.lower().startswith("u_"):
        raise ProfilePostError("reddit post on a user profile; skipped")
    return sub, pid


def from_reddit(post: Mapping[str, object], comments: Sequence[object]) -> DocumentRow:
    """One ``documents`` row for a Reddit thread (see the module docstring)."""
    sub, post_id = _thread(post)
    scrub = _Scrubber(_authors(post, comments))
    title = scrub(_str(post.get("title")).strip())
    selftext = scrub(_str(post.get("selftext")).strip())
    if selftext in _GONE:
        selftext = ""
    header = _SEP.join(part for part in (title, selftext) if part)[:MAX_BODY_CHARS]
    all_comments, seen = _collect(comments, scrub, sub, post_id)
    chosen = _select(all_comments, MAX_BODY_CHARS - len(header))
    kept_ids = frozenset(c.comment_id for c in chosen if c.comment_id)
    entries = [c.entry(kept_ids) for c in chosen]
    body = _SEP.join(part for part in (header, *entries) if part)
    raw_meta: dict[str, object] = {
        "platform": "reddit",
        "subreddit": sub,
        "post_id": post_id,
        "score": _int(post.get("score")),
        "num_comments": _int(post.get("num_comments")),
        "comments_seen": seen,
        "comments_kept": len(chosen),
        "comment_permalinks": [c.permalink for c in chosen],
    }
    return make_row(
        source_type="reddit",
        source_name="reddit",
        url=f"{REDDIT}/r/{sub}/comments/{post_id}/",
        creator_id=None,
        title=title or None,
        body=body,
        published_at=iso_from_epoch(post.get("created_utc")),
        media_kind="text",
        raw_meta=raw_meta,
    )
