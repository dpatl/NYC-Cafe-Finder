"""Add TikTok auto-caption text to saved ``tiktok/video`` responses (task 48).

Usage, immediately after saving each scrapecreators ``tiktok/video`` response (the
caption links are signed and expire)::

    python -m pipeline.harvest.captions <response.json> [<response.json> ...]

Each file is read, ``pipeline.harvest.tiktok.add_caption_transcripts`` fetches the
chosen WebVTT caption track as text (never a video, cover or download link), and the
text is written back into the file's ``"transcripts"`` mapping (``aweme_id`` -> text),
which ``python -m pipeline.harvest.prepare --kind tiktok`` reads. Posts that already
have a transcript are not fetched again. A failed fetch is not an error: one JSON
summary line goes to stdout with counts and the reasons (an HTTP status or exception
type, never a url). Exit codes: 0 ok, 1 a file is not a JSON object, 2 usage error or
missing file (nothing is written for that run).

Keep the responses outside the repo (``scratch/`` and ``*.raw.json`` are git-ignored).
"""

from __future__ import annotations

import json
import sys
import time
from collections import Counter
from collections.abc import Callable, Sequence
from pathlib import Path

from pipeline.harvest.tiktok import add_caption_transcripts
from pipeline.harvest.webvtt import HttpGet, default_http_get

EXIT_OK, EXIT_INVALID, EXIT_USAGE = 0, 1, 2


def main(
    argv: Sequence[str] | None = None,
    *,
    http_get: HttpGet = default_http_get,
    clock: Callable[[], float] = time.time,
) -> int:
    paths = [Path(a) for a in (sys.argv[1:] if argv is None else argv)]
    if not paths or any(not p.is_file() for p in paths):
        print("usage: python -m pipeline.harvest.captions <response.json>...", file=sys.stderr)
        return EXIT_USAGE
    pages: list[tuple[Path, dict[str, object]]] = []
    for path in paths:
        try:
            page = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            page = None
        if not isinstance(page, dict):
            print(f"{path.name}: not a JSON object", file=sys.stderr)
            return EXIT_INVALID
        pages.append((path, page))
    now = clock()
    reasons: Counter[str] = Counter()
    for path, page in pages:
        outcome = add_caption_transcripts(page, http_get=http_get, now=now)
        reasons.update(outcome.values())
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(json.dumps(page, ensure_ascii=False), encoding="utf-8")
        tmp.replace(path)
    summary = {
        "files": len(pages),
        "posts": sum(reasons.values()),
        "fetched": reasons.pop("ok", 0),
        "not_fetched": dict(sorted(reasons.items())),
    }
    print(json.dumps(summary, sort_keys=True))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
