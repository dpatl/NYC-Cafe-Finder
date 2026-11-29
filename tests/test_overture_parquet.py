"""Acceptance tests for task 28: ``pipeline.places.overture_parquet``.

Public interface assumed (from the task spec):

- ``release_url(release: str) -> str``: the public S3 glob
  ``s3://overturemaps-us-west-2/release/<release>/theme=places/type=place/*``.
- ``query_places(con, source_glob, bbox) -> Iterator[dict]``: reads the parquet
  files matching ``source_glob`` through the DuckDB connection ``con``, keeps rows
  whose ``bbox`` struct lies in ``bbox`` (a ``pipeline.places.nyc.BBox``) and whose
  category passes the policy, and yields records ``from_overture`` can map.
- ``DEFAULT_RELEASE``: the pinned release (a module constant, named in the module
  docstring), used when ``OVERTURE_RELEASE`` is unset.

The parquet fixture is written with DuckDB into ``tmp_path`` in both the
pre-September-2026 schema (``categories``) and the later one (``basic_category`` +
``taxonomy``). No network: sockets are blocked and DuckDB cannot install or load
extensions (no ``httpfs``/S3). Modules are imported at call time.
"""

from __future__ import annotations

import importlib
import json
import re
import socket
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest

from pipeline.places.nyc import NYC_BBOX, BBox
from tests.overture_support import (
    IN_BBOX_CAFE_IDS,
    NON_CAFE_IDS,
    OUTSIDE_ID,
    PLACES,
    duckdb_module,
    offline_duckdb,
    write_places_parquet,
)

SCHEMAS = ("old", "new")


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    offline_duckdb(monkeypatch, tmp_path)


def _module() -> Any:
    return importlib.import_module("pipeline.places.overture_parquet")


def _glob(tmp_path: Path, schema: str) -> str:
    directory = tmp_path / f"release-{schema}" / "theme=places" / "type=place"
    write_places_parquet(directory, schema)
    return str(directory) + "/*"


def _query(tmp_path: Path, schema: str, bbox: BBox = NYC_BBOX) -> list[Mapping[str, Any]]:
    con = duckdb_module().connect()
    try:
        result = _module().query_places(con, _glob(tmp_path, schema), bbox)
        assert isinstance(result, Iterator), "query_places must return an iterator"
        records = list(result)
    finally:
        con.close()
    assert all(isinstance(r, Mapping) for r in records)
    return records


# Criterion 1: over the 8-row fixture, only the 5 in-bbox cafe-like ids come back.


@pytest.mark.parametrize("schema", SCHEMAS)
def test_criterion_1_query_places_returns_the_five_in_bbox_cafe_like_ids(
    tmp_path: Path, schema: str
) -> None:
    assert len(PLACES) == 8
    records = _query(tmp_path, schema)
    ids = [r["id"] for r in records]
    assert sorted(ids) == sorted(IN_BBOX_CAFE_IDS), ids
    assert OUTSIDE_ID not in ids
    assert not NON_CAFE_IDS & set(ids)


@pytest.mark.parametrize("schema", SCHEMAS)
def test_criterion_1_bbox_predicate_uses_the_given_box(tmp_path: Path, schema: str) -> None:
    # Lower Manhattan only: Abraco is the one cafe-like place inside (the pizza
    # place is inside too, but is not a cafe).
    box = BBox(min_lat=40.70, max_lat=40.75, min_lon=-74.02, max_lon=-73.97, name="lower-mn")
    ids = {r["id"] for r in _query(tmp_path, schema, box)}
    assert ids == {"ov-abraco"}


@pytest.mark.parametrize("schema", SCHEMAS)
def test_criterion_1_records_map_through_from_overture(tmp_path: Path, schema: str) -> None:
    from pipeline.places.overture import from_overture

    by_id = {r["id"]: r for r in _query(tmp_path, schema)}
    candidates = {k: from_overture(r) for k, r in by_id.items()}
    assert all(c is not None for c in candidates.values()), candidates

    abraco = candidates["ov-abraco"]
    assert abraco is not None
    assert abraco.name == "Abraco"
    assert abraco.primary_category == "coffee_shop"
    assert "cafe" in abraco.alternate_categories
    assert abraco.zipcode == "10003"
    assert abraco.borough == "Manhattan"
    assert abraco.address == "81 E 7th St"
    assert abraco.phone == "2123889731"
    assert abraco.website == "abraconyc.com"
    assert abraco.confidence == pytest.approx(0.95)
    assert abraco.operating_status == "open"
    assert abraco.latitude == pytest.approx(40.7270, abs=1e-4)
    assert abraco.longitude == pytest.approx(-73.9862, abs=1e-4)

    bakery = candidates["ov-queens-bakery"]
    assert bakery is not None
    assert bakery.primary_category == "bakery"
    assert bakery.borough == "Queens"


def test_criterion_1_new_schema_keeps_taxonomy_hierarchy(tmp_path: Path) -> None:
    from pipeline.places.overture import from_overture

    by_id = {r["id"]: r for r in _query(tmp_path, "new")}
    abraco = from_overture(by_id["ov-abraco"])
    assert abraco is not None
    assert abraco.category_hierarchy == ("food_and_drink", "beverage", "coffee_shop")


@pytest.mark.parametrize("schema", SCHEMAS)
def test_criterion_1_records_hold_only_json_values(tmp_path: Path, schema: str) -> None:
    # Records become ``cafe_sources.raw`` (jsonb): no WKB geometry bytes, no NaN.
    for record in _query(tmp_path, schema):
        assert "geometry" not in record
        json.dumps(record, allow_nan=False)


# Criterion 2: the release URL is the documented S3 glob; the default is pinned.


def test_criterion_2_release_url_is_the_documented_s3_glob() -> None:
    assert (
        _module().release_url("2026-11-19.0")
        == "s3://overturemaps-us-west-2/release/2026-11-19.0/theme=places/type=place/*"
    )


def test_criterion_2_release_url_uses_its_argument() -> None:
    url = _module().release_url("2026-10-22.0")
    assert url == "s3://overturemaps-us-west-2/release/2026-10-22.0/theme=places/type=place/*"


def test_criterion_2_default_release_is_a_pinned_documented_constant() -> None:
    module = _module()
    default = module.DEFAULT_RELEASE
    assert isinstance(default, str)
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", default), default
    assert module.__doc__ and default in module.__doc__, "document the pinned release"
    assert "OVERTURE_RELEASE" in module.__doc__
