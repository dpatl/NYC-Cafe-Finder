"""Shared helpers for the task 375 tests (not a test module). Everything is offline.

Interface pinned for ``pipeline.creators.monid_route`` (what the spec leaves open):

- ``observations_from_runs(dir, cafe_names) -> list[Observation]``. ``dir`` is either the
  ``--out`` directory of a harvest or handle run or its ``.monid-runs`` directory: a wrong
  guess must not silently give zero observations. ``cafe_names`` has one entry per ``cafes``
  row, repeats included, so a name given 3 or more times is a chain.
- ``main(argv, *, env=None, http_post=default_http_post, sleep=time.sleep) -> int``, as
  ``pipeline.harvest.monid.main``. A usage error may be a returned 2 or ``SystemExit(2)``.
- ``picks-<handle>.json`` is ``{"ids": [...], "counts": {"results", "own_videos"}, ...}``;
  ``ids`` are strings. More keys are allowed.
- The ``handle`` command prints one JSON summary line with at least ``requests`` and
  ``stopped_on_limit``, as the harvest does.
"""

from __future__ import annotations

import contextlib
import importlib
import io
import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from tests.monid_support import API_KEY, FakeMonid, Override, envelope, no_sleep

SEARCH = "/free/tiktok/search"
RUNS_DIR = ".monid-runs"
EXIT_USAGE = 2
EXIT_LIMIT = 3
LIVE_NAMES: dict[str, Any] = json.loads(
    (
        Path(__file__).resolve().parent / "fixtures" / "task375" / "live_cafe_names_2026-12-29.json"
    ).read_text(encoding="utf-8")
)
CHAINS: dict[str, int] = LIVE_NAMES["chains"]
TWO_ROWS: dict[str, int] = LIVE_NAMES["two_rows"]
SPEC_WORDS: list[str] = LIVE_NAMES["ordinary_words_named_in_spec"]
LIVE_WORDS: list[str] = LIVE_NAMES["ordinary_words_live"]
COINED: list[str] = LIVE_NAMES["coined_single_words"]


def cafe_rows() -> list[str]:
    """One name per sampled ``cafes`` row, so chains repeat as often as they do live."""
    names = [n for table in (CHAINS, TWO_ROWS) for n, rows in table.items() for _ in range(rows)]
    return [*names, *SPEC_WORDS, *LIVE_WORDS, *COINED]


def route() -> Any:
    return importlib.import_module("pipeline.creators.monid_route")


def video(
    vid: str,
    handle: str,
    text: str = "a video",
    posted_at: object = "2026-12-01T10:00:00.000Z",
) -> dict[str, Any]:
    """A search item in the recorded shape."""
    return {
        "id": vid,
        "url": f"https://www.tiktok.com/@{handle}/video/{vid}",
        "author": {"handle": handle, "displayName": f"Name of {handle}"},
        "text": text,
        "likes": 5,
        "comments": 1,
        "shares": 0,
        "views": 100,
        "durationSeconds": 20,
        "postedAt": posted_at,
        "thumbnailUrl": "https://example.invalid/thumb.jpg",
    }


def search_reply(query: str, videos: Sequence[Any]) -> dict[str, Any]:
    return envelope(SEARCH, f"01SEARCH{len(query)}", {"query": query, "videos": list(videos)})


def store_run(
    runs: Path, name: str, query: str, videos: Sequence[Any], endpoint: str = SEARCH
) -> None:
    """One stored run, in the format ``pipeline.harvest.monid`` keeps."""
    runs.mkdir(parents=True, exist_ok=True)
    record = {
        "endpoint": endpoint,
        "body": {"query": query, "limit": 20},
        "run": {**search_reply(query, videos), "endpoint": endpoint},
    }
    (runs / f"{name}.json").write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")


def searches(answers: Mapping[str, Sequence[Any]]) -> Override:
    """A ``FakeMonid`` override answering each search query from ``answers``."""

    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if endpoint != SEARCH:
            return None
        query = str(body["query"])
        return 200, search_reply(query, answers[query.lower()])

    return override


def run_route(
    fake: FakeMonid, *args: str | Path, env: Mapping[str, str] | None = None
) -> tuple[int, str, str]:
    """``monid_route.main`` in process: ``(exit code, stdout, stderr)``."""
    main = route().main
    stdout, stderr = io.StringIO(), io.StringIO()
    _, sleep = no_sleep()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        try:
            code = main(
                [str(a) for a in args],
                env={"MONID_API_KEY": API_KEY} if env is None else dict(env),
                http_post=fake,
                sleep=sleep,
            )
        except SystemExit as exc:
            code = exc.code if isinstance(exc.code, int) else 1
    return int(code), stdout.getvalue(), stderr.getvalue()


def picks(out: Path, handle: str) -> dict[str, Any]:
    data = json.loads((out / f"picks-{handle}.json").read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def files(root: Path) -> dict[str, bytes]:
    """Every file under ``root`` by relative path."""
    found = root.rglob("*") if root.is_dir() else []
    return {str(p.relative_to(root)): p.read_bytes() for p in found if p.is_file()}
