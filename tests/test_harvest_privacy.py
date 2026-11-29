"""Task 32 review fixes: hostile-fixture privacy cases and the smaller converter rules.

Reddit: profile urls, markdown link targets, ``U/`` mentions, bare names of other
commenters and the poster's own name are all replaced with ``u/[user]``. Reviews:
every reviewer's name is scrubbed from every entry and owner response, without
eating ordinary words. Also the TikTok ``aweme_type`` fallback, reply markers,
blog link lists, NUL/surrogate cleaning and Instagram transcript lookup.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pipeline.harvest.blog import from_blog
from pipeline.harvest.document import canonical_url
from pipeline.harvest.reddit import from_reddit
from pipeline.harvest.reviews import from_reviews
from pipeline.harvest.tiktok import from_tiktok
from tests.harvest_support import all_text, load_json, sha256_hex
from tests.test_harvest_prepare import _args, _run


def _c(body: str, author: str, cid: str, score: int = 5, parent: str = "t3_abc123") -> Any:
    return {
        "kind": "t1",
        "data": {
            "id": cid,
            "author": author,
            "author_flair_text": "Brooklyn Flair",
            "body": body,
            "score": score,
            "parent_id": parent,
            "permalink": f"/r/AskNYC/comments/abc123/slug/{cid}/",
            "replies": "",
        },
    }


def _listing(*children: Any) -> Any:
    return {"kind": "Listing", "data": {"children": list(children)}}


def _post(selftext: str = "", title: str = "Best cafe?") -> Any:
    return {
        "id": "abc123",
        "subreddit": "AskNYC",
        "title": title,
        "selftext": selftext,
        "author": "alicebee",
        "score": 10,
        "num_comments": 5,
        "created_utc": 1700000000,
    }


def _reddit_text(post: Any, comments: Any) -> str:
    return all_text(from_reddit(post, comments))


def test_task32_reddit_profile_urls_are_scrubbed() -> None:
    post = _post(
        "see https://www.reddit.com/user/someoneelse/ and reddit.com/u/thirdperson "
        "and old.reddit.com/u/fourthperson"
    )
    text = _reddit_text(post, [])
    for name in ("someoneelse", "thirdperson", "fourthperson"):
        assert name not in text
    assert "u/[user]" in text


def test_task32_reddit_markdown_link_target_is_scrubbed() -> None:
    comment = _c("[u/coffeefan](https://www.reddit.com/user/coffeefan) is right", "x1x", "c1")
    text = _reddit_text(_post(), [comment])
    assert "coffeefan" not in text.lower()


def test_task32_reddit_uppercase_u_mention_is_scrubbed() -> None:
    text = _reddit_text(_post(), [_c("also U/Coffeefan and /U/coffee-fan agree", "x1x", "c1")])
    assert "coffeefan" not in text.lower()
    assert "coffee-fan" not in text.lower()


def test_task32_reddit_bare_name_of_another_commenter_is_scrubbed() -> None:
    reply = _c("> Dogwalker wrote: try Devocion\n\nyes BOBCAT99!", "bobcat99", "c2", 3, "t1_c1")
    top = _c("agree with bobcat99 above", "dogwalker", "c1", 9)
    top["data"]["replies"] = _listing(reply)
    text = _reddit_text(_post(), [top])
    assert "bobcat99" not in text.lower()
    assert "dogwalker" not in text.lower()
    assert "agree with u/[user] above" in text


def test_task32_reddit_poster_name_in_selftext_and_title_is_scrubbed() -> None:
    text = _reddit_text(_post("I'm alicebee, hi", title="alicebee asks: best cafe?"), [])
    assert "alicebee" not in text.lower()


def test_task32_reddit_deleted_comment_author_is_still_scrubbed() -> None:
    gone = _c("[removed]", "hiddenhank", "c1", 50)
    other = _c("hiddenhank had it right", "x1x", "c2")
    text = _reddit_text(_post(), [gone, other])
    assert "hiddenhank" not in text.lower()


def test_task32_reddit_automoderator_and_ordinary_words_survive() -> None:
    comment = _c("the AutoModerator removed it, the cafe is quiet", "AutoModerator", "c1")
    body = from_reddit(_post(), [comment]).body
    assert "AutoModerator removed it, the cafe is quiet" in body


def test_task32_reddit_reply_names_its_kept_parent() -> None:
    reply = _c("agreed", "x2x", "c2", 3, "t1_c1")
    top = _c("try Abraco", "x1x", "c1", 9)
    top["data"]["replies"] = _listing(reply)
    body = from_reddit(_post(), [top]).body
    assert "(+3) ↳c1 agreed" in body
    assert "(+9) try Abraco" in body


def _review(name: str, text: str, response: str | None = None) -> dict[str, Any]:
    return {
        "author_name": name,
        "text": text,
        "rating": 4,
        "published_at_ms": 1730000000000,
        "owner_response": {"text": response} if response else None,
    }


_PLACE = {"maps_url": "https://maps.example/place/X", "place_id": "X", "rating": 4.5}


def test_task32_reviews_cross_review_names_are_scrubbed() -> None:
    reviews = [
        _review("Will Grace", "Sarah K. agreed with me.", "Thanks will grace!"),
        _review("Sarah K.", "Like WILL GRACE said, good coffee. Grace was lovely."),
    ]
    row = from_reviews(_PLACE, reviews, 7)
    text = all_text(row)
    assert "Sarah K." not in text
    assert "will grace" not in text.lower()
    assert "Grace was" not in text
    assert row.content_hash == sha256_hex(row.body)


def test_task32_reviews_ordinary_words_matching_name_parts_survive() -> None:
    reviews = [
        _review("Will Grace", "I will come back."),
        _review("Coffee Lover", "The coffee was great."),
    ]
    body = from_reviews(_PLACE, reviews, 7).body
    assert "I will come back." in body
    assert "The coffee was great." in body


def test_task32_reviews_contributor_profile_links_are_dropped() -> None:
    reviews = [_review("Ann Bee", "see https://www.google.com/maps/contrib/123456/reviews ok")]
    body = from_reviews(_PLACE, reviews, 7).body
    assert "123456" not in body


def test_task32_tiktok_aweme_type_150_is_a_photo_without_image_post_info() -> None:
    item = load_json("tiktok_user_videos.json")["aweme_list"][0]
    del item["image_post_info"]
    row = from_tiktok(item, None, {})
    assert row.media_kind == "photo"
    assert row.url == "https://www.tiktok.com/@wheretoworknyc/photo/7712591503838776589"


def test_task32_tiktok_short_links_fall_through_unresolved() -> None:
    assert canonical_url("https://vm.tiktok.com/ZMabc/?x=1") == "https://vm.tiktok.com/ZMabc"


def test_task32_blog_keeps_link_lists_inside_the_article() -> None:
    markdown = (
        "[Skip to content](#main)\n\n# Picks\n\nOur favourites:\n\n"
        "- [Abraco](https://abraco.example/)\n- [Devocion](https://devocion.example/)\n\n"
        "Both have outlets.\n\n[Privacy](https://x.example/privacy)\n"
    )
    body = from_blog("https://blog.example/picks", markdown, "Picks", None).body
    assert "- [Abraco](https://abraco.example/)" in body
    assert "- [Devocion](https://devocion.example/)" in body
    assert "Skip to content" not in body
    assert "Privacy" not in body


def test_task32_nul_and_lone_surrogates_are_stripped_not_fatal() -> None:
    data = load_json("reddit_post_comments.json")
    data["post"]["selftext"] = "bad \x00 char and \ud800 surrogate"
    row = from_reddit(data["post"], data["comments"])
    assert "\x00" not in row.body
    assert "\ud800" not in row.body
    assert "bad  char and  surrogate" in row.body
    assert row.content_hash == sha256_hex(row.body)


def test_task32_instagram_transcript_found_by_shortcode_key(tmp_path: Path) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    page = load_json("instagram_user_reels.json")
    item = page["items"][0]
    item["shortcode"] = item.pop("code")
    page["transcripts"] = {"DAbC1x2YzQ9": "Outlets by the window."}
    (raw / "p.json").write_text(json.dumps(page), encoding="utf-8")
    creators = tmp_path / "creators.json"
    creators.write_text("[]", encoding="utf-8")
    out = tmp_path / "out"
    result = _run(*_args("instagram", raw, creators, out))
    assert result.returncode == 0, result.stderr
    sql = "".join(f.read_text(encoding="utf-8") for f in sorted(out.glob("*.sql")))
    assert "Transcript:\nOutlets by the window." in sql


def test_task32_reddit_author_name_in_permalink_slug_is_scrubbed() -> None:
    comment = _c("try Abraco", "x1x", "c1")
    comment["data"]["permalink"] = "/r/AskNYC/comments/abc123/alicebee_asks_for_cafes/c1/"
    row = from_reddit(_post(), [comment])
    assert "alicebee" not in all_text(row).lower()
    assert "/comments/abc123/best_cafe/c1/" in row.body  # slug from the scrubbed title
