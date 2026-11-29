"""Acceptance tests for task 29: ``pipeline.places.osm`` and the OSM policy.

Covers criteria 1 to 3 plus the extra cases in the spec (``contact:phone`` fallback,
``shop=coffee`` category, address composed from ``addr:*``, an element without
coordinates, the Overpass query text).

Assumed interface (from the spec):

- ``OVERPASS_QUERY``: Overpass QL for the NYC bbox, ``nwr["amenity"="cafe"]`` plus
  ``nwr["shop"="coffee"]``, ``out center tags;`` and JSON output.
- ``from_osm(element) -> CafeCandidate | None``: source ``"osm"``, source_id
  ``"<type>/<id>"``; coordinates from node ``lat``/``lon`` or way/relation
  ``center``; ``addr:housenumber`` + ``addr:street`` -> ``address``,
  ``addr:postcode`` -> ``zipcode``; ``phone`` or ``contact:phone``, ``website`` or
  ``contact:website`` (normalised as for Overture); ``opening_hours`` copied;
  ``confidence`` None; category ``cafe`` (amenity=cafe) or ``coffee_shop``
  (shop=coffee); every tag kept in ``raw``.
- ``pipeline.places.policy.qualifies_as_new_cafe``: an OSM place qualifies when it has
  a name, an NYC borough, and an address or a website.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any

import pytest

from pipeline.places.candidate import CafeCandidate
from pipeline.places.nyc import NYC_BBOX
from tests.osm_support import (
    NAMELESS_KEY,
    NODE_KEY,
    OUTSIDE_KEY,
    RELATION_KEY,
    WAY_KEY,
    block_network,
    element,
    load_overpass_fixture,
    osm_module,
)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 6: these tests never touch the network."""
    block_network(monkeypatch)


def _from_osm(e: Mapping[str, Any]) -> CafeCandidate | None:
    result = osm_module().from_osm(e)
    assert result is None or isinstance(result, CafeCandidate)
    return result


def _must(e: Mapping[str, Any]) -> CafeCandidate:
    c = _from_osm(e)
    assert c is not None, f"from_osm returned None for {e.get('type')}/{e.get('id')}"
    return c


def _raw_tags(raw: Mapping[str, object]) -> Mapping[str, object]:
    """The tags as kept in ``raw``: under ``raw["tags"]`` or flat at the top level."""
    tags = raw.get("tags")
    return tags if isinstance(tags, Mapping) else raw


def _candidates() -> list[CafeCandidate]:
    out = [_from_osm(e) for e in load_overpass_fixture()["elements"]]
    return [c for c in out if c is not None]


def _plan(candidates: list[CafeCandidate], existing: list[Any] | None = None) -> Any:
    from pipeline.places.plan import build_plan

    return build_plan(candidates, existing or [], {})


def _plan_keys(plan: Any) -> set[tuple[str, str]]:
    keys = {(r.source, r.source_id) for r in plan.source_rows}
    for n in plan.new_cafes:
        keys |= set(n.source_keys)
    keys |= {(r.source, r.source_id) for r in plan.reviews}
    return keys


# Criterion 1: node, way with center, element without name.


def test_criterion_1_node_has_source_osm_and_typed_source_id() -> None:
    c = _must(element("node", 123))
    assert c.source == "osm"
    assert c.source_id == "node/123"
    assert (c.source, c.source_id) == NODE_KEY
    assert c.name == "Tompkins Corner Coffee"


def test_criterion_1_node_phone_is_normalized() -> None:
    assert _must(element("node", 123)).phone == "2125550123"


def test_criterion_1_node_website_is_normalized() -> None:
    assert _must(element("node", 123)).website == "tompkinscorner.example"


def test_criterion_1_node_opening_hours_are_copied() -> None:
    assert _must(element("node", 123)).opening_hours == "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00"


def test_criterion_1_node_uses_its_lat_lon() -> None:
    c = _must(element("node", 123))
    assert (c.latitude, c.longitude) == pytest.approx((40.7265, -73.983))


def test_criterion_1_node_confidence_is_none() -> None:
    assert _must(element("node", 123)).confidence is None


def test_criterion_1_node_keeps_every_tag_in_raw() -> None:
    e = element("node", 123)
    tags = _raw_tags(_must(e).raw)
    for k, v in e["tags"].items():
        assert tags.get(k) == v, k
    # The attribute tags are only kept, not interpreted (out of scope).
    assert tags.get("internet_access") == "wlan"
    assert tags.get("outdoor_seating") == "yes"


def test_criterion_1_way_uses_center_coordinates() -> None:
    c = _must(element("way", 456))
    assert c.source_id == "way/456"
    assert (c.source, c.source_id) == WAY_KEY
    assert (c.latitude, c.longitude) == pytest.approx((40.6452, -74.0118))
    assert c.borough == "Brooklyn"


def test_criterion_1_relation_uses_center_coordinates() -> None:
    c = _must(element("relation", 321))
    assert (c.source, c.source_id) == RELATION_KEY
    assert (c.latitude, c.longitude) == pytest.approx((40.661, -73.969))


def test_criterion_1_element_without_name_returns_none() -> None:
    assert NAMELESS_KEY == ("osm", "node/789")
    assert _from_osm(element("node", 789)) is None


@pytest.mark.parametrize("name", ["", "   "])
def test_criterion_1_element_with_blank_name_returns_none(name: str) -> None:
    e = element("node", 123)
    e["tags"]["name"] = name
    assert _from_osm(e) is None


def test_criterion_1_element_without_tags_returns_none() -> None:
    assert _from_osm({"type": "node", "id": 5, "lat": 40.72, "lon": -73.99}) is None


# Extra cases from the spec.


def test_spec_contact_phone_and_contact_website_are_fallbacks() -> None:
    c = _must(element("way", 456))
    assert c.phone == "7185550142"
    assert c.website == "fifthavenuebeans.example"
    assert c.opening_hours == "Mo-Su 07:00-18:00"


def test_spec_phone_tag_wins_over_contact_phone() -> None:
    e = element("node", 123)
    e["tags"]["contact:phone"] = "+1 917-555-0199"
    e["tags"]["contact:website"] = "https://other.example/"
    c = _must(e)
    assert c.phone == "2125550123"
    assert c.website == "tompkinscorner.example"


def test_spec_shop_coffee_gives_category_coffee_shop() -> None:
    assert _must(element("way", 456)).primary_category == "coffee_shop"


def test_spec_amenity_cafe_gives_category_cafe() -> None:
    assert _must(element("node", 123)).primary_category == "cafe"
    assert _must(element("relation", 321)).primary_category == "cafe"


def test_spec_housenumber_and_street_compose_the_address() -> None:
    c = _must(element("node", 123))
    assert c.address == "10 Avenue A"
    assert c.zipcode == "10009"
    assert c.borough == "Manhattan"


def test_spec_postcode_without_street_gives_zipcode_but_no_address() -> None:
    c = _must(element("way", 456))
    assert c.address is None
    assert c.zipcode == "11220"


def test_spec_element_without_lat_lon_or_center_returns_none() -> None:
    e = element("way", 456)
    del e["center"]
    assert _from_osm(e) is None


def test_spec_node_without_lat_returns_none() -> None:
    e = element("node", 123)
    del e["lat"]
    assert _from_osm(e) is None


@pytest.mark.parametrize("bad", [None, "x", 1, [], {"type": "node"}])
def test_spec_malformed_input_returns_none_and_never_raises(bad: Any) -> None:
    assert _from_osm(bad) is None


def test_spec_osm_categories_are_cafe_like() -> None:
    from pipeline.places.policy import is_cafe_like

    assert is_cafe_like(_must(element("node", 123)))
    assert is_cafe_like(_must(element("way", 456)))


def test_spec_overpass_query_covers_nyc_cafes_and_coffee_shops() -> None:
    query = osm_module().OVERPASS_QUERY
    assert isinstance(query, str)
    compact = re.sub(r"\s+", "", query)
    assert 'nwr["amenity"="cafe"]' in compact
    assert 'nwr["shop"="coffee"]' in compact
    assert "outcentertags;" in compact
    assert "[out:json" in compact
    bbox = f"{NYC_BBOX.min_lat},{NYC_BBOX.min_lon},{NYC_BBOX.max_lat},{NYC_BBOX.max_lon}"
    assert bbox in compact, f"NYC bbox (south,west,north,east) {bbox} not in query"


# Criterion 2: an element outside NYC is dropped by build_plan.


def test_criterion_2_outside_nyc_element_is_skipped_by_build_plan() -> None:
    outside = _must(element("node", 999))
    assert outside.borough is None
    plan = _plan([outside])
    assert plan.stats["skipped_outside_nyc"] == 1
    assert OUTSIDE_KEY not in _plan_keys(plan)
    assert plan.new_cafes == ()
    assert plan.reviews == ()


def test_criterion_2_fixture_plan_drops_only_the_outside_element() -> None:
    plan = _plan(_candidates())
    assert plan.stats["skipped_outside_nyc"] == 1
    keys = _plan_keys(plan)
    assert OUTSIDE_KEY not in keys
    assert NAMELESS_KEY not in keys
    assert {NODE_KEY, WAY_KEY, RELATION_KEY} <= keys


# Criterion 3: which OSM-only places may become new cafes.


def _osm_candidate(
    *,
    address: str | None = None,
    website: str | None = None,
    zipcode: str | None = "11215",
    borough: str | None = "Brooklyn",
    name: str = "Park Slope Pour Over",
    category: str = "cafe",
) -> CafeCandidate:
    return CafeCandidate(
        source="osm",
        source_id="node/4242",
        name=name,
        address=address,
        zipcode=zipcode,
        borough=borough,
        phone=None,
        website=website,
        latitude=40.6710,
        longitude=-73.9800,
        primary_category=category,
        alternate_categories=(),
        confidence=None,
        operating_status=None,
        brand=None,
        opening_hours=None,
        raw={"type": "node", "id": 4242, "tags": {"amenity": category, "name": name}},
    )


def test_criterion_3_osm_place_with_name_borough_and_website_qualifies_as_new() -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    assert qualifies_as_new_cafe(_osm_candidate(website="parkslopepourover.example"))


def test_criterion_3_osm_place_with_name_borough_and_address_qualifies_as_new() -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    assert qualifies_as_new_cafe(_osm_candidate(address="200 7th Avenue"))


def test_criterion_3_osm_coffee_shop_with_website_qualifies_as_new() -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    assert qualifies_as_new_cafe(_osm_candidate(website="x.example", category="coffee_shop"))


def test_criterion_3_osm_place_without_address_or_website_does_not_qualify() -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    assert not qualifies_as_new_cafe(_osm_candidate())


def test_criterion_3_osm_place_without_borough_does_not_qualify() -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    c = _osm_candidate(website="x.example", address="1 Main St", borough=None, zipcode=None)
    assert not qualifies_as_new_cafe(c)


def test_criterion_3_overture_rule_is_unchanged_for_missing_confidence() -> None:
    """The OSM rule applies to OSM only: an Overture place with no confidence still fails."""
    from dataclasses import replace

    from pipeline.places.policy import qualifies_as_new_cafe

    c = replace(
        _osm_candidate(website="x.example", address="1 Main St"),
        source="overture",
        source_id="ov-1",
    )
    assert not qualifies_as_new_cafe(c)


def test_criterion_3_way_with_name_borough_and_website_becomes_a_new_cafe() -> None:
    plan = _plan([_must(element("way", 456))])
    assert len(plan.new_cafes) == 1
    new = plan.new_cafes[0]
    assert (new.source, new.source_id) == WAY_KEY
    assert new.name == "Fifth Avenue Beans"
    assert new.borough == "Brooklyn"
    assert new.website == "fifthavenuebeans.example"
    assert plan.reviews == ()


def test_criterion_3_place_without_address_or_website_becomes_pending_review() -> None:
    plan = _plan([_must(element("relation", 321))])
    assert plan.new_cafes == ()
    rows = [r for r in plan.source_rows if (r.source, r.source_id) == RELATION_KEY]
    assert len(rows) == 1 and rows[0].cafe_id is None
    reviews = [r for r in plan.reviews if (r.source, r.source_id) == RELATION_KEY]
    assert len(reviews) == 1
    assert reviews[0].candidate_cafe_id is None


def test_criterion_3_node_with_address_becomes_a_new_cafe_on_an_empty_db() -> None:
    plan = _plan([_must(element("node", 123))])
    assert [(n.source, n.source_id) for n in plan.new_cafes] == [NODE_KEY]
    assert plan.new_cafes[0].address == "10 Avenue A"
