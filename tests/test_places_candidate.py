"""Acceptance tests for task 23: ``pipeline.places.candidate``.

Covers criterion 6 (``normalize_phone``) and the spec for ``normalize_website`` and
the ``CafeCandidate`` value object. Modules are imported at call time with
``importlib`` so the suite collects (and mypy stays clean) before they exist.
"""

from __future__ import annotations

import dataclasses
import importlib
import socket
from typing import Any

import pytest


def _candidate_module() -> Any:
    return importlib.import_module("pipeline.places.candidate")


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 7: these tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# Criterion 6: normalize_phone.


@pytest.mark.parametrize("raw", ["123", "+44 20 7946 0958", ""])
def test_task23_criterion_6_normalize_phone_rejects_non_us_or_short(raw: str) -> None:
    assert _candidate_module().normalize_phone(raw) is None


@pytest.mark.parametrize("raw", ["212-388-9731", "+12123889731"])
def test_task23_criterion_6_normalize_phone_same_ten_digits(raw: str) -> None:
    assert _candidate_module().normalize_phone(raw) == "2123889731"


def test_task23_criterion_6_normalize_phone_punctuated_plus_one() -> None:
    assert _candidate_module().normalize_phone("+1 (212) 388-9731") == "2123889731"


def test_spec_normalize_phone_none_input() -> None:
    assert _candidate_module().normalize_phone(None) is None


# Spec: normalize_website lowercases host, strips scheme, www. and trailing slash.


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("https://www.abraconyc.com/", "abraconyc.com"),
        ("http://AbracoNYC.com", "abraconyc.com"),
        ("https://WWW.Example.COM/menu/", "example.com/menu"),
        ("abraconyc.com", "abraconyc.com"),
    ],
)
def test_spec_normalize_website(raw: str, expected: str) -> None:
    assert _candidate_module().normalize_website(raw) == expected


@pytest.mark.parametrize("raw", ["", "   ", None])
def test_spec_normalize_website_blank_is_none(raw: str | None) -> None:
    assert _candidate_module().normalize_website(raw) is None


# Spec: CafeCandidate is a frozen dataclass with the listed fields.

EXPECTED_FIELDS = (
    "source",
    "source_id",
    "name",
    "address",
    "zipcode",
    "borough",
    "phone",
    "website",
    "latitude",
    "longitude",
    "primary_category",
    "alternate_categories",
    "category_hierarchy",
    "confidence",
    "operating_status",
    "brand",
    "opening_hours",
    "raw",
)


def test_spec_cafe_candidate_fields_and_frozen() -> None:
    cls = _candidate_module().CafeCandidate
    is_dc: bool = dataclasses.is_dataclass(cls)  # stored to avoid narrowing ``cls``
    assert is_dc
    assert tuple(f.name for f in dataclasses.fields(cls)) == EXPECTED_FIELDS
    c = cls(
        source="overture",
        source_id="x1",
        name="Test Cafe",
        address=None,
        zipcode=None,
        borough=None,
        phone=None,
        website=None,
        latitude=40.7,
        longitude=-73.9,
        primary_category="coffee_shop",
        alternate_categories=(),
        confidence=0.9,
        operating_status=None,
        brand=None,
        opening_hours=None,
        raw={},
    )
    with pytest.raises(dataclasses.FrozenInstanceError):
        c.name = "Other"


# Review (task 23, attempt 2): extensions and hashing.


@pytest.mark.parametrize(
    "raw",
    ["212-388-9731 x12", "(212) 388-9731 ext. 4", "+1 212 388 9731 EXT 1234", "2123889731x9"],
)
def test_spec_normalize_phone_cuts_extension(raw: str) -> None:
    assert _candidate_module().normalize_phone(raw) == "2123889731"


def _hash_candidate(raw: dict[str, object]) -> Any:
    return _candidate_module().CafeCandidate(
        source="overture",
        source_id="x1",
        name="Test Cafe",
        address=None,
        zipcode=None,
        borough=None,
        phone=None,
        website=None,
        latitude=40.7,
        longitude=-73.9,
        primary_category="coffee_shop",
        alternate_categories=("cafe",),
        confidence=0.9,
        operating_status=None,
        brand=None,
        opening_hours=None,
        raw=raw,
    )


def test_spec_cafe_candidate_is_hashable_and_ignores_raw() -> None:
    a = _hash_candidate({"id": "x1", "nested": {"k": [1, 2]}})
    b = _hash_candidate({"other": True})
    assert isinstance(hash(a), int)
    assert a == b
    assert hash(a) == hash(b)
    assert len({a, b}) == 1
