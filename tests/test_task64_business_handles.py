"""Task 64: keep tagged business accounts and cafe handles; never scrub half a handle.

16 of 17 Instagram reels gave no mention because the scrubber turned tagged venues
into ``[name]`` or ``@[user]`` (doc 181: "Coffee on tap at [name]" was Caffe
Paradiso) and cut handles in half (doc 175: ``@[user].nyc``).

A tagged account (Instagram ``usertags`` / ``coauthor_producers``, TikTok
``text_extra``) is kept, as its handle and its name, when either holds:

(a) its whole full name, or its whole handle normalised (``@``, dots and underscores
    dropped, camelCase split, a trailing ``nyc`` allowed), equals a ``--cafes`` name
    (``keep_names``) of **two or more words**; or
(b) the payload marks it as a business: ``is_business_account`` / ``is_business``
    true, a ``business_category_name``, or ``is_verified`` together with a
    ``category`` / ``category_name``. A business flag whose category is a person
    category ("Personal blog", "Digital creator", "Public figure", "Blogger",
    "Creators & Celebrities") does not count, and (round 2) neither does a flag with
    an empty or missing category; see ``tests/test_task64_review_round2.py``.

The conservative guard: a one-word cafe name ("Grace", "Coco", "Devocion") never
keeps a tagged account by name alone, because the real ``cafes`` export holds many
first names. Only a business flag keeps such an account. Partial cafe matches
("Paradiso" for "Caffe Paradiso") do not count either. Every other account is a
person and is scrubbed as before, whole: a placeholder is never glued to the rest
of a handle (``@[user].nyc``, ``[name].nyc``).

All handles, names and venues are invented except the doc 181 cafe name.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from pathlib import Path

import pytest

from pipeline.harvest import prepare
from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.prepare import read_rows
from pipeline.harvest.tiktok import from_tiktok

CAFES = ["CAFFE PARADISO", "Blank Street Coffee", "Bluestone Lane", "Devocion", "GRACE"]
User = Mapping[str, object]
CREATOR: User = {"username": "nycbrew", "full_name": "Laptop Cafes NYC"}
PARADISO: User = {"username": "caffeparadiso", "full_name": "Caffe Paradiso"}
JANE: User = {"username": "janeroe", "full_name": "Jane Roe"}
# A placeholder glued to the rest of a handle, either side: "@[user].nyc", "x.[name]".
PARTIAL = re.compile(r"\[(?:user|name)\][._][A-Za-z0-9]|[A-Za-z0-9][._]@?\[(?:user|name)\]")


def _ig_item(
    caption: str,
    tagged: Sequence[User],
    *,
    creator: User | None = None,
    coauthors: Sequence[User] | None = None,
) -> dict[str, object]:
    item: dict[str, object] = {
        "code": "DInvented64",
        "user": dict(creator or CREATOR),
        "product_type": "clips",
        "media_type": 2,
        "caption": {"text": caption},
        "usertags": {"in": [{"user": dict(u)} for u in tagged]},
        "taken_at": 1764000000,
    }
    if coauthors is not None:
        item["coauthor_producers"] = [dict(c) for c in coauthors]
    return item


def _ig(
    caption: str,
    tagged: Sequence[User],
    transcript: str | None = None,
    keep: Sequence[str] = (),
    *,
    creator: User | None = None,
    coauthors: Sequence[User] | None = None,
) -> str:
    item = _ig_item(caption, tagged, creator=creator, coauthors=coauthors)
    return from_instagram(item, {"nycbrew": 9}, transcript=transcript, keep_names=keep).body


def _tag(desc: str, shown: str, **fields: object) -> dict[str, object]:
    """A TikTok ``text_extra`` mention pointing at ``shown`` in ``desc`` (live shape:
    ``user_id`` and ``sec_uid``, no unique id, unless ``fields`` adds one)."""
    start = desc.index(shown)
    return {"type": 0, "user_id": "7000064", "sec_uid": "MS4wInvented64", "start": start,
            "end": start + len(shown), **fields}  # fmt: skip


def _tt(
    desc: str,
    tags: list[dict[str, object]],
    transcript: str | None = None,
    keep: Sequence[str] = (),
    nickname: str = "Where To Work",
) -> str:
    item = {
        "aweme_id": "7700000000000000064",
        "author": {"unique_id": "wheretoworknyc", "nickname": nickname},
        "desc": desc,
        "text_extra": tags,
        "create_time": 1764000000,
    }
    return from_tiktok(item, transcript, {}, keep_names=keep).body


# --- Criterion 1: Instagram, a tagged cafe survives -------------------------------------


def test_task64_criterion_1_instagram_tagged_cafe_full_name_survives() -> None:
    # Doc 181: the tagged venue's full name equals a cafe in --cafes.
    caption = "Coffee on tap at Caffe Paradiso @caffeparadiso"
    body = _ig(caption, [PARADISO], transcript="Caffe Paradiso has cannoli", keep=CAFES)
    assert "Coffee on tap at Caffe Paradiso @caffeparadiso" in body
    assert "Transcript:\nCaffe Paradiso has cannoli" in body
    assert "[name]" not in body and "[user]" not in body


def test_task64_criterion_1_instagram_cafe_name_matches_any_case_and_accent() -> None:
    tagged = {"username": "cafe_grumpy_x", "full_name": "Café Grumpy"}
    body = _ig("laptops ok at Cafe Grumpy, CAFÉ GRUMPY rules", [tagged], keep=["CAFE GRUMPY"])
    assert "laptops ok at Cafe Grumpy, CAFÉ GRUMPY rules" in body


@pytest.mark.parametrize(
    "handle",
    ["caffeparadiso", "caffe_paradiso", "caffe.paradiso", "CaffeParadiso", "caffeparadiso.nyc",
     "caffeparadiso_nyc", "caffeparadisonyc"],
)  # fmt: skip
def test_task64_criterion_1_instagram_tagged_cafe_handle_survives(handle: str) -> None:
    # The handle alone matches (no full name on the tag).
    tagged = {"username": handle, "full_name": ""}
    caption = f"Coffee on tap @{handle} 🔥 thanks {handle}"
    body = _ig(caption, [tagged], transcript=f"shoutout @{handle}", keep=CAFES)
    assert caption in body
    assert f"Transcript:\nshoutout @{handle}" in body
    assert "[user]" not in body


def test_task64_criterion_1_instagram_tagged_cafe_coauthor_survives() -> None:
    body = _ig("Coffee on tap at Caffe Paradiso @caffeparadiso", [], keep=CAFES,
               coauthors=[PARADISO])  # fmt: skip
    assert "Caffe Paradiso @caffeparadiso" in body


@pytest.mark.parametrize(
    "flags",
    [
        # Round 2 (decision 3): a flag with no category no longer counts, so the
        # flag-only shapes moved to test_task64_review_round2.py as scrubbed cases.
        {"business_category_name": "Coffee Shop"},
        {"is_verified": True, "category": "Coffee shop"},
        {"is_verified": True, "category_name": "Cafe"},
    ],
)
def test_task64_criterion_1_instagram_flagged_business_not_in_cafes_survives(
    flags: dict[str, object],
) -> None:
    tagged = {"username": "maisonpebble", "full_name": "Maison Pebble", **flags}
    caption = "wifi and outlets at Maison Pebble @maisonpebble"
    body = _ig(caption, [tagged], transcript="Maison Pebble has outlets", keep=CAFES)
    assert caption in body
    assert "Transcript:\nMaison Pebble has outlets" in body
    assert "[name]" not in body and "[user]" not in body


@pytest.mark.parametrize(
    "flags",
    [
        {},
        {"is_verified": True},
        {"is_business_account": False},
        {"is_business": False, "is_verified": False},
        {"is_business_account": True, "category": "Personal blog"},
        {"is_business_account": True, "category_name": "Digital creator"},
        {"is_verified": True, "category": "Public figure"},
        {"is_business": True, "category": "Blogger"},
        {"business_category_name": "Creators & Celebrities"},
    ],
)
def test_task64_criterion_1_instagram_unflagged_or_person_category_is_scrubbed(
    flags: dict[str, object],
) -> None:
    tagged = {"username": "maisonpebble", "full_name": "Maison Pebble", **flags}
    body = _ig("wifi at Maison Pebble @maisonpebble", [tagged], "Maison Pebble here", CAFES)
    assert "Maison" not in body and "Pebble" not in body and "maisonpebble" not in body


# --- Criterion 1: Instagram, a tagged person is still scrubbed --------------------------


def test_task64_criterion_1_instagram_tagged_person_is_scrubbed() -> None:
    caption = "matcha with @janeroe and Jane Roe, Jane loved it (janeroe)"
    body = _ig(caption, [JANE], transcript="Jane Roe says the wifi is fast", keep=CAFES)
    assert "Jane" not in body and "Roe" not in body and "janeroe" not in body


def test_task64_criterion_1_instagram_cafe_kept_and_person_scrubbed_in_one_post() -> None:
    caption = "Coffee on tap at Caffe Paradiso @caffeparadiso with @janeroe, Jane loved it"
    body = _ig(caption, [PARADISO, JANE], transcript="Jane Roe says hi", keep=CAFES)
    assert "Coffee on tap at Caffe Paradiso @caffeparadiso with @[user]" in body
    assert "Jane" not in body and "Roe" not in body and "janeroe" not in body


def test_task64_criterion_1_instagram_flagged_business_does_not_unscrub_a_person() -> None:
    # Round 2 (decision 4, as in P4): the tagged person's name parts win over the kept
    # business, so "Grace" is scrubbed wherever it is a word, even inside "Grace Street".
    business = {"username": "gracestreet", "full_name": "Grace Street",
                "is_business_account": True, "category": "Coffee shop"}  # fmt: skip
    person = {"username": "grace.kim", "full_name": "Grace Kim"}
    body = _ig("Grace Street @gracestreet with @grace.kim and Grace Kim. Grace loved it",
               [business, person], transcript="Grace said hi")  # fmt: skip
    assert not re.search(r"(?i)\bgrace\b", body), body
    assert "Kim" not in body and "grace.kim" not in body, body
    assert "with @[user]" in body, body


def test_task64_criterion_1_instagram_creator_own_handle_kept_display_name_scrubbed() -> None:
    # Unchanged behaviour: the creator's own @handle stays, their real name does not.
    creator = {"username": "nycbrew", "full_name": "Jane Private"}
    caption = "follow @nycbrew for more, Jane Private here at Caffe Paradiso @caffeparadiso"
    body = _ig(caption, [PARADISO], keep=CAFES, creator=creator)
    assert "follow @nycbrew for more" in body
    assert "Jane" not in body and "Private" not in body
    assert "Caffe Paradiso @caffeparadiso" in body


# --- Guard: one-word cafe names and partial matches -------------------------------------


@pytest.mark.parametrize(
    ("tagged", "caption", "secrets"),
    [
        # A person called Grace, and a cafe called GRACE: still scrubbed.
        ({"username": "grace", "full_name": "Grace"}, "latte with Grace and @grace",
         ("Grace", "grace")),
        ({"username": "grace.kim", "full_name": "Grace Kim"}, "with Grace Kim (@grace.kim)",
         ("Grace", "Kim", "grace.kim")),
        ({"username": "grace_nyc", "full_name": "Grace"}, "with @grace_nyc, Grace loved it",
         ("Grace", "grace_nyc")),
        # A one-word cafe name never keeps a tagged account by name alone.
        ({"username": "devocion", "full_name": "Devocion"}, "📍 Devocion, thanks @devocion",
         ("Devocion", "devocion")),
        # Part of a cafe name is not a match.
        ({"username": "paradiso", "full_name": "Paradiso"}, "with Paradiso @paradiso",
         ("Paradiso", "paradiso")),
        ({"username": "caffe.paradiso.jane", "full_name": "Jane Roe"},
         "with @caffe.paradiso.jane", ("caffe.paradiso.jane", "paradiso.jane")),
    ],
)  # fmt: skip
def test_task64_guard_one_word_or_partial_cafe_match_is_still_scrubbed(
    tagged: User, caption: str, secrets: tuple[str, ...]
) -> None:
    body = _ig(caption, [tagged], keep=CAFES)
    assert not [s for s in secrets if s in body], body


def test_task64_guard_flagged_business_with_one_word_name_survives() -> None:
    tagged = {"username": "grace", "full_name": "Grace", "is_verified": True,
              "category": "Coffee shop"}  # fmt: skip
    body = _ig("oat latte at Grace @grace", [tagged], keep=CAFES)
    assert "oat latte at Grace @grace" in body


def test_task64_guard_untagged_person_named_like_a_cafe_is_scrubbed() -> None:
    # The creator's one-word display name equals a cafe: still a person.
    body = _ig("Grace here, GRACE says hi", [], keep=CAFES,
               creator={"username": "nycbrew", "full_name": "Grace"})  # fmt: skip
    assert "Grace" not in body and "GRACE" not in body


# --- Criterion 2: no partial scrubs on Instagram ----------------------------------------


@pytest.mark.parametrize(
    ("tagged", "caption", "scrubbed"),
    [
        ({"username": "cafe.nyc", "full_name": "Cafe"}, "Coffee at @cafe.nyc today",
         "Coffee at @[user] today"),
        ({"username": "cafe.nyc", "full_name": "cafe"}, "Coffee at @cafe.nyc. So good",
         "Coffee at @[user]. So good"),
        # Doc 175's shape: the tag's full name is the start of its handle.
        ({"username": "pebblehaus.nyc", "full_name": "Pebblehaus"},
         "iced latte at @pebblehaus.nyc with @janeroe", "iced latte at @[user] with @[user]"),
        ({"username": "pebblehaus_nyc", "full_name": "Pebblehaus"},
         "iced latte at @pebblehaus_nyc", "iced latte at @[user]"),
        ({"username": "jane.roe.nyc", "full_name": "Jane Roe"}, "with @jane.roe.nyc!",
         "with @[user]!"),
    ],
)  # fmt: skip
def test_task64_criterion_2_instagram_handle_scrubbed_whole(
    tagged: User, caption: str, scrubbed: str
) -> None:
    body = _ig(caption, [tagged, JANE])
    assert not PARTIAL.search(body), body
    assert body.startswith(scrubbed), body


def test_task64_criterion_2_instagram_bare_handle_in_transcript_scrubbed_whole() -> None:
    tagged = {"username": "pebblehaus.nyc", "full_name": "Pebblehaus"}
    body = _ig("latte", [tagged], transcript="pebblehaus.nyc and Pebblehaus.nyc posted it")
    assert not PARTIAL.search(body), body
    assert "pebblehaus" not in body.lower() and ".nyc" not in body


@pytest.mark.parametrize(
    ("tagged", "expected"),
    [
        # No full name: the handle matches the joined cafe form and is kept whole.
        ({"username": "pebblehaus.nyc", "full_name": ""}, "iced latte at @pebblehaus.nyc"),
        # A business with a venue category: the whole account is kept (rule (b)).
        ({"username": "pebblehaus.nyc", "full_name": "Pebblehaus", "is_business_account": True,
          "category": "Coffee shop"}, "iced latte at @pebblehaus.nyc"),
        # Round 2 (decisions 1 and 4, like p2 "malou"): the one-word full name does not
        # match, so it is a person word and wins; the handle goes, whole.
        ({"username": "pebblehaus.nyc", "full_name": "Pebblehaus"}, "iced latte at @[user]"),
    ],
)  # fmt: skip
def test_task64_criterion_2_instagram_cafe_handle_kept_whole(tagged: User, expected: str) -> None:
    body = _ig("iced latte at @pebblehaus.nyc", [tagged], keep=["Pebble Haus"])
    assert not PARTIAL.search(body), body
    assert body == expected, body


# --- Criterion 1 and 2: TikTok ------------------------------------------------------------


def test_task64_criterion_1_tiktok_tagged_cafe_display_name_survives() -> None:
    desc = "Coffee on tap at @Caffe Paradiso 🔥"
    body = _tt(desc, [_tag(desc, "@Caffe Paradiso")], "Caffe Paradiso has cannoli", CAFES)
    assert "Coffee on tap at @Caffe Paradiso 🔥" in body
    assert "Transcript:\nCaffe Paradiso has cannoli" in body
    assert "[user]" not in body and "[name]" not in body


def test_task64_criterion_1_tiktok_tagged_cafe_unique_id_survives() -> None:
    desc = "Coffee on tap at @Caffe Paradiso"
    tag = _tag(desc, "@Caffe Paradiso", user_unique_id="caffeparadiso")
    body = _tt(desc, [tag], "caffeparadiso posted the menu", CAFES)
    assert "at @Caffe Paradiso" in body
    assert "Transcript:\ncaffeparadiso posted the menu" in body


@pytest.mark.parametrize("handle", ["caffeparadiso", "caffe_paradiso", "caffeparadiso.nyc"])
def test_task64_criterion_1_tiktok_tagged_cafe_handle_survives(handle: str) -> None:
    desc = f"Coffee on tap @{handle} 🔥"
    for tag in (_tag(desc, f"@{handle}"), _tag(desc, f"@{handle}", user_unique_id=handle)):
        body = _tt(desc, [tag], f"shoutout @{handle}", CAFES)
        assert desc in body
        assert f"Transcript:\nshoutout @{handle}" in body


def test_task64_criterion_1_tiktok_tagged_person_is_scrubbed() -> None:
    desc = "matcha with @Jane Roe and @janeroe"
    tags = [_tag(desc, "@Jane Roe", user_unique_id="janeroe"), _tag(desc, "@janeroe")]
    body = _tt(desc, tags, "shoutout @Jane roe and janeroe", CAFES)
    assert "Jane" not in body and "Roe" not in body and "janeroe" not in body


def test_task64_criterion_1_tiktok_cafe_kept_and_person_scrubbed_in_one_post() -> None:
    desc = "Coffee on tap at @Caffe Paradiso with @Jane Roe"
    tags = [_tag(desc, "@Caffe Paradiso"), _tag(desc, "@Jane Roe", user_unique_id="janeroe")]
    body = _tt(desc, tags, None, CAFES)
    assert body.startswith("Coffee on tap at @Caffe Paradiso with @[user]"), body
    assert "Jane" not in body and "Roe" not in body


def test_task64_criterion_1_tiktok_creator_own_handle_kept_nickname_scrubbed() -> None:
    desc = "follow @wheretoworknyc, Jane Private here at @Caffe Paradiso"
    body = _tt(desc, [_tag(desc, "@Caffe Paradiso")], None, CAFES, nickname="Jane Private")
    assert "follow @wheretoworknyc" in body
    assert "Jane" not in body and "Private" not in body
    assert "at @Caffe Paradiso" in body


@pytest.mark.parametrize(
    ("shown", "uid"),
    [("@Grace", "grace"), ("@Devocion", "devocion"), ("@Paradiso", "paradiso")],
)
def test_task64_guard_tiktok_one_word_or_partial_cafe_match_is_scrubbed(
    shown: str, uid: str
) -> None:
    desc = f"latte with {shown} today"
    body = _tt(desc, [_tag(desc, shown, user_unique_id=uid)], None, CAFES)
    assert body.startswith("latte with @[user] today"), body


@pytest.mark.parametrize(
    ("desc", "shown", "keep", "expected"),
    [
        # Offsets that end before ".nyc" (live misalignment) or cover the whole handle.
        ("iced latte at @pebblehaus.nyc today", "@pebblehaus", (),
         "iced latte at @[user] today"),
        ("iced latte at @pebblehaus.nyc today", "@pebblehaus.nyc", (),
         "iced latte at @[user] today"),
        ("Coffee at @cafe.nyc today", "@cafe", (), "Coffee at @[user] today"),
        ("iced latte at @pebblehaus.nyc today", "@pebblehaus", ("Pebble Haus",),
         "iced latte at @pebblehaus.nyc today"),
    ],
)  # fmt: skip
def test_task64_criterion_2_tiktok_handle_kept_or_scrubbed_whole(
    desc: str, shown: str, keep: tuple[str, ...], expected: str
) -> None:
    body = _tt(desc, [_tag(desc, shown)], None, keep)
    assert not PARTIAL.search(body), body
    assert body.startswith(expected), body


# --- prepare --cafes feeds rule (a) -------------------------------------------------------


def test_task64_criterion_1_read_rows_cafes_keep_tagged_instagram_cafe(tmp_path: Path) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    item = _ig_item("Coffee on tap at Caffe Paradiso @caffeparadiso", [PARADISO, JANE])
    (raw / "page.json").write_text(json.dumps({"items": [{"media": item}]}), encoding="utf-8")
    creators = {"tiktok": {}, "instagram": {"nycbrew": 9}}
    rows = read_rows("instagram", raw, creators, frozenset(CAFES)).rows
    assert len(rows) == 1
    assert "Coffee on tap at Caffe Paradiso @caffeparadiso" in rows[0].body
    without = read_rows("instagram", raw, creators, frozenset()).rows
    assert "Paradiso" not in without[0].body


def test_task64_criterion_1_prepare_cli_cafes_keep_tagged_instagram_cafe(tmp_path: Path) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    item = _ig_item("Coffee on tap at Caffe Paradiso @caffeparadiso", [PARADISO])
    (raw / "page.json").write_text(json.dumps({"items": [item]}), encoding="utf-8")
    creators = tmp_path / "creators.json"
    creators.write_text("null", encoding="utf-8")
    cafes = tmp_path / "cafes.json"
    cafes.write_text(json.dumps(CAFES), encoding="utf-8")
    out = tmp_path / "out"
    code = prepare.main(["--kind", "instagram", "--raw", str(raw), "--creators", str(creators),
                         "--cafes", str(cafes), "--out", str(out)])  # fmt: skip
    assert code == prepare.EXIT_OK
    sql = "".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    assert "Coffee on tap at Caffe Paradiso @caffeparadiso" in sql
