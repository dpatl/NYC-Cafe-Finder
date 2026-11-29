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

All handles, names and venues are invented except the task 64 doc 181 cafe name.
"""

from __future__ import annotations

import re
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


def _words(body: str) -> list[str]:
    return re.findall(r"\w+", body)


def _has_word(body: str, word: str) -> bool:
    """``word`` appears as a whole word, in any case."""
    return word.lower() in (w.lower() for w in _words(body))


def _caption(body: str) -> str:
    return body.split("\n\nTranscript:")[0]


def _transcript(body: str) -> str:
    return body.split("\n\nTranscript:\n", 1)[1]


# --- Criterion 1: a tagged person's display name is scrubbed by parts ----------------------


def test_task66_criterion_1_tagged_person_display_name_scrubbed_in_caption_and_transcript() -> None:
    desc = "matcha with @Jane Roe today. Jane loved the outlets"
    tag = _tag(desc, "@Jane Roe", user_unique_id="janeroe")
    body = _tt(desc, [tag], "Jane Roe hi\nmet jane today, ROE agreed, roe too")
    for word in ("Jane", "jane", "Roe", "roe", "janeroe"):
        assert not _has_word(body, word), f"{word!r} leaked: {body!r}"
    assert _caption(body).startswith("matcha with @[user] today."), body
    assert "loved the outlets" in body
    transcript = _transcript(body)
    for context in ("hi", "met", "today", "agreed", "too"):
        assert _has_word(transcript, context), f"{context!r} lost: {transcript!r}"


def test_task66_criterion_1_display_name_scrubbed_with_and_without_at_sign() -> None:
    desc = "wifi with @Jane Roe"
    body = _tt(desc, [_tag(desc, "@Jane Roe")], "@Jane said hi, then Roe said bye")
    assert not _has_word(body, "Jane") and not _has_word(body, "Roe"), body
    assert "said hi" in body and "said bye" in body


def test_task66_criterion_1_tag_without_unique_id_is_scrubbed_by_parts() -> None:
    # Live tags carry only user_id and sec_uid; the display name comes from the offsets.
    desc = "laptop day with @Jane Roe"
    body = _tt(desc, [_tag(desc, "@Jane Roe")], "Jane Roe hi")
    assert not _has_word(body, "Jane") and not _has_word(body, "Roe"), body


def test_task66_criterion_1_one_word_display_name_scrubbed_in_transcript() -> None:
    desc = "latte with @Grace 🌸"
    body = _tt(desc, [_tag(desc, "@Grace", user_unique_id="gracie")], "Grace said hi")
    assert not _has_word(body, "Grace"), body
    assert "said hi" in _transcript(body)


def test_task66_criterion_1_one_word_display_name_scrubbed_in_any_case() -> None:
    desc = "latte with @Grace"
    body = _tt(desc, [_tag(desc, "@Grace")], "grace said hi and GRACE waved")
    assert not _has_word(body, "grace"), body
    assert "said hi" in body and "waved" in body


@pytest.mark.parametrize(
    ("shown", "parts"),
    [
        ("@Jane 🌸 Roe", ("Jane", "Roe")),
        ("@Jane R.", ("Jane",)),
        ("@Jane Roe 🌸✨", ("Jane", "Roe")),
        ("@Jane-Marie Roe", ("Jane", "Marie", "Roe")),
    ],
)
def test_task66_criterion_1_display_name_with_emoji_or_punctuation_scrubbed_by_parts(
    shown: str, parts: tuple[str, ...]
) -> None:
    desc = f"wifi with {shown} here"
    transcript = " and ".join(f"{p} said hi" for p in parts)
    body = _tt(desc, [_tag(desc, shown)], transcript)
    for part in parts:
        assert not _has_word(body, part), f"{part!r} leaked: {body!r}"
    assert "said hi" in _transcript(body)


def test_task66_criterion_1_display_name_scrubbed_in_photo_text() -> None:
    desc = "photo dump with @Jane Roe"
    body = _tt(
        desc,
        [_tag(desc, "@Jane Roe")],
        None,
        photo_text=["Jane Roe at the window seat", "jane with a cortado"],
    )
    assert not _has_word(body, "Jane") and not _has_word(body, "Roe"), body
    assert "at the window seat" in body and "with a cortado" in body


def test_task66_criterion_1_two_tagged_people_both_scrubbed_by_parts() -> None:
    desc = "study crew: @Jane Roe and @Tess Quillon"
    tags = [_tag(desc, "@Jane Roe"), _tag(desc, "@Tess Quillon")]
    body = _tt(desc, tags, "Tess brought snacks, jane brought the charger, Quillon left")
    for word in ("Jane", "Roe", "Tess", "Quillon"):
        assert not _has_word(body, word), f"{word!r} leaked: {body!r}"
    assert "brought snacks" in body and "brought the charger" in body


def test_task66_criterion_1_partly_kept_tag_scrubs_the_person_display_name() -> None:
    # The unique_id is a cafe handle (kept, rule (a)); the display name is a person's.
    desc = "Coffee at @Jane Roe"
    tag = _tag(desc, "@Jane Roe", user_unique_id="caffeparadiso")
    body = _tt(desc, [tag], "Jane said the cannoli were great", CAFES)
    assert not _has_word(body, "Jane") and not _has_word(body, "Roe"), body
    assert "the cannoli were great" in body


# --- Guards: stopwords and generic words in a person's display name -----------------------


def test_task66_guard_all_stopword_display_name_scrubs_no_words() -> None:
    desc = "wifi with @The Coffee Guy here"
    transcript = "the coffee guy said the coffee is great"
    body = _tt(desc, [_tag(desc, "@The Coffee Guy")], transcript)
    # The whole tag after "@" is still dropped, as today.
    assert _caption(body) == "wifi with @[user] here", body
    assert _transcript(body) == transcript, body
    assert "[name]" not in body


def test_task66_guard_stopwords_survive_beside_a_scrubbed_name_part() -> None:
    desc = "wifi with @The Coffee Guy Marco"
    body = _tt(desc, [_tag(desc, "@The Coffee Guy Marco")], "Marco said the coffee is great")
    assert not _has_word(body, "Marco"), body
    assert "the coffee is great" in _transcript(body), body


def test_task66_guard_generic_cafe_word_in_a_person_name_is_scrubbed() -> None:
    # Decision: a non-stopword word of a person's display name is scrubbed even when it
    # is also a food or cafe word (the conservative option).
    desc = "pastry run with @Croissant Carla"
    transcript = "Croissant Carla says the croissant here is flaky, CROISSANT heaven"
    body = _tt(desc, [_tag(desc, "@Croissant Carla")], transcript)
    assert not _has_word(body, "Carla"), body
    assert not _has_word(body, "croissant"), body
    assert "is flaky" in body
    assert "pastry run with @[user]" in body


def test_task66_guard_short_function_words_in_a_display_name_survive() -> None:
    desc = "laptop day with @Tess of Elmhurst"
    body = _tt(desc, [_tag(desc, "@Tess of Elmhurst")], "Tess ordered a cup of tea")
    assert not _has_word(body, "Tess") and not _has_word(body, "Elmhurst"), body
    assert "a cup of tea" in _transcript(body), body


# --- Criterion 2: venue tags kept per task 64 -----------------------------------------------


def test_task66_criterion_2_kept_venue_tag_stays_intact_in_caption_and_transcript() -> None:
    desc = "Coffee on tap at @Caffe Paradiso 🔥"
    transcript = "Caffe Paradiso has cannoli, caffe paradiso forever"
    body = _tt(desc, [_tag(desc, "@Caffe Paradiso")], transcript, CAFES)
    assert "Coffee on tap at @Caffe Paradiso 🔥" in body
    assert _transcript(body) == transcript
    assert "[name]" not in body and "[user]" not in body


def test_task66_criterion_2_kept_venue_intact_next_to_a_scrubbed_person() -> None:
    desc = "Coffee on tap at @Caffe Paradiso with @Jane Roe"
    tags = [_tag(desc, "@Caffe Paradiso"), _tag(desc, "@Jane Roe", user_unique_id="janeroe")]
    body = _tt(desc, tags, "Jane says Caffe Paradiso has the best cannoli", CAFES)
    assert body.startswith("Coffee on tap at @Caffe Paradiso with @[user]"), body
    assert "Caffe Paradiso has the best cannoli" in _transcript(body)
    assert not _has_word(body, "Jane") and not _has_word(body, "Roe"), body


def test_task66_criterion_2_person_word_wins_inside_a_kept_venue_name() -> None:
    # Task 64 decision 4: a tagged person's word inside a kept name becomes [name].
    desc = "Coffee at @Caffe Paradiso with @Paradiso Pat"
    tags = [_tag(desc, "@Caffe Paradiso"), _tag(desc, "@Paradiso Pat")]
    body = _tt(desc, tags, "we love Caffe Paradiso, Pat says", CAFES)
    assert not _has_word(body, "Paradiso"), body
    assert not _has_word(body, "Pat"), body
    assert "Caffe" in _transcript(body)


def test_task66_criterion_2_kept_venue_handle_tag_stays_intact() -> None:
    desc = "Coffee on tap @caffeparadiso with @Jane Roe"
    tags = [_tag(desc, "@caffeparadiso"), _tag(desc, "@Jane Roe")]
    body = _tt(desc, tags, "shoutout @caffeparadiso, Jane approves", CAFES)
    assert body.startswith("Coffee on tap @caffeparadiso with @[user]"), body
    assert "shoutout @caffeparadiso" in body
    assert not _has_word(body, "Jane"), body


# --- The creator's own handle and display name: as today ----------------------------------


def test_task66_creator_own_handle_kept() -> None:
    desc = f"follow @{OWN} for more, with @Jane Roe"
    body = _tt(desc, [_tag(desc, f"@{OWN}"), _tag(desc, "@Jane Roe")], f"I'm {OWN} hi")
    assert f"follow @{OWN} for more" in body
    assert f"I'm {OWN} hi" in body
    assert not _has_word(body, "Jane"), body


def test_task66_creator_multi_word_display_name_scrubbed_whole_in_any_case() -> None:
    desc = f"follow @{OWN} with Mia Chen"
    body = _tt(desc, [], "Mia Chen here, mia chen again", nickname="Mia Chen")
    assert f"follow @{OWN} with [name]" in body
    assert "Transcript:\n[name] here, [name] again" in body


def test_task66_creator_one_word_display_name_scrubbed_as_written_and_upper() -> None:
    body = _tt("latte day", [], "Grace here, GRACE there", nickname="Grace")
    assert "Transcript:\n[name] here, [name] there" in body
