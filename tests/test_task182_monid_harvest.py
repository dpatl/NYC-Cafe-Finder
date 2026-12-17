"""Task 182, criterion 1 (the harvest step) and criterion 3 (no key, signed or thumbnail
url in any output).

Pinned for the implementer:

- ``python -m pipeline.harvest.monid --query Q [--query Q2 ...] [--video URL ...] --out
  DIR`` is ``pipeline.harvest.monid.main(argv, *, env=None, http_post=..., sleep=...)``.
  The key comes from ``env["MONID_API_KEY"]`` (``os.environ`` when ``env`` is None; in
  the cloud session it is the placeholder ``proxy-injected`` and the proxy adds the real
  key). Without a key, or without any query or video, it exits non-zero before any
  request.
- For each query: one search; for each distinct video (search results and ``--video``
  urls, deduplicated by video id): its transcript and its top comments (limit at most
  20). Never a video, cover or download link (only Monid ``/free/tiktok/*`` endpoints).
- ``--out`` (outside the repo; tests use pytest tmp dirs) receives one raw file per video
  in the bundle shape ``prepare --kind tiktok`` reads (``tests/monid_support.py``), so
  ``prepare --raw <out>`` works on it directly; files are written whole (no partial file
  is left by a failure). Any resume state it keeps must not break that.
- 404 (private or deleted) on a transcript or comments call is not an error: the bundle
  has ``null`` for it and the run goes on, exit 0.
- 429 / limit: the run stops at once (no further request), keeps every bundle finished so
  far, prints a JSON summary line with ``"stopped_on_limit": true`` and exits
  ``EXIT_LIMIT`` (non-zero). Re-running the same command with the same ``--out`` (the next
  day) resumes: no request made before is made again, and a finished run makes none.
- The key is never printed or written, and no bundle holds a ``thumbnailUrl``.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from tests.monid_support import (
    API_KEY,
    DOC34_COMMENT,
    DOC34_URL,
    DOC34_VIDEO_ID,
    MONID_URL,
    SEARCH_QUERY,
    SIGNED_THUMB,
    THUMB_MARKERS,
    TRANSCRIPT_VIDEO_ID,
    FakeMonid,
    monid,
    read_rows,
    row_for,
    run_harvest,
    run_prepare,
    search_run,
    search_videos,
    summary_line,
    tree_text,
    video_id_of,
)
from tests.task78_support import block_network, requests_file

ALLOWED_ENDPOINTS = {
    "/free/tiktok/search",
    "/free/tiktok/transcript",
    "/free/tiktok/comments",
    "/free/tiktok/video",
    "/free/tiktok/videos",
    "/free/tiktok/profile",
}
VIDEO_IDS = [v["id"] for v in search_videos()]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _bundles(out: Path) -> list[dict[str, Any]]:
    found = []
    for path in sorted(out.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "monid" in data:
            found.append(data)
    return found


def _ids_called(fake: FakeMonid, endpoint: str) -> list[str]:
    return [video_id_of(c["body"]["video"]) for c in fake.calls if c["endpoint"] == endpoint]


# --- a full run ---------------------------------------------------------------------------


def test_criterion_1_query_fetches_search_transcript_and_comments_per_video(
    tmp_path: Path,
) -> None:
    fake = FakeMonid()
    code, stdout, _ = run_harvest(tmp_path / "h", fake, "--query", SEARCH_QUERY)
    assert code == 0, stdout
    assert fake.endpoints()[0] == "/free/tiktok/search"
    assert fake.endpoints().count("/free/tiktok/search") == 1
    assert sorted(_ids_called(fake, "/free/tiktok/transcript")) == sorted(VIDEO_IDS)
    assert sorted(_ids_called(fake, "/free/tiktok/comments")) == sorted(VIDEO_IDS)
    for call in fake.calls:
        assert call["url"] == MONID_URL
        if call["endpoint"] == "/free/tiktok/comments":
            assert 1 <= int(call["body"]["limit"]) <= 20
    assert len(_bundles(tmp_path / "h")) == 10


def test_criterion_1_harvest_output_feeds_prepare(tmp_path: Path) -> None:
    out = tmp_path / "h"
    code, _, _ = run_harvest(out, FakeMonid(), "--query", SEARCH_QUERY)
    assert code == 0
    code, prepared = run_prepare(tmp_path, raw=out)
    assert code == 0
    stats = json.loads((prepared / "stats.json").read_text(encoding="utf-8"))
    assert stats["documents"] == 10
    records = requests_file(prepared)
    assert records and {r["provider"] for r in records} == {"monid"}
    # One request per item: every video has its own search record.
    search_records = [r for r in records if str(r["capability"]).endswith("tiktok/search")]
    assert len(search_records) == 10
    assert {r["external_request_id"] for r in search_records} == {search_run()["runId"]}


def test_criterion_1_overlapping_queries_fetch_each_video_once(tmp_path: Path) -> None:
    fake = FakeMonid()  # the second query returns the first 3 videos again
    code, _, _ = run_harvest(
        tmp_path / "h", fake, "--query", SEARCH_QUERY, "--query", "wfh cafe brooklyn"
    )
    assert code == 0
    assert fake.endpoints().count("/free/tiktok/search") == 2
    for endpoint in ("/free/tiktok/transcript", "/free/tiktok/comments"):
        ids = _ids_called(fake, endpoint)
        assert len(ids) == len(set(ids)) == 10, endpoint
    assert len(_bundles(tmp_path / "h")) == 10


def test_criterion_1_video_url_input(tmp_path: Path) -> None:
    fake = FakeMonid()
    out = tmp_path / "h"
    code, _, _ = run_harvest(out, fake, "--video", DOC34_URL)
    assert code == 0
    assert "/free/tiktok/search" not in fake.endpoints()
    assert _ids_called(fake, "/free/tiktok/transcript") == [DOC34_VIDEO_ID]
    assert _ids_called(fake, "/free/tiktok/comments") == [DOC34_VIDEO_ID]
    result = read_rows(tmp_path, _bundles(out))
    row = row_for(result, DOC34_VIDEO_ID)
    assert row.url == DOC34_URL, "same url as stored doc 34, so a load updates it"
    assert DOC34_COMMENT in row.body


def test_criterion_1_same_video_as_query_result_and_url_is_fetched_once(tmp_path: Path) -> None:
    fake = FakeMonid()
    url = f"https://www.tiktok.com/@timatunerr/video/{TRANSCRIPT_VIDEO_ID}"
    code, _, _ = run_harvest(tmp_path / "h", fake, "--query", SEARCH_QUERY, "--video", url)
    assert code == 0
    assert _ids_called(fake, "/free/tiktok/transcript").count(TRANSCRIPT_VIDEO_ID) == 1
    assert _ids_called(fake, "/free/tiktok/comments").count(TRANSCRIPT_VIDEO_ID) == 1


@pytest.mark.parametrize("args", [(), ("--query", ""), ("--query", "   ")])
def test_criterion_1_nothing_to_fetch_is_a_usage_error(
    tmp_path: Path, args: tuple[str, ...]
) -> None:
    fake = FakeMonid()
    try:
        code, _, _ = run_harvest(tmp_path / "h", fake, *args)
    except SystemExit as exc:  # argparse usage errors
        code = int(exc.code or 0)
    assert code != 0
    assert fake.calls == []


@pytest.mark.parametrize("env", [{}, {"MONID_API_KEY": ""}, {"MONID_API_KEY": "  "}])
def test_criterion_1_missing_key_exits_before_any_request(
    tmp_path: Path, env: dict[str, str]
) -> None:
    fake = FakeMonid()
    code, stdout, stderr = run_harvest(tmp_path / "h", fake, "--query", SEARCH_QUERY, env=env)
    assert code != 0
    assert fake.calls == []
    assert "MONID_API_KEY" in stdout + stderr


def test_criterion_1_placeholder_key_runs(tmp_path: Path) -> None:
    fake = FakeMonid()
    code, _, _ = run_harvest(
        tmp_path / "h", fake, "--query", SEARCH_QUERY, env={"MONID_API_KEY": "proxy-injected"}
    )
    assert code == 0
    headers = {k.lower(): v for k, v in fake.calls[0]["headers"].items()}
    assert headers["authorization"] == "Bearer proxy-injected"


# --- 404 --------------------------------------------------------------------------------


def test_criterion_1_transcript_404_keeps_the_video_without_transcript(tmp_path: Path) -> None:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if endpoint == "/free/tiktok/transcript" and video_id_of(body["video"]) == VIDEO_IDS[0]:
            return 404, {"error": "not found"}
        return None

    fake = FakeMonid(override)
    out = tmp_path / "h"
    code, _, _ = run_harvest(out, fake, "--query", SEARCH_QUERY)
    assert code == 0
    assert _ids_called(fake, "/free/tiktok/transcript").count(VIDEO_IDS[0]) == 1, "no retry"
    result = read_rows(tmp_path, _bundles(out))
    assert len(result.rows) == 10
    row = row_for(result, VIDEO_IDS[0])
    assert "Transcript:" not in row.body
    assert row.raw_meta["has_transcript"] is False
    assert "Comments:" in row.body


def test_criterion_1_private_video_url_404_is_skipped_not_fatal(tmp_path: Path) -> None:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if "7000000000000000404" in json.dumps(body):
            return 404, {"error": "private or deleted"}
        return None

    fake = FakeMonid(override)
    gone = "https://www.tiktok.com/@someone/video/7000000000000000404"
    code, _, _ = run_harvest(tmp_path / "h", fake, "--video", gone, "--video", DOC34_URL)
    assert code == 0
    keys = fake.keys()
    assert len(keys) == len(set(keys)), "a 404 is never retried"
    result = read_rows(tmp_path, _bundles(tmp_path / "h"))
    assert DOC34_COMMENT in row_for(result, DOC34_VIDEO_ID).body


# --- 429 / limit: stop, record, resume ------------------------------------------------------


@pytest.mark.parametrize("limit_at", [0, 1, 4, 11, 20])
def test_criterion_1_limit_stops_the_run_and_the_next_run_resumes(
    tmp_path: Path, limit_at: int
) -> None:
    out = tmp_path / "h"

    def limited(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        return (429, {"error": "daily limit reached"}) if n >= limit_at else None

    first = FakeMonid(limited)
    code, stdout, _ = run_harvest(out, first, "--query", SEARCH_QUERY)
    assert code == monid().EXIT_LIMIT and code != 0
    assert len(first.calls) == limit_at + 1, "no request after the first 429"
    assert summary_line(stdout).get("stopped_on_limit") is True
    assert not list(out.rglob("*.tmp")), "no half-written file"
    if _bundles(out):  # whatever was finished is a valid prepare input
        assert run_prepare(tmp_path / "p1", raw=out)[0] == 0

    second = FakeMonid()
    code, stdout, _ = run_harvest(out, second, "--query", SEARCH_QUERY)
    assert code == 0, stdout
    answered = first.keys()[:limit_at]  # the 429'd request was not answered, so may repeat
    assert not set(answered) & set(second.keys()), "a request already answered was repeated"
    result = read_rows(tmp_path, _bundles(out))
    assert len(result.rows) == 10
    for vid in VIDEO_IDS:
        body = row_for(result, vid).body
        assert "Transcript:" in body, vid
        assert "Comments:" in body, vid


def test_criterion_1_limit_inside_a_run_response_also_stops(tmp_path: Path) -> None:
    def limited(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if n >= 3:
            run = dict(search_run())
            run.update(
                {"status": "FAILED", "output": None, "providerResponse": {"httpStatus": 429}}
            )
            return 200, run
        return None

    fake = FakeMonid(limited)
    code, stdout, _ = run_harvest(tmp_path / "h", fake, "--query", SEARCH_QUERY)
    assert code == monid().EXIT_LIMIT
    assert len(fake.calls) == 4
    assert summary_line(stdout).get("stopped_on_limit") is True


def test_criterion_1_a_finished_run_makes_no_requests_when_run_again(tmp_path: Path) -> None:
    out = tmp_path / "h"
    assert run_harvest(out, FakeMonid(), "--query", SEARCH_QUERY)[0] == 0
    before = {p.name: p.read_bytes() for p in sorted(out.rglob("*")) if p.is_file()}
    again = FakeMonid()
    assert run_harvest(out, again, "--query", SEARCH_QUERY)[0] == 0
    assert again.calls == []
    after = {p.name: p.read_bytes() for p in sorted(out.rglob("*")) if p.is_file()}
    assert {k: v for k, v in after.items() if k.endswith(".json") and k in before} == {
        k: v for k, v in before.items() if k.endswith(".json")
    }


def test_criterion_1_crash_part_way_leaves_no_half_written_bundle(tmp_path: Path) -> None:
    out = tmp_path / "h"

    def crash(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if n == 6:
            raise RuntimeError("connection dropped mid-run")
        return None

    try:
        code, _, _ = run_harvest(out, FakeMonid(crash), "--query", SEARCH_QUERY)
        assert code != 0
    except RuntimeError:
        pass
    assert not list(out.rglob("*.tmp"))
    for path in out.glob("*.json"):
        json.loads(path.read_text(encoding="utf-8"))  # every file parses
    if _bundles(out):
        assert run_prepare(tmp_path / "p", raw=out)[0] == 0


def test_criterion_1_never_requests_video_media(tmp_path: Path) -> None:
    fake = FakeMonid()
    run_harvest(tmp_path / "h", fake, "--query", SEARCH_QUERY, "--video", DOC34_URL)
    assert set(fake.endpoints()) <= ALLOWED_ENDPOINTS
    assert all(c["url"] == MONID_URL for c in fake.calls)


# --- criterion 3: nothing secret in any output ----------------------------------------------


def _signed_thumbs(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
    if endpoint == "/free/tiktok/search":
        run = search_run()
        for video in run["output"]["videos"]:
            video["thumbnailUrl"] = SIGNED_THUMB
        return 200, run
    return None


def test_criterion_3_no_key_or_thumbnail_in_harvest_output(tmp_path: Path) -> None:
    out = tmp_path / "h"
    code, stdout, stderr = run_harvest(out, FakeMonid(_signed_thumbs), "--query", SEARCH_QUERY)
    assert code == 0
    text = tree_text(out) + stdout + stderr
    assert API_KEY not in text
    for marker in (*THUMB_MARKERS, "thumb182", "x-signature"):
        assert marker not in text, marker


def test_criterion_3_no_key_in_output_on_failure_paths(tmp_path: Path) -> None:
    for status in (401, 429, 500):

        def fail(endpoint: str, body: dict[str, Any], n: int, s: int = status) -> Any:
            return s, {"error": f"bad key Bearer {API_KEY}"}

        out = tmp_path / f"h{status}"
        _, stdout, stderr = run_harvest(out, FakeMonid(fail), "--query", SEARCH_QUERY)
        text = (tree_text(out) if out.exists() else "") + stdout + stderr
        assert API_KEY not in text, status


def test_criterion_3_no_key_thumbnail_or_signature_after_prepare(tmp_path: Path) -> None:
    out = tmp_path / "h"
    assert run_harvest(out, FakeMonid(_signed_thumbs), "--query", SEARCH_QUERY)[0] == 0
    code, prepared = run_prepare(tmp_path, raw=out)
    assert code == 0
    text = tree_text(prepared)
    for marker in (API_KEY, *THUMB_MARKERS, "thumb182", "x-signature", "Bearer", "<API_KEY>"):
        assert marker not in text, marker
