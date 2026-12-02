"""Task 70 review round 2: failing tests for the owner's two rulings and the guide.

Choices these tests pin down (the implementer follows them):

1. A one-word cafe name is named only by an ``@handle``, never by a ``#hashtag``.
   Ordinary-word hashtags against the real cafes table gave false accepts
   ("#toast", "#harmony", "#drip", "#dripcoffee", "#kaffe", "#frame",
   "#starbucks", "#aritzia"): business accounts are handles, hashtags are topics.
   ``handle_is_cafe("#toast", ["TOAST"])`` is False, so is ``"#dripcoffee"`` for
   DRIP and ``"#simpl"`` for SIMPL; ``"@simpl"`` and ``"@simpl_coffee"`` still name
   SIMPL. Hashtags of multi-word cafes stay accepted ("#conwellcoffeehall",
   "#partnerscoffee").
2. A cafe name's leading "The" is part of the name. THE WEST is named by
   "@thewest" or "@thewestnyc", never by "@west" or "#west"; THE CORNER is not
   named by "@corner". A handle's own leading "the" may still drop when the name
   has none ("@thehungryllama" names Hungry Llama).
3. Guide. ``docs/extraction_guide.md`` states both rules in its handle section, and
   the note "(A test requires this bullet's first sentence.)" is gone (that note
   belongs in the test, see ``test_task67_spec_guide_keeps_the_prohibition_otherwise``).

End-to-end cases run through ``pipeline.extract.prepare.main`` with the cafes list
SIMPL, HUNGRY LLAMA, LA COLOMBE COFFEE ROASTERS, TEN THOUSAND, PARTNERS COFFEE,
THE WEST, THE CORNER, TOAST and DRIP. Bodies and handles are invented. No network.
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

URL = "https://www.instagram.com/reel/DInvented70r2/"
DOC_ID = 7021

SIMPL_ID = 7031
LLAMA_ID = 7032
COLOMBE_ID = 7033
TEN_ID = 7034
PARTNERS_ID = 7035
WEST_ID = 7036
CORNER_ID = 7037
TOAST_ID = 7038
DRIP_ID = 7039

CAFE_NAMES = [
    "SIMPL",
    "HUNGRY LLAMA",
    "LA COLOMBE COFFEE ROASTERS",
    "TEN THOUSAND",
    "PARTNERS COFFEE",
    "THE WEST",
    "THE CORNER",
    "TOAST",
    "DRIP",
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
        cafe(WEST_ID, "THE WEST", offset(wburg, 700.0, -300.0), "379 Kent Ave"),
        cafe(CORNER_ID, "THE CORNER", offset(wv, -400.0), "4 Bank St"),
        cafe(TOAST_ID, "TOAST", offset(midtown, 900.0, -200.0), "5 W 41st St"),
        cafe(DRIP_ID, "DRIP", offset(wv, 500.0, 300.0), "6 Perry St"),
    ]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# --- 1 and 2: the rule, through handle_is_cafe ------------------------------------

RULE_ACCEPTED = [
    pytest.param("@simpl", ["SIMPL"], id="at-simpl"),
    pytest.param("@simpl_coffee", ["SIMPL"], id="at-simpl_coffee"),
    pytest.param("@simpl", CAFE_NAMES, id="at-simpl-full-list"),
    pytest.param("@simpl_coffee", CAFE_NAMES, id="at-simpl_coffee-full-list"),
    pytest.param("#conwellcoffeehall", ["Conwell Coffee Hall"], id="multi-word-hashtag-conwell"),
    pytest.param("#partnerscoffee", ["PARTNERS COFFEE"], id="multi-word-hashtag-partners"),
    pytest.param("#partnerscoffee", CAFE_NAMES, id="multi-word-hashtag-partners-full-list"),
    pytest.param("@thewest", ["THE WEST"], id="thewest"),
    pytest.param("@thewestnyc", ["THE WEST"], id="thewestnyc"),
    pytest.param("@the_west", ["THE WEST"], id="the_west-separator"),
    pytest.param("@thewest", CAFE_NAMES, id="thewest-full-list"),
    pytest.param("@thewestnyc", CAFE_NAMES, id="thewestnyc-full-list"),
    pytest.param("@thecorner", ["THE CORNER"], id="thecorner"),
    pytest.param("@thecorner", CAFE_NAMES, id="thecorner-full-list"),
    pytest.param("@thehungryllama", ["HUNGRY LLAMA"], id="handle-the-drops-when-name-has-none"),
    pytest.param("@thehungryllama", CAFE_NAMES, id="thehungryllama-full-list"),
]


@pytest.mark.parametrize(("handle", "names"), RULE_ACCEPTED)
def test_task70_r2_handle_names_the_cafe(handle: str, names: list[str]) -> None:
    assert handle_is_cafe(handle, names)


RULE_REJECTED = [
    pytest.param("#toast", ["TOAST"], id="hashtag-toast"),
    pytest.param("#dripcoffee", ["DRIP"], id="hashtag-dripcoffee"),
    pytest.param("#drip", ["DRIP"], id="hashtag-drip"),
    pytest.param("#simpl", ["SIMPL"], id="hashtag-simpl"),
    pytest.param("#simpl_coffee", ["SIMPL"], id="hashtag-simpl_coffee"),
    pytest.param("#toast", CAFE_NAMES, id="hashtag-toast-full-list"),
    pytest.param("#dripcoffee", CAFE_NAMES, id="hashtag-dripcoffee-full-list"),
    pytest.param("#simpl", CAFE_NAMES, id="hashtag-simpl-full-list"),
    pytest.param("@west", ["THE WEST"], id="west-without-the"),
    pytest.param("#west", ["THE WEST"], id="hashtag-west-without-the"),
    pytest.param("@westnyc", ["THE WEST"], id="westnyc-without-the"),
    pytest.param("@west", CAFE_NAMES, id="west-full-list"),
    pytest.param("#west", CAFE_NAMES, id="hashtag-west-full-list"),
    pytest.param("@corner", ["THE CORNER"], id="corner-without-the"),
    pytest.param("@corner", CAFE_NAMES, id="corner-full-list"),
]


@pytest.mark.parametrize(("handle", "names"), RULE_REJECTED)
def test_task70_r2_hashtag_or_theless_handle_does_not_name_the_cafe(
    handle: str, names: list[str]
) -> None:
    assert not handle_is_cafe(handle, names)


# --- 1 and 2: end to end through prepare.main --------------------------------------


def _caption(line: str) -> str:
    return f"Sunday reset ☕️\n{line}\nSave this for your next coffee run"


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
    pytest.param("SIMPL", "Matcha break at @simpl this afternoon", "@simpl", id="at-simpl"),
    pytest.param(
        "SIMPL",
        "Matcha break at @simpl_coffee this afternoon",
        "@simpl_coffee",
        id="at-simpl_coffee",
    ),
    pytest.param(
        "Partners Coffee",
        "Banana bread and a cortado at #partnerscoffee today",
        "#partnerscoffee",
        id="multi-word-hashtag",
    ),
    pytest.param(
        "The West", "Studying all afternoon at @thewest in Williamsburg", "@thewest", id="thewest"
    ),
    pytest.param(
        "The West",
        "Studying all afternoon at @thewestnyc in Williamsburg",
        "@thewestnyc",
        id="thewestnyc",
    ),
    pytest.param(
        "The Corner", "Window seat with a flat white at @thecorner", "@thecorner", id="thecorner"
    ),
    pytest.param(
        "Hungry Llama",
        "Lazy morning at @thehungryllama with a pistachio latte",
        "@thehungryllama",
        id="thehungryllama",
    ),
]


@pytest.mark.parametrize(("name", "line", "handle"), PREPARE_ACCEPTED)
def test_task70_r2_prepare_accepts_handle_and_multi_word_hashtag(
    tmp_path: Path, name: str, line: str, handle: str
) -> None:
    stats = _prepare(tmp_path, _caption(line), _mention(name, line))
    assert stats["_exit"] == 0, stats["_errors"]
    assert stats["valid"] == 1, stats["_errors"]
    assert stats["venue_line_errors"] == 0
    assert f'"name_from_handle":"{handle}"' in _row_line(stats["_sql"], name)


PREPARE_REJECTED = [
    pytest.param("TOAST", "Breakfast run with the girls #toast", id="hashtag-toast"),
    pytest.param("DRIP", "Morning ritual before work #dripcoffee", id="hashtag-dripcoffee"),
    pytest.param("SIMPL", "Matcha break at #simpl this afternoon", id="hashtag-simpl"),
    pytest.param("The West", "Studying all afternoon at @west in Williamsburg", id="at-west"),
    pytest.param("The West", "Studying all afternoon at #west in Williamsburg", id="hashtag-west"),
    pytest.param("The Corner", "Window seat with a flat white at @corner", id="at-corner"),
]


@pytest.mark.parametrize(("name", "line"), PREPARE_REJECTED)
def test_task70_r2_prepare_rejects_one_word_hashtag_and_theless_handle(
    tmp_path: Path, name: str, line: str
) -> None:
    stats = _prepare(tmp_path, _caption(line), _mention(name, line))
    assert stats["valid"] == 0
    assert stats["venue_line_errors"] == 1
    assert [e.get("attribute") for e in stats["_errors"]] == [None]
    assert f"({DOC_ID}, " not in stats["_sql"]


# --- 3: the guide -----------------------------------------------------------------


def _guide() -> str:
    return GUIDE.read_text(encoding="utf-8")


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def _handle_section() -> str:
    text = _guide()
    found = re.search(r"^### .*handle.*$", text, re.MULTILINE)
    assert found is not None
    rest = text[found.end() :]
    end = re.search(r"^#{1,3} ", rest, re.MULTILINE)
    return _flat(rest[: end.start()] if end else rest)


def test_task70_r2_guide_states_one_word_cafes_take_only_an_at_handle() -> None:
    section = _handle_section()
    sentences = re.split(r"(?<=[.;:])\s", section)
    assert any(
        re.search(r"one-word", s, re.IGNORECASE) and re.search(r"hashtag|`#", s, re.IGNORECASE)
        for s in sentences
    ), section
    assert "#simpl`" in section or "#toast`" in section or "#dripcoffee`" in section
    assert "@simpl`" in section


def test_task70_r2_guide_states_a_leading_the_is_part_of_the_name() -> None:
    section = _handle_section()
    assert "@thewest" in section
    assert "@west`" in section
    assert re.search(r"The West|THE WEST", section)
    assert re.search(
        r"leading[^.]*\bthe\b[^.]*(?:part of|belongs to|stays|kept)", section, re.IGNORECASE
    ), section


def test_task70_r2_guide_has_no_test_requires_note() -> None:
    text = _flat(_guide())
    assert not re.search(r"\(A test requires", text)
    assert not re.search(r"a test requires this", text, re.IGNORECASE)
