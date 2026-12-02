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

Task 68 (owner decision, 2026-12-02: "i do not care about hiding peoples names")
supersedes points 1 to 5: every tagged account, and (review round 2) the creator's
display name, now stay visible as written, so the probes that pinned scrubbing now
expect the text unchanged. Point 6 still holds: hidden
characters are stripped and no placeholder is ever fused with leftover letters.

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


# --- 1. Rule (a) keeps only the identifier that matches ------------------------------------


def test_task68_review2_p1_cafe_handle_and_person_full_name_both_visible() -> None:
    tagged = {"username": "joecoffee", "full_name": "Joe Coffman"}
    body = _ig("with @joecoffee", [tagged], "Joe Coffman says hi", K)
    assert body == "with @joecoffee\n\nTranscript:\nJoe Coffman says hi"


def test_task68_review2_p1b_cafe_handle_and_person_name_both_visible() -> None:
    tagged = {"username": "grace.street.nyc", "full_name": "Jane Roe"}
    body = _ig("with @grace.street.nyc and Jane Roe", [tagged], "Jane Roe says hi",
               ["Grace Street"])  # fmt: skip
    assert body == "with @grace.street.nyc and Jane Roe\n\nTranscript:\nJane Roe says hi"


def test_task68_review2_cafe_full_name_and_personal_handle_both_visible() -> None:
    tagged = {"username": "janeroe", "full_name": "Caffe Paradiso"}
    body = _ig("Coffee on tap at Caffe Paradiso @janeroe (janeroe)", [tagged], None, K)
    assert body == "Coffee on tap at Caffe Paradiso @janeroe (janeroe)"


def test_task68_review2_p8_tiktok_person_display_name_visible() -> None:
    desc = "@Jane Roe at the spot"
    tag = _tag(desc, "@Jane Roe", user_unique_id="caffeparadiso")
    body = _tt(desc, [tag], "Jane Roe hi", ["CAFFE PARADISO"])
    assert body == f"{desc}\n\nTranscript:\nJane Roe hi"


# --- 2. Joined forms never match a one-word full name --------------------------------------


def test_task68_review2_p2_one_word_name_equal_to_joined_cafe_stays_visible() -> None:
    tagged = {"username": "malou", "full_name": "Malou"}
    body = _ig("latte with Malou @malou", [tagged], "Malou loved it", ["Ma Lou"])
    assert body == "latte with Malou @malou\n\nTranscript:\nMalou loved it"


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
def test_task68_review2_p3_person_category_in_any_field_stays_visible(field: str, cat: str) -> None:
    tagged = {**JANE, "is_business_account": True, field: cat}
    body = _ig("with @janeroe, Jane Roe", [tagged], "Jane Roe hi")
    assert body == "with @janeroe, Jane Roe\n\nTranscript:\nJane Roe hi"


def test_task68_review2_p3b_verified_entrepreneur_stays_visible() -> None:
    tagged = {**JANE, "is_verified": True, "category": "Entrepreneur"}
    body = _ig("with @janeroe", [tagged], "Jane Roe hi")
    assert body == "with @janeroe\n\nTranscript:\nJane Roe hi"


def test_task68_review2_p3c_person_category_field_stays_visible() -> None:
    tagged = {**JANE, "is_business_account": True, "business_category_name": "Coffee Shop",
              "category": "Personal blog"}  # fmt: skip
    body = _ig("with @janeroe", [tagged], "Jane Roe")
    assert body == "with @janeroe\n\nTranscript:\nJane Roe"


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
def test_task68_review2_business_flag_without_category_stays_visible(
    flags: dict[str, object],
) -> None:
    tagged = {"username": "maisonpebble", "full_name": "Maison Pebble", **flags}
    body = _ig("wifi at Maison Pebble @maisonpebble", [tagged], "Maison Pebble here")
    assert body == "wifi at Maison Pebble @maisonpebble\n\nTranscript:\nMaison Pebble here"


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


def test_task68_review2_p4_person_and_business_both_visible() -> None:
    body = _ig("Grace Kim came. Grace loved it", [GRACE_BIZ, GRACE_KIM], "Grace said hi")
    assert body == "Grace Kim came. Grace loved it\n\nTranscript:\nGrace said hi"


def test_task68_review2_p4_person_and_business_handle_both_visible() -> None:
    body = _ig("at @grace with Grace Kim", [GRACE_BIZ, GRACE_KIM], "grace and Grace said hi")
    assert body == "at @grace with Grace Kim\n\nTranscript:\ngrace and Grace said hi"


def test_task68_review2_p4_person_word_inside_cafe_name_stays_visible() -> None:
    biz = {"username": "gracestreet", "full_name": "Grace Street"}
    body = _ig("Grace Street @gracestreet with Grace Kim", [biz, GRACE_KIM], "Grace said hi",
               ["Grace Street"])  # fmt: skip
    assert body == "Grace Street @gracestreet with Grace Kim\n\nTranscript:\nGrace said hi"


def test_task68_review2_p5_creator_display_name_and_business_both_visible() -> None:
    # Task 68 review round 2: the creator's display name stays visible too.
    creator = {"username": "nycbrew", "full_name": "Grace"}
    body = _ig("Grace here at @grace", [GRACE_BIZ], "Grace here", creator=creator)
    assert body == "Grace here at @grace\n\nTranscript:\nGrace here", body


def test_task68_review2_p5b_creator_display_name_equal_to_cafe_stays_visible() -> None:
    creator = {"username": "nycbrew", "full_name": "Grace Street"}
    tagged = {"username": "gracestreet", "full_name": "Grace Street"}
    body = _ig("Grace Street here", [tagged], None, K, creator=creator)
    assert body == "Grace Street here", body


def test_task68_review2_p10_cafe_and_person_both_visible() -> None:
    joe = {"username": "joecoffee", "full_name": "Joe Coffee"}
    rivera = {"username": "joer", "full_name": "Joe Rivera"}
    body = _ig("Joe Coffee with Joe Rivera; Joe said", [joe, rivera], "Joe loved it", K)
    assert body == "Joe Coffee with Joe Rivera; Joe said\n\nTranscript:\nJoe loved it"


# --- 5. TikTok widening is anchored ----------------------------------------------------------


def test_task68_review2_p7_person_tag_and_other_handle_stay_visible() -> None:
    desc = "latte with @Grace then @grace.street.nyc"
    tag = _tag(desc, "@Grace", user_unique_id="gracekim99")
    body = _tt(desc, [tag], "gracekim99 said hi", ["Grace Street"])
    assert body == f"{desc}\n\nTranscript:\ngracekim99 said hi"


@pytest.mark.parametrize("gap", ["...", "..", "._.", "__"])
def test_task68_review2_p7b_handle_with_repeated_separator_stays_as_written(gap: str) -> None:
    desc = f"loved @cafe{gap}amazing spot"
    body = _tt(desc, [_tag(desc, "@cafe")])
    assert body == desc, body
    assert not FUSED.search(body), body


def test_task68_review2_handle_with_single_separators_stays_whole() -> None:
    desc = "loved @cafe.nyc_bk today"
    body = _tt(desc, [_tag(desc, "@cafe")])
    assert body == desc, body


# --- 6. Private-use characters are stripped on every path -----------------------------------

PUA_CHARS = ["", "", "\U000f0000", "\U00100000"]


@pytest.mark.parametrize("pua", PUA_CHARS)
def test_task64_review2_p6c_pua_inside_a_name_is_stripped_whole(pua: str) -> None:
    text = f"with Ja{pua}ne Roe @jane{pua}roe and jane{pua}roe"
    body = _ig(text, [JANE], transcript=text, alt=text)
    assert not PUA.search(body), ascii(body)
    assert not FUSED.search(body), ascii(body)
    # Task 68: the cleaned name and handle stay visible.
    assert body.count("with Jane Roe @janeroe and janeroe") == 3, ascii(body)


@pytest.mark.parametrize("pua", PUA_CHARS)
def test_task64_review2_p6_pua_with_a_kept_cafe(pua: str) -> None:
    text = f"{pua} at Caffe Paradiso with @jane{pua}roe Ja{pua}ne Roe {pua}"
    body = _ig(text, [PARADISO, JANE], None, K)
    assert "at Caffe Paradiso with @janeroe Jane Roe" in body, ascii(body)
    assert not PUA.search(body) and not FUSED.search(body), ascii(body)


@pytest.mark.parametrize("pua", PUA_CHARS)
def test_task64_review2_p6_tiktok_pua_in_tag_and_transcript(pua: str) -> None:
    # The tag's offsets are on the raw caption, private-use character included.
    desc = f"with @Ja{pua}ne Roe and @jane{pua}roe here"
    tags = [_tag(desc, f"@Ja{pua}ne Roe", user_unique_id="janeroe"), _tag(desc, f"@jane{pua}roe")]
    body = _tt(desc, tags, f"shoutout jane{pua}roe and @Ja{pua}ne Roe")
    assert not PUA.search(body) and not FUSED.search(body), ascii(body)
    assert body == (
        "with @Jane Roe and @janeroe here\n\nTranscript:\nshoutout janeroe and @Jane Roe"
    ), ascii(body)
