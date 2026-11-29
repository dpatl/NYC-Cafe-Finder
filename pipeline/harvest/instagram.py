"""One scrapecreators ``instagram/user-reels`` (or ``post``) item as a ``documents`` row.

Body: the caption, a ``Transcript:`` section when a transcript is given, then the
accessibility caption. ``product_type`` ``clips`` is a reel (``/reel/<code>/``),
anything else a post (``/p/<code>/``); ``media_type`` 2 is ``video``, otherwise
``photo``. ``raw_meta`` keeps ids, post time and engagement; never the full name or
the user's numeric id. Caption, transcript and accessibility caption go through
``pipeline.harvest.privacy.SocialScrubber``: the creator's own ``@handle`` is kept,
every other ``@handle`` becomes ``@[user]``, tagged and coauthor handles written bare
become ``[user]`` and full names (the creator's and tagged users') become ``[name]``.
A tagged or coauthor identifier that ``kept_identifiers`` keeps (task 64) survives: a
handle whose normalised form, or a full name, that is a ``keep_names`` cafe of two or
more words keeps just that identifier; a payload business flag with a non-person
category keeps the handle and the name. A person's name wins over a kept identifier.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch, make_row
from pipeline.harvest.privacy import SocialScrubber, kept_identifiers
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
    handles: list[str] = []
    names: list[str] = []
    kept_handles: list[str] = []
    kept_names: list[str] = []
    for p in _people(item):
        username, full_name = _str(p.get("username")), _str(p.get("full_name"))
        kh, kn = kept_identifiers([username], [full_name], keep, p)
        kept_handles.extend(kh)
        kept_names.extend(kn)
        handles.extend([] if kh else [username])
        names.extend([] if kn else [full_name])
    raw_caption = _str(_map(item.get("caption")).get("text"))
    scrub = SocialScrubber(
        handle,
        [_str(user.get("full_name"))],
        handles,
        tagged_names=names,
        keep_names=keep,
        kept_handles=kept_handles,
        kept_names=kept_names,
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
