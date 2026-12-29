"""Shared helpers for the task 374 tests (not a test module).

Assumed public interface (from the spec; names the spec leaves open are pinned here and
listed in the task 374 test reply):

- ``pipeline.creators.candidates``: ``Observation`` (keyword fields ``platform``, ``handle``,
  ``display_name``, ``url``, ``text``, ``posted_at`` (aware ``datetime`` or ``None``),
  ``names_cafe``, ``nyc_signal``, ``source``) and ``aggregate(observations) ->
  list[Candidate]``; a ``Candidate`` has ``platform``, ``handle`` (lower case, no '@'),
  ``items_seen`` and ``sources``.
- ``pipeline.creators.score``: ``score(candidate, today)`` (``today`` a ``date``) returning
  an object with ``score`` (number, 3 places) and ``parts`` (mapping with ``nyc_focus``,
  ``naming``, ``recency``, ``items_seen``); ``THRESHOLD = 0.5``;
  ``text_names_cafe(text, cafe_names) -> bool`` and ``text_has_nyc_signal(text) -> bool``
  (the two text rules of the spec, used for search items).
- ``pipeline.creators.documents_route``: ``observations_from_documents(rows) ->
  list[Observation]`` over the parsed export (a list of objects with ``account_handle``,
  ``source_name``, ``url``, ``published_at``, ``body``, ``has_active_cafe_mention``).
- ``pipeline.creators.sql``: ``render_candidates_sql(candidates)`` and
  ``render_promote_sql(threshold) -> str``.
- CLI ``python -m pipeline.creators.discover`` writing ``candidates.sql``, ``promote.sql`` and
  ``summary.json`` into ``--out``.
"""

from __future__ import annotations

import importlib
import json
import os
import subprocess
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
FIXTURE = REPO_ROOT / "tests" / "fixtures" / "task374" / "live_shapes_2026-12-29.json"
LIVE: dict[str, Any] = json.loads(FIXTURE.read_text(encoding="utf-8"))
CREATORS: list[dict[str, Any]] = LIVE["creators"]
DOCUMENTS: list[dict[str, Any]] = LIVE["documents"]
CAFE_NAMES: list[str] = LIVE["cafe_names"]
FIXTURE_TODAY = date(2026, 12, 29)
PLATFORM_COLUMNS = {
    "tiktok": "tiktok_handle",
    "instagram": "instagram_handle",
    "youtube": "youtube_handle",
}


def mod(name: str) -> Any:
    """``pipeline.creators.<name>``, imported at test time (it does not exist before task 374)."""
    return importlib.import_module(f"pipeline.creators.{name}")


def obs(
    handle: str,
    *,
    platform: str = "tiktok",
    days_ago: int | None = 10,
    names_cafe: bool = False,
    nyc_signal: bool = True,
    source: str = "documents",
    text: str = "",
    url: str | None = None,
    display_name: str | None = None,
    today: date = FIXTURE_TODAY,
) -> Any:
    """One ``Observation``; ``days_ago`` None means no date."""
    posted = (
        None
        if days_ago is None
        else datetime(today.year, today.month, today.day, 12, tzinfo=UTC) - timedelta(days=days_ago)
    )
    return mod("candidates").Observation(
        platform=platform,
        handle=handle,
        display_name=display_name,
        url=url or f"https://example.invalid/{platform}/{handle}/{days_ago}/{names_cafe}",
        text=text,
        posted_at=posted,
        names_cafe=names_cafe,
        nyc_signal=nyc_signal,
        source=source,
    )


def export_row(doc: dict[str, Any]) -> dict[str, Any]:
    """A documents export row (the documents route's input) from a fixture document."""
    return {
        "account_handle": doc["account_handle"],
        "source_name": doc["source_name"],
        "url": doc["url"],
        "published_at": doc["published_at"],
        "body": doc["body"],
        "has_active_cafe_mention": doc["has_active_cafe_mention"],
    }


def iso_days_ago(days: int) -> str:
    return (datetime.now(UTC) - timedelta(days=days)).isoformat()


def run_discover(*args: str | Path, cwd: Path = REPO_ROOT) -> subprocess.CompletedProcess[str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("SUPABASE_")}
    return subprocess.run(
        [sys.executable, "-m", "pipeline.creators.discover", *map(str, args)],
        cwd=cwd,
        env={**env, "PYTHONPATH": str(REPO_ROOT)},
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


def write_inputs(
    folder: Path,
    documents: list[dict[str, Any]],
    cafes: list[str] | None = None,
    observations: list[dict[str, Any]] | None = None,
) -> dict[str, Path]:
    folder.mkdir(parents=True, exist_ok=True)
    paths = {"documents": folder / "documents.json", "cafes": folder / "cafes.json"}
    paths["documents"].write_text(json.dumps(documents, ensure_ascii=False), encoding="utf-8")
    names = CAFE_NAMES if cafes is None else cafes
    paths["cafes"].write_text(
        json.dumps([{"id": i + 1, "name": n} for i, n in enumerate(names)], ensure_ascii=False),
        encoding="utf-8",
    )
    if observations is not None:
        paths["observations"] = folder / "observations.jsonl"
        paths["observations"].write_text(
            "".join(json.dumps(o, ensure_ascii=False) + "\n" for o in observations),
            encoding="utf-8",
        )
    return paths
