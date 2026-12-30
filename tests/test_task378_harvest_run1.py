"""Acceptance checks for task 378 (harvest run 1).

The manifest shape and the read-only SQL for criteria 1 to 6 are in ``tests/task378_support.py``.
Only ``test_criteria_1_and_2_*`` reads the run's own output; the rest pins the checker.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Callable
from typing import Any

import pytest

from tests.task378_support import (
    BASELINE,
    LOADS,
    MANIFEST_GLOB,
    QUERIES,
    manifest_problems,
)
from tests.test_task206_criteria_queries import write_problems

Manifest = dict[str, Any]
POOL = [c for c in BASELINE["new_creators"] if len(c["video_ids"]) < 3]


def test_criteria_1_and_2_committed_manifest() -> None:
    paths = sorted(LOADS.glob(MANIFEST_GLOB))
    assert len(paths) == 1, f"commit exactly one supabase/loads/{MANIFEST_GLOB}, found {paths}"
    assert manifest_problems(json.loads(paths[0].read_text(encoding="utf-8"))) == []


def test_criteria_2_to_6_queries_are_read_only() -> None:
    assert {name[:2] for name in QUERIES} == {"c1", "c2", "c3", "c4", "c5", "c6"}
    assert {name: p for name, sql in QUERIES.items() if (p := write_problems(sql))} == {}


def test_baseline_is_consistent() -> None:
    creators, metrics = BASELINE["new_creators"], BASELINE["metrics"]
    videos = [v for c in creators for v in c["video_ids"]]
    assert len(set(videos)) == len(videos) == metrics["documents"]
    assert len(creators) - len(POOL) == metrics["creators_with_3plus"]
    for c in creators:
        assert len(BASELINE["document_creators"][str(c["id"])]) == len(c["video_ids"])


def _completed(reached: int = 12, processed: int = 15, calls: int = 190) -> Manifest:
    """An invented good run: ``reached`` creators get to exactly 3 documents, the rest stay."""
    creators = []
    for i, c in enumerate(POOL[:processed]):
        old = len(c["video_ids"])
        new = [f"99{c['id']}{n}" for n in range(3 - old if i < reached else 0)]
        creators.append(
            {
                "id": c["id"],
                "tiktok_handle": c["tiktok_handle"],
                "own_videos": 3 if i < reached else 0,
                "documents_before": old,
                "video_ids": new,
                "documents_after": old + len(new),
            }
        )
    added = sum(len(c["video_ids"]) for c in creators)
    before = BASELINE["metrics"]
    documents = before["documents"] + added
    return {
        "task": 378,
        "opportunity": 129,
        "run_at": "2026-12-29",
        "outcome": "completed",
        "monid_calls": calls,
        "calls": {"searches": processed, "picks": calls - processed},
        "probe": {"passed": True, "creators": _probe(creators)},
        "creators": creators,
        "documents_added": added,
        "before": dict(before),
        "after": {
            **before,
            "creators_with_3plus": before["creators_with_3plus"] + reached,
            "documents": documents,
            "matched_share": round(before["matched_documents"] / documents, 4),
        },
    }


def _probe(creators: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{k: c[k] for k in ("id", "tiktok_handle", "own_videos")} for c in creators[:3]]


def _stopped(own: tuple[int, int, int] = (3, 2, 0)) -> Manifest:
    m = _completed(reached=0, processed=3, calls=3)
    for c, n in zip(m["creators"], own, strict=True):
        c["own_videos"] = n
    m["probe"] = {"passed": False, "creators": _probe(m["creators"])}
    return m | {"outcome": "probe_stopped", "suggested_query": "<handle> nyc cafe"}


def test_criterion_2_accepts_both_allowed_outcomes() -> None:
    assert manifest_problems(_completed()) == []
    assert manifest_problems(_stopped()) == []


def _set(*path: str | int, to: object) -> Callable[[Manifest], None]:
    def change(m: Manifest) -> None:
        target: Any = m
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = to

    return change


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        (_set("monid_calls", to=189), "do not sum"),
        (_set("monid_calls", to="190"), "monid_calls"),
        (_set("calls", "firecrawl", to=1), "calls: needs exactly"),
        (_set("creators", 0, "id", to=11), "not a creator this opportunity added"),
        (_set("creators", 0, "tiktok_handle", to="someone"), "handle mismatch"),
        (_set("creators", 0, "documents_after", to=9), "before + loaded"),
        (_set("creators", 0, "video_ids", to=[1, 2]), "strings of digits"),
        (_set("creators", 0, "video_ids", to=["99210", "99210"]), "video_ids: repeated"),
        (_set("creators", 0, "video_ids", to=[POOL[0]["video_ids"][0], "1"]), "old video"),
        (_set("creators", 0, "video_ids", to=list("123456")), "more than 5 videos"),
        (_set("documents_added", to=0), "documents_added"),
        (_set("probe", "passed", to=False), "probe.passed"),
        (_set("probe", "creators", to=[]), "not 3 creators"),
        (_set("outcome", to="probe_stopped"), "contradicts the probe"),
        (_set("before", "documents", to=50), "committed baseline"),
        (_set("after", "matched_share", to=0.99), "matched_documents / documents"),
        (_set("after", to={}), "after: needs exactly"),
    ],
)
def test_checker_rejects_a_contradiction(change: Callable[[Manifest], None], problem: str) -> None:
    manifest = copy.deepcopy(_completed())
    change(manifest)
    assert any(problem in p for p in manifest_problems(manifest))


def test_criterion_1_and_2_thresholds() -> None:
    assert any("up to 190" in p for p in manifest_problems(_completed(calls=191)))
    assert manifest_problems(_completed(reached=11)) == ["creators: only 11 have 3+ documents"]
    # two of three probe creators with 3 own videos pass the probe, so it may not stop there
    assert any("contradicts the probe" in p for p in manifest_problems(_stopped((3, 3, 0))))
    # a stopped run spends nothing more and names a query to try
    spent = _stopped() | {"monid_calls": 4, "calls": {"searches": 3, "picks": 1}}
    assert manifest_problems(spent) == ["stopped: spent past probe"]
    assert manifest_problems(_stopped() | {"suggested_query": " "}) != []
    assert manifest_problems({}) != []
