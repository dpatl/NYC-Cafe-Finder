"""Acceptance tests for task 136: the double-encoded name of cafe 3474.

What the test writer found (read-only, 2026-12-28):

- ``cafes.name`` of 3474 is ``Caonabo Caf`` + bytes ``C3 83 C2 A9``: UTF-8 ``é``
  (``C3 A9``) read as Latin-1 and encoded again.
- The source is at fault, not our load path: Overture release ``2026-11-18.0`` itself
  holds ``names.primary`` = ``Caonabo CafÃ©`` (same bytes) for place
  ``880dcd91-b06e-419c-916b-caab12b38b9a``. The same release gives 113 other Overture
  cafe names with accents, CJK or curly quotes that all arrived intact. Four
  ``cafe_sources`` rows are double-encoded in the source: 18067 (3474's own linked
  source) and three unlinked rows (13995, 14053, 15809); their names are in
  ``tests/fixtures/task136_live_names.json``.

Interface these tests assume (the implementer creates it):

- ``pipeline.places.encoding.looks_double_encoded(text: str | None) -> bool``: pure,
  never raises on a string, True when ``text`` holds UTF-8 bytes that were read as
  Latin-1 / Windows-1252 and encoded again (``Ã©``, ``Ã¨``, ``Ã±``, ``Ã¼``, ``â€™``
  ...), False for real text, including real names that contain ``Ã`` or ``Â``
  followed by an ordinary letter. ``None`` (a null address) is False.

Criterion 1 and the live half of criterion 2 (the UPDATE and the count on the live
table) are run by the orchestrator; here the committed record of that UPDATE and the
committed worklist are checked instead.
"""

from __future__ import annotations

import importlib
import json
import re
import socket
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from pipeline.places.nyc import NYC_BBOX
from tests.load_prep_support import build_plan, cafe, cand
from tests.overture_support import (
    PLACES,
    duckdb_module,
    offline_duckdb,
    write_places_parquet,
)

ROOT = Path(__file__).resolve().parent.parent
SQL_FILE = ROOT / "docs" / "harvest" / "coverage_queries.sql"
WORKLIST_JSON = ROOT / "docs" / "harvest" / "2026-12_coverage_worklist.json"
LIVE_NAMES = ROOT / "tests" / "fixtures" / "task136_live_names.json"
LOADS = ROOT / "supabase" / "loads"

OLD_NAME = "Caonabo Caf\u00c3\u00a9"  # as stored: bytes ... C3 83 C2 A9
NEW_NAME = "Caonabo Caf\u00e9"


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    offline_duckdb(monkeypatch, tmp_path)


def _detector() -> Callable[[str | None], bool]:
    module = importlib.import_module("pipeline.places.encoding")
    fn: Callable[[str | None], bool] = module.looks_double_encoded
    return fn


def _flag(text: str | None) -> bool:
    result = _detector()(text)
    assert isinstance(result, bool), f"looks_double_encoded must return a bool, got {result!r}"
    return result


def _live() -> dict[str, Any]:
    loaded: dict[str, Any] = json.loads(LIVE_NAMES.read_text(encoding="utf-8"))
    return loaded


def test_fixture_old_name_is_the_live_bytes() -> None:
    # Guards the constants below: the live value read with convert_to(name, 'UTF8').
    assert OLD_NAME.encode("utf-8") == b"Caonabo Caf\xc3\x83\xc2\xa9"
    assert OLD_NAME.encode("latin-1").decode("utf-8") == NEW_NAME


# --- Criterion 2: the mojibake pattern check ----------------------------------------

DOUBLE_ENCODED = [
    pytest.param(OLD_NAME, id="cafe-3474"),
    pytest.param("illy caff\u00c3\u00a8", id="e-grave"),
    pytest.param("Pe\u00c3\u00b1a Coffee", id="n-tilde"),
    pytest.param("Z\u00c3\u00bcri Coffee", id="u-umlaut"),
    pytest.param("Dawn\u00e2\u20ac\u2122s Til Dusk", id="right-quote-cp1252"),
    pytest.param("\u00e2\u20ac\u0153Tiger\u00e2\u20ac\u009d", id="double-quotes-cp1252"),
    pytest.param("MOKAF\u00c3\u2030", id="capital-e-acute-cp1252"),
    pytest.param("MOKAF\u00c3\u0089", id="capital-e-acute-latin1-c1-control"),
    pytest.param("CAF\u00c3\u00a9", id="upper-name-lower-mojibake"),
    pytest.param("Voil\u00c3\u00a0 Chocolat", id="a-grave-nbsp-looks-like-space"),
    pytest.param("Caf\u00c3\u0192\u00c2\u00a9", id="triple-encoded"),
    pytest.param("\u2615 Caf\u00c3\u00a9", id="emoji-then-mojibake"),
    pytest.param("Caf\u00c3\u00a9 \u6771\u4eac", id="mojibake-then-cjk"),
    pytest.param("  Caf\u00c3\u00a9  ", id="surrounding-whitespace"),
    pytest.param("\u00c3\u00a9", id="sequence-only"),
    pytest.param("Gross Bakery \u00f0\u0178\u008d\u017e", id="emoji-four-bytes"),
]

# The case that makes the old export repair raise: a double-encoded sequence next to
# a real Latin-1 accent (convert_from(convert_to(name,'LATIN1'),'UTF8') fails on it).
MIXED = [
    pytest.param("Caf\u00c3\u00a9 Espa\u00f1a", id="mojibake-then-real-n-tilde"),
    pytest.param("Se\u00f1or Caf\u00c3\u00a9", id="real-n-tilde-then-mojibake"),
    pytest.param("Caf\u00e9 \u00c3\u00a9clair", id="real-e-acute-then-mojibake"),
    pytest.param("M\u00f6ge Tee Caf\u00c3\u00a9", id="real-o-umlaut-then-mojibake"),
]

REAL_TEXT = [
    pytest.param("Caf\u00e9", id="cafe"),
    pytest.param("\u00d1", id="n-tilde-alone"),
    pytest.param("S\u00e3o Paulo Caf\u00e9", id="sao-paulo"),
    # Why two-byte leads stop at C5: "É’" reads as bytes C9 92, a valid UTF-8 pair.
    pytest.param("CAF\u00c9\u2019S", id="capital-e-acute-then-curly-apostrophe"),
    pytest.param("\u00c3", id="a-tilde-alone"),
    pytest.param("S\u00c3O PAULO CAF\u00c9", id="portuguese-capitals"),
    pytest.param("P\u00c3O DE QUEIJO", id="pao-capitals"),
    pytest.param("\u00c3 ", id="a-tilde-then-space"),
    pytest.param("\u00c3\u00c0", id="a-tilde-then-a-grave-just-past-continuation"),
    pytest.param("l\u2019\u00c2ge de Th\u00e9", id="real-a-circumflex-before-letter"),
    pytest.param("\u00c2", id="a-circumflex-alone"),
    pytest.param("Sosy\u00e2l Cafe", id="a-circumflex-lowercase-before-letter"),
    pytest.param("\u00c1\u00a9", id="c1-lead-is-not-valid-utf8"),
    pytest.param("85\u00b0C Bakery Cafe", id="degree-sign"),
    pytest.param("99\u00a2 & Up", id="cent-sign"),
    pytest.param("M\u00f6ge Tee", id="o-umlaut"),
    pytest.param("Cafe\u0301", id="combining-acute"),
    pytest.param("Caf\u200b\u00e9", id="zero-width-space"),
    pytest.param("Gross Bakery \U0001f35e", id="emoji"),
    pytest.param("Yu Lin Tea \u5fa1\u9e9f\u8336", id="cjk"),
    pytest.param("Dawn\u2019s Til Dusk", id="real-curly-quote"),
    pytest.param("Caonabo Cafe", id="ascii"),
    pytest.param("", id="empty"),
    pytest.param("   \t\n", id="whitespace-only"),
]


@pytest.mark.parametrize("text", DOUBLE_ENCODED)
def test_criterion_2_double_encoded_names_are_flagged(text: str) -> None:
    assert _flag(text) is True


@pytest.mark.parametrize("text", MIXED)
def test_criterion_2_mojibake_mixed_with_a_real_latin1_accent_is_flagged_without_raising(
    text: str,
) -> None:
    assert _flag(text) is True


@pytest.mark.parametrize("text", REAL_TEXT)
def test_criterion_2_real_accented_names_are_not_flagged(text: str) -> None:
    assert _flag(text) is False


def test_criterion_2_known_miss_double_encoded_cyrillic_is_not_flagged() -> None:
    # Deliberate blind spot: Cyrillic uses two-byte leads D0/D1, outside C2-C5, so a
    # double-encoded Cyrillic name is not caught. Widening the lead range to catch it
    # also flags "CAFÉ’S" above; change this test only on purpose.
    text = "\u041e\u0434\u0435\u0441\u0441\u0430".encode().decode("latin-1")
    assert _flag(text) is False


def test_criterion_2_null_address_is_not_flagged() -> None:
    assert _flag(None) is False


def test_criterion_2_fixed_name_of_3474_is_not_flagged() -> None:
    assert _flag(OLD_NAME) is True
    assert _flag(NEW_NAME) is False


def test_criterion_2_sweep_over_every_live_non_ascii_name_flags_exactly_the_bad_ones() -> None:
    live = _live()
    wrongly_flagged = [name for name in live["clean"] if _flag(name)]
    missed = [name for name in live["double_encoded"] if not _flag(name)]
    assert wrongly_flagged == [], f"real names flagged as mojibake: {wrongly_flagged}"
    assert missed == [], f"double-encoded names not flagged: {missed}"
    assert len(live["clean"]) > 300


def test_criterion_2_sweep_every_flagged_live_name_decodes_back_to_real_text() -> None:
    # Property behind the pattern: each flagged live name is UTF-8 read as Latin-1,
    # so undoing that gives text the check no longer flags.
    for name in _live()["double_encoded"]:
        repaired = name.encode("latin-1").decode("utf-8")
        assert _flag(repaired) is False, (name, repaired)


# --- Criterion 3: the export query has no name repair --------------------------------


def _sql_code() -> str:
    text = SQL_FILE.read_text(encoding="utf-8")
    return "\n".join(line.split("--", 1)[0] for line in text.splitlines())


def _export_query() -> str:
    statements = [s for s in _sql_code().split(";") if s.strip()]
    exports = [s for s in statements if re.search(r"\bfrom\s+cafes\s+c\b", s, re.IGNORECASE)]
    assert len(exports) == 1, "expected exactly one worklist export query over `cafes c`"
    return exports[0]


def test_criterion_3_export_query_has_no_encoding_conversion() -> None:
    code = _export_query().lower()
    for needle in ("convert_from", "convert_to", "latin1", "\u00c3"):
        assert needle not in code, f"the export query still repairs names ({needle!r})"


def test_criterion_3_export_query_selects_the_name_as_stored() -> None:
    code = _export_query().lower()
    assert not re.search(r"\bcase\b", code), "the export query still has a `case` on the name"
    assert re.search(r"\bc\.name\b", code), "the export query must select c.name"


def test_criterion_3_sql_file_no_longer_documents_the_repair() -> None:
    text = SQL_FILE.read_text(encoding="utf-8").lower()
    assert "convert_from" not in text and "repairs a double-encoded" not in text, (
        "remove the comment that describes the old repair"
    )


def test_criterion_3_committed_worklist_has_no_double_encoded_text() -> None:
    worklist = json.loads(WORKLIST_JSON.read_text(encoding="utf-8"))
    bad = [
        (cafe_row["id"], field)
        for area in worklist["areas"]
        for cafe_row in area["uncovered_cafes"]
        for field in ("name", "address")
        if _flag(cafe_row[field])
    ]
    assert bad == []


# --- Criterion 1: the recorded previous value ----------------------------------------


def _record_files() -> list[Path]:
    return sorted(p for p in LOADS.glob("*task136*") if p.suffix == ".sql")


def test_criterion_1_update_of_3474_is_committed_with_the_previous_value() -> None:
    files = _record_files()
    assert files, "commit the UPDATE of cafe 3474 as supabase/loads/<date>_task136_*.sql"
    text = "\n".join(p.read_text(encoding="utf-8") for p in files)
    assert OLD_NAME in text, "the previous value (bytes C3 83 C2 A9) must be recorded"
    assert NEW_NAME in text


def test_criterion_1_update_touches_one_row_and_is_safe_to_run_twice() -> None:
    files = _record_files()
    assert files, "no task136 load file"
    code = "\n".join(
        line.split("--", 1)[0] for p in files for line in p.read_text(encoding="utf-8").splitlines()
    ).lower()
    assert re.search(r"\bupdate\s+(public\.)?cafes\b", code)
    assert not re.search(r"\b(delete|insert|truncate|drop|alter)\b", code)
    assert re.search(r"\bid\s*=\s*3474\b", code), "the UPDATE must be limited to id = 3474"
    # Guarded on the old value, so a second run (or a run after a later edit) changes nothing.
    assert re.search(r"\bname\s*=\s*'" + re.escape(OLD_NAME.lower()) + "'", code), (
        "guard the UPDATE with `and name = '<previous value>'`"
    )


# --- Criterion 4: the load path keeps UTF-8 names as they are -------------------------
# The load path was not at fault, so these pass today; they pin that it stays so.


def test_criterion_4_overture_parquet_round_trip_keeps_accented_names(tmp_path: Path) -> None:
    from dataclasses import replace

    from pipeline.places.overture import from_overture
    from pipeline.places.overture_parquet import query_places

    names = {
        PLACES[0].id: NEW_NAME,
        PLACES[1].id: "Caf\u00e9 Espa\u00f1a \u2615",
        PLACES[2].id: "S\u00e3o Paulo \u5fa1\u9e9f\u8336",
    }
    places = tuple(replace(p, name=names.get(p.id, p.name)) for p in PLACES)
    for schema in ("old", "new"):
        directory = tmp_path / schema / "theme=places" / "type=place"
        write_places_parquet(directory, schema, places)
        con = duckdb_module().connect()
        try:
            got = {}
            for record in query_places(con, str(directory) + "/*", NYC_BBOX):
                candidate = from_overture(record)
                if candidate is not None:
                    got[candidate.source_id] = candidate.name
        finally:
            con.close()
        for source_id, name in names.items():
            if source_id in got:
                assert got[source_id] == name, (schema, source_id, got[source_id])
        assert set(names) & set(got), f"no renamed place came back from the {schema} schema"


def test_criterion_4_refresh_never_rewrites_the_fixed_name_of_a_linked_cafe() -> None:
    # The next Overture refresh still delivers the bad source value for 3474's key.
    # The plan may refresh cafe_sources.name, but must not write cafes.name back.
    existing = [cafe(3474, NEW_NAME)]
    source_key = ("overture", "880dcd91-b06e-419c-916b-caab12b38b9a")
    candidate = cand(source_key[1], OLD_NAME, confidence=0.91)
    plan = build_plan([candidate], existing, {source_key: 3474})
    assert plan.new_cafes == (), "a refresh must not make a second cafe from the bad name"
    for update in plan.cafe_updates:
        assert "name" not in update.values, update
