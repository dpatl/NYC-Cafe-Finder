"""Shared helpers for the task 182 Monid tests (not a test module).

Everything is offline. ``FakeMonid`` stands in for ``https://api.monid.ai/v1/run``: it
is passed as the client's ``http_post`` and answers from the recorded probe fixtures in
``tests/fixtures/monid/`` (search, comments and the @timatunerr transcript recorded live
on 2026-12-17, thumbnail urls already replaced with ``https://example.invalid/thumb.jpg``)
or from small invented runs built here. The module under test is imported at
call time, so a missing module fails each test with a clear ``ModuleNotFoundError``.

Pinned interfaces (see the test modules' docstrings for the rules):

- ``pipeline.harvest.monid``: ``MONID_URL``, ``KEY_VAR`` (``MONID_API_KEY``),
  ``MonidClient(api_key, *, http_post, sleep)`` with ``run(endpoint, body)``,
  ``search(query, *, limit=20, posted_within=None, sort_by=None)``,
  ``transcript(video)``, ``comments(video, *, limit=20)``; errors ``MonidError``,
  ``MonidLimitError`` and ``MonidNotFoundError`` (both subclasses of ``MonidError``);
  ``main(argv, *, env, http_post, sleep) -> int`` for
  ``python -m pipeline.harvest.monid --query Q... --video URL... --out DIR`` with
  ``EXIT_LIMIT``. ``http_post(url, body: bytes, headers, timeout) -> (status, body)``
  (the ``pipeline.places.overpass`` convention).
- The raw file ``prepare --kind tiktok`` accepts for one Monid video (the harvest writes
  one per video into ``--out``):
  ``{"monid": {"video_id", "video": <run holding the video in output.videos[]>,
  "transcript": <run> | null, "comments": <run> | null}}``.
"""

from __future__ import annotations

import contextlib
import copy
import importlib
import io
import json
import re
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "monid"
SEARCH_FILE = "search_laptop_friendly_cafe_williamsburg.json"
COMMENTS_FILE = "comments_7708862408814497038.json"
TRANSCRIPT_FILE = "transcript_7696307117287853343.json"

SEARCH_QUERY = "laptop friendly cafe williamsburg"
SEARCH_RUN_ID = "01MA2JBS49QQTB6QJKSRAZYTKS"
COMMENTS_RUN_ID = "01MA2JBJJXXF70T7FG0BMNFKAC"
TRANSCRIPT_RUN_ID = "01MA2KHVNYA8TC2ERC7C8CZABD"
TRANSCRIPT_VIDEO_ID = "7696307117287853343"  # @timatunerr, in the search fixture
# Doc 34 (live, read 2026-12-17): the video of the recorded comments run.
DOC34_VIDEO_ID = "7708862408814497038"
DOC34_URL = "https://www.tiktok.com/@stamped.by.ana/video/7708862408814497038"
DOC34_COMMENT = (
    "Apollo bagels? BYE you lost me. You were literally recommending tons of tourist "
    "traps that are not worth it"
)
MONID_URL = "https://api.monid.ai/v1/run"
API_KEY = "monid_live_T182INVENTEDKEY0000000000"
PLACEHOLDER_KEY = "proxy-injected"
THUMB_MARKERS = ("example.invalid", "thumbnailUrl", "thumb.jpg", "THUMB182SIG")
SIGNED_THUMB = (
    "https://p16-sign-va.tiktokcdn.com/tos-maliva-p-0068/thumb182.jpeg"
    "?x-expires=1790000000&x-signature=THUMB182SIG%3D"
)
MONID_CREATORS: list[dict[str, Any]] = [
    {"id": 21, "tiktok_handle": "timatunerr", "instagram_handle": None},
    {"id": 22, "tiktok_handle": "stamped.by.ana", "instagram_handle": None},
]


def monid() -> Any:
    return importlib.import_module("pipeline.harvest.monid")


def load(name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((FIXTURES / name).read_text(encoding="utf-8"))
    return data


def search_run() -> dict[str, Any]:
    return load(SEARCH_FILE)


def comments_run() -> dict[str, Any]:
    return load(COMMENTS_FILE)


def transcript_run() -> dict[str, Any]:
    return load(TRANSCRIPT_FILE)


def search_videos() -> list[dict[str, Any]]:
    videos: list[dict[str, Any]] = search_run()["output"]["videos"]
    return videos


def video_by_id(video_id: str) -> dict[str, Any]:
    for video in search_videos():
        if video["id"] == video_id:
            return video
    raise KeyError(video_id)


def envelope(endpoint: str, run_id: str, output: Any) -> dict[str, Any]:
    """A Monid run response in the recorded envelope."""
    run = copy.deepcopy(search_run())
    run.pop("output")
    run.update(
        {
            "runId": run_id,
            "endpoint": endpoint,
            "output": output,
            "hints": {
                "retrieve the response later": f"curl https://api.monid.ai/v1/runs/{run_id}"
                " -H 'Authorization: Bearer <API_KEY>'"
            },
        }
    )
    return run


def synthetic_comments(video_id: str, count: int = 3) -> dict[str, Any]:
    comments = [
        {
            "id": f"{video_id[-6:]}{n:03d}",
            "author": f"viewer_{n}",
            "text": f"comment {n} on {video_id}: the outlets by the door worked",
            "likes": 10 - n,
            "replies": 0,
            "postedAt": "2026-11-20T10:00:00.000Z",
        }
        for n in range(1, count + 1)
    ]
    return envelope(
        "/free/tiktok/comments",
        f"01COMMENTS{video_id}",
        {"videoId": video_id, "comments": comments},
    )


def transcript_output(
    video_id: str, lines: Sequence[str], text: str | None = "join"
) -> dict[str, Any]:
    """A ``/free/tiktok/transcript`` output in the live shape: ``{videoId, language, text,
    segments: [{startMs, durationMs, text}]}`` (``text`` is the segments joined by spaces
    unless given)."""
    segments = [
        {"startMs": 100 + 2000 * i, "durationMs": 1900, "text": line}
        for i, line in enumerate(lines)
    ]
    joined = " ".join(lines) if text == "join" else text
    return {"videoId": video_id, "language": None, "text": joined, "segments": segments}


def synthetic_transcript(video_id: str) -> dict[str, Any]:
    if video_id == TRANSCRIPT_VIDEO_ID:
        return transcript_run()
    lines = [f"spoken line one for {video_id}", f"spoken line two for {video_id} quiet in the back"]
    return envelope(
        "/free/tiktok/transcript", f"01TRANSCRIPT{video_id}", transcript_output(video_id, lines)
    )


def default_comments(video_id: str) -> dict[str, Any]:
    if video_id == DOC34_VIDEO_ID:
        return comments_run()
    return synthetic_comments(video_id)


def bundle(
    video_id: str,
    *,
    video: Mapping[str, Any] | None = None,
    transcript: Mapping[str, Any] | None | str = "default",
    comments: Mapping[str, Any] | None | str = "default",
) -> dict[str, Any]:
    """One raw file for ``prepare --kind tiktok`` (the pinned Monid bundle shape)."""
    t = synthetic_transcript(video_id) if transcript == "default" else transcript
    c = default_comments(video_id) if comments == "default" else comments
    return {
        "monid": {
            "video_id": video_id,
            "video": dict(video) if video is not None else search_run(),
            "transcript": t,
            "comments": c,
        }
    }


def video_id_of(value: object) -> str:
    """The numeric video id in a ``video`` body value (a url or the id itself)."""
    match = re.search(r"(\d{8,})", str(value))
    assert match, f"no video id in {value!r}"
    return match.group(1)


Reply = tuple[int, Any]  # (status, JSON payload, or bytes sent as is)
Override = Callable[[str, dict[str, Any], int], "Reply | None"]


class FakeMonid:
    """``http_post`` stand-in. Records every call; ``override(endpoint, body, n)`` may
    return a reply (or raise) for call ``n`` (0-based) before the defaults answer."""

    def __init__(self, override: Override | None = None) -> None:
        self.override = override
        self.calls: list[dict[str, Any]] = []

    def endpoints(self) -> list[str]:
        return [c["endpoint"] for c in self.calls]

    def keys(self) -> list[tuple[str, str]]:
        """(endpoint, normalised input) per call, to spot repeated requests."""
        out = []
        for c in self.calls:
            body = dict(c["body"])
            if "video" in body:
                body["video"] = video_id_of(body["video"])
            out.append((c["endpoint"], json.dumps(body, sort_keys=True)))
        return out

    def __call__(
        self, url: str, body: bytes, headers: Mapping[str, str], timeout: float
    ) -> tuple[int, bytes]:
        request = json.loads(body.decode("utf-8"))
        endpoint = str(request.get("endpoint"))
        inner = dict(request.get("input", {}).get("body", {}))
        n = len(self.calls)
        self.calls.append(
            {
                "url": url,
                "request": request,
                "endpoint": endpoint,
                "body": inner,
                "headers": dict(headers),
                "timeout": timeout,
            }
        )
        reply = self.override(endpoint, inner, n) if self.override else None
        if reply is None:
            reply = self.default(endpoint, inner)
        status, payload = reply
        data = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
        return status, data

    def default(self, endpoint: str, body: Mapping[str, Any]) -> Reply:
        if endpoint.endswith("/tiktok/search"):
            run = search_run()
            if body.get("query") != SEARCH_QUERY:
                run = envelope(
                    endpoint,
                    "01SEARCHOTHER" + str(abs(hash(body.get("query"))) % 10_000),
                    {"query": body.get("query"), "videos": search_videos()[:3]},
                )
            return 200, run
        if endpoint.endswith("/tiktok/transcript"):
            return 200, synthetic_transcript(video_id_of(body.get("video")))
        if endpoint.endswith("/tiktok/comments"):
            return 200, default_comments(video_id_of(body.get("video")))
        if endpoint.endswith("/tiktok/video"):
            vid = video_id_of(body.get("video"))
            item = {
                "id": vid,
                "url": DOC34_URL
                if vid == DOC34_VIDEO_ID
                else f"https://www.tiktok.com/@x/video/{vid}",
                "author": {"handle": "stamped.by.ana", "displayName": "Ana"},
                "text": "Two days. Eight food stops.",
                "likes": 1,
                "comments": 1,
                "shares": 0,
                "views": 10,
                "durationSeconds": 41,
                "postedAt": "2026-11-16T12:00:00.000Z",
                "thumbnailUrl": "https://example.invalid/thumb.jpg",
            }
            return 200, envelope(endpoint, f"01VIDEO{vid}", {"video": item})
        return 404, {"error": "not found"}


def no_sleep() -> tuple[list[float], Callable[[float], None]]:
    slept: list[float] = []
    return slept, slept.append


def run_harvest(
    out: Path,
    fake: FakeMonid,
    *args: str,
    env: Mapping[str, str] | None = None,
) -> tuple[int, str, str]:
    """``monid.main`` in process; returns ``(exit code, stdout, stderr)``."""
    module = monid()
    stdout, stderr = io.StringIO(), io.StringIO()
    _, sleep = no_sleep()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        code = module.main(
            [*args, "--out", str(out)],
            env=dict(env) if env is not None else {"MONID_API_KEY": API_KEY},
            http_post=fake,
            sleep=sleep,
        )
    return int(code), stdout.getvalue(), stderr.getvalue()


def summary_line(stdout: str) -> dict[str, Any]:
    lines = [line for line in stdout.splitlines() if line.strip().startswith("{")]
    assert lines, f"no JSON summary line on stdout: {stdout!r}"
    data: dict[str, Any] = json.loads(lines[-1])
    return data


def run_prepare(
    tmp_path: Path,
    pages: Sequence[Mapping[str, Any]] | None = None,
    *extra: str,
    raw: Path | None = None,
    creators: list[dict[str, Any]] | None = None,
) -> tuple[int, Path]:
    """``pipeline.harvest.prepare --kind tiktok`` in process on ``pages`` (or on ``raw``)."""
    from pipeline.harvest import prepare

    if raw is None:
        raw = tmp_path / "raw"
        raw.mkdir(parents=True, exist_ok=True)
        for i, page in enumerate(pages or [], start=1):
            (raw / f"{i:03d}.json").write_text(json.dumps(page), encoding="utf-8")
    tmp_path.mkdir(parents=True, exist_ok=True)
    creators_path = tmp_path / "creators.json"
    creators_path.write_text(json.dumps(creators or MONID_CREATORS), encoding="utf-8")
    cafes = tmp_path / "cafes.json"
    cafes.write_text(json.dumps(["Partners Coffee", "Altbau Bakery"]), encoding="utf-8")
    out = tmp_path / "out"
    argv = [
        "--kind",
        "tiktok",
        "--raw",
        str(raw),
        "--creators",
        str(creators_path),
        "--cafes",
        str(cafes),
        "--out",
        str(out),
        *extra,
    ]
    return prepare.main(argv), out


def read_rows(tmp_path: Path, pages: Sequence[Mapping[str, Any]]) -> Any:
    """``prepare.read_rows("tiktok", ...)`` on ``pages``: the converted rows with their
    provenance (``ReadResult``: ``rows``, ``requests`` by url)."""
    from pipeline.harvest import prepare

    raw = tmp_path / "rows_raw"
    raw.mkdir(parents=True, exist_ok=True)
    for i, page in enumerate(pages, start=1):
        (raw / f"{i:03d}.json").write_text(json.dumps(page), encoding="utf-8")
    creators = prepare.read_creators(MONID_CREATORS)
    return prepare.read_rows("tiktok", raw, creators, frozenset({"Partners Coffee"}))


def row_for(result: Any, video_id: str) -> Any:
    found = [r for r in result.rows if r.url.endswith(f"/video/{video_id}")]
    assert len(found) == 1, f"expected one row for {video_id}, got {[r.url for r in result.rows]}"
    return found[0]


def out_text(out: Path) -> str:
    return "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.iterdir()) if p.is_file())


def tree_text(root: Path) -> str:
    """All file contents under ``root`` (recursively), for leak checks."""
    parts = []
    for p in sorted(root.rglob("*")):
        if p.is_file():
            parts.append(p.read_text(encoding="utf-8", errors="replace"))
    return "\n".join(parts)
