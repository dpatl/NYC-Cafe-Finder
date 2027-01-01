"""Pinned names, a SQL splitter and small worlds for the task 476 cut-over tests. Not a test module.

Pinned for the implementer (the tests of task 476 read these names):

- migration ``supabase/migrations/<ts>_places_cutover_snapshot.sql`` (applied with
  ``apply_migration``): creates the five empty snapshot tables below, re-runnable
  (``if not exists``), RLS on with no policy and nothing for ``anon`` or ``authenticated``, no
  foreign key to a live table (a live row may go after the snapshot), and it writes no row.
  More columns (``taken_at``) are fine; the pinned ones have the live names and types.
- load ``supabase/loads/<date>_task476_cutover_snapshot.sql``: one transaction (``begin`` ...
  ``commit``) of ``insert into <snapshot table> ... select ... from <live table>`` for all five,
  computed from the live tables (no pasted rows, no hard-coded count), with no ``update``,
  ``delete``, ``truncate``, ``drop`` or DDL, and no dollar-quoted (``do``) block: the loads
  sweep of ``tests/test_task471_load_files.py`` reads every load and refuses dollar quoting.
  Every live row is copied, unlinked ``cafe_sources`` and mentions without a cafe included. Once
  a snapshot is taken a second run must not change it: it raises (a primary key on the
  snapshot tables does that) or inserts nothing, even when live has changed.
- check ``supabase/checks/places_cutover_compare_live_check.sql``: read-only selects (no
  write, no lock, no ``do`` block). Exactly one statement returns columns ``measure, snapshot,
  same`` (more columns fine), one row per measure in ``MEASURES``; exactly one statement
  returns ``kind, key, field, snapshot, live`` (text, null for none), one row per difference.
  See ``MEASURES`` and ``KINDS`` for what each counts.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
LOADS = ROOT / "supabase" / "loads"
MIGRATIONS = ROOT / "supabase" / "migrations"
CHECKS = ROOT / "supabase" / "checks"
DOCS = ROOT / "docs"

MIGRATION_NAME = "places_cutover_snapshot"
LOAD_GLOB = "*_task476_cutover_snapshot.sql"
COMPARE_CHECK = CHECKS / "places_cutover_compare_live_check.sql"
REPORT_GLOB = "places_cutover_*.md"

# snapshot table -> (live table, pinned columns)
SNAPSHOT: dict[str, tuple[str, tuple[str, ...]]] = {
    "places_cutover_cafes": ("cafes", ("id", "name", "chain", "match_exclude", "work_friendly")),
    "places_cutover_cafe_sources": ("cafe_sources", ("source", "source_id", "cafe_id")),
    "places_cutover_match_reviews": (
        "cafe_match_reviews",
        ("source", "source_id", "candidate_cafe_id", "status"),
    ),
    "places_cutover_field_sources": (
        "cafe_field_sources",
        ("id", "cafe_id", "field", "harvest_request_id"),
    ),
    "places_cutover_mentions": ("cafe_mentions", ("id", "cafe_id")),
}
LIVE_SOURCES = tuple(live for live, _ in SNAPSHOT.values())

# measure -> what ``snapshot`` and ``same`` count.
MEASURES = {
    "cafes": "snapshot cafes; same = the id is in live cafes",
    "linked_keys": "snapshot cafe_sources with a cafe_id; same = live row of the key has that id",
    "reviews": "snapshot reviews; same = live review of (source, source_id, candidate_cafe_id "
    "null-safe) has the same status",
    "field_sources": "snapshot field sources; same = live id present, same harvest_request_id",
    "mentions": "snapshot mentions with a cafe_id; same = live mention has that cafe_id",
    "name": "snapshot cafes; same = present live with an identical name",
    "chain": "snapshot cafes; same = present, chain identical (null-safe)",
    "match_exclude": "snapshot cafes; same = present, match_exclude identical (null-safe)",
    "work_friendly": "snapshot cafes; same = present, work_friendly identical (null-safe)",
    "chain_set": "snapshot cafes with a chain; same = present with the identical chain",
    "match_exclude_set": "snapshot cafes with match_exclude; same = present, identical value",
}
# Difference kinds; ``key`` holds the identifying id(s) of the row, ``field`` is set for
# ``value`` rows (the cafes column) and may be null otherwise; ``snapshot``/``live`` are the
# compared values as text (``::text``), null for none.
KINDS = {
    "missing_cafe": "snapshot cafe id not in live cafes (no value rows for it)",
    "relinked_key": "snapshot-linked key now on another cafe or on none (live null)",
    "missing_review": "snapshot review with no live review of the same key and candidate",
    "changed_review": "same review, other status (snapshot and live are the statuses)",
    "missing_field_source": "snapshot field source id not live",
    "field_source_request": "same field source id, other harvest_request_id",
    "mention_cafe": "snapshot-linked mention now on another cafe or none",
    "value": "present cafe whose name, chain, match_exclude or work_friendly differs",
}


def one_file(folder: Path, pattern: str) -> Path:
    found = sorted(folder.glob(pattern))
    assert len(found) == 1, (
        f"commit exactly one {folder.relative_to(ROOT)}/{pattern}, found {found}"
    )
    return found[0]


def split_sql(sql: str) -> list[str]:
    """Statements of ``sql`` with their text kept; ``;`` inside quotes, comments or dollar quotes
    does not split. Comment-only pieces are dropped."""
    out: list[str] = []
    buf: list[str] = []
    i, n = 0, len(sql)
    while i < n:
        ch, two = sql[i], sql[i : i + 2]
        if two == "--":
            j = sql.find("\n", i)
            j = n if j < 0 else j
            buf.append(sql[i:j])
            i = j
        elif two == "/*":
            j = sql.find("*/", i + 2)
            j = n if j < 0 else j + 2
            buf.append(sql[i:j])
            i = j
        elif ch in "'\"":
            j = i + 1
            while j < n:
                if sql[j] == ch and sql[j + 1 : j + 2] == ch:
                    j += 2
                    continue
                if sql[j] == ch:
                    break
                j += 1
            buf.append(sql[i : j + 1])
            i = j + 1
        elif ch == "$" and (m := re.match(r"\$[A-Za-z_]*\$", sql[i:])):
            tag = m.group(0)
            j = sql.find(tag, i + len(tag))
            j = n if j < 0 else j + len(tag)
            buf.append(sql[i:j])
            i = j
        elif ch == ";":
            out.append("".join(buf))
            buf = []
            i += 1
        else:
            buf.append(ch)
            i += 1
    out.append("".join(buf))
    return [s.strip() for s in out if code_only(s).strip()]


def code_only(sql: str) -> str:
    """Lower-case SQL without comments and without the text of single-quoted literals; the body
    of a dollar-quoted block is kept (it is code). ``public.`` prefixes and quotes on names go."""
    text = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    text = re.sub(r"--[^\n]*", " ", text)
    text = re.sub(r"'(?:[^']|'')*'", "''", text)
    text = re.sub(r"\$[A-Za-z_]*\$", " ", text)
    text = text.lower()
    text = re.sub(r'"([a-z_][a-z0-9_]*)"', r"\1", text)
    text = re.sub(r"\bpublic\.", "", text)
    return re.sub(r"\s+", " ", text)


# --- worlds --------------------------------------------------------------------------------
#
# Live rows shaped on a read-only sample of the live tables (2027-01-01): cafe names, chains and
# flags as they are there (duplicate names of two branches, a name with CJK and a double space,
# "Café" with a precomposed é, two-letter names), DOHMH camis keys and Overture UUID keys, one
# unlinked key with three reviews (candidate null and two cafes), field sources on requests 113
# (DOHMH) and 114 (Overture). No person's data: these are business names.

Row = dict[str, Any]
World = dict[str, list[Row]]
ORDER_OF_INSERT = (
    "harvest_requests",
    "cafes",
    "cafe_sources",
    "cafe_match_reviews",
    "cafe_field_sources",
    "documents",
    "cafe_mentions",
)
REQUESTS = (
    {"id": 113, "provider": "dohmh"},
    {"id": 114, "provider": "overture"},
    {"id": 735, "provider": "dohmh"},
)
LONE_CAFE = 9001  # a cafe nothing refers to, so a test may remove it


def _cafe(
    cid: int, name: str, chain: str | None = None, mex: str | None = None, wf: bool | None = None
) -> Row:
    return {
        "id": cid,
        "name": name,
        "chain": chain,
        "match_exclude": mex,
        "match_exclude_reason": f"t476 {mex}" if mex else None,
        "work_friendly": wf,
    }


def base_world() -> World:
    u = {  # Overture keys as stored live
        "a20": "869629f3-70b4-4239-bd91-c68c41775ddf",
        "a21": "4241f13b-a4b2-49d5-a560-84c3c782ba74",
        "a3474": "880dcd91-b06e-419c-916b-caab12b38b9a",
        "a4609": "fc04a3b1-bb16-4f72-82af-a1e940f47ccc",
        "free1": "3424a4e0-b80a-4ff8-afc7-5f5b0b9b4ab2",
        "free2": "5d01a1f5-3aec-4c0a-b860-2080c4b36ea2",
        "multi": "505dd7e6-35aa-40fe-a3cf-e52a42094bb2",
    }
    cafes = [
        _cafe(17, "7 GRAMS CAFFE"),
        _cafe(18, "7 GRAMS CAFFE"),
        _cafe(20, "787 COFFEE", chain="787 Coffee", wf=True),
        _cafe(21, "787 COFFEE", chain="787 Coffee", wf=True),
        _cafe(37, "A BAR", mex="generic_name"),
        _cafe(41, "ABRACO", wf=False),
        _cafe(2439, "Eataly Caff\u00e8 - Rockefeller Center"),
        _cafe(3474, "Caonabo Caf\u00e9"),
        _cafe(3934, "NA", mex="not_a_cafe"),
        _cafe(
            4609,
            "NYC Manhattan Chinatown -  \u7d10\u7d04 \u83ef\u57e0 \u5510\u4eba\u8857",
            mex="not_a_cafe",
        ),
        _cafe(LONE_CAFE, "Lone Cafe"),
        _cafe(9002, "Espresso \u2615 Bar "),
    ]
    sources: list[Row] = [
        {"source": "dohmh", "source_id": "50095342", "cafe_id": 20},
        {"source": "overture", "source_id": u["a20"], "cafe_id": 20},
        {"source": "dohmh", "source_id": "50124034", "cafe_id": 21},
        {"source": "overture", "source_id": u["a21"], "cafe_id": 21},
        {"source": "overture", "source_id": u["a3474"], "cafe_id": 3474},
        {"source": "overture", "source_id": u["a4609"], "cafe_id": 4609},
        {"source": "dohmh", "source_id": "41000041", "cafe_id": 41},
        {"source": "dohmh", "source_id": "17000017", "cafe_id": 17},
        {"source": "dohmh", "source_id": "18000018", "cafe_id": 18},
        {"source": "overture", "source_id": u["free1"], "cafe_id": None},
        {"source": "overture", "source_id": u["free2"], "cafe_id": None},
        {"source": "overture", "source_id": u["multi"], "cafe_id": None},
    ]
    for s in sources:
        s["name"] = "s"
    reviews: list[Row] = [
        {"source": "overture", "source_id": u["free1"], "candidate_cafe_id": None},
        {"source": "overture", "source_id": u["free2"], "candidate_cafe_id": 3474},
        {"source": "overture", "source_id": u["multi"], "candidate_cafe_id": None},
        {"source": "overture", "source_id": u["multi"], "candidate_cafe_id": 20},
        {"source": "overture", "source_id": u["multi"], "candidate_cafe_id": 21},
    ]
    for r in reviews:
        r["status"] = "pending"
    field_sources: list[Row] = [
        {"id": 149, "cafe_id": 20, "field": "name", "source": "dohmh", "harvest_request_id": 113},
        {
            "id": 150,
            "cafe_id": 20,
            "field": "address",
            "source": "dohmh",
            "harvest_request_id": 113,
        },
        {
            "id": 153,
            "cafe_id": 20,
            "field": "website",
            "source": "overture",
            "harvest_request_id": 114,
        },
        {
            "id": 160,
            "cafe_id": 3474,
            "field": "name",
            "source": "overture",
            "harvest_request_id": 114,
        },
        {"id": 161, "cafe_id": 41, "field": "name", "source": "dohmh", "harvest_request_id": 113},
        {
            "id": 162,
            "cafe_id": 4609,
            "field": "name",
            "source": "overture",
            "harvest_request_id": None,
        },
    ]
    documents: list[Row] = [
        {"id": 1, "source_type": "video", "url": "https://example.test/t476/1"},
        {"id": 2, "source_type": "reddit", "url": "https://example.test/t476/2"},
    ]
    mentions: list[Row] = [
        {"id": 1, "document_id": 1, "cafe_id": None, "raw_name": "unknown spot"},
        {"id": 2, "document_id": 1, "cafe_id": 20, "raw_name": "787"},
        {"id": 3, "document_id": 1, "cafe_id": 3474, "raw_name": "Caonabo"},
        {"id": 4, "document_id": 2, "cafe_id": 20, "raw_name": "787 coffee"},
        {"id": 5, "document_id": 2, "cafe_id": 41, "raw_name": "Abraco"},
    ]
    return {
        "harvest_requests": [dict(r) for r in REQUESTS],
        "cafes": cafes,
        "cafe_sources": sources,
        "cafe_match_reviews": reviews,
        "cafe_field_sources": field_sources,
        "documents": documents,
        "cafe_mentions": mentions,
    }


def base_counts() -> dict[str, int]:
    """``snapshot`` of each measure for ``base_world``."""
    w = base_world()
    cafes = len(w["cafes"])
    return {
        "cafes": cafes,
        "linked_keys": sum(1 for s in w["cafe_sources"] if s["cafe_id"] is not None),
        "reviews": len(w["cafe_match_reviews"]),
        "field_sources": len(w["cafe_field_sources"]),
        "mentions": sum(1 for m in w["cafe_mentions"] if m["cafe_id"] is not None),
        "name": cafes,
        "chain": cafes,
        "match_exclude": cafes,
        "work_friendly": cafes,
        "chain_set": sum(1 for c in w["cafes"] if c["chain"] is not None),
        "match_exclude_set": sum(1 for c in w["cafes"] if c["match_exclude"] is not None),
    }
