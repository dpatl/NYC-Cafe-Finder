"""Task 47 review fixes: empty threads and empty bodies never overwrite a stored
document, deep reply chains are refused, and a reply without ``parent_id`` takes its
``↳`` parent marker from where it is nested.

An upsert with an empty body would wipe the stored body and reset ``processed_at``.
Reddit threads with nothing to store raise ``EmptyThreadError`` and are counted as
``skipped_empty_threads``; any row of any kind with an empty or whitespace-only body
is dropped by the shared guard in ``pipeline.harvest.sql`` and counted as
``skipped_empty_bodies``. The CLI is run in process (``main(argv)``) on pytest tmp
dirs, offline.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.harvest.blog import from_blog
from pipeline.harvest.prepare import EXIT_BAD_INPUT, EXIT_OK, main
from pipeline.harvest.reddit import (
    MAX_DEPTH,
    EmptyThreadError,
    from_reddit,
    from_reddit_response,
)
from pipeline.harvest.sql import render_documents_sql, split_empty_bodies
from tests.harvest_support import load_json

GOOD_POST = {"id": "good1", "subreddit": "nyc", "title": "Laptop cafes?", "num_comments": 1}
GOOD_COMMENTS = [
    {"id": "g1", "body": "Devocion has wifi", "author": "someone", "parent_id": "t3_good1"}
]
CREATORS = [{"id": 11, "tiktok_handle": "wheretoworknyc", "instagram_handle": None}]


def _gone(cid: str, body: str = "[deleted]", replies: Any = None) -> dict[str, Any]:
    c: dict[str, Any] = {"id": cid, "author": "[deleted]", "body": body, "parent_id": "t3_x"}
    if replies is not None:
        c["replies"] = {"items": replies, "more": None}
    return c


SELF_POST = {
    "subreddit": "nyc",
    "title": "Cafes?",
    "selftext": "Need wifi and outlets for a full work day.",
    "num_comments": 40,
}
EMPTY_THREADS: dict[str, dict[str, Any]] = {
    "empty_comments_list": {"post": {"id": "abc123", "subreddit": "nyc"}, "comments": []},
    "comments_absent": {"post": {"id": "abc124", "subreddit": "nyc"}},
    "fetch_lost_comments": {
        "post": {"id": "abc125", "subreddit": "nyc", "title": "Cafes?", "num_comments": 12},
        "comments": [],
    },
    "all_deleted": {
        "post": {"id": "abc126", "subreddit": "nyc", "title": "Cafes?", "num_comments": 3},
        "comments": [_gone("d1", replies=[_gone("d2", "[removed]")]), _gone("d3")],
    },
    "selftext_fetch_lost_comments": {
        "post": {**SELF_POST, "id": "abc127"},
        "comments": [],
    },
    "selftext_comments_absent": {"post": {**SELF_POST, "id": "abc128"}},
    "selftext_comments_not_a_list": {
        "post": {**SELF_POST, "id": "abc129"},
        "comments": {"error": "upstream"},
    },
}


def _write(raw: Path, name: str, page: object) -> None:
    raw.mkdir(exist_ok=True)
    (raw / f"{name}.json").write_text(json.dumps(page), encoding="utf-8")


def _prepare(tmp_path: Path, kind: str, *extra: str) -> tuple[int, str, dict[str, Any]]:
    out = tmp_path / "out"
    code = main(["--kind", kind, "--raw", str(tmp_path / "raw"), "--out", str(out), *extra])
    sql = "".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    stats_path = out / "stats.json"
    stats = json.loads(stats_path.read_text(encoding="utf-8")) if stats_path.exists() else {}
    return code, sql, stats


# --- Empty reddit threads ----------------------------------------------------------


@pytest.mark.parametrize("name", sorted(EMPTY_THREADS))
def test_task47_empty_thread_raises_empty_thread_error(name: str) -> None:
    page = EMPTY_THREADS[name]
    with pytest.raises(EmptyThreadError):
        from_reddit_response(page["post"], page.get("comments"))
    assert issubclass(EmptyThreadError, ValueError)


def test_task47_empty_threads_render_no_sql_and_are_counted(tmp_path: Path) -> None:
    for name, page in EMPTY_THREADS.items():
        _write(tmp_path / "raw", name, page)
    _write(tmp_path / "raw", "zz_good", {"post": GOOD_POST, "comments": GOOD_COMMENTS})
    code, sql, stats = _prepare(tmp_path, "reddit")
    assert code == EXIT_OK
    for page in EMPTY_THREADS.values():
        assert f"/comments/{page['post']['id']}/" not in sql
    assert "/comments/good1/" in sql
    assert stats["skipped_empty_threads"] == len(EMPTY_THREADS)
    assert stats["documents"] == 1


def test_task47_title_only_thread_without_comments_is_still_stored() -> None:
    row = from_reddit({"id": "t1x", "subreddit": "nyc", "title": "Cafes?"}, [])
    assert row.body == "Cafes?"


def test_task47_reported_comments_rule_lives_at_the_response_level() -> None:
    """``from_reddit`` converts the comments it is given; the loader's
    ``from_reddit_response`` refuses a self-post that lost its comments."""
    post = {**SELF_POST, "id": "abc131"}
    assert "Need wifi" in from_reddit(post, []).body
    with pytest.raises(EmptyThreadError, match="none came back"):
        from_reddit_response(post, [])
    comment = {"id": "k1", "body": "Abraco has outlets", "author": "a_b_c"}
    assert "Abraco has outlets" in from_reddit_response(post, [comment]).body


def test_task47_self_post_whose_comments_are_all_deleted_is_still_stored() -> None:
    post = {**SELF_POST, "id": "abc130"}
    row = from_reddit(post, [_gone("d1"), _gone("d2", "[removed]")])
    assert row.body == "Cafes?\n\nNeed wifi and outlets for a full work day."


def test_task47_deleted_comment_with_a_live_reply_is_not_empty() -> None:
    reply = {"id": "r1", "body": "Abraco is great", "author": "a_b_c", "parent_id": "t1_d1"}
    post = {"id": "p2", "subreddit": "nyc", "title": "Cafes?", "num_comments": 2}
    row = from_reddit(post, [_gone("d1", replies=[reply])])
    assert "Abraco is great" in row.body


# --- Shared empty-body guard, every kind ----------------------------------------------


def test_task47_render_refuses_an_empty_or_whitespace_body() -> None:
    for body in ("", "  \n\t "):
        row = from_blog("https://example.com/empty", body, None, None)
        with pytest.raises(ValueError, match="empty body"):
            render_documents_sql([row], allow_legacy=True)


def test_task47_split_empty_bodies_counts_dropped_rows() -> None:
    good = from_blog("https://example.com/a", "Great wifi at Abraco.", None, None)
    empty = from_blog("https://example.com/b", " ", None, None)
    assert split_empty_bodies([empty, good, empty]) == ([good], 2)


def test_task47_empty_blog_page_is_skipped_not_rendered(tmp_path: Path) -> None:
    _write(tmp_path / "raw", "a", {"url": "https://example.com/empty", "markdown": "  \n"})
    _write(tmp_path / "raw", "b", {"url": "https://example.com/full", "markdown": "Wifi."})
    code, sql, stats = _prepare(tmp_path, "blog")
    assert code == EXIT_OK
    assert "https://example.com/empty" not in sql
    assert "https://example.com/full" in sql
    assert stats["skipped_empty_bodies"] == 1
    assert stats["documents"] == 1


def test_task47_empty_tiktok_post_is_skipped_not_rendered(tmp_path: Path) -> None:
    page = load_json("tiktok_user_videos.json")
    first = page["aweme_list"][0]
    first["desc"] = ""
    first.pop("image_post_info", None)
    empty_id = first["aweme_id"]
    _write(tmp_path / "raw", "page", page)
    creators = tmp_path / "creators.json"
    creators.write_text(json.dumps(CREATORS), encoding="utf-8")
    cafes = tmp_path / "cafes.json"
    cafes.write_text("null", encoding="utf-8")
    code, sql, stats = _prepare(
        tmp_path, "tiktok", "--creators", str(creators), "--cafes", str(cafes)
    )
    assert code == EXIT_OK
    assert f"/video/{empty_id}'" not in sql and f"/photo/{empty_id}'" not in sql
    assert stats["skipped_empty_bodies"] == 1
    assert stats["documents"] == len(page["aweme_list"]) - 1


# --- Depth guard -----------------------------------------------------------------------


def _chain(depth: int) -> dict[str, Any]:
    node: dict[str, Any] = {"id": "leaf", "body": "leaf", "author": "deepuser"}
    for i in range(depth):
        node = {
            "id": f"c{i}",
            "body": "x",
            "author": f"user{i}",
            "replies": {"items": [node], "more": None},
        }
    return node


def test_task47_reply_chain_deeper_than_max_depth_raises() -> None:
    with pytest.raises(ValueError, match="deeper than"):
        from_reddit({"id": "p", "subreddit": "nyc", "title": "t"}, [_chain(1200)])


def test_task47_reply_chain_at_max_depth_is_read() -> None:
    row = from_reddit({"id": "p", "subreddit": "nyc", "title": "t"}, [_chain(MAX_DEPTH)])
    assert row.raw_meta["comments_seen"] == MAX_DEPTH + 1


def test_task47_too_deep_thread_refuses_the_whole_file(tmp_path: Path) -> None:
    _write(tmp_path / "raw", "a_good", {"post": GOOD_POST, "comments": GOOD_COMMENTS})
    _write(
        tmp_path / "raw",
        "b_deep",
        {"post": {"id": "p", "subreddit": "nyc"}, "comments": [_chain(1200)]},
    )
    code, sql, _ = _prepare(tmp_path, "reddit")
    assert code == EXIT_BAD_INPUT
    assert sql == ""


# --- Parent marker from the tree -------------------------------------------------------


def test_task47_reply_without_parent_id_takes_its_parent_from_the_tree() -> None:
    inner = {"id": "k3", "body": "third", "author": "c_c_c"}
    reply = {"id": "k2", "body": "second", "author": "b_b_b", "replies": {"items": [inner]}}
    top = {"id": "k1", "body": "first", "author": "a_a_a", "replies": {"items": [reply]}}
    body = from_reddit({"id": "p", "subreddit": "nyc", "title": "t"}, [top]).body
    assert "(+0) ↳k1 second" in body
    assert "(+0) ↳k2 third" in body
    assert "(+0) first" in body and "↳" not in body.split("(+0) first")[0]


def test_task47_tree_parent_that_is_gone_gives_no_marker() -> None:
    reply = {"id": "k2", "body": "orphan", "author": "b_b_b"}
    body = from_reddit(
        {"id": "p", "subreddit": "nyc", "title": "t"}, [_gone("k1", replies=[reply])]
    ).body
    assert "(+0) orphan" in body
    assert "↳" not in body
