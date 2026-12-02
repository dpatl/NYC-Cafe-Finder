"""Task 66: scrub tagged TikTok display names by their parts in every text.

Before task 66 a TikTok ``text_extra`` display name was only dropped whole after
``@`` (task 45 policy), so a tagged person's name survived elsewhere: "Jane Roe hi" in
a transcript. Now each tag that ``kept_identifiers`` does not keep as a venue is a
person: every word of its display name (stopwords excluded) is scrubbed in the caption,
the transcript and photo text, with or without ``@`` before it.

Design choices pinned here:

- **Any case.** TikTok transcripts are machine text and mostly lower case, so a part
  is scrubbed in any case ("met jane today", "ROE"), not only in Title and UPPER case
  as Instagram does today.
- **Stopwords survive.** A display name made only of stopwords ("The Coffee Guy")
  scrubs no words; its whole tag after ``@`` is still dropped, as today. In a mixed
  name ("The Coffee Guy Marco") only the non-stopword parts go.
- **Generic cafe-ish words that are not stopwords are scrubbed** (the conservative
  option): "Croissant" in a person's display name "Croissant Carla" is scrubbed in
  any case, even where it reads as a pastry.
- **Short function words survive.** "of" in "Tess of Elmhurst" is not scrubbed from
  lower-case prose ("a cup of tea").
- **Venues.** A tag kept by task 64 rule (a) (its display name is a ``keep_names``
  cafe of two or more words) stays intact everywhere, unless one of its words is a
  tagged person's word (task 64 decision 4: the person word wins, "Caffe [name]").
- **The creator, as today.** The creator's own ``@handle`` is kept. The creator's
  display name (nickname) is scrubbed as a whole multi-word name in any case, and a
  one-word nickname as written and in UPPER case; it is not scrubbed by its parts.

Task 68 (owner decision, 2026-12-02: "i do not care about hiding peoples names")
replaces the by-parts rule: a TikTok tag's display name, person or venue, stays
visible as written everywhere, and no part of it is scrubbed. The cases below keep
their inputs and now expect the text unchanged. The creator rules are unchanged.

All handles, names and venues are invented except the task 64 doc 181 cafe name.
"""

from __future__ import annotations

from collections.abc import Sequence

import pytest

from pipeline.harvest.tiktok import from_tiktok

CAFES = ["CAFFE PARADISO", "Blank Street Coffee", "Bluestone Lane", "Devocion", "GRACE"]
OWN = "wheretoworknyc"


def _tag(desc: str, shown: str, **fields: object) -> dict[str, object]:
    """A ``text_extra`` mention whose offsets (UTF-16 units) point at ``shown``."""
    start = len(desc[: desc.index(shown)].encode("utf-16-le")) // 2
    length = len(shown.encode("utf-16-le")) // 2
    return {"type": 0, "user_id": "7000066", "sec_uid": "MS4wInvented66", "start": start,
            "end": start + length, **fields}  # fmt: skip


def _item(
    desc: str,
    tags: list[dict[str, object]],
    nickname: str = "Where To Work",
    photo_text: Sequence[str] = (),
) -> dict[str, object]:
    item: dict[str, object] = {
        "aweme_id": "7700000000000000066",
        "author": {"unique_id": OWN, "nickname": nickname},
        "desc": desc,
        "text_extra": tags,
        "create_time": 1764000000,
    }
    if photo_text:
        item["image_post_info"] = {
            "title": photo_text[0],
            "images": [{"alt_text": t} for t in photo_text[1:]],
        }
    return item


def _tt(
    desc: str,
    tags: list[dict[str, object]],
    transcript: str | None = None,
    keep: Sequence[str] = (),
    nickname: str = "Where To Work",
    photo_text: Sequence[str] = (),
) -> str:
    item = _item(desc, tags, nickname, photo_text)
    return from_tiktok(item, transcript, {}, keep_names=keep).body


def _caption(body: str) -> str:
    return body.split("\n\nTranscript:")[0]


def _transcript(body: str) -> str:
    return body.split("\n\nTranscript:\n", 1)[1]


# --- Criterion 1 (task 68): a tagged person's display name stays visible ------------------


def test_task68_tagged_person_display_name_visible_in_caption_and_transcript() -> None:
    desc = "matcha with @Jane Roe today. Jane loved the outlets"
    tag = _tag(desc, "@Jane Roe", user_unique_id="janeroe")
    transcript = "Jane Roe hi\nmet jane today, ROE agreed, roe too"
    body = _tt(desc, [tag], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_display_name_visible_with_and_without_at_sign() -> None:
    desc = "wifi with @Jane Roe"
    transcript = "@Jane said hi, then Roe said bye"
    body = _tt(desc, [_tag(desc, "@Jane Roe")], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_tag_without_unique_id_stays_visible() -> None:
    # Live tags carry only user_id and sec_uid; the display name comes from the offsets.
    desc = "laptop day with @Jane Roe"
    body = _tt(desc, [_tag(desc, "@Jane Roe")], "Jane Roe hi")
    assert body == f"{desc}\n\nTranscript:\nJane Roe hi"


def test_task68_one_word_display_name_visible_in_transcript() -> None:
    desc = "latte with @Grace 🌸"
    body = _tt(desc, [_tag(desc, "@Grace", user_unique_id="gracie")], "Grace said hi")
    assert body == f"{desc}\n\nTranscript:\nGrace said hi"


def test_task68_one_word_display_name_visible_in_any_case() -> None:
    desc = "latte with @Grace"
    transcript = "grace said hi and GRACE waved"
    body = _tt(desc, [_tag(desc, "@Grace")], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


@pytest.mark.parametrize(
    ("shown", "parts"),
    [
        ("@Jane 🌸 Roe", ("Jane", "Roe")),
        ("@Jane R.", ("Jane",)),
        ("@Jane Roe 🌸✨", ("Jane", "Roe")),
        ("@Jane-Marie Roe", ("Jane", "Marie", "Roe")),
    ],
)
def test_task68_display_name_with_emoji_or_punctuation_stays_visible(
    shown: str, parts: tuple[str, ...]
) -> None:
    desc = f"wifi with {shown} here"
    transcript = " and ".join(f"{p} said hi" for p in parts)
    body = _tt(desc, [_tag(desc, shown)], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_display_name_visible_in_photo_text() -> None:
    desc = "photo dump with @Jane Roe"
    photo = ["Jane Roe at the window seat", "jane with a cortado"]
    body = _tt(desc, [_tag(desc, "@Jane Roe")], None, photo_text=photo)
    assert body == "\n\n".join([desc, *photo])


def test_task68_two_tagged_people_both_visible() -> None:
    desc = "study crew: @Jane Roe and @Tess Quillon"
    tags = [_tag(desc, "@Jane Roe"), _tag(desc, "@Tess Quillon")]
    transcript = "Tess brought snacks, jane brought the charger, Quillon left"
    body = _tt(desc, tags, transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_partly_kept_tag_person_display_name_visible() -> None:
    # The unique_id is a cafe handle; the display name is a person's. Both stay.
    desc = "Coffee at @Jane Roe"
    tag = _tag(desc, "@Jane Roe", user_unique_id="caffeparadiso")
    transcript = "Jane said the cannoli were great"
    body = _tt(desc, [tag], transcript, CAFES)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


# --- Stopwords, generic words and short words: all stay as written (task 68) ---------------


def test_task68_all_stopword_display_name_stays_visible() -> None:
    desc = "wifi with @The Coffee Guy here"
    transcript = "the coffee guy said the coffee is great"
    body = _tt(desc, [_tag(desc, "@The Coffee Guy")], transcript)
    assert _caption(body) == desc, body
    assert _transcript(body) == transcript, body
    assert "[name]" not in body and "[user]" not in body


def test_task68_stopwords_and_name_part_stay_visible() -> None:
    desc = "wifi with @The Coffee Guy Marco"
    transcript = "Marco said the coffee is great"
    body = _tt(desc, [_tag(desc, "@The Coffee Guy Marco")], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_generic_cafe_word_in_a_person_name_stays_visible() -> None:
    desc = "pastry run with @Croissant Carla"
    transcript = "Croissant Carla says the croissant here is flaky, CROISSANT heaven"
    body = _tt(desc, [_tag(desc, "@Croissant Carla")], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_short_function_words_and_name_stay_visible() -> None:
    desc = "laptop day with @Tess of Elmhurst"
    body = _tt(desc, [_tag(desc, "@Tess of Elmhurst")], "Tess ordered a cup of tea")
    assert body == f"{desc}\n\nTranscript:\nTess ordered a cup of tea"


# --- Criterion 2: venue tags kept per task 64 -----------------------------------------------


def test_task66_criterion_2_kept_venue_tag_stays_intact_in_caption_and_transcript() -> None:
    desc = "Coffee on tap at @Caffe Paradiso 🔥"
    transcript = "Caffe Paradiso has cannoli, caffe paradiso forever"
    body = _tt(desc, [_tag(desc, "@Caffe Paradiso")], transcript, CAFES)
    assert "Coffee on tap at @Caffe Paradiso 🔥" in body
    assert _transcript(body) == transcript
    assert "[name]" not in body and "[user]" not in body


def test_task68_kept_venue_and_person_both_visible() -> None:
    desc = "Coffee on tap at @Caffe Paradiso with @Jane Roe"
    tags = [_tag(desc, "@Caffe Paradiso"), _tag(desc, "@Jane Roe", user_unique_id="janeroe")]
    transcript = "Jane says Caffe Paradiso has the best cannoli"
    body = _tt(desc, tags, transcript, CAFES)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_person_word_inside_a_venue_name_stays_visible() -> None:
    # Task 68 replaces task 64 decision 4: no "[name]" inside a kept venue name.
    desc = "Coffee at @Caffe Paradiso with @Paradiso Pat"
    tags = [_tag(desc, "@Caffe Paradiso"), _tag(desc, "@Paradiso Pat")]
    body = _tt(desc, tags, "we love Caffe Paradiso, Pat says", CAFES)
    assert body == f"{desc}\n\nTranscript:\nwe love Caffe Paradiso, Pat says"


def test_task66_criterion_2_kept_venue_handle_tag_stays_intact() -> None:
    desc = "Coffee on tap @caffeparadiso with @Jane Roe"
    tags = [_tag(desc, "@caffeparadiso"), _tag(desc, "@Jane Roe")]
    body = _tt(desc, tags, "shoutout @caffeparadiso, Jane approves", CAFES)
    # Task 68: the person tag beside it stays visible too.
    assert body == f"{desc}\n\nTranscript:\nshoutout @caffeparadiso, Jane approves"


# --- The creator's own handle and display name: as today ----------------------------------


def test_task66_creator_own_handle_kept() -> None:
    desc = f"follow @{OWN} for more, with @Jane Roe"
    body = _tt(desc, [_tag(desc, f"@{OWN}"), _tag(desc, "@Jane Roe")], f"I'm {OWN} hi")
    assert f"follow @{OWN} for more" in body
    assert f"I'm {OWN} hi" in body
    # Task 68: the tagged person beside it stays visible.
    assert f"follow @{OWN} for more, with @Jane Roe" in body


def test_task66_creator_multi_word_display_name_scrubbed_whole_in_any_case() -> None:
    desc = f"follow @{OWN} with Mia Chen"
    body = _tt(desc, [], "Mia Chen here, mia chen again", nickname="Mia Chen")
    assert f"follow @{OWN} with [name]" in body
    assert "Transcript:\n[name] here, [name] again" in body


def test_task66_creator_one_word_display_name_scrubbed_as_written_and_upper() -> None:
    body = _tt("latte day", [], "Grace here, GRACE there", nickname="Grace")
    assert "Transcript:\n[name] here, [name] there" in body
