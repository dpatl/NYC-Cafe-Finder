"""Acceptance tests for task 23: ``pipeline.places.policy``.

Covers criterion 5 (``qualifies_as_new_cafe``) and the spec for ``is_cafe_like``.
Candidates are built directly from ``CafeCandidate`` so the policy is tested
independently of the Overture mapping. Modules are imported at call time with
``importlib`` so the suite collects before they exist.
"""

from __future__ import annotations

import importlib
import socket
from typing import Any

import pytest


def _policy() -> Any:
    return importlib.import_module("pipeline.places.policy")


def _candidate(
    primary: str | None = "coffee_shop",
    alternates: tuple[str, ...] = (),
    confidence: float | None = 0.9,
    status: str | None = "open",
) -> Any:
    cls = importlib.import_module("pipeline.places.candidate").CafeCandidate
    return cls(
        source="overture",
        source_id="p1",
        name="Policy Test Cafe",
        address="1 Test St",
        zipcode="10003",
        borough="Manhattan",
        phone=None,
        website=None,
        latitude=40.7265,
        longitude=-73.9866,
        primary_category=primary,
        alternate_categories=alternates,
        confidence=confidence,
        operating_status=status,
        brand=None,
        opening_hours=None,
        raw={},
    )


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 7: these tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# Criterion 5: qualifies_as_new_cafe.


def test_task23_criterion_5_coffee_shop_at_070_qualifies() -> None:
    assert _policy().qualifies_as_new_cafe(_candidate(confidence=0.70)) is True


def test_task23_criterion_5_coffee_shop_at_069_does_not_qualify() -> None:
    assert _policy().qualifies_as_new_cafe(_candidate(confidence=0.69)) is False


@pytest.mark.parametrize("status", ["closed", "permanently_closed"])
def test_task23_criterion_5_closed_does_not_qualify(status: str) -> None:
    assert _policy().qualifies_as_new_cafe(_candidate(status=status)) is False


def test_task23_criterion_5_bakery_with_alternate_coffee_shop_qualifies() -> None:
    c = _candidate(primary="bakery", alternates=("coffee_shop",), confidence=0.8)
    assert _policy().qualifies_as_new_cafe(c) is True


def test_task23_criterion_5_bakery_without_coffee_alternate_does_not_qualify() -> None:
    c = _candidate(primary="bakery", alternates=("dessert_shop",), confidence=0.8)
    assert _policy().qualifies_as_new_cafe(c) is False
    c = _candidate(primary="bakery", alternates=(), confidence=0.8)
    assert _policy().qualifies_as_new_cafe(c) is False


def test_spec_missing_confidence_does_not_qualify() -> None:
    assert _policy().qualifies_as_new_cafe(_candidate(confidence=None)) is False


def test_spec_null_status_still_qualifies() -> None:
    assert _policy().qualifies_as_new_cafe(_candidate(status=None)) is True


def test_spec_non_cafe_category_does_not_qualify() -> None:
    c = _candidate(primary="restaurant", alternates=("coffee_shop",), confidence=0.95)
    assert _policy().qualifies_as_new_cafe(c) is False


@pytest.mark.parametrize("primary", ["coffee_shop", "cafe"])
def test_spec_cafe_set_primary_qualifies(primary: str) -> None:
    assert _policy().qualifies_as_new_cafe(_candidate(primary=primary)) is True


# Spec: is_cafe_like ignores confidence.


def test_spec_is_cafe_like_ignores_confidence() -> None:
    assert _policy().is_cafe_like(_candidate(confidence=0.1)) is True
    assert _policy().is_cafe_like(_candidate(confidence=None)) is True


def test_spec_is_cafe_like_secondary_and_other() -> None:
    policy = _policy()
    assert policy.is_cafe_like(_candidate(primary="bakery", alternates=("cafe",))) is True
    assert policy.is_cafe_like(_candidate(primary="restaurant")) is False
    assert policy.is_cafe_like(_candidate(primary=None)) is False


# Review (task 23, attempt 2): is_cafe_like uses the primary category only.


@pytest.mark.parametrize("primary", ["bakery", "donut_shop", "juice_bar", "dessert_shop"])
def test_spec_is_cafe_like_secondary_without_alternates(primary: str) -> None:
    assert _policy().is_cafe_like(_candidate(primary=primary, alternates=())) is True


def test_spec_bakery_without_alternates_is_cafe_like_but_not_new_cafe() -> None:
    c = _candidate(primary="bakery", alternates=(), confidence=0.95)
    assert _policy().is_cafe_like(c) is True
    assert _policy().qualifies_as_new_cafe(c) is False
