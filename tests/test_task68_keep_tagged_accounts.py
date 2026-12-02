"""Task 68: tagged accounts stay visible on Instagram and TikTok (owner decision).

Owner, 2026-12-02: "i do not care about hiding peoples names". Tasks 64 and 66 hid a
tagged account unless it matched a cafe, and that cost real venue evidence: tagged
venues such as "Salt Bread Ko", "JONGRO BBQ MARKET", Tuckshop and Bakeri became
``[name]`` or ``@[user]``.

The new rule, tested through the public converters only:

- On Instagram and TikTok a tagged account stays exactly as written, in the caption,
  the transcript, photo text and alt text: Instagram ``usertags`` and
  ``coauthor_producers``, TikTok ``text_extra`` tags, their ``@handles`` and their
  display names, person or venue, known cafe or not. TikTok tag display names are no
  longer scrubbed by their parts.
- Choice (task 68 test-writer, as the coordinator recommended): an untagged
  ``@handle`` in Instagram or TikTok text stays visible too, and so do the other
  handle shapes the social scrubber used to hide (``@ name``, ``@/name`` and a bare
  account name such as "follow latte_loop on tiktok"). The owner does not want names
  hidden, so a handle should not depend on whether the post happened to tag it.

Review round 2 (coordinator decision under the same owner quote): the creator's
display name (Instagram ``full_name``, TikTok ``nickname``) stays visible too.
Scrubbing it served no purpose and, run before handles were masked, it corrupted
handles that look like it ("@stamped.by.ana" -> "@[name]", "@chlo_eats.nyc" ->
"@[name].nyc").

Unchanged, and guarded here: the creator's own ``@handle`` is kept; the creator's
name is never stored in ``raw_meta``; email addresses are still scrubbed; private-use and
format characters are still stripped; no placeholder is ever glued to part of a
handle (``privacy.PARTIAL_PLACEHOLDER``); Reddit, blog and review scrubbing, and
``scrub_social_urls``, are untouched.

All handles and people are invented; the venue names are the ones the owner cited.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence

import pytest

from pipeline.harvest import privacy
from pipeline.harvest.blog import from_blog
from pipeline.harvest.document import DocumentRow
from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.reddit import from_reddit
from pipeline.harvest.reviews import from_reviews
from pipeline.harvest.tiktok import from_tiktok

User = Mapping[str, object]
CREATOR: User = {"username": "nycbrew", "full_name": "Laptop Cafes NYC"}
JANE: User = {"username": "janeroe", "full_name": "Jane Roe"}
TUCKSHOP: User = {"username": "tuckshopnyc", "full_name": "Tuckshop"}
# A --cafes list that does not hold any of the tagged venues below.
CAFES = ["Caffe Paradiso", "Blank Street Coffee", "Bluestone Lane", "Devocion"]
OWN = "wheretoworknyc"
PLACEHOLDER = re.compile(r"\[(?:user|name)\]")


def _all_text(row: DocumentRow) -> str:
    meta = json.dumps(row.raw_meta, ensure_ascii=False)
    return "\n".join([row.body, row.title or "", meta, row.url])


def _ig(
    caption: str,
    tagged: Sequence[User] = (),
    transcript: str | None = None,
    *,
    alt: str | None = None,
    coauthors: Sequence[User] = (),
    creator: User = CREATOR,
    keep: Sequence[str] = CAFES,
) -> DocumentRow:
    item: dict[str, object] = {
        "code": "DInvented68",
        "user": dict(creator),
        "product_type": "clips",
        "media_type": 2,
        "caption": {"text": caption},
        "usertags": {"in": [{"user": dict(u)} for u in tagged]},
        "coauthor_producers": [dict(c) for c in coauthors],
        "taken_at": 1764000000,
    }
    if alt is not None:
        item["accessibility_caption"] = alt
    return from_instagram(item, {"nycbrew": 9}, transcript=transcript, keep_names=keep)


def _tag(desc: str, shown: str, **fields: object) -> dict[str, object]:
    """A live-shaped ``text_extra`` mention (``user_id``/``sec_uid``, no unique id unless
    ``fields`` adds one) whose UTF-16 offsets point at ``shown``."""
    start = len(desc[: desc.index(shown)].encode("utf-16-le")) // 2
    length = len(shown.encode("utf-16-le")) // 2
    return {"type": 0, "user_id": "7000068", "sec_uid": "MS4wInvented68", "start": start,
            "end": start + length, **fields}  # fmt: skip


def _tt(
    desc: str,
    tags: Sequence[Mapping[str, object]] = (),
    transcript: str | None = None,
    *,
    nickname: str = "Where To Work",
    photo_text: Sequence[str] = (),
    keep: Sequence[str] = CAFES,
) -> DocumentRow:
    item: dict[str, object] = {
        "aweme_id": "7700000000000000068",
        "author": {"unique_id": OWN, "nickname": nickname},
        "desc": desc,
        "text_extra": [dict(t) for t in tags],
        "create_time": 1764000000,
    }
    if photo_text:
        item["image_post_info"] = {
            "title": photo_text[0],
            "images": [{"alt_text": t} for t in photo_text[1:]],
        }
    return from_tiktok(item, transcript, {OWN: 11}, keep_names=keep)


# --- Instagram: a tagged person stays visible ------------------------------------------------


def test_task68_instagram_tagged_person_stays_visible() -> None:
    caption = "matcha with Jane Roe @janeroe, Jane loved the outlets (janeroe)"
    transcript = "Jane Roe says the wifi is fast, JANE approves"
    alt = "Photo by Jane Roe at a window seat"
    row = _ig(caption, [JANE], transcript, alt=alt)
    assert caption in row.body
    assert f"Transcript:\n{transcript}" in row.body
    assert alt in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_instagram_tagged_person_stays_visible_without_cafes_list() -> None:
    caption = "matcha with Jane Roe @janeroe"
    row = _ig(caption, [JANE], "Jane Roe hi", keep=())
    assert caption in row.body and "Transcript:\nJane Roe hi" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_instagram_tagged_coauthor_stays_visible() -> None:
    caption = "study date with @janeroe and Jane Roe"
    row = _ig(caption, [], "Jane Roe picked the spot", coauthors=[JANE])
    assert caption in row.body
    assert "Transcript:\nJane Roe picked the spot" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_instagram_tagged_person_title_is_the_visible_caption() -> None:
    caption = "matcha with Jane Roe @janeroe"
    row = _ig(caption, [JANE])
    assert row.title == caption


# --- Instagram: a tagged venue that is not in the cafes list stays visible -------------------


def test_task68_instagram_tagged_venue_not_in_cafes_stays_visible() -> None:
    caption = "📍 Tuckshop\nmeat pies and flat whites at Tuckshop @tuckshopnyc"
    transcript = "Tuckshop has outlets by the window, tuckshopnyc posts the specials"
    row = _ig(caption, [TUCKSHOP], transcript, alt="Photo by Tuckshop NYC")
    assert caption in row.body
    assert f"Transcript:\n{transcript}" in row.body
    assert "Photo by Tuckshop NYC" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


@pytest.mark.parametrize(
    ("tagged", "caption"),
    [
        ({"username": "bakeri.nyc", "full_name": "Bakeri"}, "cardamom buns at Bakeri @bakeri.nyc"),
        ({"username": "saltbreadko", "full_name": "Salt Bread Ko"},
         "📍 Salt Bread Ko\nsalt bread run @saltbreadko"),
        # A person-category or unflagged account is no longer a reason to hide it.
        ({"username": "maisonpebble", "full_name": "Maison Pebble", "is_business_account": True,
          "category": "Personal blog"}, "wifi at Maison Pebble @maisonpebble"),
    ],
)  # fmt: skip
def test_task68_instagram_tagged_venue_shapes_stay_visible(tagged: User, caption: str) -> None:
    row = _ig(caption, [tagged], f"{tagged['full_name']} rocks")
    assert caption in row.body
    assert f"Transcript:\n{tagged['full_name']} rocks" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


# --- TikTok: "@Salt Bread Ko" stays visible on the 📍 line and in the transcript ------------

SALT_BREAD = "📍 Salt Bread Ko\n🥐 salt bread, laptop coffee wifi\n@Salt Bread Ko "
SALT_TRANSCRIPT = "we went to Salt Bread Ko for the salt bread, salt bread ko forever"


def test_task68_tiktok_salt_bread_ko_stays_visible_on_pin_line_and_in_transcript() -> None:
    row = _tt(SALT_BREAD, [_tag(SALT_BREAD, "@Salt Bread Ko")], SALT_TRANSCRIPT)
    assert row.body.startswith("📍 Salt Bread Ko\n🥐 salt bread, laptop coffee wifi"), row.body
    assert "\n@Salt Bread Ko" in row.body
    assert f"Transcript:\n{SALT_TRANSCRIPT}" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_tiktok_salt_bread_ko_stays_visible_with_unique_id_and_no_cafes() -> None:
    tag = _tag(SALT_BREAD, "@Salt Bread Ko", user_unique_id="saltbreadko")
    row = _tt(SALT_BREAD, [tag], "saltbreadko said hi. " + SALT_TRANSCRIPT, keep=())
    assert "📍 Salt Bread Ko" in row.body and "\n@Salt Bread Ko" in row.body
    assert "Transcript:\nsaltbreadko said hi. " + SALT_TRANSCRIPT in row.body
    assert not PLACEHOLDER.search(row.body), row.body


@pytest.mark.parametrize("venue", ["JONGRO BBQ MARKET", "Tuckshop", "Bakeri", "Altbau Bakery"])
def test_task68_tiktok_tagged_venue_not_in_cafes_stays_visible(venue: str) -> None:
    desc = f"📍 {venue}\nbbq, chicken and a restaurant with outlets\n@{venue} "
    transcript = f"{venue} was great, {venue.lower()} again soon"
    row = _tt(desc, [_tag(desc, f"@{venue}")], transcript)
    assert row.body.startswith(f"📍 {venue}\nbbq, chicken and a restaurant"), row.body
    assert f"\n@{venue}" in row.body
    assert f"Transcript:\n{transcript}" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_tiktok_tagged_venue_stays_visible_in_photo_text() -> None:
    desc = "photo dump @Salt Bread Ko"
    photo = ["Salt Bread Ko haul", "salt bread ko counter with outlets"]
    row = _tt(desc, [_tag(desc, "@Salt Bread Ko")], None, photo_text=photo)
    assert "photo dump @Salt Bread Ko" in row.body
    for text in photo:
        assert text in row.body
    assert not PLACEHOLDER.search(row.body), row.body


# --- TikTok: a tagged person "@Per Nilsson" stays visible ------------------------------------


def test_task68_tiktok_tagged_person_per_nilsson_stays_visible() -> None:
    desc = "latte with @Per Nilsson today. Per loved the outlets"
    transcript = "per came by, Per Nilsson said hi, NILSSON waved"
    row = _tt(desc, [_tag(desc, "@Per Nilsson")], transcript)
    assert row.body.startswith(desc), row.body
    assert f"Transcript:\n{transcript}" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_tiktok_tagged_person_display_name_not_scrubbed_by_parts() -> None:
    # Task 66 scrubbed every word of an unkept tag's display name in any case; no more.
    desc = "pastry run with @Croissant Carla and @Tess of Elmhurst"
    tags = [_tag(desc, "@Croissant Carla"), _tag(desc, "@Tess of Elmhurst")]
    transcript = "Croissant Carla says the croissant is flaky; tess ordered a cup of tea"
    row = _tt(desc, tags, transcript)
    assert row.body.startswith(desc), row.body
    assert f"Transcript:\n{transcript}" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_tiktok_tagged_handle_stays_visible_written_bare_and_with_at() -> None:
    desc = "matcha with @janeroe"
    tags = [_tag(desc, "@janeroe", user_unique_id="janeroe")]
    row = _tt(desc, tags, "janeroe and @JaneRoe said hi")
    assert row.body.startswith(desc), row.body
    assert "Transcript:\njaneroe and @JaneRoe said hi" in row.body


# --- Untagged handles in social text (choice: visible too) -----------------------------------


def test_task68_instagram_untagged_at_handle_stays_visible() -> None:
    caption = "ask @someone_private, @ beanbaron and @/pouroverpenny about the wifi"
    row = _ig(caption, [], "follow latte_loop on tiktok for tips")
    assert caption in row.body
    assert "Transcript:\nfollow latte_loop on tiktok for tips" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_tiktok_untagged_at_handle_stays_visible() -> None:
    desc = "laptop coffee w/ @oatmilkollie, @ lattelucy_9 and @/cortadocam, seats @ the window"
    row = _tt(desc, [], "Paipaiwellness is a great account, @Sam Rivera too")
    assert row.body.startswith(desc), row.body
    assert "Transcript:\nPaipaiwellness is a great account, @Sam Rivera too" in row.body
    assert not PLACEHOLDER.search(row.body), row.body


def test_task68_tiktok_misaligned_tag_offsets_leave_the_text_as_written() -> None:
    # Offsets that land on "@" under no reading: the text stays as written either way.
    desc = "📍🥐 laptop coffee wifi and outlets with @Sam Rivera"
    tag = {"type": 0, "user_unique_id": "samriv_nyc", "start": 12, "end": 23}
    row = _tt(desc, [tag])
    assert row.body == desc


# --- The creator: own handle unchanged, display name visible (review round 2) ---------------


def test_task68_instagram_creator_own_handle_unchanged() -> None:
    creator = {"username": "nycbrew", "full_name": "Mia Private"}
    caption = "follow @nycbrew and @NYCBrew for more, with Jane Roe @janeroe"
    row = _ig(caption, [JANE], "Mia Private here with Jane Roe", creator=creator)
    assert "follow @nycbrew and @NYCBrew for more, with Jane Roe @janeroe" in row.body
    # Review round 2: the creator's display name stays visible in the text...
    assert "Transcript:\nMia Private here with Jane Roe" in row.body
    # ...and is still never stored in raw_meta.
    assert "Mia Private" not in json.dumps(row.raw_meta)


def test_task68_tiktok_creator_own_handle_unchanged() -> None:
    desc = f"follow @{OWN} and @WhereToWorkNYC, with @Ana Lee"
    row = _tt(desc, [_tag(desc, "@Ana Lee")], f"Mia Chen here, I'm {OWN}", nickname="Mia Chen")
    assert row.body.startswith(desc), row.body
    # Review round 2: the creator's nickname stays visible in the text, never in raw_meta.
    assert f"Transcript:\nMia Chen here, I'm {OWN}" in row.body
    assert "Mia Chen" not in json.dumps(row.raw_meta)
    assert row.url == f"https://www.tiktok.com/@{OWN}/video/7700000000000000068"


def test_task68_creator_display_name_visible_in_alt_and_photo_text() -> None:
    ig = _ig("hi", [], alt="Photo by Mia Private at a window seat",
             creator={"username": "nycbrew", "full_name": "Mia Private"})  # fmt: skip
    assert "Photo by Mia Private at a window seat" in ig.body
    tt = _tt("hi", [], None, nickname="Mia Chen", photo_text=["Mia Chen's desk", "MIA CHEN"])
    assert tt.body == "hi\n\nMia Chen's desk\n\nMIA CHEN"


# --- Handle-like nicknames never corrupt handles (review round 2) ---------------------------

# (own handle, display name, text): the text must come back unchanged.
HANDLE_LIKE_NICKNAMES = [
    ("stamped.by.ana", "stamped.by.ana", "by @stamped.by.ana ok, stamped.by.ana says hi"),
    ("chloeats", "chlo_eats", "love @chlo_eats.nyc and chlo_eats, @chloeats here"),
    ("mialee", "Mia Lee", "with @Mia Lee.nyc today, Mia Lee and @mialee"),
]


def _no_partial(body: str) -> bool:
    return re.search(privacy.PARTIAL_PLACEHOLDER, body) is None


@pytest.mark.parametrize(("own", "nickname", "text"), HANDLE_LIKE_NICKNAMES)
def test_task68_instagram_handle_like_full_name_leaves_text_unchanged(
    own: str, nickname: str, text: str
) -> None:
    row = _ig(text, [], text, alt=text, creator={"username": own, "full_name": nickname})
    assert _no_partial(row.body), row.body
    assert row.body == f"{text}\n\nTranscript:\n{text}\n\n{text}"


@pytest.mark.parametrize(("own", "nickname", "text"), HANDLE_LIKE_NICKNAMES)
def test_task68_tiktok_handle_like_nickname_leaves_text_unchanged(
    own: str, nickname: str, text: str
) -> None:
    item = {
        "aweme_id": "7700000000000000070",
        "author": {"unique_id": own, "nickname": nickname},
        "desc": text,
        "text_extra": [],
        "image_post_info": {"title": text, "images": [{"alt_text": text}]},
        "create_time": 1764000000,
    }
    row = from_tiktok(item, text, {}, keep_names=CAFES)
    assert _no_partial(row.body), row.body
    assert row.body == f"{text}\n\nTranscript:\n{text}\n\n{text}\n\n{text}"


def test_task68_own_handle_equal_to_nickname_reviewer_probe() -> None:
    # The reviewer's probe, through the converters: own handle and nickname are both
    # "stamped.by.ana".
    text = "by @stamped.by.ana ok"
    item = {
        "aweme_id": "7700000000000000071",
        "author": {"unique_id": "stamped.by.ana", "nickname": "stamped.by.ana"},
        "desc": text,
        "create_time": 1764000000,
    }
    assert from_tiktok(item, None, {}, keep_names=CAFES).body == text
    creator = {"username": "stamped.by.ana", "full_name": "stamped.by.ana"}
    assert _ig(text, [], creator=creator).body == text


def test_task68_tiktok_own_handle_equal_to_a_tagged_name_word_unchanged() -> None:
    item = {
        "aweme_id": "7700000000000000069",
        "author": {"unique_id": "ana", "nickname": "Where To Work"},
        "desc": "me @ana with @Ana Lee",
        "text_extra": [_tag("me @ana with @Ana Lee", "@Ana Lee")],
        "create_time": 1764000000,
    }
    row = from_tiktok(item, "Ana Lee said hi to @ana", {}, keep_names=CAFES)
    assert row.body.startswith("me @ana with @Ana Lee"), row.body
    assert "Transcript:\nAna Lee said hi to @ana" in row.body


# --- Unchanged: emails, hidden characters, partial placeholders ------------------------------


def test_task68_social_emails_still_scrubbed() -> None:
    desc = "dm jane.roe@example.com or @janeroe"
    row = _tt(desc, [_tag(desc, "@janeroe")])
    assert "jane.roe@example.com" not in row.body
    assert "[email]" in row.body and "@janeroe" in row.body


@pytest.mark.parametrize("hidden", ["\u200b", "\u00ad", "\u2060", "\ufeff", "\ue000"])
def test_task68_hidden_characters_still_stripped_from_visible_tags(hidden: str) -> None:
    caption = f"with Ja{hidden}ne Roe @jane{hidden}roe"
    row = _ig(caption, [JANE], caption, alt=caption)
    assert hidden not in row.body, ascii(row.body)
    assert row.body.count("with Jane Roe @janeroe") == 3, ascii(row.body)


def test_task68_no_partial_placeholder_in_social_text() -> None:
    caption = "iced latte at @pebblehaus.nyc with @jane.roe.nyc and @cafe...amazing"
    tagged = [{"username": "pebblehaus.nyc", "full_name": "Pebblehaus"},
              {"username": "jane.roe.nyc", "full_name": "Jane Roe"}]  # fmt: skip
    row = _ig(caption, tagged, caption, keep=())
    assert caption in row.body
    assert not re.search(privacy.PARTIAL_PLACEHOLDER, row.body), row.body


# --- Guards: Reddit, blog and review scrubbing are unchanged ---------------------------------


def _comment(author: str, body: str, cid: str) -> dict[str, object]:
    return {"kind": "t1", "data": {"id": cid, "author": author, "body": body, "score": 3,
                                   "parent_id": "t3_p68",
                                   "permalink": f"/r/AskNYC/comments/p68/x/{cid}/"}}  # fmt: skip


def test_task68_guard_reddit_author_names_still_scrubbed() -> None:
    post = {
        "id": "p68",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi? asks beanqueen7",
        "selftext": "I'm beanqueen7. Thanks u/latteluvr and @nycbaristaqueen",
        "author": "beanqueen7",
        "score": 4,
        "created_utc": 1764000000,
    }
    comments = [
        _comment("dogwalker", "Abraco has outlets; agree with Espresso_Ed and Espresso Ed", "k1"),
        _comment("Espresso_Ed", "dogwalker is right about Abraco", "k2"),
    ]
    row = from_reddit(post, comments)
    text = _all_text(row)
    for secret in ("beanqueen7", "latteluvr", "nycbaristaqueen", "Espresso_Ed", "Espresso Ed",
                   "dogwalker"):  # fmt: skip
        assert secret.lower() not in text.lower(), secret
    assert "u/[user]" in row.body
    assert "Abraco has outlets" in row.body


def test_task68_guard_reddit_social_urls_still_trimmed() -> None:
    post = {
        "id": "p68b",
        "subreddit": "AskNYC",
        "title": "Laptop cafes?",
        "selftext": "see https://www.tiktok.com/@latteluvr/video/123 and instagram.com/beanqueen7",
        "author": "asker68",
        "score": 1,
        "created_utc": 1764000000,
    }
    body = from_reddit(post, []).body
    assert "latteluvr" not in body and "beanqueen7" not in body
    assert privacy.scrub_social_urls("instagram.com/beanqueen7") == "instagram.com"


def test_task68_guard_blog_handles_still_scrubbed() -> None:
    md = "# Picks\n\nDevocion has wifi, ask @nycbaristaqueen; BeanCrawler88 account on Instagram"
    body = from_blog("https://blog.example/picks", md, "Picks", None).body
    assert "nycbaristaqueen" not in body and "BeanCrawler88" not in body
    assert "Devocion has wifi" in body


def test_task68_guard_review_names_still_scrubbed() -> None:
    place = {"maps_url": "https://maps.example/place/X", "place_id": "X", "name": "Cafe X"}
    reviews = [
        {"author_name": "Sarah Lee", "text": "Fast wifi, follow @sarahleeeats", "rating": 5,
         "published_at_ms": 1764000000000, "owner_response": {"text": "Thanks Sarah!"}},
    ]  # fmt: skip
    body = from_reviews(place, reviews, 7, fetched_at_ms=1764000000000).body
    assert "Sarah" not in body and "sarahleeeats" not in body
    assert "Fast wifi" in body
