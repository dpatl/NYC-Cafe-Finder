"""Acceptance tests for task 468: ``pipeline.places.build.build_cafes`` (pure cafes build).

Interface these tests assume (the spec names the function; shapes it leaves open are
fixed here, and any further field must have a default)::

    SourceKey = tuple[str, str]                      # (source, source_id), from plan.py
    MatchDecisionRow(source, source_id, candidate_cafe_id: int | None, decision: str)
    Override(cafe_id: int, field: str, value: str | None)      # value text, as in the table
    DohmhRecord(camis, name, address, borough, zipcode, phone, latitude, longitude,
                neighborhood_code, last_inspection_date)       # source id = camis;
                # every field but camis and name may be None; coordinates are floats

    build_cafes(landed, identity, decisions, overrides, dohmh,
                *, harvest_request_ids: Mapping[SourceKey, int | None]) -> BuildOutput

All are built by keyword. ``landed`` holds the ``overture`` and ``osm`` candidates; DOHMH
records come only through ``dohmh``. ``CafeCandidate`` has no request id, so the landing
rows' ``harvest_request_id`` come in as ``harvest_request_ids`` (a key left out: None).

``BuildOutput`` has ``cafes``, ``sources``, ``field_sources``, ``reviews`` (sequences of
frozen dataclasses) and ``stats``. Row attributes read here, named as the columns:

- cafes: id, name, address, borough, zipcode, phone, website, latitude, longitude,
  opening_hours, camis, neighborhood_code, last_inspection_date;
- sources: source, source_id, cafe_id, name, confidence, raw;
- field_sources: cafe_id, field, value (text), source, source_record_id,
  harvest_request_id. ``field`` is one of the eight ``cafe_field_sources`` allows (its
  live check has no ``zipcode``);
- reviews: source, source_id, candidate_cafe_id (every output review is pending; a
  ``status`` attribute, if there is one, must say so).

``id collision``: the two source ids of ``COLLIDING`` really collide under the id rule
(found by search), so no patching of the hash is needed.

No network, no database. Real data: the recorded East Village input
(``tests/refresh_harness.py``) and ``tests/fixtures/places_build/live_sample.json``.
"""

from __future__ import annotations

import copy
import dataclasses
import hashlib
import importlib
import json
import os
import random
import subprocess
import sys
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.places.candidate import CafeCandidate
from pipeline.places.overture import from_overture
from pipeline.places.plan import LoadPlan, build_plan
from pipeline.places.provenance import FIELDS
from tests import refresh_harness as h
from tests.load_prep_support import BASE_LON, cand, north

Key = tuple[str, str]
ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "tests" / "fixtures" / "places_build" / "live_sample.json"
SHUFFLES = 20
NOT_OWNED = frozenset(
    {
        "chain",
        "match_exclude",
        "match_exclude_reason",
        "work_friendly",
        "category",
        "location_count",
        "is_airport",
        "not_yet_inspected",
    }
)
COLLIDING = ("test-7805366", "test-45521362")
RANK = {"dohmh": 0, "overture": 1, "osm": 2}


# --- helpers ---------------------------------------------------------------------------


def _module() -> Any:
    return importlib.import_module("pipeline.places.build")


def _run(
    landed: Iterable[CafeCandidate] = (),
    identity: Mapping[Key, int] | None = None,
    decisions: Sequence[Any] = (),
    overrides: Sequence[Any] = (),
    dohmh: Sequence[Any] = (),
    requests: Mapping[Key, int | None] | None = None,
) -> Any:
    by_source: dict[str, list[CafeCandidate]] = {"overture": [], "osm": []}
    for c in landed:
        by_source[c.source].append(c)
    return _module().build_cafes(
        by_source,
        dict(identity or {}),
        list(decisions),
        list(overrides),
        list(dohmh),
        harvest_request_ids=dict(requests or {}),
    )


def _decision(k: Key, cafe_id: int | None, decision: str) -> Any:
    return _module().MatchDecisionRow(
        source=k[0], source_id=k[1], candidate_cafe_id=cafe_id, decision=decision
    )


def _override(cafe_id: int, field: str, value: str | None) -> Any:
    return _module().Override(cafe_id=cafe_id, field=field, value=value)


def _dohmh(camis: str, name: str, *, north_m: float = 0.0, **fields: Any) -> Any:
    values: dict[str, Any] = {
        "address": None,
        "borough": "Manhattan",
        "zipcode": "10003",
        "phone": None,
        "latitude": north(north_m),
        "longitude": BASE_LON,
        "neighborhood_code": None,
        "last_inspection_date": None,
        **fields,
    }
    return _module().DohmhRecord(camis=camis, name=name, **values)


def _ov(source_id: str) -> Key:
    return ("overture", source_id)


def _ckey(c: CafeCandidate) -> Key:
    return (c.source, c.source_id)


def _new_id(source: str, source_id: str) -> int:
    digest = hashlib.sha256(f"{source}:{source_id}".encode()).digest()
    return int(10**12) + int.from_bytes(digest[:6], "big") % (9 * 10**14)


def _anchor(keys: Iterable[Key]) -> Key:
    return min(keys, key=lambda k: (RANK[k[0]], k[1]))


def _cafes(out: Any) -> dict[int, Any]:
    result = {c.id: c for c in out.cafes}
    assert len(result) == len(out.cafes), "a cafe id is repeated"
    return result


def _links(out: Any) -> dict[Key, int | None]:
    result = {(s.source, s.source_id): s.cafe_id for s in out.sources}
    assert len(result) == len(out.sources), "a source key is repeated"
    return result


def _reviews(out: Any) -> set[tuple[Key, int | None]]:
    result = {((r.source, r.source_id), r.candidate_cafe_id) for r in out.reviews}
    assert len(result) == len(out.reviews), "a review is repeated"
    return result


def _fields(out: Any) -> dict[tuple[int, str], Any]:
    result = {(f.cafe_id, f.field): f for f in out.field_sources}
    assert len(result) == len(out.field_sources), "a (cafe_id, field) is repeated"
    return result


def _row(row: Any) -> dict[str, Any]:
    assert dataclasses.is_dataclass(row) and not isinstance(row, type)
    return {f.name: getattr(row, f.name) for f in dataclasses.fields(row)}


def _check(out: Any) -> None:
    """Properties every output must have, whatever the input."""
    cafes, links, reviews, fields = _cafes(out), _links(out), _reviews(out), _fields(out)
    assert all(getattr(r, "status", "pending") == "pending" for r in out.reviews)
    reviewed = {k for k, _ in reviews}
    unlinked = {k for k, cafe_id in links.items() if cafe_id is None}
    assert unlinked == reviewed, "unlinked rows and pending reviews must name the same keys"
    assert {i for i in links.values() if i is not None} == set(cafes), (
        "every link must name an output cafe and every cafe must have a source"
    )
    assert {i for _, i in reviews if i is not None} <= set(cafes)
    for (cafe_id, field), f in fields.items():
        assert field in FIELDS
        value = getattr(cafes[cafe_id], field)
        assert value is not None
        if isinstance(value, float):
            assert float(f.value) == value
        else:
            assert f.value == value
        assert links.get((f.source, f.source_record_id)) == cafe_id, (
            f"({cafe_id}, {field}) names a record that is not linked to the cafe"
        )
    for row in out.cafes:
        assert not NOT_OWNED & set(_row(row))


# --- real inputs -----------------------------------------------------------------------


def _recorded() -> list[CafeCandidate]:
    found = [from_overture(r) for r in h.recorded_places()]
    return [c for c in found if c is not None]


def _recorded_dohmh() -> list[Any]:
    fields = ("camis", "name", "address", "borough", "zipcode", "phone", "latitude", "longitude")
    return [
        _module().DohmhRecord(
            **{f: r[f] for f in fields}, neighborhood_code=None, last_inspection_date=None
        )
        for r in h.recorded_cafe_rows()
    ]


def _recorded_identity() -> dict[Key, int]:
    return {("dohmh", r["camis"]): r["id"] for r in h.recorded_cafe_rows()}


def _recorded_plan() -> LoadPlan:
    """What today's planner decides for the recorded input: the oracle of the sweeps."""
    existing = [
        ExistingCafe(
            id=r["id"],
            name=r["name"],
            address=r["address"],
            phone=r["phone"],
            website=None,
            latitude=r["latitude"],
            longitude=r["longitude"],
        )
        for r in h.recorded_cafe_rows()
    ]
    return build_plan(_recorded(), existing, {})


def _sample() -> dict[str, Any]:
    data = json.loads(SAMPLE.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def _sample_inputs() -> tuple[list[CafeCandidate], dict[Key, int], list[Any]]:
    landed: list[CafeCandidate] = []
    identity: dict[Key, int] = {}
    dohmh: list[Any] = []
    for group in _sample()["groups"]:
        cafe_id = group["cafe"]["id"]
        for record in group["overture"]:
            c = from_overture(record)
            assert c is not None
            landed.append(c)
            identity[_ckey(c)] = cafe_id
        if group["dohmh"] is not None:
            dohmh.append(_module().DohmhRecord(**group["dohmh"]))
            identity[("dohmh", group["dohmh"]["camis"])] = cafe_id
    return landed, identity, dohmh


# --- criterion 1: order never matters --------------------------------------------------


def _mixed_inputs() -> dict[str, Any]:
    """Recorded input plus OSM twins, pins, decisions and overrides."""
    recorded = _recorded()
    plan = _recorded_plan()
    osm = [
        dataclasses.replace(
            c, source="osm", source_id=f"node/{i}", confidence=None, primary_category="cafe"
        )
        for i, c in enumerate(recorded[::9])
    ]
    first = [((r.source, r.source_id), r.candidate_cafe_id) for r in plan.reviews]
    decided: dict[Key, int] = {k: i for k, i in first if i is not None}
    kinds = ("rejected", "merged", "new")
    decisions = [
        _decision(k, None if kinds[n % 3] == "new" else i, kinds[n % 3])
        for n, (k, i) in enumerate(sorted(decided.items())[:12])
    ]
    return {
        "landed": {"overture": recorded, "osm": osm},
        "identity": _recorded_identity(),
        "decisions": decisions,
        "overrides": [
            _override(41, "name", "Abraço"),
            _override(41, "website", None),
            _override(20, "phone", "2125550100"),
        ],
        "dohmh": _recorded_dohmh(),
        "requests": {
            **{_ckey(c): 500 + i % 7 for i, c in enumerate(recorded)},
            **{_ckey(c): 900 for c in osm},
        },
    }


def _build_shuffled(inputs: Mapping[str, Any], rng: random.Random | None) -> Any:
    def mix(items: Iterable[Any]) -> list[Any]:
        result = list(items)
        if rng is not None:
            rng.shuffle(result)
        return result

    landed = {source: mix(rows) for source, rows in mix(inputs["landed"].items())}
    return _module().build_cafes(
        landed,
        dict(mix(inputs["identity"].items())),
        mix(inputs["decisions"]),
        mix(inputs["overrides"]),
        mix(inputs["dohmh"]),
        harvest_request_ids=dict(mix(inputs["requests"].items())),
    )


def test_criterion_1_any_permutation_gives_an_identical_output() -> None:
    inputs = _mixed_inputs()
    want = _build_shuffled(inputs, None)
    _check(want)
    assert len(want.cafes) > 38 and want.reviews and want.field_sources
    for seed in range(SHUFFLES):
        got = _build_shuffled(inputs, random.Random(seed))
        assert got == want, f"seed {seed}"
        assert repr(got) == repr(want), f"seed {seed}: equal but not byte-equal"


def test_criterion_1_permutation_of_twins_with_equal_confidence() -> None:
    twins = [
        cand(
            s,
            "Cafe Lumen",
            north_m=i,
            confidence=0.9,
            phone=f"212555010{i}",
            website=f"{s}.example",
        )
        for i, s in enumerate("abcd")
    ]
    want = _run(twins)
    assert len(want.cafes) == 1
    pinned = {_ov(s): 7 for s in "abcd"}
    want_pinned = _run(twins, pinned)
    for seed in range(SHUFFLES):
        mixed = random.Random(seed).sample(twins, len(twins))
        assert repr(_run(mixed)) == repr(want)
        assert repr(_run(mixed, pinned)) == repr(want_pinned)


def test_criterion_1_a_repeated_key_does_not_depend_on_which_copy_comes_first() -> None:
    # The landing tables hold one row per key; a repeat that slips in must not make the
    # result depend on order. The copies differ only in fields plan.py's tiebreak ignores.
    a = cand("a", "Cafe Lumen", phone="2125550101", website="one.example")
    b = dataclasses.replace(a, phone="2125550102", website="two.example")

    def outcome(rows: list[CafeCandidate], identity: Mapping[Key, int]) -> str:
        try:
            return repr(_run(rows, identity))
        except ValueError:
            return "ValueError"

    build = _module().build_cafes
    assert callable(build)
    for identity in ({}, {_ov("a"): 5}):
        assert outcome([a, b], identity) == outcome([b, a], identity)


_HASH_SEED_SCRIPT = """
from tests import test_places_build as t
print(repr(t._build_shuffled(t._mixed_inputs(), None)))
"""


def test_criterion_1_output_does_not_depend_on_the_hash_seed() -> None:
    outputs = []
    for seed in ("1", "2"):
        done = subprocess.run(
            [sys.executable, "-c", _HASH_SEED_SCRIPT],
            cwd=ROOT,
            env={**os.environ, "PYTHONHASHSEED": seed, "PYTHONIOENCODING": "utf-8"},
            capture_output=True,
            check=False,
        )
        assert done.returncode == 0, done.stderr.decode()[-500:]
        outputs.append(done.stdout)
    assert outputs[0] == outputs[1]


def test_spec_build_does_not_change_its_inputs() -> None:
    inputs = _mixed_inputs()
    before = copy.deepcopy(inputs)
    _module().build_cafes(
        inputs["landed"],
        inputs["identity"],
        inputs["decisions"],
        inputs["overrides"],
        inputs["dohmh"],
        harvest_request_ids=inputs["requests"],
    )
    assert inputs == before


def test_spec_empty_inputs_give_an_empty_output() -> None:
    out = _run()
    assert [len(x) for x in (out.cafes, out.sources, out.field_sources, out.reviews)] == [0] * 4


# --- criterion 2: identity is fixed ----------------------------------------------------


def test_criterion_2_a_pinned_key_ignores_a_better_match() -> None:
    # "b" is a perfect match (name, phone, place) for cafe 1 but is pinned to cafe 2.
    landed = [
        cand("a", "Cafe Lumen", phone="2125550101"),
        cand("b", "Cafe Lumen", north_m=1, phone="2125550101"),
        cand("c", "Other Place", north_m=900),
    ]
    out = _run(landed, {_ov("a"): 1, _ov("b"): 2, _ov("c"): 2})
    _check(out)
    assert _links(out) == {_ov("a"): 1, _ov("b"): 2, _ov("c"): 2}
    assert set(_cafes(out)) == {1, 2}


@pytest.mark.parametrize(
    "changes",
    [
        {"operating_status": "permanently_closed"},
        {"operating_status": "closed"},
        {"primary_category": "clothing_store"},
        {"primary_category": None},
        {"primary_category": "bar", "alternate_categories": ("cafe",)},
        {"borough": None, "zipcode": None},
        {"confidence": 0.01},
        {"confidence": None},
        {"name": "NA"},
        {"source": "osm", "source_id": "node/1", "confidence": None},
    ],
    ids=lambda c: ",".join(f"{k}={v}" for k, v in c.items()),
)
def test_criterion_2_a_pinned_key_the_planner_would_drop_stays_linked(
    changes: dict[str, Any],
) -> None:
    c = dataclasses.replace(cand("a", "Cafe Lumen", address="1 Real St"), **changes)
    out = _run([c], {_ckey(c): 17})
    _check(out)
    assert _links(out) == {_ckey(c): 17}
    assert _cafes(out)[17].name == c.name


def test_criterion_2_a_pinned_key_that_is_no_longer_landed_stays_linked() -> None:
    out = _run([cand("a", "Cafe Lumen")], {_ov("a"): 1, _ov("gone"): 1, ("dohmh", "50000001"): 1})
    assert _links(out) == {_ov("a"): 1, _ov("gone"): 1, ("dohmh", "50000001"): 1}
    assert _cafes(out)[1].name == "Cafe Lumen"


def test_criterion_2_a_cafe_with_no_landed_record_left_still_appears() -> None:
    # Its values cannot be rebuilt, so only the id and the link are checked.
    out = _run([cand("a", "Cafe Lumen")], {_ov("a"): 1, _ov("gone"): 2})
    assert set(_cafes(out)) == {1, 2}
    assert _links(out)[_ov("gone")] == 2


def test_criterion_2_live_groups_keep_their_links_and_values() -> None:
    landed, identity, dohmh = _sample_inputs()
    out = _run(landed, identity, dohmh=dohmh)
    _check(out)
    assert _links(out) == identity
    cafes = _cafes(out)
    for group in _sample()["groups"]:
        want = dict(group["cafe"])
        got = cafes[want["id"]]
        if want["id"] == 3474:  # repaired by hand in ``cafes``: needs its override
            want["name"] = group["overture"][0]["names"]["primary"]
        assert {f: getattr(got, f) for f in want} == want
        if group["dohmh"] is not None:
            assert got.camis == group["dohmh"]["camis"]
            assert got.neighborhood_code == group["dohmh"]["neighborhood_code"]
            assert str(got.last_inspection_date) == group["dohmh"]["last_inspection_date"]


def test_criterion_2_odd_dohmh_records_are_kept_as_they_are() -> None:
    rows = _sample()["odd_dohmh"]
    dohmh = [_module().DohmhRecord(**{f: v for f, v in r.items() if f != "cafe_id"}) for r in rows]
    out = _run(identity={("dohmh", r["camis"]): r["cafe_id"] for r in rows}, dohmh=dohmh)
    _check(out)
    cafes = _cafes(out)
    assert set(cafes) == {r["cafe_id"] for r in rows}
    for r in rows:
        for field in ("name", "address", "borough", "zipcode", "phone", "latitude", "longitude"):
            assert getattr(cafes[r["cafe_id"]], field) == r[field]
        written = {f for i, f in _fields(out) if i == r["cafe_id"]}
        assert written == {f for f in FIELDS if r.get(f) is not None}


# --- base values: donor and fill rules -------------------------------------------------


def test_spec_dohmh_fields_come_first_and_overture_fills_website_and_hours() -> None:
    record = _dohmh("50000001", "CAFE LUMEN", address="1 REAL STREET", phone="2125550101")
    c = cand(
        "a",
        "Lumen Café",
        north_m=4,
        address="1 Real St",
        phone="2125550199",
        website="lumen.example",
        opening_hours="Mo-Su 08:00-18:00",
    )
    out = _run([c], {_ov("a"): 1, ("dohmh", "50000001"): 1}, dohmh=[record])
    _check(out)
    row = _cafes(out)[1]
    assert (row.name, row.address, row.phone) == ("CAFE LUMEN", "1 REAL STREET", "2125550101")
    assert (row.latitude, row.longitude) == (record.latitude, record.longitude)
    assert (row.website, row.opening_hours) == ("lumen.example", "Mo-Su 08:00-18:00")


def test_spec_a_closed_or_coffee_role_member_never_donates() -> None:
    landed = [
        cand("a-open", "Corner Coffee", confidence=0.8),
        cand(
            "b-closed",
            "Old Name",
            confidence=0.99,
            status="permanently_closed",
            phone="2125550101",
            website="closed.example",
            address="1 Closed St",
            opening_hours="Mo 08:00-12:00",
        ),
        cand(
            "c-bar",
            "Bar Name",
            confidence=0.98,
            category="bar",
            alternates=("cafe",),
            website="bar.example",
        ),
    ]
    out = _run(landed, {_ckey(c): 1 for c in landed})
    _check(out)
    row = _cafes(out)[1]
    assert row.name == "Corner Coffee"
    assert (row.phone, row.website, row.address, row.opening_hours) == (None,) * 4


def test_spec_a_later_match_fills_a_legacy_cafe_but_never_over_a_member() -> None:
    legacy = cand("a", "Cafe Lumen", confidence=0.8, website="member.example")
    bare = dataclasses.replace(legacy, website=None)
    late = cand("b", "Cafe Lumen", north_m=1, confidence=0.99, website="late.example")
    kept = _run([legacy, late], {_ov("a"): 1})
    filled = _run([bare, late], {_ov("a"): 1}, requests={_ov("a"): 11, _ov("b"): 22})
    for out in (kept, filled):
        _check(out)
        assert _links(out) == {_ov("a"): 1, _ov("b"): 1}
    assert _cafes(kept)[1].website == "member.example"
    assert _cafes(filled)[1].website == "late.example"
    row = _fields(filled)[(1, "website")]
    assert (row.source_record_id, row.harvest_request_id) == ("b", 22)


# --- criterion 3: overrides ------------------------------------------------------------


def test_criterion_3_override_of_3474_wins_over_every_record_update() -> None:
    landed, identity, dohmh = _sample_inputs()
    overrides = [_override(3474, "name", "Caonabo Café")]
    for new_name in (None, "Caonabo Renamed", "Caonabo Café", "Caonabo Cafe\u0301"):
        rows = [
            dataclasses.replace(c, name=new_name)
            if new_name is not None and identity[_ckey(c)] == 3474
            else c
            for c in landed
        ]
        out = _run(rows, identity, overrides=overrides, dohmh=dohmh)
        _check(out)
        assert _cafes(out)[3474].name == "Caonabo Café"
        fields = _fields(out)
        assert (3474, "name") not in fields
        assert (3474, "address") in fields, "only the overridden field loses its row"
        assert (3897, "name") in fields, "another cafe is not touched"


@pytest.mark.parametrize(
    ("field", "value", "want"),
    [
        ("name", "竖斈 Sue Xue - 文玩 ☕️", "竖斈 Sue Xue - 文玩 ☕️"),
        ("address", "2 Other St", "2 Other St"),
        ("borough", "Queens", "Queens"),
        ("zipcode", "11101", "11101"),
        ("phone", None, None),
        ("website", None, None),
        ("opening_hours", "24/7", "24/7"),
        ("latitude", "40.75", 40.75),
        ("longitude", "-73.95", -73.95),
        ("latitude", None, None),
    ],
)
def test_criterion_3_every_owned_field_can_be_overridden(
    field: str, value: str | None, want: object
) -> None:
    c = cand(
        "a",
        "Cafe Lumen",
        address="1 Real St",
        phone="2125550101",
        website="lumen.example",
        opening_hours="Mo 08:00-12:00",
    )
    plain = _cafes(_run([c], {_ov("a"): 1}))[1]
    out = _run([c], {_ov("a"): 1}, overrides=[_override(1, field, value)])
    _check(out)
    got = _cafes(out)[1]
    assert getattr(got, field) == want
    assert type(getattr(got, field)) is type(want)
    assert (1, field) not in _fields(out)
    changed = {f for f, v in _row(got).items() if v != _row(plain)[f]}
    assert changed == {field}


# --- criterion 4: decisions ------------------------------------------------------------


def test_criterion_4_rejected_key_is_never_linked_or_reviewed_against_that_cafe() -> None:
    legacy = cand("a", "Cafe Lumen", phone="2125550101")
    twin = cand("b", "Cafe Lumen", north_m=1, phone="2125550101")
    assert _links(_run([legacy, twin], {_ov("a"): 1}))[_ov("b")] == 1
    out = _run([legacy, twin], {_ov("a"): 1}, [_decision(_ov("b"), 1, "rejected")])
    _check(out)
    links = _links(out)
    assert _ov("b") in links and links[_ov("b")] != 1
    assert (_ov("b"), 1) not in _reviews(out)
    assert links[_ov("a")] == 1


def test_criterion_4_rejecting_one_cafe_leaves_the_other_candidate_open() -> None:
    legacy = [cand("a", "Cafe Lumen"), cand("far", "Cafe Lumen", north_m=20)]
    c = cand("b", "Cafe Lumen", north_m=10)
    identity = {_ov("a"): 1, _ov("far"): 2}
    before = _run([*legacy, c], identity)
    assert _reviews(before) == {(_ov("b"), 1), (_ov("b"), 2)}
    out = _run([*legacy, c], identity, [_decision(_ov("b"), 1, "rejected")])
    _check(out)
    assert _links(out)[_ov("b")] == 2, "the only cafe left is a clear match"


def test_criterion_4_a_rejection_only_binds_its_own_key() -> None:
    legacy = cand("a", "Cafe Lumen")
    b, c = cand("b", "Cafe Lumen", north_m=1), cand("c", "Cafe Lumen", north_m=2)
    out = _run([legacy, b, c], {_ov("a"): 1}, [_decision(_ov("b"), 1, "rejected")])
    _check(out)
    assert _links(out)[_ov("c")] == 1
    assert _links(out)[_ov("b")] != 1


def test_criterion_4_the_same_id_in_another_source_is_another_key() -> None:
    legacy = cand("a", "Cafe Lumen")
    b = cand("same", "Cafe Lumen", north_m=1)
    out = _run([legacy, b], {_ov("a"): 1}, [_decision(("osm", "same"), 1, "rejected")])
    assert _links(out)[_ov("same")] == 1


@pytest.mark.parametrize(
    "changes",
    [
        {},
        {"operating_status": "permanently_closed"},
        {"primary_category": "bar", "alternate_categories": ("cafe",)},
        {"primary_category": "clothing_store"},
        {"confidence": 0.1},
    ],
    ids=lambda c: ",".join(c) or "plain",
)
def test_criterion_4_merged_links_a_key_no_matcher_would_link(changes: dict[str, Any]) -> None:
    c = dataclasses.replace(cand("b", "Nothing Alike", north_m=5000), **changes)
    out = _run(
        [cand("a", "Cafe Lumen"), c],
        {_ov("a"): 1},
        [_decision(_ov("b"), 1, "merged")],
    )
    _check(out)
    assert _links(out) == {_ov("a"): 1, _ov("b"): 1}
    assert not out.reviews
    assert _cafes(out)[1].name == "Cafe Lumen"


def test_criterion_4_merged_with_one_cafe_and_rejected_for_another() -> None:
    legacy = [cand("a", "Cafe Lumen"), cand("far", "Cafe Lumen", north_m=20)]
    c = cand("b", "Cafe Lumen", north_m=1)
    decisions = [_decision(_ov("b"), 1, "rejected"), _decision(_ov("b"), 2, "merged")]
    for order in (decisions, decisions[::-1]):
        out = _run([*legacy, c], {_ov("a"): 1, _ov("far"): 2}, order)
        _check(out)
        assert _links(out)[_ov("b")] == 2
        assert not out.reviews


def test_criterion_4_new_makes_the_key_its_own_cafe() -> None:
    legacy = cand("a", "Cafe Lumen", phone="2125550101")
    clear_match = cand("b", "Cafe Lumen", north_m=1, phone="2125550101")
    low = cand("c", "Quiet Corner", north_m=3000, confidence=0.1)
    out = _run(
        [legacy, clear_match, low],
        {_ov("a"): 1},
        [_decision(_ov("b"), None, "new"), _decision(_ov("c"), None, "new")],
    )
    _check(out)
    assert _links(out) == {
        _ov("a"): 1,
        _ov("b"): _new_id("overture", "b"),
        _ov("c"): _new_id("overture", "c"),
    }
    assert not out.reviews


def test_criterion_4_decisions_about_a_cafe_created_by_the_build() -> None:
    # A person reviews against live cafes, which after cutover include built ones.
    a = cand("a", "Cafe Lumen", confidence=0.99)
    twin = cand("b", "Cafe Lumen", north_m=1)
    other = cand("c", "Nothing Alike", north_m=5000)
    cafe_id = _new_id("overture", "a")
    assert _links(_run([a, twin])) == {_ov("a"): cafe_id, _ov("b"): cafe_id}

    rejected = _run([a, twin], decisions=[_decision(_ov("b"), cafe_id, "rejected")])
    _check(rejected)
    assert _links(rejected)[_ov("a")] == cafe_id
    assert _links(rejected).get(_ov("b"), "absent") not in (cafe_id, "absent")

    merged = _run([a, other], decisions=[_decision(_ov("c"), cafe_id, "merged")])
    _check(merged)
    assert _links(merged) == {_ov("a"): cafe_id, _ov("c"): cafe_id}
    assert _cafes(merged)[cafe_id].name == "Cafe Lumen"


def _recorded_pairs() -> list[tuple[Key, int]]:
    """Every (key, real candidate) today's planner sends to review on the recorded input."""
    return [
        ((r.source, r.source_id), r.candidate_cafe_id)
        for r in _recorded_plan().reviews
        if r.candidate_cafe_id is not None
    ]


def test_criterion_4_sweep_rejecting_every_recorded_match() -> None:
    pairs = _recorded_pairs() + [
        ((r.source, r.source_id), r.cafe_id)
        for r in _recorded_plan().source_rows
        if r.cafe_id is not None
    ]
    assert len(pairs) > 20
    out = _run(
        _recorded(),
        _recorded_identity(),
        [_decision(k, i, "rejected") for k, i in pairs],
        dohmh=_recorded_dohmh(),
    )
    _check(out)
    links = _links(out)
    assert not {(k, links.get(k)) for k, _ in pairs} & set(pairs)
    assert not _reviews(out) & set(pairs)


def test_criterion_4_sweep_merging_every_recorded_review() -> None:
    merged = dict(reversed(_recorded_pairs()))
    assert len(merged) > 5
    out = _run(
        _recorded(),
        _recorded_identity(),
        [_decision(k, i, "merged") for k, i in merged.items()],
        dohmh=_recorded_dohmh(),
    )
    _check(out)
    links = _links(out)
    assert {k: links[k] for k in merged} == merged
    assert not {k for k, _ in _reviews(out)} & set(merged)


# --- criterion 5: ids of new cafes -----------------------------------------------------


def test_criterion_5_id_of_a_single_record_cafe() -> None:
    source_id = "880dcd91-b06e-419c-916b-caab12b38b9a"
    out = _run([cand(source_id, "Caonabo Café")])
    want = 10**12 + int(hashlib.sha256(f"overture:{source_id}".encode()).hexdigest()[:12], 16) % (
        9 * 10**14
    )
    assert set(_cafes(out)) == {want}
    assert _links(out) == {_ov(source_id): want}


def test_criterion_5_the_lowest_key_names_the_group_not_the_best_record() -> None:
    twins = [
        cand("b", "Cafe Lumen Best", confidence=0.99),
        cand("a", "Cafe Lumen Best", north_m=1, confidence=0.75),
        cand("0-closed", "Cafe Lumen Best", north_m=2, status="closed"),
    ]
    out = _run(twins)
    _check(out)
    assert set(_links(out).values()) == {_new_id("overture", "0-closed")}


def test_criterion_5_source_rank_is_dohmh_then_overture_then_osm() -> None:
    # Alphabetical order would put osm before overture, and "node/10" is below "z".
    overture = cand("z", "Cafe Lumen", address="1 Real St")
    osm = cand(
        "node/10",
        "Cafe Lumen",
        north_m=1,
        address="1 Real St",
        source="osm",
        confidence=None,
        category="cafe",
    )
    out = _run([osm, overture])
    _check(out)
    assert set(_links(out).values()) == {_new_id("overture", "z")}

    record = _dohmh("50000001", "CAFE LUMEN", address="1 REAL STREET")
    out = _run([osm, overture], dohmh=[record])
    _check(out)
    links = _links(out)
    assert set(links) == {("dohmh", "50000001"), _ov("z"), ("osm", "node/10")}
    assert set(links.values()) == {_new_id("dohmh", "50000001")}

    alone = _run(dohmh=[record])
    assert _links(alone) == {("dohmh", "50000001"): _new_id("dohmh", "50000001")}


def test_criterion_5_a_group_with_a_pinned_key_keeps_the_pinned_id() -> None:
    pinned_id = _new_id("overture", "b")  # a pin made by hand after cutover
    landed = [cand("b", "Cafe Lumen"), cand("a", "Cafe Lumen", north_m=1)]
    out = _run(landed, {_ov("b"): pinned_id})
    _check(out)
    assert _links(out) == {_ov("a"): pinned_id, _ov("b"): pinned_id}


def test_criterion_5_two_groups_with_the_same_id_raise() -> None:
    first, second = COLLIDING
    assert _new_id("overture", first) == _new_id("overture", second)
    landed = [cand(first, "Cafe Lumen"), cand(second, "Quiet Corner", north_m=3000)]
    assert len(_run(landed[:1]).cafes) == len(_run(landed[1:]).cafes) == 1
    with pytest.raises(ValueError):
        _run(landed)
    # The same two keys in one cafe are one group, so nothing collides.
    together = [cand(first, "Cafe Lumen"), cand(second, "Cafe Lumen", north_m=1)]
    assert len(_run(together).cafes) == 1


def test_criterion_5_a_new_id_equal_to_a_pinned_one_raises() -> None:
    landed = [cand("a", "Cafe Lumen"), cand("b", "Quiet Corner", north_m=3000)]
    with pytest.raises(ValueError):
        _run(landed, {_ov("b"): _new_id("overture", "a")})


# --- criteria 6 and 7, and the sweep against today's planner ---------------------------


def test_criterion_6_no_column_the_build_does_not_own() -> None:
    out = _build_shuffled(_mixed_inputs(), None)
    assert out.cafes
    for row in out.cafes:
        assert not NOT_OWNED & set(_row(row))


def test_criterion_7_unlinked_rows_always_have_a_pending_review() -> None:
    landed = [
        cand("a", "Cafe Lumen"),
        cand("low", "Quiet Corner", north_m=3000, confidence=0.1),
        cand("near", "Cafe Lumen", north_m=150),
    ]
    out = _run(landed, {_ov("a"): 1})
    _check(out)
    assert _reviews(out) == {(_ov("low"), None), (_ov("near"), 1)}


def test_criterion_7_a_new_dohmh_record_without_coordinates_is_not_a_crash() -> None:
    record = _dohmh("41520990", "WORLD BEAN", latitude=None, longitude=None)
    out = _run([cand("a", "Cafe Lumen")], {_ov("a"): 1}, dohmh=[record])
    _check(out)
    assert _links(out)[_ov("a")] == 1


def test_criterion_7_sweep_undecided_keys_follow_build_plan() -> None:
    plan = _recorded_plan()
    out = _run(_recorded(), _recorded_identity(), dohmh=_recorded_dohmh())
    _check(out)
    want: dict[Key, int | None] = dict(_recorded_identity())
    want.update({(r.source, r.source_id): r.cafe_id for r in plan.source_rows})
    for n in plan.new_cafes:
        want.update(dict.fromkeys(n.source_keys, _new_id(*_anchor(n.source_keys))))
    assert _links(out) == want
    assert _reviews(out) == {((r.source, r.source_id), r.candidate_cafe_id) for r in plan.reviews}
    cafes = _cafes(out)
    for n in plan.new_cafes:
        got = cafes[_new_id(*_anchor(n.source_keys))]
        for field in (*FIELDS, "zipcode"):
            assert getattr(got, field) == getattr(n, field), (n.source_keys, field)
    for u in plan.cafe_updates:
        for field, value in u.values.items():
            assert getattr(cafes[u.cafe_id], field) == value


def test_spec_sweep_pinning_the_built_links_rebuilds_the_same_cafes() -> None:
    # What the backfill does with live links: the same members give the same values.
    first = _run(_recorded(), _recorded_identity(), dohmh=_recorded_dohmh())
    pins = {k: i for k, i in _links(first).items() if i is not None}
    landed = [c for c in _recorded() if _ckey(c) in pins]
    second = _run(landed, pins, dohmh=_recorded_dohmh())
    _check(second)
    assert _links(second) == pins
    assert second.cafes == first.cafes


# --- field sources ---------------------------------------------------------------------


def test_spec_field_sources_name_the_record_and_request_of_each_value() -> None:
    landed = [
        cand("a", "Cafe Lumen", confidence=0.99, address="1 Real St"),
        cand("b", "Cafe Lumen", north_m=1, confidence=0.9, website="lumen.example"),
    ]
    out = _run(landed, requests={_ov("a"): 11, _ov("b"): 22})
    _check(out)
    (cafe_id,) = _cafes(out)
    got = {f: (r.source_record_id, r.harvest_request_id) for (_, f), r in _fields(out).items()}
    assert got == {
        "name": ("a", 11),
        "borough": ("a", 11),
        "latitude": ("a", 11),
        "longitude": ("a", 11),
        "address": ("a", 11),
        "website": ("b", 22),
    }
    assert {i for i, _ in _fields(out)} == {cafe_id}


def test_spec_field_source_is_the_donor_not_a_closed_record_with_the_same_value() -> None:
    website = "lumen.example"
    landed = [
        cand(
            "a-closed",
            "Cafe Lumen",
            confidence=0.99,
            status="closed",
            website=website,
            raw={"websites": [website]},
        ),
        cand("b-open", "Cafe Lumen", confidence=0.8, website=website, raw={"websites": [website]}),
    ]
    out = _run(
        landed, {_ckey(c): 1 for c in landed}, requests={_ov("a-closed"): 1, _ov("b-open"): 2}
    )
    row = _fields(out)[(1, "website")]
    assert (row.source_record_id, row.harvest_request_id) == ("b-open", 2)


def test_spec_field_sources_of_a_dohmh_cafe_mix_sources() -> None:
    landed, identity, dohmh = _sample_inputs()
    requests: dict[Key, int | None] = {k: 1000 + n for n, k in enumerate(sorted(identity))}
    out = _run(landed, identity, dohmh=dohmh, requests=requests)
    fields = _fields(out)
    for f in fields.values():
        assert f.harvest_request_id == requests[(f.source, f.source_record_id)]
    for field in ("name", "address", "borough", "phone", "latitude", "longitude"):
        assert (fields[(198, field)].source, fields[(198, field)].source_record_id) == (
            "dohmh",
            "50126422",
        )
    website = fields[(198, "website")]
    assert (website.source, website.source_record_id) == (
        "overture",
        "3d5b72a5-90d8-451b-b6dd-eab8e4fce842",
    )
    assert (3474, "website") not in fields, "a null value has no source row"


def test_spec_a_value_with_an_unknown_request_still_has_its_row() -> None:
    out = _run([cand("a", "Cafe Lumen")], {_ov("a"): 1})
    assert _fields(out)[(1, "name")].harvest_request_id is None
