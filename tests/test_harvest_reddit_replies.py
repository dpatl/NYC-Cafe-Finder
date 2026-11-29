"""Acceptance tests for task 47: nested replies in scrapecreators ``reddit/post-comments``.

The real response nests replies under a comment as ``{"items": [...], "more": ...}``
(flat comment objects, the same fields as a top-level comment), not only as Reddit's
``Listing``. The fixture ``reddit_post_comments_items.json`` has invented authors and
text and three levels of replies under the first comment:

    ma1aaa1 (top, 30)
      ma1bbb2 (reply, 12)
        ma1ccc3 ([deleted], 5)
          ma1ddd4 (reply to a deleted comment, 4)
        ma1eee5 ([ Removed by Reddit ], 3)
    ma1fff6 (top, 20)
      ma1ggg7 (reply, 9; no ``replies`` key)

Interface: ``from_reddit(post, comments) -> DocumentRow`` as in task 32.
"""

from __future__ import annotations

import re
from typing import Any

from tests.harvest_support import all_text, load_json, module

_ENTRY = re.compile(r"\[c ([^\]\s]+)\] \(\+(-?\d+)\) ")
_POST_ID = "9h8g7f6"
_SLUG = "best_cafe_in_greenpoint_for_a_rainy_work_day"
_BASE = f"https://www.reddit.com/r/AskNYC/comments/{_POST_ID}/{_SLUG}/"
_KEPT = ["ma1aaa1", "ma1bbb2", "ma1ddd4", "ma1fff6", "ma1ggg7"]
_REPLY_TEXT = {
    "ma1bbb2": "Second this, outlets under every bench and the oat cortado is great.",
    "ma1ddd4": "the wifi held up for a three hour call.",
    "ma1ggg7": "Agreed, laptop friendly until 5 and the staff never rush you.",
}
# Every person-identifying value in the fixture: authors, user ids, flair, u/ mentions.
_PERSONAL = (
    "rainydaywriter",
    "pourover_pete",
    "greenpoint_gus",
    "lofi_lena",
    "cortado_cam",
    "flat_white_fi",
    "beanbag_bella",
    "QuietQuinn",
    "t2_",
    "Greenpoint Local",
    "Greenpoint Lifer",
    "Bed-Stuy",
)


def _row() -> Any:
    data = load_json("reddit_post_comments_items.json")
    return module("pipeline.harvest.reddit").from_reddit(data["post"], data["comments"])


def _entries(body: str) -> list[tuple[str, int]]:
    return [(m.group(1), int(m.group(2))) for m in _ENTRY.finditer(body)]


def _entry_texts(body: str) -> dict[str, str]:
    """Comment id -> the text of its entry (up to the next entry)."""
    matches = list(_ENTRY.finditer(body))
    out: dict[str, str] = {}
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(body)
        out[m.group(1).rstrip("/").rsplit("/", 1)[-1]] = body[m.end() : end]
    return out


# --- Criterion 1: reply text, each prefixed by its rebuilt permalink -------------------


def test_criterion_1_items_shape_reply_text_appears_in_body() -> None:
    body = _row().body
    for text in _REPLY_TEXT.values():
        assert text in body


def test_criterion_1_every_kept_comment_and_reply_has_one_entry_depth_first() -> None:
    links = [link for link, _ in _entries(_row().body)]
    assert links == [f"{_BASE}{cid}/" for cid in _KEPT]


def test_criterion_1_each_reply_prefixed_by_its_rebuilt_permalink() -> None:
    texts = _entry_texts(_row().body)
    for cid, text in _REPLY_TEXT.items():
        assert cid in texts, f"no entry for reply {cid}"
        assert text in texts[cid], f"reply {cid} text not under its own permalink"


def test_criterion_1_reply_scores_are_kept() -> None:
    scores = {link.rstrip("/").rsplit("/", 1)[-1]: s for link, s in _entries(_row().body)}
    assert scores == {"ma1aaa1": 30, "ma1bbb2": 12, "ma1ddd4": 4, "ma1fff6": 20, "ma1ggg7": 9}


def test_criterion_1_reply_names_its_kept_parent() -> None:
    texts = _entry_texts(_row().body)
    assert texts["ma1bbb2"].startswith("↳ma1aaa1 ")
    assert texts["ma1ggg7"].startswith("↳ma1fff6 ")


def test_criterion_1_raw_meta_lists_reply_permalinks_and_counts() -> None:
    meta = _row().raw_meta
    assert meta["comment_permalinks"] == [f"{_BASE}{cid}/" for cid in _KEPT]
    assert meta["comments_kept"] == 5
    assert meta["comments_seen"] == 7


def test_criterion_1_items_and_listing_shapes_mix_in_one_thread() -> None:
    data = load_json("reddit_post_comments_items.json")
    second = data["comments"][1]
    reply = second["replies"]["items"][0]
    second["replies"] = {"kind": "Listing", "data": {"children": [{"kind": "t1", "data": reply}]}}
    row = module("pipeline.harvest.reddit").from_reddit(data["post"], data["comments"])
    links = [link for link, _ in _entries(row.body)]
    assert links == [f"{_BASE}{cid}/" for cid in _KEPT]


# --- Criterion 2 (privacy): reply authors and u/ mentions scrubbed ---------------------


def test_criterion_2_no_reply_author_or_mention_anywhere_in_output() -> None:
    text = all_text(_row())
    leaked = [v for v in _PERSONAL if v in text]
    assert not leaked, leaked


def test_criterion_2_reply_author_named_in_another_comment_is_scrubbed() -> None:
    texts = _entry_texts(_row().body)
    assert "Thanks u/[user] for the bench tip" in texts["ma1fff6"]
    assert "u/[user] is right" in texts["ma1ddd4"]


def test_criterion_2_u_mention_inside_a_deep_reply_is_scrubbed() -> None:
    assert "Thanks u/[user] for the window seat tip." in _entry_texts(_row().body)["ma1ddd4"]


# --- Criterion 3: gone markers in replies ----------------------------------------------


def test_criterion_3_deleted_and_removed_replies_are_skipped() -> None:
    row = _row()
    for gone in ("ma1ccc3", "ma1eee5"):
        assert gone not in row.body
        assert gone not in str(row.raw_meta)
    assert "[deleted]" not in row.body
    assert "Removed by Reddit" not in row.body


def test_criterion_3_reply_under_a_deleted_reply_is_kept() -> None:
    texts = _entry_texts(_row().body)
    assert "ma1ddd4" in texts
    assert not texts["ma1ddd4"].startswith("↳"), "parent is gone; no parent marker"
