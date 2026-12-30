"""Acceptance tests for task 511: held match reviews as an input of ``build_cafes``.

Interface pinned here where the spec leaves it open:

- ``Hold(source, source_id, record, reviews)``, built by keyword; ``reviews`` is a sequence of
  mappings with the keys of the table's json: ``candidate_cafe_id``, ``score``, ``reasons``;
- ``build_cafes(..., holds=())``. When a hold ends, the whole ``BuildOutput`` (``stats``
  included) equals the build without it, so the ended counts are not part of the output.

``STORED_SCORE`` and ``STORED`` cannot come out of the matcher, so a stored review is never
mistaken for a computed one. No network, no database. The sweeps use real held keys
(``tests/fixtures/task511/README.md``).
"""

from __future__ import annotations

import copy
import dataclasses
import inspect
import json
import random
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe, match
from pipeline.matching.geo import GridIndex
from pipeline.places.candidate import CafeCandidate
from pipeline.places.overture import from_overture
from pipeline.places.plan import _review_ids
from tests.load_prep_support import cand
from tests.test_places_build import (
    SHUFFLES,
    Key,
    _build_shuffled,
    _cafes,
    _check,
    _ckey,
    _decision,
    _dohmh,
    _links,
    _mixed_inputs,
    _module,
    _new_id,
    _ov,
)

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "tests" / "fixtures" / "task511" / "held_reviews_live_2026-12-30.json"

STORED_SCORE = 12.5
STORED: dict[str, object] = {"rule": "stored_by_hand", "name_score": 12.5, "nested": {"é": [1]}}
H = _ov("held")
PERMIT: Key = ("dohmh", "50000001")
PINS: dict[Key, int] = {PERMIT: 1, _ov("two"): 2}


# --- helpers ---------------------------------------------------------------------------


def _review(candidate: int | None = None, score: float = STORED_SCORE, **reasons: object) -> Any:
    return {"candidate_cafe_id": candidate, "score": score, "reasons": {**STORED, **reasons}}


def _hold(record: CafeCandidate, *reviews: Any) -> Any:
    return _module().Hold(
        source=record.source,
        source_id=record.source_id,
        record=record,
        reviews=list(reviews) or [_review()],
    )


def _run(
    landed: Iterable[CafeCandidate],
    holds: Sequence[Any] | None = None,
    *,
    pins: Mapping[Key, int] = PINS,
    decisions: Sequence[Any] = (),
    dohmh: Sequence[Any] | None = None,
) -> Any:
    by_source: dict[str, list[CafeCandidate]] = {"overture": [], "osm": []}
    for c in landed:
        by_source[c.source].append(c)
    more = {} if holds is None else {"holds": list(holds)}
    return _module().build_cafes(
        by_source,
        dict(pins),
        list(decisions),
        [],
        [_permit()] if dohmh is None else list(dohmh),
        harvest_request_ids={},
        **more,
    )


def _permit() -> Any:
    return _dohmh("50000001", "Blue Lantern", address="10 First St", phone="2125550111")


def _two() -> CafeCandidate:
    return cand("two", "Cafe Lumen", north_m=900, address="20 Second Ave")


def _held(**over: Any) -> CafeCandidate:
    """H: an accept-level match of cafe 2, which would also give that cafe a website."""
    base = cand(
        "held",
        "Cafe Lumen",
        north_m=905,
        address="20 Second Ave",
        phone="2125550122",
        website="lumen.example",
    )
    return dataclasses.replace(base, **over)


def _at(north_m: float) -> float:
    return cand("x", "x", north_m=north_m).latitude


def _reviews_of(out: Any, key: Key) -> list[tuple[int | None, float | None, dict[str, object]]]:
    return [
        (r.candidate_cafe_id, r.score, dict(r.reasons))
        for r in out.reviews
        if (r.source, r.source_id) == key
    ]


def _stored(*reviews: Any) -> list[tuple[int | None, float | None, dict[str, object]]]:
    """Stored reviews as the output lists them: by candidate, null first."""
    rows = [(r["candidate_cafe_id"], r["score"], r["reasons"]) for r in reviews]
    return sorted(rows, key=lambda r: -1 if r[0] is None else r[0])


def _is_kept(landed: CafeCandidate, hold: Any) -> None:
    out = _run([_two(), landed], [hold])
    _check(out)
    assert _links(out)[_ckey(landed)] is None
    assert _reviews_of(out, _ckey(landed)) == _stored(*hold.reviews)
    without_h = _run([_two()])
    assert (out.cafes, out.field_sources) == (without_h.cafes, without_h.field_sources)


def _has_ended(landed: Sequence[CafeCandidate], hold: Any, **state: Any) -> Any:
    out = _run(landed, [hold], **state)
    _check(out)
    plain = _run(landed, **state)
    assert out == plain
    assert repr(out) == repr(plain)
    return out


# --- criterion 1: a kept hold ----------------------------------------------------------


def test_task511_criterion_1_a_held_key_is_not_matched_again() -> None:
    landed = [_two(), _held()]
    before = _run(landed)
    assert _links(before)[H] == 2, "the defect: without a hold H is linked by the build"
    assert _cafes(before)[2].website == "lumen.example"

    out = _run(landed, [_hold(_held(), _review(None))])
    _check(out)
    assert _links(out) == {PERMIT: 1, _ov("two"): 2, H: None}
    assert _reviews_of(out, H) == [(None, STORED_SCORE, STORED)]
    assert len(out.reviews) == 1
    without_h = _run([_two()])
    assert out.cafes == without_h.cafes
    assert out.field_sources == without_h.field_sources
    assert _cafes(out)[2].website is None


def test_task511_criterion_1_the_unlinked_row_shows_the_landed_record() -> None:
    """The hold's copy may be older; the source row has today's name, confidence and raw."""
    landed = _held(confidence=0.81, raw={"id": "held", "release": "new"})
    hold = _hold(_held(raw={"id": "held", "release": "old"}))
    out = _run([_two(), landed], [hold])
    (row,) = [s for s in out.sources if (s.source, s.source_id) == H]
    assert (row.cafe_id, row.name, row.confidence) == (None, "Cafe Lumen", 0.81)
    assert dict(row.raw) == {"id": "held", "release": "new"}


def test_task511_criterion_1_every_stored_review_is_emitted_unchanged() -> None:
    reviews = [
        _review(2, 88.0, other_review_ids=[1], distance_m=None),
        _review(1, 0.0, twin_of=["overture", "x"], ambiguous_ids=[2, 1]),
        _review(None, 100, rule="review_low_confidence", best_cafe_id=2),
    ]
    _is_kept(_held(), _hold(_held(), *reviews))


def test_task511_criterion_1_stats_count_the_held_key() -> None:
    out = _run([_two(), _held()], [_hold(_held(), _review(1), _review(2))])
    wanted = {"cafes": 2, "new_cafes": 0, "reviews": 2, "sources": 3, "unlinked": 1}
    assert {k: out.stats[k] for k in wanted} == wanted


def test_task511_criterion_1_a_held_key_that_would_be_a_new_cafe_makes_none() -> None:
    alone = cand("held", "Far Moon", north_m=5000)
    assert _links(_run([_two(), alone]))[H] == _new_id(*H)
    _is_kept(alone, _hold(alone))


def test_task511_criterion_1_a_held_osm_key() -> None:
    osm = _held(source="osm", source_id="node/5", confidence=None, primary_category="cafe")
    _is_kept(osm, _hold(osm))


def test_task511_criterion_1_held_twins_do_not_meet_each_other() -> None:
    """Neither key makes a cafe, so there is none the other could be reviewed against."""
    twins = [cand(k, "Far Moon", north_m=5000 + i) for i, k in enumerate("ab")]
    out = _run([_two(), *twins], [_hold(c) for c in twins])
    _check(out)
    assert set(_cafes(out)) == {1, 2}
    for c in twins:
        assert _reviews_of(out, _ckey(c)) == [(None, STORED_SCORE, STORED)]


def test_task511_criterion_1_only_the_held_key_is_held() -> None:
    """The same id text in another source, and an id that has it as a prefix, are other keys."""
    others = [
        _held(source="osm", confidence=None, primary_category="cafe"),
        _held(source_id="held2"),
        _held(source_id="hel"),
    ]
    out = _run([_two(), _held(), *others], [_hold(_held())])
    _check(out)
    links = _links(out)
    assert links[H] is None
    assert [links[_ckey(c)] for c in others] == [2, 2, 2]


# --- criterion 2: a hold ends ----------------------------------------------------------


def test_task511_criterion_2_a_pinned_key_ends_the_hold() -> None:
    for cafe_id in (1, 2, 3):
        out = _has_ended([_two(), _held()], _hold(_held()), pins={**PINS, H: cafe_id})
        assert _links(out)[H] == cafe_id
        assert _reviews_of(out, H) == []


@pytest.mark.parametrize(
    ("candidate", "decision"),
    [(2, "merged"), (1, "merged"), (None, "new"), (2, "rejected"), (1, "rejected")]
    + [(None, "rejected"), (999, "rejected"), (999, "merged")],
)
def test_task511_criterion_2_any_decision_ends_the_hold(
    candidate: int | None, decision: str
) -> None:
    hold = _hold(_held(), _review(1), _review(2))
    _has_ended([_two(), _held()], hold, decisions=[_decision(H, candidate, decision)])


def test_task511_criterion_2_rejecting_one_candidate_ends_the_whole_hold() -> None:
    hold = _hold(_held(), _review(1), _review(2))
    out = _has_ended([_two(), _held()], hold, decisions=[_decision(H, 2, "rejected")])
    assert _links(out)[H] != 2
    assert 1 not in [candidate for candidate, _, _ in _reviews_of(out, H)]


def test_task511_criterion_2_pins_and_decisions_of_other_keys_do_not_end_it() -> None:
    osm, near = ("osm", "held"), _ov("held2")
    state: dict[str, Any] = {
        "pins": {**PINS, osm: 1},
        "decisions": [_decision(osm, 2, "merged"), _decision(near, 2, "rejected")],
    }
    out = _run([_two(), _held()], [_hold(_held())], **state)
    assert _links(out)[H] is None
    assert _reviews_of(out, H) == [(None, STORED_SCORE, STORED)]


def test_task511_criterion_2_a_key_that_is_not_landed_has_no_row() -> None:
    out = _has_ended([_two()], _hold(_held()))
    assert H not in _links(out)
    assert out.reviews == ()


BAKERY = {"primary_category": "bakery", "category_hierarchy": ("food_and_drink", "bakery")}
CHANGES = [
    pytest.param({}, {"name": "Cafe Lumen II"}, id="name"),
    pytest.param({"name": "Café Lumen"}, {"name": "Cafe Lumen"}, id="name-accent"),
    pytest.param({}, {"address": "22 Second Ave"}, id="address"),
    pytest.param({}, {"address": None}, id="address-gone"),
    pytest.param({"address": None}, {}, id="address-added"),
    pytest.param({}, {"phone": "2125550123"}, id="phone"),
    pytest.param({}, {"phone": None}, id="phone-gone"),
    pytest.param({"phone": None}, {}, id="phone-added"),
    pytest.param({}, {"borough": "Brooklyn"}, id="borough"),
    pytest.param({}, {"borough": None}, id="borough-gone"),
    pytest.param({}, {"operating_status": "permanently_closed"}, id="closed-for-good"),
    pytest.param({}, {"operating_status": "closed"}, id="closed"),
    pytest.param({"operating_status": None}, {"operating_status": "closed"}, id="null-to-closed"),
    pytest.param({"operating_status": "permanently_closed"}, {}, id="open-again"),
    # Too unsure to create a cafe either way: only "is closed" changes.
    pytest.param(
        {"confidence": 0.3},
        {"confidence": 0.3, "operating_status": "closed"},
        id="closed-while-unsure",
    ),
    pytest.param({}, {"latitude": _at(935)}, id="moved-30m"),
    pytest.param({}, {"latitude": _at(930.2)}, id="moved-just-over-25m"),
    pytest.param({}, {"longitude": _held().longitude + 30 / 84_300}, id="moved-30m-east"),
    pytest.param({"confidence": 0.71}, {"confidence": 0.69}, id="confidence-falls-below"),
    pytest.param({"confidence": 0.70}, {"confidence": 0.6999}, id="confidence-just-below"),
    pytest.param({"confidence": 0.69}, {"confidence": 0.70}, id="confidence-reaches-0.70"),
    pytest.param({}, {"confidence": None}, id="confidence-gone"),
    pytest.param({}, {"primary_category": "restaurant"}, id="no-longer-cafe-like"),
    pytest.param(
        {"confidence": 0.3},
        {"confidence": 0.3, "primary_category": "restaurant"},
        id="no-longer-cafe-like-while-unsure",
    ),
    pytest.param(
        {"primary_category": "bar"},
        {"primary_category": "bar", "alternate_categories": ("cafe",)},
        id="coffee-role-added",
    ),
    pytest.param(
        {**BAKERY, "alternate_categories": ("cafe",)}, BAKERY, id="bakery-loses-its-coffee-role"
    ),
]


@pytest.mark.parametrize(("held", "landed"), CHANGES)
def test_task511_criterion_2_a_changed_record_ends_the_hold(
    held: dict[str, Any], landed: dict[str, Any]
) -> None:
    now = _held(**landed)
    _has_ended([_two(), now], _hold(_held(**held)))
    _is_kept(now, _hold(now))  # the change ends the hold, not the new value


UNCHANGED = [
    pytest.param({}, {}, id="nothing"),
    pytest.param({}, {"website": "other.example"}, id="website"),
    pytest.param({}, {"website": None}, id="website-gone"),
    pytest.param({}, {"opening_hours": "Mo-Su 08:00-18:00"}, id="opening-hours"),
    pytest.param({}, {"brand": "Lumen"}, id="brand"),
    pytest.param({}, {"raw": {"id": "held", "release": "2027-01"}}, id="release-metadata"),
    pytest.param({}, {"zipcode": "10009"}, id="zip-in-the-same-borough"),
    pytest.param({"confidence": 0.95}, {"confidence": 0.71}, id="confidence-stays-above"),
    pytest.param({"confidence": 0.99}, {"confidence": 0.70}, id="confidence-falls-to-0.70"),
    pytest.param({"confidence": 0.2}, {"confidence": 0.6999}, id="confidence-stays-below"),
    pytest.param({"confidence": None}, {"confidence": 0.3}, id="unknown-to-low-confidence"),
    pytest.param({}, {"latitude": _at(915)}, id="moved-10m"),
    pytest.param({}, {"latitude": _at(929.8)}, id="moved-just-under-25m"),
    pytest.param({}, {"operating_status": None}, id="open-to-unknown"),
    pytest.param(
        {"operating_status": "closed"},
        {"operating_status": "permanently_closed"},
        id="closed-stays-closed",
    ),
    pytest.param({"phone": "+1 (212) 555-0122"}, {}, id="phone-spelling"),
    pytest.param({}, {"primary_category": "cafe"}, id="another-cafe-category"),
]


@pytest.mark.parametrize(("held", "landed"), UNCHANGED)
def test_task511_criterion_2_other_changes_do_not_end_the_hold(
    held: dict[str, Any], landed: dict[str, Any]
) -> None:
    _is_kept(_held(**landed), _hold(_held(**held)))


@pytest.mark.parametrize(
    "candidates", [[999], [2, 999], [None, 999], [_new_id(*_ov("fresh"))]], ids=str
)
def test_task511_criterion_2_a_candidate_that_is_not_pinned_ends_the_hold(
    candidates: list[int | None],
) -> None:
    """The last case names a cafe this very build makes: it exists, but it is not pinned."""
    landed = [_two(), _held(), cand("fresh", "Far Moon", north_m=5000)]
    out = _has_ended(landed, _hold(_held(), *(_review(i) for i in candidates)))
    assert _links(out)[H] == 2


def test_task511_criterion_2_a_pinned_cafe_without_a_record_is_not_gone() -> None:
    hold = _hold(_held(), _review(7))
    out = _run([_two(), _held()], [hold], pins={**PINS, _ov("vanished"): 7})
    assert _links(out)[H] is None
    assert _reviews_of(out, H) == [(7, STORED_SCORE, STORED)]


def test_task511_criterion_2_one_hold_ends_and_another_stays() -> None:
    other = _held(source_id="other")
    landed = [_two(), _held(name="Cafe Lumen NYC"), other]
    out = _run(landed, [_hold(_held()), _hold(other)])
    assert out == _run(landed, [_hold(other)])
    assert _reviews_of(out, _ov("other")) == [(None, STORED_SCORE, STORED)]
    assert (None, STORED_SCORE, STORED) not in _reviews_of(out, H)


# --- criterion 3: a new cafe a held key matches ----------------------------------------


def _kind(record: CafeCandidate, *cafes: Any) -> Any:
    """What the matcher says about ``record`` and these built cafes."""
    pool = [
        ExistingCafe(
            id=c.id,
            name=c.name,
            address=c.address,
            phone=c.phone,
            website=c.website,
            latitude=c.latitude,
            longitude=c.longitude,
            opening_hours=c.opening_hours,
        )
        for c in sorted(cafes, key=lambda c: c.id)
        if c.name is not None
    ]
    return match(record, GridIndex(pool))


@pytest.mark.parametrize("stored", [[None], [1], [1, 2]], ids=str)
@pytest.mark.parametrize(
    ("name", "north_m", "kind"),
    [("Far Moon", 5010, "accept"), ("Far Moon Roasters", 5100, "review")],
)
def test_task511_criterion_3_a_new_cafe_adds_one_review(
    name: str, north_m: float, kind: str, stored: list[int | None]
) -> None:
    held = cand("held", "Far Moon", north_m=5000)
    fresh = cand("fresh", name, north_m=north_m)
    reviews = [_review(i) for i in stored]
    out = _run([_two(), held, fresh], [_hold(held, *reviews)])
    _check(out)
    new_id = _new_id(*_ov("fresh"))
    decision = _kind(held, _cafes(out)[new_id])
    assert decision.kind == kind
    assert _links(out)[H] is None
    assert _links(out)[_ov("fresh")] == new_id
    found = _reviews_of(out, H)
    assert [r for r in found if r[0] != new_id] == _stored(*reviews)
    assert [(i, score) for i, score, _ in found if i == new_id] == [(new_id, decision.score)]

    # The held key gives the new cafe nothing.
    without_h = _run([_two(), fresh])
    assert (out.cafes, out.field_sources) == (without_h.cafes, without_h.field_sources)


@pytest.mark.parametrize("origin", ["osm", "dohmh", "decided-new"])
def test_task511_criterion_3_whatever_the_new_cafe_was_made_from(origin: str) -> None:
    held = cand("held", "Far Moon", north_m=5000)
    landed, dohmh, decisions = [_two(), held], [_permit()], []
    key: Key = _ov("fresh")
    if origin == "dohmh":
        key = ("dohmh", "50000002")
        dohmh.append(_dohmh("50000002", "Far Moon", north_m=5010))
    elif origin == "osm":
        key = ("osm", "node/7")
        landed.append(
            cand(
                *("node/7", "Far Moon"),
                north_m=5010,
                source="osm",
                confidence=None,
                category="cafe",
                website="moon.example",
            )
        )
    else:
        landed.append(cand("fresh", "Far Moon", north_m=5010, confidence=0.1))
        decisions.append(_decision(key, None, "new"))
    out = _run(landed, [_hold(held)], dohmh=dohmh, decisions=decisions)
    _check(out)
    assert _links(out)[key] == _new_id(*key)
    assert [i for i, _, _ in _reviews_of(out, H)] == [None, _new_id(*key)]
    assert _links(out)[H] is None


def test_task511_criterion_3_the_review_names_the_final_id_and_sees_the_final_values() -> None:
    """A ``merged`` key joins the new cafe last. It lowers the cafe's id, and brings the phone
    that is all H has in common with the cafe."""
    held = cand("held", "Zebra Room", north_m=5000, phone="2125550177")
    fresh = cand("fresh", "Far Moon", north_m=5400)
    joins = cand("a-first", "Quiet Kettle", north_m=9000, phone="2125550177")
    out = _run(
        [_two(), held, fresh, joins],
        [_hold(held)],
        decisions=[_decision(_ov("a-first"), _new_id(*_ov("fresh")), "merged")],
    )
    _check(out)
    final = _new_id(*_ov("a-first"))
    assert _links(out)[_ov("fresh")] == _links(out)[_ov("a-first")] == final
    assert [i for i, _, _ in _reviews_of(out, H)] == [None, final]


def test_task511_criterion_3_one_review_per_plausible_new_cafe() -> None:
    held = cand("held", "Far Moon", north_m=5000)
    fresh = [
        cand("north", "Far Moon Roasters", north_m=5150),
        cand("south", "Far Moon Bakers", north_m=4850),
    ]
    out = _run([_two(), held, *fresh], [_hold(held)])
    _check(out)
    ids = sorted(_new_id(*_ckey(c)) for c in fresh)
    assert set(ids) <= set(_cafes(out))
    assert [i for i, _, _ in _reviews_of(out, H)] == [None, *ids]


def test_task511_criterion_3_only_unpinned_cafes_are_looked_at() -> None:
    """H is an accept of pinned cafe 2 and a weaker match of the new cafe: only the new one
    is added, and the better pinned match does not hide it."""
    held = cand("held", "Cafe Lumen", north_m=960)
    fresh = cand("fresh", "Cafe Lumen Roasters", north_m=1120)
    landed = [cand("two", "Cafe Lumen", north_m=900), held, fresh]
    assert _links(_run(landed))[H] == 2
    out = _run(landed, [_hold(held, _review(1))])
    _check(out)
    assert _links(out)[_ov("fresh")] == _new_id(*_ov("fresh"))
    assert [i for i, _, _ in _reviews_of(out, H)] == [1, _new_id(*_ov("fresh"))]


def test_task511_criterion_3_a_new_cafe_it_does_not_match_adds_nothing() -> None:
    fresh = cand("fresh", "Quiet Kettle", north_m=5000)
    out = _run([_two(), _held(), fresh], [_hold(_held())])
    assert _links(out)[_ov("fresh")] == _new_id(*_ov("fresh"))
    assert _reviews_of(out, H) == [(None, STORED_SCORE, STORED)]


# --- criterion 4: a person decides -----------------------------------------------------


@pytest.mark.parametrize("stored", [[None], [2], [1, 2]], ids=str)
def test_task511_criterion_4_merged_links_the_held_key(stored: list[int | None]) -> None:
    hold = _hold(_held(), *(_review(i) for i in stored))
    out = _run([_two(), _held()], [hold], decisions=[_decision(H, 2, "merged")])
    _check(out)
    assert _links(out)[H] == 2
    assert _reviews_of(out, H) == []


# --- criterion 5: order, and no holds --------------------------------------------------


def _mixed_with_holds() -> tuple[dict[str, Any], list[Any]]:
    """The mixed inputs of the build tests; every third free Overture record is held.

    Among them are keys with a decision (ended) and records that changed (ended).
    """
    inputs = _mixed_inputs()
    pinned = sorted(set(inputs["identity"].values()))
    holds = []
    for n, c in enumerate(inputs["landed"]["overture"][::3]):
        record = dataclasses.replace(c, name=f"{c.name} old") if n % 5 == 4 else c
        some = [_review(i, float(i), n=n) for i in pinned[n % 7 : n % 7 + 1 + n % 4]]
        holds.append(_hold(record, *(some if n % 2 else [_review(None, 1.0, n=n)])))
    return inputs, holds


def _with_holds(inputs: Mapping[str, Any], holds: Sequence[Any], seed: int | None) -> Any:
    rng = random.Random(seed)

    def mix(items: Iterable[Any]) -> list[Any]:
        result = list(items)
        if seed is not None:
            rng.shuffle(result)
        return result

    return _module().build_cafes(
        {source: mix(rows) for source, rows in mix(inputs["landed"].items())},
        dict(mix(inputs["identity"].items())),
        mix(inputs["decisions"]),
        mix(inputs["overrides"]),
        mix(inputs["dohmh"]),
        harvest_request_ids=dict(mix(inputs["requests"].items())),
        holds=[dataclasses.replace(h, reviews=mix(h.reviews)) for h in mix(holds)],
    )


def test_task511_criterion_5_any_permutation_gives_an_identical_output() -> None:
    inputs, holds = _mixed_with_holds()
    want = _with_holds(inputs, holds, None)
    _check(want)
    kept = {k for k in map(_ckey, (h.record for h in holds)) if _links(want).get(k, 0) is None}
    stored = [r for r in want.reviews if dict(r.reasons).get("rule") == "stored_by_hand"]
    added = [r for r in want.reviews if r not in stored and (r.source, r.source_id) in kept]
    assert len(stored) > 50 and added, "the sample must hold kept keys with added reviews"
    assert want != _build_shuffled(inputs, None)
    for seed in range(SHUFFLES):
        got = _with_holds(inputs, holds, seed)
        assert got == want, f"seed {seed}"
        assert repr(got) == repr(want), f"seed {seed}: equal but not byte-equal"


def test_task511_criterion_5_no_holds_is_the_build_of_today() -> None:
    parameter = inspect.signature(_module().build_cafes).parameters["holds"]
    assert parameter.kind is inspect.Parameter.KEYWORD_ONLY
    assert parameter.default == ()
    inputs = _mixed_inputs()
    assert repr(_with_holds(inputs, [], None)) == repr(_build_shuffled(inputs, None))


def test_task511_spec_a_hold_is_frozen_and_the_build_does_not_change_it() -> None:
    held = cand("held", "Far Moon", north_m=5000)
    hold = _hold(held, _review(2), _review(1))
    with pytest.raises(dataclasses.FrozenInstanceError):
        hold.source = "osm"
    before = copy.deepcopy(hold.reviews)
    _run([_two(), held, cand("fresh", "Far Moon", north_m=5010)], [hold])
    assert hold.reviews == before


# --- sweeps over real held keys --------------------------------------------------------


@dataclasses.dataclass
class _Live:
    records: list[CafeCandidate]
    holds: list[Any]
    pins: dict[Key, int]
    dohmh: list[Any]


def _live() -> _Live:
    """251 real held keys, and the cafes they may be, each pinned to an invented camis."""
    data = json.loads(SAMPLE.read_text(encoding="utf-8"))
    records, holds, pins, dohmh = [], [], {}, []
    for row in data["holds"]:
        record = from_overture(row["record"])
        assert record is not None
        records.append(record)
        holds.append(_hold(record, *row["reviews"]))
    for cafe in data["cafes"]:
        values = {k: v for k, v in cafe.items() if k != "id"}
        camis = str(90_000_000 + cafe["id"])
        dohmh.append(_dohmh(camis, values.pop("name"), **values))
        pins["dohmh", camis] = cafe["id"]
    return _Live(records, holds, pins, dohmh)


def test_task511_sweep_every_real_held_key_keeps_exactly_its_reviews() -> None:
    live = _live()
    state: dict[str, Any] = {"pins": live.pins, "dohmh": live.dohmh}
    free = _run(live.records, **state)
    lost = [h for h in live.holds if _reviews_of(free, _ckey(h.record)) != _stored(*h.reviews)]
    assert lost, "without holds the build must lose some of the reviews, or this proves nothing"

    out = _run(live.records, live.holds, **state)
    _check(out)
    wrong = [
        h.record.name
        for h in live.holds
        if _links(out)[_ckey(h.record)] is not None
        or _reviews_of(out, _ckey(h.record)) != _stored(*h.reviews)
    ]
    assert wrong == []
    assert len(out.reviews) == sum(len(h.reviews) for h in live.holds)
    empty = _run([], **state)
    assert (out.cafes, out.field_sources) == (empty.cafes, empty.field_sources)


def test_task511_sweep_new_cafes_add_what_the_matcher_finds_and_nothing_else() -> None:
    """A twin of every key that names no cafe lands: many make new cafes beside held keys."""
    live = _live()
    twins = [
        dataclasses.replace(
            c,
            source_id=f"twin-{c.source_id}",
            primary_category="coffee_shop",
            operating_status="open",
            confidence=0.95,
        )
        for c, h in zip(live.records, live.holds, strict=True)
        if h.reviews[0]["candidate_cafe_id"] is None
    ]
    state: dict[str, Any] = {"pins": live.pins, "dohmh": live.dohmh}
    out = _run([*live.records, *twins], live.holds, **state)
    _check(out)
    without_held = _run(twins, **state)
    assert (out.cafes, out.field_sources) == (without_held.cafes, without_held.field_sources)
    new = [c for c in out.cafes if c.id not in live.pins.values()]
    assert len(new) > 50
    kinds = {"accept": 0, "review": 0, "new": 0}
    for hold in live.holds:
        key = _ckey(hold.record)
        assert _links(out)[key] is None, f"{hold.record.name} was linked"
        decision = _kind(hold.record, *new)
        kinds[decision.kind] += 1
        added = [] if decision.kind == "new" else sorted(_review_ids(decision))
        found = _reviews_of(out, key)
        stored = _stored(*hold.reviews)
        assert found[: len(stored)] == stored, hold.record.name
        assert [i for i, _, _ in found[len(stored) :]] == added, hold.record.name
    assert all(kinds.values()), kinds


# --- the code map ----------------------------------------------------------------------


def test_task511_spec_the_code_map_names_the_table() -> None:
    text = (ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    assert "cafe_match_holds" in text
