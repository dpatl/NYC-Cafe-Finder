"""Task 67 review round 2: failing tests for the reviewer's five findings.

Choices these tests pin down (the implementer follows them):

1. Cafes-list gate (privacy). Hashtags are never scrubbed, so a person's name can
   reach a body as ``#janedoe``. A handle or hashtag names the venue only when
   ``pipeline.harvest.privacy.handle_is_cafe(handle, <names of the cafes list>)``
   holds as well as normalising to ``cafe_name``. **Tested through
   ``pipeline.extract.prepare.main``**, which already reads ``--cafes``; how prepare
   passes the names on (a ``validate`` parameter or a check after it) is the
   implementer's choice. A rejected line is a venue-line error (``attribute`` None,
   counted in ``venue_line_errors``) and no row is written for it. The round 1 tests
   call ``validate(file, bodies)`` with no cafes and expect acceptance, so a new
   ``validate`` parameter must default to no gate.
2. Attributed rows. A mention with kept attributes whose first (stored) evidence
   quote names the cafe only by a handle also gets
   ``match_reasons.name_from_handle``, as a venue-only row does.
3. Guide. In "Use the real cafe name" the task 67 subsection (a ``###`` heading
   with "handle") comes after the whole bullet list, so after the casing bullet
   ("- Copy the name's casing ..."), and that list still sits before "### Branch
   labels in the name". The privacy bullet ("- No usernames, handles or person
   names ..."), the casing bullet and the checklist casing item ("- Every
   venue-only `cafe_name` is written in the casing ...") each mention the
   cafe handle rule (the words "name_from_handle", "task 67" or "task 70"; task 70
   dropped the stale "kept cafe handle" wording).
4. Boundaries. A handle inside a URL ("instagram.com/@partnerscoffee") or followed
   by more word characters ("@partnerscoffeeé") does not name the venue.
5. Hashtag clouds. For the weak-line check, other ``#hashtags`` in a line are not
   words: "#partnerscoffee #nyccoffee #brooklyncafe #coffeetime" is ``name_only``.

Row checks read the rendered SQL: ``jsonb_literal`` writes compact JSON with sorted
keys, one ``(...)`` values line per row. Bodies and handles are invented. No network.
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
from pipeline.extract.vocab import VOCAB_VERSION
from pipeline.matching.cafe_match import ExistingCafe
from tests.mention_load_support import area_centroid, cafe, fixture_cafes, offset

ROOT = Path(__file__).resolve().parent.parent
GUIDE = ROOT / "docs" / "extraction_guide.md"

URL = "https://www.instagram.com/reel/DInvented67r2/"
DOC_ID = 6721
PARTNERS_ID = 6731
FELLINI_ID = 6732


def _cafes() -> list[ExistingCafe]:
    wburg = area_centroid("Williamsburg")
    wv = area_centroid("West Village")
    return [
        *fixture_cafes(),
        cafe(PARTNERS_ID, "PARTNERS COFFEE", offset(wburg, 300.0, 200.0), "125 N 6th St"),
        cafe(FELLINI_ID, "Fellini Coffee", offset(wv, 200.0), "1 Bank St"),
    ]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _caption(line: str) -> str:
    return f"Sunday reset ☕️\n{line}\nSave this for your next coffee run"


def _mention(
    name: str,
    *,
    evidence: str | None = None,
    attributes: dict[str, object] | None = None,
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


def _prepare(tmp_path: Path, body: str, *mentions: dict[str, object]) -> dict[str, Any]:
    file = {
        "vocab_version": VOCAB_VERSION,
        "extractor_version": "agent-test-model-v1",
        "documents": [{"document_url": URL, "mentions": list(mentions)}],
    }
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
    stats["_errors"] = json.loads((out / "errors.json").read_text(encoding="utf-8"))
    stats["_sql"] = "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    return stats


def _row_line(sql: str, raw_name: str) -> str:
    lines = [
        ln for ln in sql.splitlines() if ln.startswith(f"({DOC_ID}, ") and f"'{raw_name}'" in ln
    ]
    assert len(lines) == 1, sql
    return lines[0]


def _venue_line_rejected(stats: dict[str, Any]) -> None:
    assert stats["valid"] == 0
    assert stats["venue_line_errors"] == 1
    assert [e.get("attribute") for e in stats["_errors"]] == [None]
    assert f"({DOC_ID}, " not in stats["_sql"]


# --- 1. Cafes-list gate ----------------------------------------------------------


def test_task67_r2_hashtag_of_a_person_not_in_cafes_is_rejected(tmp_path: Path) -> None:
    line = "Coffee date with #janedoe before work"
    stats = _prepare(tmp_path, _caption(line), _mention("Jane Doe", evidence=line))
    _venue_line_rejected(stats)


def test_task67_r2_handle_of_a_person_not_in_cafes_is_rejected(tmp_path: Path) -> None:
    line = "Coffee date with @janedoe before work"
    stats = _prepare(tmp_path, _caption(line), _mention("Jane Doe", evidence=line))
    _venue_line_rejected(stats)


def test_task67_r2_cafe_handle_in_cafes_is_still_accepted(tmp_path: Path) -> None:
    line = "Grabbed a cortado at @partnerscoffee before work"
    stats = _prepare(
        tmp_path, _caption(line), _mention("Partners Coffee", evidence=line, hint="Williamsburg")
    )
    assert stats["valid"] == 1, stats["_errors"]
    assert stats["venue_line_errors"] == 0
    row = _row_line(stats["_sql"], "Partners Coffee")
    assert row.startswith(f"({DOC_ID}, {PARTNERS_ID}, ")
    assert '"name_from_handle":"@partnerscoffee"' in row


# --- 2. Attributed rows record the handle ------------------------------------------


def test_task67_r2_attributed_row_named_by_handle_records_it(tmp_path: Path) -> None:
    quote = "@fellinicoffee iced latte is great"
    attrs: dict[str, object] = {"what_to_order": {"value": ["iced latte"], "evidence": quote}}
    stats = _prepare(
        tmp_path,
        _caption(quote),
        _mention("Fellini Coffee", attributes=attrs, hint="West Village"),
    )
    assert stats["valid"] == 1, stats["_errors"]
    assert stats["venue_only"] == 0
    row = _row_line(stats["_sql"], "Fellini Coffee")
    assert '"name_from_handle":"@fellinicoffee"' in row


def test_task67_r2_attributed_row_named_in_words_has_no_handle(tmp_path: Path) -> None:
    quote = "Fellini Coffee iced latte is great"
    attrs: dict[str, object] = {"what_to_order": {"value": ["iced latte"], "evidence": quote}}
    stats = _prepare(
        tmp_path,
        _caption(quote),
        _mention("Fellini Coffee", attributes=attrs, hint="West Village"),
    )
    row = _row_line(stats["_sql"], "Fellini Coffee")
    assert "name_from_handle" not in row


# --- 3. Guide consistency ----------------------------------------------------------


def _guide() -> str:
    return GUIDE.read_text(encoding="utf-8")


def _pos(text: str, pattern: str) -> int:
    found = re.search(pattern, text, re.MULTILINE)
    assert found is not None, pattern
    return found.start()


def _bullet(text: str, pattern: str) -> str:
    start = _pos(text, pattern)
    end = re.search(r"\n(?:- |\s*\n|#)", text[start + 1 :])
    return text[start : start + 1 + end.start()] if end else text[start:]


# Task 70: "kept cafe handle" is stale wording (handles are no longer scrubbed).
EXCEPTION = re.compile(r"name_from_handle|task 67|task 70", re.IGNORECASE)
CASING_BULLET = r"^- Copy the name's casing"
PRIVACY_BULLET = r"^- No usernames, handles or person names in `cafe_name`"
CHECKLIST_CASING = r"^- Every venue-only `cafe_name` is written in the casing"


def test_task67_r2_guide_handle_subsection_follows_the_whole_bullet_list() -> None:
    text = _guide()
    section = _pos(text, r"^## Use the real cafe name")
    handle = _pos(text, r"^### .*handle")
    privacy = _pos(text, r"^## Privacy")
    branch = _pos(text, r"^### Branch labels in the name")
    typos = _pos(text, r"^- Fix obvious typos")
    chain = _pos(text, r"^- A chain is one name")
    casing = _pos(text, CASING_BULLET)
    assert section < typos < chain < casing < handle < privacy
    assert casing < branch < privacy


def test_task67_r2_guide_privacy_bullet_mentions_the_exception() -> None:
    assert EXCEPTION.search(_bullet(_guide(), PRIVACY_BULLET))


def test_task67_r2_guide_casing_bullet_mentions_the_exception() -> None:
    assert EXCEPTION.search(_bullet(_guide(), CASING_BULLET))


def test_task67_r2_guide_checklist_casing_item_mentions_the_exception() -> None:
    assert EXCEPTION.search(_bullet(_guide(), CHECKLIST_CASING))


# --- 4. URL and lookahead guard ----------------------------------------------------


@pytest.mark.parametrize(
    "line",
    [
        pytest.param("Hours and menu at instagram.com/@partnerscoffee today", id="bare-url"),
        pytest.param(
            "Hours and menu at https://www.instagram.com/@partnerscoffee today", id="full-url"
        ),
        pytest.param("Grabbed a cortado at @partnerscoffeeé before work", id="trailing-letter"),
    ],
)
def test_task67_r2_handle_in_a_url_or_glued_to_a_word_does_not_name_the_venue(
    tmp_path: Path, line: str
) -> None:
    stats = _prepare(
        tmp_path, _caption(line), _mention("Partners Coffee", evidence=line, hint="Williamsburg")
    )
    _venue_line_rejected(stats)


# --- 5. Hashtag clouds are weak lines ----------------------------------------------


def test_task67_r2_hashtag_cloud_line_is_name_only(tmp_path: Path) -> None:
    line = "#partnerscoffee #nyccoffee #brooklyncafe #coffeetime"
    stats = _prepare(
        tmp_path, _caption(line), _mention("Partners Coffee", evidence=line, hint="Williamsburg")
    )
    assert stats["valid"] == 1, stats["_errors"]
    row = _row_line(stats["_sql"], "Partners Coffee")
    assert '"weak_venue_line":["name_only"]' in row
    assert row.endswith("true)") or row.endswith("true),")


def test_task67_r2_hashtag_with_a_real_sentence_is_not_weak(tmp_path: Path) -> None:
    line = "#partnerscoffee has the best banana bread in town"
    stats = _prepare(
        tmp_path, _caption(line), _mention("Partners Coffee", evidence=line, hint="Williamsburg")
    )
    row = _row_line(stats["_sql"], "Partners Coffee")
    assert "weak_venue_line" not in row
