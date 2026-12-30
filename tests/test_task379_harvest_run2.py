"""Acceptance checks for task 379 (harvest run 2).

The manifest shape, the pool rule and the read-only SQL for criteria 1 to 5 are in
``tests/task379_support.py``. Only ``test_criteria_1_to_5_committed_manifest`` reads the
run's own output; the rest pins the checker against the committed baseline (real ids,
handles and video ids read on 2026-12-30) and invented runs.
"""

from __future__ import annotations

import copy
import json
import math
from collections.abc import Callable
from typing import Any

import pytest

import tests.task379_support as support
from tests.task379_support import (
    BASELINE,
    CREATORS,
    DONE_KEYS,
    KNOWN_VIDEOS,
    LOADS,
    MANIFEST_GLOB,
    MANIFEST_NAME,
    MAX_CALLS,
    POOL,
    PREFIX,
    QUERIES,
    RUN1_YIELD,
    expected_shortfall,
    manifest_problems,
    skip_reason,
)
from tests.test_task206_criteria_queries import write_problems

Manifest = dict[str, Any]
START = BASELINE["done_criteria"]
FILE = f"{PREFIX}documents.sql"


# --- the run's own output ------------------------------------------------------------


def test_criteria_1_to_5_committed_manifest() -> None:
    paths = sorted(LOADS.glob(MANIFEST_GLOB))
    assert [p.name for p in paths] == [MANIFEST_NAME], f"commit exactly {MANIFEST_NAME}"
    assert manifest_problems(json.loads(paths[0].read_text(encoding="utf-8"))) == []


def test_criterion_1_monid_cap_is_150_today() -> None:
    # spec 190, but 40 of the day's 200 free calls went to task 377 on 2026-12-30
    assert BASELINE["monid_calls_used_today"] == 40
    assert MAX_CALLS == 150


def test_criteria_1_to_5_queries_are_read_only() -> None:
    assert {name[:2] for name in QUERIES} == {"c1", "c2", "c4", "c5"}
    assert {name: p for name, sql in QUERIES.items() if (p := write_problems(sql))} == {}
    for key in DONE_KEYS:
        assert f" as {key}" in QUERIES["c4_done_criteria"]


# --- the committed baseline (real data) -----------------------------------------------


def test_baseline_is_consistent() -> None:
    creators = BASELINE["creators"]
    heavy = [c for c in creators if len(c["documents"]) >= 3]
    docs = [d for c in heavy for d in c["documents"]]
    assert len(creators) == BASELINE["content_creators"] - 20
    assert len(heavy) == START["d4_creators_with_3plus"]
    assert len(docs) == START["d4_documents"]
    assert sum(d[2] for d in docs) == START["d4_matched_documents"]
    assert (
        round(START["d4_matched_documents"] / START["d4_documents"], 4)
        == (START["d4_matched_share"])
    )
    every = [d for c in creators for d in c["documents"]]
    assert len({d[0] for d in every}) == len(every)
    assert len({d[1] for d in every}) == len(every) == len(KNOWN_VIDEOS)
    assert max(d[0] for d in every) <= BASELINE["max_document_id"]
    handles = [c["tiktok_handle"] for c in creators if c["tiktok_handle"]]
    assert len(set(handles)) == len(handles)


def test_baseline_is_short_of_both_targets() -> None:
    assert expected_shortfall(START) == {
        "d4_creators_with_3plus": 14,
        "d5_distinct_cafes_linked": 25,
    }


def test_pool_rule_on_real_creators() -> None:
    # run 1: 52 (1 own video) and 30 (0) yielded too little; 181, 184 had 1 document each
    assert "run 1" in (skip_reason(52) or "")
    assert "run 1" in (skip_reason(30) or "")
    assert skip_reason(42) == "already had 3 documents"  # reached 3 in run 1
    assert skip_reason(194) == "has no TikTok handle"  # YouTube-only promotion
    assert skip_reason(11) == "not a creator this opportunity added"  # rows 1-20
    assert skip_reason(56) == "not a creator this opportunity added"  # gap in the ids
    assert skip_reason(True) == "not a creator this opportunity added"
    assert skip_reason("59") == "not a creator this opportunity added"
    for cid in (21, 27, 36, 59, 181, 184):  # run-1 misses with yield, new promotions
        assert skip_reason(cid) is None


def test_sweep_pool_covers_every_eligible_creator_and_nothing_else() -> None:
    eligible = {
        c["id"]
        for c in BASELINE["creators"]
        if c["tiktok_handle"] and len(c["documents"]) < 3 and RUN1_YIELD.get(c["id"], 3) >= 3
    }
    assert {c["id"] for c in POOL} == eligible
    assert len(POOL) >= 30 - START["d4_creators_with_3plus"]  # enough to reach the target
    # every creator outside the pool is refused by the checker, one by one
    for c in BASELINE["creators"]:
        if c["id"] in eligible:
            continue
        m = _run(reached=1)
        m["creators"][0] |= {
            "id": c["id"],
            "tiktok_handle": c["tiktok_handle"],
            "documents_before": len(c["documents"]),
        }
        assert any(f"creator {c['id']}: " in p for p in manifest_problems(m)), c["id"]


# --- invented runs ---------------------------------------------------------------------


def _done(**changes: Any) -> dict[str, Any]:
    return {**START, **changes}


def _run(
    reached: int = 14,
    calls: int = 120,
    matched_new: int | None = None,
    cafes: int = 100,
    pool: list[dict[str, Any]] | None = None,
) -> Manifest:
    """An invented run: ``reached`` pool creators get to exactly 3 documents.

    ``matched_new`` of the new documents get a cafe mention (default: enough for 40%).
    """
    chosen = (pool or POOL)[:reached]
    creators = []
    serial = 0
    for c in chosen:
        old = len(c["documents"])
        new = []
        for _ in range(3 - old):
            serial += 1
            new.append(f"8{serial:018d}")
        creators.append(
            {
                "id": c["id"],
                "tiktok_handle": c["tiktok_handle"],
                "own_videos": 5,
                "documents_before": old,
                "video_ids": new,
                "documents_after": 3,
            }
        )
    added = sum(len(c["video_ids"]) for c in creators)
    old_matched = sum(d[2] for c in chosen for d in c["documents"])
    docs = START["d4_documents"] + 3 * len(chosen)
    if matched_new is None:
        needed = math.ceil(0.4 * docs)
        matched_new = max(0, needed - START["d4_matched_documents"] - old_matched)
    matched = START["d4_matched_documents"] + old_matched + matched_new
    after = _done(
        d4_creators_with_3plus=START["d4_creators_with_3plus"] + len(chosen),
        d4_documents=docs,
        d4_matched_documents=matched,
        d4_matched_share=round(matched / docs, 4),
        d5_distinct_cafes_linked=cafes,
    )
    short = expected_shortfall(after)
    m: Manifest = {
        "task": 379,
        "opportunity": 129,
        "run_at": "2026-12-30",
        "monid_calls": calls,
        "calls": {"searches": len(creators), "picks": calls - len(creators)},
        "stop_reason": "call_cap" if short else "targets_met",
        "creators": creators,
        "documents_added": added,
        "files": [FILE],
        "before": dict(START),
        "after": after,
        "shortfall": short,
    }
    if short:
        m |= {"monid_calls": MAX_CALLS, "calls": {"searches": 14, "picks": MAX_CALLS - 14}}
        m["third_batch"] = "15 more pool creators, about 90 Monid calls on a new day"
    return m


@pytest.fixture(autouse=True)
def _committed_files(
    request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    """Invented runs name ``FILE``; until the run commits it, point LOADS at a folder that
    has it. The committed-manifest test always reads the real folder."""
    if request.node.name == "test_criteria_1_to_5_committed_manifest":
        return
    if support.LOADS.joinpath(FILE).is_file():
        return
    (tmp_path / FILE).write_text("-- invented\n", encoding="utf-8")
    monkeypatch.setattr(support, "LOADS", tmp_path)


def test_criteria_2_and_3_accept_a_run_that_meets_the_targets() -> None:
    m = _run()
    assert m["after"]["d4_creators_with_3plus"] == 30
    assert m["after"]["d4_matched_share"] >= 0.4
    assert m["shortfall"] == {}
    assert manifest_problems(m) == []


def test_criteria_2_and_3_accept_a_stated_shortfall() -> None:
    m = _run(reached=10, cafes=90)
    assert m["shortfall"] == {"d4_creators_with_3plus": 4, "d5_distinct_cafes_linked": 10}
    assert manifest_problems(m) == []


def test_criterion_2_share_shortfall_is_stated() -> None:
    # 14 promoted creators with no document yet, none of their 42 new videos matched
    m = _run(matched_new=0, pool=[c for c in POOL if not c["documents"]])
    assert m["after"]["d4_matched_share"] == round(27 / 101, 4)
    assert set(m["shortfall"]) == {"d4_matched_share"}
    assert manifest_problems(m) == []
    # leaving it out is a problem
    assert any("shortfall" in p for p in manifest_problems(m | {"shortfall": {}}))


def test_criterion_1_boundaries() -> None:
    assert manifest_problems(_run(calls=MAX_CALLS)) == []
    over = _run(calls=MAX_CALLS + 1)
    assert any("up to 150" in p for p in manifest_problems(over))
    # the spec's 190 is not allowed today
    assert any("up to 150" in p for p in manifest_problems(_run(calls=190)))
    for bad in (150.0, "150", True, -1, None):
        assert any("monid_calls" in p for p in manifest_problems(_run() | {"monid_calls": bad}))


def test_criteria_2_and_3_target_boundaries() -> None:
    # 29 creators vs 30, 99 cafes vs 100: one short each
    assert expected_shortfall(_done(d4_creators_with_3plus=29, d5_distinct_cafes_linked=99)) == {
        "d4_creators_with_3plus": 1,
        "d5_distinct_cafes_linked": 1,
    }
    assert expected_shortfall(_done(d4_creators_with_3plus=30, d5_distinct_cafes_linked=100)) == {}
    met = _done(d4_creators_with_3plus=30, d4_matched_share=0.4, d5_distinct_cafes_linked=100)
    assert expected_shortfall(met) == {}
    assert expected_shortfall(met | {"d4_matched_share": 0.3999}) == {"d4_matched_share": 0.0001}


def _set(*path: str | int, to: object) -> Callable[[Manifest], None]:
    def change(m: Manifest) -> None:
        target: Any = m
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = to

    return change


def _drop(key: str) -> Callable[[Manifest], None]:
    return lambda m: m.pop(key)


_OLD_VIDEO = next(iter(sorted(KNOWN_VIDEOS)))


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        (_set("task", to=378), "wrong ids"),
        (_set("run_at", to="2026-12-29"), "later UTC day"),
        (_set("run_at", to=None), "later UTC day"),
        (_set("stop_reason", to="done"), "stop_reason: unknown"),
        (_set("stop_reason", to="call_cap"), "call_cap with calls to spare"),
        (_set("stop_reason", to="pool_exhausted"), "pool not exhausted"),
        (_set("monid_calls", to=119), "do not sum"),
        (_set("calls", "firecrawl", to=1), "calls: needs exactly"),
        (_set("calls", "searches", to=0), "fewer than one per creator"),
        (_set("creators", to=[]), "creators: empty"),
        (_set("creators", 0, "id", to=11), "not a creator this opportunity added"),
        (_set("creators", 0, "id", to=52), "run 1 handle search"),
        (_set("creators", 0, "id", to=49), "already had 3 documents"),
        (_set("creators", 0, "id", to=185), "no TikTok handle"),
        (_set("creators", 0, "tiktok_handle", to="someone"), "handle mismatch"),
        (_set("creators", 0, "tiktok_handle", to="@" + POOL[0]["tiktok_handle"]), "handle"),
        (_set("creators", 0, "tiktok_handle", to=POOL[0]["tiktok_handle"].upper()), "handle"),
        (_set("creators", 0, "tiktok_handle", to=POOL[0]["tiktok_handle"] + "\u200b"), "handle"),
        (_set("creators", 0, "documents_before", to=9), "documents_before is wrong"),
        (_set("creators", 0, "documents_before", to=True), "documents_before is wrong"),
        (_set("creators", 0, "documents_after", to=9), "before + loaded"),
        (_set("creators", 0, "own_videos", to=0), "loaded more than were found"),
        (_set("creators", 0, "video_ids", to="7123"), "before + loaded"),
        (_set("creators", 0, "video_ids", to=list("123456")), "more than 5 videos"),
        (_set("documents_added", to=0), "documents_added"),
        (_set("calls", "picks", to=0), "do not sum"),
        (_set("files", to=[]), "files:"),
        (_set("files", to=["2026-12-29_task378_harvest_run1_documents.sql"]), "files:"),
        (_set("files", to=[f"../{FILE}"]), "files:"),
        (_set("files", to=[f"{PREFIX}missing.sql"]), "files:"),
        (_set("before", "d5_distinct_cafes_linked", to=72), "committed baseline"),
        (_set("before", to={}), "before: needs exactly"),
        (_set("after", "d4_matched_share", to=0.99), "is not matched / documents"),
        (_set("after", "d4_matched_share", to="0.45"), "not a number from 0 to 1"),
        (_set("after", "d4_matched_documents", to=10**6), "more than d4_documents"),
        (_set("after", "d4_creators_with_3plus", to=31), "baseline + reached"),
        (_set("after", "d1_creators", to=151), "cannot change it"),
        (_set("after", "d2_scored_candidates", to=700), "cannot change it"),
        (_set("after", "d1_duplicate_handles", to=1), "must be 0"),
        (_set("after", "d3_unlinked_tiktok_documents", to=2), "must be 0"),
        (_set("after", "d6_paid_credits", to=1), "must be 0"),
        (_set("after", "d6_instagram_only_unlinked", to=1), "must be 0"),
        (_set("after", "d5_distinct_cafes_linked", to=99), "shortfall: must be exactly"),
        (_set("shortfall", to=None), "shortfall: must be exactly"),
        (_set("shortfall", to={"d5_distinct_cafes_linked": 0}), "shortfall: must be exactly"),
        (_drop("after"), "after: needs exactly"),
    ],
)
def test_checker_rejects_a_contradiction(change: Callable[[Manifest], None], problem: str) -> None:
    manifest = copy.deepcopy(_run())
    change(manifest)
    found = manifest_problems(manifest)
    assert any(problem in p for p in found), found


@pytest.mark.parametrize(
    "videos",
    [
        [7123],  # an int, not a string
        [" 7123"],  # whitespace
        ["\u0667\u0661\u0662"],  # Arabic-Indic digits: isdigit() but not ASCII
        ["７１２"],  # full-width digits
        [""],  # empty
        ["7123", "7123"],  # repeated
        [_OLD_VIDEO],  # already a document (of any creator)
    ],
)
def test_checker_rejects_bad_video_ids(videos: list[object]) -> None:
    m = copy.deepcopy(_run())
    c = m["creators"][0]
    c["video_ids"] = videos
    c["documents_after"] = c["documents_before"] + len(videos)
    found = manifest_problems(m)
    assert any("video_ids" in p for p in found), found


def test_checker_rejects_one_video_loaded_for_two_creators() -> None:
    m = copy.deepcopy(_run())
    m["creators"][1]["video_ids"][0] = m["creators"][0]["video_ids"][0]
    assert any("video_ids: repeated" in p for p in manifest_problems(m))


def test_checker_rejects_a_creator_searched_twice() -> None:
    m = copy.deepcopy(_run())
    m["creators"].append(copy.deepcopy(m["creators"][0]) | {"video_ids": []})
    assert any("repeated" in p for p in manifest_problems(m))


def test_targets_met_must_stop_with_targets_met_and_short_must_not() -> None:
    met = _run()
    assert any("every target is met" in p for p in manifest_problems(met | {"stop_reason": "x"}))
    assert any(
        "every target is met" in p
        for p in manifest_problems(met | {"stop_reason": "pool_exhausted"})
    )
    short = _run(reached=10, cafes=90)
    assert any(
        "targets_met but a target is short" in p
        for p in manifest_problems(short | {"stop_reason": "targets_met"})
    )
    for note in (None, "", "   "):
        assert any("third_batch" in p for p in manifest_problems(short | {"third_batch": note}))


def test_pool_exhausted_is_accepted_only_when_every_pool_creator_was_searched(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The real pool (102 creators) cannot be exhausted in 150 calls; pin the rule on 10.
    small = POOL[:10]
    monkeypatch.setattr(support, "POOL", small)
    m = _run(reached=10, cafes=90, pool=small)
    m |= {"stop_reason": "pool_exhausted"}
    assert manifest_problems(m) == []
    m["creators"] = m["creators"][:9]
    m["documents_added"] = sum(len(c["video_ids"]) for c in m["creators"])
    m["after"] = m["after"] | {
        "d4_creators_with_3plus": START["d4_creators_with_3plus"] + 9,
        "d4_documents": START["d4_documents"] + 27,
    }
    m["after"]["d4_matched_share"] = round(
        m["after"]["d4_matched_documents"] / m["after"]["d4_documents"], 4
    )
    m["shortfall"] = expected_shortfall(m["after"])
    assert any("pool not exhausted" in p for p in manifest_problems(m))


def test_creators_with_no_video_loaded_count_but_do_not_reach() -> None:
    m = copy.deepcopy(_run())
    extra = POOL[14]
    m["creators"].append(
        {
            "id": extra["id"],
            "tiktok_handle": extra["tiktok_handle"],
            "own_videos": 3,
            "documents_before": len(extra["documents"]),
            "video_ids": [],
            "documents_after": len(extra["documents"]),
        }
    )
    m["calls"] = {"searches": 15, "picks": m["monid_calls"] - 15}
    assert manifest_problems(m) == []
    assert CREATORS[extra["id"]]["tiktok_handle"] == extra["tiktok_handle"]


def test_empty_manifest_is_rejected() -> None:
    assert manifest_problems({}) != []
