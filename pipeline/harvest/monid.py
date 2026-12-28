"""Monid free TikTok endpoints (task 182): a client and a resumable harvest.

Usage::

    MONID_API_KEY=... python -m pipeline.harvest.monid \\
        [--query "laptop friendly cafe williamsburg" ...] [--video <tiktok url> ...] \\
        [--pick <video id or url> ...] --out <dir outside the repo>

Client. ``MonidClient(api_key, *, http_post, sleep)`` POSTs ``{"provider": "sft",
"endpoint": "/free/tiktok/<name>", "input": {"body": {...}}}`` to ``MONID_URL`` with
``Authorization: Bearer <key>`` and returns the run (``runId``, ``status``, ``output``,
...). ``http_post(url, body, headers, timeout) -> (status, body)`` is the transport (the
``pipeline.places.overpass`` convention; injectable, so tests never touch the network).

- 5xx, 408 and ``TimeoutError`` are retried, ``MAX_ATTEMPTS`` in all, with ``sleep``
  between; nothing else is.
- 429 (Monid's documented rate limit: ``RATE_LIMITED`` or ``FREE_LOOKUPS_USED``, with
  ``RateLimit-*`` headers; the free tier is 50 calls an hour and 200 a day, reset at
  00:00 UTC), a run whose ``providerResponse.httpStatus`` is 429, and a ``BLOCKED`` run
  (a workspace run cap or budget) raise ``MonidLimitError`` at once: the allowance is
  hours away, so the caller stops and resumes later.
- 404 (a private or deleted video), or a run whose ``providerResponse.httpStatus`` is
  404, raises ``MonidNotFoundError`` at once.
- No answer at all (a DNS failure, a refused or reset connection, a server or proxy
  that drops the connection, a proxy that refuses the tunnel) raises
  ``MonidNetworkError`` from ``default_http_post``, without the url or the key; it is not
  retried. A timeout raises ``TimeoutError`` and is retried as above.
- Anything else (another 4xx, retries used up, a body that is not a JSON object, a run
  whose ``status`` is not ``COMPLETED``) raises ``MonidError``. Messages name the
  endpoint and status only, never a response body or the key: a run status is named
  only when it is in ``RUN_STATES`` (else ``other``) and a provider status only when it
  is an integer, so no provider text is copied.

Harvest (``main``). Every ``--query`` is searched (``search``, up to 20 videos); every
``--video`` url is looked up with ``/free/tiktok/video``. For each distinct video (by id)
its transcript and top comments (``COMMENT_LIMIT``) are fetched, and one raw bundle,
``<out>/<video id>.json``, is written in the shape ``prepare --kind tiktok`` reads
(``pipeline.harvest.monid_tiktok``). Only Monid ``/free/tiktok/*`` endpoints are called:
never a video, cover or download link. A 404 on a video lookup skips that video; on a
transcript or comments call the bundle holds ``null`` for it.

Pick mode (task 200). ``--pick`` (repeatable) fetches the transcript and comments of the
chosen videos only and never searches, so it cannot be given with ``--query``. A value is
a video id (ASCII digits) or a ``/video/<id>`` url on ``tiktok.com``, ``www.tiktok.com``
or ``m.tiktok.com``; a url's query string and fragment are never sent. One bad value
exits ``EXIT_USAGE`` before any request or write. The caption comes from the video's
bundle or from a run already stored under ``<out>/.monid-runs`` (so reusing a search
result needs that search to have been stored in the same ``--out``); only an id that
none holds costs one ``/free/tiktok/video`` call, and a 404 there skips the id. For
such an id given bare, the transcript and comments calls send the url Monid returned
(the id when it returns none); whether those endpoints accept a bare id is unconfirmed
live.

Every answered call (a run or a 404) is kept under ``<out>/.monid-runs/`` (keyed by
endpoint and body, the video by its id), and files are written whole (temp file, then
rename). On a limit the run stops at once, keeps what it finished, prints its summary
with ``"stopped_on_limit": true`` and exits ``EXIT_LIMIT``; the same command the next
day makes only the calls not yet answered, and a finished run makes none. Stored runs
lose ``thumbnailUrl`` and ``hints`` and go through the shared scrubber: a signed url's
signature (query and fragment) is stripped, its host and path are kept, and keys and
credentials are removed. One JSON summary line goes to stdout.

Task 183: any other ``MonidError`` on one video's transcript or comments call (another
4xx, 5xx or a timeout after ``MAX_ATTEMPTS``, a body that is not JSON, a run that is not
``COMPLETED``) is stored with its reason like an answered call, so a resume does not
repeat it; the bundle holds ``null`` for that part and the next video goes on. The
summary's ``skipped`` lists ``{"video_id", "part", "reason"}`` per failed call (the
error message: endpoint and status, never a body or the key), stored ones included.
``--out`` must be outside the git checkout holding this package (judged on the resolved
path), else the run exits ``EXIT_USAGE`` before any request or write.

A ``MonidNetworkError`` (no answer came back) stops the run at once and exits 1; the
network error is not stored and not listed in ``skipped``, so a resume retries that
call, while every finished bundle and stored call is kept. ``--retry-failed`` clears
the stored answered failures under ``--out`` first, so that run fetches them again
(a new failure is stored again); stored successes and 404s are kept.

Exit codes: 0 ok, 1 a network error, a Monid error on a search or video lookup, or
transcript/comments calls failed and none was fetched, 2 usage (no key, nothing to
fetch, a ``--video`` without a video id, a bad ``--pick``, ``--pick`` with ``--query``,
``--out`` inside the repository),
``EXIT_LIMIT`` (3) stopped on a limit.
"""

from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import re
import sys
import time
import urllib.error
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit
from urllib.request import Request, urlopen

from pipeline.harvest.monid_tiktok import video_items
from pipeline.harvest.privacy import strip_private_use
from pipeline.provenance.scrub import scrub

MONID_URL = "https://api.monid.ai/v1/run"
KEY_VAR = "MONID_API_KEY"
PROVIDER = "sft"
SEARCH = "/free/tiktok/search"
VIDEO = "/free/tiktok/video"
TRANSCRIPT = "/free/tiktok/transcript"
COMMENTS = "/free/tiktok/comments"
MAX_LIMIT = 20
COMMENT_LIMIT = 20
TIMEOUT_SECONDS = 60.0
MAX_ATTEMPTS = 3
RETRY_WAIT_SECONDS = 5.0
USER_AGENT = "nyc-cafe-finder"
EXIT_OK = 0
EXIT_ERROR = 1
EXIT_USAGE = 2
EXIT_LIMIT = 3
RUNS_DIR = ".monid-runs"
REASON_CHARS = 200
RUN_STATES = frozenset(
    {"COMPLETED", "FAILED", "BLOCKED", "RUNNING", "PENDING", "QUEUED", "CANCELLED", "TIMED_OUT"}
)
_DROP_KEYS = frozenset({"thumbnailUrl", "hints"})

HttpPost = Callable[[str, bytes, Mapping[str, str], float], tuple[int, bytes]]


class MonidError(RuntimeError):
    """A Monid call failed; the message names the endpoint and status only."""


class MonidLimitError(MonidError):
    """Monid's rate limit (or a workspace run cap) was hit: stop and resume later."""


class MonidNotFoundError(MonidError):
    """The video is private or deleted (404)."""


class MonidNetworkError(MonidError):
    """No HTTP answer came back (DNS, refused or dropped connection, proxy tunnel)."""


def default_http_post(
    url: str, body: bytes, headers: Mapping[str, str], timeout: float
) -> tuple[int, bytes]:
    """POST ``body`` with urllib; return ``(status, body)``; a timeout raises
    ``TimeoutError``."""
    request = Request(url, data=body, headers=dict(headers), method="POST")
    try:
        with urlopen(request, timeout=timeout) as response:
            return int(response.status), bytes(response.read())
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        exc.close()
        return int(exc.code), bytes(payload)
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            raise TimeoutError("request timed out") from None
        raise MonidNetworkError("Monid request failed: network error") from None
    except TimeoutError:
        raise TimeoutError("request timed out") from None
    except (OSError, http.client.HTTPException):
        raise MonidNetworkError("Monid request failed: network error") from None


def _retryable(status: int) -> bool:
    return status >= 500 or status == 408


class MonidClient:
    """The Monid ``/v1/run`` client (see the module docstring). The key is never shown."""

    def __init__(
        self,
        api_key: str,
        *,
        http_post: HttpPost = default_http_post,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._key = api_key
        self._http_post = http_post
        self._sleep = sleep

    def __repr__(self) -> str:
        return "MonidClient(<key hidden>)"

    __str__ = __repr__

    def run(self, endpoint: str, body: Mapping[str, object]) -> dict[str, Any]:
        """POST one run and return the completed run response."""
        payload = json.dumps(
            {"provider": PROVIDER, "endpoint": endpoint, "input": {"body": dict(body)}}
        ).encode("utf-8")
        headers = {
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        }
        for attempt in range(1, MAX_ATTEMPTS + 1):
            last = attempt == MAX_ATTEMPTS
            try:
                status, data = self._http_post(MONID_URL, payload, headers, TIMEOUT_SECONDS)
            except TimeoutError:
                if last:
                    raise MonidError(f"Monid {endpoint} timed out {MAX_ATTEMPTS} times") from None
                self._sleep(RETRY_WAIT_SECONDS * attempt)
                continue
            if _retryable(status) and not last:
                self._sleep(RETRY_WAIT_SECONDS * attempt)
                continue
            return _check(endpoint, status, data)
        raise MonidError(f"Monid {endpoint} failed")  # pragma: no cover - loop returns

    def search(
        self,
        query: str,
        *,
        limit: int = MAX_LIMIT,
        posted_within: str | None = None,
        sort_by: str | None = None,
    ) -> dict[str, Any]:
        """``/free/tiktok/search``: up to ``limit`` (at most 20) videos for ``query``."""
        if not strip_private_use(query).strip():
            raise ValueError("search query is blank")
        body: dict[str, object] = {"query": query.strip(), "limit": _limit(limit)}
        if posted_within is not None:
            body["postedWithin"] = posted_within
        if sort_by is not None:
            body["sortBy"] = sort_by
        return self.run(SEARCH, body)

    def video(self, video: str) -> dict[str, Any]:
        """``/free/tiktok/video``: one video's details (the item is the run's ``output``)."""
        return self.run(VIDEO, {"video": video})

    def transcript(self, video: str) -> dict[str, Any]:
        """``/free/tiktok/transcript``: ``{videoId, language, text, segments}``."""
        return self.run(TRANSCRIPT, {"video": video})

    def comments(self, video: str, *, limit: int = COMMENT_LIMIT) -> dict[str, Any]:
        """``/free/tiktok/comments``: up to ``limit`` (at most 20) comments."""
        return self.run(COMMENTS, {"video": video, "limit": _limit(limit)})


def _limit(limit: int) -> int:
    if isinstance(limit, bool) or not isinstance(limit, int) or limit < 1:
        raise ValueError("limit must be a positive integer")
    return min(limit, MAX_LIMIT)


def _state_name(state: object) -> str:
    """A run status from ``RUN_STATES``, anything else ``other`` (never provider text)."""
    return state if isinstance(state, str) and state in RUN_STATES else "other"


def _code(value: object) -> str:
    """A provider HTTP status when it is an integer, else ``none``."""
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    return "none"


def _check(endpoint: str, status: int, data: bytes) -> dict[str, Any]:
    if status == 429:
        raise MonidLimitError(f"Monid {endpoint}: rate limit (HTTP 429)")
    if status == 404:
        raise MonidNotFoundError(f"Monid {endpoint}: not found (HTTP 404)")
    if status != 200:
        raise MonidError(f"Monid {endpoint} failed with HTTP status {status}")
    try:
        run = json.loads(data)
    except ValueError:
        raise MonidError(f"Monid {endpoint} returned a body that is not JSON") from None
    if not isinstance(run, dict):
        raise MonidError(f"Monid {endpoint} returned JSON that is not an object")
    provider = run.get("providerResponse")
    inner = provider.get("httpStatus") if isinstance(provider, dict) else None
    state = run.get("status")
    if inner == 429 or state == "BLOCKED":
        raise MonidLimitError(f"Monid {endpoint}: rate limit or run cap ({state})")
    if inner == 404:
        raise MonidNotFoundError(f"Monid {endpoint}: not found (provider HTTP 404)")
    if state != "COMPLETED":
        raise MonidError(
            f"Monid {endpoint}: run status {_state_name(state)}, provider status {_code(inner)}"
        )
    return run


# --- the harvest ---------------------------------------------------------------------------

_VIDEO_ID = re.compile(r"/video/(\d+)")


def video_id(value: str) -> str | None:
    """The numeric id in a TikTok video url (or an id given as is)."""
    text = value.strip()
    if text.isdigit():
        return text
    match = _VIDEO_ID.search(text)
    return match.group(1) if match else None


_PICK_ID = re.compile(r"[0-9]+")  # ASCII only: \d and str.isdigit() take Unicode digits
_PICK_PATH = re.compile(r"(?:/@[^/]+)?/video/([0-9]+)/?")
_PICK_HOSTS = frozenset({"tiktok.com", "www.tiktok.com", "m.tiktok.com"})


def _bare_url(value: str) -> str:
    """An http(s) url without its query string and fragment; "" for anything else."""
    try:
        parts = urlsplit(value.strip())
    except ValueError:
        return ""
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return ""
    return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))


def pick_target(value: str) -> tuple[str, str] | None:
    """``(video id, what to send Monid)`` for a ``--pick`` value; None when it is not a
    video id or a TikTok video url."""
    text = value.strip()
    if _PICK_ID.fullmatch(text):
        return text, text
    url = _bare_url(text)
    if not url or urlsplit(url).netloc.lower() not in _PICK_HOSTS:
        return None
    match = _PICK_PATH.fullmatch(urlsplit(url).path)
    return (match.group(1), url) if match else None


def _item_for(run: Mapping[str, object], vid: str) -> Mapping[str, object] | None:
    return next((i for i in video_items(run) if str(i.get("id") or "").strip() == vid), None)


def _read_object(path: Path) -> dict[str, Any]:
    """The JSON object in ``path``; empty when there is none to read."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _held_video_run(out: Path, vid: str) -> dict[str, Any] | None:
    """A video run for ``vid`` already on disk: its bundle's (so a re-run keeps the same
    caption source), else a stored ``/video`` run, else a stored search trimmed to it.
    Among several stored searches holding ``vid`` the first by file name wins (file
    names are hashes, so this is deterministic but not the newest search)."""
    block = _read_object(out / f"{vid}.json").get("monid")
    held = block.get("video") if isinstance(block, dict) else None
    if isinstance(held, dict) and _item_for(held, vid) is not None:
        return held
    searched: dict[str, Any] | None = None
    for path in sorted((out / RUNS_DIR).glob("*.json")):
        stored = _read_object(path)
        endpoint, run = stored.get("endpoint"), stored.get("run")
        if endpoint not in (SEARCH, VIDEO) or not isinstance(run, dict):
            continue
        item = _item_for(run, vid)
        if item is None:
            continue
        if endpoint == VIDEO:
            return run
        searched = searched or _trim(run, item)
    return searched


def _strip(value: object) -> object:
    if isinstance(value, Mapping):
        return {k: _strip(v) for k, v in value.items() if k not in _DROP_KEYS}
    if isinstance(value, list):
        return [_strip(v) for v in value]
    return value


def clean_run(run: Mapping[str, object]) -> dict[str, Any]:
    """A run as stored: no ``thumbnailUrl`` or ``hints``, through the shared scrubber."""
    cleaned = scrub(_strip(run))
    return cleaned if isinstance(cleaned, dict) else {}


def _write(path: Path, data: object) -> None:
    """Write JSON whole: a temp file, then an atomic rename."""
    tmp = path.with_name(f".{path.name}.part")
    try:
        tmp.write_text(
            json.dumps(data, sort_keys=True, ensure_ascii=False, indent=1) + "\n",
            encoding="utf-8",
        )
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


class _Store:
    """Answered calls under ``<out>/.monid-runs``, so a re-run never repeats one."""

    def __init__(self, out: Path, client: MonidClient) -> None:
        self.dir = out / RUNS_DIR
        self.client = client
        self.requests = 0
        self.reused = 0

    def clear_failures(self) -> int:
        """Remove every stored answered failure (``--retry-failed``); returns how many."""
        cleared = 0
        for path in sorted(self.dir.glob("*.json")) if self.dir.is_dir() else []:
            try:
                stored = json.loads(path.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if isinstance(stored, dict) and stored.get("error"):
                path.unlink()
                cleared += 1
        return cleared

    def call(self, endpoint: str, body: Mapping[str, object]) -> dict[str, Any] | None:
        """The run for ``endpoint`` and ``body`` (None for a 404), stored or fetched."""
        return self._answer(endpoint, body, keep_errors=False)[0]

    def part(
        self, endpoint: str, body: Mapping[str, object]
    ) -> tuple[dict[str, Any] | None, str | None]:
        """Like ``call``, for one video's transcript or comments: a ``MonidError`` other
        than a limit or a 404 is stored and returned as ``(None, reason)``."""
        return self._answer(endpoint, body, keep_errors=True)

    def _answer(
        self, endpoint: str, body: Mapping[str, object], *, keep_errors: bool
    ) -> tuple[dict[str, Any] | None, str | None]:
        key_body = dict(body)
        if "video" in key_body:
            key_body["video"] = video_id(str(key_body["video"])) or key_body["video"]
        name = hashlib.sha256(
            json.dumps([endpoint, key_body], sort_keys=True).encode("utf-8")
        ).hexdigest()[:24]
        path = self.dir / f"{name}.json"
        if path.is_file():
            stored = json.loads(path.read_text(encoding="utf-8"))
            self.reused += 1
            stored = stored if isinstance(stored, dict) else {}
            kept, failed = stored.get("run"), stored.get("error")
            if isinstance(failed, str) and failed:
                return None, failed[:REASON_CHARS]
            return (kept if isinstance(kept, dict) else None), None
        self.requests += 1
        run: dict[str, Any] | None
        error: str | None = None
        try:
            run = clean_run(self.client.run(endpoint, body))
        except (MonidLimitError, MonidNetworkError):
            raise
        except MonidNotFoundError:
            run = None
        except MonidError as exc:
            if not keep_errors:
                raise
            run, error = None, str(exc)[:REASON_CHARS]
        record: dict[str, object] = {"endpoint": endpoint, "body": key_body, "run": run}
        if error is not None:
            record["error"] = error
        self.dir.mkdir(parents=True, exist_ok=True)
        _write(path, record)
        return run, error


def repo_root() -> Path | None:
    """The git checkout holding this package (``.git`` may be a worktree's file)."""
    here = Path(__file__).resolve()
    for folder in here.parents:
        if (folder / ".git").exists():
            return folder
    return None


def inside(path: Path, root: Path) -> bool:
    """Whether ``path`` (resolved: relative, ``..`` and symlinks) is ``root`` or under it."""
    resolved, base = path.resolve(), root.resolve()
    return resolved == base or base in resolved.parents


def _trim(run: Mapping[str, Any], item: Mapping[str, Any]) -> dict[str, Any]:
    """A search run holding only ``item`` (and the query), for one video's bundle."""
    out = dict(run)
    output = run.get("output")
    query = output.get("query") if isinstance(output, Mapping) else None
    out["output"] = {"query": query, "videos": [dict(item)]}
    return out


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        self.print_usage(sys.stderr)
        print(f"error: {message}", file=sys.stderr)
        raise SystemExit(EXIT_USAGE)


def _parser() -> argparse.ArgumentParser:
    p = _Parser(
        prog="python -m pipeline.harvest.monid",
        description="Harvest TikTok search results, transcripts and comments from Monid.",
    )
    p.add_argument("--query", action="append", default=[], help="a search query (repeatable)")
    p.add_argument("--video", action="append", default=[], help="a TikTok video url (repeatable)")
    p.add_argument(
        "--pick",
        action="append",
        default=[],
        help="a video id or url: fetch its transcript and comments only (repeatable)",
    )
    p.add_argument("--out", required=True, type=Path, help="output directory (outside the repo)")
    p.add_argument("--posted-within", help="search window passed to Monid (postedWithin)")
    p.add_argument("--sort-by", help="search order passed to Monid (sortBy)")
    p.add_argument(
        "--retry-failed",
        action="store_true",
        help="fetch stored failed calls again (stored successes and 404s are kept)",
    )
    return p


def _summary(**fields: object) -> None:
    print(json.dumps(fields, sort_keys=True))


def main(
    argv: Sequence[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
    http_post: HttpPost = default_http_post,
    sleep: Callable[[float], None] = time.sleep,
) -> int:
    """Run the harvest; returns the exit code (see the module docstring)."""
    args = _parser().parse_args(argv)
    environ = os.environ if env is None else env
    key = environ.get(KEY_VAR, "").strip()
    if not key:
        print(f"error: set {KEY_VAR} (a Monid API key)", file=sys.stderr)
        return EXIT_USAGE
    queries = [q.strip() for q in args.query if strip_private_use(q).strip()]
    videos: dict[str, str] = {}
    for url in args.video:
        vid = video_id(url)
        if vid is None:
            print(f"error: --video without a video id: {url!r}", file=sys.stderr)
            return EXIT_USAGE
        videos.setdefault(vid, url.strip())
    if args.pick and args.query:
        print("error: --pick never searches; do not give it with --query", file=sys.stderr)
        return EXIT_USAGE
    picks: dict[str, str] = {}  # video id -> what to send /video
    for number, value in enumerate(args.pick, 1):
        target = pick_target(value)
        if target is None:  # the value is not echoed: a pasted url may carry a token
            print(f"error: --pick #{number} is not a TikTok video id or url", file=sys.stderr)
            return EXIT_USAGE
        picks.setdefault(*target)
    if not queries and not videos and not picks:
        print("error: give at least one --query, --video or --pick", file=sys.stderr)
        return EXIT_USAGE
    out: Path = args.out
    root = repo_root()
    if root is not None and inside(out, root):
        print(f"error: --out must be outside the repository ({root})", file=sys.stderr)
        return EXIT_USAGE
    out.mkdir(parents=True, exist_ok=True)
    store = _Store(out, MonidClient(key, http_post=http_post, sleep=sleep))
    if args.retry_failed:
        store.clear_failures()
    written = not_found = fetched_parts = 0
    skipped: list[dict[str, str]] = []
    found: dict[str, tuple[str, dict[str, Any]]] = {}  # video id -> (video body, video run)

    def report(ok: bool, stopped: bool, error: str | None = None) -> None:
        _summary(
            ok=ok,
            queries=len(queries),
            videos=len(found),
            bundles_written=written,
            not_found=not_found,
            requests=store.requests,
            reused=store.reused,
            stopped_on_limit=stopped,
            skipped=skipped,
            error=error,
        )

    try:
        for query in queries:
            body: dict[str, object] = {"query": query, "limit": MAX_LIMIT}
            if args.posted_within:
                body["postedWithin"] = args.posted_within
            if args.sort_by:
                body["sortBy"] = args.sort_by
            run = store.call(SEARCH, body)
            for item in video_items(run or {}):
                vid = str(item.get("id") or "").strip()
                if vid and vid not in found:
                    found[vid] = (str(item.get("url") or vid), _trim(run or {}, item))
        for vid, url in videos.items():
            if vid in found:
                continue
            run = store.call(VIDEO, {"video": url})
            if run is None:
                not_found += 1
                continue
            found[vid] = (url, run)
        for vid, target_url in picks.items():
            if vid in found:
                continue
            run = _held_video_run(out, vid) or store.call(VIDEO, {"video": target_url})
            if run is None:
                not_found += 1
                continue
            item = _item_for(run, vid) or {}
            found[vid] = (_bare_url(str(item.get("url") or "")) or target_url, run)
        for vid, (url, video_run) in found.items():
            parts: dict[str, dict[str, Any] | None] = {}
            calls: tuple[tuple[str, str, dict[str, object]], ...] = (
                ("transcript", TRANSCRIPT, {"video": url}),
                ("comments", COMMENTS, {"video": url, "limit": COMMENT_LIMIT}),
            )
            for part, endpoint, part_body in calls:
                parts[part], reason = store.part(endpoint, part_body)
                if reason is not None:
                    skipped.append({"video_id": vid, "part": part, "reason": reason})
                elif parts[part] is not None:
                    fetched_parts += 1
            transcript, comments = parts["transcript"], parts["comments"]
            bundle = {
                "monid": {
                    "video_id": vid,
                    "video": video_run,
                    "transcript": transcript,
                    "comments": comments,
                }
            }
            _write(out / f"{vid}.json", bundle)
            written += 1
    except MonidLimitError:
        report(False, True, "stopped on the Monid limit; run the same command later to resume")
        return EXIT_LIMIT
    except MonidError as exc:
        report(False, False, str(exc)[:REASON_CHARS])
        return EXIT_ERROR
    if skipped and not fetched_parts:
        report(False, False, "every transcript and comments call failed")
        return EXIT_ERROR
    report(True, False)
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
