"""The YouTube search route: observations from the public results page (no API key).

``python -m pipeline.creators.youtube --query Q [--query Q ...] --cafes <json> --out DIR``
Stopped by the owner on 2026-12-30 (YouTube's robots.txt disallows ``/results``): the CLI
makes no request and exits 2 if any query is not already saved, and ``default_http_get``
refuses. It still rebuilds observations from saved searches. Before the stop, it
GETs one results page per query, saves the parsed videos as ``<out>/search-<hash>.json``
(never the page, never a video) and writes ``<out>/observations.jsonl`` from every saved
search, for ``pipeline.creators.discover --observations``. A saved query is not searched
again, and its relative dates stay relative to the day it was searched.

A query that fails (network error, non-200, no ``ytInitialData``) is listed in ``skipped``
in the summary on the last stdout line and is tried again next run. ``--out`` must be
outside the git checkout. Exit codes: 0 ok, 1 unreadable input, a write error or every
query failed, 2 usage.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from urllib.parse import unquote, urlencode

from pipeline.creators.candidates import Observation, normalize_handle
from pipeline.creators.discover import _inside, _repo_root
from pipeline.creators.score import search_names, search_signals

SOURCE = "youtube_search"
PLATFORM = "youtube"
SEARCH_URL = "https://www.youtube.com/results"
TIMEOUT_SECONDS = 20
# English, so that ``publishedTimeText`` is readable.
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; nyc-cafe-finder)",
    "Accept-Language": "en-US,en;q=0.9",
}
EXIT_ERROR = 1
EXIT_USAGE = 2

HttpGet = Callable[[str, Mapping[str, str], float], tuple[int, bytes]]

_INITIAL_DATA = re.compile(r"""ytInitialData(?:["']\])?\s*=\s*""")
_AD_KEYS = frozenset(
    {"adSlotRenderer", "searchPyvRenderer", "promotedVideoRenderer", "inFeedAdLayoutRenderer"}
)
_BYLINES = ("ownerText", "longBylineText", "shortBylineText")
# Long ("3 weeks ago") and short ("3w ago") forms; "mo" is months, "m" minutes.
_AGE = re.compile(
    r"(?:(?:streamed|premiered)\s+)?([0-9]+)\s*"
    r"(seconds?|minutes?|hours?|days?|weeks?|months?|years?|mo|[smhdwy])\s+ago",
    re.IGNORECASE,
)
_UNIT_DAYS = {"s": 0, "m": 0, "h": 0, "d": 1, "w": 7, "mo": 30, "y": 365}


class ParseError(ValueError):
    """The page holds no readable ``ytInitialData``."""


@dataclass(frozen=True, kw_only=True)
class YouTubeVideo:
    """One search result; ``published`` is the page's relative text, as shown."""

    video_id: str
    title: str
    handle: str
    channel_name: str
    published: str | None
    snippet: str


# --- the page ------------------------------------------------------------------------------


class SearchStoppedError(RuntimeError):
    """YouTube search is stopped: no request to the results page is made."""


STOPPED_REASON = (
    "YouTube search is stopped by the owner (2026-12-30): YouTube's robots.txt disallows "
    "/results. Saved searches are still read; no new query is searched."
)


def default_http_get(url: str, headers: Mapping[str, str], timeout: float) -> tuple[int, bytes]:
    """Refuses: the owner stopped YouTube search on 2026-12-30 (robots.txt disallows it)."""
    raise SearchStoppedError(STOPPED_REASON)


def fetch_search(query: str, http_get: HttpGet = default_http_get) -> tuple[int, str]:
    """``(status, page)`` of one results request."""
    url = f"{SEARCH_URL}?{urlencode({'search_query': query})}"
    status, body = http_get(url, HEADERS, TIMEOUT_SECONDS)
    return status, body.decode("utf-8", errors="replace")


def _initial_data(html: str) -> dict[str, object]:
    decoder = json.JSONDecoder()
    for match in _INITIAL_DATA.finditer(html):
        try:
            found, _ = decoder.raw_decode(html, match.end())
        except (ValueError, RecursionError):
            continue
        if isinstance(found, dict):
            return found
    raise ParseError("no ytInitialData")


def _renderers(data: object) -> Iterator[Mapping[str, object]]:
    """Every ``videoRenderer`` outside an ad, in page order."""
    stack = [data]
    while stack:
        node = stack.pop()
        if isinstance(node, list):
            stack.extend(reversed(node))
        elif isinstance(node, dict):
            renderer = node.get("videoRenderer")
            if isinstance(renderer, dict):
                yield renderer
            stack.extend(
                value
                for key, value in reversed(node.items())
                if key not in _AD_KEYS and key != "videoRenderer"
            )


def _get(node: object, *keys: str) -> object:
    for key in keys:
        node = node.get(key) if isinstance(node, dict) else None
    return node


def _runs(node: object) -> list[object]:
    runs = _get(node, "runs")
    return runs if isinstance(runs, list) else []


def _text(node: object) -> str:
    """The string of a ``{"simpleText": ...}`` or ``{"runs": [{"text": ...}]}`` node."""
    simple = _get(node, "simpleText")
    if isinstance(simple, str):
        return simple
    return "".join(t for run in _runs(node) if isinstance(t := _get(run, "text"), str))


def _channel(renderer: Mapping[str, object]) -> tuple[str, str] | None:
    """``(handle, channel name)`` from the first byline that links to an '/@handle'."""
    for byline in _BYLINES:
        for run in _runs(renderer.get(byline)):
            url = _get(run, "navigationEndpoint", "browseEndpoint", "canonicalBaseUrl")
            if isinstance(url, str) and url.startswith("/@"):
                handle = normalize_handle(unquote(url[2:].split("/")[0]))
                if handle:
                    return handle, _text({"runs": [run]})
    return None


def _snippet(renderer: Mapping[str, object]) -> str:
    snippets = renderer.get("detailedMetadataSnippets")
    if isinstance(snippets, list) and snippets:
        return "\n".join(_text(_get(s, "snippetText")) for s in snippets)
    return _text(renderer.get("descriptionSnippet"))


def parse_search_page(html: str) -> list[YouTubeVideo]:
    """The videos (plain or Short) of a results page whose channel has a handle."""
    out: list[YouTubeVideo] = []
    for renderer in _renderers(_initial_data(html)):
        video_id = renderer.get("videoId")
        channel = _channel(renderer)
        if not isinstance(video_id, str) or not video_id or channel is None:
            continue
        out.append(
            YouTubeVideo(
                video_id=video_id,
                title=_text(renderer.get("title")),
                handle=channel[0],
                channel_name=channel[1],
                published=_text(renderer.get("publishedTimeText")) or None,
                snippet=_snippet(renderer),
            )
        )
    return out


# --- observations --------------------------------------------------------------------------


def _posted_at(published: str | None, today: date) -> datetime | None:
    """Approximate date (midnight UTC) of a relative text; None when it cannot be read."""
    match = _AGE.fullmatch((published or "").strip())
    if match is None:
        return None
    unit = match.group(2).lower()
    unit = "mo" if unit.startswith("mo") else unit[0]
    try:
        day = today - timedelta(days=int(match.group(1)) * _UNIT_DAYS[unit])
    except (ValueError, OverflowError):
        return None
    return datetime(day.year, day.month, day.day, tzinfo=UTC)


def to_observations(
    videos: Iterable[YouTubeVideo], cafe_names: Iterable[str], today: date
) -> list[Observation]:
    """One observation per video; dates are relative to ``today``, the day of the search.

    ``cafe_names`` holds one entry per ``cafes`` row (see ``score.search_names``).
    """
    names = search_names(cafe_names)
    out: list[Observation] = []
    for video in videos:
        text = f"{video.title}\n{video.snippet}".strip()
        names_cafe, nyc_signal = search_signals(text, names)
        out.append(
            Observation(
                platform=PLATFORM,
                handle=video.handle,
                display_name=video.channel_name or None,
                url=f"https://www.youtube.com/watch?v={video.video_id}",
                text=text,
                posted_at=_posted_at(video.published, today),
                names_cafe=names_cafe,
                nyc_signal=nyc_signal,
                source=SOURCE,
            )
        )
    return out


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


# --- saved searches ------------------------------------------------------------------------


def _saved_path(out: Path, query: str) -> Path:
    digest = hashlib.sha256(query.encode("utf-8", errors="surrogatepass")).hexdigest()
    return out / f"search-{digest[:32]}.json"


def _load(path: Path) -> tuple[date, list[YouTubeVideo]] | None:
    """A saved search, or None when it is missing or damaged (it is then searched again)."""
    try:
        stored = json.loads(path.read_text(encoding="utf-8"))
        searched = date.fromisoformat(stored["searched"])
        return searched, [YouTubeVideo(**video) for video in stored["videos"]]
    except (OSError, ValueError, KeyError, TypeError):
        return None


def _write(path: Path, content: str) -> None:
    """Write whole: a temp file, then an atomic rename."""
    tmp = path.with_name(f".{path.name}.part")
    try:
        tmp.write_text(content, encoding="utf-8")
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def _search(query: str, path: Path, http_get: HttpGet, today: date) -> str | None:
    """Search and save one query; returns why it was skipped, or None."""
    try:
        status, html = fetch_search(query, http_get)
    except Exception as error:  # any failed request skips only its own query
        return type(error).__name__
    if status != 200:
        return str(status)
    try:
        videos = parse_search_page(html)
    except ParseError as error:
        return f"200: {error}"
    stored = {"query": query, "searched": today.isoformat(), "videos": [asdict(v) for v in videos]}
    _write(path, json.dumps(stored, indent=1) + "\n")
    return None


def _write_observations(out: Path, cafe_names: Sequence[str]) -> int:
    """One line per video over every saved search, the earliest sighting first."""
    saved = [s for path in sorted(out.glob("search-*.json")) if (s := _load(path))]
    found: dict[str, Observation] = {}
    for searched, videos in sorted(saved, key=lambda s: s[0]):
        for seen in to_observations(videos, cafe_names, searched):
            found.setdefault(seen.url, seen)
    _write(out / "observations.jsonl", "".join(_line(o) + "\n" for o in found.values()))
    return len(found)


# --- command line --------------------------------------------------------------------------


def _query_arg(value: str) -> str:
    if not value.strip():
        raise argparse.ArgumentTypeError("a query must not be blank")
    return value


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="python -m pipeline.creators.youtube",
        description="Find creator candidates on the public YouTube results page.",
    )
    p.add_argument("--query", action="append", required=True, type=_query_arg, help="repeatable")
    p.add_argument(
        "--cafes", required=True, type=Path, help="JSON array of {name}, one per cafes row"
    )
    p.add_argument("--out", required=True, type=Path, help="output directory (outside the repo)")
    return p


def main(
    argv: Sequence[str] | None = None,
    *,
    http_get: HttpGet = default_http_get,
    today: date | None = None,
) -> int:
    """Search the queries not yet saved; returns the exit code (see the module docstring)."""
    args = _parser().parse_args(argv)
    out: Path = args.out
    root = _repo_root()
    if root is not None and _inside(out, root):
        print(f"error: --out must be outside the repository ({root})", file=sys.stderr)
        return EXIT_USAGE
    day = today or datetime.now(UTC).date()
    queries = list(dict.fromkeys(args.query))
    skipped: list[dict[str, str]] = []
    requests = 0
    try:
        cafes = json.loads(args.cafes.read_text(encoding="utf-8"))
        names = [c["name"] for c in cafes if c["name"]]
        unsaved = [q for q in queries if _load(_saved_path(out, q)) is None]
        if unsaved and http_get is default_http_get:
            print(f"error: {STOPPED_REASON}", file=sys.stderr)
            return EXIT_USAGE
        out.mkdir(parents=True, exist_ok=True)
        for query in queries:
            path = _saved_path(out, query)
            if _load(path) is not None:
                continue
            requests += 1
            status = _search(query, path, http_get, day)
            if status is not None:
                skipped.append({"query": query, "status": status})
        observations = _write_observations(out, names)
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"error: {type(error).__name__}: {error}", file=sys.stderr)
        return EXIT_ERROR
    summary = {"requests": requests, "observations": observations, "skipped": skipped}
    print(json.dumps(summary))
    return EXIT_ERROR if len(skipped) == len(queries) else 0


if __name__ == "__main__":
    sys.exit(main())
