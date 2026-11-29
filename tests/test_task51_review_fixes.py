"""Task 51 review fixes, from re-running the validator on the pilot export.

1. A shared quote that contains a sharer's own name is kept for that sharer (the
   owner); the other sharers get ``shared_evidence``. When it names every sharer,
   all keep it ("I've done work at Hide and Seek and Sweetleaf").
2. ``all`` is a list word only before of/these/those/have/are/do or at the end of a
   clause, so "work all day" is not a list claim.
3. Only attributes that pass their own checks count as quoting a shared quote.

Venue names are invented.
"""

from __future__ import annotations

from typing import Any

import pytest

from pipeline.extract.mentions import validate
from pipeline.extract.vocab import VOCAB_VERSION

SHARED = "shared_evidence"
URL = "https://www.reddit.com/r/nyc/comments/t51fix/work_spots/c1"


def _mention(name: str, attributes: dict[str, object]) -> dict[str, object]:
    return {
        "cafe_name": name,
        "location_hint": None,
        "borough": None,
        "address_hint": None,
        "sentiment": "positive",
        "attributes": attributes,
    }


def _attr(value: object, evidence: str, scope: str | None = None) -> dict[str, object]:
    entry: dict[str, object] = {"value": value, "evidence": evidence}
    if scope is not None:
        entry["scope"] = scope
    return entry


def _run(body: str, *mentions: dict[str, object]) -> Any:
    file = {
        "vocab_version": VOCAB_VERSION,
        "extractor_version": "agent-test-v1",
        "documents": [{"document_url": URL, "mentions": list(mentions)}],
    }
    return validate(file, {URL: body})


def _reasons(report: Any) -> list[tuple[int | None, str | None, str]]:
    return [(e.mention_index, e.attribute, e.reason) for e in report.errors]


def _kept(report: Any) -> dict[str, set[str]]:
    return {m.cafe_name: set(m.attributes) for m in report.valid_mentions}


def test_quote_naming_every_sharer_is_kept_for_all() -> None:
    body = "In Greenpoint, I've done work at Larkspur Lane and Copper Kettle. Both are fine."
    quote = "I've done work at Larkspur Lane and Copper Kettle"
    report = _run(
        body,
        _mention("Larkspur Lane", {"laptop_friendly": _attr("yes", quote)}),
        _mention("Copper Kettle", {"laptop_friendly": _attr("yes", quote)}),
    )
    assert report.errors == []
    assert _kept(report) == {
        "Larkspur Lane": {"laptop_friendly"},
        "Copper Kettle": {"laptop_friendly"},
    }


def test_shared_quote_is_kept_by_its_owner_and_rejected_for_the_victim() -> None:
    """Copper Kettle borrows Larkspur Lane's own sentence: only Copper Kettle loses it."""
    body = (
        "Larkspur Lane has fast wifi and plenty of outlets. "
        "Copper Kettle is cozy, with a long communal table."
    )
    quote = "Larkspur Lane has fast wifi"
    report = _run(
        body,
        _mention("Larkspur Lane", {"wifi": _attr("good", quote)}),
        _mention(
            "Copper Kettle",
            {
                "wifi": _attr("good", quote),
                "seating_types": _attr(["communal_table"], "with a long communal table"),
            },
        ),
    )
    assert _reasons(report) == [(1, "wifi", SHARED)]
    assert _kept(report) == {"Larkspur Lane": {"wifi"}, "Copper Kettle": {"seating_types"}}


@pytest.mark.parametrize(
    ("quote", "ok"),
    [
        ("cafes where you can work all day", False),
        ("all have couches and big tables", True),
        ("all of them have couches and big tables", True),
        ("couches and big tables in them all", True),
        ("all laptop friendly from what I saw", False),
    ],
)
def test_all_is_a_list_word_only_as_a_quantifier(quote: str, ok: bool) -> None:
    body = f"Larkspur Lane, Copper Kettle: {quote}"
    report = _run(
        body,
        _mention("Larkspur Lane", {"laptop_friendly": _attr("yes", quote, "list")}),
        _mention("Copper Kettle", {"laptop_friendly": _attr("yes", quote, "list")}),
    )
    if ok:
        assert report.errors == []
    else:
        assert _reasons(report) == [(0, "laptop_friendly", SHARED), (1, "laptop_friendly", SHARED)]


def test_a_quote_rejected_on_its_own_does_not_make_another_shared() -> None:
    """Copper Kettle's attribute fails its value check, so Larkspur Lane's quote is its own."""
    body = "Larkspur Lane is quiet in the mornings. Copper Kettle is loud."
    quote = "is quiet in the mornings"
    report = _run(
        body,
        _mention("Larkspur Lane", {"noise": _attr("quiet", quote)}),
        _mention("Copper Kettle", {"noise": _attr("silent", quote)}),
    )
    assert [r for _i, _a, r in _reasons(report)] == ["invalid_value"]
    assert _kept(report) == {"Larkspur Lane": {"noise"}}
