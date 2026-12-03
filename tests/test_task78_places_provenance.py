"""Acceptance tests for task 78, criterion 1 (place loads): the refresh steps record provenance.

Pinned for the implementer: ``osm_refresh`` and ``overture_refresh`` write, through the
client, one ``harvest_requests`` row for the fetch they ran (provider ``overpass`` with the
Overpass query, or ``overture`` with the release, in ``query_or_params``; never the service
key) and, for every base field a run writes on a cafe (the fields of a new cafe, and each
fill of an existing one), a ``cafe_field_sources`` row ``(cafe_id, field, value, source,
source_record_id, harvest_request_id)``: ``source`` is ``osm`` / ``overture``,
``source_record_id`` is the place's id (the per-item part: an OSM ``<type>/<id>``, an
Overture id) and ``harvest_request_id`` is that run's request. A second identical run adds
no duplicate ``cafe_field_sources`` row (the ``(cafe_id, field, source)`` key).

The client is ``tests.overture_support.FakeDB`` (now holding both provenance tables);
Overpass is ``FakeUrlopen`` over ``tests/fixtures/osm_overpass.json`` and Overture the
recorded East Village release. No network.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from pipeline.places.osm import OVERPASS_QUERY
from tests import refresh_harness as h
from tests.osm_support import FakeUrlopen, fixture_bytes, install_urlopen, overpass_module
from tests.overture_support import FakeDB
from tests.test_osm_refresh_step import SECRET, _run, _seeded_db
from tests.test_overture_refresh_step import _offline  # noqa: F401 - autouse fixture

CAFE_FIELDS = ("name", "address", "phone", "website", "opening_hours")


@pytest.fixture
def overpass(monkeypatch: pytest.MonkeyPatch) -> FakeUrlopen:
    # Import overpass BEFORE patching: its ``from urllib.request import urlopen`` would
    # otherwise bind the fake for good on a first import here, leaking into later tests.
    overpass_module()
    fake = FakeUrlopen([(200, fixture_bytes()), (200, fixture_bytes())])
    install_urlopen(monkeypatch, fake)
    return fake


def _requests(db: FakeDB, provider: str) -> list[dict[str, Any]]:
    return [r for r in db.rows("harvest_requests") if r.get("provider") == provider]


def _new_cafes(db: FakeDB, before: set[int]) -> list[dict[str, Any]]:
    return [c for c in db.rows("cafes") if int(c["id"]) not in before]


def _linked_source_ids(db: FakeDB, source: str) -> dict[int, set[str]]:
    out: dict[int, set[str]] = {}
    for row in db.rows("cafe_sources"):
        if row["source"] == source and row.get("cafe_id") is not None:
            out.setdefault(int(row["cafe_id"]), set()).add(str(row["source_id"]))
    return out


def _check_field_sources(db: FakeDB, source: str, request_id: int, before: set[int]) -> None:
    new = _new_cafes(db, before)
    assert new, "fixture run created no cafe"
    linked = _linked_source_ids(db, source)
    rows = [r for r in db.rows("cafe_field_sources") if r.get("source") == source]
    for cafe in new:
        cid = int(cafe["id"])
        for name in CAFE_FIELDS:
            if cafe.get(name) is None:
                continue
            hits = [r for r in rows if r["cafe_id"] == cid and r["field"] == name]
            assert len(hits) == 1, f"cafe {cid} field {name}: {len(hits)} field-source rows"
            assert hits[0]["value"] == str(cafe[name])
            assert hits[0]["harvest_request_id"] == request_id
            assert str(hits[0]["source_record_id"]) in linked.get(cid, set())


def test_criterion_1_osm_refresh_records_its_overpass_request(overpass: FakeUrlopen) -> None:
    db = _seeded_db()
    result = _run(db)
    assert result.ok, result.summary
    (request,) = _requests(db, "overpass")
    assert request.get("request_key")
    assert OVERPASS_QUERY.strip() in json.dumps(request["query_or_params"]) or any(
        str(v).strip() == OVERPASS_QUERY.strip() for v in request["query_or_params"].values()
    )
    assert SECRET not in json.dumps(db.rows("harvest_requests"), default=str)


def test_criterion_1_osm_refresh_records_field_sources_of_new_cafes(
    overpass: FakeUrlopen,
) -> None:
    db = _seeded_db()
    before = {int(c["id"]) for c in db.rows("cafes")}
    assert _run(db).ok
    (request,) = _requests(db, "overpass")
    _check_field_sources(db, "osm", int(request["id"]), before)


def test_criterion_1_osm_rerun_adds_no_duplicate_field_sources(overpass: FakeUrlopen) -> None:
    db = _seeded_db()
    assert _run(db).ok
    first = len(db.rows("cafe_field_sources"))
    assert first > 0
    assert _run(db).ok
    assert len(db.rows("cafe_field_sources")) == first


def test_criterion_1_overture_refresh_records_release_and_field_sources(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h.use_recorded_places(monkeypatch)
    db = h.seed_recorded_db()
    before = {int(c["id"]) for c in db.rows("cafes")}
    result = h.run_step(db)
    assert result.ok, result.summary
    (request,) = _requests(db, "overture")
    release = result.data.get("release")
    assert release, "the step reports no release"
    assert str(release) in json.dumps(request["query_or_params"])
    _check_field_sources(db, "overture", int(request["id"]), before)
