"""Task 183, criterion 1: one video's failed transcript or comments call does not stop
the Monid harvest.

Pinned for the implementer (``pipeline.harvest.monid.main``, see ``tests/monid_support``):

- A ``MonidError`` other than a limit or a 404 on a video's ``/free/tiktok/transcript`` or
  ``/free/tiktok/comments`` call (HTTP 400 or another 4xx, 5xx or a timeout after
  ``MAX_ATTEMPTS`` tries, a body that is not JSON, a run whose ``status`` is not
  ``COMPLETED``) is stored with the other answered calls, so the same command run again
  does not repeat it; the video's bundle holds ``null`` for that part; the harvest goes on
  with the next video.
- The JSON summary line always has ``"skipped"``: a list (empty when nothing failed) with
  one object per failed call, holding the ``video_id``, a non-empty ``reason`` (the error
  message: endpoint and status, never a response body or the key) and naming the part
  (``transcript`` or ``comments``) somewhere in the entry. A resumed run lists the stored
  failures again.
- Exit 0 when at least one transcript or comments call succeeded; non-zero (and not
  ``EXIT_LIMIT``) when every one failed.
- Limits and 404s keep their task 182 behaviour: a limit stops the run (``EXIT_LIMIT``) and
  is not stored, so a resume retries it; a 404 is ``null`` with exit 0.

Not covered here (the spec is about per-video calls): a failed search or ``--video``
lookup.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from tests.monid_support import (
    API_KEY,
    SEARCH_QUERY,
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
from tests.task78_support import block_network

TRANSCRIPT = "/free/tiktok/transcript"
COMMENTS = "/free/tiktok/comments"
VIDEO_IDS = [v["id"] for v in search_videos()]
BODY_SECRET = "T183SECRETBODY"
PART = {TRANSCRIPT: "transcript", COMMENTS: "comments"}


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _failed_run() -> dict[str, Any]:
    run = search_run()
    run.update({"status": "FAILED", "output": None, "providerResponse": {"httpStatus": 400}})
    return run


# kind -> (reply maker, attempts the client makes, text the reason must hold)
FAILURES: dict[str, tuple[Callable[[], Any], int, str | None]] = {
    "http400": (lambda: (400, {"error": f"bad input {BODY_SECRET} {API_KEY}"}), 1, "400"),
    "http422": (lambda: (422, {"error": BODY_SECRET}), 1, "422"),
    "http500_exhausted": (lambda: (500, {"error": BODY_SECRET}), 3, "500"),
    "http503_exhausted": (lambda: (503, BODY_SECRET.encode()), 3, "503"),
    "timeout_exhausted": (lambda: _raise_timeout(), 3, None),
    "not_json": (lambda: (200, f"<html>{BODY_SECRET}</html>".encode()), 1, None),
    "run_failed": (lambda: (200, _failed_run()), 1, None),
}


def _raise_timeout() -> Any:
    raise TimeoutError("timed out")


def _failing(endpoint: str, video: str, kind: str) -> Callable[[str, dict[str, Any], int], Any]:
    reply = FAILURES[kind][0]

    def override(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == endpoint and video_id_of(body.get("video")) == video:
            return reply()
        return None

    return override


def _calls_for(fake: FakeMonid, endpoint: str, video: str) -> int:
    return sum(
        1
        for c in fake.calls
        if c["endpoint"] == endpoint and video_id_of(c["body"].get("video")) == video
    )


def _bundle(out: Path, video: str) -> dict[str, Any]:
    data = json.loads((out / f"{video}.json").read_text(encoding="utf-8"))
    block: dict[str, Any] = data["monid"]
    return block


def _bundles(out: Path) -> list[dict[str, Any]]:
    found = []
    for path in sorted(out.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "monid" in data:
            found.append(data)
    return found


def _skipped(stdout: str) -> list[dict[str, Any]]:
    summary = summary_line(stdout)
    assert "skipped" in summary, summary
    skipped = summary["skipped"]
    assert isinstance(skipped, list), summary
    return skipped


def _entry_for(skipped: list[dict[str, Any]], video: str, part: str) -> dict[str, Any]:
    found = [
        e
        for e in skipped
        if isinstance(e, dict) and str(e.get("video_id")) == video and part in json.dumps(e)
    ]
    assert len(found) == 1, (video, part, skipped)
    return found[0]


# --- one failing call ---------------------------------------------------------------------


@pytest.mark.parametrize("endpoint", [TRANSCRIPT, COMMENTS])
@pytest.mark.parametrize("kind", sorted(FAILURES))
def test_criterion_1_failed_call_is_skipped_and_later_videos_are_fetched(
    tmp_path: Path, endpoint: str, kind: str
) -> None:
    video = VIDEO_IDS[0]  # the first per-video call of the run
    out = tmp_path / "h"
    fake = FakeMonid(_failing(endpoint, video, kind))
    code, stdout, stderr = run_harvest(out, fake, "--query", SEARCH_QUERY)
    assert code == 0, stdout + stderr
    _, attempts, status = FAILURES[kind]
    assert _calls_for(fake, endpoint, video) == attempts
    for vid in VIDEO_IDS:  # every later video is still fetched, each part once
        for ep in (TRANSCRIPT, COMMENTS):
            if (ep, vid) != (endpoint, video):
                assert _calls_for(fake, ep, vid) == 1, (ep, vid)
    assert len(_bundles(out)) == 10
    part = PART[endpoint]
    other = "comments" if part == "transcript" else "transcript"
    assert _bundle(out, video)[part] is None
    assert _bundle(out, video)[other] is not None
    entry = _entry_for(_skipped(stdout), video, part)
    reason = entry.get("reason")
    assert isinstance(reason, str) and reason.strip(), entry
    if status:
        assert status in reason, entry
    assert len(_skipped(stdout)) == 1
    text = tree_text(out) + stdout + stderr
    assert BODY_SECRET not in text, "a response body was stored or printed"
    assert API_KEY not in text


@pytest.mark.parametrize("endpoint", [TRANSCRIPT, COMMENTS])
@pytest.mark.parametrize("kind", ["http400", "http500_exhausted", "timeout_exhausted"])
def test_criterion_1_stored_failure_is_not_retried_on_resume(
    tmp_path: Path, endpoint: str, kind: str
) -> None:
    video = VIDEO_IDS[4]
    out = tmp_path / "h"
    assert (
        run_harvest(out, FakeMonid(_failing(endpoint, video, kind)), "--query", SEARCH_QUERY)[0]
        == 0
    )
    before = {p.name: p.read_bytes() for p in out.glob("*.json")}
    again = FakeMonid()  # the call would now succeed: it must not be made at all
    code, stdout, _ = run_harvest(out, again, "--query", SEARCH_QUERY)
    assert code == 0
    assert again.calls == [], again.keys()
    assert _bundle(out, video)[PART[endpoint]] is None
    _entry_for(_skipped(stdout), video, PART[endpoint])
    after = {p.name: p.read_bytes() for p in out.glob("*.json")}
    assert after == before, "running the same harvest twice gives the same bundles"


def test_criterion_1_skipped_part_feeds_prepare(tmp_path: Path) -> None:
    out = tmp_path / "h"
    fails = [
        _failing(TRANSCRIPT, VIDEO_IDS[0], "http400"),
        _failing(COMMENTS, VIDEO_IDS[1], "http500_exhausted"),
    ]

    def override(ep: str, body: dict[str, Any], n: int) -> Any:
        for f in fails:
            reply = f(ep, body, n)
            if reply is not None:
                return reply
        return None

    code, stdout, _ = run_harvest(out, FakeMonid(override), "--query", SEARCH_QUERY)
    assert code == 0
    assert len(_skipped(stdout)) == 2
    assert run_prepare(tmp_path / "p", raw=out)[0] == 0
    result = read_rows(tmp_path, _bundles(out))
    assert len(result.rows) == 10
    first, second = row_for(result, VIDEO_IDS[0]), row_for(result, VIDEO_IDS[1])
    assert "Transcript:" not in first.body and "Comments:" in first.body
    assert first.raw_meta["has_transcript"] is False
    assert "Transcript:" in second.body and "Comments:" not in second.body


def test_criterion_1_retry_that_succeeds_is_not_skipped(tmp_path: Path) -> None:
    seen: list[int] = []

    def flaky(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == TRANSCRIPT and video_id_of(body.get("video")) == VIDEO_IDS[2]:
            seen.append(n)
            if len(seen) < 3:
                return 502, {"error": "bad gateway"}
        return None

    out = tmp_path / "h"
    code, stdout, _ = run_harvest(out, FakeMonid(flaky), "--query", SEARCH_QUERY)
    assert code == 0
    assert len(seen) == 3
    assert _skipped(stdout) == []
    assert _bundle(out, VIDEO_IDS[2])["transcript"] is not None


def test_criterion_1_clean_run_reports_an_empty_skipped_list(tmp_path: Path) -> None:
    code, stdout, _ = run_harvest(tmp_path / "h", FakeMonid(), "--query", SEARCH_QUERY)
    assert code == 0
    assert _skipped(stdout) == []


# --- exit codes -----------------------------------------------------------------------------


def test_criterion_1_every_part_failing_exits_non_zero(tmp_path: Path) -> None:
    def all_fail(ep: str, body: dict[str, Any], n: int) -> Any:
        return (400, {"error": "bad"}) if ep in (TRANSCRIPT, COMMENTS) else None

    fake = FakeMonid(all_fail)
    code, stdout, _ = run_harvest(tmp_path / "h", fake, "--query", SEARCH_QUERY)
    assert code != 0 and code != monid().EXIT_LIMIT, stdout
    for vid in VIDEO_IDS:  # it still tried every video before giving up
        assert _calls_for(fake, TRANSCRIPT, vid) == 1
        assert _calls_for(fake, COMMENTS, vid) == 1
    assert len(_skipped(stdout)) == 20


def test_criterion_1_one_video_both_parts_failing_exits_non_zero(tmp_path: Path) -> None:
    def fail(ep: str, body: dict[str, Any], n: int) -> Any:
        return (400, {"error": "bad"}) if ep in (TRANSCRIPT, COMMENTS) else None

    from tests.monid_support import DOC34_URL

    code, stdout, _ = run_harvest(tmp_path / "h", FakeMonid(fail), "--video", DOC34_URL)
    assert code != 0 and code != monid().EXIT_LIMIT
    assert len(_skipped(stdout)) == 2


def test_criterion_1_one_part_succeeding_is_enough_for_exit_0(tmp_path: Path) -> None:
    from tests.monid_support import DOC34_URL, DOC34_VIDEO_ID

    fake = FakeMonid(_failing(TRANSCRIPT, DOC34_VIDEO_ID, "http400"))
    code, stdout, _ = run_harvest(tmp_path / "h", fake, "--video", DOC34_URL)
    assert code == 0, stdout
    assert len(_skipped(stdout)) == 1


# --- limits and 404s keep their behaviour ---------------------------------------------------


def test_criterion_1_limit_after_a_skip_still_stops_and_resumes(tmp_path: Path) -> None:
    out = tmp_path / "h"
    failed = _failing(TRANSCRIPT, VIDEO_IDS[0], "http400")

    def override(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == TRANSCRIPT and video_id_of(body.get("video")) == VIDEO_IDS[3]:
            return 429, {"error": "daily limit"}
        return failed(ep, body, n)

    first = FakeMonid(override)
    code, stdout, _ = run_harvest(out, first, "--query", SEARCH_QUERY)
    assert code == monid().EXIT_LIMIT
    summary = summary_line(stdout)
    assert summary.get("stopped_on_limit") is True
    assert first.calls[-1]["endpoint"] == TRANSCRIPT, "no request after the 429"
    _entry_for(_skipped(stdout), VIDEO_IDS[0], "transcript")

    second = FakeMonid()
    code, stdout, _ = run_harvest(out, second, "--query", SEARCH_QUERY)
    assert code == 0
    assert _calls_for(second, TRANSCRIPT, VIDEO_IDS[0]) == 0, "the stored 400 was retried"
    assert _calls_for(second, TRANSCRIPT, VIDEO_IDS[3]) == 1, "the limit was not retried"
    assert _bundle(out, VIDEO_IDS[3])["transcript"] is not None
    assert _bundle(out, VIDEO_IDS[0])["transcript"] is None


def test_criterion_1_404_is_still_null_and_not_retried(tmp_path: Path) -> None:
    def gone(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == COMMENTS and video_id_of(body.get("video")) == VIDEO_IDS[5]:
            return 404, {"error": "not found"}
        return None

    out = tmp_path / "h"
    code, _, _ = run_harvest(out, FakeMonid(gone), "--query", SEARCH_QUERY)
    assert code == 0
    assert _bundle(out, VIDEO_IDS[5])["comments"] is None
    again = FakeMonid()
    assert run_harvest(out, again, "--query", SEARCH_QUERY)[0] == 0
    assert again.calls == []
