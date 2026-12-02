"""Task 45 review fixes: tagged venues, apostrophes before "'s page", known cafe names.

1. TikTok ``text_extra`` display names are only dropped whole after ``@``; their words
   survive on 📍 lines and in transcripts. Instagram tagged names are scrubbed by
   their parts as on main; a tagged venue survives only as a known cafe name.
   Task 66 supersedes the TikTok half: a tag kept by task 64 rule (a) survives
   whole, and every other tag's display name is scrubbed by its parts too.
2. "Ralph's page on instagram" gives ``@[user]'s page``, never ``'@[user]``.
3. Known cafe names (``keep_names``, ``prepare --cafes``) are never taken for usernames.

Task 68 (owner decision, 2026-12-02) supersedes the tagged-account halves of 1 and 3:
on Instagram and TikTok every tagged account, and every other ``@handle``, stays
visible as written, person or venue, known cafe or not. Reddit, blog and the shared
helper functions are unchanged.

All handles, names and venues are invented.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from pipeline.harvest import prepare, privacy
from pipeline.harvest.blog import from_blog
from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.reddit import from_reddit
from pipeline.harvest.tiktok import from_tiktok


def _tiktok(
    desc: str, tag: str | None, uid: str, transcript: str | None = None
) -> dict[str, object]:
    extra: dict[str, object] = {"type": 0, "user_unique_id": uid}
    if tag is not None:
        start = desc.index(tag)
        extra |= {"start": start, "end": start + len(tag)}
    return {
        "aweme_id": "7700000000000000045",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": desc,
        "text_extra": [extra],
        "create_time": 1764000000,
    }


# --- 1. Tagged venues versus tagged people ----------------------------------------------


# Task 66: a tag is kept as a venue only under task 64 rule (a), its display name
# being a known cafe (``keep_names``) of two or more words; any other tag is a person
# and its display name is scrubbed by its parts, even on a 📍 line.
VENUE_TAGS = [
    ("📍 Crumbly Crust Ko\nsalt bread spot\n@Crumbly Crust NYC", "@Crumbly Crust NYC",
     "📍 Crumbly Crust Ko"),
    ("📍GLEE JOY (halal-friendly)\n@GLEE JOY 喜聚\nhot pot", "@GLEE JOY 喜聚", "📍GLEE JOY"),
    ("📍 Masala Mutt\n@Masala Mutt\nthe Masala Mutt is great", "@Masala Mutt",
     "the Masala Mutt is great"),
    ("📍 Pane Cafe Soho\nlaptop friendly, tagged @Pane Cafe", "@Pane Cafe",
     "📍 Pane Cafe Soho"),
]  # fmt: skip


@pytest.mark.parametrize(("desc", "tag", "pin"), VENUE_TAGS)
def test_task45_review_tiktok_tagged_venue_words_survive(desc: str, tag: str, pin: str) -> None:
    keep = [tag.lstrip("@")]
    row = from_tiktok(
        _tiktok(desc, tag, "venueacct"), "we went to " + pin.lstrip("📍 "), {}, keep_names=keep
    )
    assert pin in row.body
    assert tag in row.body and "[user]" not in row.body
    assert "[name]" not in row.body
    assert "Transcript:\nwe went to " + pin.lstrip("📍 ") in row.body


@pytest.mark.parametrize(("desc", "tag", "pin"), VENUE_TAGS)
def test_task68_tiktok_unknown_venue_tag_stays_visible(desc: str, tag: str, pin: str) -> None:
    # Task 68 replaces task 66 here: a tag that is not a known cafe stays as written.
    row = from_tiktok(_tiktok(desc, tag, "venueacct"), "we went to " + pin.lstrip("📍 "), {})
    assert row.body.startswith(desc), row.body
    assert "[user]" not in row.body and "[name]" not in row.body
    assert "Transcript:\nwe went to " + pin.lstrip("📍 ") in row.body


def test_task68_review_tiktok_tagged_person_stays_visible() -> None:
    desc = "laptop coffee wifi with @Sam Rivera here"
    row = from_tiktok(_tiktok(desc, "@Sam Rivera", "samriv_nyc"), "shoutout @Sam rivera", {})
    assert "with @Sam Rivera here" in row.body
    assert "Transcript:\nshoutout @Sam rivera" in row.body


def test_task68_review_tiktok_offset_names_stay_visible_whole_and_by_parts() -> None:
    # Task 68 replaces rounds 4 and 66: the tag and its name parts stay as written.
    desc = "laptop wifi with @Sam Rivera. Sam loved it"
    row = from_tiktok(_tiktok(desc, "@Sam Rivera", "samriv_nyc"), "@Sam rivera says hi", {})
    assert "with @Sam Rivera. Sam loved it" in row.body
    assert "Transcript:\n@Sam rivera says hi" in row.body
    assert "[user]" not in row.body and "[name]" not in row.body


def test_task45_review_tiktok_pinned_or_known_name_stays_whole_tag_only() -> None:
    desc = "📍 Masala Mutt\nwifi, thanks @Masala Mutt"
    item = _tiktok(desc, "@Masala Mutt", "masalamutt")
    # Task 66: the pinned venue survives only as a known cafe (task 64 rule (a)).
    row = from_tiktok(item, "Masala Mutt rocks", {}, keep_names=["Masala Mutt"])
    assert "📍 Masala Mutt" in row.body and "Masala Mutt rocks" in row.body
    assert "thanks @Masala Mutt" in row.body and "[name]" not in row.body
    # Task 68: without it the tag stays visible too.
    unknown = from_tiktok(item, "Masala Mutt rocks", {})
    assert "📍 Masala Mutt\nwifi, thanks @Masala Mutt" in unknown.body
    assert "Transcript:\nMasala Mutt rocks" in unknown.body
    desc = "wifi, thanks @Maison Pebble"
    item = _tiktok(desc, "@Maison Pebble", "maisonpebble")
    # Task 64 supersedes this half: a tag whose display name is a known cafe of two or
    # more words is kept whole (tests/test_task64_business_handles.py); without the
    # cafe in keep_names it is still dropped whole after "@".
    kept = from_tiktok(item, "Maison Pebble rocks", {}, keep_names=["Maison Pebble"])
    assert "Maison Pebble rocks" in kept.body and "thanks @Maison Pebble" in kept.body
    assert "[user]" not in kept.body
    # Task 68: without the cafe in keep_names the tag stays visible too.
    plain = from_tiktok(item, "Maison Pebble rocks", {})
    assert "thanks @Maison Pebble" in plain.body
    assert "Transcript:\nMaison Pebble rocks" in plain.body


def test_task68_review_instagram_tagged_person_visible_everywhere() -> None:
    item = {
        "code": "DInvented45",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": "📍 Maison Pebble\nwifi with @Sam Rivera, Sam loved Maison Pebble"},
        "usertags": {"in": [{"user": {"username": "samriv_nyc", "full_name": "Sam Rivera"}}]},
        "taken_at": 1764000000,
    }
    row = from_instagram(item, {}, transcript="Sam Rivera says the wifi is fast")
    assert "📍 Maison Pebble\nwifi with @Sam Rivera, Sam loved Maison Pebble" in row.body
    assert "Transcript:\nSam Rivera says the wifi is fast" in row.body


def test_task68_review_instagram_tagged_venue_visible_with_or_without_cafes() -> None:
    item = {
        "code": "DInvented46",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": "📍 Masala Mutt\nwifi and outlets, thanks @Masala Mutt"},
        "usertags": {"in": [{"user": {"username": "masalamutt", "full_name": "Masala Mutt"}}]},
        "taken_at": 1764000000,
    }
    # Task 64 kept a tagged known cafe; task 68 keeps every tagged account.
    row = from_instagram(item, {}, transcript="Masala Mutt has outlets", keep_names=["Masala Mutt"])
    assert "📍 Masala Mutt" in row.body and "Masala Mutt has outlets" in row.body
    assert "[name]" not in row.body
    plain = from_instagram(item, {}, transcript="Masala Mutt has outlets")
    assert "📍 Masala Mutt\nwifi and outlets, thanks @Masala Mutt" in plain.body
    assert "Transcript:\nMasala Mutt has outlets" in plain.body


def _ig_tagged(full_name: str, caption: str, transcript: str, **kw: object) -> str:
    item = {
        "code": "DInvented47",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": caption},
        "usertags": {"in": [{"user": {"username": "tagged_one", "full_name": full_name}}]},
        "taken_at": 1764000000,
    }
    keep = kw.get("keep_names", ())
    assert isinstance(keep, list | tuple)
    return from_instagram(item, {}, transcript=transcript, keep_names=keep).body


@pytest.mark.parametrize(
    ("full_name", "caption", "transcript", "secrets"),
    [
        ("Maya Chen", "Cortados w/ Maya Chen 📍 Cafe Kitsune", "Maya said Chen", ("Maya", "Chen")),
        ("Joe Rivera", "📍 Joe Coffee, Union Sq", "Rivera and Joe loved it", ("Rivera", "Joe")),
        ("Rose Park", "📍 Rose Bakery at the market", "Rose and Park loved it", ("Rose", "Park")),
        ("Maya 🌸 Chen", "📍 Devocion", "Maya Chen and Chen came", ("Maya", "Chen")),
        ("Kim (Jiwoo) Park", "📍 Devocion", "Kim, Jiwoo and Park came", ("Kim", "Jiwoo", "Park")),
        ("✨Maya Chen✨", "📍 Devocion", "Maya and Chen loved it", ("Maya", "Chen")),
        ("Priya Shah | Coffee", "📍 Devocion", "Priya and Shah loved it", ("Priya", "Shah")),
        ("Sarah Lee", "matcha with Sarah 📍 Cha Cha Matcha", "Sarah's fave", ("Sarah",)),
    ],
)  # fmt: skip
def test_task68_review_instagram_tagged_names_stay_visible(
    full_name: str, caption: str, transcript: str, secrets: tuple[str, ...]
) -> None:
    # Task 68: the names that were scrubbed by parts now stay as written.
    body = _ig_tagged(full_name, caption, transcript)
    assert body.startswith(caption), body
    assert f"Transcript:\n{transcript}" in body
    assert all(x in body for x in secrets), body


def test_task68_review_tagged_names_visible_with_or_without_keep_names() -> None:
    # Task 68: a tagged name stays visible whether or not keep_names holds a cafe.
    body = _ig_tagged(
        "Joe Rivera", "📍 Joe Coffee, Union Sq", "Rivera and Joe loved it. Joe Rivera too",
        keep_names=["Joe Coffee"],
    )  # fmt: skip
    assert body.startswith("📍 Joe Coffee, Union Sq"), body
    assert "Transcript:\nRivera and Joe loved it. Joe Rivera too" in body
    # Task 64 supersedes round 6 here: a tagged account whose whole full name is a
    # known two-word cafe is a business and is kept; without the cafe it is scrubbed.
    body = _ig_tagged("Ralph's Coffee", "📍 Ralph's Coffee", "Ralph's has outlets",
                      keep_names=["Ralph's Coffee"])  # fmt: skip
    assert "📍 Ralph's Coffee" in body and "[name]" not in body
    body = _ig_tagged("Ralph's Coffee", "📍 Ralph's Coffee", "Ralph's has outlets")
    assert "📍 Ralph's Coffee" in body and "Transcript:\nRalph's has outlets" in body


# Cafes whose words are also first names or surnames (the real export has many).
NAME_LIKE_CAFES = ["Sarah's", "Maya", "Michael's", "Brown", "Joe Coffee", "Partners Coffee"]


@pytest.mark.parametrize(
    ("tagged", "text", "secrets"),
    [
        ("Sarah Lee", "Sarah said the matcha was good. Sarah's fave, Lee agreed", ("Sarah", "Lee")),
        ("Maya Chen", "Maya and Chen loved it", ("Maya", "Chen")),
        ("Michael Brown", "Michael Brown came; Michael said, Brown said", ("Michael", "Brown")),
    ],
)  # fmt: skip
def test_task68_review_tagged_people_named_like_cafes_stay_visible(
    tagged: str, text: str, secrets: tuple[str, ...]
) -> None:
    # Task 68: tested through the converter, the tagged person stays visible.
    body = _ig_tagged(tagged, f"with {tagged}", text, keep_names=NAME_LIKE_CAFES)
    assert body.startswith(f"with {tagged}"), body
    assert f"Transcript:\n{text}" in body
    assert all(x in body for x in secrets), body


@pytest.mark.parametrize(("handle", "text"), [("joe", "joe said, Joe agreed"),
                                              ("partners", "partners said")])  # fmt: skip
def test_task68_review_tagged_handles_visible_reddit_usernames_scrubbed(
    handle: str, text: str
) -> None:
    # Task 68: a tagged Instagram handle stays visible; the Reddit scrubber is unchanged.
    item = {
        "code": "DInvented48",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": f"with @{handle}: {text}"},
        "usertags": {"in": [{"user": {"username": handle, "full_name": ""}}]},
        "taken_at": 1764000000,
    }
    body = from_instagram(item, {}, keep_names=NAME_LIKE_CAFES).body
    assert body.startswith(f"with @{handle}: {text}"), body
    names = privacy.UsernameScrubber([handle])
    assert handle not in names(text).lower()


# Cafes in the real export that are also first names.
FIRST_NAME_CAFES = ["COCO", "ANGELINA", "CARMELA", "FIORELLA", "ALITA"]


@pytest.mark.parametrize(
    ("handle", "full_name", "text", "secret"),
    [
        ("coco.nyc", "Coco", "brunch with Coco today", "Coco"),
        ("angie_22", "Angelina", "Angelina and I got matcha", "Angelina"),
        ("coco", "Coco", "thanks coco for the rec", "coco"),
        ("carm", "Carmela", "Carmela's fave latte", "Carmela"),
    ],
)
def test_task68_review_tagged_first_names_stay_visible(
    handle: str, full_name: str, text: str, secret: str
) -> None:
    # Task 68: tested through the converter, the tagged account stays visible.
    item = {
        "code": "DInvented49",
        "user": {"username": "nycbrew", "full_name": "Laptop Cafes NYC"},
        "product_type": "feed",
        "media_type": 1,
        "caption": {"text": f"@{handle} {text}"},
        "usertags": {"in": [{"user": {"username": handle, "full_name": full_name}}]},
        "taken_at": 1764000000,
    }
    body = from_instagram(item, {}, transcript=text, keep_names=FIRST_NAME_CAFES).body
    assert body.startswith(f"@{handle} {text}"), body
    assert f"Transcript:\n{text}" in body and secret in body


def test_task45_review_first_name_cafes_do_not_protect_reddit_authors() -> None:
    post = {
        "id": "p45c",
        "subreddit": "nyc",
        "title": "t",
        "selftext": "Coco said the latte was great; agree with angelina",
        "author": "Coco",
        "score": 1,
        "created_utc": 1764000000,
    }
    comment = {"kind": "t1", "data": {"id": "c1", "author": "angelina", "body": "ok",
                                      "score": 1, "parent_id": "t3_p45c"}}  # fmt: skip
    body = from_reddit(post, [comment], keep_names=FIRST_NAME_CAFES).body
    assert "Coco" not in body and "angelina" not in body


@pytest.mark.parametrize(
    "text",
    ["latte @ union square was great", "the one @ williamsburg has outlets",
     "grabbed coffee @ soho then worked", "study spot @ bryant park", "@ nolita has one",
     "cafe @ grand central", "open late @ astoria", "@ les tonight", "@ fidi for work",
     "@ midtown east", "@ brooklyn heights"],
)  # fmt: skip
def test_task45_review_nyc_places_after_spaced_at_survive(text: str) -> None:
    assert privacy.scrub_spaced_mentions(text) == text


def test_task45_review_handles_near_places_still_scrubbed() -> None:
    assert privacy.scrub_spaced_mentions("@ sohofan99 and @ lattelarry") == "@[user] and @[user]"
    assert privacy.scrub_spaced_mentions("@ unionsq_eats") == "@[user]"


# --- 2. Account names: possessives need a handle shape -------------------------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Ralph's page on instagram", "Ralph's page on instagram"),
        ("ralph_9's page on instagram", "@[user]'s page on instagram"),
        ("BeanBaron’s page on ig", "@[user]’s page on ig"),
        ("coffee's page on ig", "coffee's page on ig"),
        ("Maman's account is cute", "Maman's account is cute"),
        ("Cafe Grumpy's account posts the menu", "Cafe Grumpy's account posts the menu"),
        ("Paipaiwellness is a great account", "@[user] is a great account"),
    ],
)
def test_task45_review_possessive_account_tokens(text: str, expected: str) -> None:
    assert privacy.scrub_account_names(text) == expected


# --- 3. Known cafe names ------------------------------------------------------------------

CAFES = ["Devocion", "Blank Street Coffee", "Bluestone Lane", "Café Grumpy"]


@pytest.mark.parametrize(
    "text",
    ["meet @ devocion", "coffee @ blankstreet", "@ bluestone lane", "work @ blank street",
     "@ cafe grumpy"],
)  # fmt: skip
def test_task45_review_spaced_mention_of_known_cafe_survives(text: str) -> None:
    assert privacy.scrub_spaced_mentions(text, keep_names=CAFES) == text


def test_task45_review_spaced_mentions_only_in_social_text() -> None:
    assert privacy.scrub_spaced_mentions("meet @ devocion") == "meet @[user]"
    assert privacy.scrub_spaced_mentions("meet @ devocion and @ latteluke", keep_names=CAFES) == (
        "meet @ devocion and @[user]"
    )
    # Reddit, blog and review text never go through the spaced rule.
    assert privacy.scrub_handles("meet @ devocion and @/latteluke") == "meet @ devocion and @[user]"


def test_task45_review_account_names_keep_known_cafes() -> None:
    text = "devocion is a great account"
    assert privacy.scrub_account_names(text, keep_names=CAFES) == text
    assert privacy.scrub_account_names(text) == "@[user] is a great account"
    text = "bluestone lane is my fave account"
    assert privacy.scrub_account_names(text, keep_names=CAFES) == text
    assert privacy.scrub_account_names("follow devocion on ig") == "follow devocion on ig"


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("follow latteloopnyc on tiktok", "follow latteloopnyc on tiktok"),
        ("check out latteloopnyc on ig", "check out latteloopnyc on ig"),
        ("follow latte_loop on tiktok", "follow @[user] on tiktok"),
        ("latteloopnyc is on tiktok", "latteloopnyc is on tiktok"),
        ("the menu is on instagram", "the menu is on instagram"),
        ("follow along on tiktok", "follow along on tiktok"),
        ("find hours on ig", "find hours on ig"),
        ("check out more on tiktok", "check out more on tiktok"),
        ("latte_loop on tiktok", "@[user] on tiktok"),
        ("latte.loop on instagram", "@[user] on instagram"),
        ("LatteLoop on ig", "@[user] on ig"),
        ("latte2loop account on tiktok", "@[user] account on tiktok"),
        ("latteloop account on tiktok", "latteloop account on tiktok"),
        ("latteloopnyc on tiktok", "latteloopnyc on tiktok"),
        ("follow the line on tiktok", "follow the line on tiktok"),
        ("they post hours on ig", "they post hours on ig"),
        ("croissants on tiktok", "croissants on tiktok"),
    ],
)
def test_task45_review_on_platform_needs_handle_shape(text: str, expected: str) -> None:
    assert privacy.scrub_account_names(text) == expected


@pytest.mark.parametrize("text", ["10% off @ checkout", "free wifi @ every table",
                                  "open til 7 @ weekends", "open @ weekdays"])  # fmt: skip
def test_task45_review_at_prose_words_survive(text: str) -> None:
    assert privacy.scrub_spaced_mentions(text) == text


def test_task45_review_username_scrubber_scrubs_cafe_named_handles() -> None:
    scrub = privacy.UsernameScrubber(["devocion", "latte_luke"])
    assert scrub("Devocion with latte luke") == "u/[user] with u/[user]"


def test_task68_review_tiktok_cafe_named_tag_handle_stays_visible() -> None:
    desc = "📍 Devocion\nlaptop wifi, thanks @devocion, meet @ devocion"
    item = _tiktok(desc, None, "devocion")
    kept = from_tiktok(item, "Devocion has outlets", {}, keep_names=CAFES)
    assert kept.body.startswith(desc), kept.body
    assert "Transcript:\nDevocion has outlets" in kept.body


def test_task45_review_reddit_and_blog_keep_known_cafes() -> None:
    post = {
        "id": "p45k",
        "subreddit": "AskNYC",
        "title": "Laptop cafes?",
        "selftext": "meet @ devocion, devocion on ig, devocion is a great account, ask @/latteluke",
        "author": "asker_k",
        "score": 1,
        "created_utc": 1764000000,
    }
    body = from_reddit(post, [], keep_names=CAFES).body
    assert "meet @ devocion, devocion on ig, devocion is a great account" in body
    assert "latteluke" not in body
    md = "# Picks\n\ndevocion is a great account"
    assert "devocion is a great account" in from_blog("https://b.example/x", md, None, None,
                                                       keep_names=CAFES).body  # fmt: skip
    assert "@[user] is a great account" in from_blog("https://b.example/x", md, None, None).body


def test_task45_review_keep_name_forms() -> None:
    forms = privacy.keep_name_forms(["The Blank Street Coffee", "Café Grumpy"])
    assert {"blank street", "blankstreet", "the blank street coffee", "cafe grumpy"} <= forms


# --- prepare --cafes ----------------------------------------------------------------------


def _prepare(tmp_path: Path, cafes: object | None) -> tuple[int, str]:
    raw = tmp_path / "raw"
    raw.mkdir()
    item = _tiktok("📍 Devocion\nlaptop wifi, meet @ devocion", None, "latteluke")
    (raw / "page1.json").write_text(json.dumps({"aweme_list": [item]}), encoding="utf-8")
    creators = tmp_path / "creators.json"
    creators.write_text("null", encoding="utf-8")
    args = ["--kind", "tiktok", "--raw", str(raw), "--creators", str(creators)]
    if cafes is not None:
        path = tmp_path / "cafes.json"
        path.write_text(json.dumps(cafes), encoding="utf-8")
        args += ["--cafes", str(path)]
    out = tmp_path / "out"
    code = prepare.main([*args, "--out", str(out)])
    sql = "".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    return code, sql


def test_task45_review_prepare_cafes_option_keeps_known_names(tmp_path: Path) -> None:
    code, sql = _prepare(tmp_path, ["Devocion", None, "Bluestone Lane"])
    assert code == prepare.EXIT_OK
    assert "📍 Devocion" in sql and "meet @ devocion" in sql


def test_task68_review_prepare_with_empty_cafes_keeps_spaced_mention(tmp_path: Path) -> None:
    # Task 68: untagged "@ name" mentions in social text stay visible.
    code, sql = _prepare(tmp_path, [])
    assert code == prepare.EXIT_OK
    assert "📍 Devocion" in sql and "meet @ devocion" in sql


def test_task45_review_prepare_tiktok_without_cafes_is_a_usage_error(tmp_path: Path) -> None:
    code, _ = _prepare(tmp_path, None)
    assert code == prepare.EXIT_USAGE


@pytest.mark.parametrize("kind", ["tiktok", "instagram"])
def test_task45_review_prepare_requires_cafes_for_social_kinds(
    tmp_path: Path, kind: str, capsys: pytest.CaptureFixture[str]
) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    creators = tmp_path / "creators.json"
    creators.write_text("null", encoding="utf-8")
    code = prepare.main(
        ["--kind", kind, "--raw", str(raw), "--creators", str(creators),
         "--out", str(tmp_path / "out")]
    )  # fmt: skip
    assert code == prepare.EXIT_USAGE
    assert "--cafes is required" in capsys.readouterr().err


@pytest.mark.parametrize("kind", ["reddit", "blog", "reviews"])
def test_task45_review_prepare_cafes_optional_for_text_kinds(tmp_path: Path, kind: str) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    assert prepare.main(["--kind", kind, "--raw", str(raw), "--out", str(tmp_path / "o")]) == 0


def test_task45_review_prepare_bad_cafes_file(tmp_path: Path) -> None:
    code, _ = _prepare(tmp_path, {"name": "Devocion"})
    assert code == prepare.EXIT_BAD_INPUT


def test_task45_review_prepare_missing_cafes_file(tmp_path: Path) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    code = prepare.main(
        ["--kind", "blog", "--raw", str(raw), "--cafes", str(tmp_path / "nope.json"),
         "--out", str(tmp_path / "out")]
    )  # fmt: skip
    assert code == prepare.EXIT_USAGE
