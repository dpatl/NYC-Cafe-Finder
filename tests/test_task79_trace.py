"""Acceptance tests for task 79, criterion 2 (offline): trace shows a section's request.

``python -m pipeline trace --json`` (task 78 code) runs over an in-memory client
(``TraceDB`` from the task 78 trace tests) whose rows are built from the committed task 79
manifest and the task 77 harvest-requests load: each datapoint's document request is the
one task 77 linked, and its locator carries the ``request_key`` the task 79 load adds
for its section. Sockets are blocked; nothing is written.

- the doc 89 caption quote shows the run 383 ``tiktok/user-videos`` request, not the
  run 461 ``tiktok/video`` request that last wrote the body;
- a transcript quote on doc 88 shows the run 461 ``tiktok/video`` request;
- sweep: every recovered section of every manifest document traces to its own request,
  in JSON and in the text report.
"""

from __future__ import annotations

from typing import Any

import pytest

from tests.task79_support import (
    DOC89_CAPTION_KEY,
    TRANSCRIPT_KEY,
    USER_VIDEOS,
    manifest_documents,
    parse_key,
    task77_links,
)
from tests.test_task78_trace_cli import Factory, TraceDB, trace, trace_json

CAFE = 7901


def _request(key: str, rid: int) -> dict[str, Any]:
    parts = parse_key(key)
    return {
        "id": rid,
        "request_key": key,
        "provider": parts["provider"],
        "capability": parts["capability"],
        "query_or_params": {"handle": parts["item"]} if parts["item"] else {},
        "external_request_id": None,
        "fetched_at": None,
        "credits": None,
        "factory_task_id": parts["factory_task_id"],
        "factory_run_id": parts["factory_run_id"],
        "notes": None,
    }


def _db() -> tuple[TraceDB, dict[int, tuple[int, str, str]]]:
    """A TraceDB of every recovered (document, section); mention id -> (doc, section, key)."""
    docs = manifest_documents()
    links = task77_links()
    keys = sorted(
        {k for e in docs.values() for k in e["section_requests"].values()}
        | {links[d]["request_key"] for d in docs}
    )
    requests = {k: _request(k, 9000 + i) for i, k in enumerate(keys)}
    evidence: list[dict[str, Any]] = []
    index: dict[int, tuple[int, str, str]] = {}
    mention = 79000
    for doc, entry in sorted(docs.items()):
        body_request = requests[links[doc]["request_key"]]
        for section, key in sorted(entry["section_requests"].items()):
            mention += 1
            index[mention] = (doc, section, key)
            evidence.append(
                {
                    "cafe_id": CAFE,
                    "cafe_name": "T79 Cafe",
                    "attribute": "wifi",
                    "value": "good",
                    "quote": f"{section} quote {doc}",
                    "locator": {"found": True, "section": section, "request_key": key},
                    "document_url": entry["url"],
                    "source_type": "video",
                    "platform": "tiktok",
                    "account_handle": links[doc]["account_handle"],
                    "account_url": None,
                    "creator_name": None,
                    "published_at": None,
                    "collected_at": None,
                    "harvest_provider": body_request["provider"],
                    "harvest_capability": body_request["capability"],
                    "harvest_query": body_request["query_or_params"],
                    "external_request_id": None,
                    "mention_id": mention,
                    "match_rule": "name_exact",
                    "needs_review": False,
                    "document_id": doc,
                    "harvest_request_id": body_request["id"],
                    "harvest_fetched_at": None,
                    "harvest_credits": None,
                    "harvest_factory_task_id": body_request["factory_task_id"],
                    "harvest_factory_run_id": body_request["factory_run_id"],
                    "harvest_notes": None,
                }
            )
    db = TraceDB(
        cafes=[{"id": CAFE, "name": "T79 Cafe", "borough": "Manhattan", "match_exclude": None}],
        evidence=evidence,
        requests=list(requests.values()),
    )
    return db, index


def _find(index: dict[int, tuple[int, str, str]], doc: int, section: str) -> int:
    hits = [m for m, (d, s, _k) in index.items() if d == doc and s == section]
    assert hits, f"manifest recovers no {section} request for document {doc}"
    return hits[0]


def _json_points(capsys: pytest.CaptureFixture[str], db: TraceDB) -> dict[int, dict[str, Any]]:
    data = trace_json(capsys, "--cafe", str(CAFE), factory=Factory(db=db))
    return {int(p["mention_id"]): p for p in data["datapoints"]}


def test_criterion_2_caption_quote_shows_user_videos_request(
    capsys: pytest.CaptureFixture[str],
) -> None:
    db, index = _db()
    point = _json_points(capsys, db)[_find(index, 89, "caption")]
    assert point["harvest_capability"] == USER_VIDEOS
    assert point["harvest_factory_run_id"] == 383
    assert point["harvest_request_key"] == DOC89_CAPTION_KEY
    assert point["harvest_query"] == {"handle": "sweeterfoods"}


def test_criterion_2_transcript_quote_shows_tiktok_video_request(
    capsys: pytest.CaptureFixture[str],
) -> None:
    db, index = _db()
    point = _json_points(capsys, db)[_find(index, 88, "transcript")]
    assert point["harvest_capability"] == "tiktok/video"
    assert point["harvest_factory_run_id"] == 461
    assert point["harvest_request_key"] == TRANSCRIPT_KEY


def test_criterion_2_text_report_names_the_user_videos_request(
    capsys: pytest.CaptureFixture[str],
) -> None:
    db, index = _db()
    caption = _find(index, 89, "caption")
    code, out, err = trace(capsys, "--cafe", str(CAFE), factory=Factory(db=db))
    assert code == 0, err
    block = out.split(f"(mention {caption},", 1)
    assert len(block) == 2, out
    harvest = next(line for line in block[1].splitlines() if "harvest:" in line)
    assert "tiktok/user-videos" in harvest and "run 383" in harvest, harvest


def test_criterion_2_sweep_every_recovered_section_traces_to_its_request(
    capsys: pytest.CaptureFixture[str],
) -> None:
    db, index = _db()
    points = _json_points(capsys, db)
    assert len(points) == len(index)
    for mention, (doc, section, key) in index.items():
        point = points[mention]
        parts = parse_key(key)
        assert point["harvest_request_key"] == key, (doc, section)
        assert point["harvest_capability"] == parts["capability"], (doc, section)
        assert point["harvest_factory_run_id"] == parts["factory_run_id"], (doc, section)
        if section == "caption" and task77_links()[doc]["request_key"] == TRANSCRIPT_KEY:
            assert point["harvest_capability"] == USER_VIDEOS, (doc, section)
