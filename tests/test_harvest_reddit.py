"""Acceptance tests for task 32: ``pipeline.harvest.reddit.from_reddit``.

Covers criteria 1 and 2 plus the spec rules on comment format, deleted/removed
comments, the 120,000-character cap and the no-usernames rule.

Assumed interface: ``from_reddit(post, comments) -> DocumentRow`` where ``post`` is the
``post`` object and ``comments`` the ``comments`` list of a scrapecreators
``reddit/post-comments`` response. Nested replies use Reddit's native shape
(``replies: {"kind": "Listing", "data": {"children": [{"kind": "t1", "data": {...}}]}}``,
or ``""`` for none). Each kept comment is one ``[c <permalink>] (+<score>) <text>``
entry; the permalink may be relative or absolute, the tests only require it to end in
the comment id.
"""

from __future__ import annotations

import re
from typing import Any

from tests.harvest_support import (
    REDDIT_PERSONAL_VALUES,
    all_text,
    load_json,
    meta_text,
    module,
    sha256_hex,
)

_ENTRY = re.compile(r"\[c ([^\]\s]+)\] \(\+(-?\d+)\) ")
_POST_ID = "1q2w3e4"
_SLUG = "quiet_cafe_in_the_east_village_with_outlets"


def from_reddit(post: Any, comments: Any) -> Any:
    return module("pipeline.harvest.reddit").from_reddit(post, comments)


def _fixture_row() -> Any:
    data = load_json("reddit_post_comments.json")
    return from_reddit(data["post"], data["comments"])


def _entries(body: str) -> list[tuple[str, int]]:
    return [(m.group(1), int(m.group(2))) for m in _ENTRY.finditer(body)]


def test_criterion_1_reddit_thread_url_is_canonical() -> None:
    assert _fixture_row().url == f"https://www.reddit.com/r/AskNYC/comments/{_POST_ID}/"


def test_criterion_1_two_comments_each_prefixed_by_its_permalink() -> None:
    row = _fixture_row()
    entries = _entries(row.body)
    assert len(entries) == 2
    assert entries[0][0].rstrip("/").endswith(f"/comments/{_POST_ID}/{_SLUG}/kc1aaa1")
    assert entries[1][0].rstrip("/").endswith(f"/comments/{_POST_ID}/{_SLUG}/kc1bbb2")
    assert [score for _, score in entries] == [42, 17]
    assert "Abraco is tiny but the back counter has outlets" in row.body
    assert "Wifi was fast when I went on a Tuesday." in row.body


def test_criterion_1_nested_reply_follows_its_parent_depth_first() -> None:
    body = _fixture_row().body
    assert body.index("kc1aaa1") < body.index("kc1bbb2")


def test_criterion_1_deleted_comment_is_dropped() -> None:
    row = _fixture_row()
    assert "kc1ccc3" not in row.body
    assert "[deleted]" not in row.body


def test_criterion_1_username_mentions_replaced_with_placeholder() -> None:
    body = _fixture_row().body
    assert "thanks u/[user] for the tip" in body
    assert "Ask u/[user] she knows" in body or "Ask /u/[user] she knows" in body


def test_criterion_1_no_author_value_anywhere_in_body_title_or_raw_meta() -> None:
    text = all_text(_fixture_row())
    for value in REDDIT_PERSONAL_VALUES:
        assert value not in text, f"{value!r} leaked into the document"


def test_criterion_1_body_starts_with_title_then_selftext() -> None:
    body = _fixture_row().body
    title_at = body.index("Quiet cafe in the East Village with outlets?")
    self_at = body.index("Looking for somewhere I can work for a few hours.")
    assert title_at < self_at < body.index("[c ")


def test_spec_reddit_source_fields_and_hash() -> None:
    row = _fixture_row()
    assert row.source_type == "reddit"
    assert row.source_name == "reddit"
    assert row.media_kind == "text"
    assert row.creator_id is None
    assert row.title == "Quiet cafe in the East Village with outlets?"
    assert row.content_hash == sha256_hex(row.body)


def test_spec_reddit_raw_meta_has_thread_facts_and_permalinks() -> None:
    row = _fixture_row()
    meta = meta_text(row)
    assert "AskNYC" in meta
    assert _POST_ID in meta
    assert "57" in meta  # score
    assert "kc1aaa1" in meta and "kc1bbb2" in meta  # comment permalinks
    assert "kc1ccc3" not in meta


def test_spec_reddit_removed_comment_is_dropped() -> None:
    data = load_json("reddit_post_comments.json")
    data["comments"][1]["author"] = "someone"
    data["comments"][1]["body"] = "[removed]"
    row = from_reddit(data["post"], data["comments"])
    assert "kc1ccc3" not in row.body
    assert "[removed]" not in row.body


def test_spec_reddit_conversion_is_deterministic() -> None:
    assert _fixture_row() == _fixture_row()


# --- Criterion 2: 400 comments -------------------------------------------------------


def _many_comments(n: int, text_len: int = 20) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    data = load_json("reddit_post_comments.json")
    template = data["comments"][0]
    comments = []
    # Scores are a fixed permutation of 1..n so input order is not score order.
    for i in range(n):
        score = (i * 7919) % n + 1
        cid = f"zz{score:04d}"
        comment = dict(template)
        comment.update(
            id=cid,
            name=f"t1_{cid}",
            author=f"user{score}",
            author_fullname=f"t2_u{score}",
            body=(f"comment number {score} " + "x" * text_len)[: text_len + 20],
            score=score,
            ups=score,
            permalink=f"/r/AskNYC/comments/{_POST_ID}/{_SLUG}/{cid}/",
            url=f"https://www.reddit.com/r/AskNYC/comments/{_POST_ID}/{_SLUG}/{cid}/",
            replies="",
        )
        comments.append(comment)
    return data["post"], comments


def _kept_scores(body: str) -> list[int]:
    return [score for _, score in _entries(body)]


def test_criterion_2_keeps_exactly_the_300_highest_scored_of_400() -> None:
    post, comments = _many_comments(400)
    row = from_reddit(post, comments)
    kept = _kept_scores(row.body)
    assert len(kept) == 300
    assert sorted(kept) == list(range(101, 401))
    assert len(row.body) <= 120_000


def test_criterion_2_body_capped_at_120000_dropping_lowest_scored_first() -> None:
    post, comments = _many_comments(400, text_len=600)
    row = from_reddit(post, comments)
    assert len(row.body) <= 120_000
    kept = _kept_scores(row.body)
    assert 0 < len(kept) < 300
    # Whatever survives the cap is a top-k by score: no gaps from the top.
    assert sorted(kept) == list(range(401 - len(kept), 401))
    # The cap should not throw away far more than needed.
    assert len(row.body) > 100_000


def test_criterion_2_no_usernames_in_large_thread() -> None:
    post, comments = _many_comments(400)
    text = all_text(from_reddit(post, comments))
    assert "user400" not in text
    assert "t2_u400" not in text
