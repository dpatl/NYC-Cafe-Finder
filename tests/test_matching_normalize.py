"""Acceptance tests for task 25: ``pipeline.matching.normalize``.

Covers criterion 2 (``normalize_name``) and the spec for ``street_key``. The module is
imported at call time so the suite collects (and mypy stays clean) before it exists.
"""

from __future__ import annotations

import importlib
from typing import Any

import pytest


def _normalize() -> Any:
    return importlib.import_module("pipeline.matching.normalize")


# Criterion 2: accents, punctuation, case and stop tokens are removed; never empty.


def test_task25_criterion_2_abraco_cafe_inc_equals_abraco() -> None:
    n = _normalize()
    assert n.normalize_name("Abraço Café, Inc.") == n.normalize_name("ABRACO")


def test_task25_criterion_2_coffee_alone_is_not_empty() -> None:
    result = _normalize().normalize_name("Coffee")
    assert isinstance(result, str)
    assert result.strip() != ""


def test_spec_normalize_name_fallback_is_casefolded_name() -> None:
    assert _normalize().normalize_name("Coffee") == "coffee"


def test_spec_normalize_name_ampersand_becomes_and() -> None:
    n = _normalize()
    assert n.normalize_name("Bread & Butter") == n.normalize_name("bread and butter")


@pytest.mark.parametrize(
    ("raw", "other"),
    [
        ("The Coffee Shop Grind", "Grind"),
        ("Joe Coffee", "JOE"),
        ("Felix Roasting Co.", "felix roasting"),
        ("Caffe Reggio", "Reggio"),
        ("Cafe Grumpy NYC LLC", "grumpy"),
    ],
)
def test_spec_normalize_name_drops_stop_tokens(raw: str, other: str) -> None:
    n = _normalize()
    assert n.normalize_name(raw) == n.normalize_name(other)


def test_spec_normalize_name_collapses_spaces() -> None:
    assert _normalize().normalize_name("  Ninth   Street  Espresso ") == "ninth street espresso"


def test_spec_normalize_name_keeps_distinct_names_distinct() -> None:
    n = _normalize()
    assert n.normalize_name("Blue Bottle") != n.normalize_name("Joe Coffee")


# Spec: street_key = house number plus normalised street.


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("65 East 4th Street", "65 E 4TH ST"),
        ("65 E 4 St", "65 East 4th Street"),
        ("200 W 10th St", "200 West 10th Street"),
        ("1 Main Ave", "1 Main Avenue"),
        ("81 E. 7th St.", "81 East 7th Street"),
    ],
)
def test_spec_street_key_equal_for_same_address(a: str, b: str) -> None:
    n = _normalize()
    key = n.street_key(a)
    assert key is not None
    assert key == n.street_key(b)


def test_spec_street_key_different_house_number_differs() -> None:
    n = _normalize()
    assert n.street_key("65 E 4th St") != n.street_key("67 E 4th St")


def test_spec_street_key_different_street_differs() -> None:
    n = _normalize()
    assert n.street_key("65 E 4th St") != n.street_key("65 E 5th St")


def test_spec_street_key_none_input() -> None:
    assert _normalize().street_key(None) is None
