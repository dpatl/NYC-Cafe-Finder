"""Acceptance tests for task 79, criterion 3: the refresh steps heal missing field sources.

Pinned for the implementer: ``osm_refresh`` and ``overture_refresh`` run a healing pass
after their own ``cafe_field_sources`` upsert. It finds the cafes that refresh source
created (``cafes.source`` is ``osm`` / ``overture``) that have NO ``cafe_field_sources``
row at all (a cafe created by an earlier run whose field-source upsert failed) and
writes one row per non-null base field (``pipeline.places.provenance.FIELDS``):
``value`` the cafe's column as text, ``source`` the refresh source, ``source_record_id``
one of the cafe's linked ``cafe_sources`` ids for that source, ``harvest_request_id`` an
existing ``harvest_requests`` row of that provider. It upserts on
``(cafe_id, field, source)`` with ``ignore_duplicates`` like ``record_field_sources``, so
a re-run writes nothing. It never attributes a cafe of another source (a DOHMH cafe) to
the refresh. The step reports the rows it healed as
``data["provenance"]["field_sources_healed"]`` (an int; 0 when nothing was missing), and
a failed heal write is an error recorded by exception type only (``ok`` false).

Clients are ``tests.overture_support.FakeDB`` (PostgREST caps a response at 1000 rows,
so the pass must page), Overpass is ``FakeUrlopen`` over ``tests/fixtures/osm_overpass.json``
and Overture the recorded East Village release. No network.
"""

from __future__ import annotations

import copy
from typing import Any

import pytest

from pipeline.places.provenance import FIELDS
from tests import refresh_harness as h
from tests.osm_support import FakeUrlopen, fixture_bytes, install_urlopen, overpass_module
from tests.overture_support import Call, FakeDB, FakeWriteError
from tests.test_osm_refresh_step import _run as run_osm
from tests.test_osm_refresh_step import _seeded_db as seeded_osm_db
from tests.test_overture_refresh_step import _offline  # noqa: F401 - autouse fixture

PROVIDER = {"osm": "overpass", "overture": "overture"}


@pytest.fixture
def overpass(monkeypatch: pytest.MonkeyPatch) -> FakeUrlopen:
    overpass_module()
    fake = FakeUrlopen([(200, fixture_bytes()) for _ in range(4)])
    install_urlopen(monkeypatch, fake)
    return fake


def _fail_field_sources(call: Call) -> Exception | None:
    if call.table == "cafe_field_sources" and call.method != "select":
        return FakeWriteError("injected cafe_field_sources failure with secret body text")
    return None


def _created(db: FakeDB, source: str) -> list[dict[str, Any]]:
    return [c for c in db.rows("cafes") if c.get("source") == source]


def _healed(result: Any) -> int:
    provenance = result.data.get("provenance")
    assert isinstance(provenance, dict), result.data
    count = provenance.get("field_sources_healed")
    assert isinstance(count, int) and not isinstance(count, bool), provenance
    return count


def _assert_every_created_cafe_has_field_sources(db: FakeDB, source: str) -> None:
    cafes = _created(db, source)
    assert cafes, f"no {source} cafe was created"
    request_ids = {
        r["id"] for r in db.rows("harvest_requests") if r.get("provider") == PROVIDER[source]
    }
    linked: dict[int, set[str]] = {}
    for row in db.rows("cafe_sources"):
        if row["source"] == source and row.get("cafe_id") is not None:
            linked.setdefault(int(row["cafe_id"]), set()).add(str(row["source_id"]))
    rows = db.rows("cafe_field_sources")
    for cafe in cafes:
        cid = int(cafe["id"])
        for name in FIELDS:
            if cafe.get(name) is None:
                continue
            hits = [r for r in rows if r["cafe_id"] == cid and r["field"] == name]
            assert len(hits) == 1, f"cafe {cid} field {name}: {len(hits)} rows"
            hit = hits[0]
            assert hit["source"] == source
            assert hit["value"] == str(cafe[name]), (cid, name)
            assert str(hit["source_record_id"]) in linked.get(cid, set()), (cid, name)
            assert hit["harvest_request_id"] in request_ids, (cid, name)


def _identity_rows(db: FakeDB, source_filter: Any) -> set[tuple[Any, ...]]:
    cafes = {int(c["id"]): c for c in db.rows("cafes")}
    out = set()
    for r in db.rows("cafe_field_sources"):
        cafe = cafes[int(r["cafe_id"])]
        if not source_filter(cafe):
            continue
        ident = (
            cafe["name"],
            round(float(cafe["latitude"]), 7),
            round(float(cafe["longitude"]), 7),
        )
        out.add((ident, r["field"], r["value"], r["source"], r["source_record_id"]))
    return out


# --- Overture --------------------------------------------------------------------------


def _overture_failed_then_healed(monkeypatch: pytest.MonkeyPatch) -> tuple[FakeDB, Any, Any]:
    h.use_recorded_places(monkeypatch)
    db = h.seed_recorded_db()
    db.fail_rules.append(_fail_field_sources)
    first = h.run_step(db)
    assert not first.ok, "the injected field-source failure must be reported"
    assert not db.rows("cafe_field_sources")
    assert _created(db, "overture"), "the recorded run created no cafe"
    db.fail_rules.clear()
    second = h.run_step(db)
    return db, first, second


def test_criterion_3_overture_heals_field_sources_after_failed_upsert(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db, _first, second = _overture_failed_then_healed(monkeypatch)
    assert second.ok, second.summary
    _assert_every_created_cafe_has_field_sources(db, "overture")


def test_criterion_3_overture_reports_rows_healed(monkeypatch: pytest.MonkeyPatch) -> None:
    db, _first, second = _overture_failed_then_healed(monkeypatch)
    created = {int(c["id"]) for c in _created(db, "overture")}
    healed_rows = [r for r in db.rows("cafe_field_sources") if r["cafe_id"] in created]
    assert _healed(second) == len(healed_rows) > 0


def test_criterion_3_overture_heal_converges_to_a_clean_run(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    healed, _first, _second = _overture_failed_then_healed(monkeypatch)
    clean = h.seed_recorded_db()
    assert h.run_step(clean).ok
    assert h.run_step(clean).ok

    def is_overture(c: dict[str, Any]) -> bool:
        return c.get("source") == "overture"

    assert _identity_rows(healed, is_overture) == _identity_rows(clean, is_overture)


def test_criterion_3_adversarial_heal_never_attributes_other_cafes_to_the_refresh(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    healed, _first, _second = _overture_failed_then_healed(monkeypatch)
    clean = h.seed_recorded_db()
    assert h.run_step(clean).ok

    def is_other(c: dict[str, Any]) -> bool:
        return c.get("source") != "overture"

    extra = _identity_rows(healed, is_other) - _identity_rows(clean, is_other)
    assert not extra, f"heal attributed non-overture cafes to overture: {sorted(extra)[:3]}"


def test_criterion_3_overture_heal_is_idempotent(monkeypatch: pytest.MonkeyPatch) -> None:
    db, _first, _second = _overture_failed_then_healed(monkeypatch)
    before = copy.deepcopy(db.rows("cafe_field_sources"))
    third = h.run_step(db)
    assert third.ok, third.summary
    assert _healed(third) == 0
    assert db.rows("cafe_field_sources") == before


def test_criterion_3_clean_run_heals_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    h.use_recorded_places(monkeypatch)
    db = h.seed_recorded_db()
    first = h.run_step(db)
    assert first.ok, first.summary
    assert _healed(first) == 0
    count = len(db.rows("cafe_field_sources"))
    assert _healed(h.run_step(db)) == 0
    assert len(db.rows("cafe_field_sources")) == count


def test_criterion_3_failed_heal_write_is_reported_by_type_only(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h.use_recorded_places(monkeypatch)
    db = h.seed_recorded_db()
    db.fail_rules.append(_fail_field_sources)
    assert not h.run_step(db).ok
    second = h.run_step(db)  # still failing: neither the upsert nor the heal can land
    assert not second.ok
    assert "secret body text" not in second.summary
    assert "secret body text" not in repr(second.data)
    assert any("FakeWriteError" in e for e in second.data.get("errors", []))
    assert not db.rows("cafe_field_sources")


# --- OSM --------------------------------------------------------------------------------


def test_criterion_3_osm_heals_field_sources_after_failed_upsert(overpass: FakeUrlopen) -> None:
    db = seeded_osm_db()
    db.fail_rules.append(_fail_field_sources)
    assert not run_osm(db).ok
    assert not db.rows("cafe_field_sources")
    db.fail_rules.clear()
    second = run_osm(db)
    assert second.ok, second.summary
    assert _healed(second) > 0
    _assert_every_created_cafe_has_field_sources(db, "osm")
    before = copy.deepcopy(db.rows("cafe_field_sources"))
    third = run_osm(db)
    assert _healed(third) == 0
    assert db.rows("cafe_field_sources") == before


def test_criterion_3_osm_heal_leaves_the_dohmh_cafe_alone(overpass: FakeUrlopen) -> None:
    db = seeded_osm_db()
    db.fail_rules.append(_fail_field_sources)
    run_osm(db)
    db.fail_rules.clear()
    run_osm(db)
    dohmh = {int(c["id"]) for c in db.rows("cafes") if c.get("source") == "dohmh"}
    for row in db.rows("cafe_field_sources"):
        if row["cafe_id"] in dohmh:
            assert row["field"] not in ("name", "borough", "latitude", "longitude"), (
                f"heal attributed DOHMH cafe {row['cafe_id']} {row['field']} to osm"
            )


# --- sweep: more orphan cafes than one response holds ------------------------------------


ORPHANS = 1205


def _seed_orphans(db: FakeDB) -> list[int]:
    """``ORPHANS`` osm cafes far from the fixture, linked, with no field-source rows."""
    ids = []
    for i in range(ORPHANS):
        cid = 500000 + i
        ids.append(cid)
        db.seed(
            "cafes",
            [
                {
                    "id": cid,
                    "source": "osm",
                    "camis": None,
                    "name": f"T79 Orphan {i}",
                    "address": f"{i} T79 Street" if i % 2 else None,
                    "borough": "Staten Island",
                    "zipcode": None,
                    "phone": None,
                    "website": None,
                    "latitude": 40.5 + i * 1e-5,
                    "longitude": -74.2,
                    "opening_hours": None,
                }
            ],
        )
        db.seed(
            "cafe_sources",
            [
                {
                    "id": 700000 + i,
                    "source": "osm",
                    "source_id": f"node/79{i:06d}",
                    "cafe_id": cid,
                    "name": f"T79 Orphan {i}",
                    "confidence": None,
                    "raw": {},
                }
            ],
        )
    return ids


def test_criterion_3_sweep_heal_pages_past_the_response_cap(overpass: FakeUrlopen) -> None:
    db = seeded_osm_db()
    ids = set(_seed_orphans(db))
    result = run_osm(db)
    assert result.ok, result.summary
    covered = {r["cafe_id"] for r in db.rows("cafe_field_sources") if r["field"] == "name"}
    missing = ids - covered
    assert not missing, f"{len(missing)} of {ORPHANS} orphan cafes were not healed"
    for row in db.rows("cafe_field_sources"):
        if row["cafe_id"] in ids:
            assert row["source"] == "osm"
            assert row["source_record_id"] == f"node/79{row['cafe_id'] - 500000:06d}"
    assert _healed(result) >= ORPHANS * 4  # name, borough, latitude, longitude at least
