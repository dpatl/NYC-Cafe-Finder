"""Acceptance tests for task 52, criterion 1: vocabulary v2 and versioning.

Chosen names (from docs/quality/2026-11-29_pilot_quality.md, change 2):

- `outlets = "some"`: outlets are present, amount unknown.
- `wifi = "weekdays_only"`: wifi is offered on weekdays only.
- `"booths"` joins `seating_types`.
- The per-attribute `scope` field is task 51's and is not tested here.

Versioning, as these tests assume it, in `pipeline.extract.vocab`:

- `VOCABULARIES`: a mapping from version string to that version's attribute specs
  (a mapping `name -> AttributeSpec`), holding at least "v1" and "v2". v1 is frozen
  exactly as task 31 defined it.
- `VOCAB_VERSION == "v2"`: the version new mentions files declare.
- `ATTRIBUTES` is the current vocabulary, `VOCABULARIES[VOCAB_VERSION]`.

A mentions file declares its version in its existing top-level `vocab_version`
field. `pipeline.extract.mentions.validate` accepts any version in `VOCABULARIES`
and checks every attribute against that version's specs, so a "v1" file keeps
validating exactly as before and cannot use v2-only values (`invalid_value`). A
version not in `VOCABULARIES` is still one `wrong_vocab_version` error with
nothing kept. `extractor_version` keeps its `agent-<model>-v1` format. v2 is a
superset of v1 (same attribute names and kinds, every v1 value still allowed),
so every stored v1 row's attributes are also valid v2 attributes.
"""

from __future__ import annotations

import importlib
from collections.abc import Mapping
from types import ModuleType
from typing import Any

import pytest

URL = "https://example.com/blog/laptop-cafes"
BODY = (
    "There are some outlets along the wall. Wifi on weekdays only, none on weekends. "
    "Grab one of the booths in the back or a stool at the bar."
)
OUTLETS_EVIDENCE = "There are some outlets along the wall"
WIFI_EVIDENCE = "Wifi on weekdays only, none on weekends"
SEATING_EVIDENCE = "Grab one of the booths in the back or a stool at the bar"

V2_ADDITIONS: dict[str, set[str]] = {
    "outlets": {"some"},
    "wifi": {"weekdays_only"},
    "seating_types": {"booths"},
}


def _vocab() -> ModuleType:
    return importlib.import_module("pipeline.extract.vocab")


def _mentions() -> ModuleType:
    return importlib.import_module("pipeline.extract.mentions")


def _version(version: str) -> dict[str, Any]:
    specs = _vocab().VOCABULARIES[version]
    assert isinstance(specs, Mapping)
    return {str(name): spec for name, spec in specs.items()}


def _kind(spec: Any) -> str:
    return str(getattr(spec.kind, "value", spec.kind))


def _get(obj: Any, name: str) -> Any:
    if isinstance(obj, Mapping):
        return obj[name]
    return getattr(obj, name)


def _file(version: str, attributes: dict[str, Any]) -> dict[str, Any]:
    return {
        "vocab_version": version,
        "extractor_version": "agent-test-v1",
        "documents": [
            {
                "document_url": URL,
                "mentions": [
                    {
                        "cafe_name": "Abraço",
                        "location_hint": "East Village",
                        "borough": "Manhattan",
                        "address_hint": None,
                        "sentiment": "positive",
                        "attributes": attributes,
                    }
                ],
            }
        ],
    }


def _run(version: str, attributes: dict[str, Any]) -> tuple[list[Any], list[Any]]:
    report = _mentions().validate(_file(version, attributes), {URL: BODY})
    return list(_get(report, "valid_mentions")), list(_get(report, "errors"))


def _v2_attributes() -> dict[str, Any]:
    return {
        "outlets": {"value": "some", "evidence": OUTLETS_EVIDENCE},
        "wifi": {"value": "weekdays_only", "evidence": WIFI_EVIDENCE},
        "seating_types": {"value": ["booths", "bar"], "evidence": SEATING_EVIDENCE},
    }


# Versioned vocabulary.


def test_criterion_1_vocabularies_hold_v1_and_v2() -> None:
    assert {"v1", "v2"} <= set(_vocab().VOCABULARIES)


def test_criterion_1_current_vocab_version_is_v2() -> None:
    assert _vocab().VOCAB_VERSION == "v2"


def test_criterion_1_attributes_is_the_current_vocabulary() -> None:
    current = _vocab().ATTRIBUTES
    assert dict(current) == _version(_vocab().VOCAB_VERSION)


@pytest.mark.parametrize(("name", "added"), sorted(V2_ADDITIONS.items()))
def test_criterion_1_v2_adds_the_new_value(name: str, added: set[str]) -> None:
    assert set(_version("v2")[name].values) == set(_version("v1")[name].values) | added


@pytest.mark.parametrize(("name", "added"), sorted(V2_ADDITIONS.items()))
def test_criterion_1_v1_does_not_have_the_v2_value(name: str, added: set[str]) -> None:
    assert not added & set(_version("v1")[name].values)


def test_criterion_1_v2_has_the_same_attributes_and_kinds_as_v1() -> None:
    v1, v2 = _version("v1"), _version("v2")
    assert set(v2) == set(v1)
    assert {n: _kind(s) for n, s in v2.items()} == {n: _kind(s) for n, s in v1.items()}


def test_criterion_1_v2_changes_no_other_values_or_bounds() -> None:
    v1, v2 = _version("v1"), _version("v2")
    for name in set(v1) - set(V2_ADDITIONS):
        assert tuple(v2[name].values) == tuple(v1[name].values), name
        assert v2[name].bounds == v1[name].bounds, name


@pytest.mark.parametrize("name", sorted(V2_ADDITIONS))
def test_criterion_1_v2_new_values_have_descriptions(name: str) -> None:
    assert _version("v2")[name].description.strip()


# Validation of v2 files.


def test_criterion_1_v2_file_accepts_outlets_some_wifi_weekdays_only_and_booths() -> None:
    valid, errors = _run("v2", _v2_attributes())
    assert errors == []
    assert len(valid) == 1
    attributes = _get(valid[0], "attributes")
    assert attributes["outlets"]["value"] == "some"
    assert attributes["wifi"]["value"] == "weekdays_only"
    assert set(attributes["seating_types"]["value"]) == {"booths", "bar"}


@pytest.mark.parametrize(
    ("name", "value", "evidence"),
    [
        ("outlets", "some", OUTLETS_EVIDENCE),
        ("wifi", "weekdays_only", WIFI_EVIDENCE),
        ("seating_types", ["booths"], SEATING_EVIDENCE),
    ],
)
def test_criterion_1_v2_file_accepts_each_new_value(name: str, value: Any, evidence: str) -> None:
    valid, errors = _run("v2", {name: {"value": value, "evidence": evidence}})
    assert errors == []
    assert len(valid) == 1
    assert set(_get(valid[0], "attributes")) == {name}


def test_criterion_1_v2_file_accepts_v1_values() -> None:
    valid, errors = _run(
        "v2",
        {
            "outlets": {"value": "few", "evidence": OUTLETS_EVIDENCE},
            "wifi": {"value": "available", "evidence": WIFI_EVIDENCE},
            "seating_types": {"value": ["bar"], "evidence": SEATING_EVIDENCE},
        },
    )
    assert errors == []
    assert len(valid) == 1


def test_criterion_1_v2_file_still_rejects_unknown_values() -> None:
    valid, errors = _run("v2", {"outlets": {"value": "plenty", "evidence": OUTLETS_EVIDENCE}})
    assert valid == []
    assert [(_get(e, "attribute"), _get(e, "reason")) for e in errors] == [
        ("outlets", "invalid_value")
    ]


# v1 files and rows stay valid.


def test_criterion_1_v1_file_with_v1_values_still_validates() -> None:
    valid, errors = _run(
        "v1",
        {
            "outlets": {"value": "few", "evidence": OUTLETS_EVIDENCE},
            "wifi": {"value": "unreliable", "evidence": WIFI_EVIDENCE},
            "seating_types": {"value": ["bar"], "evidence": SEATING_EVIDENCE},
        },
    )
    assert errors == []
    assert len(valid) == 1
    assert set(_get(valid[0], "attributes")) == {"outlets", "wifi", "seating_types"}


@pytest.mark.parametrize(
    ("name", "value", "evidence"),
    [
        ("outlets", "some", OUTLETS_EVIDENCE),
        ("wifi", "weekdays_only", WIFI_EVIDENCE),
        ("seating_types", ["booths"], SEATING_EVIDENCE),
    ],
)
def test_criterion_1_v1_file_rejects_v2_only_values(name: str, value: Any, evidence: str) -> None:
    valid, errors = _run("v1", {name: {"value": value, "evidence": evidence}})
    assert valid == []
    assert [(_get(e, "attribute"), _get(e, "reason")) for e in errors] == [(name, "invalid_value")]


@pytest.mark.parametrize("version", ["v3", "v0", "", None, 2])
def test_criterion_1_unknown_vocab_version_is_still_rejected(version: Any) -> None:
    valid, errors = _run(version, _v2_attributes())
    assert valid == []
    assert [_get(e, "reason") for e in errors] == ["wrong_vocab_version"]


def test_criterion_1_every_v1_value_is_a_valid_v2_value() -> None:
    """Stored v1 rows stay valid: v2 allows every v1 enum and list value."""
    v1, v2 = _version("v1"), _version("v2")
    for name, spec in v1.items():
        assert set(spec.values) <= set(v2[name].values), name
