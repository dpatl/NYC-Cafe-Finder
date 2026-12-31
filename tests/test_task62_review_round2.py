"""Task 62, review round 2: failing tests for the reviewer's five points.

1. (must-fix) The Overture new-cafe rule is unchanged: ``opening_hours`` "closed" on
   an Overture place does not stop it qualifying (it did not on main 45f683f).
2. (must-fix) An Overpass 200 whose ``remark`` is a runtime error (a server timeout,
   say) raises ``OverpassError`` without echoing the body; ``osm_refresh`` is then
   ``ok=False`` and writes nothing. A 200 without a remark, or with a non-error
   remark, still returns normally.
3. ``from_osm`` maps ``opening_hours`` "closed"/"off" (case and surrounding whitespace
   ignored) to ``operating_status == "closed"``, so the plan's existing handling of
   closed places applies: no new cafe, no pending review when nothing matches
   (``skipped_closed``), linked on an accept but never donating, so "closed" is never
   copied into a matched cafe's empty ``opening_hours``.
4. A ZIP starting with 0 (New Jersey, Connecticut, ...) gives no borough, before the
   polygon fallback. A ZIP that is not in the NYC table but not out of state (Floral
   Park 11001) still falls back to the polygons.
5. ``_zip5`` reads a hyphenless ZIP+4 ("100091234" -> "10009"); a run of six to eight
   digits ("123456") is not a ZIP.

Since task 475 the step only lands places, so 2 is checked on its landing table and 3 also
on the build of the landed rows.

Offline: sockets and DNS are blocked (``tests.osm_support``) and Overpass is a fake.
"""

from __future__ import annotations

import copy
import dataclasses
import json
from typing import Any

import pytest

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.places.candidate import CafeCandidate
from tests.osm_support import FakePost, load_overpass_fixture, osm_module, overpass_module
from tests.task470_support import FakeClient, run_step
from tests.task475_support import (
    OSM,
    build_landed,
    cafes,
    landed,
    memory,
    refresh,
    reviews,
    serve,
)
from tests.test_osm_refresh_step import _offline  # noqa: F401 - autouse fixture

TIMEOUT_REMARK = 'runtime error: Query timed out in "query" at line 1 after 55 seconds.'


def _element(kind: str, osm_id: int, **tags: Any) -> dict[str, Any]:
    for e in load_overpass_fixture()["elements"]:
        if e["type"] == kind and e["id"] == osm_id:
            out = copy.deepcopy(dict(e))
            out["tags"].update(tags)
            return out
    raise KeyError(f"{kind}/{osm_id}")


def _overture(**extra: Any) -> CafeCandidate:
    base = CafeCandidate(
        source="overture",
        source_id="ov-invented-closed-hours",
        name="Invented Overture Coffee",
        address="1 Invented Street",
        zipcode="10003",
        borough="Manhattan",
        phone=None,
        website=None,
        latitude=40.7359,
        longitude=-73.9911,
        primary_category="coffee_shop",
        alternate_categories=(),
        confidence=0.95,
        operating_status="open",
        brand=None,
        opening_hours="closed",
        raw={},
    )
    return dataclasses.replace(base, **extra)


# 1. The Overture rule is unchanged.


@pytest.mark.parametrize("hours", ["closed", "off", "CLOSED", " Off "])
def test_round2_1_overture_with_closed_opening_hours_still_qualifies(hours: str) -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    assert qualifies_as_new_cafe(_overture(opening_hours=hours)) is True


def test_round2_1_overture_with_closed_opening_hours_still_creates_a_cafe() -> None:
    from pipeline.places.plan import build_plan

    plan = build_plan([_overture()], [], {})
    assert len(plan.new_cafes) == 1
    assert plan.stats["skipped_closed"] == 0


def test_round2_1_overture_closed_status_still_does_not_qualify() -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    c = _overture(opening_hours=None, operating_status="permanently_closed")
    assert qualifies_as_new_cafe(c) is False


# 2. An Overpass runtime-error remark raises.


def _body(remark: str | None) -> bytes:
    data: dict[str, Any] = copy.deepcopy(load_overpass_fixture())
    if remark is not None:
        data["remark"] = remark
    return json.dumps(data).encode("utf-8")


@pytest.mark.parametrize(
    "remark",
    [TIMEOUT_REMARK, "runtime error: Query run out of memory using about 2048 MB of RAM."],
    ids=["timeout", "out-of-memory"],
)
def test_round2_2_runtime_error_remark_raises_without_body(remark: str) -> None:
    overpass = overpass_module()
    post = FakePost([(200, _body(remark))])
    with pytest.raises(overpass.OverpassError) as info:
        overpass.fetch("q", http_post=post)
    message = str(info.value)
    for fragment in ("timed out", "line 1", "55 seconds", "2048", "Tompkins", "Fifth Avenue"):
        assert fragment not in message, fragment
    assert len(post.calls) == 1


def test_round2_2_response_without_remark_returns_normally() -> None:
    post = FakePost([(200, _body(None))])
    data = overpass_module().fetch("q", http_post=post)
    assert len(data["elements"]) == 5


def test_round2_2_non_error_remark_returns_normally() -> None:
    post = FakePost([(200, _body("runtime remark: invented informational note."))])
    data = overpass_module().fetch("q", http_post=post)
    assert len(data["elements"]) == 5


def test_round2_2_step_with_timeout_remark_fails_and_writes_nothing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    serve(monkeypatch, [(200, _body(TIMEOUT_REMARK))])
    client = FakeClient(memory(OSM))
    result = run_step(client, OSM.step)
    assert result.ok is False
    assert not client.calls, "nothing is written when Overpass reports a runtime error"
    reported = result.summary + json.dumps(result.data, default=str)
    for fragment in ("timed out", "55 seconds", "Tompkins Corner Coffee", "Fifth Avenue Beans"):
        assert fragment not in reported, fragment


# 3. Closed opening_hours on OSM become operating_status "closed".

CLOSED_HOURS = ["closed", "off", "Closed", "OFF", " closed ", "\tOff\n"]


@pytest.mark.parametrize("hours", CLOSED_HOURS)
def test_round2_3_from_osm_closed_hours_give_closed_status(hours: str) -> None:
    c = osm_module().from_osm(_element("node", 123, opening_hours=hours))
    assert c is not None
    assert c.operating_status == "closed"


@pytest.mark.parametrize(
    "hours", ["Mo-Fr 07:00-19:00", "Su off; Mo-Sa 08:00-18:00", "24/7", "closed today"]
)
def test_round2_3_from_osm_real_hours_leave_status_unset(hours: str) -> None:
    c = osm_module().from_osm(_element("node", 123, opening_hours=hours))
    assert c is not None
    assert c.operating_status is None


def test_round2_3_closed_osm_place_matching_nothing_is_skipped_without_review() -> None:
    from pipeline.places.plan import build_plan

    c = osm_module().from_osm(_element("way", 456, opening_hours="off"))
    assert c is not None and c.borough == "Brooklyn"
    plan = build_plan([c], [], {})
    assert not plan.new_cafes
    assert not plan.reviews
    assert not plan.source_rows
    assert plan.stats["skipped_closed"] == 1
    assert plan.stats["review_low_confidence"] == 0


def _dohmh_cafe(opening_hours: str | None = None) -> ExistingCafe:
    return ExistingCafe(
        id=1600,
        name="TOMPKINS CORNER COFFEE",
        address="10 AVENUE A",
        phone=None,
        website=None,
        latitude=40.7265,
        longitude=-73.9830,
        borough="Manhattan",
        opening_hours=opening_hours,
    )


def _fills(plan: Any, cafe_id: int) -> dict[str, str]:
    out: dict[str, str] = {}
    for u in plan.cafe_updates:
        if u.cafe_id == cafe_id:
            out.update(u.values)
    return out


@pytest.mark.parametrize("hours", ["closed", " OFF "])
def test_round2_3_closed_osm_place_links_to_match_but_never_fills_hours(hours: str) -> None:
    from pipeline.places.plan import build_plan

    c = osm_module().from_osm(_element("node", 123, opening_hours=hours))
    assert c is not None
    plan = build_plan([c], [_dohmh_cafe()], {})
    assert not plan.new_cafes and not plan.reviews
    rows = [r for r in plan.source_rows if (r.source, r.source_id) == ("osm", "node/123")]
    assert len(rows) == 1 and rows[0].cafe_id == 1600
    fills = _fills(plan, 1600)
    assert "opening_hours" not in fills
    assert "website" not in fills


def test_round2_3_already_linked_closed_osm_place_never_fills_hours() -> None:
    from pipeline.places.plan import build_plan

    c = osm_module().from_osm(_element("node", 123, opening_hours="Closed"))
    assert c is not None
    plan = build_plan([c], [_dohmh_cafe()], {("osm", "node/123"): 1600})
    assert plan.stats["linked_refresh"] == 1
    assert "opening_hours" not in _fills(plan, 1600)


def test_round2_3_open_osm_place_still_fills_empty_hours() -> None:
    from pipeline.places.plan import build_plan

    c = osm_module().from_osm(_element("node", 123))
    assert c is not None
    plan = build_plan([c], [_dohmh_cafe()], {})
    assert _fills(plan, 1600).get("opening_hours") == "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00"


def test_round2_3_step_closed_osm_place_creates_no_cafe_or_review(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data = copy.deepcopy(load_overpass_fixture())
    for e in data["elements"]:
        if (e["type"], e["id"]) == ("way", 456):
            e["tags"]["opening_hours"] = "closed"
    serve(monkeypatch, [(200, json.dumps(data).encode("utf-8"))])
    db = memory(OSM)
    refresh(db, OSM)
    assert "way/456" in landed(db, OSM), "landing keeps a closed place"
    shadow = build_landed(monkeypatch, (db, OSM))
    assert "Fifth Avenue Beans" not in {c["name"] for c in cafes(shadow).values()}
    assert "way/456" not in {source_id for _, source_id, _ in reviews(shadow)}


# 4. An out-of-state ZIP gives no borough.


def test_round2_4_out_of_state_zip_in_a_borough_polygon_is_none() -> None:
    from pipeline.places.boroughs import borough_at
    from pipeline.places.nyc import borough_for

    # The point is in New York waters (Manhattan's water-included polygon).
    assert borough_at(40.6995, -74.0396) == "Manhattan"
    assert borough_for("07030", 40.6995, -74.0396) is None


@pytest.mark.parametrize("zipcode", ["07030", "06830", "NJ 07302", "07030-1234"])
def test_round2_4_zips_starting_with_0_never_fall_back(zipcode: str) -> None:
    from pipeline.places.nyc import borough_for

    assert borough_for(zipcode, 40.7359, -73.9911) is None  # Union Square


def test_round2_4_floral_park_zip_inside_queens_still_gets_queens() -> None:
    from pipeline.places.boroughs import borough_at
    from pipeline.places.nyc import borough_for

    assert borough_at(40.7300, -73.7150) == "Queens"
    assert borough_for("11001", 40.7300, -73.7150) == "Queens"


def test_round2_4_missing_zip_still_falls_back() -> None:
    from pipeline.places.nyc import borough_for

    assert borough_for(None, 40.7359, -73.9911) == "Manhattan"


# 5. ZIP+4 without a hyphen.


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("100091234", "10009"),
        ("NY 100091234", "10009"),
        ("NY 10009", "10009"),
        ("10009-1234", "10009"),
        ("10009", "10009"),
        ("123456", None),
        ("1234567", None),
        ("12345678", None),
        ("1234567890", None),
    ],
)
def test_round2_5_zip5_reads_hyphenless_zip_plus_4(raw: str, expected: str | None) -> None:
    from pipeline.places.nyc import _zip5

    assert _zip5(raw) == expected
