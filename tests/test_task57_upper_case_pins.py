"""Task 57 amendment: all-caps pin lines name the venue; lower-case words do not.

TikTok pin lines are often fully upper-case ("📍MASALA PUP"), so a venue line is
accepted when the name appears in the casing of ``cafe_name`` or fully
upper-case. A lower-case common word ("my kettle broke") is still rejected, and
``stats.json`` counts rejected venue lines in ``venue_line_errors``.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pipeline.extract import prepare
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


def test_mixed_case_that_is_neither_form_is_rejected() -> None:
    body = "KETTLE coffee is my fuel"
    report = _validate(body, _mention("Kettle Coffee", body))
    assert report.valid_mentions == []
    assert [e.reason for e in report.errors] == ["evidence_not_near_cafe"]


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
