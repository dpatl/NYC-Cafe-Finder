"""Task 31 review changes: stricter evidence, cross-attribute rules, malformed input.

Spec change after review (2026-11-29): evidence matches on word boundaries and is
at least 12 characters and 2 words; each `what_to_order` item is quoted in its
evidence; `open_late`/`closes` and `laptop_policy`/`laptop_friendly` must agree;
`opens` is 00:00-23:59; malformed input gives `invalid_file` instead of raising.
"""

from __future__ import annotations

from typing import Any

import pytest

from pipeline.extract.mentions import ValidationError, ValidMention, validate

URL = "https://example.com/blog/laptop-cafes"
BODY = (
    "Great wifi and tons of outlets. It's quiet in the mornings but there is no wifi "
    "here on weekends. No laptops on weekends, sadly. Get the Cortado and the almond "
    "croissant. Open until 10pm most nights."
)
SIBLING = {"noise": {"value": "quiet", "evidence": "It's quiet in the mornings"}}


def _run(
    attributes: dict[str, Any], body: str = BODY
) -> tuple[list[ValidMention], list[ValidationError]]:
    file = {
        "vocab_version": "v1",
        "extractor_version": "agent-test-v1",
        "documents": [
            {
                "document_url": URL,
                "mentions": [
                    {
                        "cafe_name": "Abraço",
                        "location_hint": None,
                        "borough": None,
                        "address_hint": None,
                        "sentiment": "positive",
                        "attributes": attributes,
                    }
                ],
            }
        ],
    }
    report = validate(file, {URL: body})
    return report.valid_mentions, report.errors


def _attr(value: Any, evidence: str) -> dict[str, Any]:
    return {"value": value, "evidence": evidence}


def _reasons(errors: list[ValidationError]) -> list[tuple[str | None, str]]:
    return sorted((e.attribute, e.reason) for e in errors)


def _kept(valid: list[ValidMention]) -> set[str]:
    assert len(valid) == 1
    return set(valid[0].attributes)


# Evidence: word boundaries.


@pytest.mark.parametrize(
    "evidence",
    [
        "It's quiet in the morn",  # ends inside "mornings"
        "t's quiet in the mornings",  # starts inside "It's"
        "Great wifi and tons of outlet",  # ends inside "outlets"
    ],
)
def test_task31_evidence_must_match_on_word_boundaries(evidence: str) -> None:
    _, errors = _run({**SIBLING, "wifi": _attr("good", evidence)})
    assert _reasons(errors) == [("wifi", "evidence_not_in_body")]


def test_task31_qui_against_quiet_is_rejected() -> None:
    _, short = _run({**SIBLING, "noise": _attr("quiet", "qui")})
    assert _reasons(short) == [("noise", "evidence_length")]
    _, partial = _run({"noise": _attr("quiet", "in the mornings but there is no wi")})
    assert _reasons(partial) == [("noise", "evidence_not_in_body")]


def test_task31_evidence_ending_in_punctuation_still_matches() -> None:
    valid, errors = _run({"laptop_policy": _attr("weekends_no_laptops", "on weekends, sadly.")})
    assert errors == []
    assert _kept(valid) == {"laptop_policy"}


# Evidence: at least 12 characters and 2 words.


@pytest.mark.parametrize(
    "evidence",
    [
        "wifi",  # bare keyword the body negates ("no wifi here")
        "lap",
        "Great wifi",  # 10 characters
        "xxxxxxxxxxxxxxxxxxxx",  # one word, long enough
    ],
)
def test_task31_short_or_single_word_evidence_is_evidence_length(evidence: str) -> None:
    body = BODY + " xxxxxxxxxxxxxxxxxxxx laptops"
    _, errors = _run({**SIBLING, "wifi": _attr("good", evidence)}, body=body)
    assert _reasons(errors) == [("wifi", "evidence_length")]


def test_task31_twelve_character_two_word_evidence_is_accepted() -> None:
    valid, errors = _run({"wifi": _attr("good", "Great wifi and")})
    assert errors == []
    assert _kept(valid) == {"wifi"}


# what_to_order items must be quoted in their evidence.


def test_task31_what_to_order_items_in_evidence_are_accepted_case_insensitively() -> None:
    evidence = "Get the Cortado and the almond croissant."
    valid, errors = _run({"what_to_order": _attr(["cortado", "Almond Croissant"], evidence)})
    assert errors == []
    assert valid[0].attributes["what_to_order"]["value"] == ["cortado", "Almond Croissant"]


@pytest.mark.parametrize("items", [["cortado", "matcha latte"], ["cort"], ["croissants"]])
def test_task31_what_to_order_item_missing_from_evidence_is_rejected(items: list[str]) -> None:
    evidence = "Get the Cortado and the almond croissant."
    _, errors = _run({**SIBLING, "what_to_order": _attr(items, evidence)})
    assert _reasons(errors) == [("what_to_order", "value_not_in_evidence")]


# opens is 00:00-23:59; closes may run to 29:59.


@pytest.mark.parametrize("value", ["24:00", "29:59", "23:60"])
def test_task31_opens_after_23_59_is_invalid_value(value: str) -> None:
    _, errors = _run({**SIBLING, "opens": _attr(value, "Open until 10pm most nights")})
    assert _reasons(errors) == [("opens", "invalid_value")]


@pytest.mark.parametrize(("name", "value"), [("opens", "00:00"), ("opens", "23:59")])
def test_task31_opens_within_day_is_accepted(name: str, value: str) -> None:
    valid, errors = _run({name: _attr(value, "Open until 10pm most nights")})
    assert errors == []
    assert _kept(valid) == {name}


# Cross-attribute rules.

EVIDENCE = "Open until 10pm most nights"


@pytest.mark.parametrize(
    ("open_late", "closes"),
    [(True, "22:00"), (True, "21:00"), (True, "25:30"), (False, "20:59"), (False, "08:00")],
)
def test_task31_consistent_open_late_and_closes_are_kept(open_late: bool, closes: str) -> None:
    valid, errors = _run(
        {"open_late": _attr(open_late, EVIDENCE), "closes": _attr(closes, EVIDENCE)}
    )
    assert errors == []
    assert _kept(valid) == {"open_late", "closes"}


@pytest.mark.parametrize(
    ("open_late", "closes"), [(True, "20:00"), (True, "20:59"), (False, "21:00"), (False, "24:30")]
)
def test_task31_conflicting_open_late_and_closes_are_both_dropped(
    open_late: bool, closes: str
) -> None:
    valid, errors = _run(
        {**SIBLING, "open_late": _attr(open_late, EVIDENCE), "closes": _attr(closes, EVIDENCE)}
    )
    assert _reasons(errors) == [("closes", "inconsistent"), ("open_late", "inconsistent")]
    assert all(e.mention_index == 0 and e.document_url == URL for e in errors)
    assert _kept(valid) == {"noise"}


def test_task31_open_late_alone_is_kept() -> None:
    valid, errors = _run({"open_late": _attr(True, EVIDENCE)})
    assert errors == []
    assert _kept(valid) == {"open_late"}


@pytest.mark.parametrize("friendly", ["yes", "limited"])
def test_task31_no_laptops_policy_conflicts_with_laptop_friendly(friendly: str) -> None:
    evidence = "No laptops on weekends"
    valid, errors = _run(
        {
            **SIBLING,
            "laptop_policy": _attr("no_laptops", evidence),
            "laptop_friendly": _attr(friendly, evidence),
        }
    )
    assert _reasons(errors) == [
        ("laptop_friendly", "inconsistent"),
        ("laptop_policy", "inconsistent"),
    ]
    assert _kept(valid) == {"noise"}


@pytest.mark.parametrize(("policy", "friendly"), [("no_laptops", "no"), ("allowed", "yes")])
def test_task31_consistent_laptop_policy_is_kept(policy: str, friendly: str) -> None:
    evidence = "No laptops on weekends"
    valid, errors = _run(
        {"laptop_policy": _attr(policy, evidence), "laptop_friendly": _attr(friendly, evidence)}
    )
    assert errors == []
    assert _kept(valid) == {"laptop_policy", "laptop_friendly"}


def test_task31_only_conflicting_attributes_leaves_mention_dropped() -> None:
    valid, errors = _run({"open_late": _attr(True, EVIDENCE), "closes": _attr("19:00", EVIDENCE)})
    assert valid == []
    assert len(errors) == 2


# Malformed input gives invalid_file instead of raising.


@pytest.mark.parametrize("file", [None, [], "mentions", 3])
def test_task31_non_object_file_is_invalid_file(file: Any) -> None:
    report = validate(file, {URL: BODY})
    assert report.valid_mentions == []
    assert [(e.document_url, e.mention_index, e.attribute, e.reason) for e in report.errors] == [
        (None, None, None, "invalid_file")
    ]


@pytest.mark.parametrize("body", [None, 42, b"Great wifi and tons of outlets"])
def test_task31_non_string_body_is_invalid_file(body: Any) -> None:
    file = {
        "vocab_version": "v1",
        "extractor_version": "agent-test-v1",
        "documents": [{"document_url": URL, "mentions": []}],
    }
    report = validate(file, {URL: body})
    assert [(e.document_url, e.reason) for e in report.errors] == [(URL, "invalid_file")]


def test_task31_non_mapping_bodies_is_invalid_file() -> None:
    bodies: Any = [BODY]
    report = validate({"vocab_version": "v1", "documents": []}, bodies)
    assert [e.reason for e in report.errors] == ["invalid_file"]


# Second review: strict time parsing, token word count, empty lists, item rules,
# conditional word boundaries.


@pytest.mark.parametrize("name", ["opens", "closes"])
@pytest.mark.parametrize("value", ["21:00\n", "٢١:٠٠", "２１:００", " 21:00", "21:00 "])
def test_task31_time_must_be_exact_ascii_hhmm(name: str, value: str) -> None:
    _, errors = _run({**SIBLING, name: _attr(value, EVIDENCE)})
    assert _reasons(errors) == [(name, "invalid_value")]


@pytest.mark.parametrize("evidence", ["- - - - - - -", "!!! ... ??? ---", "x - - - - - -"])
def test_task31_evidence_needs_two_word_tokens(evidence: str) -> None:
    _, errors = _run({**SIBLING, "wifi": _attr("good", evidence)}, body=BODY + " " + evidence)
    assert _reasons(errors) == [("wifi", "evidence_length")]


@pytest.mark.parametrize("name", ["what_to_order", "vibe", "seating_types"])
def test_task31_empty_list_is_invalid_value(name: str) -> None:
    _, errors = _run({**SIBLING, name: _attr([], EVIDENCE)})
    assert _reasons(errors) == [(name, "invalid_value")]


@pytest.mark.parametrize(
    "items",
    [["the"], ["and"], ["With"], ["for"], ["a"], ["Get", "of"], ["cortado", "to"], ["  ab  "]],
)
def test_task31_what_to_order_short_or_stopword_items_are_invalid_value(
    items: list[str],
) -> None:
    evidence = "Get the Cortado and the almond croissant."
    _, errors = _run({**SIBLING, "what_to_order": _attr(items, evidence)})
    assert _reasons(errors) == [("what_to_order", "invalid_value")]


def test_task31_what_to_order_three_character_item_is_accepted() -> None:
    valid, errors = _run({"what_to_order": _attr(["Get"], "Get the Cortado and the almond")})
    assert errors == []
    assert _kept(valid) == {"what_to_order"}


@pytest.mark.parametrize(
    "evidence",
    [
        ", but it gets packed",  # starts with punctuation right after "outlets"
        "tons of outlets, but",  # word characters at both ends, both on boundaries
        "and tons of outlets,",  # ends with punctuation
    ],
)
def test_task31_boundary_only_required_on_word_character_sides(evidence: str) -> None:
    body = "Great wifi and tons of outlets, but it gets packed after 11am."
    valid, errors = _run({"crowding": _attr("packed", evidence)}, body=body)
    assert errors == []
    assert _kept(valid) == {"crowding"}


def test_task31_word_character_end_still_needs_a_boundary() -> None:
    body = "Great wifi and tons of outlets, but it gets packed after 11am."
    _, errors = _run({"crowding": _attr("packed", ", but it gets pack")}, body=body)
    assert _reasons(errors) == [("crowding", "evidence_not_in_body")]


# Third review: unhashable mention fields, duplicate items, extractor_version.


def _two_mention_file(bad: dict[str, Any], extractor_version: Any = "agent-test-v1") -> Any:
    good = {
        "cafe_name": "Good",
        "location_hint": None,
        "borough": "Queens",
        "address_hint": None,
        "sentiment": "neutral",
        "attributes": dict(SIBLING),
    }
    return {
        "vocab_version": "v1",
        "extractor_version": extractor_version,
        "documents": [{"document_url": URL, "mentions": [{**good, **bad}, good]}],
    }


@pytest.mark.parametrize(
    "bad",
    [
        {"sentiment": ["positive"]},
        {"sentiment": {"positive": 1}},
        {"sentiment": None},
        {"borough": {"a": 1}},
        {"borough": ["Manhattan"]},
        {"borough": "manhattan"},
        {"cafe_name": ["Abraço"]},
        {"location_hint": {"a": 1}},
        {"address_hint": ["81 E 7th St"]},
        {"attributes": ["wifi"]},
    ],
)
def test_task31_wrong_typed_mention_field_is_invalid_mention(bad: dict[str, Any]) -> None:
    report = validate(_two_mention_file(bad), {URL: BODY})
    assert [(e.mention_index, e.attribute, e.reason) for e in report.errors] == [
        (0, None, "invalid_mention")
    ]
    assert [m.cafe_name for m in report.valid_mentions] == ["Good"]


@pytest.mark.parametrize(
    "items",
    [["cortado", "cortado"], ["Cortado", "cortado"], ["almond croissant", "Almond  Croissant"]],
)
def test_task31_duplicate_what_to_order_items_are_invalid_value(items: list[str]) -> None:
    evidence = "Get the Cortado and the almond croissant."
    _, errors = _run({**SIBLING, "what_to_order": _attr(items, evidence)})
    assert _reasons(errors) == [("what_to_order", "invalid_value")]


@pytest.mark.parametrize(
    "version", ["agent-test-v1", "agent-claude-opus-5-5-v1", "agent-gpt.4o_mini-v1"]
)
def test_task31_well_formed_extractor_version_is_accepted(version: str) -> None:
    report = validate(_two_mention_file({}, extractor_version=version), {URL: BODY})
    assert report.errors == []
    assert len(report.valid_mentions) == 2


@pytest.mark.parametrize(
    "version",
    [
        None,
        3,
        ["agent-test-v1"],
        "",
        "agent-v1",
        "agent--v1",
        "test-v1",
        "agent-test-v2",
        "agent-test",
        "agent-test-v1\n",
        "agent-te st-v1",
        "Agent-test-v1",
        "agent-tëst-v1",
    ],
)
def test_task31_malformed_extractor_version_is_invalid_file(version: Any) -> None:
    report = validate(_two_mention_file({}, extractor_version=version), {URL: BODY})
    assert report.valid_mentions == []
    assert [(e.document_url, e.mention_index, e.reason) for e in report.errors] == [
        (None, None, "invalid_file")
    ]
