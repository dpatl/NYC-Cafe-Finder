"""Task 200, criterion 2: ``prepare --kind tiktok`` on a Monid bundle records
``factory_task_id`` and ``factory_run_id`` from the optional top-level ``"harvest"``
block, as every other kind does (task 78), so no hand-written UPDATE is needed after a
load (task 184 had to set them by hand).

Pinned for the implementer:

- A bundle may carry ``"harvest": {"factory_task_id": <int>, "factory_run_id": <int>}``
  next to ``"monid"``. Every ``monid`` record of that bundle (caption, transcript,
  comment) gets both values in ``harvest_requests.json`` and in the rendered insert.
- Missing block, ``"harvest": null`` or a missing key: that value is null (as today).
- Invalid like the other kinds: a value that is not an integer (a string, a bool, a
  float, an object) or a ``harvest`` that is not an object exits 1 (``EXIT_BAD_INPUT``)
  and writes no SQL file.
- The block does not change the Monid identity of a record: provider stays ``monid``,
  capability stays the run's endpoint, ``external_request_id`` stays its ``runId``.
- One ``harvest_requests`` row per Monid call: the ``request_key`` of a section depends
  on the run, not on the tags, so preparing the same stored bundle again under another
  factory run (a resume, a re-extraction) does not create a second row for the same
  call. (Other kinds fold ``factory_run_id`` into the key because a new factory run
  there is a new fetch; a stored Monid run is the same call.)
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from tests.monid_support import (
    COMMENTS_RUN_ID,
    DOC34_URL,
    DOC34_VIDEO_ID,
    SEARCH_RUN_ID,
    TRANSCRIPT_RUN_ID,
    TRANSCRIPT_VIDEO_ID,
    bundle,
    envelope,
    run_prepare,
    synthetic_comments,
)
from tests.task78_support import block_network, requests_file, sql_text

EXIT_BAD_INPUT = 1
TASK, RUN = 200, 1380


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _doc34_video_run() -> dict[str, Any]:
    item = {
        "id": DOC34_VIDEO_ID,
        "url": DOC34_URL,
        "author": {"handle": "stamped.by.ana", "displayName": "Ana Stamped"},
        "text": "Two days. Eight food stops. Not a single meal wasted",
        "likes": 120,
        "comments": 1,
        "durationSeconds": 41,
        "postedAt": "2026-11-16T12:00:00.000Z",
    }
    return envelope("/free/tiktok/video", "01DOC34VIDEO", {"video": item})


def _tagged(block: Any = None, *, video_id: str = TRANSCRIPT_VIDEO_ID) -> dict[str, Any]:
    video = _doc34_video_run() if video_id == DOC34_VIDEO_ID else None
    page = bundle(video_id, video=video, comments=synthetic_comments(video_id))
    if block is not ...:
        page["harvest"] = block
    return page


def _records(tmp_path: Path, *pages: dict[str, Any]) -> list[dict[str, Any]]:
    code, out = run_prepare(tmp_path, list(pages))
    assert code == 0
    return requests_file(out)


def test_criterion_2_prepare_records_factory_ids_from_the_harvest_block(tmp_path: Path) -> None:
    records = _records(tmp_path, _tagged({"factory_task_id": TASK, "factory_run_id": RUN}))
    caps = sorted(str(r["capability"]) for r in records)
    assert caps == ["/free/tiktok/comments", "/free/tiktok/search", "/free/tiktok/transcript"]
    for r in records:
        assert r["provider"] == "monid"
        assert r["factory_task_id"] == TASK, r["capability"]
        assert r["factory_run_id"] == RUN, r["capability"]


def test_criterion_2_load_sql_carries_the_factory_ids(tmp_path: Path) -> None:
    code, out = run_prepare(tmp_path, [_tagged({"factory_task_id": TASK, "factory_run_id": RUN})])
    assert code == 0
    text = " ".join(sql_text(out).split())
    assert text.count(f"{TASK}, {RUN})") == 3, "every section's request insert is tagged"


def test_criterion_2_harvest_block_keeps_the_monid_identity(tmp_path: Path) -> None:
    records = _records(tmp_path, _tagged({"factory_task_id": TASK, "factory_run_id": RUN}))
    by_cap = {str(r["capability"]): r for r in records}
    assert by_cap["/free/tiktok/search"]["external_request_id"] == SEARCH_RUN_ID
    assert by_cap["/free/tiktok/transcript"]["external_request_id"] == TRANSCRIPT_RUN_ID
    assert by_cap["/free/tiktok/comments"]["external_request_id"].startswith("01COMMENTS")


def test_criterion_2_recorded_comments_run_is_tagged_too(tmp_path: Path) -> None:
    page = bundle(DOC34_VIDEO_ID, video=_doc34_video_run())  # recorded live comments run
    page["harvest"] = {"factory_task_id": TASK, "factory_run_id": RUN}
    records = _records(tmp_path, page)
    (comments,) = [r for r in records if r["capability"] == "/free/tiktok/comments"]
    assert comments["external_request_id"] == COMMENTS_RUN_ID
    assert (comments["factory_task_id"], comments["factory_run_id"]) == (TASK, RUN)


@pytest.mark.parametrize("block", [..., None, {}], ids=["absent", "null", "empty"])
def test_criterion_2_missing_harvest_block_leaves_the_ids_null(tmp_path: Path, block: Any) -> None:
    for r in _records(tmp_path, _tagged(block)):
        assert r["factory_task_id"] is None
        assert r["factory_run_id"] is None


def test_criterion_2_one_missing_key_leaves_only_that_id_null(tmp_path: Path) -> None:
    for r in _records(tmp_path / "a", _tagged({"factory_task_id": TASK})):
        assert (r["factory_task_id"], r["factory_run_id"]) == (TASK, None)
    for r in _records(tmp_path / "b", _tagged({"factory_run_id": RUN})):
        assert (r["factory_task_id"], r["factory_run_id"]) == (None, RUN)


@pytest.mark.parametrize(
    "block",
    [
        {"factory_task_id": "200", "factory_run_id": RUN},
        {"factory_task_id": TASK, "factory_run_id": "1380"},
        {"factory_task_id": True, "factory_run_id": RUN},
        {"factory_task_id": TASK, "factory_run_id": 1380.0},
        {"factory_task_id": TASK, "factory_run_id": {"id": RUN}},
        {"factory_task_id": [TASK], "factory_run_id": RUN},
        {"factory_task_id": "", "factory_run_id": RUN},
        {"factory_task_id": "\u0662\u0660\u0660", "factory_run_id": RUN},
    ],
)
def test_criterion_2_invalid_factory_ids_exit_1_and_write_no_sql(
    tmp_path: Path, block: dict[str, Any]
) -> None:
    code, out = run_prepare(tmp_path, [_tagged(block)])
    assert code == EXIT_BAD_INPUT
    assert not list(out.glob("[0-9]*.sql")) if out.is_dir() else True


@pytest.mark.parametrize("block", [[TASK, RUN], "task 200", 200])
def test_criterion_2_harvest_that_is_not_an_object_exits_1(tmp_path: Path, block: Any) -> None:
    code, out = run_prepare(tmp_path, [_tagged(block)])
    assert code == EXIT_BAD_INPUT
    assert not list(out.glob("[0-9]*.sql")) if out.is_dir() else True


def test_criterion_2_each_bundle_keeps_its_own_tags(tmp_path: Path) -> None:
    first = _tagged({"factory_task_id": 184, "factory_run_id": 942})
    second = _tagged({"factory_task_id": TASK, "factory_run_id": RUN}, video_id=DOC34_VIDEO_ID)
    records = _records(tmp_path, first, second)
    tags = {
        (r["query_or_params"].get("post_id"), r["factory_task_id"], r["factory_run_id"])
        for r in records
    }
    assert tags == {(TRANSCRIPT_VIDEO_ID, 184, 942), (DOC34_VIDEO_ID, TASK, RUN)}


def test_criterion_2_tags_do_not_create_a_second_row_for_the_same_call(tmp_path: Path) -> None:
    untagged = _records(tmp_path / "a", _tagged(...))
    tagged = _records(tmp_path / "b", _tagged({"factory_task_id": TASK, "factory_run_id": RUN}))
    other_run = _records(
        tmp_path / "c", _tagged({"factory_task_id": TASK, "factory_run_id": RUN + 1})
    )
    keys = [sorted(r["request_key"] for r in rs) for rs in (untagged, tagged, other_run)]
    assert keys[0] == keys[1] == keys[2], "one harvest_requests row per Monid call"


def test_criterion_2_prepare_with_tags_is_repeatable(tmp_path: Path) -> None:
    page = _tagged({"factory_task_id": TASK, "factory_run_id": RUN})
    code_a, a = run_prepare(tmp_path / "a", [copy.deepcopy(page)])
    code_b, b = run_prepare(tmp_path / "b", [copy.deepcopy(page)])
    assert code_a == code_b == 0
    assert requests_file(a) == requests_file(b)
    assert sql_text(a) == sql_text(b)


def test_criterion_2_scrapecreators_tiktok_harvest_block_is_unchanged(tmp_path: Path) -> None:
    """Regression guard: the non-Monid TikTok path still takes the block as before."""
    from tests.task78_support import raw_page

    page = raw_page("tiktok")
    page["harvest"] = {"factory_task_id": TASK, "factory_run_id": RUN}
    code, out = run_prepare(tmp_path, [page])
    assert code == 0
    records = requests_file(out)
    assert records and all(r["provider"] == "scrapecreators" for r in records)
    assert all((r["factory_task_id"], r["factory_run_id"]) == (TASK, RUN) for r in records)
    assert json.loads((out / "stats.json").read_text(encoding="utf-8"))["harvest_requests"] >= 1
