"""Tests for task 71: flagged ``cafes`` rows, the public-space rule and the clean-up loads.

- ``cafes.match_exclude`` (migration ``20261202031621_cafes_match_exclude``) is null,
  ``not_a_cafe`` or ``generic_name``. ``pipeline.extract.prepare.read_cafes`` carries
  it; ``pipeline.matching.cafe_match.handle_names`` leaves every flagged name out of
  handle naming, so ``#coffeeshop`` and ``@aritzia`` name no venue; the mention matcher
  never sees a ``not_a_cafe`` row and never auto-matches a ``generic_name`` row.
- The guide has the public-space and outside-NYC rules; the committed loads are
  re-runnable and agree with their manifests.

Cafes, bodies and handles are invented except where a manifest is checked. No network.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict, replace
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract import prepare
from pipeline.extract.load import build_mention_rows
from pipeline.extract.mentions import ValidationReport, handle_name_spans, validate
from pipeline.extract.rematch import read_cafe_export
from pipeline.extract.vocab import VOCAB_VERSION
from pipeline.matching.cafe_match import (
    GENERIC_NAME,
    NOT_A_CAFE,
    ExistingCafe,
    handle_names,
)
from tests.mention_load_support import area_centroid, cafe, fixture_cafes, match, mention

ROOT = Path(__file__).resolve().parent.parent
GUIDE = ROOT / "docs" / "extraction_guide.md"
MIGRATION = ROOT / "supabase" / "migrations" / "20261202031621_cafes_match_exclude.sql"
LOADS = ROOT / "supabase" / "loads"
FLAG_SQL = LOADS / "2026-12-02_cafes_match_exclude.sql"
FLAG_MANIFEST = LOADS / "2026-12-02_cafes_match_exclude_manifest.json"
SUPERSEDE_SQL = LOADS / "2026-12-02_noncity_bar_supersede.sql"
SUPERSEDE_MANIFEST = LOADS / "2026-12-02_noncity_bar_manifest.json"

URL = "https://www.instagram.com/reel/DInvented71a/"
DOC_ID = 7101
WORK_ID = 7111
SHOP_ID = 7112
ARITZIA_ID = 7113


def _flagged(c: ExistingCafe, flag: str | None) -> ExistingCafe:
    return replace(c, match_exclude=flag)


def _cafes(flag_generic: str | None, flag_store: str | None) -> list[ExistingCafe]:
    wburg = area_centroid("Williamsburg")
    return [
        *fixture_cafes(),
        _flagged(cafe(WORK_ID, "WORK CAFE", wburg, "85 N 6th St"), flag_generic),
        _flagged(cafe(SHOP_ID, "Coffee Shop", area_centroid("Flushing")), flag_generic),
        _flagged(cafe(ARITZIA_ID, "ARITZIA", area_centroid("Midtown")), flag_store),
    ]


# --- read_cafes and the array export carry the flag ----------------------------------


def test_task71_read_cafes_carries_match_exclude() -> None:
    rows = [
        {"id": 1, "name": "ARITZIA", "match_exclude": "not_a_cafe"},
        {"id": 2, "name": "Coffee Shop", "match_exclude": "generic_name"},
        {"id": 3, "name": "Abraço", "match_exclude": None},
        {"id": 4, "name": "Old Export"},
    ]
    cafes = prepare.read_cafes(rows)
    assert [c.match_exclude for c in cafes] == [NOT_A_CAFE, GENERIC_NAME, None, None]


def test_task71_read_cafes_rejects_an_unknown_flag() -> None:
    with pytest.raises(prepare.InputError):
        prepare.read_cafes([{"id": 1, "name": "X", "match_exclude": "maybe"}])


def test_task71_rematch_array_export_takes_six_or_seven_values() -> None:
    six = read_cafe_export([[1, "Abraço", "81 E 7th St", 40.7, -73.98, "Manhattan"]])
    seven = read_cafe_export([[2, "ARITZIA", None, None, None, "Manhattan", "not_a_cafe"]])
    assert six[0].match_exclude is None
    assert seven[0].match_exclude == NOT_A_CAFE
    with pytest.raises(prepare.InputError):
        read_cafe_export([[1, "Abraço"]])


# --- handle naming skips flagged rows ------------------------------------------------


def test_task71_handle_names_leaves_out_flagged_rows_and_their_spellings() -> None:
    cafes = [
        *_cafes(GENERIC_NAME, NOT_A_CAFE),
        cafe(7199, "COFFEE SHOP", area_centroid("Astoria")),  # same name, another case
    ]
    names = handle_names(cafes)
    assert "Abraço" in names
    assert not {"WORK CAFE", "Coffee Shop", "COFFEE SHOP", "ARITZIA"} & names


@pytest.mark.parametrize(
    ("body", "cafe_name"),
    [
        pytest.param("Sunday reset ☕️ #coffeeshop", "Coffee Shop", id="coffeeshop"),
        pytest.param("Remote day vibes #workcafe", "WORK CAFE", id="workcafe"),
        pytest.param("New fit from @aritzia today", "ARITZIA", id="aritzia"),
    ],
)
def test_task71_flagged_handles_no_longer_name_a_venue(body: str, cafe_name: str) -> None:
    unflagged = handle_names(_cafes(None, None))
    flagged = handle_names(_cafes(GENERIC_NAME, NOT_A_CAFE))
    assert handle_name_spans(body, cafe_name, unflagged)  # the task 70 behaviour
    assert handle_name_spans(body, cafe_name, flagged) == []


def _prepare(tmp_path: Path, body: str, name: str, cafes: list[ExistingCafe]) -> dict[str, Any]:
    file = {
        "vocab_version": VOCAB_VERSION,
        "extractor_version": "agent-test-model-v1",
        "documents": [
            {
                "document_url": URL,
                "mentions": [
                    {
                        "cafe_name": name,
                        "location_hint": None,
                        "borough": None,
                        "address_hint": None,
                        "sentiment": "positive",
                        "attributes": {},
                        "evidence": body,
                    }
                ],
            }
        ],
    }
    tmp_path.mkdir(parents=True, exist_ok=True)
    paths = {n: tmp_path / f"{n}.json" for n in ("mentions", "documents", "cafes")}
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(
        json.dumps([{"id": DOC_ID, "url": URL, "body": body}]), encoding="utf-8"
    )
    paths["cafes"].write_text(json.dumps([asdict(c) for c in cafes]), encoding="utf-8")
    out = tmp_path / "out"
    args = ["--out", str(out)]
    for n, p in paths.items():
        args += [f"--{n}", str(p)]
    code = prepare.main(args)
    stats = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert isinstance(stats, dict)
    stats["_exit"] = code
    stats["_sql"] = "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    return stats


@pytest.mark.parametrize(
    ("body", "name"),
    [
        pytest.param("Cozy afternoon reading at #coffeeshop", "Coffee Shop", id="coffeeshop"),
        pytest.param("Fitting room selfie @aritzia", "ARITZIA", id="aritzia"),
    ],
)
def test_task71_prepare_rejects_a_flagged_handle_line(tmp_path: Path, body: str, name: str) -> None:
    control = _prepare(tmp_path / "a", body, name, _cafes(None, None))
    assert control["venue_only"] == 1 and "name_from_handle" in control["_sql"]
    stats = _prepare(tmp_path / "b", body, name, _cafes(GENERIC_NAME, NOT_A_CAFE))
    assert stats["venue_only"] == 0
    assert stats["venue_line_errors"] == 1
    assert "name_from_handle" not in stats["_sql"]


def test_task71_load_does_not_record_a_flagged_handle() -> None:
    body = "Cozy afternoon reading at #coffeeshop"
    report = validate(
        {
            "vocab_version": VOCAB_VERSION,
            "extractor_version": "agent-test-model-v1",
            "documents": [
                {
                    "document_url": URL,
                    "mentions": [
                        {
                            "cafe_name": "Coffee Shop",
                            "location_hint": None,
                            "borough": None,
                            "address_hint": None,
                            "sentiment": "positive",
                            "attributes": {"wifi": {"value": "good", "evidence": body}},
                        }
                    ],
                }
            ],
        },
        {URL: body},
    )
    assert isinstance(report, ValidationReport) and report.valid_mentions
    documents = {URL: (DOC_ID, body)}
    plain = build_mention_rows(report, documents, _cafes(None, None))
    flagged = build_mention_rows(report, documents, _cafes(GENERIC_NAME, NOT_A_CAFE))
    assert plain[0].match_reasons.get("name_from_handle") == "#coffeeshop"
    assert "name_from_handle" not in flagged[0].match_reasons


# --- the mention matcher skips flagged rows ------------------------------------------


@pytest.mark.parametrize("address", [None, "85 N 6th St"])
def test_task71_generic_name_row_is_never_auto_matched(address: str | None) -> None:
    m = mention("Work Cafe", "Williamsburg", address_hint=address)
    control = match(m, _cafes(None, None))
    assert control.cafe_id == WORK_ID and not control.needs_review
    result = match(m, _cafes(GENERIC_NAME, None))
    assert result.needs_review
    assert result.cafe_id == WORK_ID  # still offered to the reviewer
    assert result.reasons["rule"] == "review_flagged_generic"


def test_task71_not_a_cafe_row_is_never_a_candidate() -> None:
    m = mention("Work Cafe", "Williamsburg", address_hint="85 N 6th St")
    result = match(m, _cafes(NOT_A_CAFE, None))
    assert result.cafe_id is None and result.needs_review
    assert WORK_ID not in [c["cafe_id"] for c in result.candidates]


def test_task71_chains_are_not_flagged() -> None:
    result = match(mention("Starbucks", "Midtown"))
    assert result.reasons["rule"] != "review_flagged_generic"


# --- guide ------------------------------------------------------------------------


def _section(text: str, heading: str) -> str:
    start = text.index(heading)
    nxt = re.search(r"^#{2,3} ", text[start + len(heading) :], flags=re.MULTILINE)
    return text[start : start + len(heading) + (nxt.start() if nxt else len(text))]


def test_task71_guide_has_the_public_space_rule() -> None:
    text = GUIDE.read_text(encoding="utf-8")
    section = _section(text, "### Public spaces and food halls")
    for word in ("Piers", "plazas", "atriums", "POPS", "food halls", "coffee bar", "seating"):
        assert word in section, word
    assert "Pier 57" in section


def test_task71_guide_has_the_outside_nyc_rule_and_flagged_handles() -> None:
    text = GUIDE.read_text(encoding="utf-8")
    assert "Chicago" in _section(text, "### Venues outside New York City")
    handles = _section(text, "### A cafe handle may name the venue")
    assert "match_exclude" in handles and "#coffeeshop" in handles and "@aritzia" in handles


# --- committed SQL and manifests ------------------------------------------------------


def test_task71_migration_adds_nullable_flag_columns() -> None:
    sql = MIGRATION.read_text(encoding="utf-8").lower()
    assert "add column if not exists match_exclude text" in sql
    assert "add column if not exists match_exclude_reason text" in sql
    assert "not null" not in sql.split("do $$")[0]


def _flag_rows() -> list[tuple[int, str, str]]:
    sql = FLAG_SQL.read_text(encoding="utf-8")
    return [
        (int(i), name.replace("''", "'"), kind)
        for i, name, kind in re.findall(r"^\s+\((\d+), '((?:[^']|'')*)', '(\w+)',", sql, re.M)
    ]


def test_task71_flag_sql_is_rerunnable_and_matches_its_manifest() -> None:
    sql = FLAG_SQL.read_text(encoding="utf-8")
    assert "delete" not in re.sub(r"--[^\n]*", "", sql).lower()
    assert "c.match_exclude is distinct from f.kind" in sql
    assert "c.name = f.name" in sql
    rows = _flag_rows()
    manifest = json.loads(FLAG_MANIFEST.read_text(encoding="utf-8"))
    listed = [(r["cafe_id"], r["name"], r["match_exclude"]) for r in manifest["rows"]]
    assert rows == listed
    assert all(r["reason"].strip() for r in manifest["rows"])
    by_name = {name: kind for _i, name, kind in rows}
    for name in ("ARITZIA", "MASTERCARD", "McDonald's", "Sunoco", "SPYSCAPE", "AON"):
        assert by_name[name] == NOT_A_CAFE, name
    for name in ("Coffee Shop", "Coffee Time", "WORK CAFE", "THE CORNER", "The Gallery"):
        assert by_name[name] == GENERIC_NAME, name
    assert by_name["THE COFFEE SHOP"] == GENERIC_NAME
    assert not any(re.search(r"starbucks|dunkin", n, re.I) for n in by_name)


def test_task71_supersede_sql_matches_its_manifest() -> None:
    sql = SUPERSEDE_SQL.read_text(encoding="utf-8")
    assert "m.superseded_at is null" in sql
    assert "delete" not in re.sub(r"--[^\n]*", "", sql).lower()
    ids = {int(i) for i in re.findall(r"^\s+\((\d+), \d+, '", sql, re.M)}
    manifest = json.loads(SUPERSEDE_MANIFEST.read_text(encoding="utf-8"))
    superseded = {d["mention_id"] for d in manifest["decisions"] if d["decision"] == "superseded"}
    assert ids == superseded == {357, 360, 361, 363, 370, 664}
    checked = {d["mention_id"] for d in manifest["decisions"]}
    assert {668, 644, 646, 650, 662, 665, 664, 567, 649, 652, 672} <= checked


# --- round 2: Burp Castle restored; conditional venue types unflagged -----------------

BURP_CASTLE = 644
UNFLAGGED_IDS = {155, 942, 2039, 1155, 1269, 701, 3895, 2988, 3593, 64}


def test_task71_burp_castle_is_not_in_the_supersede_sql() -> None:
    sql = SUPERSEDE_SQL.read_text(encoding="utf-8")
    ids = {int(i) for i in re.findall(r"^\s+\((\d+), \d+, '", sql, re.M)}
    assert BURP_CASTLE not in ids
    assert "burp castle|" not in sql
    assert ids == {357, 360, 361, 363, 370, 664}


def test_task71_burp_castle_is_not_superseded_in_the_manifest() -> None:
    manifest = json.loads(SUPERSEDE_MANIFEST.read_text(encoding="utf-8"))
    burp = [d for d in manifest["decisions"] if d["mention_id"] == BURP_CASTLE]
    assert len(burp) == 1, burp
    assert burp[0]["decision"] == "kept", burp[0]
    superseded = {d["mention_id"] for d in manifest["decisions"] if d["decision"] == "superseded"}
    assert superseded == {357, 360, 361, 363, 370, 664}
    assert manifest["counts"]["superseded"] == 6


def _bars_rechecked_paragraph() -> str:
    text = GUIDE.read_text(encoding="utf-8")
    start = text.index("**Bars re-checked in task 71.**")
    end = text.find("\n\n", start)
    return text[start : end if end != -1 else len(text)]


def test_task71_guide_no_longer_sets_aside_burp_castle() -> None:
    para = _bars_rechecked_paragraph()
    kept, _, superseded = para.partition("Superseded")
    assert "Burp Castle" not in superseded
    assert "Burp Castle" in kept  # listed with the bars kept for their own comment
    assert "Evil Twin" in superseded


def test_task71_conditional_venue_types_are_not_flagged_not_a_cafe() -> None:
    sql_not_a_cafe = {i for i, _n, kind in _flag_rows() if kind == NOT_A_CAFE}
    assert not UNFLAGGED_IDS & sql_not_a_cafe, sorted(UNFLAGGED_IDS & sql_not_a_cafe)
    manifest = json.loads(FLAG_MANIFEST.read_text(encoding="utf-8"))
    listed = {r["cafe_id"] for r in manifest["rows"] if r["match_exclude"] == NOT_A_CAFE}
    assert not UNFLAGGED_IDS & listed, sorted(UNFLAGGED_IDS & listed)


def test_task71_flag_counts_are_65_not_a_cafe_and_68_generic_name() -> None:
    rows = _flag_rows()
    assert sum(1 for r in rows if r[2] == NOT_A_CAFE) == 65
    assert sum(1 for r in rows if r[2] == GENERIC_NAME) == 68
    manifest = json.loads(FLAG_MANIFEST.read_text(encoding="utf-8"))
    rows_m = manifest["rows"]
    assert sum(1 for r in rows_m if r["match_exclude"] == NOT_A_CAFE) == 65
    assert sum(1 for r in rows_m if r["match_exclude"] == GENERIC_NAME) == 68
    counts = manifest["counts"]
    assert counts["not_a_cafe"] == 65
    assert counts["generic_name"] == 68
    assert counts["flagged"] == 133
    sql = FLAG_SQL.read_text(encoding="utf-8")
    assert "75 rows" not in sql
    assert re.search(r"not_a_cafe\s+\(65 rows\)", sql)


def test_task71_not_a_cafe_is_only_for_venues_that_could_never_pass_a_rule() -> None:
    manifest = json.loads(FLAG_MANIFEST.read_text(encoding="utf-8"))
    sources = [GUIDE.read_text(encoding="utf-8"), json.dumps(manifest, ensure_ascii=False)]
    sentences = [
        s
        for src in sources
        for s in re.split(r"(?<=[.;])\s+|\n\n|\",\s*\"", src)
        if "not_a_cafe" in s
    ]

    def states_rule(s: str) -> bool:
        low = s.lower()
        return "never" in low and "hotel" in low and "bar" in low and "public" in low

    assert any(states_rule(s) for s in sentences), (
        "no sentence says not_a_cafe is only for venues that could never pass "
        "the hotel, bar or public-space rules"
    )
