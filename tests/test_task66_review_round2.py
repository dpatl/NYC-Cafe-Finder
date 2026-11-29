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

All handles, names and venues are invented.
"""

from __future__ import annotations

import re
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


def _has_word(body: str, word: str) -> bool:
    """``word`` appears as a whole word, in any case."""
    return re.search(rf"(?<!\w){re.escape(word)}(?!\w)", body, re.IGNORECASE) is not None


def _transcript(body: str) -> str:
    return body.split("\n\nTranscript:\n", 1)[1]


# --- 1. Short words must not leak first names ---------------------------------------------


def test_task66_review2_short_first_word_of_display_name_is_scrubbed_in_any_case() -> None:
    desc = "latte with @Per Nilsson today"
    body = _tt(desc, [_tag(desc, "@Per Nilsson")], "per came by, Per said hi, PER waved")
    assert not _has_word(body, "per"), body
    assert not _has_word(body, "Nilsson"), body
    transcript = _transcript(body)
    for context in ("came by", "said hi", "waved"):
        assert context in transcript, transcript


@pytest.mark.parametrize("word", ["Per", "Via", "Is"])
def test_task66_review2_one_word_short_display_name_is_scrubbed(word: str) -> None:
    desc = f"latte with @{word} today"
    transcript = f"{word} said hi, {word.lower()} too, {word.upper()} again"
    body = _tt(desc, [_tag(desc, f"@{word}")], transcript)
    assert not _has_word(body, word), body
    assert "said hi" in body and "too" in body and "again" in body


def test_task66_review2_guard_short_word_after_a_scrubbed_first_name_survives() -> None:
    desc = "laptop day with @Tess of Elmhurst"
    body = _tt(desc, [_tag(desc, "@Tess of Elmhurst")], "Tess ordered a cup of tea")
    assert not _has_word(body, "Tess") and not _has_word(body, "Elmhurst"), body
    assert "a cup of tea" in _transcript(body), body


def test_task66_review2_short_first_name_wins_inside_a_kept_venue_name() -> None:
    # The same rule decides SocialScrubber's person words: "Via" is the first word of a
    # tagged person's name, so it becomes [name] inside the kept "Via Carota".
    desc = "Coffee at @Via Carota with @Via Chen"
    tags = [_tag(desc, "@Via Carota"), _tag(desc, "@Via Chen")]
    body = _tt(desc, tags, "Via Carota rocks, via said hi", keep=["Via Carota"])
    assert not _has_word(body, "Via"), body
    assert not _has_word(body, "Chen"), body
    assert "Carota" in body and "rocks" in body and "said hi" in body


# --- 2. The creator's own handle is never corrupted ---------------------------------------


@pytest.mark.parametrize("written", ["@ana", "@ANA", "@Ana"])
def test_task66_review2_own_handle_equal_to_a_tagged_name_word_is_kept(written: str) -> None:
    desc = f"me {written} with @Ana Lee"
    body = _tt(desc, [_tag(desc, "@Ana Lee")], f"follow {written} for more", own="ana")
    assert body.startswith(f"me {written} with @[user]"), body
    assert f"Transcript:\nfollow {written} for more" in body
    assert "@[name]" not in body and "@[user] Lee" not in body


def test_task66_review2_own_handle_kept_while_tagged_name_parts_are_scrubbed() -> None:
    desc = "me @ana with @Ana Lee"
    body = _tt(desc, [_tag(desc, "@Ana Lee")], "Ana Lee and lee said hi to @ana", own="ana")
    assert body.startswith("me @ana with @[user]"), body
    assert _transcript(body).endswith("said hi to @ana"), body
    assert not _has_word(body.replace("@ana", ""), "Ana"), body
    assert not _has_word(body, "Lee"), body
