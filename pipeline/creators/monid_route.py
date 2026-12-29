"""The Monid route: candidates from stored searches, and one search per creator handle.

``python -m pipeline.creators.monid_route handle --handle H [--handle H ...] --out DIR
[--max-videos 5]`` runs one ``/free/tiktok/search`` per handle (the query is the handle in
lower case without '@'), keeps the videos whose ``author.handle`` is that handle and writes
``<out>/picks-<handle>.json`` with the newest ids, for ``pipeline.harvest.monid --pick``.
Searches are stored under ``<out>/.monid-runs/`` in the harvest's format, so a re-run makes
no call for a handle already searched.

``... observations --runs DIR --cafes <json> --out <file.jsonl>`` turns every stored search
into the JSONL that ``pipeline.creators.discover --observations`` reads. It reads files only.

The client and the stored runs are ``pipeline.harvest.monid``'s; there is no HTTP code here.
``--out`` must be outside the git checkout. Exit codes: 0 ok, 1 a Monid or network error or
unreadable input, 2 usage, 3 stopped on the Monid limit.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from collections.abc import Callable, Iterable, Mapping, Sequence
from datetime import datetime
from pathlib import Path

from pipeline.creators.candidates import Observation, normalize_handle
from pipeline.creators.documents_route import parse_posted_at
from pipeline.creators.score import search_names, search_signals
from pipeline.harvest.monid import (
    EXIT_ERROR,
    EXIT_LIMIT,
    EXIT_OK,
    EXIT_USAGE,
    KEY_VAR,
    MAX_LIMIT,
    REASON_CHARS,
    RUNS_DIR,
    SEARCH,
    HttpPost,
    MonidClient,
    MonidError,
    MonidLimitError,
    default_http_post,
    inside,
    repo_root,
)
from pipeline.harvest.monid import _Store as RunStore
from pipeline.harvest.monid import _write as write_json
from pipeline.harvest.monid_tiktok import video_items

SOURCE = "monid_search"
PLATFORM = "tiktok"
MAX_VIDEOS = 5
_HANDLE = re.compile(r"@?([A-Za-z0-9._]+)")  # an explicit ASCII class: no lookalikes
_VIDEO_ID = re.compile(r"[0-9]+")


def _text(value: object) -> str:
    return value if isinstance(value, str) else ""


def _author(item: Mapping[str, object]) -> Mapping[str, object]:
    author = item.get("author")
    return author if isinstance(author, Mapping) else {}


def _video_id(item: Mapping[str, object]) -> str:
    return str(item.get("id") or "").strip()


def _posted_at(item: Mapping[str, object]) -> datetime | None:
    """The item's ``postedAt``; None when it is missing or unreadable."""
    try:
        return parse_posted_at(item.get("postedAt"))
    except ValueError:
        return None


# --- observations --------------------------------------------------------------------------


def _search_items(folder: Path) -> Iterable[Mapping[str, object]]:
    """Every video item of the stored searches, in file name order.

    ``folder`` is an ``--out`` directory or its ``.monid-runs``. Files that are not a
    readable stored search are skipped.
    """
    runs = folder / RUNS_DIR if (folder / RUNS_DIR).is_dir() else folder
    if not runs.is_dir():
        raise FileNotFoundError(f"no such runs directory: {folder}")
    for path in sorted(runs.glob("*.json")):
        try:
            stored = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(stored, dict) or stored.get("endpoint") != SEARCH:
            continue
        run = stored.get("run")
        if isinstance(run, dict):
            yield from video_items(run)


def observations_from_runs(folder: Path, cafe_names: Iterable[str]) -> list[Observation]:
    """One observation per video (by id) with an author, over every stored search.

    ``cafe_names`` holds one entry per ``cafes`` row (see ``score.search_names``).
    """
    names = search_names(cafe_names)
    found: dict[str, Observation] = {}
    for item in _search_items(Path(folder)):
        author = _author(item)
        handle = normalize_handle(_text(author.get("handle")))
        vid = _video_id(item)
        key = vid or _text(item.get("url"))
        if not handle or not key or key in found:
            continue
        text = _text(item.get("text"))
        names_cafe, nyc_signal = search_signals(text, names)
        found[key] = Observation(
            platform=PLATFORM,
            handle=handle,
            display_name=_text(author.get("displayName")) or None,
            url=_text(item.get("url")) or f"https://www.tiktok.com/@{handle}/video/{vid}",
            text=text,
            posted_at=_posted_at(item),
            names_cafe=names_cafe,
            nyc_signal=nyc_signal,
            source=SOURCE,
        )
    return list(found.values())


def _line(seen: Observation) -> str:
    return json.dumps(
        {
            "platform": seen.platform,
            "handle": seen.handle,
            "display_name": seen.display_name,
            "url": seen.url,
            "text": seen.text,
            "posted_at": seen.posted_at.isoformat() if seen.posted_at else None,
            "source": seen.source,
        }
    )


def _observations(args: argparse.Namespace) -> int:
    try:
        cafes = json.loads(args.cafes.read_text(encoding="utf-8"))
        found = observations_from_runs(args.runs, [c["name"] for c in cafes if c["name"]])
        args.out.parent.mkdir(parents=True, exist_ok=True)
        tmp = args.out.with_name(f".{args.out.name}.part")
        try:
            tmp.write_text("".join(_line(o) + "\n" for o in found), encoding="utf-8")
            os.replace(tmp, args.out)
        finally:
            tmp.unlink(missing_ok=True)
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"error: {type(error).__name__}: {error}", file=sys.stderr)
        return EXIT_ERROR
    print(json.dumps({"observations": len(found)}))
    return EXIT_OK


# --- handle search -------------------------------------------------------------------------


def own_videos(run: Mapping[str, object], handle: str) -> list[str]:
    """Ids of the videos in ``run`` posted by ``handle``, newest first, undated last."""
    dated: dict[str, datetime | None] = {}
    for item in video_items(run):
        author = _text(_author(item).get("handle"))
        vid = _video_id(item)
        if author.isascii() and normalize_handle(author) == handle and _VIDEO_ID.fullmatch(vid):
            dated.setdefault(vid, _posted_at(item))
    return sorted(dated, key=lambda v: -d.timestamp() if (d := dated[v]) else float("inf"))


def _handles(
    args: argparse.Namespace,
    env: Mapping[str, str],
    http_post: HttpPost,
    sleep: Callable[[float], None],
) -> int:
    key = env.get(KEY_VAR, "").strip()
    if not key:
        print(f"error: set {KEY_VAR} (a Monid API key)", file=sys.stderr)
        return EXIT_USAGE
    picks: dict[str, int] = {}
    store: RunStore | None = None

    def report(code: int, error: str | None = None) -> int:
        summary = {
            "ok": code == EXIT_OK,
            "handles": len(args.handle),
            "picks": picks,
            "requests": store.requests if store else 0,
            "reused": store.reused if store else 0,
            "stopped_on_limit": code == EXIT_LIMIT,
            "error": error,
        }
        print(json.dumps(summary, sort_keys=True))
        return code

    try:
        args.out.mkdir(parents=True, exist_ok=True)
        store = RunStore(args.out, MonidClient(key, http_post=http_post, sleep=sleep))
        for handle in dict.fromkeys(args.handle):
            run = store.call(SEARCH, {"query": handle, "limit": MAX_LIMIT}) or {}
            own = own_videos(run, handle)
            ids = own[: args.max_videos]
            counts = {"results": len(video_items(run)), "own_videos": len(own)}
            write_json(
                args.out / f"picks-{handle}.json",
                {"handle": handle, "ids": ids, "counts": counts},
            )
            picks[handle] = len(ids)
    except MonidLimitError:
        return report(
            EXIT_LIMIT, "stopped on the Monid limit; run the same command later to resume"
        )
    except MonidError as exc:
        return report(EXIT_ERROR, str(exc)[:REASON_CHARS])
    except (OSError, ValueError) as error:
        return report(EXIT_ERROR, f"{type(error).__name__}: {error}"[:REASON_CHARS])
    return report(EXIT_OK)


# --- command line --------------------------------------------------------------------------


def _handle_arg(value: str) -> str:
    match = _HANDLE.fullmatch(value)
    if match is None:
        raise argparse.ArgumentTypeError("a handle may hold only A-Z, a-z, 0-9, '.' and '_'")
    return match.group(1).lower()


def _positive(value: str) -> int:
    try:
        number = int(value)
    except ValueError:
        number = 0
    if number < 1:
        raise argparse.ArgumentTypeError("must be a whole number of at least 1")
    return number


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="python -m pipeline.creators.monid_route",
        description="Find creators and their own videos with Monid's free TikTok search.",
    )
    sub = p.add_subparsers(dest="command", required=True)
    handle = sub.add_parser("handle", help="search each handle and pick its newest videos")
    handle.add_argument(
        "--handle", action="append", required=True, type=_handle_arg, help="repeatable"
    )
    handle.add_argument("--max-videos", type=_positive, default=MAX_VIDEOS)
    obs = sub.add_parser("observations", help="write observations from stored searches")
    obs.add_argument("--runs", required=True, type=Path, help="a harvest or handle --out")
    obs.add_argument("--cafes", required=True, type=Path, help="JSON array of {name}, one per row")
    for command in (handle, obs):
        command.add_argument("--out", required=True, type=Path, help="outside the repo")
    return p


def main(
    argv: Sequence[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
    http_post: HttpPost = default_http_post,
    sleep: Callable[[float], None] = time.sleep,
) -> int:
    """Run one subcommand; returns the exit code (see the module docstring)."""
    args = _parser().parse_args(argv)
    root = repo_root()
    if root is not None and inside(args.out, root):
        print(f"error: --out must be outside the repository ({root})", file=sys.stderr)
        return EXIT_USAGE
    if args.command == "observations":
        return _observations(args)
    environ = os.environ if env is None else env
    return _handles(args, environ, http_post, sleep)


if __name__ == "__main__":
    sys.exit(main())
