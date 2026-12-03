"""Shared facts for the task 79 acceptance tests (per-section provenance backfill).

Pinned file names (``supabase/loads/``, date 2026-12-03, ``task79`` prefix):

- ``2026-12-03_task79_section_requests_backfill.sql``: the guarded, re-runnable load. It
  sets ``documents.raw_meta.section_requests`` (``{section: request_key}``) on the stored
  TikTok documents (matched by id AND url) and adds ``locator.request_key`` to the
  attributes of their active mentions. It uses only request keys the task 77
  harvest-requests load created, from runs 208, 247, 289, 372, 383 and 461. It never
  inserts or deletes rows and never changes an attribute's value or evidence.
- ``2026-12-03_task79_manifest.json``::

    {
      "task_id": 79,
      "date": "2026-12-03",
      "loads": {"section_requests":
                "supabase/loads/2026-12-03_task79_section_requests_backfill.sql"},
      "source_runs": [208, 247, 289, 372, 383, 461],
      "documents": [
        {"document_id": 89, "url": "https://www.tiktok.com/@...",
         "section_requests": {"caption": "<task 77 request_key>", ...},
         "unrecoverable": {"<section>": "<why this section's request is not recorded>"}}
      ],
      "coverage": {"attributes": 84, "with_request_key": <n>, "unrecoverable": <m>},
      "deleted_rows": 0
    }

  ``unrecoverable`` may be omitted (or empty) for a document whose sections are all
  recovered. Every (document, section) of an active TikTok mention attribute is in
  exactly one of ``section_requests`` and ``unrecoverable``.

``ACTIVE_TIKTOK_SECTIONS`` is the live snapshot (2026-12-03, read-only query) of active
TikTok mention attributes per (document id, locator section). ``TASK77_LINKS`` and
``TASK77_KEYS`` are parsed from the committed task 77 harvest-requests load.
"""

from __future__ import annotations

import json
import re
from functools import cache
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
LOADS = ROOT / "supabase" / "loads"
LOAD = LOADS / "2026-12-03_task79_section_requests_backfill.sql"
MANIFEST = LOADS / "2026-12-03_task79_manifest.json"
TASK77_HARVEST_LOAD = LOADS / "2026-12-03_task77_harvest_requests_backfill.sql"

SOURCE_RUNS = (208, 247, 289, 372, 383, 461)
TRANSCRIPT_KEY = "t76:r461:scrapecreators:tiktok/video"
PHOTO_REFRESH_KEY = "t35:r247:scrapecreators:tiktok/video"
UNCERTAIN_BATCH_KEY = "t66:r372:scrapecreators:tiktok/user-videos:uncertain-batch"
USER_VIDEOS = "tiktok/user-videos"
VIDEO = "tiktok/video"

# Live snapshot: (document_id, section) -> active attributes with that locator section.
ACTIVE_TIKTOK_SECTIONS: dict[tuple[int, str], int] = {
    (1, "caption"): 5,
    (3, "caption"): 4,
    (4, "caption"): 4,
    (5, "caption"): 3,
    (6, "caption"): 6,
    (7, "caption"): 5,
    (8, "caption"): 3,
    (9, "caption"): 4,
    (10, "caption"): 4,
    (11, "caption"): 3,
    (12, "caption"): 5,
    (13, "caption"): 1,
    (14, "caption"): 3,
    (30, "transcript"): 1,
    (34, "transcript"): 1,
    (57, "caption"): 6,
    (64, "transcript"): 1,
    (65, "transcript"): 2,
    (66, "transcript"): 3,
    (67, "transcript"): 2,
    (68, "caption"): 1,
    (69, "transcript"): 3,
    (81, "transcript"): 1,
    (86, "transcript"): 2,
    (88, "caption"): 2,
    (88, "transcript"): 1,
    (89, "caption"): 1,
    (103, "transcript"): 1,
    (104, "transcript"): 5,
    (149, "transcript"): 1,
}
ACTIVE_ATTRIBUTES = sum(ACTIVE_TIKTOK_SECTIONS.values())  # 84: 60 caption, 24 transcript
ACTIVE_DOCUMENTS = sorted({doc for doc, _ in ACTIVE_TIKTOK_SECTIONS})

# Doc 89's body last changed in run 383 (2026-12-02_keep_tagged_accounts_manifest.json,
# changed: true) before run 461 appended its transcript.
DOC89_CAPTION_KEY = "t68:r383:scrapecreators:tiktok/user-videos:sweeterfoods"

_KEY_ROW = re.compile(r"^\s*\('(t\d+:r\d+:[^']+)', '", re.MULTILINE)
_LINK_ROW = re.compile(
    r"^\s*\((\d+), '(https://[^']+)', '([^']+)', (null|'[^']*'), (null|'[^']*')\)",
    re.MULTILINE,
)
KEY_LITERAL = re.compile(r"'(t\d+:r\d+:[a-z_]+:[a-z]+/[a-z-]+(?::[^']*)?)'")


def parse_key(key: str) -> dict[str, Any]:
    """``t<task>:r<run>:<provider>:<capability>[:<item>]`` as its parts."""
    parts = key.split(":")
    assert len(parts) >= 4, key
    return {
        "factory_task_id": int(parts[0][1:]),
        "factory_run_id": int(parts[1][1:]),
        "provider": parts[2],
        "capability": parts[3],
        "item": ":".join(parts[4:]) or None,
    }


@cache
def task77_sql() -> str:
    return TASK77_HARVEST_LOAD.read_text(encoding="utf-8")


@cache
def task77_keys() -> frozenset[str]:
    return frozenset(_KEY_ROW.findall(task77_sql()))


@cache
def task77_links() -> dict[int, dict[str, Any]]:
    """document id -> {url, request_key, account_handle} from the task 77 link rows."""
    out: dict[int, dict[str, Any]] = {}
    for doc, url, key, handle, _account_url in _LINK_ROW.findall(task77_sql()):
        out[int(doc)] = {
            "url": url,
            "request_key": key,
            "account_handle": None if handle == "null" else handle.strip("'"),
        }
    return out


def code_only(sql: str) -> str:
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    return re.sub(r"--[^\n]*", " ", sql)


def load_sql() -> str:
    assert LOAD.is_file(), f"load not committed: {LOAD.relative_to(ROOT)}"
    return LOAD.read_text(encoding="utf-8")


def manifest() -> dict[str, Any]:
    assert MANIFEST.is_file(), f"manifest not committed: {MANIFEST.relative_to(ROOT)}"
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def manifest_documents() -> dict[int, dict[str, Any]]:
    docs = manifest().get("documents")
    assert isinstance(docs, list) and docs, "manifest.documents must be a non-empty list"
    out: dict[int, dict[str, Any]] = {}
    for entry in docs:
        assert isinstance(entry, dict), entry
        doc = entry.get("document_id")
        assert isinstance(doc, int) and not isinstance(doc, bool), entry
        assert doc not in out, f"document {doc} listed twice"
        sections = entry.get("section_requests") or {}
        missing = entry.get("unrecoverable") or {}
        assert isinstance(sections, dict) and isinstance(missing, dict), entry
        out[doc] = {
            "url": entry.get("url"),
            "section_requests": dict(sections),
            "unrecoverable": dict(missing),
        }
    return out
