"""Acceptance tests for task 31, criterion 1: the fixed cafe attribute vocabulary.

The module under test does not exist until the task is implemented, so it is
imported inside each test with `importlib` (a top-level import would make the
whole file fail to collect and would break strict mypy).

Assumed public interface of `pipeline.extract.vocab`:

- `VOCAB_VERSION: str`
- `ATTRIBUTES`: the attribute specs, either a mapping `name -> AttributeSpec` or a
  sequence of `AttributeSpec`.
- `AttributeSpec` with `name`, `kind` (a `str`, or an enum whose `.value` is the
  kind string), `values` (allowed values for `enum` / `enum_list`), `bounds`
  (`(min, max)` for `int`) and `description`.

Text lengths and list sizes are tested through the validator in
`tests/test_extract_mentions.py`, so their field names are not pinned here.

Task 52 made the vocabulary versioned: `VOCABULARIES` maps each version ("v1",
"v2") to its attribute specs and `VOCAB_VERSION` is now the current one ("v2").
These task 31 tests pin the frozen v1 vocabulary, so they read
`VOCABULARIES["v1"]`; v2 is covered in `tests/test_extract_vocab_v2.py`.
"""

from __future__ import annotations

import importlib
from collections.abc import Mapping
from types import ModuleType
from typing import Any

import pytest


def _vocab() -> ModuleType:
    return importlib.import_module("pipeline.extract.vocab")


def _specs() -> dict[str, Any]:
    attrs = _vocab().VOCABULARIES["v1"]
    if isinstance(attrs, Mapping):
        return {str(name): spec for name, spec in attrs.items()}
    return {str(spec.name): spec for spec in attrs}


def _kind(spec: Any) -> str:
    kind = spec.kind
    return str(getattr(kind, "value", kind))


EXPECTED_ENUMS: dict[str, set[str]] = {
    "laptop_friendly": {"yes", "limited", "no"},
    "laptop_policy": {"allowed", "time_limit", "weekends_no_laptops", "no_laptops"},
    "wifi": {"none", "available", "good", "unreliable"},
    "outlets": {"none", "few", "many"},
    "seating": {"very_limited", "limited", "ample"},
    "noise": {"quiet", "moderate", "loud"},
    "crowding": {"usually_empty", "moderate", "busy", "packed"},
    "price": {"$", "$$", "$$$"},
    "food": {"none", "pastries", "light_menu", "full_menu"},
    "bathroom": {"yes", "no", "customers_only"},
}

EXPECTED_ENUM_LISTS: dict[str, set[str]] = {
    "seating_types": {"bar", "communal_table", "small_tables", "couches", "outdoor"},
    "vibe": {
        "cozy",
        "minimal",
        "bright",
        "dim",
        "aesthetic",
        "study",
        "social",
        "plants",
        "music",
        "historic",
    },
}

EXPECTED_KINDS: dict[str, str] = {
    **dict.fromkeys(EXPECTED_ENUMS, "enum"),
    **dict.fromkeys(EXPECTED_ENUM_LISTS, "enum_list"),
    "time_limit_minutes": "int",
    "wifi_password_required": "bool",
    "best_times": "text",
    "opens": "time",
    "closes": "time",
    "open_late": "bool",
    "what_to_order": "text_list",
}


def test_criterion_1_vocab_version_is_v1() -> None:
    assert "v1" in _vocab().VOCABULARIES


def test_criterion_1_exactly_the_spec_attributes_exist() -> None:
    assert set(_specs()) == set(EXPECTED_KINDS)


@pytest.mark.parametrize(("name", "kind"), sorted(EXPECTED_KINDS.items()))
def test_criterion_1_attribute_has_stated_kind(name: str, kind: str) -> None:
    spec = _specs()[name]
    assert spec.name == name
    assert _kind(spec) == kind


@pytest.mark.parametrize(
    ("name", "values"), sorted({**EXPECTED_ENUMS, **EXPECTED_ENUM_LISTS}.items())
)
def test_criterion_1_enum_attribute_has_stated_values(name: str, values: set[str]) -> None:
    assert set(_specs()[name].values) == values


def test_criterion_1_time_limit_minutes_bounds_are_15_to_480() -> None:
    assert tuple(_specs()["time_limit_minutes"].bounds) == (15, 480)


@pytest.mark.parametrize("name", sorted(EXPECTED_KINDS))
def test_criterion_1_every_attribute_has_a_description(name: str) -> None:
    description = _specs()[name].description
    assert isinstance(description, str)
    assert description.strip()
