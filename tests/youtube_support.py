"""Shared helpers for the task 376 tests (not a test module). Everything is offline.

Interface pinned for ``pipeline.creators.youtube`` (what the spec leaves open):

- ``parse_search_page(html: str) -> list[YouTubeVideo]``; a video has ``video_id``, ``title``,
  ``handle`` (lower case, no '@') and ``channel_name``. ``ParseError`` is an exception class.
- Dates are relative to the ``today`` (a ``date``) given to ``to_observations(videos,
  cafe_names, today)``; the tests read them from ``Observation.posted_at``. No helper name and
  no date field of ``YouTubeVideo`` is pinned.
- ``cafe_names`` has one entry per ``cafes`` row, repeats included (task 375).
- ``source`` is ``youtube_search`` (already known to ``discover``).
- ``http_get(url, headers, timeout) -> (status, body bytes)``, as ``pipeline.harvest.webvtt``;
  ``default_http_get`` is the urllib implementation.
- ``main(argv=None, *, http_get=default_http_get, today=None) -> int``; ``today`` None is the
  current UTC date. A usage error may be a returned 2 or ``SystemExit(2)``.
- The last stdout line is a JSON summary with ``skipped``: a list of objects with ``query`` and
  ``status`` (which contains the HTTP status when there was one).
- The file name of a saved query is not pinned; every saved file is JSON.
"""

from __future__ import annotations

import contextlib
import importlib
import io
import json
from collections.abc import Mapping, Sequence
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

REPO_ROOT = Path(__file__).resolve().parents[1]
PAGE = (REPO_ROOT / "tests" / "fixtures" / "task376" / "results_page_2026-12-29.html").read_text(
    encoding="utf-8"
)
TODAY = date(2026, 12, 29)
Reply = tuple[int, bytes] | BaseException


def youtube() -> Any:
    """The module, imported at test time (it does not exist before task 376)."""
    return importlib.import_module("pipeline.creators.youtube")


def video(
    vid: str,
    title: str = "a video",
    *,
    base_url: str | None = "/@somebody",
    name: str = "Some Body",
    published: str | None = "3w ago",
    snippet: str | None = None,
    path: str | None = None,
) -> dict[str, Any]:
    """One ``videoRenderer`` item in the recorded shape."""
    browse = {"browseId": "UCx"} | ({} if base_url is None else {"canonicalBaseUrl": base_url})
    byline = {"runs": [{"text": name, "navigationEndpoint": {"browseEndpoint": browse}}]}
    item: dict[str, Any] = {
        "videoId": vid,
        "title": {"runs": [{"text": title}]},
        "longBylineText": byline,
        "ownerText": byline,
        "shortBylineText": byline,
        "navigationEndpoint": {
            "commandMetadata": {"webCommandMetadata": {"url": path or f"/watch?v={vid}"}},
            "watchEndpoint": {"videoId": vid},
        },
    }
    if published is not None:
        item["publishedTimeText"] = {"simpleText": published}
    if snippet is not None:
        item["detailedMetadataSnippets"] = [{"snippetText": {"runs": [{"text": snippet}]}}]
    return {"videoRenderer": item}


def data(items: Sequence[Any]) -> dict[str, Any]:
    section = {"itemSectionRenderer": {"contents": list(items)}}
    sections = {"sectionListRenderer": {"contents": [section]}}
    return {"contents": {"twoColumnSearchResultsRenderer": {"primaryContents": sections}}}


def script_page(script: str) -> str:
    return f"<!DOCTYPE html><html><head></head><body><script>{script}</script></body></html>"


def page(*items: Any) -> str:
    """A results page; '<' is escaped inside the JSON, as YouTube does."""
    text = json.dumps(data(items), ensure_ascii=False).replace("<", "\\u003c")
    return script_page(f"var ytInitialData = {text};")


def observe(html: str, cafe_names: Sequence[str] = (), today: date = TODAY) -> list[Any]:
    module = youtube()
    return list(module.to_observations(module.parse_search_page(html), list(cafe_names), today))


class FakeGet:
    """Answers by query (or with ``default``) and records every request."""

    def __init__(
        self, answers: Mapping[str, Reply] | None = None, default: Reply | None = None
    ) -> None:
        self.answers = dict(answers or {})
        self.default = default
        self.calls: list[tuple[str, dict[str, str], float]] = []

    def __call__(self, url: str, headers: Mapping[str, str], timeout: float) -> tuple[int, bytes]:
        self.calls.append((url, dict(headers), timeout))
        reply = self.answers.get(self.query(-1), self.default)
        assert reply is not None, f"unexpected request {url}"
        if isinstance(reply, BaseException):
            raise reply
        return reply

    def query(self, index: int) -> str:
        return parse_qs(urlsplit(self.calls[index][0]).query)["search_query"][0]

    @property
    def queries(self) -> list[str]:
        return [self.query(i) for i in range(len(self.calls))]


def ok(html: str) -> tuple[int, bytes]:
    return 200, html.encode("utf-8")


def write_cafes(folder: Path, names: Sequence[str] = ("Devocion", "Partners")) -> Path:
    path = folder / "cafes.json"
    path.write_text(json.dumps([{"name": n} for n in names]), encoding="utf-8")
    return path


def run(
    fake: FakeGet, cafes: Path, out: Path, *queries: str, today: date = TODAY
) -> tuple[int, dict[str, Any], str]:
    """``main`` in process: ``(exit code, summary, stderr)``."""
    main = youtube().main
    argv = [a for q in queries for a in ("--query", q)]
    argv += ["--cafes", str(cafes), "--out", str(out)]
    stdout, stderr = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        try:
            code = main(argv, http_get=fake, today=today)
        except SystemExit as exc:
            code = exc.code if isinstance(exc.code, int) else 1
    lines = stdout.getvalue().strip().split("\n")
    try:
        summary = json.loads(lines[-1])
    except ValueError:
        summary = {}
    return int(code), summary, stderr.getvalue()


def lines(out: Path) -> list[dict[str, Any]]:
    text = (out / "observations.jsonl").read_text(encoding="utf-8")
    return [json.loads(line) for line in text.split("\n") if line.strip()]


def files(root: Path) -> dict[str, bytes]:
    return {str(p.relative_to(root)): p.read_bytes() for p in root.rglob("*") if p.is_file()}
