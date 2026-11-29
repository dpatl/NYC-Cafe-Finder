"""Acceptance tests for task 55: venue-only mentions.

A guide post often names a venue without saying anything quotable about it (the
pilot lost 3 of 5 venues of doc 57 that way). Such a mention is now kept as a
*venue-only* mention instead of being dropped silently.

Interface these tests assume (the implementer adds it):

- ``MentionEntry`` gains an optional mention-level ``"evidence": str``: the
  venue's own line, quoted verbatim from the body (e.g. ``"📍 Abraço (East
  Village) the cortado is perfect"``).
- A mention whose attributes are all absent or rejected is kept when it has that
  top-level ``evidence`` and the evidence passes: it is a verbatim, word-bounded
  substring of the body (``evidence_not_in_body`` otherwise) and it contains or is
  nearest the venue's own name, so the task 51 ``shared_evidence`` and nearest-name
  rules apply to it as to an attribute quote (reason ``shared_evidence`` or
  ``evidence_not_near_cafe``). A hook shared by several pins, or another venue's
  line, keeps nothing. A mention without top-level evidence and with no kept
  attribute is still dropped, as before.
- ``ValidMention`` gains ``evidence: str | None`` (default ``None``, so existing
  constructions keep working) and ``venue_only: bool`` (a field or property),
  true exactly when the kept ``attributes`` are ``{}``.
- A non-string top-level ``evidence`` is ``invalid_mention``.
- ``build_mention_rows`` gives a venue-only mention a row with ``attributes ==
  {}`` (rendered ``'{}'::jsonb``) and ``evidence`` = the mention-level evidence;
  it is matched like any other mention (auto match, review or unmatched).
- ``prepare``'s ``stats.json`` has a ``venue_only`` key: the number of kept
  mentions that are venue-only (they are also counted in ``valid``, not in
  ``dropped``). A document whose only kept mentions are venue-only is processed.
- ``docs/extraction_guide.md`` documents venue-only mentions under a heading
  matching ``venue.only``.

Venue lines below are invented; the cafes are the fixtures of
``tests.mention_load_support``.
"""

from __future__ import annotations

import json
import re
import socket
from dataclasses import asdict
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract import prepare
from pipeline.extract.load import build_mention_rows, render_mentions_sql
from pipeline.extract.mentions import ValidMention, validate
from pipeline.extract.vocab import VOCAB_VERSION
from tests.mention_load_support import (
    ABRACO_ID,
    DEVOCION_ID,
    fixture_cafes,
)

GUIDE = Path(__file__).resolve().parent.parent / "docs" / "extraction_guide.md"

GUIDE_URL = "https://www.tiktok.com/@example/video/5555"
GUIDE_ID = 57
HOOK = "Cafes in NYC where you can work all day"
ABRACO_LINE = "Abraço (East Village) the cortado is perfect"
DEVOCION_LINE = "Devoción (Williamsburg) huge skylight and great wifi throughout"
STARBUCKS_LINE = "Starbucks (Midtown) always a seat upstairs"
JOE_LINE = "Joe Coffee for a quick espresso"
GUIDE_BODY = (
    f"{HOOK}\n"
    f"📍 {ABRACO_LINE}\n"
    f"📍 {DEVOCION_LINE}\n"
    f"📍 {STARBUCKS_LINE}\n"
    f"📍 {JOE_LINE}\n"
    "Follow for more."
)

SINGLE_URL = "https://example.com/blog/one-venue"
SINGLE_ID = 58
SINGLE_LINE = "1. Abraço, East Village."
SINGLE_BODY = f"Where we went this week.\n{SINGLE_LINE}\nA tiny spot with a cortado we loved."

NEAR = {"shared_evidence", "evidence_not_near_cafe"}


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _mention(
    name: str,
    attributes: dict[str, object] | None = None,
    *,
    evidence: object = None,
    hint: str | None = None,
) -> dict[str, object]:
    entry: dict[str, object] = {
        "cafe_name": name,
        "location_hint": hint,
        "borough": None,
        "address_hint": None,
        "sentiment": "positive",
        "attributes": dict(attributes or {}),
    }
    if evidence is not None:
        entry["evidence"] = evidence
    return entry


def _attr(value: object, evidence: str) -> dict[str, object]:
    return {"value": value, "evidence": evidence}


def _file(*documents: tuple[str, list[dict[str, object]]]) -> dict[str, object]:
    return {
        "vocab_version": VOCAB_VERSION,
        "extractor_version": "agent-test-model-v1",
        "documents": [{"document_url": u, "mentions": m} for u, m in documents],
    }


BODIES = {GUIDE_URL: GUIDE_BODY, SINGLE_URL: SINGLE_BODY}
DOCUMENTS = {GUIDE_URL: (GUIDE_ID, GUIDE_BODY), SINGLE_URL: (SINGLE_ID, SINGLE_BODY)}


def _guide(*mentions: dict[str, object]) -> Any:
    return validate(_file((GUIDE_URL, list(mentions))), BODIES)


def _single(*mentions: dict[str, object]) -> Any:
    return validate(_file((SINGLE_URL, list(mentions))), BODIES)


def _kept(report: Any) -> dict[str, ValidMention]:
    return {m.cafe_name: m for m in report.valid_mentions}


def _reasons(report: Any, index: int) -> list[str]:
    return [e.reason for e in report.errors if e.mention_index == index]


def _all_four_pins() -> list[dict[str, object]]:
    return [
        _mention("Abraço", evidence=ABRACO_LINE, hint="East Village"),
        _mention("Devoción", evidence=DEVOCION_LINE, hint="Williamsburg"),
        _mention("Starbucks", evidence=STARBUCKS_LINE, hint="Midtown"),
        _mention("Joe Coffee", evidence=JOE_LINE),
    ]


# --- Criterion 1: a named venue with evidence but no valid attribute is kept --------


def test_task55_criterion_1_venue_with_no_attributes_is_kept_with_empty_attributes() -> None:
    report = _single(_mention("Abraço", evidence=SINGLE_LINE, hint="East Village"))
    assert report.errors == []
    [kept] = report.valid_mentions
    assert kept.cafe_name == "Abraço"
    assert kept.attributes == {}
    assert kept.evidence == SINGLE_LINE
    assert kept.venue_only is True


def test_task55_criterion_1_every_pin_of_a_guide_post_is_kept_venue_only() -> None:
    """The doc 57 case: four pins, nothing quotable, none dropped."""
    report = _guide(*_all_four_pins())
    assert report.errors == []
    kept = _kept(report)
    assert set(kept) == {"Abraço", "Devoción", "Starbucks", "Joe Coffee"}
    assert all(m.attributes == {} and m.venue_only for m in kept.values())
    assert kept["Devoción"].evidence == DEVOCION_LINE


def test_task55_criterion_1_venue_with_only_rejected_attributes_is_kept_venue_only() -> None:
    report = _guide(
        _mention(
            "Abraço",
            {
                "noise": _attr("silent", "the cortado is perfect"),  # not a noise value
                "wifi": _attr("good", "lightning fast wifi here"),  # not in the body
            },
            evidence=ABRACO_LINE,
            hint="East Village",
        ),
        _mention("Devoción", evidence=DEVOCION_LINE, hint="Williamsburg"),
    )
    assert sorted((e.attribute, e.reason) for e in report.errors if e.mention_index == 0) == [
        ("noise", "invalid_value"),
        ("wifi", "evidence_not_in_body"),
    ]
    abraco = _kept(report)["Abraço"]
    assert abraco.attributes == {}
    assert abraco.venue_only is True
    assert abraco.evidence == ABRACO_LINE


def test_task55_criterion_1_venue_with_a_kept_attribute_is_not_venue_only() -> None:
    report = _guide(
        _mention("Abraço", evidence=ABRACO_LINE, hint="East Village"),
        _mention(
            "Devoción",
            {"wifi": _attr("good", "great wifi throughout")},
            evidence=DEVOCION_LINE,
            hint="Williamsburg",
        ),
    )
    assert report.errors == []
    devocion = _kept(report)["Devoción"]
    assert set(devocion.attributes) == {"wifi"}
    assert devocion.venue_only is False
    assert _kept(report)["Abraço"].venue_only is True


def test_task55_criterion_1_only_conflicting_attributes_still_leave_a_venue_only_mention() -> None:
    report = _single(
        _mention(
            "Abraço",
            {
                "open_late": _attr(True, "A tiny spot with a cortado"),
                "closes": _attr("19:00", "A tiny spot with a cortado"),
            },
            evidence=SINGLE_LINE,
            hint="East Village",
        )
    )
    assert sorted(e.reason for e in report.errors) == ["inconsistent", "inconsistent"]
    [kept] = report.valid_mentions
    assert kept.attributes == {}
    assert kept.venue_only is True


def test_task55_criterion_1_without_top_level_evidence_nothing_changes() -> None:
    """No venue line and no kept attribute: dropped, as before task 55."""
    report = _single(
        _mention("Abraço", {"noise": _attr("silent", "the cortado we loved")}, hint="East Village")
    )
    assert report.valid_mentions == []
    assert _reasons(report, 0) == ["invalid_value"]


def test_task55_spec_valid_mention_evidence_defaults_to_none() -> None:
    m = ValidMention(
        document_url=SINGLE_URL,
        cafe_name="Abraço",
        location_hint=None,
        borough=None,
        address_hint=None,
        sentiment="positive",
        attributes={"wifi": {"value": "good", "evidence": "great wifi here"}},
    )
    assert m.evidence is None
    assert m.venue_only is False


@pytest.mark.parametrize("evidence", [5, ["1. Abraço, East Village."], {"text": "x"}, True])
def test_task55_spec_non_string_top_level_evidence_is_invalid_mention(evidence: object) -> None:
    report = _single(_mention("Abraço", evidence=evidence, hint="East Village"))
    assert report.valid_mentions == []
    assert [(e.mention_index, e.attribute, e.reason) for e in report.errors] == [
        (0, None, "invalid_mention")
    ]


# --- Criterion 1 (guard): the venue line obeys the evidence rules -----------------


def test_task55_criterion_1_venue_line_must_be_verbatim() -> None:
    report = _single(_mention("Abraço", evidence="Abraço in the East Village", hint="East Village"))
    assert report.valid_mentions == []
    assert _reasons(report, 0) == ["evidence_not_in_body"]


def test_task55_criterion_1_venue_line_must_be_whole_words() -> None:
    """``"raço, East Village."`` starts mid-word in ``"Abraço, East Village."``."""
    report = _single(_mention("Abraço", evidence="raço, East Village.", hint="East Village"))
    assert report.valid_mentions == []
    assert "evidence_not_in_body" in _reasons(report, 0)


def test_task55_criterion_1_hook_shared_by_every_pin_keeps_no_venue() -> None:
    """Venue-only is not a back door for hooks: the headline is no pin's own line."""
    pins = [
        _mention("Abraço", evidence=HOOK, hint="East Village"),
        _mention("Devoción", evidence=HOOK, hint="Williamsburg"),
        _mention("Starbucks", evidence=HOOK, hint="Midtown"),
    ]
    report = _guide(*pins)
    assert report.valid_mentions == []
    for index in range(len(pins)):
        reasons = _reasons(report, index)
        assert reasons and set(reasons) <= NEAR, (index, reasons)


def test_task55_criterion_1_hook_as_a_later_pins_venue_line_is_rejected() -> None:
    """The headline belongs to the first pin; it is never Devoción's own line."""
    report = _guide(
        _mention("Abraço", evidence=ABRACO_LINE, hint="East Village"),
        _mention("Devoción", evidence=HOOK, hint="Williamsburg"),
    )
    assert set(_kept(report)) == {"Abraço"}
    assert _reasons(report, 1) == ["evidence_not_near_cafe"]


def test_task55_criterion_1_hook_as_the_first_pins_venue_line_is_rejected() -> None:
    """The nearest-name rule alone gives the headline to the first pin; the venue line
    must also contain the venue's own name, so the hook is never a venue line."""
    report = _guide(
        _mention("Abraço", evidence=HOOK, hint="East Village"),
        _mention("Devoción", evidence=DEVOCION_LINE, hint="Williamsburg"),
    )
    assert set(_kept(report)) == {"Devoción"}
    assert _reasons(report, 0) == ["evidence_not_near_cafe"]


def test_task55_criterion_1_another_venues_line_is_rejected() -> None:
    report = _guide(
        _mention("Abraço", evidence=DEVOCION_LINE, hint="East Village"),
        _mention("Devoción", evidence=DEVOCION_LINE, hint="Williamsburg"),
    )
    assert set(_kept(report)) == {"Devoción"}
    reasons = _reasons(report, 0)
    assert len(reasons) == 1 and reasons[0] in NEAR


def test_task55_criterion_1_another_venues_line_is_rejected_when_not_shared() -> None:
    report = _guide(
        _mention("Abraço", evidence=STARBUCKS_LINE, hint="East Village"),
        _mention("Starbucks", evidence=STARBUCKS_LINE[:9] + " (Midtown)", hint="Midtown"),
    )
    assert "Abraço" not in _kept(report)
    assert _reasons(report, 0) == ["evidence_not_near_cafe"]


def test_task55_criterion_1_venue_the_body_never_names_is_not_kept() -> None:
    report = _single(_mention("Blue Kettle", evidence="A tiny spot with a cortado we loved"))
    assert report.valid_mentions == []
    assert _reasons(report, 0), "a venue-only mention of an unnamed venue must say why it went"


# --- Criterion 2: the load renders it and the stats count it -----------------------


def _rows(report: Any) -> dict[str, Any]:
    rows = build_mention_rows(report, DOCUMENTS, fixture_cafes())
    return {r.raw_name: r for r in rows}


def test_task55_criterion_2_venue_only_row_has_empty_attributes_and_its_line() -> None:
    rows = _rows(_guide(*_all_four_pins()))
    assert set(rows) == {"Abraço", "Devoción", "Starbucks", "Joe Coffee"}
    abraco = rows["Abraço"]
    assert abraco.attributes == {}
    assert abraco.evidence == ABRACO_LINE
    assert abraco.document_id == GUIDE_ID
    assert "negation_nearby" not in abraco.match_reasons


def test_task55_criterion_2_venue_only_row_renders_empty_jsonb_attributes() -> None:
    rows = list(
        _rows(_single(_mention("Abraço", evidence=SINGLE_LINE, hint="East Village"))).values()
    )
    sql = "\n".join(render_mentions_sql(rows))
    squashed = re.sub(r"\s+", " ", sql)
    assert "'{}'::jsonb" in squashed
    assert "'1. Abraço, East Village.'" in squashed
    assert f"update documents set processed_at = now() where id in ({SINGLE_ID});" in squashed


def test_task55_criterion_2_attributed_row_keeps_its_first_attribute_quote() -> None:
    rows = _rows(
        _guide(
            _mention(
                "Devoción",
                {"wifi": _attr("good", "great wifi throughout")},
                evidence=DEVOCION_LINE,
                hint="Williamsburg",
            ),
            _mention("Abraço", evidence=ABRACO_LINE, hint="East Village"),
        )
    )
    assert rows["Devoción"].evidence == "great wifi throughout"
    assert set(rows["Devoción"].attributes) == {"wifi"}


def _prepare(tmp_path: Path, file: dict[str, object]) -> dict[str, Any]:
    documents = [
        {"id": GUIDE_ID, "url": GUIDE_URL, "body": GUIDE_BODY},
        {"id": SINGLE_ID, "url": SINGLE_URL, "body": SINGLE_BODY},
    ]
    paths = {name: tmp_path / f"{name}.json" for name in ("mentions", "documents", "cafes")}
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(json.dumps(documents), encoding="utf-8")
    paths["cafes"].write_text(json.dumps([asdict(c) for c in fixture_cafes()]), encoding="utf-8")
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
    assert isinstance(stats, dict)
    stats["_exit"] = code
    stats["_sql"] = "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    return stats


def test_task55_criterion_2_stats_count_venue_only_mentions(tmp_path: Path) -> None:
    file = _file(
        (
            GUIDE_URL,
            [
                _mention("Abraço", evidence=ABRACO_LINE, hint="East Village"),
                _mention(
                    "Devoción",
                    {"wifi": _attr("good", "great wifi throughout")},
                    evidence=DEVOCION_LINE,
                    hint="Williamsburg",
                ),
                _mention("Starbucks", evidence=STARBUCKS_LINE, hint="Midtown"),
            ],
        ),
        (SINGLE_URL, [_mention("Abraço", evidence=SINGLE_LINE, hint="East Village")]),
    )
    stats = _prepare(tmp_path, file)
    assert stats["_exit"] == prepare.EXIT_OK
    assert stats["venue_only"] == 3
    assert stats["valid"] == 4
    assert stats["dropped"] == 0
    assert stats["rows"] == 4
    assert stats["documents_unprocessed"] == []
    assert stats["documents_processed"] == 2
    assert "'{}'::jsonb" in stats["_sql"]


def test_task55_criterion_2_stats_venue_only_is_zero_without_any(tmp_path: Path) -> None:
    file = _file(
        (
            GUIDE_URL,
            [_mention("Devoción", {"wifi": _attr("good", "great wifi throughout")})],
        )
    )
    stats = _prepare(tmp_path, file)
    assert stats["venue_only"] == 0
    assert stats["valid"] == 1


def test_task55_criterion_2_document_with_only_venue_only_mentions_is_processed(
    tmp_path: Path,
) -> None:
    stats = _prepare(tmp_path, _file((SINGLE_URL, [_mention("Abraço", evidence=SINGLE_LINE)])))
    assert stats["documents_unprocessed"] == []
    assert stats["documents_processed"] == 1
    assert f"where id in ({SINGLE_ID});" in stats["_sql"]


# --- Matching still applies to venue-only mentions ---------------------------------


def test_task55_spec_venue_only_mention_auto_links_to_its_cafe() -> None:
    rows = _rows(_guide(*_all_four_pins()))
    assert rows["Abraço"].cafe_id == ABRACO_ID
    assert rows["Abraço"].needs_review is False
    assert rows["Devoción"].cafe_id == DEVOCION_ID
    assert rows["Devoción"].needs_review is False


def test_task55_spec_ambiguous_venue_only_mention_goes_to_review() -> None:
    rows = _rows(_guide(*_all_four_pins()))
    starbucks = rows["Starbucks"]  # a chain with six Midtown branches
    assert starbucks.needs_review is True
    assert starbucks.cafe_id is None
    assert starbucks.match_candidates
    assert rows["Joe Coffee"].needs_review is True  # no hint: never auto-matched


# --- Criterion 3: the extraction guide documents venue-only mentions --------------


def test_task55_criterion_3_extraction_guide_covers_venue_only_mentions() -> None:
    text = GUIDE.read_text(encoding="utf-8")
    headings = [m.group(1).lower() for m in re.finditer(r"^#{1,6}\s+(.+)$", text, re.M)]
    assert any(re.search(r"venue.only", h) for h in headings), headings
    lower = text.lower()
    assert "venue-only" in lower or "venue only" in lower
    assert '"attributes": {}' in text
    assert '"evidence"' in text
