"""Task 66 review round 2: short words must not leak first names, and the creator's own
handle is never corrupted.

1. A short function word of a tagged TikTok display name ("of", "per", "via", "is")
   is skipped only when it is **not the first word** of the name and **at least one
   other word** of the name is scrubbed. Otherwise it is a name part and is scrubbed
   in any case: "@Per Nilsson" scrubs "per", and a one-word tag "@Per" scrubs "Per".
   The same rule decides ``SocialScrubber``'s person words, so a first-word short name
   still wins inside a kept venue name ("Via Carota" next to a tagged "Via Chen").
   "Tess of Elmhurst" still leaves "a cup of tea".
2. The creator's own ``@handle`` survives even when it equals a word of a tagged
   person's display name, in any case ("@ana", "@ANA" next to a tag "@Ana Lee").

Task 68 (owner decision, 2026-12-02) replaces point 1: tagged display names are no
longer scrubbed by parts, so those cases now expect the text unchanged. Point 2 (the
creator's own handle) is unchanged.

All handles, names and venues are invented.
"""

from __future__ import annotations

from collections.abc import Sequence

import pytest

from pipeline.harvest.tiktok import from_tiktok


def _tag(desc: str, shown: str, **fields: object) -> dict[str, object]:
    """A ``text_extra`` mention whose offsets (UTF-16 units) point at ``shown``."""
    start = len(desc[: desc.index(shown)].encode("utf-16-le")) // 2
    length = len(shown.encode("utf-16-le")) // 2
    return {"type": 0, "user_id": "7000066", "sec_uid": "MS4wInvented66", "start": start,
            "end": start + length, **fields}  # fmt: skip


def _tt(
    desc: str,
    tags: list[dict[str, object]],
    transcript: str | None = None,
    keep: Sequence[str] = (),
    own: str = "wheretoworknyc",
    nickname: str = "Where To Work",
) -> str:
    item = {
        "aweme_id": "7700000000000000066",
        "author": {"unique_id": own, "nickname": nickname},
        "desc": desc,
        "text_extra": tags,
        "create_time": 1764000000,
    }
    return from_tiktok(item, transcript, {}, keep_names=keep).body


# --- 1 (task 68). Tagged display names, short words included, stay visible ---------------


def test_task68_review2_short_first_word_of_display_name_stays_visible() -> None:
    desc = "latte with @Per Nilsson today"
    transcript = "per came by, Per said hi, PER waved"
    body = _tt(desc, [_tag(desc, "@Per Nilsson")], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


@pytest.mark.parametrize("word", ["Per", "Via", "Is"])
def test_task68_review2_one_word_short_display_name_stays_visible(word: str) -> None:
    desc = f"latte with @{word} today"
    transcript = f"{word} said hi, {word.lower()} too, {word.upper()} again"
    body = _tt(desc, [_tag(desc, f"@{word}")], transcript)
    assert body == f"{desc}\n\nTranscript:\n{transcript}"


def test_task68_review2_short_word_and_first_name_stay_visible() -> None:
    desc = "laptop day with @Tess of Elmhurst"
    body = _tt(desc, [_tag(desc, "@Tess of Elmhurst")], "Tess ordered a cup of tea")
    assert body == f"{desc}\n\nTranscript:\nTess ordered a cup of tea"


def test_task68_review2_short_first_name_and_venue_name_stay_visible() -> None:
    desc = "Coffee at @Via Carota with @Via Chen"
    tags = [_tag(desc, "@Via Carota"), _tag(desc, "@Via Chen")]
    body = _tt(desc, tags, "Via Carota rocks, via said hi", keep=["Via Carota"])
    assert body == f"{desc}\n\nTranscript:\nVia Carota rocks, via said hi"


# --- 2. The creator's own handle is never corrupted ---------------------------------------


@pytest.mark.parametrize("written", ["@ana", "@ANA", "@Ana"])
def test_task66_review2_own_handle_equal_to_a_tagged_name_word_is_kept(written: str) -> None:
    desc = f"me {written} with @Ana Lee"
    body = _tt(desc, [_tag(desc, "@Ana Lee")], f"follow {written} for more", own="ana")
    # Task 68: the tagged "@Ana Lee" stays visible beside the creator's own handle.
    assert body == f"{desc}\n\nTranscript:\nfollow {written} for more", body


def test_task68_review2_own_handle_kept_and_tagged_name_visible() -> None:
    desc = "me @ana with @Ana Lee"
    body = _tt(desc, [_tag(desc, "@Ana Lee")], "Ana Lee and lee said hi to @ana", own="ana")
    assert body == f"{desc}\n\nTranscript:\nAna Lee and lee said hi to @ana", body
