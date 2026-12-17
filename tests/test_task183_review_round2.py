"""Task 183, review round 2 (reviewer CHANGES on 7737a2e, 460239f, eaab97e).

Pinned for the implementer (``pipeline.harvest.monid``):

1. **No answer is not an answer.** ``MonidNetworkError`` (a subclass of ``MonidError``,
   not of ``MonidLimitError`` or ``MonidNotFoundError``) means no HTTP answer came back:
   ``default_http_post`` raises it for a DNS failure, a refused or reset connection, a
   server or proxy that drops the connection, and a proxy that refuses the tunnel. A
   timeout still raises ``TimeoutError`` (the client retries it, as before). The message
   holds no url or key. In the harvest a ``MonidNetworkError`` stops the run at once
   (no further request), keeps every finished bundle and stored call, is never stored
   (so a resume makes the call again), is not listed in ``skipped``, and exits ``1``
   (``EXIT_ERROR``), not ``EXIT_LIMIT``. Answered failures (4xx, 5xx or timeouts after
   ``MAX_ATTEMPTS``, a non-JSON body, a run not ``COMPLETED``) stay stored as before.
2. **Reasons never copy the run's ``status`` verbatim.** A stored or reported reason
   names the run status only from a short allowlist (``FAILED``, ``BLOCKED``, ...),
   anything else as ``other``; the provider status only when it is an integer. So no text
   a provider put in ``status`` (or ``providerResponse.httpStatus``) is stored or printed.
3. **``--retry-failed``** clears the stored answered failures under ``--out`` so they are
   fetched again (by that run, or at the latest by the next one); stored successes and
   404s are kept and never re-requested.
4. **Docs.** ``factory/CODEBASE.md``'s Monid section and the ``monid.py`` docstring say a
   network error with no answer is not stored and a resume retries it.
"""

from __future__ import annotations

import contextlib
import http.client
import io
import json
import re
import socket
import urllib.error
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from tests.monid_support import (
    API_KEY,
    SEARCH_QUERY,
    FakeMonid,
    monid,
    run_harvest,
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
SECRET = "BODYSECRET123"
REPO_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def network_error() -> type[Exception]:
    cls: type[Exception] = monid().MonidNetworkError
    return cls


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


def _stored_text(out: Path) -> str:
    runs = out / ".monid-runs"
    return tree_text(runs) if runs.is_dir() else ""


# --- 1. network errors: the class and default_http_post ---------------------------------


def test_round2_network_error_class() -> None:
    m = monid()
    cls = network_error()
    assert issubclass(cls, m.MonidError)
    assert not issubclass(cls, m.MonidLimitError)
    assert not issubclass(cls, m.MonidNotFoundError)


NO_ANSWER: dict[str, Callable[[], BaseException]] = {
    "dns": lambda: urllib.error.URLError(socket.gaierror(-2, "Name or service not known")),
    "refused": lambda: urllib.error.URLError(ConnectionRefusedError(111, "Connection refused")),
    "reset_wrapped": lambda: urllib.error.URLError(ConnectionResetError(104, "reset by peer")),
    "reset_raw": lambda: ConnectionResetError(104, "Connection reset by peer"),
    "remote_disconnected": lambda: http.client.RemoteDisconnected(
        "Remote end closed connection without response"
    ),
    "proxy_tunnel": lambda: urllib.error.URLError(OSError("Tunnel connection failed: 403")),
    "broken_pipe": lambda: BrokenPipeError(32, "Broken pipe"),
}


@pytest.mark.parametrize("kind", sorted(NO_ANSWER))
def test_round2_default_http_post_raises_network_error(
    monkeypatch: pytest.MonkeyPatch, kind: str
) -> None:
    m = monid()

    def fail(*_args: Any, **_kwargs: Any) -> Any:
        raise NO_ANSWER[kind]()

    monkeypatch.setattr(m, "urlopen", fail)
    with pytest.raises(network_error()) as info:
        m.default_http_post(m.MONID_URL, b"{}", {"Authorization": f"Bearer {API_KEY}"}, 1.0)
    assert API_KEY not in str(info.value)
    assert "api.monid.ai" not in str(info.value)


@pytest.mark.parametrize(
    "exc", [urllib.error.URLError(TimeoutError("timed out")), TimeoutError("timed out")]
)
def test_round2_timeout_is_still_a_timeout(
    monkeypatch: pytest.MonkeyPatch, exc: BaseException
) -> None:
    m = monid()

    def fail(*_args: Any, **_kwargs: Any) -> Any:
        raise exc

    monkeypatch.setattr(m, "urlopen", fail)
    network_error()  # the class must exist
    with pytest.raises(TimeoutError):
        m.default_http_post(m.MONID_URL, b"{}", {}, 1.0)


def test_round2_client_surfaces_network_error() -> None:
    m = monid()
    cls = network_error()

    def down(url: str, body: bytes, headers: Any, timeout: float) -> tuple[int, bytes]:
        raise cls("Monid request failed: network error")

    client = m.MonidClient(API_KEY, http_post=down, sleep=lambda _s: None)
    with pytest.raises(cls):
        client.transcript(f"https://www.tiktok.com/@x/video/{VIDEO_IDS[0]}")


# --- 1. network errors in the harvest ----------------------------------------------------


def _network_on(
    endpoint: str, video: str | None = None
) -> Callable[[str, dict[str, Any], int], Any]:
    def override(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == endpoint and (video is None or video_id_of(body.get("video")) == video):
            raise network_error()("Monid request failed: network error")
        return None

    return override


def test_round2_network_error_is_not_stored_and_resume_fetches_every_transcript(
    tmp_path: Path,
) -> None:
    """The reviewer's repro: every transcript call has no answer, then the network is back."""
    out = tmp_path / "h"
    first = FakeMonid(_network_on(TRANSCRIPT))
    code, stdout, _ = run_harvest(out, first, "--query", SEARCH_QUERY)
    assert code == 1 and code != monid().EXIT_LIMIT, stdout
    summary = summary_line(stdout)
    assert summary.get("stopped_on_limit") is False
    assert summary.get("skipped") == []
    assert first.calls[-1]["endpoint"] == TRANSCRIPT, "no request after the network error"
    assert "network" not in _stored_text(out).lower()

    second = FakeMonid()
    code, stdout, _ = run_harvest(out, second, "--query", SEARCH_QUERY)
    assert code == 0, stdout
    assert second.endpoints().count(TRANSCRIPT) == 10
    assert second.endpoints().count("/free/tiktok/search") == 0, "the stored search was redone"
    assert summary_line(stdout).get("skipped") == []
    for vid in VIDEO_IDS:
        assert _bundle(out, vid)["transcript"] is not None, vid


def test_round2_network_error_mid_run_keeps_finished_work(tmp_path: Path) -> None:
    out = tmp_path / "h"
    first = FakeMonid(_network_on(COMMENTS, VIDEO_IDS[3]))
    code, _, _ = run_harvest(out, first, "--query", SEARCH_QUERY)
    assert code == 1
    for vid in VIDEO_IDS[:3]:
        assert _bundle(out, vid)["comments"] is not None, "a finished bundle was lost"
    failing = [
        i
        for i, c in enumerate(first.calls)
        if c["endpoint"] == COMMENTS and video_id_of(c["body"]["video"]) == VIDEO_IDS[3]
    ]
    assert failing
    assert all(
        c["endpoint"] == COMMENTS and video_id_of(c["body"]["video"]) == VIDEO_IDS[3]
        for c in first.calls[failing[0] :]
    ), "a different request was made after the network error"

    second = FakeMonid()
    assert run_harvest(out, second, "--query", SEARCH_QUERY)[0] == 0
    answered = {
        k
        for c, k in zip(first.calls, first.keys(), strict=True)
        if not (c["endpoint"] == COMMENTS and video_id_of(c["body"]["video"]) == VIDEO_IDS[3])
    }
    assert not answered & set(second.keys()), "an answered call was repeated"
    assert _calls_for(second, COMMENTS, VIDEO_IDS[3]) == 1
    assert _bundle(out, VIDEO_IDS[3])["comments"] is not None


def test_round2_network_error_through_default_http_post(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """End to end with the real transport: urllib reports a refused connection on every
    transcript call; nothing about it is stored and the next run fetches them all."""
    m = monid()
    healthy = FakeMonid()
    down = {"on": True}

    class Response:
        def __init__(self, status: int, data: bytes) -> None:
            self.status, self._data = status, data

        def read(self) -> bytes:
            return self._data

        def __enter__(self) -> Response:
            return self

        def __exit__(self, *_exc: object) -> None:
            return None

    def fake_urlopen(request: Any, timeout: float = 0) -> Response:
        payload = json.loads(request.data.decode("utf-8"))
        if down["on"] and payload.get("endpoint") == TRANSCRIPT:
            raise urllib.error.URLError(ConnectionRefusedError(111, "Connection refused"))
        status, data = healthy(request.full_url, request.data, dict(request.headers), timeout)
        return Response(status, data)

    monkeypatch.setattr(m, "urlopen", fake_urlopen)
    out = tmp_path / "h"

    def run() -> tuple[int, str]:
        stdout = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(io.StringIO()):
            code = m.main(
                ["--query", SEARCH_QUERY, "--out", str(out)],
                env={"MONID_API_KEY": API_KEY},
                sleep=lambda _s: None,
            )
        return int(code), stdout.getvalue()

    code, stdout = run()
    assert code == 1, stdout
    assert summary_line(stdout).get("skipped") == []
    down["on"] = False
    before = len(healthy.calls)
    code, stdout = run()
    assert code == 0, stdout
    assert [c["endpoint"] for c in healthy.calls[before:]].count(TRANSCRIPT) == 10
    for vid in VIDEO_IDS:
        assert _bundle(out, vid)["transcript"] is not None


@pytest.mark.parametrize(
    "reply",
    [
        lambda: (400, {"error": "bad"}),
        lambda: (500, {"error": "down"}),
        lambda: (200, b"<html>not json</html>"),
    ],
    ids=["http400", "http500", "not_json"],
)
def test_round2_answered_failures_stay_stored(tmp_path: Path, reply: Callable[[], Any]) -> None:
    out = tmp_path / "h"

    def fail(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == TRANSCRIPT and video_id_of(body.get("video")) == VIDEO_IDS[0]:
            return reply()
        return None

    network_error()  # round 2 adds the class; this test guards the rest
    assert run_harvest(out, FakeMonid(fail), "--query", SEARCH_QUERY)[0] == 0
    again = FakeMonid()
    code, stdout, _ = run_harvest(out, again, "--query", SEARCH_QUERY)
    assert code == 0 and again.calls == []
    assert len(summary_line(stdout)["skipped"]) == 1


# --- 2. no verbatim status in a reason ---------------------------------------------------


def _bad_run(status: object, inner: object = 400) -> dict[str, Any]:
    run = search_run()
    run.update({"status": status, "output": None, "providerResponse": {"httpStatus": inner}})
    return run


BAD_STATES: dict[str, tuple[object, object]] = {
    "status_with_text": (f"FAILED: upstream said {SECRET}", 400),
    "unknown_status": (f"weird-{SECRET}", 400),
    "status_newline": (f"FAILED\n{SECRET}", 400),
    "status_object": ({"detail": SECRET}, 400),
    "status_long": ("X" * 500 + SECRET, 400),
    "inner_text": ("FAILED", f"500 {SECRET}"),
    "inner_object": ("FAILED", {"msg": SECRET}),
}


@pytest.mark.parametrize("kind", sorted(BAD_STATES))
def test_round2_stored_reason_never_copies_status(tmp_path: Path, kind: str) -> None:
    status, inner = BAD_STATES[kind]

    def bad(ep: str, body: dict[str, Any], n: int) -> Any:
        return (200, _bad_run(status, inner)) if ep == COMMENTS else None

    out = tmp_path / "h"
    code, stdout, stderr = run_harvest(out, FakeMonid(bad), "--query", SEARCH_QUERY)
    assert code == 0, stdout
    assert SECRET not in _stored_text(out), "provider text was stored"
    assert SECRET not in stdout + stderr, "provider text was printed"
    assert "upstream" not in stdout + _stored_text(out)
    skipped = summary_line(stdout)["skipped"]
    assert len(skipped) == 10
    for entry in skipped:
        assert len(str(entry.get("reason"))) <= 200, entry


def test_round2_known_status_is_named_and_unknown_is_other(tmp_path: Path) -> None:
    def bad(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == TRANSCRIPT:
            return 200, _bad_run("FAILED")
        if ep == COMMENTS:
            return 200, _bad_run(f"weird-{SECRET}")
        return None

    code, stdout, _ = run_harvest(tmp_path / "h", FakeMonid(bad), "--query", SEARCH_QUERY)
    assert code != monid().EXIT_LIMIT
    reasons = {e["part"]: e["reason"] for e in summary_line(stdout)["skipped"]}
    assert "FAILED" in reasons["transcript"]
    assert re.search(r"\bother\b", reasons["comments"]), reasons["comments"]
    assert "weird" not in reasons["comments"]


def test_round2_search_error_message_never_copies_status(tmp_path: Path) -> None:
    def bad(ep: str, body: dict[str, Any], n: int) -> Any:
        return (200, _bad_run(f"FAILED: {SECRET}")) if ep.endswith("/search") else None

    out = tmp_path / "h"
    code, stdout, stderr = run_harvest(out, FakeMonid(bad), "--query", SEARCH_QUERY)
    assert code == 1
    assert SECRET not in stdout + stderr + _stored_text(out)


# --- 3. --retry-failed --------------------------------------------------------------------


def _first_run(out: Path) -> None:
    def mixed(ep: str, body: dict[str, Any], n: int) -> Any:
        vid = video_id_of(body.get("video")) if "video" in body else None
        if ep == TRANSCRIPT and vid == VIDEO_IDS[0]:
            return 400, {"error": "bad"}
        if ep == COMMENTS and vid == VIDEO_IDS[1]:
            return 500, {"error": "down"}
        if ep == TRANSCRIPT and vid == VIDEO_IDS[2]:
            return 404, {"error": "gone"}
        return None

    code, stdout, _ = run_harvest(out, FakeMonid(mixed), "--query", SEARCH_QUERY)
    assert code == 0
    assert len(summary_line(stdout)["skipped"]) == 2


def test_round2_retry_failed_refetches_only_answered_failures(tmp_path: Path) -> None:
    out = tmp_path / "h"
    _first_run(out)
    retry = FakeMonid()
    code, stdout, stderr = run_harvest(out, retry, "--query", SEARCH_QUERY, "--retry-failed")
    assert code == 0, stdout + stderr
    later = FakeMonid()  # if the flag only clears, the next plain run fetches them
    code, stdout2, _ = run_harvest(out, later, "--query", SEARCH_QUERY)
    assert code == 0
    both = [*retry.calls, *later.calls]
    combined = FakeMonid()
    combined.calls = both
    assert sorted(combined.keys()) == sorted(
        [
            (TRANSCRIPT, json.dumps({"video": VIDEO_IDS[0]}, sort_keys=True)),
            (COMMENTS, json.dumps({"limit": 20, "video": VIDEO_IDS[1]}, sort_keys=True)),
        ]
    ), "only the two stored failures are fetched again, each once"
    assert summary_line(stdout2)["skipped"] == []
    assert _bundle(out, VIDEO_IDS[0])["transcript"] is not None
    assert _bundle(out, VIDEO_IDS[1])["comments"] is not None
    assert _bundle(out, VIDEO_IDS[2])["transcript"] is None, "the 404 is kept"
    assert later.calls == [] or retry.calls == [], "fetched by one run, not both"


def test_round2_retry_failed_that_fails_again_is_stored_again(tmp_path: Path) -> None:
    out = tmp_path / "h"
    _first_run(out)

    def still_bad(ep: str, body: dict[str, Any], n: int) -> Any:
        if ep == TRANSCRIPT and video_id_of(body.get("video")) == VIDEO_IDS[0]:
            return 400, {"error": "bad"}
        return None

    retry = FakeMonid(still_bad)
    code, _, _ = run_harvest(out, retry, "--query", SEARCH_QUERY, "--retry-failed")
    assert code == 0
    after = FakeMonid(still_bad)
    code, stdout, _ = run_harvest(out, after, "--query", SEARCH_QUERY)
    assert code == 0
    assert (
        _calls_for(retry, TRANSCRIPT, VIDEO_IDS[0]) + _calls_for(after, TRANSCRIPT, VIDEO_IDS[0])
        == 1
    )
    again = FakeMonid()
    assert run_harvest(out, again, "--query", SEARCH_QUERY)[0] == 0
    assert again.calls == [], "the new failure was stored"
    assert any(e["video_id"] == VIDEO_IDS[0] for e in summary_line(stdout)["skipped"])


def test_round2_retry_failed_on_a_fresh_out_is_a_normal_run(tmp_path: Path) -> None:
    fake = FakeMonid()
    code, stdout, _ = run_harvest(tmp_path / "h", fake, "--query", SEARCH_QUERY, "--retry-failed")
    assert code == 0, stdout
    assert fake.endpoints().count(TRANSCRIPT) == 10


def test_round2_retry_failed_still_refuses_out_inside_repo() -> None:
    target = REPO_ROOT / "t183-retry"
    fake = FakeMonid()
    try:
        code, _, _ = run_harvest(target, fake, "--query", SEARCH_QUERY, "--retry-failed")
    finally:
        existed = target.exists()
        if existed:
            import shutil

            shutil.rmtree(target, ignore_errors=True)
    assert code != 0 and fake.calls == [] and not existed


# --- 4. docs ------------------------------------------------------------------------------

_SAYS_NOT_STORED = re.compile(
    r"network error[^.]*(not|never) stored|no (http )?answer[^.]*(not|never) stored"
    r"|network error[^.]*is not kept",
    re.S,
)


def _flat(text: str) -> str:
    return " ".join(text.replace("`", "").split()).lower()


def test_round2_codebase_says_network_errors_are_not_stored() -> None:
    text = (REPO_ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    match = re.search(r"^### Monid TikTok path.*?(?=^### |\Z)", text, re.M | re.S)
    assert match
    section = _flat(match.group(0))
    assert _SAYS_NOT_STORED.search(section), "say a network error is not stored"
    assert "retry-failed" in section
    assert re.search(
        r"network error[^.]*(resume|next run|run again)[^.]*retr", section
    ) or re.search(r"(resume|next run)[^.]*retries", section), "say a resume retries it"


def test_round2_monid_docstring_says_network_errors_are_not_stored() -> None:
    doc = _flat(monid().__doc__ or "")
    assert _SAYS_NOT_STORED.search(doc), "say a network error is not stored"
    assert "monidnetworkerror" in doc
    assert "retry-failed" in doc
