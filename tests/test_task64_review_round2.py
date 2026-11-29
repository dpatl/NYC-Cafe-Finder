"""Task 64 review round 2: the keep rule must not leak people's names.

The coordinator's decision (conservative, under the owner's delegation):

1. Under rule (a) a matching identifier is kept on its own: a handle that matches a
   cafe keeps only the handle, a full name that matches keeps only the name. Only
   rule (b), the business flag, keeps the whole account.
2. A joined cafe form ("malou" for "Ma Lou") never matches a one-word full name. A
   separator-free handle that equals a joined two-word cafe form may be kept
   (``@caffeparadiso``, ``@malou`` with no name), but never when it is also a word of a
   tagged person's name on the post (point 4).
3. Person categories are compared after folding case and turning ``_`` and ``-`` into
   spaces. Any of ``business_category_name``, ``category`` or ``category_name`` being a
   person category rejects the account. A business flag with an empty or missing
   category does not count.
4. A kept form never masks a word of a tagged person's name or of the creator's
   display name: the person's name wins.
5. TikTok tag widening is anchored to the tag and crosses a single ``.`` or ``_`` per
   segment, so "@cafe...amazing" keeps "amazing", and a person tag is not widened to
   a different handle.
6. Private-use characters are stripped on every social path, so "jane\\ue000roe"
   never gives "@[user]roe".

Probe ids (P1 ...) are the reviewer's. All handles, names and venues are invented
except the doc 181 cafe name.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence

import pytest

from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.tiktok import from_tiktok

User = Mapping[str, object]
CREATOR: User = {"username": "nycbrew", "full_name": "Laptop Cafes NYC"}
K = ["Grace Street", "Joe Coffee", "Ma Lou", "Caffe Paradiso"]
PARADISO: User = {"username": "caffeparadiso", "full_name": "Caffe Paradiso"}
JANE: User = {"username": "janeroe", "full_name": "Jane Roe"}
# A placeholder fused with leftover letters: "@[user]roe", "[name]ne".
FUSED = re.compile(r"\[(?:user|name)\]\w|\w\[(?:user|name)\]")
PUA = re.compile("[-\U000f0000-\U000ffffd\U00100000-\U0010fffd]")


def _ig(
    caption: str,
    tagged: Sequence[User],
    transcript: str | None = None,
    keep: Sequence[str] = (),
    *,
    creator: User = CREATOR,
    alt: str | None = None,
) -> str:
    item: dict[str, object] = {
        "code": "DInvented64r2",
        "user": dict(creator),
        "product_type": "clips",
        "media_type": 2,
        "caption": {"text": caption},
        "usertags": {"in": [{"user": dict(u)} for u in tagged]},
        "taken_at": 1764000000,
    }
    if alt is not None:
        item["accessibility_caption"] = alt
    return from_instagram(item, {"nycbrew": 9}, transcript=transcript, keep_names=keep).body


def _tag(desc: str, shown: str, **fields: object) -> dict[str, object]:
    start = desc.index(shown)
    return {"type": 0, "user_id": "7000064", "sec_uid": "MS4wInvented64", "start": start,
            "end": start + len(shown), **fields}  # fmt: skip


def _tt(
    desc: str,
    tags: Sequence[Mapping[str, object]],
    transcript: str | None = None,
    keep: Sequence[str] = (),
) -> str:
    item = {
        "aweme_id": "7700000000000000642",
        "author": {"unique_id": "wheretoworknyc", "nickname": "Where To Work"},
        "desc": desc,
        "text_extra": [dict(t) for t in tags],
        "create_time": 1764000000,
    }
    return from_tiktok(item, transcript, {}, keep_names=keep).body


def _leaked(body: str, secrets: Sequence[str]) -> list[str]:
    return [s for s in secrets if s in body]


# --- 1. Rule (a) keeps only the identifier that matches ------------------------------------


def test_task64_review2_p1_cafe_handle_kept_person_full_name_scrubbed() -> None:
    tagged = {"username": "joecoffee", "full_name": "Joe Coffman"}
    body = _ig("with @joecoffee", [tagged], "Joe Coffman says hi", K)
    assert "with @joecoffee" in body
    assert not _leaked(body, ["Coffman", "Joe Coffman"]), body


def test_task64_review2_p1b_cafe_handle_does_not_keep_the_person_name() -> None:
    tagged = {"username": "grace.street.nyc", "full_name": "Jane Roe"}
    body = _ig("with @grace.street.nyc and Jane Roe", [tagged], "Jane Roe says hi",
               ["Grace Street"])  # fmt: skip
    assert "with @grace.street.nyc and" in body
    assert not _leaked(body, ["Jane", "Roe"]), body


def test_task64_review2_cafe_full_name_kept_personal_handle_scrubbed() -> None:
    # The converse: the name matches a cafe, the handle is a person's.
    tagged = {"username": "janeroe", "full_name": "Caffe Paradiso"}
    body = _ig("Coffee on tap at Caffe Paradiso @janeroe (janeroe)", [tagged], None, K)
    assert "Coffee on tap at Caffe Paradiso @[user]" in body
    assert "janeroe" not in body, body


def test_task64_review2_p8_tiktok_cafe_unique_id_does_not_keep_person_display_name() -> None:
    desc = "@Jane Roe at the spot"
    tag = _tag(desc, "@Jane Roe", user_unique_id="caffeparadiso")
    body = _tt(desc, [tag], "Jane Roe hi", ["CAFFE PARADISO"])
    assert not _leaked(body, ["Jane", "Roe"]), body


# --- 2. Joined forms never match a one-word full name --------------------------------------


def test_task64_review2_p2_one_word_name_equal_to_joined_cafe_is_scrubbed() -> None:
    tagged = {"username": "malou", "full_name": "Malou"}
    body = _ig("latte with Malou @malou", [tagged], "Malou loved it", ["Ma Lou"])
    # The full name is scrubbed; the handle is the same word as the person's name, so
    # point 4 scrubs it too.
    assert not _leaked(body, ["Malou", "malou"]), body


def test_task64_review2_separator_free_handle_equal_to_joined_cafe_may_be_kept() -> None:
    # Chosen rule: a separator-free handle equal to a joined two-word cafe form is kept
    # (as @caffeparadiso is) when no person name on the post shares the word.
    tagged = {"username": "malou", "full_name": ""}
    body = _ig("latte at @malou today", [tagged], None, ["Ma Lou"])
    assert "latte at @malou today" in body


# --- 3. Person categories -----------------------------------------------------------------

PERSON_CATEGORIES = [
    # the reviewer's probe list
    "DIGITAL_CREATOR", "personal_blog", "Entrepreneur", "Chef", "Coach", "Fitness trainer",
    "Dancer", "Makeup artist", "Just for fun", "Food blogger", "Politician", "Teacher",
    "Doctor", "Real estate agent",
    # the coordinator's additions, in assorted case and separators
    "fitness_model", "Hair-Stylist", "PRODUCER", "DJ", "Designer", "real-estate agent",
    # any "... blogger" or "... creator"
    "Travel blogger", "Video creator", "CONTENT_CREATOR", "lifestyle-blogger",
]  # fmt: skip


@pytest.mark.parametrize("field", ["category", "category_name", "business_category_name"])
@pytest.mark.parametrize("cat", PERSON_CATEGORIES)
def test_task64_review2_p3_person_category_in_any_field_is_scrubbed(field: str, cat: str) -> None:
    tagged = {**JANE, "is_business_account": True, field: cat}
    body = _ig("with @janeroe, Jane Roe", [tagged], "Jane Roe hi")
    assert not _leaked(body, ["Jane", "Roe", "janeroe"]), body


def test_task64_review2_p3b_verified_entrepreneur_is_scrubbed() -> None:
    tagged = {**JANE, "is_verified": True, "category": "Entrepreneur"}
    body = _ig("with @janeroe", [tagged], "Jane Roe hi")
    assert not _leaked(body, ["Jane", "Roe", "janeroe"]), body


def test_task64_review2_p3c_any_person_category_field_rejects() -> None:
    tagged = {**JANE, "is_business_account": True, "business_category_name": "Coffee Shop",
              "category": "Personal blog"}  # fmt: skip
    body = _ig("with @janeroe", [tagged], "Jane Roe")
    assert not _leaked(body, ["Jane", "Roe", "janeroe"]), body


@pytest.mark.parametrize(
    "flags",
    [
        {"is_business_account": True},
        {"is_business": True},
        {"is_business_account": True, "category": ""},
        {"is_business_account": True, "category": "   "},
        {"is_business_account": True, "category": None},
        {"is_business": True, "category_name": "", "business_category_name": ""},
        {"is_verified": True, "category": ""},
        {"business_category_name": ""},
    ],
)
def test_task64_review2_business_flag_without_category_does_not_count(
    flags: dict[str, object],
) -> None:
    tagged = {"username": "maisonpebble", "full_name": "Maison Pebble", **flags}
    body = _ig("wifi at Maison Pebble @maisonpebble", [tagged], "Maison Pebble here")
    assert not _leaked(body, ["Maison", "Pebble", "maisonpebble"]), body


@pytest.mark.parametrize("cat", ["Coffee shop", "coffee_shop", "COFFEE-SHOP", "Cafe", "Bakery"])
def test_task64_review2_business_with_venue_category_still_kept(cat: str) -> None:
    tagged = {"username": "maisonpebble", "full_name": "Maison Pebble",
              "is_business_account": True, "category": cat}  # fmt: skip
    body = _ig("wifi at Maison Pebble @maisonpebble", [tagged], "Maison Pebble here")
    assert "wifi at Maison Pebble @maisonpebble" in body
    assert "Transcript:\nMaison Pebble here" in body


# --- 4. A person's name wins over a kept form ----------------------------------------------

GRACE_BIZ: User = {"username": "grace", "full_name": "Grace", "is_business_account": True,
                   "category": "Coffee shop"}  # fmt: skip
GRACE_KIM: User = {"username": "grace.kim", "full_name": "Grace Kim"}


def test_task64_review2_p4_person_name_parts_win_over_kept_business() -> None:
    body = _ig("Grace Kim came. Grace loved it", [GRACE_BIZ, GRACE_KIM], "Grace said hi")
    assert "Grace" not in body and "Kim" not in body, body


def test_task64_review2_p4_person_name_parts_win_over_kept_handle() -> None:
    # The business handle "@grace" is a word of the tagged person's name, so it goes too.
    body = _ig("at @grace with Grace Kim", [GRACE_BIZ, GRACE_KIM], "grace and Grace said hi")
    assert "grace" not in body.lower() and "Kim" not in body, body


def test_task64_review2_p4_person_word_inside_kept_cafe_name_is_scrubbed() -> None:
    biz = {"username": "gracestreet", "full_name": "Grace Street"}
    body = _ig("Grace Street @gracestreet with Grace Kim", [biz, GRACE_KIM], "Grace said hi",
               ["Grace Street"])  # fmt: skip
    assert "Grace" not in body and "Kim" not in body, body


def test_task64_review2_p5_creator_display_name_wins_over_kept_business() -> None:
    creator = {"username": "nycbrew", "full_name": "Grace"}
    body = _ig("Grace here at @grace", [GRACE_BIZ], "Grace here", creator=creator)
    assert "Grace here" not in body, body


def test_task64_review2_p5b_creator_display_name_equal_to_cafe_stays_scrubbed() -> None:
    # Follows from point 4: the creator's own display name is never kept.
    creator = {"username": "nycbrew", "full_name": "Grace Street"}
    tagged = {"username": "gracestreet", "full_name": "Grace Street"}
    body = _ig("Grace Street here", [tagged], None, K, creator=creator)
    assert "Grace Street here" not in body, body


def test_task64_review2_p10_kept_cafe_does_not_unscrub_a_person() -> None:
    joe = {"username": "joecoffee", "full_name": "Joe Coffee"}
    rivera = {"username": "joer", "full_name": "Joe Rivera"}
    body = _ig("Joe Coffee with Joe Rivera; Joe said", [joe, rivera], "Joe loved it", K)
    assert not _leaked(body, ["Rivera", "Joe said", "Joe loved"]), body


# --- 5. TikTok widening is anchored ----------------------------------------------------------


def test_task64_review2_p7_person_tag_not_widened_to_another_handle() -> None:
    desc = "latte with @Grace then @grace.street.nyc"
    tag = _tag(desc, "@Grace", user_unique_id="gracekim99")
    body = _tt(desc, [tag], "gracekim99 said hi", ["Grace Street"])
    assert "gracekim99" not in body, body
    assert body.startswith("latte with @[user] then"), body


@pytest.mark.parametrize("gap", ["...", "..", "._.", "__"])
def test_task64_review2_p7b_widening_stops_at_a_repeated_separator(gap: str) -> None:
    desc = f"loved @cafe{gap}amazing spot"
    body = _tt(desc, [_tag(desc, "@cafe")])
    assert "amazing spot" in body, body
    assert "cafe" not in body, body


def test_task64_review2_widening_crosses_single_separators() -> None:
    desc = "loved @cafe.nyc_bk today"
    body = _tt(desc, [_tag(desc, "@cafe")])
    assert body.startswith("loved @[user] today"), body


# --- 6. Private-use characters are stripped on every path -----------------------------------

PUA_CHARS = ["", "", "\U000f0000", "\U00100000"]


@pytest.mark.parametrize("pua", PUA_CHARS)
def test_task64_review2_p6c_pua_inside_a_name_never_leaks_part_of_it(pua: str) -> None:
    text = f"with Ja{pua}ne Roe @jane{pua}roe and jane{pua}roe"
    body = _ig(text, [JANE], transcript=text, alt=text)
    assert not PUA.search(body), ascii(body)
    assert not FUSED.search(body), ascii(body)
    assert not _leaked(body.lower(), ["jane", "roe"]), ascii(body)


@pytest.mark.parametrize("pua", PUA_CHARS)
def test_task64_review2_p6_pua_with_a_kept_cafe(pua: str) -> None:
    text = f"{pua} at Caffe Paradiso with @jane{pua}roe Ja{pua}ne Roe {pua}"
    body = _ig(text, [PARADISO, JANE], None, K)
    assert "at Caffe Paradiso with @[user]" in body, ascii(body)
    assert not PUA.search(body) and not FUSED.search(body), ascii(body)
    assert not _leaked(body.lower(), ["jane", "roe"]), ascii(body)


@pytest.mark.parametrize("pua", PUA_CHARS)
def test_task64_review2_p6_tiktok_pua_in_tag_and_transcript(pua: str) -> None:
    # The tag's offsets are on the raw caption, private-use character included.
    desc = f"with @Ja{pua}ne Roe and @jane{pua}roe here"
    tags = [_tag(desc, f"@Ja{pua}ne Roe", user_unique_id="janeroe"), _tag(desc, f"@jane{pua}roe")]
    body = _tt(desc, tags, f"shoutout jane{pua}roe and @Ja{pua}ne Roe")
    assert not PUA.search(body) and not FUSED.search(body), ascii(body)
    assert not _leaked(body.lower(), ["jane", "roe"]), ascii(body)
