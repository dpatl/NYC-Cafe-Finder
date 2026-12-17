"""Shared helpers for the task 78 provenance tests.

Not a test module (no ``test_`` prefix). Everything is offline: raw responses are the
invented ``tests/fixtures/firecrawl`` files, ``pipeline.harvest.prepare`` runs in
process on pytest tmp dirs, and SQL is only read as text here (the ``postgres`` tests
execute it).
"""

from __future__ import annotations

import json
import re
import socket
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import pytest

from tests.harvest_support import load_json, load_text

CREATORS: list[dict[str, Any]] = [
    {"id": 11, "tiktok_handle": "wheretoworknyc", "instagram_handle": None},
    {"id": 1, "tiktok_handle": None, "instagram_handle": "newyorkespresso"},
]

TIKTOK_FEED_IDS = ("7712591503838776589", "7713000000000000001")
TIKTOK_VIDEO_ID = "7714000000000000048"
INSTAGRAM_CODES = ("DAbC1x2YzQ9", "DAbC9z8YxW7")
REDDIT_POST_ID = "1q2w3e4"
PLACE_ID = "ChIJinventedPlaceId0001"
BLOG_URL = "https://ny.eater.com/maps/best-cafes-work-manhattan"
BLOG_SCRAPE_ID = "fc-scrape-0b1c2d3e-task78"
# The TTS sticker lines of tiktok_video_captions.json (content_model.standard_biz...).
TTS_LINES = (
    "This Greenpoint spot has outlets along the back wall.",
    "Wifi is fast and nobody rushes you.",
)
# The signed caption link markers of tiktok_video_captions.json; never stored.
SIGNED_MARKERS = ("x-signature", "x-expires", "SIGINVENTED", "v16-webapp")

# The columns of a harvest_requests record as prepare writes it to harvest_requests.json.
REQUEST_FIELDS = frozenset(
    {
        "request_key",
        "provider",
        "capability",
        "query_or_params",
        "external_request_id",
        "fetched_at",
        "credits",
        "factory_task_id",
        "factory_run_id",
    }
)
PROVIDERS = frozenset(
    {
        "firecrawl",
        "scrapecreators",
        "reddit_json",
        "blog_fetch",
        "overpass",
        "overture",
        "places",
        "dohmh",
        # Task 182: the Monid TikTok harvest path.
        "monid",
    }
)


def block_network(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def blog_page() -> dict[str, Any]:
    """A raw ``firecrawl_scrape`` result (markdown plus metadata, with its scrape id)."""
    return {
        "markdown": load_text("blog_eater.md"),
        "metadata": {
            "sourceURL": BLOG_URL,
            "title": "The Best Cafes to Work From in Manhattan",
            "publishedTime": "2026-10-01T12:00:00Z",
            "scrapeId": BLOG_SCRAPE_ID,
        },
    }


def reviews_page() -> dict[str, Any]:
    return {
        "cafe_id": 4101,
        "place": load_json("maps_place.json"),
        "reviews": load_json("maps_reviews.json"),
    }


def raw_page(kind: str) -> dict[str, Any]:
    """One raw response for ``kind`` (``tiktok_video`` is a ``tiktok/video`` response)."""
    if kind == "tiktok":
        page: dict[str, Any] = load_json("tiktok_user_videos.json")
    elif kind == "tiktok_video":
        page = load_json("tiktok_video_captions.json")
    elif kind == "instagram":
        page = load_json("instagram_user_reels.json")
    elif kind == "reddit":
        page = load_json("reddit_post_comments.json")
    elif kind == "blog":
        page = blog_page()
    elif kind == "reviews":
        page = reviews_page()
    else:
        raise AssertionError(kind)
    return page


def run_prepare(
    tmp_path: Path,
    kind: str,
    pages: list[Mapping[str, Any]],
    *extra: str,
) -> tuple[int, Path]:
    """Run ``pipeline.harvest.prepare`` in process; returns ``(exit code, out dir)``."""
    from pipeline.harvest import prepare

    raw = tmp_path / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    for i, page in enumerate(pages, start=1):
        (raw / f"{i:03d}.json").write_text(json.dumps(page), encoding="utf-8")
    creators = tmp_path / "creators.json"
    creators.write_text(json.dumps(CREATORS), encoding="utf-8")
    cafes = tmp_path / "cafes.json"
    cafes.write_text("null", encoding="utf-8")
    out = tmp_path / "out"
    cli_kind = "tiktok" if kind == "tiktok_video" else kind
    argv = [
        "--kind",
        cli_kind,
        "--raw",
        str(raw),
        "--creators",
        str(creators),
        "--cafes",
        str(cafes),
        "--out",
        str(out),
        *extra,
    ]
    return prepare.main(argv), out


def requests_file(out: Path) -> list[dict[str, Any]]:
    path = out / "harvest_requests.json"
    assert path.is_file(), "prepare wrote no harvest_requests.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    assert isinstance(data, list), "harvest_requests.json must be a JSON array"
    assert all(isinstance(r, dict) for r in data)
    return data


def sql_text(out: Path) -> str:
    return "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("[0-9]*.sql")))


def all_out_text(out: Path) -> str:
    return "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.iterdir()) if p.is_file())


_JSONB = re.compile(r"(E?)'((?:[^']|'')*)'::jsonb")


def jsonb_literals(sql: str) -> list[Any]:
    """Every ``'...'::jsonb`` literal in ``sql``, decoded."""
    found: list[Any] = []
    for m in _JSONB.finditer(sql):
        text = m.group(2).replace("''", "'")
        if m.group(1):
            text = text.replace("\\\\", "\\")
        try:
            found.append(json.loads(text))
        except ValueError:
            continue
    return found


def raw_metas(sql: str) -> list[dict[str, Any]]:
    """The documents' ``raw_meta`` objects in rendered documents SQL (they name a platform
    or a post id)."""
    return [
        v
        for v in jsonb_literals(sql)
        if isinstance(v, dict) and ({"platform", "aweme_id"} & set(v) or "comments_kept" in v)
    ]


def query_values(record: Mapping[str, Any]) -> set[str]:
    """Every scalar in a record's ``query_or_params``, as text (nested values included)."""
    values: set[str] = set()

    def walk(value: Any) -> None:
        if isinstance(value, Mapping):
            for v in value.values():
                walk(v)
        elif isinstance(value, list | tuple):
            for v in value:
                walk(v)
        elif value is not None:
            values.add(str(value))

    walk(record.get("query_or_params"))
    return values
