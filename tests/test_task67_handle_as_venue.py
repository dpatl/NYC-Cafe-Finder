"""Acceptance tests for task 67: a cafe handle or hashtag may name the venue.

Task 64 keeps an Instagram ``@handle`` or ``#hashtag`` in the body when it is a cafe's
(``pipeline.harvest.privacy.handle_is_cafe``: ``@``/``#``, dots and underscores
dropped, camelCase split, a trailing ``nyc`` allowed, the result equal to the whole
of a cafe name of two or more words, spaced or joined). Six Instagram docs (176,
177, 183, 185, 187, 188) name their venue only that way, and the v2 guide forbids
an account name or hashtag as ``cafe_name``, so they gave no mention.

Choices these tests pin down (the implementer follows them):

- Validator (criterion 1). ``pipeline.extract.mentions.validate(file, bodies)``
  keeps a mention whose ``cafe_name`` is the cafe's real name ("Partners Coffee")
  when its line (venue-only ``evidence``) holds a ``@handle`` or ``#hashtag`` that
  normalises, under task 64's handle normalisation, to the whole of that
  ``cafe_name``, and ``cafe_name`` has two or more words. The handle counts as an
  occurrence of the name everywhere the venue-line rules look for one, including
  the nearest-name rule of a post that names several venues. The line is still
  quoted verbatim (``evidence_not_in_body`` otherwise).
- Rejected, as a venue-line error (``attribute`` ``None``) and the mention dropped:
  an unrelated handle, a partial handle (``@partners``), a handle with the name
  embedded in other words (``@ilovepartnerscoffeeyay``), a scrubbed ``@[user]``, a
  bare word with no ``@``/``#`` ("partnerscoffee"), and a handle that only starts
  or contains a one-word cafe's name (``@simpler``, ``@simplcoffeeshop`` for
  "SIMPL"). Task 70 (owner decision 2026-12-02) lifted the two-word condition: a
  one-word cafe is named by an exact handle (``@simpl`` names "SIMPL").
- Load (spec). ``pipeline.extract.load.build_mention_rows`` writes the handle form,
  exactly as the line spells it, to ``match_reasons["name_from_handle"]`` (e.g.
  ``"@partnerscoffee"``, ``"#conwellcoffeehall"``) on a venue-only row whose line
  names the cafe only by it. The row's ``raw_name``, ``mention_key`` and match all
  come from ``cafe_name``; ``evidence`` is the verbatim line with the handle. A
  line that names the cafe in words carries no ``name_from_handle``. The handle is
  the name for the weak-line check too: "@partnerscoffee in Williamsburg" is little
  more than the name (``weak_venue_line`` ``name_only``).
- Re-match. ``pipeline.extract.rematch.rematch`` keeps a stored
  ``name_from_handle`` entry, like ``negation_nearby`` and ``weak_venue_line``: it
  comes from the body, not the match. It does not force ``needs_review``.
- Guide. ``docs/extraction_guide.md`` describes the exception (mentions
  ``name_from_handle`` and the two-or-more-words condition, with an example handle)
  and still says never to use a creator handle, account name or hashtag as a name.
- Partial-placeholder check (doc 222). The regex used to check bodies for a
  placeholder glued to the rest of a handle ("@[user].nyc", "@cafe.[name]") also
  matched a whole placeholder after a sentence stop ("lounge.[name] is a
  sweetheart", doc 222, a Google Maps review). It lived only in a test and in the
  task 64 verification. It becomes the public ``PARTIAL_PLACEHOLDER`` in
  ``pipeline.harvest.privacy`` (a ``str`` or compiled pattern, Python ``re`` and
  Postgres ARE compatible), and ``factory/CODEBASE.md`` documents the SQL check with
  that pattern text verbatim. After a ``.`` a placeholder is partial only inside an
  ``@`` handle; after ``_`` (never a sentence stop) it always is.

Bodies, handles and lines are invented; the cafe names are the ones the six docs
tag. No network: sockets are blocked.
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
from pipeline.extract.mentions import ValidationReport, validate
from pipeline.extract.rematch import read_stored, rematch
from pipeline.extract.vocab import VOCAB_VERSION
from pipeline.harvest import privacy
from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.mention_match import build_index
from tests.mention_load_support import (
    ABRACO_ID,
    DEVOCION_ID,
    area_centroid,
    cafe,
    fixture_cafes,
    offset,
)

ROOT = Path(__file__).resolve().parent.parent
GUIDE = ROOT / "docs" / "extraction_guide.md"
CODEBASE = ROOT / "factory" / "CODEBASE.md"

URL = "https://www.instagram.com/reel/DInvented67a/"
DOC_ID = 6701
LIST_URL = "https://www.instagram.com/reel/DInvented67b/"
LIST_ID = 6702

PARTNERS_ID = 6711
CONWELL_ID = 6712
RHYTHM_ID = 6713
FELLINI_ID = 6714
CULTURE_ID = 6715
SIMPL_ID = 6716


def _cafes() -> list[ExistingCafe]:
    wburg = area_centroid("Williamsburg")
    midtown = area_centroid("Midtown")
    wv = area_centroid("West Village")
    return [
        *fixture_cafes(),
        cafe(PARTNERS_ID, "Partners Coffee", offset(wburg, 300.0, 200.0), "125 N 6th St"),
        cafe(CONWELL_ID, "Conwell Coffee Hall", offset(midtown, -900.0), "1 Pershing Sq"),
        cafe(RHYTHM_ID, "Rhythm Zero", offset(wburg, -600.0, 400.0), "1 Grand St"),
        cafe(FELLINI_ID, "Fellini Coffee", offset(wv, 200.0), "1 Bank St"),
        cafe(CULTURE_ID, "Culture Espresso", offset(midtown, 300.0), "72 W 38th St"),
        cafe(SIMPL_ID, "SIMPL", offset(midtown, 600.0), "2 W 40th St"),
    ]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _mention(
    name: str,
    evidence: str,
    *,
    hint: str | None = None,
    sentiment: str = "positive",
    attributes: dict[str, object] | None = None,
) -> dict[str, object]:
    return {
        "cafe_name": name,
        "location_hint": hint,
        "borough": None,
        "address_hint": None,
        "sentiment": sentiment,
        "attributes": dict(attributes or {}),
        "evidence": evidence,
    }


def _file(*documents: tuple[str, list[dict[str, object]]]) -> dict[str, object]:
    return {
        "vocab_version": VOCAB_VERSION,
        "extractor_version": "agent-test-model-v1",
        "documents": [{"document_url": u, "mentions": m} for u, m in documents],
    }


def _validate(body: str, *mentions: dict[str, object], url: str = URL) -> ValidationReport:
    return validate(_file((url, list(mentions))), {url: body})


def _kept_names(report: ValidationReport) -> list[str]:
    return [m.cafe_name for m in report.valid_mentions]


def _venue_errors(report: ValidationReport, index: int = 0) -> list[str]:
    return [e.reason for e in report.errors if e.mention_index == index and e.is_venue_line_error]


def _caption(line: str) -> str:
    return f"Sunday reset ☕️\n{line}\nSave this for your next coffee run #nyccoffee"


# --- Criterion 1: the validator accepts a kept cafe handle for its cafe_name -------

ACCEPTED = [
    pytest.param(
        "Partners Coffee",
        "Grabbed a cortado at @partnerscoffee before work",
        id="partnerscoffee",
    ),
    pytest.param(
        "Conwell Coffee Hall",
        "The big windows at #conwellcoffeehall are perfect for reading",
        id="conwellcoffeehall-hashtag",
    ),
    pytest.param(
        "Rhythm Zero",
        "Lazy morning at @rhythmzeronyc with a pistachio latte",
        id="rhythmzeronyc-trailing-nyc",
    ),
    pytest.param(
        "Fellini Coffee",
        "Tiny spot, big flavour: @fellinicoffee never misses",
        id="fellinicoffee",
    ),
    pytest.param(
        "Culture Espresso",
        "The cookie at @cultureespresso is worth the line",
        id="cultureespresso",
    ),
    pytest.param(
        "Partners Coffee",
        "Grabbed a cortado at @partners.coffee before work",
        id="dotted-handle",
    ),
    pytest.param(
        "Partners Coffee",
        "Grabbed a cortado at @PartnersCoffee before work",
        id="camel-case-handle",
    ),
    pytest.param(
        "Partners Coffee",
        "Ended the day with a cortado at @partnerscoffee.",
        id="handle-before-full-stop",
    ),
    # Task 70 (owner decision 2026-12-02): an exact handle names a one-word cafe.
    pytest.param("SIMPL", "Matcha break at @simpl this afternoon", id="one-word-cafe-task70"),
    pytest.param(
        "simpl",
        "Matcha break at @simpl this afternoon",
        id="one-word-cafe-lower-case-name-task70",
    ),
]


@pytest.mark.parametrize(("name", "line"), ACCEPTED)
def test_task67_criterion_1_validator_accepts_a_handle_that_normalises_to_cafe_name(
    name: str, line: str
) -> None:
    report = _validate(_caption(line), _mention(name, line))
    assert _kept_names(report) == [name], report.errors
    kept = report.valid_mentions[0]
    assert kept.venue_only
    assert kept.evidence == line


def test_task67_criterion_1_partnerscoffee_is_accepted_for_partners_coffee() -> None:
    line = "Grabbed a cortado at @partnerscoffee before work"
    report = _validate(_caption(line), _mention("Partners Coffee", line))
    assert report.errors == []
    assert _kept_names(report) == ["Partners Coffee"]


REJECTED = [
    pytest.param("Partners Coffee", "Coffee date with @janeroe before work", id="unrelated-handle"),
    pytest.param("Partners Coffee", "Grabbed a cortado at @partners today", id="partial-handle"),
    pytest.param(
        "Partners Coffee",
        "Grabbed a cortado, tagged @ilovepartnerscoffeeyay",
        id="name-embedded-in-other-words",
    ),
    pytest.param(
        "Partners Coffee", "Grabbed a cortado at @[user] before work", id="scrubbed-placeholder"
    ),
    pytest.param(
        "Partners Coffee",
        "Grabbed a cortado at partnerscoffee before work",
        id="bare-word-without-at-or-hash",
    ),
    # Task 70: an exact handle now names a one-word cafe (see ACCEPTED); a handle
    # that only starts with or contains the name still does not.
    pytest.param("SIMPL", "Matcha break at @simpler this afternoon", id="one-word-cafe"),
    pytest.param(
        "simpl",
        "Matcha break at @simplcoffeeshop this afternoon",
        id="one-word-cafe-lower-case-name",
    ),
    pytest.param("SIMPL", "Matcha break at #simpler this afternoon", id="one-word-cafe-hashtag"),
    # Task 70 review round 2: a one-word cafe is named only by an @handle, never by a
    # #hashtag (hashtags are topics: "#toast", "#drip").
    pytest.param(
        "SIMPL", "Matcha break at #simpl this afternoon", id="one-word-cafe-hashtag-task70"
    ),
]


@pytest.mark.parametrize(("name", "line"), REJECTED)
def test_task67_criterion_1_validator_rejects_a_handle_that_does_not_name_the_cafe(
    name: str, line: str
) -> None:
    report = _validate(_caption(line), _mention(name, line))
    assert _kept_names(report) == []
    assert _venue_errors(report) == ["evidence_not_near_cafe"], report.errors


def test_task67_criterion_1_unrelated_handle_is_rejected_for_partners_coffee() -> None:
    line = "Coffee date with @janeroe before work"
    report = _validate(_caption(line), _mention("Partners Coffee", line))
    assert report.valid_mentions == []
    assert [e.reason for e in report.errors] == ["evidence_not_near_cafe"]
    assert report.errors[0].attribute is None


def test_task67_criterion_1_handle_line_must_still_be_verbatim() -> None:
    body = _caption("Grabbed a cortado at @partnerscoffee before work")
    line = "Grabbed a cortado at @partnerscoffee after work"
    report = _validate(body, _mention("Partners Coffee", line))
    assert _kept_names(report) == []
    assert _venue_errors(report) == ["evidence_not_in_body"]


def test_task67_criterion_1_a_line_without_the_handle_is_not_that_venues_line() -> None:
    body = _caption("Grabbed a cortado at @partnerscoffee before work")
    line = "Sunday reset ☕️"
    report = _validate(body, _mention("Partners Coffee", line))
    assert _kept_names(report) == []
    assert _venue_errors(report) == ["evidence_not_near_cafe"]


MULTI_BODY = (
    "3 cafes for a slow weekend\n"
    "📍 Abraço (East Village) the cortado is perfect\n"
    "📍 Devoción (Williamsburg) huge skylight\n"
    "📍 @partnerscoffee (Williamsburg) good banana bread\n"
    "Follow for more."
)


def test_task67_criterion_1_handle_counts_as_the_name_for_the_nearest_name_rule() -> None:
    report = _validate(
        MULTI_BODY,
        _mention("Abraço", "Abraço (East Village) the cortado is perfect"),
        _mention("Devoción", "Devoción (Williamsburg) huge skylight"),
        _mention("Partners Coffee", "@partnerscoffee (Williamsburg) good banana bread"),
    )
    assert report.errors == []
    assert sorted(_kept_names(report)) == ["Abraço", "Devoción", "Partners Coffee"]


def test_task67_criterion_1_handle_does_not_claim_another_venues_line() -> None:
    report = _validate(
        MULTI_BODY,
        _mention("Abraço", "Abraço (East Village) the cortado is perfect"),
        _mention("Devoción", "Devoción (Williamsburg) huge skylight"),
        _mention("Partners Coffee", "Devoción (Williamsburg) huge skylight"),
    )
    assert sorted(_kept_names(report)) == ["Abraço", "Devoción"]
    assert _venue_errors(report, 2) in (["shared_evidence"], ["evidence_not_near_cafe"])


def test_task67_criterion_1_handle_for_one_venue_does_not_name_a_different_cafe() -> None:
    line = "Grabbed a cortado at @partnerscoffee before work"
    report = _validate(_caption(line), _mention("Fellini Coffee", line))
    assert _kept_names(report) == []
    assert _venue_errors(report) == ["evidence_not_near_cafe"]


# --- Spec: the load records the handle form and matches on cafe_name ---------------


def _rows(report: ValidationReport, body: str, url: str = URL, doc_id: int = DOC_ID) -> Any:
    return build_mention_rows(report, {url: (doc_id, body)}, _cafes())


@pytest.mark.parametrize(
    ("name", "line", "handle", "cafe_id"),
    [
        (
            "Partners Coffee",
            "Grabbed a cortado at @partnerscoffee before work",
            "@partnerscoffee",
            PARTNERS_ID,
        ),
        (
            "Conwell Coffee Hall",
            "The big windows at #conwellcoffeehall are perfect for reading",
            "#conwellcoffeehall",
            CONWELL_ID,
        ),
        (
            "Rhythm Zero",
            "Lazy morning at @rhythmzeronyc with a pistachio latte",
            "@rhythmzeronyc",
            RHYTHM_ID,
        ),
    ],
)
def test_task67_spec_row_records_the_handle_form_in_match_reasons(
    name: str, line: str, handle: str, cafe_id: int
) -> None:
    body = _caption(line)
    report = _validate(body, _mention(name, line))
    rows = _rows(report, body)
    assert len(rows) == 1
    row = rows[0]
    assert row.match_reasons.get("name_from_handle") == handle
    assert row.raw_name == name
    assert row.evidence == line
    assert row.attributes == {}
    assert row.cafe_id == cafe_id


def test_task67_spec_matching_uses_cafe_name_not_the_handle() -> None:
    line = "Grabbed a cortado at @partnerscoffee before work"
    body = _caption(line)
    report = _validate(body, _mention("Partners Coffee", line, hint="Williamsburg"))
    (row,) = _rows(report, body)
    assert row.raw_name == "Partners Coffee"
    assert row.mention_key == "partners coffee|williamsburg"
    assert row.cafe_id == PARTNERS_ID
    assert row.needs_review is False


def test_task67_spec_handle_form_is_kept_as_written() -> None:
    line = "Grabbed a cortado at @PartnersCoffee before work"
    body = _caption(line)
    (row,) = _rows(_validate(body, _mention("Partners Coffee", line)), body)
    assert row.match_reasons.get("name_from_handle") == "@PartnersCoffee"


def test_task67_spec_a_line_naming_the_cafe_in_words_has_no_handle_reason() -> None:
    line = "Partners Coffee in Williamsburg has the best banana bread"
    body = _caption(line)
    (row,) = _rows(_validate(body, _mention("Partners Coffee", line)), body)
    assert "name_from_handle" not in row.match_reasons
    assert row.cafe_id == PARTNERS_ID


def test_task67_spec_handle_is_the_name_for_the_weak_line_check() -> None:
    line = "@partnerscoffee in Williamsburg"
    body = _caption(line)
    (row,) = _rows(_validate(body, _mention("Partners Coffee", line)), body)
    assert row.match_reasons.get("weak_venue_line") == ["name_only"]
    assert row.needs_review is True


def test_task67_spec_rematch_keeps_the_handle_form() -> None:
    stored = read_stored(
        [
            {
                "id": 1,
                "raw_name": "Partners Coffee",
                "location_hint": "Williamsburg",
                "cafe_id": PARTNERS_ID,
                "needs_review": False,
                "match_score": 100.0,
                "match_reasons": {
                    "rule": "stale_rule",
                    "hint": {"borough": None, "address_hint": None},
                    "name_from_handle": "@partnerscoffee",
                },
                "match_candidates": [],
            }
        ]
    )
    fields = rematch(stored[0], build_index(_cafes()))
    assert fields.match_reasons.get("name_from_handle") == "@partnerscoffee"
    assert fields.cafe_id == PARTNERS_ID
    assert fields.needs_review is False


def _prepare(tmp_path: Path, file: dict[str, object], body: str) -> dict[str, Any]:
    paths = {name: tmp_path / f"{name}.json" for name in ("mentions", "documents", "cafes")}
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(
        json.dumps([{"id": DOC_ID, "url": URL, "body": body}]), encoding="utf-8"
    )
    paths["cafes"].write_text(json.dumps([asdict(c) for c in _cafes()]), encoding="utf-8")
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


def test_task67_criterion_2_prepare_writes_a_handle_named_venue(tmp_path: Path) -> None:
    line = "Grabbed a cortado at @partnerscoffee before work"
    body = _caption(line)
    mention = _mention("Partners Coffee", line, hint="Williamsburg")
    stats = _prepare(tmp_path, _file((URL, [mention])), body)
    assert stats["_exit"] == 0
    assert stats["valid"] == 1
    assert stats["venue_only"] == 1
    assert stats["venue_line_errors"] == 0
    assert stats["auto_matched"] == 1
    assert "@partnerscoffee" in stats["_sql"]
    assert '"name_from_handle"' in stats["_sql"]
    assert f"({DOC_ID}, {PARTNERS_ID}, 'Partners Coffee'" in stats["_sql"]


# --- Spec: the guide describes the exception and keeps the prohibition -------------


def _guide() -> str:
    return re.sub(r"\s+", " ", GUIDE.read_text(encoding="utf-8"))


def test_task67_spec_guide_describes_the_handle_exception() -> None:
    text = _guide()
    assert "name_from_handle" in text
    # Task 70 dropped the "two or more words" condition; the rule now names
    # one-word cafes too (tests/test_task70_any_cafe_handle.py checks it).
    assert "@partnerscoffee" in text
    assert "Partners Coffee" in text


def test_task67_spec_guide_keeps_the_prohibition_otherwise() -> None:
    # The guide's "Use the real cafe name" list must keep the prohibition on using a
    # creator handle, account name or hashtag as ``cafe_name``. Task 70 round 2: the
    # guide no longer carries a note saying a test needs this; the check lives here,
    # and accepts the prohibition in either of its two wordings.
    text = _guide()
    assert re.search(
        r"Never use a creator handle, account name or hashtag as a name"
        r"|`cafe_name` is always the cafe's real name, never the handle",
        text,
    )
    assert not re.search(r"\(A test requires", text)
    assert "#nyccafes" in text
    assert re.search(r"one-word", text, re.IGNORECASE)


# --- Spec: the partial-placeholder check (doc 222) ----------------------------------


def _partial() -> re.Pattern[str]:
    pattern = getattr(privacy, "PARTIAL_PLACEHOLDER", None)
    assert pattern is not None, "pipeline.harvest.privacy.PARTIAL_PLACEHOLDER is missing"
    compiled = re.compile(pattern)
    assert isinstance(compiled, re.Pattern)
    return compiled


@pytest.mark.parametrize(
    "text",
    [
        "follow @[user].nyc for more",
        "tagged @[user]_cafe here",
        "tagged @cafe.[user] here",
        "tagged @x.[name] here",
        "tagged joe_[name] here",
        "tagged [name]_coffee here",
    ],
)
def test_task67_spec_partial_placeholder_pattern_finds_glued_placeholders(text: str) -> None:
    assert _partial().search(text), text


@pytest.mark.parametrize(
    "text",
    [
        "Worked a few hours at the bank lounge.[name] is such a sweetheart",
        "Loved it.[user] said the same",
        "Great latte.[name] was so kind!",
        "[name] is lovely and so is @[user]",
        "Thanks @[user]. See you soon",
        "Thanks @[user] for the tip",
    ],
)
def test_task67_spec_partial_placeholder_pattern_ignores_a_whole_placeholder(text: str) -> None:
    assert not _partial().search(text), text


def test_task67_spec_codebase_documents_the_partial_placeholder_query() -> None:
    pattern = _partial().pattern
    text = CODEBASE.read_text(encoding="utf-8")
    assert pattern in text, "CODEBASE.md must document the SQL check with the same pattern"
    assert re.search(r"partial[- ]placeholder", text, re.IGNORECASE)


# --- Guard: unchanged venue-only behaviour around handles ---------------------------


def test_task67_guard_named_venue_lines_still_pass() -> None:
    report = _validate(
        MULTI_BODY,
        _mention("Abraço", "Abraço (East Village) the cortado is perfect"),
        _mention("Devoción", "Devoción (Williamsburg) huge skylight"),
    )
    assert report.errors == []
    rows = _rows(report, MULTI_BODY)
    assert {r.cafe_id for r in rows} == {ABRACO_ID, DEVOCION_ID}
    assert all("name_from_handle" not in r.match_reasons for r in rows)


def test_task67_guard_lower_case_common_word_still_rejected() -> None:
    line = "my kettle broke so I went out"
    report = _validate(_caption(line), _mention("Kettle", line))
    assert _kept_names(report) == []
