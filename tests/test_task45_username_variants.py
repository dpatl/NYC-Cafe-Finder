"""Task 45 acceptance tests: shared username variants, more social mention forms,
bare url-encoded ``to=`` params, and hashed Google review ids.

Criteria (factory_tasks id 45):

1. CamelCase and joined variants scrubbed in Reddit and social text (corpus cases in
   ``tests/test_privacy_corpus.py``; the shared function is tested here).
2. ``raw_meta.review_ids`` are hashed or removed; nothing reads the raw ids.
3. The existing privacy corpus still passes (``tests/test_privacy_corpus.py``).

Suggested interface (the implementer may refine it):
``pipeline.harvest.privacy.username_variants(name: str) -> set[str]``, the name itself
plus its spaced, CamelCase-split and separator-joined forms, used by both the Reddit
(``UsernameScrubber``) and social (``SocialScrubber``) scrubbers. Matching is
case-insensitive, so the tests compare variants in lower case.

All handles, names and ids are invented.
"""

from __future__ import annotations

import ast
import dataclasses
import json
import re
from pathlib import Path
from typing import Any

from pipeline.harvest import privacy
from pipeline.harvest.reddit import from_reddit
from pipeline.harvest.reviews import from_reviews
from tests.harvest_support import load_json

ROOT = Path(__file__).resolve().parent.parent


def _lower(variants: set[str]) -> set[str]:
    return {v.lower() for v in variants}


# --- Criterion 1: one shared username-variant function -------------------------------


def test_task45_criterion_1_username_variants_includes_the_name_itself() -> None:
    assert "maxpower" in _lower(privacy.username_variants("MaxPower"))
    assert "latte-larry" in _lower(privacy.username_variants("latte-larry"))


def test_task45_criterion_1_username_variants_camelcase_split() -> None:
    assert "max power" in _lower(privacy.username_variants("MaxPower"))
    assert "brew betty" in _lower(privacy.username_variants("BrewBetty"))


def test_task45_criterion_1_username_variants_camelcase_split_with_digits() -> None:
    variants = _lower(privacy.username_variants("MaxPower99"))
    assert "max power" in variants or "max power 99" in variants or "max power99" in variants


def test_task45_criterion_1_username_variants_separator_joined() -> None:
    for name in ("latte-larry", "latte_larry", "latte.larry"):
        variants = _lower(privacy.username_variants(name))
        assert "lattelarry" in variants, name


def test_task45_criterion_1_username_variants_separator_spaced() -> None:
    assert "latte larry" in _lower(privacy.username_variants("latte-larry"))
    assert "espresso ed" in _lower(privacy.username_variants("Espresso_Ed"))


def test_task45_criterion_1_username_variants_returns_a_set_of_strings() -> None:
    variants = privacy.username_variants("MaxPower")
    assert isinstance(variants, set)
    assert all(isinstance(v, str) and v for v in variants)


def test_task45_criterion_1_username_variants_skip_all_stopword_forms() -> None:
    # "CoffeeLover" split is "Coffee Lover": both words are cafe/common words, so that
    # form must not be produced (it would erase evidence like "coffee lover heaven").
    assert "coffee lover" not in _lower(privacy.username_variants("CoffeeLover"))
    assert "nyc brew" not in _lower(privacy.username_variants("NYCBrew"))
    assert "laptop cafes" not in _lower(privacy.username_variants("laptop_cafes"))


def test_task45_criterion_1_username_scrubber_uses_variants() -> None:
    scrub = privacy.UsernameScrubber(["MaxPower", "latte-larry"])
    out = scrub("Max Power and LatteLarry said the power outlets work")
    assert "Max Power" not in out and "LatteLarry" not in out
    assert "power outlets work" in out


def test_task45_criterion_1_social_scrubber_uses_variants() -> None:
    scrub = privacy.SocialScrubber("wheretoworknyc", [], ["MaxPower", "latte.larry"])
    out = scrub("Max Power and LatteLarry said the power outlets work")
    assert "Max Power" not in out and "LatteLarry" not in out
    assert "power outlets work" in out


# --- Bare url-encoded to= params ------------------------------------------------------


def test_task45_spec_bare_urlencoded_to_param_is_scrubbed() -> None:
    for text in (
        "to=%2Fu%2Fbarebob",
        "dm (to=%2Fu%2Fbarebob) for outlets",
        "?to=%2fU%2fBareBob&subject=wifi",
    ):
        out = privacy.scrub_reddit_refs(text)
        assert "barebob" not in out.lower(), text


def test_task45_spec_bare_urlencoded_to_param_keeps_surrounding_text() -> None:
    out = privacy.scrub_reddit_refs("dm to=%2Fu%2Fbarebob for wifi and outlets")
    assert out.startswith("dm ") and out.endswith(" for wifi and outlets")


def test_task45_spec_bare_urlencoded_to_param_in_reddit_document() -> None:
    post = {
        "id": "p45",
        "subreddit": "AskNYC",
        "title": "Laptop cafes with wifi and outlets?",
        "selftext": "ping me to=%2Fu%2Fbareparambob or to=%2FU%2FBareParamAmy, matcha ok",
        "author": "asker_45",
        "score": 1,
        "created_utc": 1764000000,
    }
    row = from_reddit(post, [])
    text = _row_text(row)
    assert "bareparambob" not in text.lower() and "bareparamamy" not in text.lower()
    assert "matcha ok" in text


# --- Criterion 2: Google review ids are hashed or absent ------------------------------


def _row_text(row: Any) -> str:
    return json.dumps(dataclasses.asdict(row), ensure_ascii=False, default=str)


def _fixture_row() -> Any:
    place = load_json("maps_place.json")
    reviews = load_json("maps_reviews.json")["reviews"]
    return from_reviews(place, reviews, 1234)


def _raw_ids() -> list[str]:
    reviews = load_json("maps_reviews.json")["reviews"]
    return [r["review_id"] for r in reviews if r.get("review_id")]


def test_task45_criterion_2_no_raw_review_id_anywhere_in_the_row() -> None:
    ids = _raw_ids()
    assert ids, "fixture must carry review ids"
    text = _row_text(_fixture_row())
    leaked = [rid for rid in ids if rid in text]
    assert not leaked, f"raw Google review ids in the row: {leaked}"


def test_task45_criterion_2_review_ids_hashed_or_absent() -> None:
    meta = _fixture_row().raw_meta
    if "review_ids" not in meta:
        return
    hashed = meta["review_ids"]
    assert isinstance(hashed, list)
    ids = _raw_ids()
    assert len(hashed) == len(ids)
    assert len(set(hashed)) == len(hashed), "distinct ids must hash to distinct values"
    for value in hashed:
        assert isinstance(value, str)
        assert re.fullmatch(r"[0-9a-f]{16,}", value), f"not a hex hash: {value!r}"
        assert not any(rid.lower() in value.lower() for rid in ids)


def test_task45_criterion_2_review_id_hashes_are_stable() -> None:
    first = _fixture_row().raw_meta.get("review_ids")
    second = _fixture_row().raw_meta.get("review_ids")
    assert first == second


def test_task45_criterion_2_long_realistic_review_ids_do_not_survive() -> None:
    place = load_json("maps_place.json")
    raw = ["ChZDSUhNMG9nS0VJbnZlbnRlZEFhQUE", "ChdDSUhNMG9nS0VJbnZlbnRlZEJiQkJC"]
    reviews = [
        {
            "author_name": "Invented Person",
            "text": "Plenty of outlets and fast wifi.",
            "rating": 5,
            "published_at_ms": 1792900000000,
            "review_id": rid,
            "review_url": f"https://maps.example/place/x#review-{rid}",
        }
        for rid in raw
    ]
    text = _row_text(from_reviews(place, reviews, 1234, fetched_at_ms=1793000000000))
    leaked = [rid for rid in raw if rid in text]
    assert not leaked, leaked


# Files where the quoted key ``review_id`` is NOT a Google review id. Task 116 (match
# evaluation tooling) added both: its spec pins the label-file field
# ``stored {kind, rule, review_id}``, where ``review_id`` is a ``cafe_match_reviews.id``
# (our own integer row id of a place-match review, nothing to do with Google reviews).
# This is a list of exactly these files, not a general exemption: every other pipeline
# file stays under the original rule, and the test below keeps these two away from the
# Google review data.
_MATCH_REVIEW_ROW_ID_FILES = (
    "pipeline/matching/evalset.py",
    "pipeline/matching/evaluate.py",
)
_GOOGLE_REVIEW_CONVERTER = "pipeline/harvest/reviews.py"
# What the converter reads from a Google review batch (and the hashed key it writes),
# plus the ways to reach the harvest package at all.
_GOOGLE_REVIEW_TOKENS = (
    "review_ids",
    "review_url",
    "reviewer",
    "author_name",
    "owner_response",
    "published_at_ms",
    "maps_url",
    "hash_review_id",
    "from_reviews",
    "google",
    "harvest",
    "importlib",
    "__import__",
)


def _quoted_review_id_files() -> list[str]:
    return sorted(
        p.relative_to(ROOT).as_posix()
        for p in (ROOT / "pipeline").rglob("*.py")
        if re.search(r"""["']review_id["']""", p.read_text(encoding="utf-8"))
    )


def _imported_modules(source: str) -> set[str]:
    modules: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            base = "." * node.level + (node.module or "")
            modules.add(base)
            modules.update(f"{base}.{alias.name}" for alias in node.names)
    return modules


def test_task45_criterion_2_nothing_reads_raw_review_ids() -> None:
    # The only pipeline code that may touch the Google review_id field is the
    # converter that hashes (or drops) it. The two task 116 files use the same key
    # name for a cafe_match_reviews row id and are checked separately below.
    readers = [p for p in _quoted_review_id_files() if p not in _MATCH_REVIEW_ROW_ID_FILES]
    assert readers in ([], [_GOOGLE_REVIEW_CONVERTER]), readers


def test_task45_criterion_2_match_review_id_files_cannot_reach_google_review_ids() -> None:
    # Keeps the two named files honest: they must not import the reviews converter or
    # anything else under pipeline.harvest (no relative imports either, so the check
    # cannot be sidestepped), and must not mention any Google review field.
    assert len(_MATCH_REVIEW_ROW_ID_FILES) == 2
    assert _GOOGLE_REVIEW_CONVERTER not in _MATCH_REVIEW_ROW_ID_FILES
    for rel in _MATCH_REVIEW_ROW_ID_FILES:
        path = ROOT / rel
        assert path.is_file(), f"{rel} is gone: remove it from the list"
        source = path.read_text(encoding="utf-8")
        imports = _imported_modules(source)
        relative = sorted(m for m in imports if m.startswith("."))
        assert not relative, f"{rel} uses relative imports: {relative}"
        harvest = sorted(
            m for m in imports if m == "pipeline.harvest" or m.startswith("pipeline.harvest.")
        )
        assert not harvest, f"{rel} imports the harvest package: {harvest}"
        lowered = source.lower()
        mentioned = [token for token in _GOOGLE_REVIEW_TOKENS if token in lowered]
        assert not mentioned, f"{rel} mentions Google review fields: {mentioned}"
