"""Acceptance tests for task 70: any matching cafe handle names the venue.

Owner decision 2026-12-02: names need not be hidden, and task 68 stopped scrubbing
social handles, so task 67's "kept cafe handle" wording is stale and its two-word
rule blocks real venues named only by a handle (SIMPL ``@simpl_coffee``, Hungry
Llama ``@hungryllamacafe``, Ten Thousand ``@tenthousand_us``).

Choices these tests pin down (the implementer follows them):

- Rule (``pipeline.harvest.privacy.handle_is_cafe(handle, names)``, public since
  task 64). A handle or hashtag names a cafe when, after dropping ``@``/``#``,
  splitting on separators (``.``, ``_``, ``-``) and camelCase, an optional leading
  "the" and an optional trailing ``cafe``, ``coffee``, ``nyc``, ``co`` or ``us``,
  it equals that cafe's name, spaced or joined, under the cafe-name forms task 67
  already uses (``keep_name_forms``: a cafe name's own trailing venue words such
  as "Coffee Roasters" may drop, but only to a form that keeps two or more words).
  A one-word cafe name now qualifies too, by exact match after those allowances:
  ``@simpl`` and ``@simpl_coffee`` name SIMPL; ``@simpler`` and
  ``@simplcoffeeshop`` do not.
- Still rejected: an unrelated handle, a partial one (``@partners`` for "Partners
  Coffee"), a name embedded in other words (``@ilovepartnerscoffee``), a handle in
  a URL, and a handle that matches no cafe of the cafes list (``@janedoe``).
- End to end through ``pipeline.extract.prepare.main`` (the cafes-list gate of task
  67 round 2 stays): an accepted handle line is a valid venue-only mention and its
  row records ``match_reasons.name_from_handle`` as written; a rejected one is a
  venue-line error with no row.
- Guide (``docs/extraction_guide.md``): the Privacy section no longer forbids
  handles in quotes and says they may appear there; no "kept cafe handle" (or
  "kept by scrubbing") wording remains; the handle section states the new rule with
  ``@simpl_coffee`` and ``@hungryllamacafe`` as examples, the trailing words, and
  drops the "any one-word cafe ... do not qualify" line.

Bodies and handles are invented; the cafe names follow ``cafes`` rows. No network.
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
from pipeline.harvest.privacy import handle_is_cafe
from pipeline.matching.cafe_match import ExistingCafe
from tests.mention_load_support import area_centroid, cafe, fixture_cafes, offset

ROOT = Path(__file__).resolve().parent.parent
GUIDE = ROOT / "docs" / "extraction_guide.md"

URL = "https://www.instagram.com/reel/DInvented70a/"
DOC_ID = 7001

SIMPL_ID = 7011
LLAMA_ID = 7012
COLOMBE_ID = 7013
TEN_ID = 7014
PARTNERS_ID = 7015

CAFE_NAMES = [
    "SIMPL",
    "HUNGRY LLAMA",
    "LA COLOMBE COFFEE ROASTERS",
    "TEN THOUSAND",
    "PARTNERS COFFEE",
]


def _cafes() -> list[ExistingCafe]:
    midtown = area_centroid("Midtown")
    wburg = area_centroid("Williamsburg")
    wv = area_centroid("West Village")
    return [
        *fixture_cafes(),
        cafe(SIMPL_ID, "SIMPL", offset(midtown, 600.0), "2 W 40th St"),
        cafe(LLAMA_ID, "HUNGRY LLAMA", offset(wburg, -400.0, 300.0), "10 Grand St"),
        cafe(COLOMBE_ID, "LA COLOMBE COFFEE ROASTERS", offset(wv, 300.0), "75 Vandam St"),
        cafe(TEN_ID, "TEN THOUSAND", offset(midtown, -500.0, 200.0), "3 W 39th St"),
        cafe(PARTNERS_ID, "PARTNERS COFFEE", offset(wburg, 300.0, 200.0), "125 N 6th St"),
    ]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# --- Criterion 1 (rule): handle_is_cafe against the cafes names --------------------

RULE_ACCEPTED = [
    pytest.param("@hungryllamacafe", ["Hungry Llama"], id="hungryllamacafe-trailing-cafe"),
    pytest.param("@hungryllamacafe", ["HUNGRY LLAMA"], id="hungryllamacafe-upper-cafes-name"),
    pytest.param("@lacolombecoffee", ["La Colombe"], id="lacolombecoffee-trailing-coffee"),
    pytest.param("@lacolombecoffee", ["LA COLOMBE"], id="lacolombecoffee-cafes-la-colombe"),
    pytest.param(
        "@lacolombecoffee",
        ["LA COLOMBE COFFEE ROASTERS"],
        id="lacolombecoffee-cafes-coffee-roasters",
    ),
    pytest.param("@simpl_coffee", ["SIMPL"], id="simpl_coffee-one-word"),
    pytest.param("@simpl", ["SIMPL"], id="simpl-one-word-exact"),
    pytest.param("@simplnyc", ["SIMPL"], id="simplnyc-trailing-nyc"),
    pytest.param("@simpl.co", ["SIMPL"], id="simpl.co-trailing-co"),
    pytest.param("@tenthousand_us", ["TEN THOUSAND"], id="tenthousand_us-trailing-us"),
    pytest.param("@tenthousand_us", ["TEN THOUSAND COFFEE"], id="tenthousand_us-cafes-coffee"),
    pytest.param("@thehungryllama", ["Hungry Llama"], id="leading-the"),
    pytest.param("@hungry.llama_cafe", ["Hungry Llama"], id="separators"),
    pytest.param("@HungryLlamaCafe", ["Hungry Llama"], id="camel-case"),
    pytest.param("@partnerscoffee", ["PARTNERS COFFEE"], id="partnerscoffee-still-accepted"),
    pytest.param("@hungryllamacafe", CAFE_NAMES, id="hungryllamacafe-in-full-list"),
    pytest.param("@simpl_coffee", CAFE_NAMES, id="simpl_coffee-in-full-list"),
    pytest.param("@lacolombecoffee", CAFE_NAMES, id="lacolombecoffee-in-full-list"),
]


@pytest.mark.parametrize(("handle", "names"), RULE_ACCEPTED)
def test_task70_criterion_1_handle_matching_a_cafe_is_accepted(
    handle: str, names: list[str]
) -> None:
    assert handle_is_cafe(handle, names)


RULE_REJECTED = [
    pytest.param("@simpler", ["SIMPL"], id="simpler-for-simpl"),
    pytest.param("@simplcoffeeshop", ["SIMPL"], id="simplcoffeeshop-for-simpl"),
    pytest.param("@simp", ["SIMPL"], id="simp-part-of-one-word-name"),
    pytest.param("@ilovesimpl", ["SIMPL"], id="one-word-name-embedded"),
    pytest.param("@partners", ["PARTNERS COFFEE"], id="partners-partial"),
    pytest.param("@partners", CAFE_NAMES, id="partners-partial-in-full-list"),
    pytest.param("@ilovepartnerscoffee", ["PARTNERS COFFEE"], id="ilovepartnerscoffee"),
    pytest.param("@janedoe", CAFE_NAMES, id="janedoe-not-in-cafes"),
    pytest.param("#janedoe", CAFE_NAMES, id="janedoe-hashtag-not-in-cafes"),
    pytest.param("@hungryllama", ["SIMPL"], id="other-cafes-handle"),
    pytest.param("@lacolombe", ["TEN THOUSAND"], id="unrelated-cafe"),
    pytest.param("@coffee", CAFE_NAMES, id="only-a-trailing-word"),
    pytest.param("@thecoffee", CAFE_NAMES, id="only-allowances"),
]


@pytest.mark.parametrize(("handle", "names"), RULE_REJECTED)
def test_task70_criterion_1_unrelated_or_partial_handle_is_rejected(
    handle: str, names: list[str]
) -> None:
    assert not handle_is_cafe(handle, names)


# --- Criterion 1 (end to end): prepare.main with the cafes list ---------------------


def _caption(line: str) -> str:
    return f"Sunday reset ☕️\n{line}\nSave this for your next coffee run"


def _mention(name: str, evidence: str, hint: str | None = None) -> dict[str, object]:
    return {
        "cafe_name": name,
        "location_hint": hint,
        "borough": None,
        "address_hint": None,
        "sentiment": "positive",
        "attributes": {},
        "evidence": evidence,
    }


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


PREPARE_ACCEPTED = [
    pytest.param(
        "Hungry Llama",
        "Lazy morning at @hungryllamacafe with a pistachio latte",
        "@hungryllamacafe",
        LLAMA_ID,
        id="hungryllamacafe",
    ),
    pytest.param(
        "La Colombe",
        "Draft latte at @lacolombecoffee before the train",
        "@lacolombecoffee",
        None,
        id="lacolombecoffee",
    ),
    pytest.param(
        "SIMPL",
        "Matcha break at @simpl_coffee this afternoon",
        "@simpl_coffee",
        SIMPL_ID,
        id="simpl_coffee",
    ),
    pytest.param(
        "SIMPL",
        "Matcha break at @simpl this afternoon",
        "@simpl",
        SIMPL_ID,
        id="simpl",
    ),
    pytest.param(
        "Ten Thousand",
        "Quiet corner table at @tenthousand_us all afternoon",
        "@tenthousand_us",
        TEN_ID,
        id="tenthousand_us",
    ),
]


@pytest.mark.parametrize(("name", "line", "handle", "cafe_id"), PREPARE_ACCEPTED)
def test_task70_criterion_1_prepare_accepts_a_matching_cafe_handle_and_records_it(
    tmp_path: Path, name: str, line: str, handle: str, cafe_id: int | None
) -> None:
    stats = _prepare(tmp_path, _caption(line), _mention(name, line))
    assert stats["_exit"] == 0, stats["_errors"]
    assert stats["valid"] == 1, stats["_errors"]
    assert stats["venue_only"] == 1
    assert stats["venue_line_errors"] == 0
    row = _row_line(stats["_sql"], name)
    assert f'"name_from_handle":"{handle}"' in row
    if cafe_id is not None:
        assert row.startswith(f"({DOC_ID}, {cafe_id}, ")


PREPARE_REJECTED = [
    pytest.param("SIMPL", "Matcha break at @simpler this afternoon", id="simpler-for-simpl"),
    pytest.param("SIMPL", "Matcha break at @simplcoffeeshop this afternoon", id="simplcoffeeshop"),
    pytest.param("Jane Doe", "Coffee date with @janedoe before work", id="janedoe-not-in-cafes"),
    pytest.param(
        "SIMPL",
        "Hours and menu at instagram.com/@simpl_coffee today",
        id="url-handle",
    ),
    pytest.param(
        "SIMPL",
        "Hours and menu at https://www.instagram.com/@simpl today",
        id="full-url-handle",
    ),
    pytest.param("Partners Coffee", "Grabbed a cortado at @partners today", id="partners-partial"),
    pytest.param(
        "Partners Coffee",
        "Grabbed a cortado, tagged @ilovepartnerscoffee",
        id="ilovepartnerscoffee",
    ),
    pytest.param(
        "Hungry Llama", "Quiet corner table at @tenthousand_us", id="another-cafes-handle"
    ),
]


@pytest.mark.parametrize(("name", "line"), PREPARE_REJECTED)
def test_task70_criterion_1_prepare_rejects_unrelated_partial_url_or_unknown_handles(
    tmp_path: Path, name: str, line: str
) -> None:
    stats = _prepare(tmp_path, _caption(line), _mention(name, line))
    assert stats["valid"] == 0
    assert stats["venue_line_errors"] == 1
    assert [e.get("attribute") for e in stats["_errors"]] == [None]
    assert f"({DOC_ID}, " not in stats["_sql"]


def test_task70_criterion_1_simpl_coffee_named_in_words_has_no_handle_reason(
    tmp_path: Path,
) -> None:
    line = "SIMPL has the best matcha and @simpl_coffee posts the menu"
    stats = _prepare(tmp_path, _caption(line), _mention("SIMPL", line))
    assert stats["valid"] == 1, stats["_errors"]
    assert "name_from_handle" not in _row_line(stats["_sql"], "SIMPL")


# --- Criterion 2: the guide states the new rule, no stale "kept" wording -----------


def _guide() -> str:
    return GUIDE.read_text(encoding="utf-8")


def _section(text: str, heading: str) -> str:
    found = re.search(heading, text, re.MULTILINE)
    assert found is not None, heading
    rest = text[found.end() :]
    level = len(found.group(0)) - len(found.group(0).lstrip("#"))
    end = re.search(rf"^#{{1,{level}}} ", rest, re.MULTILINE)
    return rest[: end.start()] if end else rest


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def test_task70_criterion_2_privacy_section_no_longer_forbids_handles_in_quotes() -> None:
    privacy = _flat(_section(_guide(), r"^## Privacy"))
    assert not re.search(r"handles[^.]*\bin any `evidence`", privacy, re.IGNORECASE), privacy
    assert not re.search(r"choose a quote that avoids them", privacy, re.IGNORECASE), privacy
    for sentence in re.split(r"(?<=[.;:])\s", privacy):
        if re.search(r"handle", sentence, re.IGNORECASE) and re.search(
            r"\bquote", sentence, re.IGNORECASE
        ):
            assert not re.search(r"\b(?:avoid|never|must not)\b", sentence, re.IGNORECASE), sentence


def test_task70_criterion_2_privacy_section_says_handles_may_appear_in_quotes() -> None:
    privacy = _flat(_section(_guide(), r"^## Privacy"))
    assert re.search(
        r"handles?\b[^.]*\b(?:may|can)\b[^.]*\b(?:quote|evidence)"
        r"|(?:quote|evidence)[^.]*\b(?:may|can)\b[^.]*\bhandles?\b",
        privacy,
        re.IGNORECASE,
    ), privacy


def test_task70_criterion_2_no_kept_cafe_handle_wording_remains() -> None:
    text = _flat(_guide())
    assert not re.search(r"kept cafe handle", text, re.IGNORECASE)
    assert not re.search(r"kept by scrubbing|scrubbing keeps", text, re.IGNORECASE)
    assert not re.search(r"^#+ .*\bkept\b.*handle", _guide(), re.IGNORECASE | re.MULTILINE)


def test_task70_criterion_2_guide_states_the_any_cafe_handle_rule() -> None:
    handle = _flat(_section(_guide(), r"^### .*handle"))
    assert "@simpl_coffee" in handle
    assert "SIMPL" in handle
    assert "@hungryllamacafe" in handle
    assert "Hungry Llama" in handle
    assert re.search(r"trailing", handle, re.IGNORECASE)
    for word in ("cafe", "coffee", "nyc", "co", "us"):
        assert re.search(rf"`{word}`", handle), word
    assert re.search(r"leading `?the`?", handle, re.IGNORECASE)
    assert re.search(r"one-word", handle, re.IGNORECASE)
    assert "name_from_handle" in handle


def test_task70_criterion_2_guide_no_longer_excludes_one_word_cafes() -> None:
    text = _flat(_guide())
    assert not re.search(r"any one-word cafe", text, re.IGNORECASE)
    assert not re.search(r"two or more words", _flat(_section(_guide(), r"^### .*handle")))
    assert not re.search(r"handle never names a one-word", text, re.IGNORECASE)


def test_task70_criterion_2_guide_still_states_the_rejects() -> None:
    handle = _flat(_section(_guide(), r"^### .*handle"))
    assert "@partners`" in handle
    assert "@simpler" in handle
    assert re.search(r"URL", handle)
    assert re.search(r"cafes", handle)
    assert "@janedoe" in handle or "#janedoe" in handle
