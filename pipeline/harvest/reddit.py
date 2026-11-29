"""A scrapecreators ``reddit/post-comments`` response as one ``documents`` row.

Body: the title, the selftext, then every kept comment depth-first as
``[c <permalink>] (+<score>) <text>``, separated by blank lines. ``[deleted]`` and
``[removed]`` comments are dropped (their replies are kept). At most
``MAX_COMMENTS`` comments are kept, the highest-scored ones, and the body stays
within ``MAX_BODY_CHARS``: the lowest-scored comments are cut first, so what remains
is always a top-k by score.

Replies are read from scrapecreators' ``{"items": [...], "more": ...}`` shape and
from Reddit's ``Listing`` shape (see ``_children``), and go through the same
scrubbing, permalinks and gone-marker rules as top-level comments.

A reply names the comment it answers right after its score, as ``↳<parent id>``,
when that parent is kept too.

Privacy (rules in ``pipeline.harvest.privacy``): author names, user ids and flair
are never stored. Text is NFKC-normalised and markdown escapes removed, then social
profile and post urls (TikTok, Instagram, X/Twitter, YouTube, Linktree, Facebook,
Threads, ``<name>.substack.com``) are cut to their bare domain (task 37), reddit
profile urls and ``u/<name>`` mentions (any case) become ``u/[user]``, ``@handles``
become ``@[user]``, and every author name seen in the thread (post and comments,
including deleted ones) becomes ``u/[user]`` as a whole word in any case, except
stoplisted ordinary words (an author called ``coffee``). Comment permalinks are
always rebuilt as ``/r/<sub>/comments/<post id>/<slug>/<comment id>/`` with the slug
made from the scrubbed title, never copied from the response. Posts on user profiles
(``r/u_<name>``) raise ``ProfilePostError`` (a ``ValueError``): their url itself
names the user. A response with nothing to store raises ``EmptyThreadError`` (a
``ValueError``; see its docstring), so a failed fetch never overwrites a stored thread.
Load raw responses through ``from_reddit_response``, which also refuses a response
whose post reports comments when none came back.
A reply chain deeper than ``MAX_DEPTH`` raises ``ValueError``. A reply with no
``parent_id`` takes its parent from where it is nested.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass

from pipeline.harvest.document import DocumentRow, iso_from_epoch, make_row
from pipeline.harvest.privacy import (
    UsernameScrubber,
    normalize,
    scrub_account_names,
    scrub_emails,
    scrub_handles,
    scrub_reddit_refs,
    scrub_social_urls,
    unescape_markdown,
)

MAX_COMMENTS = 300
MAX_BODY_CHARS = 120_000
REDDIT = "https://www.reddit.com"
_GONE = re.compile(
    r"\[\s*(?:deleted|removed(?:\s+by\s+(?:reddit|moderators?|the\s+moderators?))?)\s*\]",
    re.IGNORECASE,
)


def is_gone(text: str) -> bool:
    """``[deleted]``, ``[removed]``, ``[ Removed by Reddit ]`` and similar placeholders."""
    return bool(_GONE.fullmatch(text.strip()))


_THREAD = re.compile(r"/r/([A-Za-z0-9_]+)/comments/([A-Za-z0-9]+)/")
_NOT_PEOPLE = frozenset({"[deleted]", "[removed]", "automoderator"})
MAX_SLUG_CHARS = 50
MIN_NAME_CHARS = 3  # reddit usernames are at least 3 characters
MAX_DEPTH = 200  # deeper reply chains are refused (reddit itself stops near 10)
_SEP = "\n\n"


class ProfilePostError(ValueError):
    """The post lives on a user profile (``r/u_<name>``): its url names the user."""


class EmptyThreadError(ValueError):
    """The response carries nothing to store; loading it would wipe the stored thread.

    ``from_reddit`` raises it when the body would be empty and when every comment is
    deleted or removed and there is no selftext. ``from_reddit_response`` also raises
    it when the post reports comments (``num_comments > 0``) but none came back, with
    or without selftext: a failed or partial fetch would otherwise replace the stored
    comments.
    """


class _Scrubber:
    """Reddit text scrubbing with the thread's author names compiled once."""

    def __init__(self, names: Iterable[str], keep_names: Iterable[str] = ()) -> None:
        self._keep = frozenset(keep_names)
        self._names = UsernameScrubber(
            (n for n in names if n.lower() not in _NOT_PEOPLE), min_chars=MIN_NAME_CHARS
        )

    def __call__(self, text: str) -> str:
        text = unescape_markdown(normalize(text, "NFKC"))
        text = scrub_handles(scrub_emails(scrub_reddit_refs(scrub_social_urls(text))))
        text = scrub_account_names(text, keep_names=self._keep)
        return self._names(text)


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
    """Reply comments from any shape a comment's ``replies`` takes.

    scrapecreators nests them as ``{"items": [...], "more": ...}`` (flat comments, or
    ``{"kind": "t1", "data": ...}`` wrapped ones); Reddit's own API as a ``Listing``
    (``{"kind": "Listing", "data": {"children": [...]}}``); a bare list; or ``""``
    when there are none. ``more`` is a pagination stub and is not followed.
    """
    if isinstance(replies, list):
        return replies
    if isinstance(replies, Mapping):
        items = replies.get("items")
        if isinstance(items, list):
            return items
        data = replies.get("data")
        if isinstance(data, Mapping):
            children = data.get("children")
            if isinstance(children, list):
                return children
    return []


def _walk(
    comments: Sequence[object], parent: str = "", depth: int = 0
) -> Iterator[tuple[Mapping[str, object], str]]:
    """``(comment, id of the comment it is nested under)`` depth-first, each before its
    replies (``""`` at the top level); ``more`` stubs skipped.

    A comment nested more than ``MAX_DEPTH`` levels below the top raises
    ``ValueError``: the whole file is refused rather than cut silently.
    """
    for item in comments:
        if not isinstance(item, Mapping):
            continue
        kind = item.get("kind")
        data = item.get("data") if kind is not None else item
        if kind not in (None, "t1") or not isinstance(data, Mapping):
            continue
        if depth > MAX_DEPTH:
            raise ValueError(f"reddit comment tree nested deeper than {MAX_DEPTH} levels")
        yield data, parent
        yield from _walk(_children(data.get("replies")), _str(data.get("id")), depth + 1)


def title_slug(title: str) -> str:
    """Reddit-style url slug of an (already scrubbed) title, or ``_`` when empty."""
    words = re.findall(r"[a-z0-9]+", title.lower())
    slug = ""
    for word in words:
        candidate = f"{slug}_{word}" if slug else word
        if len(candidate) > MAX_SLUG_CHARS:
            break
        slug = candidate
    return slug or "_"


def _permalink(c: Mapping[str, object], base: str) -> str:
    """The comment's permalink, always rebuilt from ids and the scrubbed title slug.

    The fetched permalink is never used: its slug comes from the raw title, which can
    name a user.
    """
    cid = _str(c.get("id"))
    return f"{base}{cid}/" if re.fullmatch(r"[A-Za-z0-9]+", cid) else ""


def _authors(post: Mapping[str, object], comments: Sequence[object]) -> list[str]:
    names = [_str(post.get("author"))]
    names.extend(_str(c.get("author")) for c, _ in _walk(comments))
    return [n for n in names if n]


def _bare_id(fullname: str) -> str:
    return fullname.split("_", 1)[1] if fullname.startswith("t1_") else ""


def _collect(comments: Sequence[object], scrub: _Scrubber, base: str) -> tuple[list[_Comment], int]:
    kept: list[_Comment] = []
    seen = 0
    for c, tree_parent in _walk(comments):
        seen += 1
        text = _str(c.get("body")).strip()
        link = _permalink(c, base)
        if not text or is_gone(text) or not link:
            continue
        kept.append(
            _Comment(
                order=len(kept),
                comment_id=_str(c.get("id")),
                parent_id=_bare_id(_str(c.get("parent_id"))) or tree_parent,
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


def from_reddit(
    post: Mapping[str, object], comments: Sequence[object], keep_names: Iterable[str] = ()
) -> DocumentRow:
    """One ``documents`` row for a Reddit thread (see the module docstring); known cafe
    names in ``keep_names`` are never taken for account names ("devocion is a great
    account"); authors are scrubbed whatever their name."""
    sub, post_id = _thread(post)
    scrub = _Scrubber(_authors(post, comments), keep_names)
    title = scrub(_str(post.get("title")).strip())
    selftext = scrub(_str(post.get("selftext")).strip())
    if is_gone(selftext):
        selftext = ""
    header = _SEP.join(part for part in (title, selftext) if part)[:MAX_BODY_CHARS]
    base = f"{REDDIT}/r/{sub}/comments/{post_id}/{title_slug(title)}/"
    all_comments, seen = _collect(comments, scrub, base)
    chosen = _select(all_comments, MAX_BODY_CHARS - len(header))
    kept_ids = frozenset(c.comment_id for c in chosen if c.comment_id)
    entries = [c.entry(kept_ids) for c in chosen]
    body = _SEP.join(part for part in (header, *entries) if part)
    if not body.strip():
        raise EmptyThreadError("reddit thread with an empty body; skipped")
    if seen and not all_comments and not selftext:
        raise EmptyThreadError("reddit thread whose comments are all gone; skipped")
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


def from_reddit_response(
    post: Mapping[str, object], comments: object, keep_names: Iterable[str] = ()
) -> DocumentRow:
    """``from_reddit`` for a raw ``reddit/post-comments`` response, as loaders use it.

    ``comments`` is the response's value as is (a list, absent as ``None``, or anything
    else, read as no comments). A post that reports comments (``num_comments > 0``)
    when none were read raises ``EmptyThreadError`` even with selftext: storing it
    would replace the thread's stored comments with none.
    """
    row = from_reddit(post, comments if isinstance(comments, list) else [], keep_names)
    if _int(row.raw_meta.get("comments_seen")) == 0 and _int(post.get("num_comments")) > 0:
        raise EmptyThreadError("reddit thread reports comments but none came back; skipped")
    return row
