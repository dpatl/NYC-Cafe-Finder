"""Acceptance tests for task 62, part 2: the OSM refresh fixes from the task 29 review.

Covers acceptance criteria 1 (no-postcode Manhattan node links; Hoboken dropped), 2
(``skipped_no_borough`` is counted), 3 (query timeout within the client timeout), 4
(``opening_hours=closed`` creates no cafe) and 6 (shared helpers; Overture unchanged).

``skipped_no_borough`` (defined here, since a coordinate lookup leaves no
"inside the box but unknown" case for the normalizers): ``build_plan`` always
reports it. A candidate whose ``borough`` is None counts as
``skipped_outside_nyc`` when its point lies outside every borough polygon
(``boroughs.borough_at`` is None, which includes points outside ``NYC_BBOX``), and
as ``skipped_no_borough`` when its point is inside a borough polygon but the
candidate still carries no borough (a source that did not set one). Neither is
planned. The two counts never overlap.

Shared helpers: ``pipeline/steps/_places_refresh.py`` holds the fetch-all,
existing, linked, keys and heal-unreviewed helpers (with or without a leading
underscore); ``osm_refresh`` imports no private name from ``overture_refresh``.

Offline: sockets and DNS are blocked; Overpass is ``tests.osm_support.FakeUrlopen``
and the database is ``tests.overture_support.FakeDB``.
"""

from __future__ import annotations

import ast
import copy
import dataclasses
import importlib
import json
import re
from pathlib import Path
from typing import Any

import pytest

from pipeline.places.candidate import CafeCandidate
from tests.osm_support import (
    DOHMH_CAFE_ID,
    NODE_KEY,
    OUTSIDE_KEY,
    WAY_KEY,
    FakePost,
    FakeUrlopen,
    install_urlopen,
    load_overpass_fixture,
    osm_module,
    overpass_module,
)
from tests.test_osm_refresh_step import _offline, _osm_sources, _run, _seeded_db  # noqa: F401

REPO_ROOT = Path(__file__).resolve().parent.parent
OSM_STEP_FILE = REPO_ROOT / "pipeline" / "steps" / "osm_refresh.py"
OVERTURE_STEP = "pipeline.steps.overture_refresh"


def _response(edit: dict[str, dict[str, Any]], drop_tags: dict[str, list[str]]) -> bytes:
    """The fixture response with tags set (``edit``) or removed (``drop_tags``) per key."""
    data = copy.deepcopy(load_overpass_fixture())
    for e in data["elements"]:
        key = f"{e['type']}/{e['id']}"
        e["tags"].update(edit.get(key, {}))
        for tag in drop_tags.get(key, []):
            e["tags"].pop(tag, None)
    return json.dumps(data).encode("utf-8")


def _serve(monkeypatch: pytest.MonkeyPatch, body: bytes) -> FakeUrlopen:
    fake = FakeUrlopen([(200, body)])
    install_urlopen(monkeypatch, fake)
    return fake


def _element(kind: str, osm_id: int, **tags: Any) -> dict[str, Any]:
    for e in load_overpass_fixture()["elements"]:
        if e["type"] == kind and e["id"] == osm_id:
            out = copy.deepcopy(dict(e))
            out["tags"].update(tags)
            return out
    raise KeyError(f"{kind}/{osm_id}")


def _candidate(lat: float, lon: float, borough: str | None, **extra: Any) -> CafeCandidate:
    base = CafeCandidate(
        source="overture",
        source_id=f"ov-{lat}-{lon}",
        name="Invented Test Coffee",
        address="1 Invented Street",
        zipcode=None,
        borough=borough,
        phone=None,
        website=None,
        latitude=lat,
        longitude=lon,
        primary_category="coffee_shop",
        alternate_categories=(),
        confidence=0.95,
        operating_status="open",
        brand=None,
        opening_hours=None,
        raw={},
    )
    return dataclasses.replace(base, **extra)


# Criterion 1: a Manhattan node with a street address and no postcode.


def test_criterion_1_from_osm_manhattan_node_without_postcode_gets_manhattan() -> None:
    e = _element("node", 123)
    del e["tags"]["addr:postcode"]
    c = osm_module().from_osm(e)
    assert c is not None
    assert c.zipcode is None
    assert c.address == "10 Avenue A"
    assert c.borough == "Manhattan"


def test_criterion_1_from_osm_hoboken_node_without_postcode_has_no_borough() -> None:
    e = _element("node", 999)
    del e["tags"]["addr:postcode"]
    c = osm_module().from_osm(e)
    assert c is not None and c.borough is None


def test_criterion_1_from_osm_unparseable_postcode_uses_coordinates() -> None:
    c = osm_module().from_osm(_element("node", 123, **{"addr:postcode": "New York"}))
    assert c is not None and c.borough == "Manhattan"


def test_criterion_1_from_osm_ny_prefixed_postcode_gets_its_borough() -> None:
    c = osm_module().from_osm(_element("node", 123, **{"addr:postcode": "NY 10009"}))
    assert c is not None and c.borough == "Manhattan"


def test_criterion_1_every_source_gets_borough_from_coordinates() -> None:
    from pipeline.places.overture import from_overture

    record = {
        "id": "ov-invented-union-square",
        "name": "Invented Union Square Coffee",
        "category": "coffee_shop",
        "latitude": 40.7359,
        "longitude": -73.9911,
        "addresses": [{"freeform": "1 Invented Place"}],
        "confidence": 0.9,
    }
    c = from_overture(record)
    assert c is not None
    assert c.zipcode is None
    assert c.borough == "Manhattan"


def test_criterion_1_step_links_no_postcode_node_and_drops_hoboken(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    body = _response({}, {"node/123": ["addr:postcode"], "node/999": ["addr:postcode"]})
    _serve(monkeypatch, body)
    db = _seeded_db()
    result = _run(db)
    assert result.ok, result.summary
    sources = _osm_sources(db)
    assert sources[NODE_KEY] == DOHMH_CAFE_ID
    assert OUTSIDE_KEY not in sources
    assert not any(r["name"] == "Hudson Riverside Cafe" for r in db.rows("cafes"))
    stats = result.data["stats"]
    assert stats["accept"] == 1
    assert stats["skipped_outside_nyc"] == 1
    assert stats["skipped_no_borough"] == 0


# Criterion 2: skipped_no_borough.


def test_criterion_2_plan_always_reports_skipped_no_borough() -> None:
    from pipeline.places.plan import build_plan

    assert build_plan([], [], {}).stats["skipped_no_borough"] == 0


def test_criterion_2_borough_none_inside_a_borough_polygon_counts_no_borough() -> None:
    from pipeline.places.plan import build_plan

    plan = build_plan([_candidate(40.7359, -73.9911, None)], [], {})
    assert plan.stats["skipped_no_borough"] == 1
    assert plan.stats["skipped_outside_nyc"] == 0
    assert not plan.new_cafes and not plan.source_rows and not plan.reviews


@pytest.mark.parametrize(
    ("lat", "lon"),
    [(40.7440, -74.0324), (40.8509, -73.9701), (40.0, -75.1)],
    ids=["hoboken", "fort-lee", "philadelphia"],
)
def test_criterion_2_borough_none_outside_every_polygon_counts_outside_nyc(
    lat: float, lon: float
) -> None:
    from pipeline.places.plan import build_plan

    plan = build_plan([_candidate(lat, lon, None)], [], {})
    assert plan.stats["skipped_outside_nyc"] == 1
    assert plan.stats["skipped_no_borough"] == 0
    assert not plan.new_cafes and not plan.source_rows and not plan.reviews


def test_criterion_2_counts_add_up_over_a_mixed_batch() -> None:
    from pipeline.places.plan import build_plan

    candidates = [
        _candidate(40.7359, -73.9911, None, source_id="a"),
        _candidate(40.7644, -73.9235, None, source_id="b"),
        _candidate(40.7440, -74.0324, None, source_id="c"),
        _candidate(40.7140, -73.9610, "Brooklyn", source_id="d"),
    ]
    stats = build_plan(candidates, [], {}).stats
    assert stats["skipped_no_borough"] == 2
    assert stats["skipped_outside_nyc"] == 1
    assert stats["new_cafes"] == 1


def test_criterion_2_step_reports_skipped_no_borough(monkeypatch: pytest.MonkeyPatch) -> None:
    from tests.osm_support import fixture_bytes

    _serve(monkeypatch, fixture_bytes())
    result = _run(_seeded_db())
    assert result.ok, result.summary
    stats = result.data["stats"]
    assert isinstance(stats["skipped_no_borough"], int)
    assert stats["skipped_no_borough"] == 0
    assert stats["skipped_outside_nyc"] == 1


# Criterion 3: the Overpass server timeout is within the client timeout.


def _query_timeout() -> int:
    match = re.search(r"\[timeout:(\d+)\]", osm_module().OVERPASS_QUERY)
    assert match, "OVERPASS_QUERY has no [timeout:N] setting"
    return int(match.group(1))


def test_criterion_3_query_timeout_is_at_most_the_client_timeout() -> None:
    server = _query_timeout()
    assert 0 < server <= overpass_module().TIMEOUT_SECONDS
    assert server <= 60


def test_criterion_3_fetch_waits_at_least_the_query_timeout() -> None:
    post = FakePost([(200, b'{"elements": []}')])
    overpass_module().fetch(osm_module().OVERPASS_QUERY, http_post=post)
    assert len(post.calls) == 1
    timeout = post.calls[0].timeout
    assert isinstance(timeout, int | float)
    assert _query_timeout() <= timeout <= 60


def test_criterion_3_query_is_otherwise_unchanged() -> None:
    q = osm_module().OVERPASS_QUERY
    assert q.startswith("[out:json]")
    assert 'nwr["amenity"="cafe"]' in q and 'nwr["shop"="coffee"]' in q
    assert "out center tags;" in q


# Criterion 4: opening_hours closed/off creates no cafe.


def _osm_brooklyn(opening_hours: str | None) -> CafeCandidate:
    return dataclasses.replace(
        _candidate(40.6710, -73.9800, "Brooklyn"),
        source="osm",
        source_id="node/4242",
        confidence=None,
        operating_status=None,
        website="https://invented.example/",
        opening_hours=opening_hours,
    )


@pytest.mark.parametrize("hours", ["closed", "off", "Closed", "OFF", " closed ", "Off"])
def test_criterion_4_closed_opening_hours_do_not_qualify_as_new(hours: str) -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    assert qualifies_as_new_cafe(_osm_brooklyn(hours)) is False


@pytest.mark.parametrize("hours", [None, "Mo-Su 07:00-18:00", "Su off; Mo-Sa 08:00-18:00", "24/7"])
def test_criterion_4_real_opening_hours_still_qualify(hours: str | None) -> None:
    from pipeline.places.policy import qualifies_as_new_cafe

    assert qualifies_as_new_cafe(_osm_brooklyn(hours)) is True


def test_criterion_4_plan_creates_no_cafe_for_closed_osm_place() -> None:
    from pipeline.places.plan import build_plan

    c = osm_module().from_osm(_element("way", 456, opening_hours="closed"))
    assert c is not None and c.borough == "Brooklyn"
    plan = build_plan([c], [], {})
    assert not plan.new_cafes


def test_criterion_4_step_creates_no_cafe_for_closed_osm_place(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _serve(monkeypatch, _response({"way/456": {"opening_hours": "closed"}}, {}))
    db = _seeded_db()
    result = _run(db)
    assert result.ok, result.summary
    assert not any(r["name"] == "Fifth Avenue Beans" for r in db.rows("cafes"))
    assert _osm_sources(db).get(WAY_KEY) is None
    assert result.data["stats"]["new_cafes"] == 0


# Criterion 6: shared helpers; Overture behaviour unchanged (its own tests guard it).


def test_criterion_6_shared_helpers_module_exists() -> None:
    shared = importlib.import_module("pipeline.steps._places_refresh")
    for name in ("fetch_all", "existing", "linked", "keys", "heal_unreviewed"):
        assert hasattr(shared, f"_{name}") or hasattr(shared, name), name


def test_criterion_6_osm_refresh_imports_no_private_name_from_overture_refresh() -> None:
    tree = ast.parse(OSM_STEP_FILE.read_text(encoding="utf-8"))
    bad: list[str] = []
    module_aliases: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if module == OVERTURE_STEP or (node.level and module == "overture_refresh"):
                bad += [a.name for a in node.names if a.name.startswith("_")]
            if module == "pipeline.steps" or (node.level and not module):
                module_aliases |= {
                    a.asname or a.name for a in node.names if a.name == "overture_refresh"
                }
        elif isinstance(node, ast.Import):
            for a in node.names:
                if a.name == OVERTURE_STEP:
                    module_aliases.add(a.asname or a.name)
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and node.attr.startswith("_"):
            if ast.unparse(node.value) in module_aliases or ast.unparse(node.value).endswith(
                "overture_refresh"
            ):
                bad.append(node.attr)
    assert bad == [], f"osm_refresh uses private overture_refresh names: {bad}"


def test_criterion_6_overture_refresh_is_still_registered() -> None:
    from pipeline.steps import STEPS

    importlib.import_module(OVERTURE_STEP)
    importlib.import_module("pipeline.steps.osm_refresh")
    assert "overture_refresh" in STEPS and "osm_refresh" in STEPS
