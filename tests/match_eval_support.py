"""Helpers for the task 116 tests (not a test module).

Everything here is invented data: the cafes, mentions, places and labels under
``tests/fixtures/match_eval/`` name no real row. Their shapes copy what the live
tables hold (read-only sample, 2026-12-08): the stored rule mix of ``cafe_mentions``,
``legacy_link`` candidates listed first, auto rules kept in review by
``negation_nearby`` / ``weak_venue_line``, null location hints, names that differ only
in case or carry accents, and ``cafe_match_reviews`` rows with no candidate cafe.
"""

from __future__ import annotations

import copy
import importlib
import json
import math
from pathlib import Path
from typing import Any

from pipeline.matching.normalize import normalize_name

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "match_eval"
CAFES = FIXTURES / "cafes.json"
MENTIONS_EXPORT = FIXTURES / "mentions_export.json"
REVIEWS_EXPORT = FIXTURES / "reviews_export.json"
ACCEPTED_EXPORT = FIXTURES / "accepted_export.json"
MENTION_LABELS = FIXTURES / "mention_labels.json"
PLACE_LABELS = FIXTURES / "place_labels.json"

PROTECTED = {"human", "review_document"}
FORCING = ("negation_nearby", "weak_venue_line")
STRATA = ("auto", "review_suggested", "review_candidate")
ALL_QUOTA = "auto=500,review_suggested=500,review_candidate=500"


def evaluate() -> Any:
    """The module under test, imported late so a missing module fails each test."""
    return importlib.import_module("pipeline.matching.evaluate")


def run(*argv: str) -> int:
    """Run the command in process; an argparse exit counts as its exit code."""
    try:
        code = evaluate().main(list(argv))
    except SystemExit as exc:
        code = exc.code
    if code is None:
        return 0
    return code if isinstance(code, int) else 1


def load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write(path: Path, value: Any) -> Path:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def one_token(place_name: str, cafe_name: str) -> bool:
    """The spec's ``one_token``, from ``normalize_name`` itself."""
    return (
        len(normalize_name(place_name).split()) == 1 or len(normalize_name(cafe_name).split()) == 1
    )


def wilson_lower(correct: int, total: int, z: float = 1.96) -> float:
    """Lower end of the 95% Wilson score interval."""
    p = correct / total
    centre = p + z * z / (2 * total)
    margin = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))
    return (centre - margin) / (1 + z * z / total)


def first_candidate(row: dict[str, Any]) -> int | None:
    """The cafe a ``review_candidate`` pair uses: first entry with a cafe, not legacy."""
    for entry in row["match_candidates"]:
        if entry.get("reason") != "legacy_link" and isinstance(entry.get("cafe_id"), int):
            cafe_id: int = entry["cafe_id"]
            return cafe_id
    return None


def expected_stratum(row: dict[str, Any]) -> tuple[str, int] | None:
    """``(stratum, cafe id)`` the spec gives an export row, or None when it has none."""
    rule = row["match_reasons"].get("rule")
    if rule in PROTECTED:
        return None
    if row["cafe_id"] is not None:
        return ("review_suggested" if row["needs_review"] else "auto", row["cafe_id"])
    candidate = first_candidate(row)
    return None if candidate is None else ("review_candidate", candidate)


def dedupe_key(
    raw_name: str, location_hint: str | None, cafe_id: int
) -> tuple[str, str | None, int]:
    return (raw_name.lower(), location_hint, cafe_id)


_ADJ = ("Amber", "Quiet", "Cobalt", "Paper", "Velvet", "Harbor", "Juniper", "Marble", "Saffron")
_NOUN = ("Lantern", "Sparrow", "Anchor", "Orchard", "Compass", "Meadow", "Brûlée")
_HINTS = (None, "East Village", "Williamsburg", "Astoria", "Brooklyn", "E 10th St, East Village")
_AUTO_RULES = ("name_in_neighborhood", "address_match", "street_match")
_REVIEW_RULES = ("review_chain", "review_no_hint", "review_borough_only", "review_ambiguous")
_CAFE_IDS = tuple(range(101, 116))


def sweep_mentions(count: int = 300) -> list[dict[str, Any]]:
    """A larger invented mentions export with every kind of stored row mixed in.

    Auto rows, suggestions (some an auto rule kept in review by a body reason),
    candidate-only rows (legacy entry first, an entry with no cafe first, plain),
    protected rows with and without a cafe, rows nothing can be paired with, and rows
    repeated in another letter case.
    """
    rows: list[dict[str, Any]] = []
    for i in range(count):
        name = f"{_ADJ[i % len(_ADJ)]} {_NOUN[(i // 2) % len(_NOUN)]}"
        if i % 4 == 3:
            name = name.upper()
        hint = _HINTS[(i // 3) % len(_HINTS)]
        cafe_id: int | None = _CAFE_IDS[(i * 7) % len(_CAFE_IDS)]
        other = _CAFE_IDS[(i * 7 + 5) % len(_CAFE_IDS)]
        reasons: dict[str, Any] = {
            "name_score": 100.0,
            "hint": {
                "location_hint": hint,
                "borough": "Brooklyn" if i % 5 == 0 else None,
                "address_hint": f"{i} Bond St" if i % 6 == 0 else None,
            },
            "chain": False,
        }
        plain = [{"cafe_id": cafe_id, "name": "X", "name_score": 100.0, "distance_m": None}]
        candidates: list[dict[str, Any]] = plain
        needs_review = False
        kind = i % 10
        if kind <= 3:
            reasons["rule"] = _AUTO_RULES[i % 7 % 3]
        elif kind <= 5:
            needs_review = True
            reasons["rule"] = _REVIEW_RULES[i % 4]
            if i % 3 == 0:
                reasons["rule"] = "name_in_neighborhood"
                reasons[FORCING[i % 2]] = "not"
        elif kind <= 7:
            needs_review = True
            reasons["rule"] = _REVIEW_RULES[i % 4]
            legacy = {
                "cafe_id": other,
                "name": "L",
                "reason": "legacy_link",
                "legacy_mention_id": i,
            }
            nameless = {"name": "N", "name_score": 90.0, "distance_m": None}
            options: list[list[dict[str, Any]]] = [[legacy, *plain], [nameless, *plain], plain]
            candidates = options[i % 3]
            cafe_id = None
        elif kind == 8:
            reasons["rule"] = ("human", "review_document")[i % 2]
            if i % 3 == 0:
                cafe_id = None
        else:
            needs_review = True
            reasons["rule"] = "review_no_candidates"
            legacy = {
                "cafe_id": other,
                "name": "L",
                "reason": "legacy_link",
                "legacy_mention_id": i,
            }
            candidates = [[], [legacy]][i % 2]
            cafe_id = None
        rows.append(
            {
                "id": 1000 + i,
                "document_id": 50 + i % 9,
                "document_url": f"https://www.example.com/posts/{50 + i % 9}",
                "raw_name": name,
                "location_hint": hint,
                "evidence": f"{name} is quiet enough to work from.",
                "cafe_id": cafe_id,
                "needs_review": needs_review,
                "match_score": 100.0,
                "match_reasons": reasons,
                "match_candidates": candidates,
            }
        )
    # Every fifth row again in the other letter case (34 groups like this are live).
    for row in list(rows[::5]):
        twin = copy.deepcopy(row)
        twin.update(id=row["id"] + 4000, raw_name=row["raw_name"].swapcase(), document_id=77)
        rows.append(twin)
    return rows
