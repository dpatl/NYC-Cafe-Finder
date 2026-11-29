"""Task 57 amendment: which casings of a cafe name make a venue line.

The name is found folded (case, accents, punctuation). An occurrence names the
venue when it holds at least one upper-case letter ("Partners coffee",
"📍KETTLE COFFEE", sentence-start "Devoción"), or when it is all lower case and
``cafe_name`` is written all lower case too. An all lower-case occurrence of a
capitalised ``cafe_name`` ("my kettle broke" for "Kettle") is rejected; the guide
tells the extractor to copy the line's lower-case spelling into ``cafe_name``.
``stats.json`` counts rejected venue lines in ``venue_line_errors``, and
negation words inside the name do not flag a venue line for review.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract import prepare
from pipeline.extract.load import weak_venue_line
from pipeline.extract.mentions import validate
from pipeline.extract.vocab import VOCAB_VERSION

URL = "https://example.com/pins"


def _file(*mentions: dict[str, object]) -> dict[str, object]:
    return {
        "vocab_version": VOCAB_VERSION,
        "extractor_version": "agent-test-model-v1",
        "documents": [{"document_url": URL, "mentions": list(mentions)}],
    }


def _mention(name: str, evidence: str) -> dict[str, object]:
    return {
        "cafe_name": name,
        "location_hint": None,
        "borough": None,
        "address_hint": None,
        "sentiment": "positive",
        "attributes": {},
        "evidence": evidence,
    }


def _validate(body: str, *mentions: dict[str, object]) -> Any:
    return validate(_file(*mentions), {URL: body})


def test_all_caps_pin_line_names_the_venue() -> None:
    body = "Our picks this week.\n📍KETTLE COFFEE\nFollow for more."
    report = _validate(body, _mention("Kettle Coffee", "📍KETTLE COFFEE"))
    assert report.errors == []
    [kept] = report.valid_mentions
    assert kept.venue_only is True
    assert kept.evidence == "📍KETTLE COFFEE"


def test_all_caps_pin_line_with_accents_names_the_venue() -> None:
    body = "📍ABRACO the cortado is perfect"
    report = _validate(body, _mention("Abraço", body))
    assert report.errors == []
    assert [m.cafe_name for m in report.valid_mentions] == ["Abraço"]


def test_lowercase_word_is_still_rejected() -> None:
    body = "my kettle broke so I went out"
    report = _validate(body, _mention("Kettle", "kettle"))
    assert report.valid_mentions == []
    assert [(e.attribute, e.reason) for e in report.errors] == [(None, "evidence_not_near_cafe")]


def test_mixed_case_occurrence_with_an_upper_case_letter_is_accepted() -> None:
    body = "KETTLE coffee is my fuel"
    report = _validate(body, _mention("Kettle Coffee", body))
    assert report.errors == []
    assert [m.cafe_name for m in report.valid_mentions] == ["Kettle Coffee"]


@pytest.mark.parametrize(
    ("name", "line"),
    [
        ("Partners Coffee", "Partners coffee in williamsburg is so good"),
        ("Kettle", "Kettle's cortado slaps honestly"),
        ("devoción", "Devoción in williamsburg has the best light"),
        ("Blue Bottle Coffee", "Blue Bottle coffee on Bergen is quiet"),
        ("La Colombe", "LA COLOMBE draft latte is unreal"),
        ("Abraço", "Never going back to Abraco"),
        ("Kettle Coffee", "📍 Kettle Coffee, Williamsburg"),
        ("% Arabica", "% ARABICA dumbo"),
        ("McNally Jackson Cafe", "MCNALLY JACKSON CAFE has seats"),
        ("Can't Stop Cafe", "Can't Stop Cafe is my favorite spot ever"),
        # All lower case in the line: accepted when cafe_name copies that casing.
        ("partners coffee", "went to partners coffee in williamsburg today, so good"),
        ("devoción", "devoción in williamsburg has the best light"),
        ("café mogador", "café mogador was packed"),
        ("cafe mogador", "café mogador was packed"),
        ("787 coffee", "787 coffee on houston is cozy"),
    ],
)
def test_realistic_venue_lines_are_accepted(name: str, line: str) -> None:
    report = _validate(line, _mention(name, line))
    assert report.errors == [], report.errors
    assert [m.cafe_name for m in report.valid_mentions] == [name]


@pytest.mark.parametrize(
    ("name", "line"),
    [
        ("Partners Coffee", "went to partners coffee in williamsburg today, so good"),
        ("Devoción", "devoción in williamsburg has the best light"),
        ("Cafe Mogador", "café mogador was packed"),
        ("787 Coffee", "787 coffee on houston is cozy"),
        ("Kettle", "my kettle broke so I went out"),
    ],
)
def test_all_lower_occurrence_of_a_capitalised_name_is_rejected(name: str, line: str) -> None:
    report = _validate(line, _mention(name, line))
    assert report.valid_mentions == []
    assert [e.reason for e in report.errors] == ["evidence_not_near_cafe"]


def test_negation_inside_the_name_does_not_flag_the_line() -> None:
    line = "Can't Stop Cafe is my favorite spot ever"
    assert weak_venue_line(line, "Can't Stop Cafe", "positive") == []
    assert weak_venue_line(
        "Can't Stop Cafe? Never again, honestly folks", "Can't Stop Cafe", "positive"
    ) == ["negated_positive"]


def test_stats_count_venue_line_errors(tmp_path: Path) -> None:
    body = "Our picks.\n📍KETTLE COFFEE\nmy kettle broke so I went out"
    file = _file(
        _mention("Kettle Coffee", "📍KETTLE COFFEE"),
        _mention("Kettle", "my kettle broke so I went out"),
        _mention("Kettle", "not in the body at all"),
    )
    paths = {n: tmp_path / f"{n}.json" for n in ("mentions", "documents", "cafes")}
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(
        json.dumps([{"id": 5, "url": URL, "body": body}]), encoding="utf-8"
    )
    paths["cafes"].write_text("[]", encoding="utf-8")
    out = tmp_path / "out"
    code = prepare.main(
        [
            "--mentions",
            str(paths["mentions"]),
            "--documents",
            str(paths["documents"]),
            "--cafes",
            str(paths["cafes"]),
            "--out",
            str(out),
        ]
    )
    stats = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert stats["venue_line_errors"] == 2
    assert stats["venue_only"] == 1
    assert code == prepare.EXIT_REJECTED  # 2 of 3 venue lines rejected
