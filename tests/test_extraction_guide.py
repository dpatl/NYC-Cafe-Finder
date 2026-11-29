"""Acceptance tests for task 52, criterion 2: docs/extraction_guide.md covers every rule.

The guide is the instruction sheet agent runs follow when they write a mentions
file (docs/quality/2026-11-29_pilot_quality.md, change 3). Each rule must have its
own Markdown heading (any level) matching the rule's heading pattern, and the
guide text must carry the rule's key terms (case-insensitive). The checks are
keyword-level: whether the wording actually steers an agent well is a review
question, not something these tests can judge.

The per-attribute `scope` rule ("mark list claims with scope: list") belongs to
task 51 and is not checked here.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

GUIDE = Path(__file__).resolve().parent.parent / "docs" / "extraction_guide.md"

# rule id -> (heading pattern, terms that must all appear in the guide)
RULES: dict[str, tuple[str, tuple[str, ...]]] = {
    "no_hook_evidence_for_one_of_several": (
        r"hook",
        ("hook", "headline"),
    ),
    "hedges": (
        r"hedge",
        ("most of them",),
    ),
    "time_phrases": (
        r"time|hours",
        (
            "until midnight",
            "from 7am",
            "til 2am",
            "opens",
            "closes",
            "open_late",
            "24:00",
            "07:00",
            "26:00",
        ),
    ),
    "presence_only_outlets_and_wifi": (
        r"presence|outlets|wifi",
        ("presence", "outlets", "wifi", '"some"', "weekdays_only"),
    ),
    "street_hints_in_address_hint": (
        r"address",
        ("address_hint", "cross-street"),
    ),
    "one_mention_per_venue_in_guide_posts": (
        r"guide post|one mention per",
        ("one mention per", "guide post"),
    ),
    "skip_documents_with_no_named_venue": (
        r"skip|no named venue",
        ("no named venue",),
    ),
    "real_cafe_names": (
        r"cafe name|real name",
        ("cafe_name", "real"),
    ),
}


def _text() -> str:
    assert GUIDE.is_file(), f"{GUIDE} does not exist"
    return GUIDE.read_text(encoding="utf-8")


def _headings(text: str) -> list[str]:
    return [m.group(1).strip().lower() for m in re.finditer(r"^#{1,6}\s+(.+)$", text, re.M)]


def test_criterion_2_extraction_guide_exists() -> None:
    assert GUIDE.is_file()
    assert _text().strip()


def test_criterion_2_extraction_guide_has_a_title() -> None:
    assert re.search(r"^#\s+\S", _text(), re.M)


def test_criterion_2_extraction_guide_names_vocab_v2() -> None:
    text = _text()
    assert "v2" in text
    assert "booths" in text


@pytest.mark.parametrize("rule", sorted(RULES))
def test_criterion_2_extraction_guide_has_heading_for_rule(rule: str) -> None:
    pattern, _ = RULES[rule]
    headings = _headings(_text())
    assert any(re.search(pattern, h) for h in headings), (rule, headings)


@pytest.mark.parametrize("rule", sorted(RULES))
def test_criterion_2_extraction_guide_covers_rule_terms(rule: str) -> None:
    _, terms = RULES[rule]
    text = _text().lower()
    missing = [t for t in terms if t.lower() not in text]
    assert missing == [], (rule, missing)
