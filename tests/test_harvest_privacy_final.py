"""Task 32 final privacy round: the reviewer's hostile probes as tests.

Items: (1) markdown escapes removed before Reddit scrubbing, (2) posts on user
profiles (``r/u_<name>``) rejected and skipped by prepare, (3) review name parts in
any source case, matched in Title and UPPER case (and after a greeting), NFC and
curly apostrophes folded, (4) stoplisted ordinary words are not scrubbed as bare
names unless they look like handles, (5) TikTok and Instagram keep the creator's own
handle and (task 68, owner decision) every other ``@handle`` too. Shared logic:
``pipeline.harvest.privacy``.
"""

from __future__ import annotations

import json
import unicodedata
from pathlib import Path
from typing import Any

import pytest

from pipeline.harvest import privacy
from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.reddit import ProfilePostError, from_reddit
from pipeline.harvest.reviews import from_reviews
from pipeline.harvest.tiktok import from_tiktok
from tests.harvest_support import load_json
from tests.test_harvest_prepare import _args, _run


def _text(row: Any) -> str:
    meta = json.dumps(row.raw_meta, ensure_ascii=False)
    return "\n".join([row.body, row.title or "", meta, row.url])


def _c(body: str, author: str, cid: str, permalink: str | None = None) -> Any:
    return {
        "kind": "t1",
        "data": {
            "id": cid,
            "author": author,
            "body": body,
            "score": 5,
            "parent_id": "t3_abc123",
            "permalink": permalink or f"/r/AskNYC/comments/abc123/slug/{cid}/",
            "replies": "",
        },
    }


def _post(**overrides: Any) -> dict[str, Any]:
    post: dict[str, Any] = {
        "id": "abc123",
        "subreddit": "AskNYC",
        "title": "Best cafe?",
        "selftext": "",
        "author": "alicebee",
        "score": 1,
        "num_comments": 1,
        "created_utc": 1700000000,
    }
    post.update(overrides)
    return post


# --- Reddit leaks -------------------------------------------------------------------

REDDIT_LEAKS = [
    ("md-escaped mention", [_c("thanks u/coffee\\_fan_99 for the tip", "zed_one", "k1")], "fan_99"),
    (
        "md-escaped bare author",
        [_c("ok", "coffee_fan_99", "k1"), _c("agree with coffee\\_fan\\_99", "zed_one", "k2")],
        "fan",
    ),
    ("@other user", [_c("ask @nycbaristaqueen she knows", "bob_two", "k1")], "nycbaristaqueen"),
    ("@author", [_c("@zed_one is right", "bob_two", "k1"), _c("x", "zed_one", "k2")], "zed_one"),
    ("u/ spaced", [_c("thanks u/ coffeefan", "bob_two", "k1")], "coffeefan"),
    ("fullwidth u", [_c("thanks ｕ/coffeefan", "bob_two", "k1")], "coffeefan"),
    ("escaped slash", [_c("thanks u\\/coffeefan", "bob_two", "k1")], "coffeefan"),
    (
        "url-encoded profile",
        [_c("https://www.reddit.com/user%2Fcoffeefan", "b2b", "k1")],
        "coffeefan",
    ),
    (
        "np profile",
        [_c("see https://np.reddit.com/user/coffeefan/comments", "bob_two", "k1")],
        "coffeefan",
    ),
    (
        "author in odd permalink",
        [_c("x", "bob_two", "k1", permalink="/user/bob_two/comments/k1/")],
        "bob_two",
    ),
    (
        "edited text",
        [_c("EDIT: thanks Bob_Two!", "zed_one", "k1"), _c("x", "bob_two", "k2")],
        "bob_two",
    ),
    ("possessive", [_c("zed_one's advice", "bob_two", "k1"), _c("x", "zed_one", "k2")], "zed_one"),
    (
        "overlapping names",
        [_c("bob and bobby_k said", "zz_q", "k1"), _c("x", "bob", "k2"), _c("y", "bobby_k", "k3")],
        "bobby_k",
    ),
    ("metachar name", [_c("hi a.b+c and a-b", "a.b+c", "k1")], "a.b+c"),
]


@pytest.mark.parametrize(
    ("case", "comments", "needle"), REDDIT_LEAKS, ids=[c[0] for c in REDDIT_LEAKS]
)
def test_task32_final_reddit_probe_leaks_are_scrubbed(
    case: str, comments: Any, needle: str
) -> None:
    assert needle.lower() not in _text(from_reddit(_post(), comments)).lower(), case


def test_task32_final_reddit_escaped_op_name_in_selftext() -> None:
    row = from_reddit(_post(author="bob_two", selftext="I'm Bob\\_Two from the other thread"), [])
    assert "I'm u/[user] from the other thread" in row.body


REDDIT_KEEPS = [
    ("coffee", "Coffee here is great, best coffee in Bushwick", "coffee in Bushwick"),
    ("wifi", "the wifi is fast and there are outlets", "wifi is fast"),
    ("The", "the latte is the best", "latte is the best"),
    ("gabby", "I love Gabbysbagels", "Gabbysbagels"),
]


@pytest.mark.parametrize(("author", "body", "kept"), REDDIT_KEEPS)
def test_task32_final_reddit_common_word_authors_do_not_eat_text(
    author: str, body: str, kept: str
) -> None:
    row = from_reddit(_post(), [_c(body, "zed_one", "k1"), _c("yes", author, "k2")])
    assert kept in row.body


def test_task32_final_stoplisted_name_that_looks_like_a_handle_is_scrubbed() -> None:
    row = from_reddit(_post(), [_c("CoffeeFan and Coffee_ said so", "z1z", "k1"),
                                _c("x", "CoffeeFan", "k2"), _c("y", "Coffee_", "k3")])  # fmt: skip
    assert "CoffeeFan" not in row.body
    assert "Coffee_" not in row.body


def test_task32_final_u_mentions_of_stopwords_are_still_scrubbed() -> None:
    row = from_reddit(_post(), [_c("ask u/coffee and reddit.com/user/wifi", "z1z", "k1")])
    assert "u/coffee" not in row.body
    assert "user/wifi" not in row.body


def test_task32_final_reddit_flair_and_ids_never_stored() -> None:
    post = _post(author_flair_text="SecretFlairX", author_fullname="t2_secretid")
    text = _text(from_reddit(post, [_c("x", "bob_two", "k1")]))
    assert "SecretFlairX" not in text
    assert "t2_secretid" not in text


@pytest.mark.parametrize(
    "post",
    [
        _post(subreddit="u_bob_two"),
        _post(subreddit="U_Bob_Two"),
        _post(subreddit="", permalink="/r/u_bob_two/comments/abc123/cafe_list/"),
    ],
)
def test_task32_final_profile_posts_are_rejected(post: dict[str, Any]) -> None:
    with pytest.raises(ProfilePostError):
        from_reddit(post, [])
    assert issubclass(ProfilePostError, ValueError)


def test_task32_final_post_without_thread_url_is_rejected() -> None:
    post = _post(subreddit="", permalink="/user/bob_two/comments/abc123/x/")
    with pytest.raises(ValueError):
        from_reddit(post, [])


def test_task32_final_prepare_skips_and_counts_profile_posts(tmp_path: Path) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    good = load_json("reddit_post_comments.json")
    profile = load_json("reddit_post_comments.json")
    profile["post"]["subreddit"] = "u_laptopnomad99"
    (raw / "a.json").write_text(json.dumps(good), encoding="utf-8")
    (raw / "b.json").write_text(json.dumps(profile), encoding="utf-8")
    creators = tmp_path / "creators.json"
    creators.write_text("[]", encoding="utf-8")
    out = tmp_path / "out"
    result = _run(*_args("reddit", raw, creators, out))
    assert result.returncode == 0, result.stderr
    stats = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert stats["skipped_profile_posts"] == 1
    assert stats["documents"] == 1
    produced = "".join(p.read_text(encoding="utf-8") for p in out.iterdir())
    assert "laptopnomad99" not in produced


# --- Reviews --------------------------------------------------------------------------


def _rv(author: str, text: str, resp: str | None = None) -> dict[str, Any]:
    return {
        "author_name": author,
        "text": text,
        "rating": 5,
        "published_at_ms": 1792900000000,
        "review_id": "r",
        "owner_response": {"text": resp} if resp else None,
        "author_url": "https://www.google.com/maps/contrib/1234567890",
    }


def _reviews_text(reviews: list[dict[str, Any]]) -> str:
    place = {"maps_url": "https://maps.google.com/?cid=1", "name": "Cafe X", "place_id": "p"}
    return _text(from_reviews(place, reviews, 7, fetched_at_ms=1793000000000))


REVIEW_LEAKS = [
    (
        "lowercase name after greeting",
        [_rv("Sarah Kowalczyk", "Nice", "thanks sarah, bye")],
        "sarah",
    ),
    ("ALLCAPS name", [_rv("Sarah Kowalczyk", "Nice", "THANK YOU SARAH")], "SARAH"),
    ("lowercase author_name", [_rv("sarah k", "Nice", "Thanks Sarah!")], "Sarah"),
    (
        "curly apostrophe",
        [_rv("Dmitri O'Hara", "Nice", "Thanks Dmitri’s crew and Mr O’Hara")],
        "Hara",
    ),
    (
        "NFD text",
        [_rv("José Peña", "Nice", unicodedata.normalize("NFD", "Gracias José Peña"))],
        "Gracias Jos",
    ),
    ("unicode name", [_rv("Zoë Łukasiewicz", "Nice", "Thanks Zoë Łukasiewicz")], "Łukasiewicz"),
    ("metachar name", [_rv("A.J. (AJ) Smith+", "Nice", "Thanks A.J. (AJ) Smith+ and AJ")], "Smith"),
    ("split across lines", [_rv("Mary Ann Lee", "Nice", "Thanks Mary\nAnn")], "Mary"),
    (
        "cross-review",
        [_rv("Priyanka Desai", "Came with Tomasz"), _rv("Tomasz W", "Priyanka said")],
        "Tomasz",
    ),
    (
        "contrib url",
        [_rv("Lee Park", "see https://www.google.com/maps/contrib/1234567890/reviews")],
        "1234567890",
    ),
    ("author url not stored", [_rv("Lee Park", "Nice")], "contrib"),
    ("@handle", [_rv("Lee Park", "follow @leeparkeats for more")], "leeparkeats"),
    ("short first name", [_rv("Jo", "nice", "Thanks Jo!")], "Jo!"),
    ("single-letter part", [_rv("J Smith", "nice", "Thanks J. Smith and Mr Smith")], "Smith"),
    (
        "Local Guide badge",
        [_rv("Hannah Bergström · Local Guide", "nice", "Thanks Hannah")],
        "Hannah",
    ),
]


@pytest.mark.parametrize(
    ("case", "reviews", "needle"), REVIEW_LEAKS, ids=[c[0] for c in REVIEW_LEAKS]
)
def test_task32_final_review_probe_leaks_are_scrubbed(
    case: str, reviews: list[dict[str, Any]], needle: str
) -> None:
    assert needle not in _reviews_text(reviews), case


REVIEW_KEEPS = [
    ([_rv("Coffee Lover", "Coffee was amazing. Lover of this place.")], ["Coffee was amazing"]),
    (
        [_rv("The Matcha Guy", "The matcha is great. Matcha latte too.")],
        ["The matcha", "Matcha latte"],
    ),
    (
        [
            _rv("Great Wifi", "Great place. Wifi is fast."),
            _rv("Bob Jones", "Great coffee. Wifi works."),
        ],
        ["Great place", "Wifi is fast", "Great coffee", "Wifi works"],
    ),
    ([_rv("Will Grace", "Will be back! I will come again")], ["I will come"]),
    ([_rv("May Chen", "Visited in May. Nice")], ["in May"]),
    ([_rv("Local Hero", "Local coffee, local people.")], ["Local coffee"]),
]


@pytest.mark.parametrize(("reviews", "kept"), REVIEW_KEEPS)
def test_task32_final_review_ordinary_words_survive(
    reviews: list[dict[str, Any]], kept: list[str]
) -> None:
    text = _reviews_text(reviews)
    for k in kept:
        assert k in text


def test_task32_final_review_lowercase_part_outside_greeting_survives() -> None:
    text = _reviews_text([_rv("Will Grace", "I will come back with grace")])
    assert "I will come back with grace" in text


# --- Social captions ------------------------------------------------------------------


def test_task32_final_instagram_keeps_own_handle_and_tagged_accounts() -> None:
    item = {
        "code": "ABC123",
        "user": {"username": "nycbeans", "full_name": "Jane Private"},
        "product_type": "clips",
        "media_type": 2,
        "caption": {"text": "with @janeprivate_99 and @NYCBeans at Cafe X, ask secret_tagged"},
        "accessibility_caption": "Photo by Jane Private on May 01, 2026.",
        "usertags": {"in": [{"user": {"username": "secret_tagged", "full_name": "Tagged Person"}}]},
        "coauthor_producers": [{"username": "coauthor_x"}],
        "taken_at": 1,
        "pk": "9",
    }
    row = from_instagram(item, {"nycbeans": 1}, transcript="Tagged Person and @coauthor_x")
    # Task 68 (owner decision): tagged accounts, other @handles and the creator's own
    # display name stay visible in the text; raw_meta still never stores the name.
    assert "Jane Private" not in json.dumps(row.raw_meta)
    assert "Photo by Jane Private on May 01, 2026." in row.body
    assert "with @janeprivate_99 and @NYCBeans at Cafe X, ask secret_tagged" in row.body
    assert "Transcript:\nTagged Person and @coauthor_x" in row.body
    assert "[user]" not in row.body
    assert "May 01, 2026" in row.body


def test_task32_final_tiktok_keeps_own_handle_and_tagged_accounts() -> None:
    item = {
        "aweme_id": "1",
        "author": {"unique_id": "WhereToWorkNYC", "nickname": "Real Name Person", "uid": "555"},
        "desc": "w/ @bestie_secret and me @wheretoworknyc",
        "image_post_info": {"title": "x", "images": [{"alt_text": "Photo of Real Name Person"}]},
        "create_time": 1,
        "text_extra": [{"user_id": "777", "unique_id": "bestie_secret"}],
    }
    row = from_tiktok(
        item, "hey it's Real Name Person here, bestie_secret too", {"wheretoworknyc": 3}
    )
    text = _text(row)
    # Task 68 (owner decision): the tagged account and the creator's nickname stay
    # visible in the text; the nickname and the user ids are still never in raw_meta.
    for leak in ("555", "777"):
        assert leak not in text
    assert "Real Name Person" not in json.dumps(row.raw_meta)
    assert "Transcript:\nhey it's Real Name Person here" in row.body
    assert "Photo of Real Name Person" in row.body
    assert "@wheretoworknyc" in row.body
    assert "w/ @bestie_secret" in row.body
    assert "bestie_secret too" in row.body


# --- Shared module ------------------------------------------------------------------


def test_task32_final_stoplist_is_one_module_constant() -> None:
    for word in ("coffee", "cafe", "café", "wifi", "wi-fi", "outlets", "outlet", "latte",
                 "matcha", "espresso", "tea", "nyc", "laptop", "quiet", "work", "study",
                 "may", "june", "august", "great", "best", "good", "love", "lover"):  # fmt: skip
        assert word in privacy.STOPWORDS
    assert privacy.is_stopword("Coffee")
    assert not privacy.is_stopword("coffee99")
    assert not privacy.is_stopword("CoffeeFan")


def test_task32_final_normalize_folds_curly_apostrophes_and_nfc() -> None:
    assert privacy.normalize("O’Hara") == "O'Hara"
    assert privacy.normalize(unicodedata.normalize("NFD", "José")) == "José"
    assert privacy.unescape_markdown("coffee\\_fan\\-x") == "coffee_fan-x"
