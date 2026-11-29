"""Acceptance tests for task 31, criteria 2 to 7: the mentions file validator.

The module under test does not exist until the task is implemented, so it is
imported inside each test with `importlib`.

Assumed public interface of `pipeline.extract.mentions`:

- `validate(file, bodies)`: `file` is the parsed mentions JSON (a plain dict in the
  documented `MentionsFile` shape) and `bodies` maps document_url to body text.
  Returns a `ValidationReport` with `valid_mentions` (a sequence) and `errors`
  (a sequence).
- Each error exposes `document_url`, `mention_index` (0-based position in the
  document's `mentions` list), `attribute` (None when the error is not about one
  attribute) and `reason` (a short string code). Attribute access or mapping keys
  both work with these tests.
- Each valid mention exposes `attributes`, a mapping of attribute name to
  `{"value", "evidence"}` holding only the attributes that passed, and its
  `document_url`.
- `normalize_for_evidence(s) -> str` and `mention_key(cafe_name, location_hint) -> str`.

Reason codes pinned by the criteria: `evidence_not_in_body` and `evidence_length`.
Other reasons are only required to be specific (non-empty and distinct per cause).
"""

from __future__ import annotations

import importlib
from collections.abc import Mapping
from types import ModuleType
from typing import Any

import pytest

URL = "https://example.com/blog/best-laptop-cafes"
OTHER_URL = "https://example.com/blog/other"
BODY = "Great wifi and tons of outlets, but it gets packed after 11am."


def _mentions() -> ModuleType:
    return importlib.import_module("pipeline.extract.mentions")


def _get(obj: Any, name: str) -> Any:
    if isinstance(obj, Mapping):
        return obj[name]
    return getattr(obj, name)


def _attr(value: Any, evidence: str) -> dict[str, Any]:
    return {"value": value, "evidence": evidence}


def _mention(attributes: dict[str, Any], cafe_name: str = "Abraço") -> dict[str, Any]:
    return {
        "cafe_name": cafe_name,
        "location_hint": "East Village",
        "borough": "Manhattan",
        "address_hint": None,
        "sentiment": "positive",
        "attributes": attributes,
    }


def _file(*documents: tuple[str, list[dict[str, Any]]]) -> dict[str, Any]:
    return {
        "vocab_version": "v1",
        "extractor_version": "agent-test-v1",
        "documents": [{"document_url": url, "mentions": ms} for url, ms in documents],
    }


def _run(
    attributes: dict[str, Any], body: str = BODY, url: str = URL
) -> tuple[list[Any], list[Any]]:
    report = _mentions().validate(_file((url, [_mention(attributes)])), {URL: body})
    return list(_get(report, "valid_mentions")), list(_get(report, "errors"))


def _kept(valid: list[Any]) -> set[str]:
    assert len(valid) == 1
    return set(_get(valid[0], "attributes"))


# Criterion 2: a fully valid mention validates with no errors.


def test_criterion_2_wifi_and_outlets_validate_with_no_errors() -> None:
    valid, errors = _run(
        {
            "wifi": _attr("good", "Great wifi and tons of outlets"),
            "outlets": _attr("many", "tons of outlets"),
        }
    )
    assert errors == []
    assert _kept(valid) == {"wifi", "outlets"}
    attrs = _get(valid[0], "attributes")
    assert _get(attrs["wifi"], "value") == "good"
    assert _get(attrs["outlets"], "value") == "many"
    assert _get(valid[0], "document_url") == URL


# Criterion 3: evidence must appear verbatim in the body and be 12-300 chars, 2+ words.


def _single_error(errors: list[Any]) -> Any:
    assert len(errors) == 1, errors
    return errors[0]


def test_criterion_3_case_changed_evidence_is_evidence_not_in_body() -> None:
    _, errors = _run({"wifi": _attr("good", "great wifi and tons of outlets")})
    err = _single_error(errors)
    assert _get(err, "reason") == "evidence_not_in_body"
    assert _get(err, "attribute") == "wifi"
    assert _get(err, "document_url") == URL
    assert _get(err, "mention_index") == 0


def test_criterion_3_evidence_absent_from_body_is_evidence_not_in_body() -> None:
    _, errors = _run({"wifi": _attr("good", "Amazing wifi")})
    assert _get(_single_error(errors), "reason") == "evidence_not_in_body"


def test_criterion_3_301_char_evidence_is_evidence_length() -> None:
    long_evidence = "x" * 301
    _, errors = _run({"wifi": _attr("good", long_evidence)}, body=BODY + " " + long_evidence)
    err = _single_error(errors)
    assert _get(err, "reason") == "evidence_length"
    assert _get(err, "attribute") == "wifi"


def test_spec_300_char_evidence_is_accepted() -> None:
    evidence = "x" * 149 + " " + "x" * 150
    valid, errors = _run({"wifi": _attr("good", evidence)}, body=BODY + " " + evidence)
    assert errors == []
    assert _kept(valid) == {"wifi"}


def test_spec_2_char_evidence_is_evidence_length() -> None:
    _, errors = _run({"wifi": _attr("good", "Gr")})
    assert _get(_single_error(errors), "reason") == "evidence_length"


# Criterion 4: quote and whitespace normalisation.


def test_criterion_4_curly_apostrophe_evidence_matches_straight_apostrophe_body() -> None:
    body = "It's quiet in the mornings and the wifi is good."
    valid, errors = _run({"noise": _attr("quiet", "It’s quiet in the mornings")}, body=body)
    assert errors == []
    assert _kept(valid) == {"noise"}


def test_criterion_4_straight_apostrophe_evidence_matches_curly_apostrophe_body() -> None:
    body = "It’s quiet in the mornings."
    valid, errors = _run({"noise": _attr("quiet", "It's quiet in the mornings")}, body=body)
    assert errors == []
    assert _kept(valid) == {"noise"}


def test_criterion_4_extra_internal_whitespace_in_evidence_does_not_mismatch() -> None:
    valid, errors = _run({"outlets": _attr("many", "tons   of\toutlets")})
    assert errors == []
    assert _kept(valid) == {"outlets"}


def test_criterion_4_line_breaks_in_body_do_not_mismatch() -> None:
    body = "Great wifi and tons of\noutlets, but it gets\r\n  packed after 11am."
    valid, errors = _run({"outlets": _attr("many", "tons of outlets")}, body=body)
    assert errors == []
    assert _kept(valid) == {"outlets"}


def test_spec_normalize_for_evidence_maps_curly_quotes_and_dashes_to_ascii() -> None:
    normalize = _mentions().normalize_for_evidence
    assert normalize("‘a’ “b”") == "'a' \"b\""
    assert normalize("open 7–9 — daily") == "open 7-9 - daily"


def test_spec_normalize_for_evidence_collapses_whitespace_and_keeps_case() -> None:
    normalize = _mentions().normalize_for_evidence
    assert normalize("Great \n\t  Wifi") == "Great Wifi"


def test_spec_normalize_for_evidence_applies_nfkc() -> None:
    normalize = _mentions().normalize_for_evidence
    # Fullwidth letters and the "fi" ligature fold to ASCII under NFKC.
    assert normalize("ＷｉＦｉ ﬁne") == "WiFi fine"


# Criterion 5: each invalid input yields exactly one specific error; siblings are kept.

SIBLING = {"wifi": _attr("good", "Great wifi and tons of outlets")}

INVALID_CASES: dict[str, tuple[str, Any, str]] = {
    "noise_silent": ("noise", "silent", "packed after 11am"),
    "time_limit_5": ("time_limit_minutes", 5, "packed after 11am"),
    "closes_25_61": ("closes", "25:61", "packed after 11am"),
    "vibe_5_items": (
        "vibe",
        ["cozy", "minimal", "bright", "dim", "study"],
        "packed after 11am",
    ),
    "unknown_parking": ("parking", "street", "packed after 11am"),
}


@pytest.mark.parametrize("case", sorted(INVALID_CASES))
def test_criterion_5_invalid_attribute_yields_one_error_and_keeps_sibling(case: str) -> None:
    name, value, evidence = INVALID_CASES[case]
    valid, errors = _run({**SIBLING, name: _attr(value, evidence)})
    err = _single_error(errors)
    assert _get(err, "attribute") == name
    assert _get(err, "document_url") == URL
    assert _get(err, "mention_index") == 0
    reason = _get(err, "reason")
    assert isinstance(reason, str) and reason.strip()
    assert reason not in {"evidence_not_in_body", "evidence_length"}
    assert _kept(valid) == {"wifi"}


def test_criterion_5_unknown_attribute_reason_differs_from_bad_value_reason() -> None:
    _, unknown = _run({**SIBLING, "parking": _attr("street", "packed after 11am")})
    _, bad_value = _run({**SIBLING, "noise": _attr("silent", "packed after 11am")})
    assert _get(_single_error(unknown), "reason") != _get(_single_error(bad_value), "reason")


def test_criterion_5_unknown_document_url_yields_exactly_one_error() -> None:
    file = _file(
        (URL, [_mention(dict(SIBLING))]),
        (OTHER_URL, [_mention({"outlets": _attr("many", "tons of outlets")})]),
    )
    report = _mentions().validate(file, {URL: BODY})
    errors = list(_get(report, "errors"))
    err = _single_error(errors)
    assert _get(err, "document_url") == OTHER_URL
    assert _get(err, "mention_index") == 0
    reason = _get(err, "reason")
    assert isinstance(reason, str) and reason.strip()
    assert reason not in {"evidence_not_in_body", "evidence_length"}
    valid = list(_get(report, "valid_mentions"))
    assert [_get(m, "document_url") for m in valid] == [URL]
    assert _kept(valid) == {"wifi"}


def test_criterion_5_each_error_reports_its_own_mention_index() -> None:
    file = _file(
        (
            URL,
            [
                _mention(dict(SIBLING)),
                _mention({**SIBLING, "noise": _attr("silent", "packed after 11am")}),
            ],
        )
    )
    report = _mentions().validate(file, {URL: BODY})
    err = _single_error(list(_get(report, "errors")))
    assert _get(err, "mention_index") == 1
    assert len(list(_get(report, "valid_mentions"))) == 2


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("time_limit_minutes", 15),
        ("time_limit_minutes", 480),
        ("closes", "24:00"),
        ("closes", "29:59"),
        ("opens", "07:30"),
        ("open_late", True),
        ("wifi_password_required", False),
        ("vibe", ["cozy", "minimal", "bright", "dim"]),
        ("seating_types", ["bar", "communal_table", "small_tables", "couches", "outdoor"]),
        ("best_times", "weekday mornings"),
        ("price", "$$"),
    ],
)
def test_spec_in_range_values_are_accepted(name: str, value: Any) -> None:
    valid, errors = _run({name: _attr(value, "packed after 11am")})
    assert errors == []
    assert _kept(valid) == {name}


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("time_limit_minutes", 481),
        ("time_limit_minutes", "30"),
        ("time_limit_minutes", True),
        ("closes", "30:00"),
        ("closes", "9:00pm"),
        ("opens", 7),
        ("open_late", "yes"),
        ("wifi_password_required", 1),
        ("wifi", ["good"]),
        ("vibe", ["cozy", "loud"]),
        ("vibe", "cozy"),
        ("best_times", "x" * 81),
        ("what_to_order", ["a", "b", "c", "d", "e", "f"]),
        ("what_to_order", ["x" * 61]),
        ("what_to_order", "cortado"),
    ],
)
def test_spec_wrong_kind_or_out_of_range_values_are_rejected(name: str, value: Any) -> None:
    _, errors = _run({**SIBLING, name: _attr(value, "packed after 11am")})
    err = _single_error(errors)
    assert _get(err, "attribute") == name


# Criterion 6: a mention with no valid attribute is dropped.


def test_criterion_6_mention_with_only_invalid_attribute_is_dropped() -> None:
    valid, errors = _run({"noise": _attr("silent", "packed after 11am")})
    assert valid == []
    assert len(errors) == 1


def test_criterion_6_dropped_mention_does_not_drop_its_neighbours() -> None:
    file = _file(
        (
            URL,
            [
                _mention({"noise": _attr("silent", "packed after 11am")}, cafe_name="A"),
                _mention(dict(SIBLING), cafe_name="B"),
            ],
        )
    )
    report = _mentions().validate(file, {URL: BODY})
    valid = list(_get(report, "valid_mentions"))
    assert [_get(m, "cafe_name") for m in valid] == ["B"]


# Criterion 7: mention_key folds case, accents and punctuation.


def test_criterion_7_mention_key_ignores_case_and_accents() -> None:
    key = _mentions().mention_key
    assert key("Abraço Café", "East Village") == key("abraco cafe", "east village")


def test_spec_mention_key_with_no_hint_ends_with_separator() -> None:
    key = _mentions().mention_key
    assert key("Abraço", None).endswith("|")
    assert key("Abraço", None) != key("Abraço", "East Village")


def test_spec_mention_key_strips_punctuation_from_name() -> None:
    key = _mentions().mention_key
    assert key("Abraço Café!", None) == key("abraco cafe", None)
