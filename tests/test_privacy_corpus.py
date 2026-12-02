"""Golden privacy corpus for the task 32 harvest converters.

Realistic invented Reddit threads, review batches and TikTok/Instagram posts that
carry known names, handles and email addresses, drawn from all three privacy reviews
(task 32 attempts 1 to 3). Every converter output (body, title, url, raw_meta) must
contain none of the secrets, and the cafe evidence words must survive.

Task 68 (owner decision, 2026-12-02: "i do not care about hiding peoples names"):
on Instagram and TikTok, tagged accounts and other ``@handles`` stay visible as
written, so those cases now list them as text that must survive. The creator's
display name stays visible too (task 68 review round 2); emails and stored ids are
still secrets.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import pytest

from pipeline.harvest.blog import from_blog
from pipeline.harvest.document import DocumentRow
from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.reddit import from_reddit
from pipeline.harvest.reviews import from_reviews
from pipeline.harvest.tiktok import from_tiktok

EVIDENCE = ("wifi", "outlets", "matcha", "coffee", "laptop")


@dataclass(frozen=True)
class Case:
    name: str
    build: Callable[[], DocumentRow]
    secrets: tuple[str, ...]
    keep: tuple[str, ...] = EVIDENCE


def _out(row: DocumentRow) -> str:
    meta = json.dumps(row.raw_meta, ensure_ascii=False)
    return "\n".join([row.body, row.title or "", meta, row.url])


# --- Reddit ---------------------------------------------------------------------------


def _comment(author: str, body: str, cid: str, score: int, parent: str, replies: Any = "") -> Any:
    return {
        "kind": "t1",
        "data": {
            "id": cid,
            "author": author,
            "author_fullname": f"t2_{cid}secret",
            "author_flair_text": "Ridgewood Regular",
            "body": body,
            "score": score,
            "parent_id": parent,
            # The fetched slug comes from the raw title and names a user.
            "permalink": f"/r/AskNYC/comments/p1/shoutout_to_latteluvr_and_beanqueen7/{cid}/",
            "replies": replies,
        },
    }


def _listing(*children: Any) -> Any:
    return {"kind": "Listing", "data": {"children": list(children)}}


def _reddit_thread() -> DocumentRow:
    post = {
        "id": "p1",
        "subreddit": "AskNYC",
        "title": "Shoutout to u/latteluvr and beanqueen7: laptop cafes with wifi and outlets?",
        "selftext": (
            "I'm BeanQueen7 (see [my profile](https://www.reddit.com/user/beanqueen7) and "
            "[here](/user/nightowl_88), also [coolguy42](https://old.reddit.com/u/coolguy42)). "
            "Email me at bean.queen@example.com. Thanks u/coffee\\_fan\\_99 and @nycbaristaqueen. "
            "Need matcha, coffee, wifi and outlets for laptop work."
        ),
        "author": "beanqueen7",
        "author_fullname": "t2_opsecret",
        "author_flair_text": "Bushwick Resident",
        "score": 40,
        "num_comments": 6,
        "created_utc": 1764000000,
    }
    reply = _comment(
        "Espresso_Ed",
        "> beanqueen7 wrote: laptop spot?\n\nEspresso Ed here, espresso\\_ed agrees: outlets "
        "at Devocion, ask Dogwalker or u/ latteluvr or ｕ/fullwidthfan or u\\/escapedfan",
        "k2",
        8,
        "t1_k1",
    )
    top = _comment(
        "dogwalker",
        "Abraco has outlets and fast wifi; thanks Espresso_Ed and Zed_One's tip. "
        "see https://www.reddit.com/user%2Fencodedfan and reddit.com/user/coffee-fan.",
        "k1",
        20,
        "t3_p1",
        _listing(reply),
    )
    common = _comment(
        "coffee", "coffee is good, matcha too, wifi solid; ask Coffee", "k3", 6, "t3_p1"
    )
    gone = _comment("hiddenhank", "[deleted]", "k4", 50, "t3_p1")
    names = _comment(
        "zed_one", "agree with hiddenhank and HIDDENHANK about the wifi", "k5", 4, "t3_p1"
    )
    return from_reddit(post, [top, common, gone, names])


REDDIT_SECRETS = (
    "beanqueen7", "latteluvr", "nightowl_88", "coolguy42", "bean.queen@example.com",
    "coffee_fan_99", "fan\\_99", "nycbaristaqueen", "Espresso_Ed", "Espresso Ed", "espresso_ed",
    "Dogwalker", "fullwidthfan", "escapedfan", "Zed_One", "encodedfan", "coffee-fan",
    "hiddenhank", "t2_", "Ridgewood Regular", "Bushwick Resident",
)  # fmt: skip


def _profile_post() -> DocumentRow:
    return from_reddit(
        {"id": "p2", "subreddit": "u_bob_two", "title": "Cafe list", "author": "bob_two"}, []
    )


# --- Reviews --------------------------------------------------------------------------

_PLACE = {
    "maps_url": "https://www.google.com/maps/place/invented",
    "place_id": "ChIJinvented",
    "name": "Invented Corner Coffee",
    "rating": 4.5,
    "review_count": 99,
}


def _rv(author: str, text: str, reply: str | None = None) -> dict[str, Any]:
    review: dict[str, Any] = {
        "author_name": author,
        "author_photo": "https://maps.example/photo/secretphoto",
        "author_url": "https://www.google.com/maps/contrib/5550001111",
        "text": text,
        "rating": 5,
        "published_at_ms": 1764000000000,
        "review_id": f"id-{len(author)}",
    }
    if reply:
        review["owner_response"] = {"text": reply}
    return review


def _reviews() -> DocumentRow:
    batch = [
        _rv("JOHN DOE", "Great wifi and outlets for my laptop.", "John, thank you so much!"),
        _rv("SARAH LEE", "Fast wifi, good coffee.", "thanks sarah, see you. Sarah - we loved it"),
        _rv("José García", "Lots of outlets.", "Gracias Jose! Garcia family welcome."),
        _rv("Matcha", "The matcha latte was great, wifi fast, outlets everywhere."),
        _rv("Coffee Lover", "Coffee lover heaven, quiet, good wifi."),
        _rv("Wifi", "wifi was fast"),
        _rv("mary-kate o'neil", "Mary-Kate here, great espresso.", "Thanks Mary-Kate and O’Neil!"),
        _rv("Priya Desai", "Came with Tomasz; quiet.", "PRIYA we appreciate you! Priya’s order"),
        _rv("Tomasz Wiśniewski", "Priya and DESAI recommended the coffee"),
        _rv("Will Grace", "I will come back with grace, laptop friendly"),
        _rv("May Chen", "Visited in May, matcha was lovely"),
        _rv("Hannah Bergström · Local Guide", "local coffee", "Thanks Hannah"),
        _rv(
            "Lee Park",
            "follow @leeparkeats or mail lee.park@example.com, "
            "https://www.google.com/maps/contrib/5550001111/reviews",
        ),  # fmt: skip
    ]
    return from_reviews(_PLACE, batch, 1234, fetched_at_ms=1764000000000)


REVIEW_SECRETS = (
    "JOHN", "John", "SARAH", "Sarah", "sarah", "José", "Jose", "García", "Garcia",
    "Mary-Kate", "Neil", "PRIYA", "Priya", "Tomasz", "Wiśniewski", "Hannah", "Bergström",
    "leeparkeats", "lee.park@example.com", "5550001111", "secretphoto", "Desai", "Chen",
)  # fmt: skip
REVIEW_KEEPS = (
    *EVIDENCE,
    "The matcha latte",
    "Coffee lover heaven",
    "wifi was fast",
    "I will come back with grace",
    "Visited in May",
    "local coffee",
)

# --- Social -------------------------------------------------------------------------


def _tiktok() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000001",
        "aweme_type": 150,
        "author": {"unique_id": "WhereToWorkNYC", "nickname": "coffee", "uid": "555000"},
        "desc": "coffee + wifi + outlets w/ @Friend.One and @wheretoworknyc #laptop "
        "dm plain.friend@example.com",
        "text_extra": [{"unique_id": "friend.one"}, {"unique_id": "plainfriend"}],
        "create_time": 1764000000,
    }
    return from_tiktok(
        item, "hey it's plainfriend, matcha time, Coffee here", {"wheretoworknyc": 5}
    )


def _tiktok_nickname() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000002",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Real Name Person"},
        "desc": "laptop coffee wifi outlets matcha with @bestie_secret",
        "image_post_info": {"images": [{"alt_text": "Photo of Real Name Person"}]},
        "text_extra": [{"unique_id": "bestie_secret"}],
        "create_time": 1764000000,
    }
    return from_tiktok(item, "Real Name Person here", {})


def _instagram() -> DocumentRow:
    item = {
        "code": "DInvented01",
        "pk": "3500",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC", "pk": "999"},
        "product_type": "clips",
        "media_type": 2,
        "caption": {
            "text": "Laptop cafes nyc pick: matcha, coffee, wifi, outlets w/ @someone_private, "
            "photo by Dana Kim and @NYCBrew"
        },
        "usertags": {"in": [{"user": {"username": "danak", "full_name": "Dana Kim"}}]},
        "coauthor_producers": [{"username": "coauthor_x", "full_name": "Co Author"}],
        "accessibility_caption": "Photo by Laptop Cafes NYC. Dana Kim and danak at a table.",
        "taken_at": 1764000000,
    }
    return from_instagram(item, {"nycbrew": 9}, transcript="Co Author says the wifi is fast")


def _reddit_profile_subs() -> DocumentRow:
    post = {
        "id": "p3",
        "subreddit": "AskNYC",
        "title": "Quiet laptop spots with wifi?",
        "selftext": "matcha and coffee welcome",
        "author": "asker_one",
        "score": 3,
        "created_utc": 1764000000,
    }
    comment = _comment(
        "helper99",
        "see r/u_helper99 and /r/u_helper99 and r/u_someoneelse, plus "
        "https://www.reddit.com/r/u_helper99/comments/zz/helper99_cafe_list/ and "
        "old.reddit.com/r/U_OtherPerson/ for outlets",
        "k1",
        5,
        "t3_p3",
    )
    removed = _comment("x_removed", "[ Removed by Reddit ]", "k2", 9, "t3_p3")
    modded = _comment("y_removed", "[removed by moderator]", "k3", 9, "t3_p3")
    return from_reddit(post, [comment, removed, modded])


def _reviews_mixed_case() -> DocumentRow:
    batch = [
        _rv("deShawn Miller", "Came with deShawn and DESHAWN for the wifi and outlets."),
        _rv("van der Berg", "laptop and coffee, matcha later", "Thanks Van and vanDer!"),
    ]
    return from_reviews(_PLACE, batch, 1235, fetched_at_ms=1764000000000)


def _tiktok_fullwidth() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000003",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": "laptop coffee wifi outlets matcha w/ \uff20fullwidthfriend "
        "and \uff20wheretoworknyc",
        "text_extra": [{"user_unique_id": "taggedone"}, {"userUniqueId": "taggedtwo"}],
        "create_time": 1764000000,
    }
    return from_tiktok(item, "taggedone and taggedtwo came along", {})


def _reviews_one_word_names() -> DocumentRow:
    batch = [
        _rv("Sunny", "Sunny window seat, quiet, will come back; sunny corner, wifi and outlets."),
        _rv(
            "Will",
            "art on the walls, laptop friendly, coffee and matcha",
            "Thanks Will! WILL rocks",
        ),
        _rv("Art", "art lovers welcome, quiet", "hi art, see you"),
        _rv("Joe", "Joe Coffee is my laptop spot", "Thanks!"),
        _rv("A Google User", "a google user would say: user friendly wifi"),
        _rv("SunnyD_88", "sunnyd_88 says hi"),
    ]
    place = {**_PLACE, "name": "Joe Coffee"}
    return from_reviews(place, batch, 1236, fetched_at_ms=1764000000000)


def _tiktok_one_word_nickname() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000004",
        "author": {"unique_id": "sunnyspots", "nickname": "Sunny"},
        "desc": "sunny corner with outlets, wifi, laptop, coffee, matcha. Sunny here! SUNNY out",
        "create_time": 1764000000,
    }
    return from_tiktok(item, None, {})


def _reddit_message_compose() -> DocumentRow:
    post = {
        "id": "p4",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "DM me: https://www.reddit.com/message/compose/?to=dmmefan or "
        "[here](https://old.reddit.com/message/compose?to=/u/othermsgfan&subject=hi)",
        "author": "asker_two",
        "score": 2,
        "created_utc": 1764000000,
    }
    return from_reddit(post, [])


def _instagram_decorated_names() -> DocumentRow:
    item = {
        "code": "DInvented02",
        "user": {"username": "jessbrews", "full_name": "Jess \U0001f338"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {
            "text": "coffee date with Jess and Sarah, Sarah Lee: matcha, wifi, outlets, laptop. "
            "Sarah's fave seat, SARAH approved. JESS out. \u2728Jess\u2728"
        },
        "usertags": {
            "in": [{"user": {"username": "sarahlee", "full_name": "Sarah Lee \U0001f375"}}]
        },
        "accessibility_caption": "Photo by Jess. and Sarah Lee",
        "taken_at": 1764000000,
    }
    return from_instagram(item, {"jessbrews": 2})


def _reviews_possessive_place() -> DocumentRow:
    batch = [
        _rv("Kim", "Kim's Cafe is great, quiet, wifi and outlets"),
        _rv("Joe Park", "Joe\u2019s Coffee next door is a laptop favourite, matcha too"),
    ]
    place = {**_PLACE, "name": "Kim\u2019s Cafe"}
    return from_reviews(place, batch, 1237, fetched_at_ms=1764000000000)


def _reviews_possessive_place_joe() -> DocumentRow:
    batch = [_rv("Joe", "Joe's Coffee: laptop, wifi, outlets, matcha, coffee")]
    place = {**_PLACE, "name": "Joe's Coffee"}
    return from_reviews(place, batch, 1238, fetched_at_ms=1764000000000)


def _reddit_encoded_compose() -> DocumentRow:
    post = {
        "id": "p5",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "msg https://www.reddit.com/message/compose?to=%2Fu%2Fencodedbob or "
        "/message/compose/?subject=hi&to=%2fU%2fEncodedAmy",
        "author": "asker_three",
        "score": 2,
        "created_utc": 1764000000,
    }
    return from_reddit(post, [])


# --- Task 45: username variants, more social mention forms, bare to= params ---------


def _reddit_username_variants() -> DocumentRow:
    post = {
        "id": "p6",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi and power outlets?",
        "selftext": "Max Power here: need matcha, coffee, wifi and outlets for laptop work.",
        "author": "MaxPower",
        "score": 4,
        "created_utc": 1764000000,
    }
    top = _comment(
        "latte-larry",
        "MAX POWER, try Devocion: power outlets by the window, fast wifi",
        "k1",
        9,
        "t3_p6",
    )
    other = _comment(
        "MaxPower",
        "LatteLarry is right, Latte Larry and lattelarry know their outlets; matcha too",
        "k2",
        5,
        "t1_k1",
    )
    return from_reddit(post, [top, other])


def _tiktok_username_variants() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000005",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": "laptop coffee wifi outlets matcha with Max Power and LatteLarry",
        "text_extra": [{"user_unique_id": "MaxPower"}, {"user_unique_id": "latte.larry"}],
        "create_time": 1764000000,
    }
    return from_tiktok(item, "shoutout to max power and latte larry, power outlets here", {})


def _instagram_username_variants() -> DocumentRow:
    item = {
        "code": "DInvented03",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": "matcha, coffee, wifi, outlets, laptop with LatteLarry and Brew Betty"},
        "usertags": {
            "in": [
                {"user": {"username": "latte_larry", "full_name": ""}},
                {"user": {"username": "BrewBetty", "full_name": ""}},
            ]
        },
        "taken_at": 1764000000,
    }
    return from_instagram(item, {"nycbrew": 9})


_SPACED_TAG_CAPTION = (
    "laptop coffee wifi outlets matcha with @ brewbuddy, @/flatwhitefiona and "
    "@Sam Rivera. seats @ the window"
)


def _tiktok_spaced_and_slashed_mentions() -> DocumentRow:
    start = _SPACED_TAG_CAPTION.index("@Sam Rivera")
    item = {
        "aweme_id": "7700000000000000006",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": _SPACED_TAG_CAPTION,
        # TikTok text_extra mention entries: type 0, with the caption offsets of the
        # rendered mention, which can be a multi-word display name.
        "text_extra": [
            {"type": 0, "user_unique_id": "brewbuddy"},
            {"type": 0, "user_unique_id": "flatwhitefiona"},
            {
                "type": 0,
                "user_unique_id": "samriv_nyc",
                "start": start,
                "end": start + len("@Sam Rivera"),
            },
        ],
        "create_time": 1764000000,
    }
    return from_tiktok(item, None, {})


def _tiktok_untagged_spaced_mentions() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000007",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": "laptop coffee wifi outlets matcha w/ @ oatmilkollie and @/cortadocam, "
        "seats @ the window",
        "create_time": 1764000000,
    }
    return from_tiktok(item, None, {})


def _instagram_spaced_and_slashed_mentions() -> DocumentRow:
    item = {
        "code": "DInvented04",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "clips",
        "media_type": 2,
        "caption": {
            "text": "matcha, coffee, wifi, outlets, laptop w/ @ beanbaron and @/pouroverpenny"
        },
        "usertags": {"in": [{"user": {"username": "beanbaron", "full_name": "Bean Baron"}}]},
        "taken_at": 1764000000,
    }
    return from_instagram(item, {"nycbrew": 9})


def _reddit_bare_encoded_to() -> DocumentRow:
    post = {
        "id": "p7",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "pm link: to=%2Fu%2Fbaretobob or (to=%2fU%2fBareToAmy), thanks",
        "author": "asker_four",
        "score": 2,
        "created_utc": 1764000000,
    }
    return from_reddit(post, [])


def _tiktok_spaced_mention_of_a_place() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000008",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": "laptop coffee wifi outlets matcha: meet @ Devocion with @ lattelucy_9",
        "create_time": 1764000000,
    }
    return from_tiktok(item, None, {})


def _instagram_tagged_name_after_tag() -> DocumentRow:
    item = {
        "code": "DInvented05",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        # The tag is rendered as the display name; the surname is lowercase.
        "caption": {"text": "matcha, coffee, wifi, outlets, laptop with @Tess quillon"},
        "usertags": {"in": [{"user": {"username": "tessq_nyc", "full_name": "Tess Quillon"}}]},
        "taken_at": 1764000000,
    }
    return from_instagram(item, {"nycbrew": 9})


def _reddit_account_named_without_at() -> DocumentRow:
    post = {
        "id": "p8",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "Devocion is a great spot for laptop work.",
        "author": "asker_five",
        "score": 2,
        "created_utc": 1764000000,
    }
    top = _comment(
        "helper_five",
        "Studynookfinder\n\n is a great account that finds cute study spots; "
        "Quiet_corner_queen's account too, and follow latte_loop_nyc on tiktok for wifi tips. "
        "I saw it on tiktok.",
        "k1",
        3,
        "t3_p8",
    )
    return from_reddit(post, [top])


def _blog_account_named_without_at() -> DocumentRow:
    markdown = (
        "# Laptop cafes in NYC\n\n"
        "Devocion is a great spot: wifi, outlets, matcha and coffee for laptop work.\n\n"
        "Tip from BeanCrawler88 account on Instagram, and Studynookfinder is a good "
        "account for more."
    )
    return from_blog("https://blog.example/laptop-cafes", markdown, "Laptop cafes", None)


_BUSINESS_TAG_CAPTION = (
    "laptop coffee wifi outlets matcha at @Doughly Daze NYC and @Crumbo Marco PO"
)


def _tiktok_tagged_business_names() -> DocumentRow:
    first = _BUSINESS_TAG_CAPTION.index("@Doughly")
    second = _BUSINESS_TAG_CAPTION.index("@Crumbo")
    item = {
        "aweme_id": "7700000000000000009",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": _BUSINESS_TAG_CAPTION,
        "text_extra": [
            {
                "type": 0,
                "user_unique_id": "doughlydaze",
                "start": first,
                "end": first + len("@Doughly Daze NYC"),
            },
            {
                "type": 0,
                "user_unique_id": "crumbomarco",
                "start": second,
                "end": second + len("@Crumbo Marco PO"),
            },
        ],
        "create_time": 1764000000,
    }
    return from_tiktok(item, "shoutout @Doughly Daze nyc and @Crumbo Marco po", {})


_VENUE_CAPTION = "📍 Crumbly Crust Ko\n\nlaptop coffee wifi outlets matcha\n@Crumbly Crust NYC "


def _tiktok_tagged_venue(keep_names: tuple[str, ...] = ("Crumbly Crust NYC",)) -> DocumentRow:
    """Task 66: the tag is kept only as a known cafe (task 64 rule (a))."""
    start = _VENUE_CAPTION.index("@Crumbly")
    item = {
        "aweme_id": "7700000000000000010",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": _VENUE_CAPTION,
        "text_extra": [
            {
                "type": 0,
                "user_unique_id": "crumblycrustko",
                "start": start,
                "end": start + len("@Crumbly Crust NYC"),
            }
        ],
        "create_time": 1764000000,
    }
    return from_tiktok(
        item, "we went to Crumbly Crust Ko for the salt bread", {}, keep_names=keep_names
    )


def _tiktok_tagged_unknown_venue() -> DocumentRow:
    """Task 66: a tag not kept under task 64 is a person, scrubbed by its parts."""
    return _tiktok_tagged_venue(keep_names=())


_PERSON_CAPTION = (
    "📍 Maison Pebble\nlaptop coffee wifi outlets matcha with @Sam Rivera. Sam loved it, "
    "RIVERA approved"
)


def _tiktok_tagged_person() -> DocumentRow:
    start = _PERSON_CAPTION.index("@Sam")
    item = {
        "aweme_id": "7700000000000000011",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": _PERSON_CAPTION,
        "text_extra": [
            {
                "type": 0,
                "user_unique_id": "samriv_nyc",
                "start": start,
                "end": start + len("@Sam Rivera"),
            }
        ],
        "create_time": 1764000000,
    }
    return from_tiktok(item, "Sam says Maison Pebble has fast wifi", {})


def _instagram_tagged_person_and_venue() -> DocumentRow:
    item = {
        "code": "DInvented06",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {
            "text": "📍 Maison Pebble\nmatcha, coffee, wifi, outlets, laptop with @Sam Rivera "
            "at Maison Pebble. Sam loved it, Rivera too"
        },
        # Round 6: tagged names are always scrubbed, so the venue is not tagged here.
        "usertags": {"in": [{"user": {"username": "samriv_nyc", "full_name": "Sam Rivera"}}]},
        "taken_at": 1764000000,
    }
    return from_instagram(
        item,
        {"nycbrew": 9},
        transcript="Sam Rivera says Maison Pebble rocks",
        keep_names=["Maison Pebble"],
    )


def _reddit_possessive_account() -> DocumentRow:
    post = {
        "id": "p9",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "Ralphie_99's page on instagram lists them; coffee's page on ig too.",
        "author": "asker_six",
        "score": 2,
        "created_utc": 1764000000,
    }
    return from_reddit(post, [])


# Tagged people with decorated, lowercase, accented, all-caps or one-word display names:
# every shape is scrubbed outside the @ tag too (round-2 review).
_PERSON_SHAPES = [
    ("maya chen", "maya_c", "maya chen loved the cortado", ("maya chen",)),
    ("Maya", "mayac", "Maya loved the cortado", ("Maya",)),
    ("Maya \u2728", "mayac2", "Maya loved the cortado", ("Maya",)),
    ("Priya | NYC Food", "priyaeats", "Priya loved it", ("Priya",)),
    ("Priya Shah \U0001f375 NYC eats", "priyashah", "Priya Shah loved it", ("Priya", "Shah")),
    ("Priya Shah | Coffee", "pshah", "Priya and Shah loved it", ("Priya", "Shah")),
    ("DeShawn Lewis", "dlewis", "DeShawn loved it, Lewis too", ("DeShawn", "Lewis")),
    ("Sean O'Brien", "seanob", "Sean loved it, O'Brien approved", ("Sean", "O'Brien")),
    ("JEAN LUC PICARD", "jlp", "Jean-Luc ordered it. JEAN LUC PICARD", ("Jean", "Luc", "PICARD")),
    (
        "Ana Mar\u00eda L\u00f3pez Garc\u00eda",
        "anamlg",
        "Ana and L\u00f3pez loved it",
        ("Ana", "L\u00f3pez"),
    ),
    ("\u2728Maya Chen\u2728", "mchen1", "Maya Chen loved it, Maya too", ("Maya", "Chen")),
    ("\U0001f338 Maya Chen", "mchen2", "Maya loved it, Chen too", ("Maya", "Chen")),
    ("Maya Eats NYC", "mayaeats", "Maya loved the cortado", ("Maya",)),
    ("Maya Brooklyn", "mayabk", "Maya loved the cortado", ("Maya",)),
    # Round 4 reviewer shapes.
    ("Maya Chen", "mchen3", "Cortados with Maya Chen \U0001f4cd Cafe Kitsune", ("Maya", "Chen")),
    ("Joe Rivera", "jriv", "\U0001f4cd Joe Coffee, Union Sq. Rivera and Joe", ("Rivera", "Joe")),
    ("Rose Park", "rpark", "\U0001f4cd Rose Bakery. Rose and Park loved it", ("Rose", "Park")),
    ("Maya \U0001f338 Chen", "mchen4", "Maya Chen and Chen came", ("Maya", "Chen")),
    ("Kim (Jiwoo) Park", "kjpark", "Kim, Jiwoo and Park loved it", ("Kim", "Jiwoo", "Park")),
]


def _person_shape_post(full_name: str, username: str, text: str) -> Callable[[], DocumentRow]:
    def build() -> DocumentRow:
        item = {
            "code": "DInventedP" + str(len(full_name)),
            "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
            "product_type": "feed",
            "media_type": 1,
            "caption": {"text": f"matcha, coffee, wifi, outlets, laptop with @{username}. {text}"},
            "usertags": {"in": [{"user": {"username": username, "full_name": full_name}}]},
            "taken_at": 1764000000,
        }
        return from_instagram(item, {"nycbrew": 9}, transcript=text)

    return build


# Phrases with "on tiktok/instagram/ig" that are not account names.
_ON_PLATFORM_PROSE = (
    "they post hours on ig",
    "croissants on tiktok",
    "their menu on instagram",
    "the line on tiktok",
    "wait on tiktok",
    "pics on ig",
    "photos on ig",
    "reservations on ig",
    "deals on ig",
    "updates on ig",
    "so hyped on tiktok",
    "overhyped on tiktok",
    "huge on tiktok",
    "everywhere on tiktok",
    "reviewed on tiktok",
    "recommended on tiktok",
    "mentioned on tiktok",
    "known on tiktok",
    "announced on tiktok",
    "closed on tiktok",
    "all over on tiktok",
    "the hype on tiktok",
    "the menu is on instagram",
    "follow along on tiktok",
    "find hours on ig",
)
_AT_PROSE = (
    "10% off @ checkout",
    "free wifi @ every table",
    "open til 7 @ weekends",
    # Round 5: NYC places after "@ ".
    "latte @ union square",
    "@ williamsburg",
    "@ soho",
    "@ bryant park",
    "@ nolita",
)


def _reddit_on_platform_prose() -> DocumentRow:
    post = {
        "id": "p10",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "; ".join((*_ON_PLATFORM_PROSE, *_AT_PROSE))
        + "; follow latte_loop_nyc on tiktok",
        "author": "asker_seven",
        "score": 2,
        "created_utc": 1764000000,
    }
    return from_reddit(post, [])


def _tiktok_on_platform_prose() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000012",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": "laptop coffee wifi outlets matcha: "
        + "; ".join((*_ON_PLATFORM_PROSE, *_AT_PROSE)),
        "create_time": 1764000000,
    }
    return from_tiktok(item, None, {})


def _blog_on_platform_prose() -> DocumentRow:
    markdown = "# Laptop cafes\n\nwifi, outlets, matcha, coffee, laptop. " + "; ".join(
        _ON_PLATFORM_PROSE
    )
    return from_blog("https://blog.example/prose", markdown, None, None)


def _instagram_name_like_cafes() -> DocumentRow:
    # Round 5: cafe names that share words with people must not protect them.
    item = {
        "code": "DInvented07",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": "matcha, coffee, wifi, outlets, laptop with Sarah and Michael Brown"},
        "usertags": {
            "in": [
                {"user": {"username": "joe", "full_name": "Sarah Lee"}},
                {"user": {"username": "partners", "full_name": "Michael Brown"}},
            ]
        },
        "taken_at": 1764000000,
    }
    return from_instagram(
        item,
        {"nycbrew": 9},
        transcript="Sarah's fave; joe and partners said Brown agreed",
        keep_names=["Sarah's", "Maya", "Michael's", "Brown", "Joe Coffee", "Partners Coffee"],
    )


_FIRST_NAME_CAFES = ["COCO", "ANGELINA", "CARMELA", "FIORELLA", "ALITA"]


def _instagram_first_name_cafes() -> DocumentRow:
    # Round 6: cafes named like people (COCO, ANGELINA) never protect tagged people.
    item = {
        "code": "DInvented08",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {
            "text": "matcha, coffee, wifi, outlets, laptop: brunch with Coco today. "
            "Angelina and I loved it, thanks coco"
        },
        "usertags": {
            "in": [
                {"user": {"username": "coco", "full_name": "Coco"}},
                {"user": {"username": "angie_22", "full_name": "Angelina"}},
            ]
        },
        "taken_at": 1764000000,
    }
    return from_instagram(item, {"nycbrew": 9}, keep_names=_FIRST_NAME_CAFES)


def _reddit_first_name_cafes() -> DocumentRow:
    post = {
        "id": "p11",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "Coco said the latte was great",
        "author": "Coco",
        "score": 2,
        "created_utc": 1764000000,
    }
    return from_reddit(post, [_comment("angelina", "agree with angelina", "k1", 1, "t3_p11")],
                       keep_names=_FIRST_NAME_CAFES)  # fmt: skip


# Reddit prose naming cafes that main keeps (round 6): no --cafes needed.
_REDDIT_CAFE_PROSE = (
    "studying @ think coffee all day",
    "cortado @ la cabra was perfect",
    "meet @ joe coffee",
    "Blue Bottle is on instagram",
    "follow devocion on ig for hours",
    "Cafe Grumpy's account posts the menu",
    "oat latte @ partners coffee",
    "sat @ the window",
    "laptop friendly @ variety",
)


def _reddit_cafe_prose() -> DocumentRow:
    post = {
        "id": "p12",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi, outlets, matcha and coffee?",
        "selftext": "; ".join(_REDDIT_CAFE_PROSE),
        "author": "asker_eight",
        "score": 2,
        "created_utc": 1764000000,
    }
    return from_reddit(post, [])


def _tiktok_edge_underscore_nickname() -> DocumentRow:
    # Round 7: edge-underscore display names are scrubbed as on main.
    item = {
        "aweme_id": "7700000000000000013",
        "author": {"unique_id": "wheretoworknyc", "nickname": "sarah_"},
        "desc": "laptop coffee wifi outlets matcha: hi from sarah_! SARAH_ here",
        "create_time": 1764000000,
    }
    return from_tiktok(item, None, {})


def _instagram_edge_underscore_tagged_name() -> DocumentRow:
    item = {
        "code": "DInvented09",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": "matcha, coffee, wifi, outlets, laptop with jess_ and JESS_"},
        "usertags": {"in": [{"user": {"username": "jessbrews9", "full_name": "jess_"}}]},
        "taken_at": 1764000000,
    }
    return from_instagram(item, {"nycbrew": 9}, transcript="Jess_ says hi")


def _tiktok_stopword_handle_display_name() -> DocumentRow:
    item = {
        "aweme_id": "7700000000000000014",
        "author": {"unique_id": "wheretoworknyc", "nickname": "coffee_lover"},
        "desc": "laptop coffee wifi outlets matcha by coffee_lover and COFFEE_LOVER",
        "create_time": 1764000000,
    }
    return from_tiktok(item, None, {})


def _sc_reply(author: str, body: str, cid: str, parent: str, items: Any = None) -> Any:
    """A comment in the scrapecreators shape: flat, replies as ``{"items": [...]}``."""
    reply: dict[str, Any] = {
        "id": cid,
        "author": author,
        "author_fullname": f"t2_{cid}secret",
        "author_flair_text": "Astoria Regular",
        "body": body,
        "score": 3,
        "parent_id": parent,
        "permalink": f"/r/AskNYC/comments/p10/thanks_mossmocha/{cid}/",
    }
    if items is not None:
        reply["replies"] = {"items": items, "more": None}
    return reply


def _reddit_items_replies() -> DocumentRow:
    """Task 47: replies in the ``items`` shape, three levels deep."""
    post = {
        "id": "p10",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi and outlets?",
        "selftext": "Need coffee and matcha too.",
        "author": "asker_ten",
        "score": 5,
        "created_utc": 1764000000,
    }
    deepest = _sc_reply(
        "mossmocha",
        "rainproof corner seats; ask u/hiddenharriet or BrewBuddy_77 for the code",
        "k13",
        "t1_k12",
        [],
    )
    gone = _sc_reply("[deleted]", "[removed]", "k12", "t1_k11", [deepest])
    middle = _sc_reply("BrewBuddy_77", "the outlets are by the stairs", "k11", "t1_k10", [gone])
    top = _sc_reply("tablehopper", "Devocion has wifi", "k10", "t3_p10", [middle])
    # Names reply authors without u/: only scrubbed once replies are read.
    other = _sc_reply(
        "plainposter", "thanks brewbuddy_77 and MossMocha for the laptop tips", "k14", "t3_p10"
    )
    return from_reddit(post, [top, other])


CASES = [
    Case(
        "task47 reddit items-shape nested replies",
        _reddit_items_replies,
        (
            "mossmocha",
            "MossMocha",
            "BrewBuddy_77",
            "brewbuddy_77",
            "hiddenharriet",
            "tablehopper",
            "plainposter",
            "asker_ten",
            "t2_",
            "Astoria Regular",
            "k12/",
        ),
        (*EVIDENCE, "rainproof corner seats", "outlets are by the stairs"),
    ),
    Case(
        "task68 tiktok edge-underscore nickname stays visible",
        _tiktok_edge_underscore_nickname,
        ("[name]", "[user]"),
        (*EVIDENCE, "hi from sarah_! SARAH_ here"),
    ),
    Case(
        "task68 instagram edge-underscore tagged name stays visible",
        _instagram_edge_underscore_tagged_name,
        ("[name]", "[user]"),
        (*EVIDENCE, "with jess_ and JESS_", "Jess_ says hi"),
    ),
    Case(
        "task68 tiktok handle-style display name stays visible",
        _tiktok_stopword_handle_display_name,
        ("[name]", "[user]"),
        (*EVIDENCE, "by coffee_lover and COFFEE_LOVER"),
    ),
    Case(
        "task68 instagram tagged first names stay visible",
        _instagram_first_name_cafes,
        ("[name]", "[user]"),
        (*EVIDENCE, "brunch with Coco today", "Angelina and I loved it", "thanks coco"),
    ),
    Case(
        "task45 reddit first-name cafes do not protect authors",
        _reddit_first_name_cafes,
        ("Coco", "angelina"),
    ),
    Case(
        "task45 reddit cafe prose survives without --cafes",
        _reddit_cafe_prose,
        (),
        (*EVIDENCE, *_REDDIT_CAFE_PROSE),
    ),
    Case(
        "task68 instagram tagged names like cafes stay visible",
        _instagram_name_like_cafes,
        ("[name]", "[user]"),
        (*EVIDENCE, "with Sarah and Michael Brown", "Sarah's fave; joe and partners said Brown"),
    ),
    *(
        Case(
            f"task68 tagged person shape stays visible {name!r}",
            _person_shape_post(name, user, text),
            ("[name]", "[user]"),
            (*EVIDENCE, f"@{user}", f"Transcript:\n{text}", *secrets),
        )
        for name, user, text, secrets in _PERSON_SHAPES
    ),
    Case(
        "task45 reddit on-platform prose survives",
        _reddit_on_platform_prose,
        ("latte_loop_nyc",),
        (*EVIDENCE, *_ON_PLATFORM_PROSE, *_AT_PROSE),
    ),
    Case(
        "task45 tiktok on-platform prose survives",
        _tiktok_on_platform_prose,
        (),
        (*EVIDENCE, *_ON_PLATFORM_PROSE, *_AT_PROSE),
    ),
    Case(
        "task45 blog on-platform prose survives",
        _blog_on_platform_prose,
        (),
        (*EVIDENCE, *_ON_PLATFORM_PROSE),
    ),
    Case(
        # Task 66: the venue is a known cafe, so its tag is kept whole (task 64).
        "task45 tiktok tagged venue keeps pin line and transcript",
        _tiktok_tagged_venue,
        ("@[user]", "[user] Crust", "[name]", "crumblycrustko"),
        (*EVIDENCE, "📍 Crumbly Crust Ko", "went to Crumbly Crust Ko", "@Crumbly Crust NYC"),
    ),
    Case(
        # Task 68: a tagged venue that is not a known cafe stays visible as written.
        "task68 tiktok tagged unknown venue stays visible",
        _tiktok_tagged_unknown_venue,
        ("@[user]", "[name]"),
        (
            *EVIDENCE,
            "📍 Crumbly Crust Ko",
            "@Crumbly Crust NYC",
            "went to Crumbly Crust Ko",
            "salt bread",
        ),
    ),
    Case(
        # Task 68: a tagged person stays visible as written.
        "task68 tiktok tagged person stays visible",
        _tiktok_tagged_person,
        ("@[user]", "[name]"),
        (
            *EVIDENCE,
            "📍 Maison Pebble",
            "with @Sam Rivera. Sam loved it, RIVERA approved",
            "Sam says Maison Pebble has fast wifi",
        ),
    ),
    Case(
        "task68 instagram tagged person and untagged venue stay visible",
        _instagram_tagged_person_and_venue,
        ("@[user]", "[name]"),
        (
            *EVIDENCE,
            "📍 Maison Pebble",
            "with @Sam Rivera at Maison Pebble. Sam loved it, Rivera",
            "Sam Rivera says Maison Pebble rocks",
        ),
    ),
    Case(
        "task45 reddit possessive account names",
        _reddit_possessive_account,
        ("Ralphie", "'@[user]"),
        (*EVIDENCE, "@[user]'s page on instagram", "coffee's page on ig"),
    ),
    Case(
        "task45 reddit account named without @",
        _reddit_account_named_without_at,
        ("Studynookfinder", "Quiet_corner_queen", "latte_loop_nyc"),
        (*EVIDENCE, "Devocion is a great spot", "saw it on tiktok", "follow @[user] on tiktok"),
    ),
    Case(
        "task45 blog account named without @",
        _blog_account_named_without_at,
        ("BeanCrawler88", "Studynookfinder"),
        (*EVIDENCE, "Devocion is a great spot"),
    ),
    Case(
        "task68 tiktok tagged business display names stay visible",
        _tiktok_tagged_business_names,
        ("@[user]", "[name]"),
        (
            *EVIDENCE,
            "at @Doughly Daze NYC and @Crumbo Marco PO",
            "shoutout @Doughly Daze nyc and @Crumbo Marco po",
        ),
    ),
    Case(
        "task68 tiktok spaced mention of a place and a handle stay visible",
        _tiktok_spaced_mention_of_a_place,
        ("@[user]",),
        (*EVIDENCE, "meet @ Devocion with @ lattelucy_9"),
    ),
    Case(
        "task68 instagram tagged name surname after the tag stays visible",
        _instagram_tagged_name_after_tag,
        ("@[user]", "[name]"),
        (*EVIDENCE, "laptop with @Tess quillon"),
    ),
    Case(
        "task45 reddit camelcase and joined username variants",
        _reddit_username_variants,
        ("Max Power", "MAX POWER", "MaxPower", "LatteLarry", "Latte Larry", "lattelarry"),
        (*EVIDENCE, "power outlets by the window"),
    ),
    Case(
        "task68 tiktok tagged username variants stay visible",
        _tiktok_username_variants,
        ("[user]", "[name]"),
        (
            *EVIDENCE,
            "with Max Power and LatteLarry",
            "shoutout to max power and latte larry, power outlets here",
        ),
    ),
    Case(
        "task68 instagram tagged username variants stay visible",
        _instagram_username_variants,
        ("[user]", "[name]"),
        (*EVIDENCE, "laptop with LatteLarry and Brew Betty"),
    ),
    Case(
        "task68 tiktok spaced, slashed and multi-word tagged mentions stay visible",
        _tiktok_spaced_and_slashed_mentions,
        ("[user]", "[name]"),
        (*EVIDENCE, "with @ brewbuddy, @/flatwhitefiona and @Sam Rivera. seats @ the window"),
    ),
    Case(
        "task68 tiktok untagged spaced and slashed mentions stay visible",
        _tiktok_untagged_spaced_mentions,
        ("[user]",),
        (*EVIDENCE, "w/ @ oatmilkollie and @/cortadocam, seats @ the window"),
    ),
    Case(
        "task68 instagram spaced and slashed mentions stay visible",
        _instagram_spaced_and_slashed_mentions,
        ("[user]", "[name]"),
        (*EVIDENCE, "laptop w/ @ beanbaron and @/pouroverpenny"),
    ),
    Case(
        "task45 reddit bare url-encoded to= params",
        _reddit_bare_encoded_to,
        ("baretobob", "BareToAmy"),
    ),
    Case(
        # Task 68: the tagged Sarah and the creator's own name both stay visible.
        "task68 instagram decorated creator and tagged names visible",
        _instagram_decorated_names,
        ("[name]", "[user]"),
        (
            *EVIDENCE,
            "coffee date with Jess and Sarah",
            "JESS out. \u2728Jess\u2728",
            "Photo by Jess. and Sarah Lee",
            "and Sarah, Sarah Lee: matcha",
            "Sarah's fave seat",
            "SARAH approved",
            "and Sarah Lee",
        ),
    ),
    Case(
        "reviews possessive place name",
        _reviews_possessive_place,
        ("Park", "Joe"),  # Joe is not part of this place's name
        (*EVIDENCE, "Kim's Cafe is great"),
    ),
    Case(
        "reviews possessive place name joe",
        _reviews_possessive_place_joe,
        (),
        (*EVIDENCE, "Joe's Coffee:"),
    ),
    Case(
        "reddit url-encoded compose links",
        _reddit_encoded_compose,
        ("encodedbob", "EncodedAmy", "compose"),
    ),
    Case(
        "reviews one-word names, place name, anonymous",
        _reviews_one_word_names,
        ("Thanks Will", "WILL rocks", "hi art", "Sunny window", "SunnyD_88", "sunnyd_88"),
        (
            *EVIDENCE,
            "will come back",
            "sunny corner",
            "art on the walls",
            "art lovers",
            "Joe Coffee is my laptop spot",
            "a google user would say",
            "user friendly",
        ),
    ),
    Case(
        "task68 tiktok one-word nickname stays visible",
        _tiktok_one_word_nickname,
        ("[name]",),
        (*EVIDENCE, "sunny corner with outlets", "Sunny here! SUNNY out"),
    ),
    Case(
        "reddit message compose links",
        _reddit_message_compose,
        ("dmmefan", "othermsgfan", "compose"),
    ),
    Case("reddit thread", _reddit_thread, REDDIT_SECRETS),
    Case(
        "reddit profile subreddits and removed comments",
        _reddit_profile_subs,
        ("helper99", "someoneelse", "OtherPerson", "u_", "Removed by", "removed by", "k2/", "k3/"),
    ),
    Case(
        "reviews with lowercase-start names",
        _reviews_mixed_case,
        ("deShawn", "DESHAWN", "Miller", "Berg"),
    ),
    Case(
        "task68 tiktok fullwidth handle normalised and tag keys visible",
        _tiktok_fullwidth,
        ("\uff20", "[user]"),
        (
            *EVIDENCE,
            "w/ @fullwidthfriend and @wheretoworknyc",
            "taggedone and taggedtwo came along",
        ),
    ),
    Case("review batch", _reviews, REVIEW_SECRETS, REVIEW_KEEPS),
    Case(
        "tiktok common-word nickname",
        _tiktok,
        ("plain.friend@example.com", "555000", "[user]"),
        (
            *EVIDENCE,
            "coffee + wifi",
            "@wheretoworknyc",
            "Coffee here",
            "w/ @Friend.One and",
            "it's plainfriend",
        ),
    ),
    Case(
        "task68 tiktok real nickname and tagged handle visible",
        _tiktok_nickname,
        ("[name]", "[user]"),
        (
            *EVIDENCE,
            "matcha with @bestie_secret",
            "Photo of Real Name Person",
            "Real Name Person here",
        ),
    ),
    Case(
        "instagram",
        _instagram,
        ("999", "[user]"),
        (
            *EVIDENCE,
            "Laptop cafes nyc pick",
            "Laptop Cafes NYC",
            "@NYCBrew",
            "w/ @someone_private, photo by Dana Kim and",
            "Dana Kim and danak at a table",
            "Co Author says the wifi is fast",
        ),
    ),
]


@pytest.mark.parametrize("case", CASES, ids=[c.name for c in CASES])
def test_privacy_corpus_no_secret_survives(case: Case) -> None:
    text = _out(case.build())
    leaked = [s for s in case.secrets if s in text]
    assert not leaked, f"{case.name}: {leaked}"


@pytest.mark.parametrize("case", CASES, ids=[c.name for c in CASES])
def test_privacy_corpus_cafe_evidence_survives(case: Case) -> None:
    text = _out(case.build())
    lost = [k for k in case.keep if k.lower() not in text.lower()]
    assert not lost, f"{case.name}: {lost}"


def test_privacy_corpus_reddit_permalinks_have_no_fetched_slug() -> None:
    row = _reddit_thread()
    links = row.raw_meta["comment_permalinks"]
    assert isinstance(links, list) and links
    for link in links:
        assert "beanqueen7" not in link and "latteluvr" not in link
        assert link.startswith("https://www.reddit.com/r/AskNYC/comments/p1/")


def test_privacy_corpus_profile_posts_are_refused() -> None:
    with pytest.raises(ValueError):
        _profile_post()
