"""Acceptance tests for task 490: ``merged`` decisions that name another ``merged`` key.

A ``merged`` decision may name an id a cafe has only because of another ``merged`` key.
Such targets are followed to the cafe at the end of the chain. The keys of a cycle, and
the keys that lead into one, have no cafe at the end: each is held with a null-candidate
review. Helpers come from the acceptance tests of task 468 (``tests/test_places_build.py``).

The sweep of criterion 3 is in ``tests/test_places_build_rejections.py``.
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

PERMIT: Key = ("dohmh", "1")


def _far(source_id: str, n: int, **fields: Any) -> CafeCandidate:
    """A record that matches nothing else: its own name, 3 km from the next one."""
    return cand(source_id, f"Name{source_id} Only{n}", north_m=3000 * n, **fields)


def _merge(key: Key, target: Key) -> Any:
    return _decision(key, _new_id(*target), "merged")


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
    assert _reviews(out) == {(_ov("b"), None), (_ov("c"), None)}


def test_criterion_1_a_key_of_a_pinned_cafe_gives_it_no_second_id() -> None:
    # Module rule kept from task 468: a pinned cafe goes by its pinned id only.
    landed = [_far(s, n) for n, s in enumerate("abc")]
    decisions = [_decision(_ov("b"), 1, "merged"), _merge(_ov("c"), _ov("b"))]
    out = _run(landed, {_ov("a"): 1}, decisions)
    _check(out)
    assert _links(out) == {_ov("a"): 1, _ov("b"): 1, _ov("c"): None}
    assert _reviews(out) == {(_ov("c"), None)}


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


# --- criterion 1: rejections are settled against the final ids of a chain --------------


def test_criterion_1_a_chained_key_rejected_for_the_final_id_is_held() -> None:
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
    assert _reviews(out) == {(_ov("c"), None), (_ov("x"), None)}


def test_criterion_1_the_end_of_a_chain_rejected_for_the_id_a_middle_key_gives() -> None:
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
    assert _reviews(out) == {(_ov("d"), None)}


# --- criterion 2: cycles ---------------------------------------------------------------


@pytest.mark.parametrize("size", [1, 2, 3, 4])
def test_criterion_2_every_key_of_a_cycle_is_held(size: int) -> None:
    # Same name and place as a real cafe: a held key must not be matched to it either.
    ring = "bcde"[:size]
    landed = [cand(s, "Cafe Lumen") for s in "a" + ring]
    decisions = [_merge(_ov(k), _ov(t)) for k, t in zip(ring, ring[1:] + ring[:1], strict=True)]
    out = _run(landed, decisions=decisions)
    _check(out)
    assert _links(out) == {_ov("a"): _new_id(*_ov("a")), **{_ov(s): None for s in ring}}
    assert _reviews(out) == {(_ov(s), None) for s in ring}


def test_criterion_2_a_cycle_a_tail_into_it_and_a_chain_in_any_order() -> None:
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
    assert _reviews(want) == {(k, None) for k in held}
    rng = random.Random(490)
    for order in itertools.permutations(decisions):
        again = _run(rng.sample(landed, len(landed)), decisions=order, dohmh=dohmh)
        assert repr(again) == repr(want)


# --- sweeps against an independent oracle ----------------------------------------------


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
