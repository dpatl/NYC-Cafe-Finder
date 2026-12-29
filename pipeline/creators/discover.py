"""``python -m pipeline.creators.discover``: score candidates and write the SQL to load them.

Reads files and writes files; no network and no database. ``--out`` gets
``candidates.sql``, ``promote.sql`` and ``summary.json`` and must be outside the git
checkout. Exit codes: 0 ok, 1 unreadable or invalid input, 2 usage.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pipeline.creators.candidates import PLATFORMS, Candidate, Observation, aggregate
from pipeline.creators.documents_route import observations_from_documents, parse_posted_at
from pipeline.creators.score import (
    THRESHOLD,
    score,
    search_names,
    search_signals,
)
from pipeline.creators.sql import render_candidates_sql, render_promote_sql

ROUTES = ("documents", "monid_search", "monid_handle", "youtube_search")
EXIT_INPUT = 1
EXIT_USAGE = 2


def _repo_root() -> Path | None:
    """The git checkout holding this package (``.git`` may be a worktree's file)."""
    return next((f for f in Path(__file__).resolve().parents if (f / ".git").exists()), None)


def _inside(path: Path, root: Path) -> bool:
    """Whether ``path`` (relative, ``..`` and symlinks resolved) is ``root`` or under it."""
    resolved, base = path.resolve(), root.resolve()
    return resolved == base or base in resolved.parents


def _threshold(value: str) -> float:
    try:
        number = float(value)
    except ValueError:
        number = float("nan")
    if not 0 <= number <= 1:
        raise argparse.ArgumentTypeError("must be a number between 0 and 1")
    return number


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="python -m pipeline.creators.discover",
        description="Score creator candidates and write the SQL that stores and promotes them.",
    )
    p.add_argument("--documents", required=True, type=Path, help="exported documents (JSON)")
    p.add_argument(
        "--observations", action="append", default=[], type=Path, help="search items (JSONL)"
    )
    p.add_argument(
        "--cafes", required=True, type=Path, help="JSON array of {name}, one per cafes row"
    )
    p.add_argument("--out", required=True, type=Path, help="output directory (outside the repo)")
    p.add_argument("--threshold", type=_threshold, default=THRESHOLD)
    return p


def _search_observation(item: dict[str, Any], names: Sequence[str]) -> Observation:
    platform, source = item["platform"], item["source"]
    if platform not in PLATFORMS:
        raise ValueError(f"unknown platform {platform!r}")
    if source not in ROUTES:
        raise ValueError(f"unknown source {source!r}")
    text = item.get("text") or ""
    names_cafe, nyc_signal = search_signals(text, names)
    return Observation(
        platform=platform,
        handle=item["handle"] or "",
        display_name=item.get("display_name"),
        url=item.get("url") or "",
        text=text,
        posted_at=parse_posted_at(item.get("posted_at")),
        names_cafe=names_cafe,
        nyc_signal=nyc_signal,
        source=source,
    )


def _read_observations(args: argparse.Namespace) -> list[Observation]:
    documents = json.loads(args.documents.read_text(encoding="utf-8"))
    cafes = json.loads(args.cafes.read_text(encoding="utf-8"))
    names = search_names(c["name"] for c in cafes if c["name"])
    found = observations_from_documents(documents)
    for path in args.observations:
        # split("\n"), not splitlines(): captions may hold U+2028 unescaped.
        for line in path.read_text(encoding="utf-8").split("\n"):
            if line.strip():
                found.append(_search_observation(json.loads(line), names))
    return found


def _summary(
    observations: Sequence[Observation], candidates: Sequence[Candidate], threshold: float
) -> dict[str, Any]:
    today = datetime.now(UTC).date()
    scored = [score(c, today) for c in candidates]
    above = [s for s in scored if s.score >= threshold]
    items = Counter(o.source for o in observations)
    by_route = Counter(source for c in candidates for source in c.sources)
    return {
        "threshold": threshold,
        "routes": {r: {"observations": items[r], "candidates": by_route[r]} for r in by_route},
        "above_threshold": len(above),
        "below_threshold": len(scored) - len(above),
        # Also named a cafe; Instagram further needs a cafe-linked document (checked in SQL).
        "above_threshold_and_naming": sum(s.parts["naming"] > 0 for s in above),
    }


def main(argv: Sequence[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    out: Path = args.out
    root = _repo_root()
    if root is not None and _inside(out, root):
        print(f"error: --out must be outside the repository ({root})", file=sys.stderr)
        return EXIT_USAGE
    try:
        observations = _read_observations(args)
        candidates = aggregate(observations)
        summary = json.dumps(_summary(observations, candidates, args.threshold), indent=2)
        files = {
            "candidates.sql": render_candidates_sql(candidates),
            "promote.sql": render_promote_sql(args.threshold),
            "summary.json": summary + "\n",
        }
        out.mkdir(parents=True, exist_ok=True)
        for name, content in files.items():
            (out / name).write_text(content, encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        print(f"error: {type(error).__name__}: {error}", file=sys.stderr)
        return EXIT_INPUT
    print(summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
