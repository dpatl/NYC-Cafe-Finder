"""Task 52 review fix: v2 allows all six ``seating_types`` values; v1 stays at five.

v2 raised ``seating_types`` ``max_items`` from 5 to 6 when it added ``"booths"``,
so a mention can list every seating kind. A v1 file cannot: ``"booths"`` is not a
v1 value, and v1 keeps its limit of five.
"""

from __future__ import annotations

from typing import Any

from pipeline.extract.mentions import INVALID_VALUE, validate
from pipeline.extract.vocab import VOCABULARIES

URL = "https://example.com/blog/seating"
EVIDENCE = "booths, a bar, a communal table, small tables, couches and an outdoor patio"
BODY = f"Blue Kettle has {EVIDENCE}."
SIX = ["booths", "bar", "communal_table", "small_tables", "couches", "outdoor"]


def _run(version: str, value: list[str]) -> tuple[list[Any], list[Any]]:
    file = {
        "vocab_version": version,
        "extractor_version": "agent-test-v1",
        "documents": [
            {
                "document_url": URL,
                "mentions": [
                    {
                        "cafe_name": "Blue Kettle",
                        "location_hint": None,
                        "borough": None,
                        "address_hint": None,
                        "sentiment": "positive",
                        "attributes": {"seating_types": {"value": value, "evidence": EVIDENCE}},
                    }
                ],
            }
        ],
    }
    report = validate(file, {URL: BODY})
    return report.valid_mentions, report.errors


def test_seating_types_max_items_is_five_in_v1_and_six_in_v2() -> None:
    assert VOCABULARIES["v1"]["seating_types"].max_items == 5
    assert VOCABULARIES["v2"]["seating_types"].max_items == 6


def test_six_seating_types_pass_in_a_v2_file() -> None:
    valid, errors = _run("v2", SIX)
    assert errors == []
    assert len(valid) == 1
    assert valid[0].attributes["seating_types"]["value"] == SIX


def test_six_seating_types_fail_in_a_v1_file() -> None:
    valid, errors = _run("v1", SIX)
    assert valid == []
    assert [(e.attribute, e.reason) for e in errors] == [("seating_types", INVALID_VALUE)]
