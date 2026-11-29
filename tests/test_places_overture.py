"""Acceptance tests for task 23: ``pipeline.places.overture.from_overture``.

Fixtures are hand-built in the Alexandria ``overturemaps-org/places/places_in_bbox``
record shape (``tests/fixtures/overture_places.json``); no data is fetched.
Modules are imported at call time with ``importlib`` so the suite collects before
they exist.
"""

from __future__ import annotations

import copy
import importlib
import json
import socket
from pathlib import Path
from typing import Any

import pytest

FIXTURE = Path(__file__).parent / "fixtures" / "overture_places.json"


def _from_overture(record: Any) -> Any:
    module = importlib.import_module("pipeline.places.overture")
    return module.from_overture(record)


def _places() -> dict[str, dict[str, Any]]:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    return {p["id"]: p for p in data["places"]}


def _abraco() -> dict[str, Any]:
    return copy.deepcopy(_places()["08f2a"])


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 7: these tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# Criterion 1: the Abraco fixture maps to the expected candidate.


def test_task23_criterion_1_abraco_maps_to_candidate() -> None:
    c = _from_overture(_abraco())
    assert c is not None
    assert c.source == "overture"
    assert c.source_id == "08f2a"
    assert c.name == "Abraco"
    assert c.phone == "2123889731"
    assert c.website == "abraconyc.com"
    assert c.borough == "Manhattan"
    assert c.zipcode == "10003"
    assert c.latitude == pytest.approx(40.7265)
    assert c.longitude == pytest.approx(-73.9866)


def test_task23_criterion_1_abraco_is_cafe_candidate_type() -> None:
    candidate_cls = importlib.import_module("pipeline.places.candidate").CafeCandidate
    assert isinstance(_from_overture(_abraco()), candidate_cls)


def test_spec_from_overture_takes_first_phone_and_website() -> None:
    c = _from_overture(_abraco())
    assert c is not None
    assert c.phone == "2123889731"  # not the second number 2125550100
    assert c.website == "abraconyc.com"  # not example.org/abraco


def test_spec_from_overture_category_confidence_status_address() -> None:
    c = _from_overture(_abraco())
    assert c is not None
    assert c.primary_category == "coffee_shop"
    assert c.confidence == pytest.approx(0.93)
    assert c.operating_status == "open"
    assert c.address is not None and "81 E 7th St" in c.address
    assert isinstance(c.alternate_categories, tuple)


def test_spec_from_overture_keeps_raw_record() -> None:
    record = _abraco()
    c = _from_overture(record)
    assert c is not None
    assert c.raw["id"] == "08f2a"
    assert c.raw["name"] == "Abraco"


def test_spec_from_overture_empty_phones_and_websites_are_none() -> None:
    c = _from_overture(copy.deepcopy(_places()["08f2b"]))
    assert c is not None
    assert c.phone is None
    assert c.website is None
    assert c.borough == "Brooklyn"
    assert c.primary_category == "bakery"


def test_spec_from_overture_hoboken_has_no_borough() -> None:
    c = _from_overture(copy.deepcopy(_places()["08f2c"]))
    assert c is not None
    assert c.borough is None
    assert c.zipcode == "07030"


def test_spec_from_overture_parquet_shape() -> None:
    """Spec: the parquet shape (names.primary, categories.primary/alternate,
    addresses[0]) is accepted too. Coordinates are assumed to be provided as
    top-level latitude/longitude (as a DuckDB query would select them)."""
    record = {
        "id": "08f2d",
        "names": {"primary": "Parquet Coffee", "common": None, "rules": None},
        "categories": {"primary": "coffee_shop", "alternate": ["cafe", "bakery"]},
        "confidence": 0.75,
        "operating_status": "open",
        "addresses": [
            {
                "freeform": "200 Court St",
                "locality": "Brooklyn",
                "postcode": "11201",
                "region": "NY",
                "country": "US",
            }
        ],
        "phones": ["+17185550199"],
        "websites": ["https://parquetcoffee.example/"],
        "brand": None,
        "sources": [],
        "latitude": 40.6880,
        "longitude": -73.9940,
    }
    c = _from_overture(record)
    assert c is not None
    assert c.name == "Parquet Coffee"
    assert c.primary_category == "coffee_shop"
    assert c.alternate_categories == ("cafe", "bakery")
    assert c.zipcode == "11201"
    assert c.borough == "Brooklyn"
    assert c.phone == "7185550199"
    assert c.website == "parquetcoffee.example"


# Criterion 2: invalid records give None, never an exception.


def _without(key: str) -> dict[str, Any]:
    record = _abraco()
    del record[key]
    return record


def _with(key: str, value: Any) -> dict[str, Any]:
    record = _abraco()
    record[key] = value
    return record


INVALID_RECORDS: dict[str, Any] = {
    "missing_id": lambda: _without("id"),
    "missing_name": lambda: _without("name"),
    "blank_name": lambda: _with("name", "   "),
    "empty_name": lambda: _with("name", ""),
    "missing_latitude": lambda: _without("latitude"),
    "missing_longitude": lambda: _without("longitude"),
    "missing_both_coordinates": lambda: {
        k: v for k, v in _abraco().items() if k not in ("latitude", "longitude")
    },
    "null_latitude": lambda: _with("latitude", None),
    "non_numeric_latitude": lambda: _with("latitude", "forty"),
    "non_numeric_longitude": lambda: _with("longitude", "west"),
    "list_longitude": lambda: _with("longitude", [-73.9]),
}


@pytest.mark.parametrize("case", sorted(INVALID_RECORDS))
def test_task23_criterion_2_invalid_record_returns_none(case: str) -> None:
    record = INVALID_RECORDS[case]()
    assert _from_overture(record) is None


def test_task23_criterion_2_null_id_returns_none() -> None:
    assert _from_overture(_with("id", None)) is None


def test_task23_criterion_2_empty_record_returns_none() -> None:
    assert _from_overture({}) is None


# Review (task 23, attempt 2): basic_category/taxonomy records and coordinate ranges.


def _taxonomy_record(**overrides: Any) -> dict[str, Any]:
    """Overture parquet from Sept 2026: no ``categories``, only basic_category/taxonomy."""
    record: dict[str, Any] = {
        "id": "08f2e",
        "names": {"primary": "Taxonomy Bakery"},
        "basic_category": "bakery",
        "taxonomy": {
            "primary": "bakery",
            "hierarchy": ["food_and_drink", "bakery"],
            "alternates": ["coffee_shop"],
        },
        "confidence": 0.85,
        "operating_status": "open",
        "addresses": [{"freeform": "5 Court St", "postcode": "11201"}],
        "phones": [],
        "websites": [],
        "latitude": 40.6900,
        "longitude": -73.9920,
    }
    record.update(overrides)
    return record


def _policy() -> Any:
    return importlib.import_module("pipeline.places.policy")


def test_spec_from_overture_taxonomy_record() -> None:
    c = _from_overture(_taxonomy_record())
    assert c is not None
    assert c.primary_category == "bakery"
    assert "coffee_shop" in c.alternate_categories
    assert c.borough == "Brooklyn"
    assert _policy().qualifies_as_new_cafe(c) is True


def test_spec_from_overture_basic_category_only() -> None:
    record = _taxonomy_record()
    del record["taxonomy"]
    record["basic_category"] = "coffee_shop"
    c = _from_overture(record)
    assert c is not None
    assert c.primary_category == "coffee_shop"
    assert c.alternate_categories == ()
    assert _policy().qualifies_as_new_cafe(c) is True


def test_spec_from_overture_hierarchy_with_coffee_counts_for_policy() -> None:
    record = _taxonomy_record(
        taxonomy={"primary": "bakery", "hierarchy": ["food_and_drink", "coffee_shop", "bakery"]}
    )
    c = _from_overture(record)
    assert c is not None
    assert c.primary_category == "bakery"
    assert "coffee_shop" in c.alternate_categories
    assert "bakery" not in c.alternate_categories
    assert _policy().qualifies_as_new_cafe(c) is True


def test_spec_from_overture_alexandria_basic_category_fallback() -> None:
    record = _abraco()
    del record["category"]
    c = _from_overture(record)
    assert c is not None
    assert c.primary_category == "coffee_shop"


@pytest.mark.parametrize(
    ("lat", "lon"),
    [(90.5, -73.9), (-91.0, -73.9), (40.7, 180.5), (40.7, -200.0)],
)
def test_spec_from_overture_out_of_range_coordinates_are_none(lat: float, lon: float) -> None:
    record = _abraco()
    record["latitude"] = lat
    record["longitude"] = lon
    assert _from_overture(record) is None
