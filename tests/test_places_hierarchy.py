"""Acceptance tests for task 39: ``category_hierarchy`` separate from ``alternate_categories``.

``from_overture`` used to fold taxonomy ancestors (``food_and_drink``,
``beverage_shop``) into ``alternate_categories``. Task 39 adds a
``CafeCandidate.category_hierarchy`` tuple, keeps ``alternate_categories`` for true
Overture alternates, makes the policy look at alternates plus hierarchy, uses the
hierarchy's last element as ``primary_category`` when nothing else names one, and
fixes two phone-extension cases.

Records come from ``tests/fixtures/overture_places.json`` (Alexandria shape) or are
built inline in the parquet shapes; nothing is fetched. Modules are imported at call
time with ``importlib`` so the suite collects before the new behaviour exists.
"""

from __future__ import annotations

import copy
import importlib
import json
import socket
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

FIXTURE = Path(__file__).parent / "fixtures" / "overture_places.json"


def _from_overture(record: Any) -> Any:
    return importlib.import_module("pipeline.places.overture").from_overture(record)


def _policy() -> Any:
    return importlib.import_module("pipeline.places.policy")


def _normalize_phone(raw: str) -> Any:
    return importlib.import_module("pipeline.places.candidate").normalize_phone(raw)


def _places() -> dict[str, dict[str, Any]]:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    return {p["id"]: p for p in data["places"]}


def _place(place_id: str) -> dict[str, Any]:
    return copy.deepcopy(_places()[place_id])


def _candidate(
    primary: str | None = "coffee_shop",
    alternates: tuple[str, ...] = (),
    hierarchy: tuple[str, ...] = (),
    confidence: float | None = 0.9,
    status: str | None = "open",
) -> Any:
    cls = importlib.import_module("pipeline.places.candidate").CafeCandidate
    return cls(
        source="overture",
        source_id="p1",
        name="Hierarchy Test Cafe",
        address="1 Test St",
        zipcode="10003",
        borough="Manhattan",
        phone=None,
        website=None,
        latitude=40.7265,
        longitude=-73.9866,
        primary_category=primary,
        alternate_categories=alternates,
        category_hierarchy=hierarchy,
        confidence=confidence,
        operating_status=status,
        brand=None,
        opening_hours=None,
        raw={},
    )


def _parquet_record() -> dict[str, Any]:
    """Overture parquet before Sept 2026 (``names``/``categories``), as in task 23 tests."""
    return {
        "id": "08f2d",
        "names": {"primary": "Parquet Coffee", "common": None, "rules": None},
        "categories": {"primary": "coffee_shop", "alternate": ["cafe", "bakery"]},
        "confidence": 0.75,
        "operating_status": "open",
        "addresses": [{"freeform": "200 Court St", "postcode": "11201"}],
        "phones": ["+17185550199"],
        "websites": ["https://parquetcoffee.example/"],
        "brand": None,
        "sources": [],
        "latitude": 40.6880,
        "longitude": -73.9940,
    }


def _taxonomy_record(**overrides: Any) -> dict[str, Any]:
    """Overture parquet from Sept 2026 (``basic_category``/``taxonomy``), as in task 23."""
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


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """These tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# Criterion 1: Alexandria candidates have empty alternates and a populated hierarchy.


@pytest.mark.parametrize("place_id", ["08f2a", "08f2b", "08f2c"])
def test_task39_criterion_1_alexandria_candidate_has_no_alternates(place_id: str) -> None:
    c = _from_overture(_place(place_id))
    assert c is not None
    assert c.alternate_categories == ()


@pytest.mark.parametrize("place_id", ["08f2a", "08f2b", "08f2c"])
def test_task39_criterion_1_alexandria_candidate_has_hierarchy(place_id: str) -> None:
    record = _place(place_id)
    c = _from_overture(record)
    assert c is not None
    assert isinstance(c.category_hierarchy, tuple)
    assert c.category_hierarchy == tuple(record["category_hierarchy"])


def test_task39_criterion_1_abraco_ancestors_are_hierarchy_not_alternates() -> None:
    c = _from_overture(_place("08f2a"))
    assert c is not None
    assert c.category_hierarchy == ("food_and_drink", "beverage_shop", "coffee_shop")
    assert "food_and_drink" not in c.alternate_categories
    assert "beverage_shop" not in c.alternate_categories


def test_spec_taxonomy_record_keeps_true_alternates_and_hierarchy_apart() -> None:
    c = _from_overture(_taxonomy_record())
    assert c is not None
    assert c.alternate_categories == ("coffee_shop",)
    assert c.category_hierarchy == ("food_and_drink", "bakery")


def test_spec_taxonomy_hierarchy_without_alternates_is_not_folded_into_alternates() -> None:
    record = _taxonomy_record(
        taxonomy={"primary": "bakery", "hierarchy": ["food_and_drink", "coffee_shop", "bakery"]}
    )
    c = _from_overture(record)
    assert c is not None
    assert c.alternate_categories == ()
    assert c.category_hierarchy == ("food_and_drink", "coffee_shop", "bakery")


def test_spec_parquet_categories_record_has_alternates_and_empty_hierarchy() -> None:
    c = _from_overture(_parquet_record())
    assert c is not None
    assert c.alternate_categories == ("cafe", "bakery")
    assert c.category_hierarchy == ()


# Spec: the policy checks alternates plus hierarchy.


def test_spec_policy_bakery_with_coffee_in_hierarchy_qualifies() -> None:
    c = _candidate(primary="bakery", hierarchy=("food_and_drink", "coffee_shop", "bakery"))
    assert _policy().qualifies_as_new_cafe(c) is True


def test_spec_policy_bakery_with_plain_hierarchy_does_not_qualify() -> None:
    c = _candidate(primary="bakery", hierarchy=("food_and_drink", "bakery"))
    assert _policy().qualifies_as_new_cafe(c) is False


def test_spec_policy_bakery_with_coffee_alternate_still_qualifies() -> None:
    c = _candidate(primary="bakery", alternates=("cafe",), hierarchy=("food_and_drink", "bakery"))
    assert _policy().qualifies_as_new_cafe(c) is True


# Criterion 2: qualifies_as_new_cafe results unchanged for every existing fixture.
# Expected values were recorded from main before task 39 (commit 6f320ea).


def _hierarchy_with_coffee() -> dict[str, Any]:
    return _taxonomy_record(
        taxonomy={"primary": "bakery", "hierarchy": ["food_and_drink", "coffee_shop", "bakery"]}
    )


def _basic_category_only() -> dict[str, Any]:
    record = _taxonomy_record(basic_category="coffee_shop")
    del record["taxonomy"]
    return record


def _alexandria_without_category() -> dict[str, Any]:
    record = _place("08f2a")
    del record["category"]
    return record


RECORD_CASES: dict[str, tuple[Callable[[], dict[str, Any]], bool]] = {
    "fixture_08f2a_abraco": (lambda: _place("08f2a"), True),
    "fixture_08f2b_bedford_bakeshop": (lambda: _place("08f2b"), False),
    "fixture_08f2c_hudson_riverside": (lambda: _place("08f2c"), True),
    "alexandria_basic_category_fallback": (_alexandria_without_category, True),
    "parquet_categories_shape": (_parquet_record, True),
    "taxonomy_bakery_with_coffee_alternate": (_taxonomy_record, True),
    "taxonomy_basic_category_only": (_basic_category_only, True),
    "taxonomy_hierarchy_with_coffee": (_hierarchy_with_coffee, True),
}


@pytest.mark.parametrize("case", sorted(RECORD_CASES))
def test_task39_criterion_2_qualifies_unchanged_for_record(case: str) -> None:
    build, expected = RECORD_CASES[case]
    c = _from_overture(build())
    assert c is not None
    assert _policy().qualifies_as_new_cafe(c) is expected


# The candidate-level cases of tests/test_places_policy.py, with an empty hierarchy.
CANDIDATE_CASES: dict[str, tuple[dict[str, Any], bool]] = {
    "coffee_shop_at_070": ({"confidence": 0.70}, True),
    "coffee_shop_at_069": ({"confidence": 0.69}, False),
    "closed": ({"status": "closed"}, False),
    "permanently_closed": ({"status": "permanently_closed"}, False),
    "bakery_with_coffee_shop_alternate": (
        {"primary": "bakery", "alternates": ("coffee_shop",), "confidence": 0.8},
        True,
    ),
    "bakery_with_dessert_alternate": (
        {"primary": "bakery", "alternates": ("dessert_shop",), "confidence": 0.8},
        False,
    ),
    "bakery_without_alternates": ({"primary": "bakery", "confidence": 0.8}, False),
    "bakery_without_alternates_high_confidence": (
        {"primary": "bakery", "confidence": 0.95},
        False,
    ),
    "missing_confidence": ({"confidence": None}, False),
    "null_status": ({"status": None}, True),
    "restaurant_with_coffee_alternate": (
        {"primary": "restaurant", "alternates": ("coffee_shop",), "confidence": 0.95},
        False,
    ),
    "primary_coffee_shop": ({"primary": "coffee_shop"}, True),
    "primary_cafe": ({"primary": "cafe"}, True),
}


@pytest.mark.parametrize("case", sorted(CANDIDATE_CASES))
def test_task39_criterion_2_qualifies_unchanged_for_candidate(case: str) -> None:
    kwargs, expected = CANDIDATE_CASES[case]
    assert _policy().qualifies_as_new_cafe(_candidate(**kwargs)) is expected


# Criterion 3: a taxonomy with only a hierarchy uses its last element as primary.


def test_task39_criterion_3_taxonomy_hierarchy_only_sets_primary_to_last() -> None:
    record = _taxonomy_record(
        taxonomy={"hierarchy": ["food_and_drink", "beverage_shop", "coffee_shop"]}
    )
    del record["basic_category"]
    c = _from_overture(record)
    assert c is not None
    assert c.primary_category == "coffee_shop"
    assert c.category_hierarchy == ("food_and_drink", "beverage_shop", "coffee_shop")
    assert c.alternate_categories == ()


def test_task39_criterion_3_hierarchy_only_bakery_primary_is_bakery() -> None:
    record = _taxonomy_record(taxonomy={"hierarchy": ["food_and_drink", "bakery"]})
    del record["basic_category"]
    c = _from_overture(record)
    assert c is not None
    assert c.primary_category == "bakery"


def test_spec_alexandria_hierarchy_only_sets_primary_to_last() -> None:
    record = _place("08f2a")
    del record["category"]
    del record["basic_category"]
    c = _from_overture(record)
    assert c is not None
    assert c.primary_category == "coffee_shop"


def test_spec_explicit_primary_wins_over_hierarchy_last() -> None:
    record = _taxonomy_record(
        taxonomy={"primary": "bakery", "hierarchy": ["food_and_drink", "coffee_shop"]}
    )
    c = _from_overture(record)
    assert c is not None
    assert c.primary_category == "bakery"


# Criterion 4: "Fax:" is not cut at its x, and "#" marks an extension.


@pytest.mark.parametrize("raw", ["Fax: 212-388-9731", "(212) 388-9731 #4"])
def test_task39_criterion_4_phone_normalises(raw: str) -> None:
    assert _normalize_phone(raw) == "2123889731"


@pytest.mark.parametrize("raw", ["212-388-9731#12", "+1 212 388 9731 # 1234", "FAX 2123889731"])
def test_spec_phone_hash_extension_and_fax_variants(raw: str) -> None:
    assert _normalize_phone(raw) == "2123889731"


@pytest.mark.parametrize(
    "raw",
    ["212-388-9731 x12", "(212) 388-9731 ext. 4", "+1 212 388 9731 EXT 1234", "2123889731x9"],
)
def test_spec_existing_extension_forms_still_cut(raw: str) -> None:
    assert _normalize_phone(raw) == "2123889731"


def test_task39_criterion_4_fax_phone_through_from_overture() -> None:
    record = _place("08f2a")
    record["phones"] = ["Fax: 212-388-9731"]
    c = _from_overture(record)
    assert c is not None
    assert c.phone == "2123889731"
