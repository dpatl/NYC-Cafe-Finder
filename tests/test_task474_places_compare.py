"""Acceptance tests for task 474, criteria 1, 2, 3 and 7: ``python -m pipeline places-compare``.

Pinned for the implementer:

``python -m pipeline places-compare [--json]`` goes through ``pipeline.cli.main(argv, env=...,
client_factory=...)`` like ``trace``, with the code in ``pipeline/places/compare.py``. It only
selects (no write verb, no rpc). Exit codes: 0 the comparison ran, differences or not; 1 a read
failed, or there is not exactly one build to compare (``places_build_cafes`` is empty or holds two
``build_id``), with nothing on stdout; 2 usage; 3 missing settings. Without ``--json`` it prints
text. ``--json`` prints one JSON object::

    {"build_id": "<uuid>",
     "counts": {"cafes": <live cafes>, "cafes_present": <of those, in the build's cafes>,
                "linked_keys": <live cafe_sources with a cafe_id>, "linked_keys_same": <n>,
                "reviews": <live reviews>, "reviews_same": <n>,
                "linked_mentions": <live mentions with a cafe_id>,
                "linked_mentions_present": <n>,
                "extra_cafes": <n>, "extra_links": <n>, "extra_reviews": <n>},
     "unnamed_cafes": [<cafe id>, ...],
     "differences": [{"kind": "...", "cause": "...", "count": <n>, "items": [...]}, ...]}

One group per (kind, cause); ``count`` is the number of items. More keys and counts are fine.
Kinds and their item keys (``live`` and ``build`` are the values as stored, null for none):

- ``missing_cafe``: ``cafe_id``
- ``relinked_key``: ``source, source_id, live, build`` (cafe ids; ``build`` null when the build
  leaves the key unlinked or has no row for it)
- ``missing_review``: ``source, source_id, candidate_cafe_id``
- ``changed_review``: the same and ``live, build`` (statuses)
- ``field_source_request``: ``cafe_id, field, source, live, build`` (request ids); the group also
  has ``by_source``, source -> number of items
- ``missing_mention_cafe``: ``mention_id, cafe_id``
- ``value``: ``cafe_id, field, live, build``
- ``extra_cafe``: ``cafe_id``, a cafe of the build that live lacks; its values are not compared
- ``extra_link``: ``source, source_id, live, build``: the build links the key to cafe ``build``
  and live links it to none (``live`` is null), be it held or without a ``cafe_sources`` row. A
  key live links to another cafe is a ``relinked_key`` only
- ``extra_review``: ``source, source_id, candidate_cafe_id``, a review of the build that live lacks

The ``extra_*`` counts are always there, 0 included, so a report can show that nothing is extra.

``cause`` is free text, but rows that differ for the same reason share one: a name that differs in
spacing only is not in the group of a name that is another name.

A cafe absent from ``places_build_cafes`` is unnamed when the build has source rows linked to it
and none of them has a name (task 469 leaves such a cafe out). With a named source row it should
have been built, so it is missing.
"""

from __future__ import annotations

import copy
import json
import random
import socket
from collections import Counter
from functools import cache
from typing import Any

import pytest

from pipeline.cli import main
from tests import places_build_step_support as build_support
from tests import places_compare_support as s
from tests.places_compare_support import OWNED, CompareClient, World, differences, live_world
from tests.refresh_harness import recorded_places
from tests.test_task469_places_build_step import _ok as run_build

Row = dict[str, Any]
Capture = pytest.CaptureFixture[str]
NOT_OWNED = ("chain", "match_exclude", "work_friendly")


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", blocked)
    monkeypatch.setattr(socket, "create_connection", blocked)


def compare(world: World | CompareClient, capsys: Capture) -> dict[str, Any]:
    client = world.client() if isinstance(world, World) else world
    code = s.run(client, "--json")
    out, err = capsys.readouterr()
    assert code == 0, f"places-compare --json exited {code}: {err[:200]}"
    report = json.loads(out)  # one JSON object and nothing else
    s.check_shape(report)
    return dict(report)


def one(report: dict[str, Any], kind: str) -> Row:
    """The only difference of the report; it must be of ``kind``."""
    found = differences(report)
    assert [d["kind"] for d in found] == [kind], found
    return found[0]


def subset(item: Row, **expected: Any) -> bool:
    return {k: item[k] for k in expected} == expected


# --- criterion 1 ------------------------------------------------------------------------


def test_task474_criterion_1_equal_tables_have_no_difference(capsys: Capture) -> None:
    report = compare(live_world(), capsys)
    assert report["differences"] == []
    assert report["unnamed_cafes"] == []
    assert report["build_id"] == s.BUILD_ID
    links = 20 + 18  # dohmh and overture keys of the 27 cafes
    expected = {
        "cafes": 27,
        "cafes_present": 27,
        "linked_keys": links,
        "linked_keys_same": links,
        "reviews": 16,
        "reviews_same": 16,
        "linked_mentions": 15,
        "linked_mentions_present": 15,
        "extra_cafes": 0,
        "extra_links": 0,
        "extra_reviews": 0,
    }
    assert {k: report["counts"][k] for k in expected} == expected


def test_task474_criterion_1_reports_exactly_the_three_planted_differences(
    capsys: Capture,
) -> None:
    world = live_world()
    world.drop("places_build_cafes", id=81)
    key = {"source": "overture", "source_id": "3d5b72a5-90d8-451b-b6dd-eab8e4fce842"}
    world.find("places_build_sources", **key)["cafe_id"] = 20
    world.built(2217)["name"] = "BAM Rose Cinemas"
    report = compare(world, capsys)

    found = {d["kind"]: d for d in differences(report)}
    assert len(differences(report)) == 3
    assert set(found) == {"missing_cafe", "relinked_key", "value"}
    assert found["missing_cafe"]["cafe_id"] == 81
    assert subset(found["relinked_key"], **key, live=198, build=20)
    changed = {"cafe_id": 2217, "field": "name", "live": "BAMcafé", "build": "BAM Rose Cinemas"}
    assert subset(found["value"], **changed)
    assert report["unnamed_cafes"] == []
    assert report["counts"]["cafes_present"] == 26
    assert report["counts"]["linked_keys_same"] == report["counts"]["linked_keys"] - 1


@pytest.mark.parametrize("field", OWNED)
def test_task474_criterion_1_every_build_owned_column_is_compared(
    capsys: Capture, field: str
) -> None:
    world = live_world()
    cafe = world.built(412)
    changed: object = 41.5 if field in ("latitude", "longitude") else "2020-02-02"
    before = cafe[field] if field != "opening_hours" else None
    cafe[field] = changed
    item = one(compare(world, capsys), "value")
    assert subset(item, cafe_id=412, field=field, live=before, build=changed)


@pytest.mark.parametrize(
    ("field", "live", "build"),
    [
        ("phone", None, ""),
        ("phone", "", None),
        ("address", "44-16 BROADWAY", None),
        ("borough", None, "0"),
        ("name", "CANO COFFEE COMPANY", "CANO COFFEE  COMPANY"),
        ("name", "Burly Coffee", "Burly Coffee "),
        ("name", "Perk Up Coffeehouse", "Perk Up\u00a0Coffeehouse"),
        ("name", "Café Brume", "Cafe\u0301 Brume"),
        ("name", "Joe Coffee", "Joe\u200b Coffee"),
        ("name", "DAWN’S TIL DUSK", "DAWN'S TIL DUSK"),
        ("name", "Starbucks", "STARBUCKS"),
        ("name", "Quán ăn ☕", "Quan an ☕"),
        ("name", "Blank Street", "Blank Street Coffee"),
        ("zipcode", "11215-4623", "11215"),
        ("zipcode", "07074", "7074"),
        ("latitude", None, 0.0),
        ("latitude", 0.0, None),
        ("longitude", 0, None),
        ("latitude", 40.757359723631, 40.757359723632),
        ("last_inspection_date", "2026-07-24", None),
    ],
)
def test_task474_criterion_1_unequal_values_are_reported_as_stored(
    capsys: Capture, field: str, live: object, build: object
) -> None:
    world = live_world()
    world.live(412)[field] = live
    world.built(412)[field] = build
    item = one(compare(world, capsys), "value")
    assert subset(item, cafe_id=412, field=field, live=live, build=build)
    assert (item["live"] is None, item["build"] is None) == (live is None, build is None)


@pytest.mark.parametrize(
    ("field", "live", "build"),
    [
        ("latitude", None, None),  # 0,0 in the raw record, null on both sides
        ("latitude", 40, 40.0),
        ("name", "", ""),
        ("name", "Café ☕ 廣芳園", "Café ☕ 廣芳園"),
        ("opening_hours", None, None),
    ],
)
def test_task474_criterion_1_equal_values_are_not_reported(
    capsys: Capture, field: str, live: object, build: object
) -> None:
    world = live_world()
    world.live(412)[field] = live
    world.built(412)[field] = build
    assert compare(world, capsys)["differences"] == []


def test_task474_spec_value_differences_are_grouped_by_cause(capsys: Capture) -> None:
    """The two double spaces of the task 471 note share a cause; a new name has another."""
    world = live_world()
    world.built(412)["name"] = "CANO COFFEE  COMPANY"
    world.built(1644)["name"] = "ST JOHN'S UNIVERSITY LIBRARY CAFE  (St.Augustine Hall)"
    world.built(20)["name"] = "Another Cafe Entirely"
    found = {d["cafe_id"]: d["cause"] for d in differences(compare(world, capsys), "value")}
    assert set(found) == {412, 1644, 20}
    assert found[412] == found[1644] != found[20]


def test_task474_spec_two_changed_columns_of_one_cafe_are_two_differences(capsys: Capture) -> None:
    world = live_world()
    world.built(7).update(latitude=None, longitude=None)
    found = differences(compare(world, capsys))
    assert {(d["cafe_id"], d["field"]) for d in found} == {(7, "latitude"), (7, "longitude")}


# --- missing and unnamed cafes --------------------------------------------------------------


def _unname(world: World, cafe_id: int) -> None:
    """As the build leaves a pinned cafe with no landed record: no row, nameless sources."""
    world.drop("places_build_cafes", id=cafe_id)
    for row in world.tables["places_build_sources"]:
        if row["cafe_id"] == cafe_id:
            row["name"] = None
    fields = world.tables["places_build_field_sources"]
    fields[:] = [r for r in fields if r["cafe_id"] != cafe_id]


def test_task474_spec_a_cafe_without_a_name_is_unnamed_not_missing(capsys: Capture) -> None:
    world = live_world()
    for cafe_id in (3934, 318):  # one key, and three keys
        _unname(world, cafe_id)
    report = compare(world, capsys)
    assert sorted(report["unnamed_cafes"]) == [318, 3934]
    assert report["differences"] == []  # no value, link or field source difference either
    assert report["counts"]["linked_keys_same"] == report["counts"]["linked_keys"]
    assert report["counts"]["cafes_present"] == 25


def test_task474_spec_an_unbuilt_cafe_with_a_named_record_is_missing(capsys: Capture) -> None:
    """A part-written build: the source rows are there, so it must not pass as unnamed."""
    world = live_world()
    world.drop("places_build_cafes", id=318)
    world.find("places_build_sources", source="dohmh", cafe_id=318)["name"] = None
    report = compare(world, capsys)
    assert one(report, "missing_cafe")["cafe_id"] == 318
    assert report["unnamed_cafes"] == []


def test_task474_spec_a_cafe_with_no_trace_in_the_build_is_missing(capsys: Capture) -> None:
    world = live_world()
    world.drop("places_build_cafes", id=2541)
    world.drop("places_build_sources", cafe_id=2541)
    report = compare(world, capsys)
    assert [d["cafe_id"] for d in differences(report, "missing_cafe")] == [2541]
    [lost] = differences(report, "relinked_key")
    assert subset(lost, source="overture", live=2541, build=None)
    assert len(differences(report)) == 2
    assert report["unnamed_cafes"] == []


# --- linked keys ------------------------------------------------------------------------


def test_task474_spec_an_unlinked_key_is_a_relinked_key_with_no_build_cafe(capsys: Capture) -> None:
    world = live_world()
    world.find("places_build_sources", source="dohmh", source_id="50133687")["cafe_id"] = None
    item = one(compare(world, capsys), "relinked_key")
    assert subset(item, source="dohmh", source_id="50133687", live=412, build=None)


def test_task474_spec_a_key_is_its_source_and_its_id(capsys: Capture) -> None:
    """One source id under two sources, on two cafes; only one of them moves."""
    world = live_world()
    world.source("osm", "50133687", 20, "Twin")
    assert compare(world, capsys)["differences"] == []
    world.find("places_build_sources", source="osm")["cafe_id"] = 412
    item = one(compare(world, capsys), "relinked_key")
    assert subset(item, source="osm", source_id="50133687", live=20, build=412)


def test_task474_spec_a_live_key_without_a_cafe_is_not_a_linked_key(capsys: Capture) -> None:
    world = live_world()
    world.source("overture", "unlinked", None, "Unlinked")
    links = compare(world, capsys)["counts"]["linked_keys"]
    assert links == sum(r["cafe_id"] is not None for r in world.tables["cafe_sources"])


# --- reviews ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("source_id", "candidate"),
    [
        ("0839cea2-46b7-4e15-8585-444db0bfbad3", 45),
        ("6e6d6d0f-45e7-4323-a39f-bf8780599cfa", None),
    ],
)
def test_task474_spec_missing_and_changed_reviews(
    capsys: Capture, source_id: str, candidate: int | None
) -> None:
    key = {"source": "overture", "source_id": source_id, "candidate_cafe_id": candidate}
    world = live_world()
    world.find("cafe_match_reviews", **key)["status"] = "accepted"
    report = compare(world, capsys)
    assert subset(one(report, "changed_review"), **key, live="accepted", build="pending")
    assert report["counts"]["reviews_same"] == 15

    world.drop("places_build_reviews", **key)
    report = compare(world, capsys)
    assert subset(one(report, "missing_review"), **key)
    assert (report["counts"]["reviews"], report["counts"]["reviews_same"]) == (16, 15)


def test_task474_spec_a_review_is_known_by_its_candidate_too(capsys: Capture) -> None:
    """The build holds the key, but against no cafe: the live review is missing."""
    world = live_world()
    source_id = "207e1c47-8a40-4043-944f-ece66b004d9c"
    world.find("places_build_reviews", source_id=source_id)["candidate_cafe_id"] = None
    found = differences(compare(world, capsys))
    assert {(d["kind"], d["source_id"], d["candidate_cafe_id"]) for d in found} == {
        ("missing_review", source_id, 163),
        ("extra_review", source_id, None),
    }
    assert len(found) == 2


# --- criterion 2: what only the build has -----------------------------------------------------

HELD = "0839cea2-46b7-4e15-8585-444db0bfbad3"  # live holds it for review against cafe 45
HELD_TOO = "6e6d6d0f-45e7-4323-a39f-bf8780599cfa"  # against no cafe
NEW_CAFE = 262_418_713_664_021  # an id the build made up; see NEW_ID_BASE in build.py


@pytest.mark.parametrize("linked_to", [412, NEW_CAFE])
def test_task474_criterion_2_reports_exactly_the_three_extras(
    capsys: Capture, linked_to: int
) -> None:
    """The held key goes to a live cafe, or to the new cafe as in the first live build."""
    world = live_world()
    world.extra_cafe(NEW_CAFE)
    world.find("places_build_sources", source_id=HELD)["cafe_id"] = linked_to
    world.extra_review("overture", HELD_TOO, 20)
    report = compare(world, capsys)

    found = {d["kind"]: d for d in differences(report)}
    assert len(differences(report)) == 3
    assert set(found) == {"extra_cafe", "extra_link", "extra_review"}
    assert found["extra_cafe"]["cafe_id"] == NEW_CAFE
    link = {"source": "overture", "source_id": HELD, "live": None, "build": linked_to}
    assert subset(found["extra_link"], **link)
    review = {"source": "overture", "source_id": HELD_TOO, "candidate_cafe_id": 20}
    assert subset(found["extra_review"], **review)
    counts = report["counts"]
    assert [counts[f"extra_{n}"] for n in ("cafes", "links", "reviews")] == [1, 1, 1]
    # What live has is all there, so only the extras tell this build from a good one.
    for name in ("cafes", "linked_keys", "reviews", "linked_mentions"):
        same = {"cafes": "cafes_present", "linked_mentions": "linked_mentions_present"}
        assert counts[same.get(name, f"{name}_same")] == counts[name], name


@pytest.mark.parametrize("candidate", [None, 7, NEW_CAFE])
def test_task474_criterion_2_an_extra_review_of_any_candidate(
    capsys: Capture, candidate: int | None
) -> None:
    world = live_world()
    world.extra_review("overture", HELD, candidate)
    item = one(compare(world, capsys), "extra_review")
    assert subset(item, source="overture", source_id=HELD, candidate_cafe_id=candidate)


def test_task474_criterion_2_a_review_is_extra_by_source_and_exact_id(capsys: Capture) -> None:
    world = live_world()
    extra = [("osm", HELD), ("overture", HELD[:-1]), ("overture", HELD.upper())]
    for source, source_id in extra:
        world.extra_review(source, source_id, 45)
    found = differences(compare(world, capsys))
    assert {d["kind"] for d in found} == {"extra_review"}
    assert sorted((d["source"], d["source_id"]) for d in found) == sorted(extra)


def test_task474_criterion_2_a_link_is_extra_by_source_and_exact_id(capsys: Capture) -> None:
    """Live links the DOHMH key; the build also links the same id text of another source."""
    world = live_world()
    world.source("osm", "50133687", None, "Twin")
    assert compare(world, capsys)["differences"] == []
    world.find("places_build_sources", source="osm")["cafe_id"] = 412
    item = one(compare(world, capsys), "extra_link")
    assert subset(item, source="osm", source_id="50133687", live=None, build=412)


def test_task474_criterion_2_a_linked_key_live_has_no_row_for_is_extra(capsys: Capture) -> None:
    world = live_world()
    row = {"build_id": s.BUILD_ID, "source": "osm", "source_id": "node/1", "cafe_id": 20}
    world.tables["places_build_sources"].append({**row, "name": "New Node", "raw": {}})
    item = one(compare(world, capsys), "extra_link")
    assert subset(item, source="osm", source_id="node/1", live=None, build=20)


def test_task474_criterion_2_a_moved_link_is_relinked_and_not_extra(capsys: Capture) -> None:
    world = live_world()
    world.find("places_build_sources", source="dohmh", source_id="50133687")["cafe_id"] = 20
    report = compare(world, capsys)
    one(report, "relinked_key")
    assert report["counts"]["extra_links"] == 0


def test_task474_criterion_2_a_resolved_live_review_is_changed_and_not_extra(
    capsys: Capture,
) -> None:
    world = live_world()
    world.find("cafe_match_reviews", source_id=HELD)["status"] = "rejected"
    report = compare(world, capsys)
    one(report, "changed_review")
    assert report["counts"]["extra_reviews"] == 0


def test_task474_criterion_2_a_cafe_swapped_for_another_is_missing_and_extra(
    capsys: Capture,
) -> None:
    """The totals agree, 27 and 27, so a check on totals alone would pass it."""
    world = live_world()
    world.drop("places_build_cafes", id=81)
    world.extra_cafe(NEW_CAFE, name=world.live(81)["name"])
    found = differences(compare(world, capsys))
    assert sorted((d["kind"], d["cafe_id"]) for d in found) == [
        ("extra_cafe", NEW_CAFE),
        ("missing_cafe", 81),
    ]


# --- field sources ------------------------------------------------------------------------


@pytest.mark.parametrize(("live", "build"), [(114, None), (None, 114), (114, 735)])
def test_task474_spec_a_field_source_on_another_request(
    capsys: Capture, live: int | None, build: int | None
) -> None:
    world = live_world()
    key = {"cafe_id": 2217, "field": "name", "source": "overture"}
    world.find("cafe_field_sources", **key)["harvest_request_id"] = live
    world.find("places_build_field_sources", **key)["harvest_request_id"] = build
    report = compare(world, capsys)
    assert subset(one(report, "field_source_request"), **key, live=live, build=build)


def test_task474_spec_only_re_emitted_field_sources_are_checked(capsys: Capture) -> None:
    """The build never deletes one, so a row it does not make is no difference."""
    world = live_world()
    world.drop("places_build_field_sources", cafe_id=2217, field="name")
    row = world.find("cafe_field_sources", cafe_id=412, field="name", source="dohmh")
    # Another source's row for the same field, which the build has none of.
    world.tables["cafe_field_sources"].append(
        {**row, "id": 9999, "source": "overture", "harvest_request_id": 114}
    )
    assert compare(world, capsys)["differences"] == []


def test_task474_spec_field_source_differences_are_counted_by_source(capsys: Capture) -> None:
    """The task 471 note: no request on any Overture row. DOHMH was landed as request 735."""
    world = live_world()
    for row in world.tables["places_build_field_sources"]:
        row["harvest_request_id"] = None if row["source"] == "overture" else 735
    report = compare(world, capsys)
    expected = Counter(r["source"] for r in world.tables["places_build_field_sources"])
    assert len(expected) == 2
    found = differences(report)
    assert {d["kind"] for d in found} == {"field_source_request"}
    assert Counter(d["source"] for d in found) == expected
    assert {(d["source"], d["live"], d["build"]) for d in found} == {
        ("dohmh", 113, 735),
        ("overture", 114, None),
    }


# --- mentions ------------------------------------------------------------------------------


def test_task474_spec_a_mention_of_a_cafe_the_build_lacks(capsys: Capture) -> None:
    world = live_world()
    world.drop("places_build_cafes", id=1116)  # two mentions
    world.mention(2, 1116, superseded=True)  # a superseded mention still points at its cafe
    world.mention(4, None)
    report = compare(world, capsys)
    found = {(d["mention_id"], d["cafe_id"]) for d in differences(report, "missing_mention_cafe")}
    assert found == {(862, 1116), (991, 1116), (2, 1116)}
    assert [d["cafe_id"] for d in differences(report, "missing_cafe")] == [1116]
    assert len(differences(report)) == 4
    counts = report["counts"]
    assert (counts["linked_mentions"], counts["linked_mentions_present"]) == (16, 13)


# --- criterion 7 ------------------------------------------------------------------------


def test_task474_criterion_7_columns_the_build_does_not_own_never_differ(capsys: Capture) -> None:
    world = live_world()
    flagged = {name: sum(c[name] is not None for c in world.tables["cafes"]) for name in NOT_OWNED}
    assert all(flagged.values()), flagged  # the sample has each kind
    for cafe in world.tables["cafes"]:
        cafe.update(category="cafe", location_count=3, is_airport=False, not_yet_inspected=True)
        cafe.update(match_exclude_reason="x", updated_at="2026-12-30T00:00:00+00:00")
    assert compare(world, capsys)["differences"] == []


def test_task474_criterion_7_cafe_3474(capsys: Capture) -> None:
    """Its override makes the names equal; the mis-encoded source name is no difference."""
    world = live_world()
    assert world.find("places_build_sources", cafe_id=3474)["name"] == "Caonabo CafÃ©"
    assert compare(world, capsys)["differences"] == []
    world.built(3474)["name"] = "Caonabo CafÃ©"  # as built without the override
    item = one(compare(world, capsys), "value")
    assert subset(item, cafe_id=3474, field="name", live="Caonabo Café", build="Caonabo CafÃ©")


# --- a real build over the recorded records --------------------------------------------------


@cache
def _recorded_tables() -> dict[str, list[Row]]:
    """The step's own build of 183 DOHMH and 346 Overture records, and its live tables.

    DOHMH cafes have the values recorded from live; the rest is what the build made.
    """
    dohmh = build_support.dohmh_live()
    places = recorded_places()
    pins = [build_support.pin("dohmh", raw["camis"], live["id"]) for raw, live in dohmh]
    pins += [build_support.pin("overture", r["id"], 5000 + i) for i, r in enumerate(places[::3])]
    build = build_support.FakeClient(
        {
            "dohmh_places": [build_support.dohmh_row(raw, 113) for raw, _ in dohmh],
            "overture_places": [build_support.overture_row(raw, 114) for raw in places],
            "cafe_identity": pins,
        }
    )
    run_build(build)
    shadow = build.shadow()

    def copied(table: str) -> list[Row]:
        rows = [{k: v for k, v in r.items() if k != "build_id"} for r in shadow[table]]
        return [{**r, "id": r.get("id", i)} for i, r in enumerate(rows, 1)]

    recorded = {live["id"]: live for _, live in dohmh}
    cafes = [{**c, **recorded.get(c["id"], {})} for c in copied("places_build_cafes")]
    mentions = [{"id": i, "cafe_id": c["id"]} for i, c in enumerate(cafes[::4], 1)]
    return {
        **shadow,
        "cafes": cafes,
        "cafe_sources": copied("places_build_sources"),
        "cafe_field_sources": copied("places_build_field_sources"),
        "cafe_match_reviews": copied("places_build_reviews"),
        "cafe_mentions": mentions,
    }


def test_task474_sweep_a_build_of_recorded_live_records_equals_live(capsys: Capture) -> None:
    tables = copy.deepcopy(_recorded_tables())
    assert len(tables["cafes"]) > 250 and tables["cafe_match_reviews"]
    # Pages of 40 rows, in an unstable order: an unordered or single read shows as differences.
    report = compare(CompareClient(tables, cap=40), capsys)
    assert report["differences"] == []
    assert report["counts"]["cafes_present"] == len(tables["cafes"])
    assert report["counts"]["reviews_same"] == len(tables["cafe_match_reviews"])


def test_task474_sweep_every_planted_difference_is_found_and_nothing_else(capsys: Capture) -> None:
    rng = random.Random(474)
    tables = copy.deepcopy(_recorded_tables())
    expected: Counter[tuple[object, ...]] = Counter()

    gone = {c["id"] for c in rng.sample(tables["places_build_cafes"], 15)}
    build_cafes = [c for c in tables["places_build_cafes"] if c["id"] not in gone]
    tables["places_build_cafes"] = build_cafes
    expected.update(("missing_cafe", i) for i in gone)
    expected.update(
        ("missing_mention_cafe", m["id"]) for m in tables["cafe_mentions"] if m["cafe_id"] in gone
    )
    for cafe in rng.sample(build_cafes, 40):
        field = rng.choice(OWNED)
        cafe[field] = -1.5 if field in ("latitude", "longitude") else "planted"
        expected["value", cafe["id"], field] += 1
    linked = [r for r in tables["places_build_sources"] if r["cafe_id"] is not None]
    for row in rng.sample(linked, 20):
        row["cafe_id"] = rng.choice([None, 77_000_000])
        expected["relinked_key", row["source"], row["source_id"]] += 1
    for row in rng.sample(tables["places_build_field_sources"], 30):
        row["harvest_request_id"] = 735
        expected["field_source_request", row["cafe_id"], row["field"], row["source"]] += 1
    reviews = tables["places_build_reviews"]
    chosen = rng.sample(range(len(reviews)), 6)
    for n, i in enumerate(chosen):
        kind = "changed_review" if n % 2 else "missing_review"
        r = reviews[i]
        expected[kind, r["source"], r["source_id"], r["candidate_cafe_id"]] += 1
        r["status"] = "rejected"
    lost = set(chosen[::2])
    tables["places_build_reviews"] = [r for i, r in enumerate(reviews) if i not in lost]
    # Live lacks these: whole cafes, the cafe of a key, and reviews.
    referred = {m["cafe_id"] for m in tables["cafe_mentions"]} | gone
    valued = {key[1] for key in expected if key[0] == "value"}
    free = [c["id"] for c in tables["cafes"] if c["id"] not in referred | valued]
    unlive = set(rng.sample(free, 8))
    tables["cafes"] = [c for c in tables["cafes"] if c["id"] not in unlive]
    expected.update(("extra_cafe", i) for i in unlive)
    relinked = {key[1:] for key in expected if key[0] == "relinked_key"}
    links = {(r["source"], r["source_id"]): r for r in tables["cafe_sources"] if r["cafe_id"]}
    for key in rng.sample(sorted(set(links) - relinked), 12):
        links[key]["cafe_id"] = None
        expected["extra_link", *key] += 1
    kept = [r for i, r in enumerate(tables["cafe_match_reviews"]) if i not in chosen]
    for r in rng.sample(kept, 6):
        tables["cafe_match_reviews"].remove(r)
        expected["extra_review", r["source"], r["source_id"], r["candidate_cafe_id"]] += 1

    names = {
        "missing_cafe": ("cafe_id",),
        "missing_mention_cafe": ("mention_id",),
        "value": ("cafe_id", "field"),
        "relinked_key": ("source", "source_id"),
        "field_source_request": ("cafe_id", "field", "source"),
        "missing_review": ("source", "source_id", "candidate_cafe_id"),
        "changed_review": ("source", "source_id", "candidate_cafe_id"),
        "extra_cafe": ("cafe_id",),
        "extra_link": ("source", "source_id"),
        "extra_review": ("source", "source_id", "candidate_cafe_id"),
    }
    report = compare(CompareClient(tables, cap=40), capsys)
    found = Counter(
        (d["kind"], *(d[name] for name in names[d["kind"]])) for d in differences(report)
    )
    assert found == expected
    # The same rows stored in another order give the same report.
    for rows in tables.values():
        rng.shuffle(rows)
    assert compare(CompareClient(tables), capsys) == report


# --- criterion 3 and the command itself --------------------------------------------------------


def test_task474_criterion_3_it_only_selects_and_reads_both_sides(capsys: Capture) -> None:
    world = live_world()
    world.drop("places_build_cafes", id=81)
    client = world.client()
    before = copy.deepcopy(client.tables)
    for args in ((), ("--json",)):
        assert s.run(client, *args) == 0  # run() asserts there was no write and no rpc
    capsys.readouterr()
    assert client.tables == before
    assert {c.method for c in client.calls} == {"select"}
    assert client.reads >= set(s.LIVE_COLUMNS) | set(build_support.SHADOW)


def test_task474_text_output_names_the_differences(capsys: Capture) -> None:
    world = live_world()
    world.drop("places_build_cafes", id=81)
    world.built(2217)["name"] = "BAM Rose Cinemas"
    _unname(world, 3934)
    world.extra_cafe(NEW_CAFE)
    world.find("places_build_sources", source_id=HELD)["cafe_id"] = NEW_CAFE
    world.extra_review("overture", HELD_TOO, 20)
    assert s.run(world.client()) == 0
    out = capsys.readouterr().out
    assert not out.lstrip().startswith("{")
    names = ("missing_cafe", "81", "value", "2217", "BAM Rose Cinemas", "unnamed", "3934")
    extras = ("extra_cafe", str(NEW_CAFE), "extra_link", HELD, "extra_review", HELD_TOO)
    for expected in (*names, *extras):
        assert expected in out, expected


@pytest.mark.parametrize("args", [(), ("--json",)])
def test_task474_no_build_is_an_error_not_4648_missing_cafes(
    capsys: Capture, args: tuple[str, ...]
) -> None:
    world = live_world()
    for table in build_support.SHADOW:
        world.tables[table].clear()
    assert s.run(world.client(), *args) == 1
    out, err = capsys.readouterr()
    assert out == "" and "build" in err


def test_task474_two_builds_are_refused(capsys: Capture) -> None:
    """After a failed run the shadow tables can hold two builds (task 469)."""
    world = live_world()
    world.tables["places_build_cafes"].append({**world.built(7), "build_id": s.OTHER_BUILD_ID})
    assert s.run(world.client(), "--json") == 1
    out, err = capsys.readouterr()
    assert out == "" and "build" in err


def test_task474_rows_left_by_another_build_are_not_mixed_in(capsys: Capture) -> None:
    """Refusing them is fine too; using them is not."""
    world = live_world()
    key = {"source": "dohmh", "source_id": "50133687"}
    old = {**world.find("places_build_sources", **key), "build_id": s.OTHER_BUILD_ID, "cafe_id": 1}
    world.tables["places_build_sources"].insert(0, old)
    world.tables["places_build_sources"].append(dict(old))
    code = s.run(world.client(), "--json")
    out, err = capsys.readouterr()
    if code == 0:
        assert json.loads(out)["differences"] == []
    else:
        assert (code, out) == (1, "") and "build" in err


@pytest.mark.parametrize("table", [*s.LIVE_COLUMNS, *build_support.SHADOW])
def test_task474_a_failed_read_is_exit_1_without_details(capsys: Capture, table: str) -> None:
    client = live_world().client()

    def fail(call: build_support.Call, _when: str) -> Exception | None:
        return RuntimeError(f"boom {s.SECRET}") if call.table == table else None

    client.fail = fail
    assert s.run(client, "--json") == 1
    out, err = capsys.readouterr()
    assert out == ""
    assert "RuntimeError" in err and "boom" not in err and "sb_secret" not in err


def test_task474_missing_settings_exit_3_before_any_client(capsys: Capture) -> None:
    def factory(_settings: Any) -> Any:
        raise AssertionError("no client without settings")

    assert main(["places-compare"], env={}, client_factory=factory) == 3
    assert "SUPABASE_SERVICE_KEY" in capsys.readouterr().err


@pytest.mark.parametrize("args", [("--jsn",), ("extra",), ("--json", "extra"), ("",)])
def test_task474_bad_arguments_are_a_usage_error(capsys: Capture, args: tuple[str, ...]) -> None:
    client = live_world().client()
    assert s.run(client, *args) == 2
    assert client.calls == []
    assert "places-compare [--json]" in capsys.readouterr().err


def test_task474_help_lists_the_command(capsys: Capture) -> None:
    assert main(["--help"], env={}) == 0
    assert "places-compare" in capsys.readouterr().out
