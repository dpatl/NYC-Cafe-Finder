"""Acceptance tests for task 57: harden venue-only mentions (task 55 review follow-ups).

Choices these tests pin down (the implementer follows them):

- Casing (criterion 1): a venue line must contain the mention's ``cafe_name``
  with the same letter case as the body writes it, i.e. the name is matched
  case-sensitively inside the line ("Kettle has outlets" passes for cafe
  "Kettle"; "my kettle broke so I went out" does not). Accent and punctuation
  folding are unchanged ("Abraco" in the body still names "Abraço"). A failing
  line is ``evidence_not_near_cafe`` with ``attribute`` ``None``, as for any line
  that does not contain the name.
- Weak venue lines (spec item 1, second half): ``build_mention_rows`` sets
  ``needs_review = True`` on the row of a venue-only mention (``attributes ==
  {}``) when either

  a. the line is *little more than the name*: after removing every occurrence of
     the cafe name from the line, fewer than 3 word tokens (``\\w+`` runs) remain
     ("📍 Abraço (East Village)" leaves 2 and is flagged; "Abraço in East
     Village" leaves 3 and is not), or
  b. the sentiment rests on no quote: ``sentiment`` is ``"positive"`` while the
     line contains a negation word (the loader's ``NEGATION_WORDS`` or any word
     ending in ``n't``), e.g. "Never going back to Abraço" stored as positive.

  The mention is still kept and still matched; only ``needs_review`` changes.
- Unprocessed documents (criterion 2): a document where some mention had at
  least one attribute error and every kept mention is venue-only STAYS
  UNPROCESSED: its url is in ``stats.json`` ``documents_unprocessed``, it is not
  counted in ``documents_processed`` and its id is not in the ``update documents
  set processed_at`` statement. (No new stats key.) A document with only
  venue-only mentions and no attribute error is still processed (task 55).
- Invalid share (criterion 3): the ``MAX_INVALID_SHARE`` gate is
  ``(attributes_invalid + venue_line_errors) / (attributes_total +
  venue_lines_checked)``, where a venue-line error is an error with ``attribute``
  ``None`` about a mention's top-level ``evidence`` and ``venue_lines_checked``
  counts those errors plus the kept venue-only mentions. Above the share, prepare
  exits 1 and writes no SQL.
- Guide and CODEBASE (criterion 4): the guide's "a hook ... is never a venue
  line" sentence says "unless it names the venue"; ``factory/CODEBASE.md`` notes
  that support counts per cafe must filter ``attributes <> '{}'``.

Bodies and lines are invented; cafes are the fixtures of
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
from pipeline.extract.load import build_mention_rows
from pipeline.extract.mentions import validate
from pipeline.extract.vocab import VOCAB_VERSION
from tests.mention_load_support import ABRACO_ID, fixture_cafes

ROOT = Path(__file__).resolve().parent.parent
GUIDE = ROOT / "docs" / "extraction_guide.md"
CODEBASE = ROOT / "factory" / "CODEBASE.md"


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
    evidence: str | None = None,
    hint: str | None = None,
    sentiment: str = "positive",
) -> dict[str, object]:
    entry: dict[str, object] = {
        "cafe_name": name,
        "location_hint": hint,
        "borough": None,
        "address_hint": None,
        "sentiment": sentiment,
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


def _validate(body: str, *mentions: dict[str, object], url: str = "https://example.com/a") -> Any:
    return validate(_file((url, list(mentions))), {url: body})


def _reasons(report: Any, index: int) -> list[str]:
    return [e.reason for e in report.errors if e.mention_index == index]


# --- Criterion 1: lower-case common-word matches are not venue lines ---------------

KETTLE_BROKE = "my kettle broke so I went out"


def test_task57_criterion_1_lowercase_common_word_is_not_a_venue_line() -> None:
    report = _validate(KETTLE_BROKE, _mention("Kettle", evidence=KETTLE_BROKE))
    assert report.valid_mentions == []
    assert [(e.mention_index, e.attribute, e.reason) for e in report.errors] == [
        (0, None, "evidence_not_near_cafe")
    ]


def test_task57_criterion_1_bare_lowercase_word_is_not_a_venue_line() -> None:
    report = _validate(KETTLE_BROKE, _mention("Kettle", evidence="kettle"))
    assert report.valid_mentions == []
    assert _reasons(report, 0) == ["evidence_not_near_cafe"]


def test_task57_criterion_1_name_in_the_bodys_casing_is_a_venue_line() -> None:
    report = _validate("Kettle has outlets", _mention("Kettle", evidence="Kettle has outlets"))
    assert report.errors == []
    [kept] = report.valid_mentions
    assert kept.venue_only is True
    assert kept.evidence == "Kettle has outlets"


def test_task57_criterion_1_lowercase_line_rejected_even_when_body_also_has_the_name() -> None:
    """The body names Kettle properly elsewhere; the lower-case line is still not its line."""
    body = "My kettle broke so I went out. Kettle has outlets by every seat."
    rejected = _validate(body, _mention("Kettle", evidence="My kettle broke so I went out"))
    assert rejected.valid_mentions == []
    assert _reasons(rejected, 0) == ["evidence_not_near_cafe"]
    accepted = _validate(body, _mention("Kettle", evidence="Kettle has outlets by every seat"))
    assert accepted.errors == []
    assert [m.cafe_name for m in accepted.valid_mentions] == ["Kettle"]


def test_task57_criterion_1_lowercase_multiword_name_is_not_a_venue_line() -> None:
    body = "had a cup of joe coffee is my fuel"
    report = _validate(body, _mention("Joe Coffee", evidence=body))
    assert report.valid_mentions == []
    assert _reasons(report, 0) == ["evidence_not_near_cafe"]


def test_task57_criterion_1_accent_folding_still_names_the_venue() -> None:
    """Case is now strict; accents are still folded as before."""
    line = "Abraco (East Village) the cortado is perfect"
    report = _validate(line, _mention("Abraço", evidence=line, hint="East Village"))
    assert report.errors == []
    assert [m.cafe_name for m in report.valid_mentions] == ["Abraço"]


# --- Spec item 1b: weak venue lines go to review ------------------------------------


def _row(body: str, line: str, *, sentiment: str = "positive") -> Any:
    url = "https://example.com/weak"
    report = _validate(
        body, _mention("Abraço", evidence=line, hint="East Village", sentiment=sentiment), url=url
    )
    assert report.errors == [], report.errors
    [row] = build_mention_rows(report, {url: (900, body)}, fixture_cafes())
    assert row.attributes == {}
    assert row.evidence == line
    return row


@pytest.mark.parametrize(
    "line",
    [
        "Abraço",  # 0 words besides the name
        "📍 Abraço",  # 0
        "📍 Abraço (East Village)",  # 2
        "Abraço East Village",  # 2
    ],
)
def test_task57_spec_venue_line_little_more_than_the_name_needs_review(line: str) -> None:
    """Fewer than 3 word tokens left after removing the name: kept, matched, reviewed."""
    body = f"Our picks this week.\n{line}\nFollow for more."
    row = _row(body, line)
    assert row.needs_review is True
    assert row.cafe_id == ABRACO_ID or row.match_candidates, "still matched like any mention"


@pytest.mark.parametrize(
    "line",
    [
        "Abraço in East Village",  # exactly 3 words besides the name
        "Abraço (East Village) the cortado is perfect",
    ],
)
def test_task57_spec_venue_line_with_three_or_more_other_words_is_not_flagged(line: str) -> None:
    body = f"Our picks this week.\n{line}\nFollow for more."
    row = _row(body, line)
    assert row.needs_review is False
    assert row.cafe_id == ABRACO_ID


def test_task57_spec_positive_sentiment_on_a_negated_line_needs_review() -> None:
    """ "Never going back to Abraço" kept as positive: the sentiment rests on no quote."""
    body = "Never going back to Abraço, worst coffee."
    row = _row(body, "Never going back to Abraço", sentiment="positive")
    assert row.needs_review is True


def test_task57_spec_negative_sentiment_on_a_negated_line_is_not_flagged() -> None:
    body = "Never going back to Abraço, worst coffee."
    row = _row(body, "Never going back to Abraço", sentiment="negative")
    assert row.needs_review is False
    assert row.cafe_id == ABRACO_ID


# --- Criteria 2 and 3: prepare -------------------------------------------------------

VENUE_URL = "https://example.com/blog/venue-only"
VENUE_ID = 71
VENUE_LINE = "Abraço (East Village) the cortado is perfect"
VENUE_BODY = f"Where we went this week.\n{VENUE_LINE}\nFollow for more."

FULL_URL = "https://example.com/blog/devocion"
FULL_ID = 72
FULL_BODY = (
    "Devoción has great wifi throughout. Plenty of outlets along the wall. "
    "Ample seating near the skylight. It stays quiet in the mornings. "
    "Prices are $$ but fair."
)
FULL_ATTRIBUTES: dict[str, object] = {
    "wifi": _attr("good", "great wifi throughout"),
    "outlets": _attr("many", "Plenty of outlets along the wall"),
    "seating": _attr("ample", "Ample seating near the skylight"),
    "noise": _attr("quiet", "It stays quiet in the mornings"),
    "price": _attr("$$", "Prices are $$ but fair"),
}

LIST_URL = "https://example.com/blog/list"
LIST_ID = 73
LIST_BODY = f"Our list.\n📍 {VENUE_LINE}\nFollow for more."

DOCUMENTS = [
    {"id": VENUE_ID, "url": VENUE_URL, "body": VENUE_BODY},
    {"id": FULL_ID, "url": FULL_URL, "body": FULL_BODY},
    {"id": LIST_ID, "url": LIST_URL, "body": LIST_BODY},
]


def _prepare(tmp_path: Path, file: dict[str, object]) -> dict[str, Any]:
    paths = {name: tmp_path / f"{name}.json" for name in ("mentions", "documents", "cafes")}
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(json.dumps(DOCUMENTS), encoding="utf-8")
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


def _processed_ids(sql: str) -> set[int]:
    found = re.findall(r"update documents set processed_at = now\(\) where id in \(([^)]*)\)", sql)
    return {int(x) for group in found for x in group.split(",") if x.strip()}


def test_task57_criterion_2_attribute_errors_plus_venue_only_rows_stay_unprocessed(
    tmp_path: Path,
) -> None:
    file = _file(
        (
            VENUE_URL,
            [
                _mention(
                    "Abraço",
                    {"wifi": _attr("good", "lightning fast wifi here")},  # not in the body
                    evidence=VENUE_LINE,
                    hint="East Village",
                )
            ],
        ),
        (FULL_URL, [_mention("Devoción", FULL_ATTRIBUTES, hint="Williamsburg")]),
    )
    stats = _prepare(tmp_path, file)
    assert stats["_exit"] == prepare.EXIT_OK, stats
    assert stats["venue_only"] == 1
    assert stats["documents_unprocessed"] == [VENUE_URL]
    assert stats["documents_processed"] == 1
    assert _processed_ids(stats["_sql"]) == {FULL_ID}


def test_task57_criterion_2_venue_only_document_without_attribute_errors_is_processed(
    tmp_path: Path,
) -> None:
    """Task 55 behaviour is kept when no attribute failed."""
    file = _file(
        (VENUE_URL, [_mention("Abraço", evidence=VENUE_LINE, hint="East Village")]),
        (FULL_URL, [_mention("Devoción", FULL_ATTRIBUTES, hint="Williamsburg")]),
    )
    stats = _prepare(tmp_path, file)
    assert stats["_exit"] == prepare.EXIT_OK
    assert stats["documents_unprocessed"] == []
    assert stats["documents_processed"] == 2
    assert _processed_ids(stats["_sql"]) == {VENUE_ID, FULL_ID}


def test_task57_criterion_2_document_with_a_kept_attribute_is_processed(tmp_path: Path) -> None:
    """One mention lost its attributes, a sibling kept one: the document was read well."""
    file = _file(
        (
            FULL_URL,
            [
                _mention("Devoción", FULL_ATTRIBUTES, hint="Williamsburg"),
                _mention(
                    "Devoción",
                    {"noise": _attr("silent", "It stays quiet in the mornings")},
                    evidence="Devoción has great wifi throughout",
                    hint="Brooklyn",
                ),
            ],
        ),
    )
    stats = _prepare(tmp_path, file)
    assert stats["_exit"] == prepare.EXIT_OK, stats
    assert stats["documents_unprocessed"] == []
    assert _processed_ids(stats["_sql"]) == {FULL_ID}


def _rejected_lines() -> list[dict[str, object]]:
    """Four venue lines not in the list body: four venue-line errors, no attribute."""
    return [
        _mention("Devoción", evidence="Devoción huge skylight", hint="Williamsburg"),
        _mention("Starbucks", evidence="Starbucks always a seat", hint="Midtown"),
        _mention("Joe Coffee", evidence="Joe Coffee quick espresso"),
        _mention("Kettle", evidence="Kettle has outlets"),
    ]


def test_task57_criterion_3_mostly_rejected_venue_lines_fail_the_file(tmp_path: Path) -> None:
    """No attributes at all: 4 of 5 venue lines rejected must not pass as 0% invalid."""
    file = _file((LIST_URL, [_mention("Abraço", evidence=VENUE_LINE, hint="East Village")]))
    docs = file["documents"]
    assert isinstance(docs, list)
    docs[0]["mentions"].extend(_rejected_lines())
    stats = _prepare(tmp_path, file)
    assert stats["errors_by_reason"] == {"evidence_not_in_body": 4}
    assert stats["_exit"] == prepare.EXIT_REJECTED
    assert stats["_sql"] == ""


def test_task57_criterion_3_rejected_venue_lines_count_with_attribute_errors(
    tmp_path: Path,
) -> None:
    """5 valid attributes, 0 attribute errors, 3 rejected venue lines: 3/8 > 20%."""
    file = _file(
        (FULL_URL, [_mention("Devoción", FULL_ATTRIBUTES, hint="Williamsburg")]),
        (LIST_URL, _rejected_lines()[1:]),
    )
    stats = _prepare(tmp_path, file)
    assert stats["attributes_invalid"] == 0
    assert stats["_exit"] == prepare.EXIT_REJECTED
    assert stats["_sql"] == ""


def test_task57_criterion_3_one_rejected_venue_line_stays_below_the_share(
    tmp_path: Path,
) -> None:
    file = _file(
        (FULL_URL, [_mention("Devoción", FULL_ATTRIBUTES, hint="Williamsburg")]),
        (
            LIST_URL,
            [
                _mention("Abraço", evidence=VENUE_LINE, hint="East Village"),
                _rejected_lines()[3],
            ],
        ),
    )
    stats = _prepare(tmp_path, file)
    assert stats["_exit"] == prepare.EXIT_OK, stats
    assert stats["_sql"] != ""


def test_task57_criterion_3_all_venue_only_file_without_errors_still_passes(
    tmp_path: Path,
) -> None:
    file = _file((LIST_URL, [_mention("Abraço", evidence=VENUE_LINE, hint="East Village")]))
    stats = _prepare(tmp_path, file)
    assert stats["_exit"] == prepare.EXIT_OK
    assert _processed_ids(stats["_sql"]) == {LIST_ID}


# --- Criterion 4: guide and CODEBASE notes -------------------------------------------


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def test_task57_criterion_4_guide_says_a_hook_is_never_a_venue_line_unless_it_names_it() -> None:
    text = _flat(GUIDE.read_text(encoding="utf-8"))
    sentences = [s for s in re.split(r"(?<=[.!?])\s+", text) if "never a venue line" in s]
    assert sentences, "the guide must still say when a hook is never a venue line"
    for sentence in sentences:
        assert "unless it names the venue" in sentence, sentence


def test_task57_criterion_4_guide_says_the_name_must_match_the_bodys_casing() -> None:
    section = GUIDE.read_text(encoding="utf-8").split("## Venue-only mentions", 1)[1]
    section = _flat(section.split("\n## ", 1)[0]).lower()
    assert "case" in section
    assert "needs_review" in section or "review" in section


def test_task57_criterion_4_codebase_notes_support_counts_filter_empty_attributes() -> None:
    paragraphs = re.split(r"\n\s*\n", CODEBASE.read_text(encoding="utf-8"))
    hits = [_flat(p) for p in paragraphs if "attributes <> '{}'" in _flat(p)]
    assert hits, "CODEBASE.md must give the filter attributes <> '{}'"
    assert any("support" in p.lower() and "venue-only" in p.lower() for p in hits), hits
