"""One scrapecreators ``instagram/user-reels`` (or ``post``) item as a ``documents`` row.

Body: the caption, a ``Transcript:`` section when a transcript is given, then the
accessibility caption. ``product_type`` ``clips`` is a reel (``/reel/<code>/``),
anything else a post (``/p/<code>/``); ``media_type`` 2 is ``video``, otherwise
``photo``. ``raw_meta`` keeps ids, post time and engagement; never the full name or
the user's numeric id. Caption, transcript and accessibility caption go through
``pipeline.harvest.privacy.SocialScrubber``: the creator's own ``@handle`` is kept,
every other ``@handle`` becomes ``@[user]``, tagged and coauthor handles written bare
become ``[user]`` and full names (the creator's and tagged users') become ``[name]``.
A tagged or coauthor account that ``is_kept_account`` keeps (task 64: its whole full
name or normalised handle is a ``keep_names`` cafe of two or more words, or the
payload flags it as a non-person business) is kept as its handle and its name.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row
from pipeline.harvest.privacy import SocialScrubber, is_kept_account
from pipeline.harvest.tiktok import TITLE_CHARS, normalize_handle, section_body

_COUNTS = ("like_count", "comment_count", "play_count")


def _str(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _map(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def _people(item: Mapping[str, object]) -> list[Mapping[str, object]]:
    """Tagged users and coauthors of a post."""
    people: list[Mapping[str, object]] = []
    tags = _map(item.get("usertags")).get("in")
    for tag in tags if isinstance(tags, list) else []:
        people.append(_map(_map(tag).get("user")))
    coauthors = item.get("coauthor_producers")
    for person in coauthors if isinstance(coauthors, list) else []:
        people.append(_map(person))
    return people


def from_instagram(
    item: Mapping[str, object],
    creator_ids: Mapping[str, int],
    transcript: str | None = None,
    keep_names: Iterable[str] = (),
) -> DocumentRow:
    """One ``documents`` row for an Instagram post; ``creator_ids`` maps lowercase handles
    and ``keep_names`` are known cafe names that the "@ name" and account-name rules
    keep ("meet @ devocion") and that keep a tagged account named like one (task 64);
    other tagged names and handles are scrubbed."""
    code = _str(item.get("code")) or _str(item.get("shortcode"))
    if not code:
        raise ValueError("instagram item without a shortcode")
    handle = normalize_handle(_str(_map(item.get("user")).get("username")))
    is_reel = item.get("product_type") == "clips"
    media_kind = "video" if item.get("media_type") == 2 or is_reel else "photo"
    user = _map(item.get("user"))
    keep = frozenset(keep_names)
    kept: list[Mapping[str, object]] = []
    people: list[Mapping[str, object]] = []
    for p in _people(item):
        username, full_name = _str(p.get("username")), _str(p.get("full_name"))
        is_kept = is_kept_account([username], [full_name], keep, p)
        (kept if is_kept and normalize_handle(username) != handle else people).append(p)
    raw_caption = _str(_map(item.get("caption")).get("text"))
    scrub = SocialScrubber(
        handle,
        [_str(user.get("full_name"))],
        [_str(p.get("username")) for p in people],
        tagged_names=[_str(p.get("full_name")) for p in people],
        keep_names=keep,
        kept_accounts=[_str(p.get(k)) for p in kept for k in ("username", "full_name")],
    )
    caption = scrub(raw_caption)
    alt = scrub(_str(item.get("accessibility_caption")))
    transcript = scrub(transcript) if transcript else transcript
    raw_meta: dict[str, object] = {
        "platform": "instagram",
        "shortcode": code,
        "pk": _str(item.get("pk")),
        "handle": handle,
        "media_type": item.get("media_type"),
        "product_type": item.get("product_type"),
        "taken_at": item.get("taken_at"),
        "has_transcript": bool(transcript and transcript.strip()),
        **{k: item[k] for k in _COUNTS if isinstance(item.get(k), int)},
    }
    return make_row(
        source_type="video",
        source_name="instagram",
        url=canonical_url(f"https://www.instagram.com/{'reel' if is_reel else 'p'}/{code}/"),
        creator_id=creator_ids.get(handle) if handle else None,
        title=caption[:TITLE_CHARS] or None,
        body=section_body(caption, transcript, [alt] if alt else []),
        published_at=iso_from_epoch(item.get("taken_at")),
        media_kind=media_kind,
        raw_meta=raw_meta,
    )
