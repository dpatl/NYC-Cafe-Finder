"""Task 33 review fixes: conflicting location hints, alias fixes, the suggestion guard,
the human-rule guard per column, and the prepare stats for unprocessed documents and
unresolved hints.

Fixture cafes sit at the real addresses of the cases the reviewer found (coordinates
rounded from public maps); no live data is read.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract import prepare
from pipeline.extract.load import render_mentions_sql
from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.mention_match import RULE_HINT_CONFLICT, build_index, match_mention
from pipeline.matching.neighborhoods import Borough, Neighborhood, resolve_all, resolve_hint
from tests.mention_load_support import (
    EXTRACTOR_VERSION,
    SINGLE_BODY,
    SINGLE_URL,
    attr,
    build_rows,
    fixture_cafes,
    mention,
    mention_entry,
    mentions_file,
    single_doc,
    squash,
)


def _cafe(id_: int, name: str, lat: float, lon: float, address: str, borough: str) -> ExistingCafe:
    return ExistingCafe(id_, name, address, None, None, lat, lon, borough)


HIDDEN_GROUNDS = _cafe(910, "HIDDEN GROUNDS", 40.7120, -73.9512, "400 UNION AVENUE", "Brooklyn")
TEAMAKERS = _cafe(1969, "TEAMAKERS", 40.7473, -73.9864, "15 WEST 32 STREET", "Manhattan")
NAISNOW_MIDTOWN = _cafe(
    1337, "NAISNOW TEA & BAKERY", 40.7568, -73.9886, "241A WEST 42 STREET", "Manhattan"
)
NAISNOW_FLUSHING = _cafe(
    1338, "NAISNOW TEA & BAKERY", 40.7593, -73.8330, "39-07 PRINCE STREET", "Queens"
)
TEN_REN_MOTT = _cafe(501, "TEN REN TEA", 40.7163, -73.9980, "75 MOTT STREET", "Manhattan")
TEN_REN_FLUSHING = _cafe(502, "TEN REN TEA", 40.7590, -73.8296, "135-18 ROOSEVELT AVENUE", "Queens")
JOE_AND_THE_JUICE = _cafe(601, "JOE & THE JUICE", 40.7358, -74.0036, "67 8 AVENUE", "Manhattan")

REAL_CAFES = [
    HIDDEN_GROUNDS,
    TEAMAKERS,
    NAISNOW_MIDTOWN,
    NAISNOW_FLUSHING,
    TEN_REN_MOTT,
    TEN_REN_FLUSHING,
    JOE_AND_THE_JUICE,
]


def _match(name: str, hint: str | None, borough: str | None = None) -> Any:
    return match_mention(mention(name, hint, borough=borough), build_index(REAL_CAFES))


def _names(areas: list[Neighborhood | Borough]) -> list[str]:
    return [a.name for a in areas]


# --- Conflicting hints never auto-match -------------------------------------------


@pytest.mark.parametrize(
    ("name", "hint", "borough"),
    [
        ("Hidden Grounds", "Williamsburg, NoHo", None),
        ("Teamakers", "Koreatown", "Brooklyn"),
        ("Naisnow Tea and Bakery", "Midtown", "Queens"),
        ("Naisnow Tea and Bakery", "Koreatown, Flushing", None),
        ("Ten Ren Tea", "Brooklyn Chinatown", None),
        ("Ten Ren Tea", "Chinatown, Flushing", None),
        ("Ten Ren Tea", "Chinatown", "Brooklyn"),
    ],
)
def test_review_conflicting_hint_needs_review_with_every_area(
    name: str, hint: str, borough: str | None
) -> None:
    result = _match(name, hint, borough)
    assert result.needs_review is True
    assert result.reasons["rule"] == RULE_HINT_CONFLICT
    areas = result.reasons["areas"]
    assert isinstance(areas, list) and len(areas) >= 2
    boroughs = {a.get("borough", a["name"]) for a in areas}
    assert len(boroughs) >= 2
    json.dumps(result.reasons, allow_nan=False)


def test_review_hidden_grounds_is_not_matched_to_the_williamsburg_branch() -> None:
    result = _match("Hidden Grounds", "Williamsburg Bridge, NoHo")
    assert result.needs_review is True
    assert result.reasons["rule"] != "name_in_neighborhood"


def test_review_conflict_searches_every_named_area_for_the_reviewer() -> None:
    result = _match("Naisnow Tea and Bakery", "Midtown", "Queens")
    ids = {c["cafe_id"] for c in result.candidates}
    assert {NAISNOW_MIDTOWN.id, NAISNOW_FLUSHING.id} <= ids


def test_review_same_borough_hints_are_not_a_conflict() -> None:
    result = match_mention(
        mention("Abraco", "Lower East Side, Manhattan"), build_index(fixture_cafes())
    )
    assert result.reasons["rule"] != RULE_HINT_CONFLICT
    result = _match("Teamakers", "Koreatown", "Manhattan")
    assert result.needs_review is False
    assert result.cafe_id == TEAMAKERS.id


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Brooklyn Chinatown", ["Brooklyn", "Chinatown"]),
        ("Chinatown, Flushing", ["Chinatown", "Flushing"]),
        ("Koreatown Flushing", ["Koreatown", "Flushing"]),
        ("Williamsburg, NoHo", ["Williamsburg", "NoHo"]),
        # "Williamsburg Bridge" is a landmark, not the neighbourhood (review 3).
        ("Williamsburg Bridge, NoHo", ["NoHo"]),
        ("Downtown Brooklyn", ["Downtown Brooklyn"]),
        ("Lower East Side, Manhattan", ["Lower East Side", "Manhattan"]),
    ],
)
def test_review_resolve_all_lists_every_area_without_overlaps(
    text: str, expected: list[str]
) -> None:
    assert _names(resolve_all(text)) == expected


# --- Alias fixes ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Clinton St, LES", "Lower East Side"),
        ("the Village", "Greenwich Village"),
        ("Hudson Square", "Hudson Square"),
        ("Downtown Brooklyn", "Downtown Brooklyn"),
    ],
)
def test_review_alias_fixes(text: str, expected: str) -> None:
    area = resolve_hint(text)
    assert isinstance(area, Neighborhood)
    assert area.name == expected


def test_review_the_village_does_not_swallow_east_or_west_village() -> None:
    assert _names(resolve_all("the West Village")) == ["West Village"]
    assert _names(resolve_all("the East Village")) == ["East Village"]


# --- Suggestion needs the sort ratio too ----------------------------------------


def test_review_subset_name_is_not_suggested() -> None:
    """ "Joe" is a token subset of "Joe & The Juice": no suggested cafe_id."""
    result = _match("Joe", None)
    assert result.needs_review is True
    assert result.cafe_id is None
    assert JOE_AND_THE_JUICE.id in {c["cafe_id"] for c in result.candidates}


# --- Human guard, column by column ----------------------------------------------

MATCH_COLUMNS = ("cafe_id", "match_score", "match_reasons", "match_candidates", "needs_review")
CONTENT_COLUMNS = ("attributes", "sentiment", "evidence")


def _assignments() -> dict[str, str]:
    sql = squash("\n".join(render_mentions_sql(build_rows(mentions_file(single_doc())))))
    set_clause = sql[sql.index("do update set") + len("do update set") : sql.index(";")]
    out: dict[str, str] = {}
    for part in re.split(r",\s*(?=[a-z_]+\s*=)", set_clause):
        column, _, expression = part.strip().partition("=")
        out[column.strip()] = expression.strip()
    return out


@pytest.mark.parametrize("column", MATCH_COLUMNS)
def test_review_each_match_column_keeps_the_human_value(column: str) -> None:
    expression = _assignments()[column]
    human = (
        f"case when cafe_mentions.match_reasons->>'rule' = 'human' "
        f"then cafe_mentions.{column} else "
    )
    if column != "match_candidates":
        assert expression == f"{human}excluded.{column} end"
        return
    # Task 49 supersedes the exact form for match_candidates: human rows still keep
    # the stored value, other rows keep stored legacy_link entries first, then the
    # fresh candidates minus any cafe_id a kept legacy_link entry already names.
    assert expression.startswith(human) and expression.endswith(" end")
    fresh_branch = expression[len(human) : -len(" end")]
    stored, fresh = "cafe_mentions.match_candidates", "excluded.match_candidates"
    assert "'legacy_link'" in fresh_branch
    assert stored in fresh_branch and fresh in fresh_branch
    assert fresh_branch.index(stored) < fresh_branch.index(fresh)
    after_fresh = fresh_branch[fresh_branch.index(fresh) :]
    assert stored in after_fresh and "'legacy_link'" in after_fresh
    assert "'cafe_id'" in after_fresh


@pytest.mark.parametrize("column", CONTENT_COLUMNS)
def test_review_content_columns_always_update(column: str) -> None:
    assert _assignments()[column] == f"excluded.{column}"


def test_review_updated_at_always_set() -> None:
    assert _assignments()["updated_at"] == "now()"


# --- prepare: unprocessed documents and unresolved hints ------------------------

DROPPED_URL = "https://example.com/blog/all-dropped"
EMPTY_URL = "https://example.com/blog/no-cafes"


def _run_prepare(tmp_path: Path) -> tuple[int, dict[str, Any], str]:
    file = mentions_file(
        single_doc(),
        {
            "document_url": SINGLE_URL.replace("abraco-review", "hint-review"),
            "mentions": [
                mention_entry(
                    "Abraco",
                    {
                        "wifi": attr("good", "Great wifi and a few outlets"),
                        "outlets": attr("few", "a few outlets by the window"),
                    },
                    location_hint="somewhere nice",
                )
            ],
        },
        {
            "document_url": DROPPED_URL,
            "mentions": [mention_entry("Abraco", {"parking": attr("yes", "Great wifi and a")})],
        },
        {"document_url": EMPTY_URL, "mentions": []},
    )
    assert file["extractor_version"] == EXTRACTOR_VERSION
    documents = [
        {"id": 11, "url": SINGLE_URL, "body": SINGLE_BODY},
        {"id": 14, "url": SINGLE_URL.replace("abraco-review", "hint-review"), "body": SINGLE_BODY},
        {"id": 15, "url": DROPPED_URL, "body": SINGLE_BODY},
        {"id": 16, "url": EMPTY_URL, "body": "Nothing about cafes here."},
    ]
    cafes = [
        {
            "id": c.id,
            "name": c.name,
            "address": c.address,
            "phone": c.phone,
            "website": c.website,
            "latitude": c.latitude,
            "longitude": c.longitude,
            "borough": c.borough,
        }
        for c in fixture_cafes()
    ]
    paths = {k: tmp_path / f"{k}.json" for k in ("mentions", "documents", "cafes")}
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(json.dumps(documents), encoding="utf-8")
    paths["cafes"].write_text(json.dumps(cafes), encoding="utf-8")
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
    sql = "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    return code, stats, sql


def test_review_all_dropped_document_is_not_marked_processed(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    code, stats, sql = _run_prepare(tmp_path)
    capsys.readouterr()
    assert code == 0
    assert stats["documents_unprocessed"] == [DROPPED_URL]
    assert stats["documents_processed"] == 3
    flat = squash(sql)
    ids = {int(x) for x in re.findall(r"\d+", flat[flat.index("update documents") :])}
    assert ids == {11, 14, 16}


def test_review_unresolved_hints_are_counted(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _code, stats, _sql = _run_prepare(tmp_path)
    capsys.readouterr()
    assert stats["unresolved_hints"] == {"somewhere nice": 1}
