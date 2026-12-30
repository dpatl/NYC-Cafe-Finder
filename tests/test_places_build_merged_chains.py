"""Acceptance tests for task 490: ``merged`` decisions that name another ``merged`` key.

A ``merged`` decision may name an id a cafe has only because of another ``merged`` key.
Such a chained key is linked last and only ever adds to a cafe: at odds with a key already
there, it is the one held. The keys of a cycle, and the keys that lead into one, have no
cafe at the end: each is held with a null-candidate review. Helpers come from the
acceptance tests of task 468 (``tests/test_places_build.py``).

The sweep of criterion 5 is in ``tests/test_places_build_rejections.py``.
"""

from __future__ import annotations

import itertools
import random
from collections.abc import Mapping, Sequence
from typing import Any

import pytest

from pipeline.places.candidate import CafeCandidate
from tests.load_prep_support import cand
from tests.test_places_build import (
    Key,
    _anchor,
    _cafes,
    _check,
    _ckey,
    _decision,
    _dohmh,
    _links,
    _new_id,
    _ov,
    _recorded,
    _recorded_dohmh,
    _reviews,
    _run,
)
from tests.test_places_build_rejections import SWEEP_CASES, _random_case

PERMIT: Key = ("dohmh", "1")


def _far(source_id: str, n: int, **fields: Any) -> CafeCandidate:
    """A record that matches nothing else: its own name, 3 km from the next one."""
    return cand(source_id, f"Name{source_id} Only{n}", north_m=3000 * n, **fields)


def _merge(key: Key, target: Key) -> Any:
    return _decision(key, _new_id(*target), "merged")


def _reject(key: Key, target: Key) -> Any:
    return _decision(key, _new_id(*target), "rejected")


def _held(out: Any) -> dict[Key, list[tuple[int | None, object]]]:
    """Every review of every key: its candidate and its rule."""
    held: dict[Key, list[tuple[int | None, object]]] = {}
    for r in out.reviews:
        held.setdefault((r.source, r.source_id), []).append(
            (r.candidate_cafe_id, r.reasons.get("rule"))
        )
    return held


CONFLICT = [(None, "decision_conflict")]
MISSING = [(None, "merged_target_missing")]


def _end(key: Key, target_of: Mapping[Key, Key]) -> Key | None:
    """The key a chain ends at, or None when it runs into a cycle."""
    seen: set[Key] = set()
    while key in target_of:
        if key in seen:
            return None
        seen.add(key)
        key = target_of[key]
    return key


# --- criterion 1: chains ---------------------------------------------------------------


def test_criterion_1_repro_a_key_merged_with_an_id_another_merged_key_gives() -> None:
    landed = [cand("a", "Cafe Lumen"), cand("c", "Other", north_m=3000)]
    decisions = [_merge(PERMIT, _ov("a")), _merge(_ov("c"), PERMIT)]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "ELSE", north_m=6000)])
    _check(out)
    assert _links(out) == dict.fromkeys((_ov("a"), PERMIT, _ov("c")), _new_id(*PERMIT))
    assert not out.reviews


@pytest.mark.parametrize("order", list(itertools.permutations("abcd")))
def test_criterion_1_three_merged_keys_link_to_the_final_id(order: tuple[str, ...]) -> None:
    # Whatever the key order along the chain, the cafe is named by its lowest key.
    base, *chain = order
    landed = [_far(s, n) for n, s in enumerate("abcd")]
    decisions = [_merge(_ov(k), _ov(t)) for k, t in zip(chain, [base, *chain[:-1]], strict=True)]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov(s): _new_id(*_ov("a")) for s in "abcd"}
    assert not out.reviews


def test_criterion_1_a_chain_through_all_three_sources() -> None:
    node: Key = ("osm", "node/1")
    landed = [
        _far("b", 0),
        _far("c", 1),
        _far("node/1", 2, source="osm", confidence=None, category="cafe"),
    ]
    decisions = [_merge(node, _ov("b")), _merge(PERMIT, node), _merge(_ov("c"), PERMIT)]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "ELSE", north_m=9000)])
    _check(out)
    assert _links(out) == dict.fromkeys((_ov("b"), node, PERMIT, _ov("c")), _new_id(*PERMIT))
    assert not out.reviews


def test_criterion_1_several_keys_merged_through_the_same_merged_key() -> None:
    landed = [_far(s, n) for n, s in enumerate("abcde")]
    decisions = [_merge(_ov("b"), _ov("a")), *(_merge(_ov(s), _ov("b")) for s in "cde")]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert set(_links(out).values()) == {_new_id(*_ov("a"))}
    assert not out.reviews


def test_criterion_1_a_very_long_chain() -> None:
    # Each key names the next higher one, so key order is the worst order to link in.
    names = [f"k{n:04d}" for n in range(1200)]
    landed = [cand(s, "Cafe Lumen") for s in names]
    decisions = [_merge(_ov(k), _ov(t)) for k, t in itertools.pairwise(names)]
    links = _links(_run(landed, decisions=decisions))
    assert len(links) == len(names)
    assert set(links.values()) == {_new_id(*_ov(names[0]))}


def test_criterion_1_a_chain_to_a_key_that_is_not_landed_is_held() -> None:
    landed = [_far(s, n) for n, s in enumerate("abc")]
    decisions = [_merge(_ov("b"), _ov("gone")), _merge(_ov("c"), _ov("b"))]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): _new_id(*_ov("a")), _ov("b"): None, _ov("c"): None}
    assert _held(out) == {_ov("b"): MISSING, _ov("c"): MISSING}


def test_criterion_1_a_key_of_a_pinned_cafe_gives_it_no_second_id() -> None:
    # Module rule kept from task 468: a pinned cafe goes by its pinned id only.
    landed = [_far(s, n) for n, s in enumerate("abc")]
    decisions = [_decision(_ov("b"), 1, "merged"), _merge(_ov("c"), _ov("b"))]
    out = _run(landed, {_ov("a"): 1}, decisions)
    _check(out)
    assert _links(out) == {_ov("a"): 1, _ov("b"): 1, _ov("c"): None}
    assert _held(out) == {_ov("c"): MISSING}


def test_criterion_1_two_targets_through_a_chain_get_a_review_each() -> None:
    # c names the cafe of a (through b) and the cafe of z: held against both, and d with it.
    landed = [_far(s, n) for n, s in enumerate("abcdz")]
    decisions = [
        _merge(_ov("b"), _ov("a")),
        _merge(_ov("c"), _ov("b")),
        _merge(_ov("c"), _ov("z")),
        _merge(_ov("d"), _ov("c")),
    ]
    out = _run(landed, decisions=decisions)
    _check(out)
    links = _links(out)
    assert links[_ov("a")] == links[_ov("b")] == _new_id(*_ov("a"))
    assert (links[_ov("c")], links[_ov("d")]) == (None, None)
    assert _reviews(out) == {
        (_ov("c"), _new_id(*_ov("a"))),
        (_ov("c"), _new_id(*_ov("z"))),
        (_ov("d"), None),
    }
    assert {rule for _, rule in _held(out)[_ov("c")]} == {"merged_conflict"}


def test_criterion_1_merged_and_new_is_reviewed_against_a_cafe_reached_by_a_chain() -> None:
    # Only the chained permit gives the cafe the id d names, and d can never link itself.
    landed = [_far(s, n) for n, s in enumerate("abd")]
    decisions = [
        _merge(_ov("b"), _ov("a")),
        _merge(PERMIT, _ov("b")),
        _merge(_ov("d"), PERMIT),
        _decision(_ov("d"), None, "new"),
    ]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "ELSE", north_m=12000)])
    _check(out)
    final = _new_id(*PERMIT)
    assert _links(out) == {**dict.fromkeys((_ov("a"), _ov("b"), PERMIT), final), _ov("d"): None}
    assert _held(out) == {_ov("d"): [(final, "merged_conflict")]}


# --- criterion 2: a chained key never evicts another -----------------------------------


def test_criterion_2_the_reviewers_repro() -> None:
    landed = [cand("a", "Cafe Lumen"), cand("c", "Other", north_m=3000)]
    decisions = [_merge(_ov("c"), _ov("a")), _merge(PERMIT, _ov("c")), _reject(_ov("c"), PERMIT)]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "ELSE", north_m=6000)])
    _check(out)
    final = _new_id(*_ov("a"))
    assert _links(out) == {_ov("a"): final, _ov("c"): final, PERMIT: None}
    assert _held(out) == {PERMIT: CONFLICT}


def test_criterion_2_seed_268_of_the_sweep() -> None:
    landed, identity, decisions, dohmh = _random_case(random.Random(268))
    out = _run(landed, identity, decisions, dohmh=dohmh)
    _check(out)
    links = _links(out)
    assert links[_ov("a")] is not None
    assert links[_ov("a")] == links[_ov("b")] == links[_ov("d")]
    assert links[("osm", "node/1")] is None
    assert _held(out)[("osm", "node/1")] == CONFLICT


def test_criterion_2_of_two_chained_keys_at_odds_the_lower_one_joins() -> None:
    # e hangs on d, which is held, so e has no cafe to join.
    landed = [_far(s, n) for n, s in enumerate("abcde")]
    decisions = [
        _merge(_ov("b"), _ov("a")),
        _merge(_ov("c"), _ov("b")),
        _merge(_ov("d"), _ov("b")),
        _reject(_ov("c"), _ov("d")),
        _merge(_ov("e"), _ov("d")),
    ]
    want: Any = None
    for order in itertools.permutations(decisions):
        out = _run(landed, decisions=order)
        want = want or out
        assert repr(out) == repr(want)
    _check(want)
    final = _new_id(*_ov("a"))
    assert _links(want) == {**{_ov(s): final for s in "abc"}, _ov("d"): None, _ov("e"): None}
    assert _held(want) == {_ov("d"): CONFLICT, _ov("e"): MISSING}


# --- criterion 3: a rejection holds a chained key --------------------------------------


def test_criterion_3_a_chained_key_that_names_the_final_id_is_held() -> None:
    landed = [cand("a", "Cafe Lumen"), cand("c", "Other", north_m=3000)]
    decisions = [_merge(PERMIT, _ov("a")), _merge(_ov("c"), PERMIT), _reject(_ov("c"), _ov("a"))]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "ELSE", north_m=6000)])
    _check(out)
    final = _new_id(*PERMIT)
    assert _links(out) == {PERMIT: final, _ov("a"): final, _ov("c"): None}
    assert _held(out) == {_ov("c"): CONFLICT}


@pytest.mark.parametrize("chained", ["c", "0"])
@pytest.mark.parametrize(
    ("who", "whom"), [("chained", "a"), ("chained", "n"), ("a", "chained"), ("n", "chained")]
)
def test_criterion_3_either_side_may_have_rejected_the_other(
    chained: str, who: str, whom: str
) -> None:
    # a is the key the cafe was made from, n is matched with it, b is merged into it. The
    # chained key is held whether it would sort last ("c") or give the final id ("0").
    landed = [
        cand("a", "Cafe Lumen"),
        cand("n", "Cafe Lumen", north_m=1),
        _far("b", 1),
        _far(chained, 2),
        _far("x", 3),
    ]
    names = {"a": _ov("a"), "n": _ov("n"), "chained": _ov(chained)}
    decisions = [
        _merge(_ov("b"), _ov("a")),
        _merge(_ov(chained), _ov("b")),
        _merge(_ov("x"), _ov(chained)),
        _reject(names[who], names[whom]),
    ]
    out = _run(landed, decisions=decisions)
    _check(out)
    final = _new_id(*_ov("a"))
    want = {**{_ov(s): final for s in "anb"}, _ov(chained): None, _ov("x"): None}
    assert _links(out) == want
    assert _held(out) == {_ov(chained): CONFLICT, _ov("x"): MISSING}


def test_criterion_3_a_held_key_with_a_null_rejection_needs_no_review() -> None:
    landed = [_far(s, n) for n, s in enumerate("abc")]
    decisions = [
        _merge(_ov("b"), _ov("a")),
        _merge(_ov("c"), _ov("b")),
        _reject(_ov("c"), _ov("a")),
        _decision(_ov("c"), None, "rejected"),
    ]
    out = _run(landed, decisions=decisions)
    _check(out)
    links = _links(out)
    assert links[_ov("a")] == links[_ov("b")] == _new_id(*_ov("a"))
    assert links.get(_ov("c")) is None


def test_criterion_3_a_rejection_of_another_cafe_does_not_hold_a_chained_key() -> None:
    landed = [_far(s, n) for n, s in enumerate("abcz")]
    decisions = [
        _merge(_ov("b"), _ov("a")),
        _merge(_ov("c"), _ov("b")),
        _reject(_ov("c"), _ov("z")),
        _reject(_ov("z"), _ov("c")),
    ]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert {_links(out)[_ov(s)] for s in "abc"} == {_new_id(*_ov("a"))}
    assert not out.reviews


def test_criterion_3_a_direct_key_rejected_for_the_final_id_takes_its_followers_along() -> None:
    landed = [_far(s, n) for n, s in enumerate("abcx")]
    decisions = [
        _merge(_ov("a"), _ov("b")),
        _merge(_ov("c"), _ov("b")),
        _merge(_ov("x"), _ov("c")),
        _decision(_ov("c"), _new_id(*_ov("a")), "rejected"),
    ]
    out = _run(landed, decisions=decisions)
    _check(out)
    final = _new_id(*_ov("a"))
    # x was tied to the cafe only through c, so it goes with c.
    assert _links(out) == {_ov("a"): final, _ov("b"): final, _ov("c"): None, _ov("x"): None}
    assert _held(out) == {_ov("c"): CONFLICT, _ov("x"): MISSING}


def test_criterion_3_the_end_of_a_chain_rejected_for_the_id_a_middle_key_gives() -> None:
    # The permit gives the cafe its final id; d rejected exactly that one.
    landed = [_far(s, n) for n, s in enumerate("acd")]
    decisions = [
        _merge(PERMIT, _ov("a")),
        _merge(_ov("c"), PERMIT),
        _merge(_ov("d"), _ov("c")),
        _decision(_ov("d"), _new_id(*PERMIT), "rejected"),
    ]
    out = _run(landed, decisions=decisions, dohmh=[_dohmh("1", "ELSE", north_m=12000)])
    _check(out)
    final = _new_id(*PERMIT)
    assert _links(out) == {PERMIT: final, _ov("a"): final, _ov("c"): final, _ov("d"): None}
    assert _held(out) == {_ov("d"): CONFLICT}


# --- criterion 4: cycles ---------------------------------------------------------------


@pytest.mark.parametrize("size", [1, 2, 3, 4])
def test_criterion_4_every_key_of_a_cycle_is_held(size: int) -> None:
    # Same name and place as a real cafe: a held key must not be matched to it either.
    # t leads into the cycle and u into t.
    ring = "bcde"[:size]
    landed = [cand(s, "Cafe Lumen") for s in "a" + ring + "tu"]
    decisions = [_merge(_ov(k), _ov(t)) for k, t in zip(ring, ring[1:] + ring[:1], strict=True)]
    decisions += [_merge(_ov("t"), _ov(ring[-1])), _merge(_ov("u"), _ov("t"))]
    out = _run(landed, decisions=decisions)
    _check(out)
    held = ring + "tu"
    assert _links(out) == {_ov("a"): _new_id(*_ov("a")), **{_ov(s): None for s in held}}
    assert _held(out) == {_ov(s): MISSING for s in held}
    rng = random.Random(size)
    for _ in range(20):
        again = _run(
            rng.sample(landed, len(landed)), decisions=rng.sample(decisions, len(decisions))
        )
        assert repr(again) == repr(out)


def test_criterion_4_a_cycle_a_tail_into_it_and_a_chain_in_any_order() -> None:
    # b <-> permit is the cycle, c leads into it; e -> d -> a is a chain that must link.
    landed = [_far(s, n) for n, s in enumerate("abcde")]
    dohmh = [_dohmh("1", "ELSE", north_m=18000)]
    decisions = [
        _merge(_ov("b"), PERMIT),
        _merge(PERMIT, _ov("b")),
        _merge(_ov("c"), _ov("b")),
        _merge(_ov("d"), _ov("a")),
        _merge(_ov("e"), _ov("d")),
    ]
    want = _run(landed, decisions=decisions, dohmh=dohmh)
    _check(want)
    held = {_ov("b"), PERMIT, _ov("c")}
    assert _links(want) == {
        **{_ov(s): _new_id(*_ov("a")) for s in "ade"},
        **dict.fromkeys(held),
    }
    assert _held(want) == dict.fromkeys(held, MISSING)
    rng = random.Random(490)
    for order in itertools.permutations(decisions):
        again = _run(rng.sample(landed, len(landed)), decisions=order, dohmh=dohmh)
        assert repr(again) == repr(want)


# --- criteria 1 and 4: sweeps against an independent oracle -------------------------------


def _assert_follows(
    out: Any, target_of: Mapping[Key, Key], base: Mapping[Key, int | None], note: str
) -> tuple[int, int]:
    """Compare with following each target by hand. ``base``: the links without merged keys."""
    groups: dict[int, set[Key]] = {}
    held: set[Key] = set()
    for key, cafe_id in base.items():
        if cafe_id is not None:
            groups.setdefault(cafe_id, set()).add(key)
    for key in target_of:
        end = _end(key, target_of)
        cafe_id = None if end is None else base.get(end)  # no row: no cafe to join
        if cafe_id is None:
            held.add(key)
        else:
            groups[cafe_id].add(key)
    want: dict[Key, int | None] = {k: _new_id(*_anchor(g)) for g in groups.values() for k in g}
    want.update(dict.fromkeys(held))
    want.update({k: None for k, cafe_id in base.items() if cafe_id is None})
    links = _links(out)
    assert links == want, f"{note}: { ({k for k in want if links.get(k) != want[k]}) }"
    got = {(k, i) for k, i in _reviews(out) if k in target_of}
    assert got == {(k, None) for k in held}, note
    chained = sum(t in target_of and k not in held for k, t in target_of.items())
    return chained, len(held)


def _random_targets(rng: random.Random, keys: Sequence[Key], share: float) -> dict[Key, Key]:
    return {k: rng.choice(keys) for k in keys if rng.random() < share}


def test_sweep_random_merged_graphs() -> None:
    chained = held = 0
    for seed in range(400):
        rng = random.Random(seed)
        landed = [_far(s, n) for n, s in enumerate("abcdef"[: rng.randint(2, 6)])]
        dohmh = [_dohmh(c, f"PERMIT{c} ONLY", north_m=30000 + 3000 * int(c)) for c in "12"]
        keys = [*map(_ckey, landed), *(("dohmh", r.camis) for r in dohmh)]
        target_of = _random_targets(rng, keys, 0.7)
        decisions = [_merge(k, t) for k, t in target_of.items()]
        out = _run(landed, decisions=decisions, dohmh=dohmh)
        _check(out)
        base = {k: _new_id(*k) for k in keys if k not in target_of}
        more, stuck = _assert_follows(out, target_of, base, f"seed {seed}")
        chained, held = chained + more, held + stuck
        again = _run(
            rng.sample(landed, len(landed)),
            decisions=rng.sample(decisions, len(decisions)),
            dohmh=rng.sample(dohmh, len(dohmh)),
        )
        assert repr(again) == repr(out), f"seed {seed}: the order of the inputs matters"
    assert chained > 200 and held > 200, "the sweep must reach chains and cycles"


@pytest.mark.parametrize("seed", range(4))
def test_sweep_random_merges_over_the_recorded_records(seed: int) -> None:
    # The recorded East Village input: matched, reviewed and new keys as merge targets.
    rng = random.Random(seed)
    landed, dohmh = _recorded(), _recorded_dohmh()
    everything = _run(landed, dohmh=dohmh)
    keys = sorted(_links(everything))
    target_of = _random_targets(rng, keys, 0.5)
    base = _run(
        [c for c in landed if _ckey(c) not in target_of],
        dohmh=[r for r in dohmh if ("dohmh", r.camis) not in target_of],
    )
    decisions = [_merge(k, t) for k, t in target_of.items()]
    out = _run(landed, decisions=decisions, dohmh=dohmh)
    _check(out)
    chained, _ = _assert_follows(out, target_of, _links(base), f"seed {seed}")
    assert chained > 10 and len(_cafes(out)) > 10


# --- criterion 6: adding only adds -----------------------------------------------------


def _chained(
    identity: Mapping[Key, int], decisions: Sequence[Any], keys: Sequence[Key]
) -> set[Key]:
    """The unpinned keys merged with the id of an unpinned merged key (their own included)."""
    merged: dict[Key, set[int]] = {}
    for d in decisions:
        if d.decision == "merged" and (d.source, d.source_id) not in identity:
            merged.setdefault((d.source, d.source_id), set()).add(d.candidate_cafe_id)
    given = {_new_id(*k) for k in keys if k in merged} - set(identity.values())
    return {k for k, targets in merged.items() if targets & given}


def _partition(out: Any, without: set[Key]) -> set[frozenset[Key]]:
    groups: dict[int, set[Key]] = {}
    for key, cafe_id in _links(out).items():
        if cafe_id is not None and key not in without:
            groups.setdefault(cafe_id, set()).add(key)
    return {frozenset(g) for g in groups.values()}


def _assert_only_adds(
    landed: Sequence[CafeCandidate],
    identity: Mapping[Key, int],
    decisions: Sequence[Any],
    dohmh: Sequence[Any],
    note: str,
) -> tuple[int, int]:
    """Return how many chained keys there are and how many of them are linked."""
    keys = [*map(_ckey, landed), *(("dohmh", r.camis) for r in dohmh)]
    chained = _chained(identity, decisions, keys)
    if not chained:
        return 0, 0
    out = _run(landed, identity, decisions, dohmh=dohmh)
    base = _run(
        [c for c in landed if _ckey(c) not in chained],
        identity,
        [d for d in decisions if (d.source, d.source_id) not in chained],
        dohmh=[r for r in dohmh if ("dohmh", r.camis) not in chained],
    )
    assert _partition(out, chained) == _partition(base, chained), note
    links = _links(out)
    return len(chained), sum(links.get(k) is not None for k in chained)


def test_criterion_6_sweep_chained_keys_never_change_who_shares_a_cafe() -> None:
    cases = linked = 0
    for seed in range(SWEEP_CASES):
        landed, identity, decisions, dohmh = _random_case(random.Random(seed))
        found, joined = _assert_only_adds(landed, identity, decisions, dohmh, f"seed {seed}")
        cases, linked = cases + bool(found), linked + joined
    assert cases >= 100, "the sweep must reach chained keys"
    assert linked >= 20, "and some of them must link"


@pytest.mark.parametrize("seed", range(4))
def test_criterion_6_sweep_over_the_recorded_records(seed: int) -> None:
    # Real keys, names and places, with random merges and rejections between them.
    rng = random.Random(seed)
    landed, dohmh = _recorded(), _recorded_dohmh()
    keys = sorted(_links(_run(landed, dohmh=dohmh)))
    # Few hubs and a dense set of decisions, so that chains and conflicts are common.
    busy = rng.sample(keys, 60)
    target_of = _random_targets(rng, busy, 0.7)
    decisions = [_merge(k, t) for k, t in target_of.items()]
    rejects = {(rng.choice(busy), rng.choice(busy)) for _ in range(150)}
    decisions += [_reject(k, t) for k, t in sorted(rejects) if target_of.get(k) != t]
    out = _run(landed, decisions=decisions, dohmh=dohmh)
    _check(out)
    links, reviews = _links(out), _reviews(out)
    for d in decisions:
        if d.decision == "rejected":
            key = (d.source, d.source_id)
            assert links.get(key) != d.candidate_cafe_id, f"seed {seed}: {key}"
            assert (key, d.candidate_cafe_id) not in reviews, f"seed {seed}: {key}"
    found, joined = _assert_only_adds(landed, {}, decisions, dohmh, f"seed {seed}")
    assert found > 10 and joined > 0
