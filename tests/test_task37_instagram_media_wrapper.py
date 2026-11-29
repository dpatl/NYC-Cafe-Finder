"""Task 37: live ``instagram/user-reels`` responses wrap each item as ``{"media": {...}}``.

The task 32 fixture puts the post fields directly in ``items[]``; the live response
(seen in the task 37 harvest) nests them under ``media``. ``prepare`` unwraps that
shape and gives the same row as the flat item.
"""

from __future__ import annotations

import json
from pathlib import Path

from pipeline.harvest.prepare import read_rows
from tests.harvest_support import load_json

CREATORS = {"tiktok": {}, "instagram": {"newyorkespresso": 1}}


def _write(raw: Path, name: str, page: object) -> None:
    raw.mkdir(exist_ok=True)
    (raw / name).write_text(json.dumps(page), encoding="utf-8")


def test_task37_spec_user_reels_media_wrapper_is_unwrapped(tmp_path: Path) -> None:
    page = load_json("instagram_user_reels.json")
    flat_raw, wrapped_raw = tmp_path / "flat", tmp_path / "wrapped"
    _write(flat_raw, "page.json", page)
    _write(wrapped_raw, "page.json", {**page, "items": [{"media": i} for i in page["items"]]})

    flat = read_rows("instagram", flat_raw, CREATORS).rows
    wrapped = read_rows("instagram", wrapped_raw, CREATORS).rows

    assert flat, "fixture gave no rows"
    assert [r.url for r in wrapped] == [r.url for r in flat]
    assert [r.body for r in wrapped] == [r.body for r in flat]
    assert [r.creator_id for r in wrapped] == [r.creator_id for r in flat]


def test_task37_spec_flat_item_with_a_media_key_is_not_unwrapped(tmp_path: Path) -> None:
    page = load_json("instagram_user_reels.json")
    item = {**page["items"][0], "media": {"code": "SHOULDNOTUSE"}}
    raw = tmp_path / "raw"
    _write(raw, "page.json", {"items": [item]})

    rows = read_rows("instagram", raw, CREATORS).rows

    assert len(rows) == 1
    assert "SHOULDNOTUSE" not in rows[0].url
    assert page["items"][0]["code"] in rows[0].url
