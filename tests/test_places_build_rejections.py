"""Review round 1 of task 468: a rejection holds for the id a cafe ends up with.

A new cafe takes the id of its lowest key, so a key linked late can change the id. These
tests cover rejections naming an id the cafe only gets that way. Helpers come from the
acceptance tests in ``tests/test_places_build.py``.
"""

from __future__ import annotations

import random
from typing import Any

import pytest

from pipeline.places.candidate import CafeCandidate
from tests.load_prep_support import cand
from tests.test_places_build import (
    Key,
    _anchor,
    _check,
    _ckey,
    _decision,
    _dohmh,
    _links,
    _new_id,
    _ov,
    _reviews,
    _run,
)

SWEEP_CASES = 2000


def _id(source_id: str) -> int:
    return _new_id("overture", source_id)


def _rules(out: Any) -> dict[tuple[str, int | None], object]:
    return {(r.source_id, r.candidate_cafe_id): r.reasons.get("rule") for r in out.reviews}


# --- the reviewer's repros -------------------------------------------------------------


def test_a_merged_key_is_not_linked_to_the_final_id_it_was_rejected_for() -> None:
    landed = [
        cand("a", "Cafe Lumen"),
        cand("b", "Cafe Lumen", north_m=1),
        cand("m", "Else", north_m=3000),
    ]
    decisions = [_decision(_ov("m"), _id("b"), "merged"), _decision(_ov("m"), _id("a"), "rejected")]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): _id("a"), _ov("b"): _id("a"), _ov("m"): None}
    assert _rules(out) == {("m", None): "decision_conflict"}


def test_b_a_lower_merged_key_does_not_pull_in_a_key_that_rejected_it() -> None:
    landed = [
        cand("a", "Other Name", north_m=3000),
        cand("b", "Cafe Lumen"),
        cand("c", "Cafe Lumen", north_m=1),
    ]
    decisions = [_decision(_ov("c"), _id("a"), "rejected"), _decision(_ov("a"), _id("b"), "merged")]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): _id("a"), _ov("b"): _id("a"), _ov("c"): None}
    assert _rules(out) == {("c", None): "decision_conflict"}


def test_c_no_review_against_the_final_id_the_key_was_rejected_for() -> None:
    landed = [
        cand("a", "Other Name", north_m=3000),
        cand("b", "Cafe Lumen"),
        cand("c", "Cafe Lumen", north_m=150),
    ]
    merge = _decision(_ov("a"), _id("b"), "merged")
    assert (_ov("c"), _id("a")) in _reviews(
        _run(landed, decisions=[merge, _decision(_ov("c"), 5, "rejected")])
    )
    out = _run(landed, decisions=[merge, _decision(_ov("c"), _id("a"), "rejected")])
    _check(out)
    assert _links(out) == {_ov("a"): _id("a"), _ov("b"): _id("a"), _ov("c"): None}
    assert _rules(out) == {("c", None): "decision_conflict"}


# --- the same cause, other shapes ------------------------------------------------------


@pytest.mark.parametrize("also_new", [False, True])
def test_the_key_a_cafe_was_made_from_stays_and_the_merged_one_is_held(also_new: bool) -> None:
    landed = [cand("a", "Other Name", north_m=3000), cand("b", "Cafe Lumen")]
    decisions = [_decision(_ov("b"), _id("a"), "rejected"), _decision(_ov("a"), _id("b"), "merged")]
    if also_new:
        decisions.append(_decision(_ov("b"), None, "new"))
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): None, _ov("b"): _id("b")}
    assert _rules(out) == {("a", None): "decision_conflict"}


def test_a_new_key_rejected_for_its_own_id_is_held() -> None:
    decisions = [_decision(_ov("a"), None, "new"), _decision(_ov("a"), _id("a"), "rejected")]
    out = _run([cand("a", "Cafe Lumen")], decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): None}


def test_a_key_merged_through_a_key_that_is_taken_out_is_held_too() -> None:
    # x was merged with c's cafe; c leaves b's cafe, so nothing ties x to b any more.
    landed = [
        cand("a", "Other Name", north_m=3000),
        cand("b", "Cafe Lumen"),
        cand("c", "Cafe Lumen", north_m=1),
        cand("x", "Else", north_m=6000),
    ]
    decisions = [
        _decision(_ov("c"), _id("a"), "rejected"),
        _decision(_ov("a"), _id("b"), "merged"),
        _decision(_ov("x"), _id("c"), "merged"),
    ]
    out = _run(landed, decisions=decisions)
    _check(out)
    links = _links(out)
    assert (links[_ov("c")], links[_ov("x")]) == (None, None)
    assert links[_ov("a")] == links[_ov("b")] == _id("a")
    assert _rules(out)[("x", None)] == "merged_target_missing"


def test_merged_with_the_cafes_own_id_wins_over_a_rejected_older_id() -> None:
    landed = [
        cand("a", "Cafe Lumen"),
        cand("b", "Cafe Lumen", north_m=1),
        cand("m", "Else", north_m=3000),
    ]
    decisions = [_decision(_ov("m"), _id("a"), "merged"), _decision(_ov("m"), _id("b"), "rejected")]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert set(_links(out).values()) == {_id("a")}
    assert not out.reviews


def test_merged_with_the_cafes_own_id_links_though_its_first_key_rejected_the_other() -> None:
    landed = [cand("a", "Cafe Lumen"), cand("b", "Else", north_m=3000)]
    decisions = [_decision(_ov("a"), _id("b"), "rejected"), _decision(_ov("b"), _id("a"), "merged")]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): _id("a"), _ov("b"): _id("a")}
    assert not out.reviews


def test_a_lower_key_that_is_held_does_not_cost_a_higher_key_its_merge() -> None:
    # a is held for its own rejection, so the cafe keeps the id m was merged with.
    landed = [
        cand("a", "Else", north_m=3000),
        cand("b", "Cafe Lumen"),
        cand("m", "Else", north_m=6000),
    ]
    decisions = [
        _decision(_ov("a"), _id("b"), "merged"),
        _decision(_ov("a"), _id("a"), "rejected"),
        _decision(_ov("m"), _id("b"), "merged"),
        _decision(_ov("m"), _id("a"), "rejected"),
    ]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): None, _ov("b"): _id("b"), _ov("m"): _id("b")}


def test_a_matched_key_is_settled_before_a_merged_one_is_judged() -> None:
    # a leaves b's cafe (it rejected the permit's id) and the permit goes with it, so the
    # cafe is b's again: the one c was merged with.
    landed = [
        cand("a", "Cafe Lumen", confidence=0.1),
        cand("b", "Cafe Lumen", confidence=0.8),
        cand("c", "Else", north_m=3000),
    ]
    permit = ("dohmh", "1")
    decisions = [
        _decision(_ov("a"), _new_id(*permit), "rejected"),
        _decision(permit, _id("a"), "merged"),
        _decision(_ov("b"), _id("c"), "rejected"),
        _decision(_ov("c"), _id("b"), "merged"),
    ]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "OTHER", north_m=6000)])
    _check(out)
    assert _links(out) == {
        permit: None,
        _ov("a"): None,
        _ov("b"): _id("b"),
        _ov("c"): _id("b"),
    }


def test_a_merged_conflict_is_not_reviewed_against_a_rejected_final_id() -> None:
    # The permit would be the cafe's lowest key, but it is only reviewed against it.
    permit = ("dohmh", "1")
    decisions = [
        _decision(_ov("a"), _id("b"), "merged"),
        _decision(permit, _id("b"), "merged"),
        _decision(permit, _new_id(*permit), "merged"),
        _decision(permit, _id("a"), "rejected"),
    ]
    landed = [cand("a", "Else", north_m=3000), cand("b", "Cafe Lumen")]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "OTHER", north_m=6000)])
    _check(out)
    assert _links(out) == {permit: None, _ov("a"): _id("a"), _ov("b"): _id("a")}
    assert (permit, _id("a")) not in _reviews(out)


# --- sweep -----------------------------------------------------------------------------


def _random_case(rng: random.Random) -> tuple[list[CafeCandidate], dict[Key, int], list[Any], Any]:
    spots = (0, 1, 2, 150, 3000)
    names = ("Cafe Lumen", "Cafe Lumen", "Quiet Corner")
    landed = [
        cand(
            s, rng.choice(names), north_m=rng.choice(spots), confidence=rng.choice((0.9, 0.8, 0.1))
        )
        for s in "abcde"[: rng.randint(2, 5)]
    ]
    if rng.random() < 0.4:
        landed.append(
            cand(
                "node/1",
                rng.choice(names),
                north_m=rng.choice(spots),
                source="osm",
                confidence=None,
                category="cafe",
            )
        )
    dohmh = [
        _dohmh(camis, rng.choice(names).upper(), north_m=rng.choice(spots))
        for camis in ("1", "2")
        if rng.random() < 0.25
    ]
    keys = [*map(_ckey, landed), *(("dohmh", r.camis) for r in dohmh)]
    identity = {k: rng.choice((1, 2)) for k in keys if rng.random() < 0.12}
    targets = [_new_id(*k) for k in keys] + sorted(set(identity.values()))
    chosen: dict[tuple[Key, int | None], str] = {}
    for _ in range(rng.randint(1, 6)):
        key, kind = (
            rng.choice(keys),
            rng.choice(("rejected", "rejected", "merged", "merged", "new")),
        )
        candidate = None if kind == "new" else rng.choice(targets)
        if kind == "rejected" and rng.random() < 0.05:
            candidate = None
        chosen.setdefault((key, candidate), kind)
    decisions = [_decision(k, candidate, kind) for (k, candidate), kind in chosen.items()]
    return landed, identity, decisions, dohmh


def test_sweep_no_key_ends_at_an_id_it_was_rejected_for() -> None:
    held = 0
    for seed in range(SWEEP_CASES):
        rng = random.Random(seed)
        landed, identity, decisions, dohmh = _random_case(rng)
        out = _run(landed, identity, decisions, dohmh=dohmh)
        _check(out)
        links, reviews = _links(out), _reviews(out)
        merged: dict[Key, set[int]] = {}
        rejected: dict[Key, set[int | None]] = {}
        kinds = {((d.source, d.source_id), d.decision) for d in decisions}
        for d in decisions:
            key = (d.source, d.source_id)
            if key in identity:
                assert links[key] == identity[key], f"seed {seed}"
            elif d.decision == "merged":
                merged.setdefault(key, set()).add(d.candidate_cafe_id)
            elif d.decision == "rejected":
                rejected.setdefault(key, set()).add(d.candidate_cafe_id)
                assert d.candidate_cafe_id is None or links.get(key) != d.candidate_cafe_id, (
                    f"seed {seed}: {key} is linked to a cafe it was rejected for"
                )
                assert (key, d.candidate_cafe_id) not in reviews, f"seed {seed}: {key}"
        for key, targets in merged.items():
            cafe_id = links.get(key)
            if cafe_id is not None:
                others = {_new_id(*k) for k, i in links.items() if i == cafe_id and k != key}
                assert targets & {cafe_id, *others}, f"seed {seed}: {key} has no tie to its cafe"
            # Merged with one cafe of the output: linked to it. (A lower key would have
            # given the cafe its own id, so there the target is gone or in conflict.)
            (target, *more) = sorted(targets)
            names = {_new_id(*k): k for k in links}
            if more or target not in links.values() or (key, "new") in kinds:
                continue
            if target in identity.values() or _anchor([names[target], key]) != key:
                # Task 490: a target named by a key that is itself merged may be missed only
                # by a key at odds with a key of that cafe, and that key is held for it.
                chained = target not in identity.values() and names[target] in merged
                no = rejected.get(key, set())
                if chained and any(
                    _new_id(*m) in no or _new_id(*key) in rejected.get(m, set())
                    for m, i in links.items()
                    if i == target
                ):
                    if cafe_id != target:
                        note = f"seed {seed}: {key}"
                        assert cafe_id is None, note
                        if None not in no:
                            rules = [
                                (r.candidate_cafe_id, r.reasons.get("rule"))
                                for r in out.reviews
                                if (r.source, r.source_id) == key
                            ]
                            assert rules == [(None, "decision_conflict")], note
                    continue
                assert cafe_id == target, f"seed {seed}: {key} is not linked to its merged cafe"
        held += "decision_conflict" in _rules(out).values()
        for _ in range(2):
            again = _run(
                rng.sample(landed, len(landed)),
                dict(rng.sample(sorted(identity.items()), len(identity))),
                rng.sample(decisions, len(decisions)),
                dohmh=rng.sample(dohmh, len(dohmh)),
            )
            assert repr(again) == repr(out), f"seed {seed}: the order of the inputs matters"
    assert held > 20, "the sweep must reach the cases it is about"
