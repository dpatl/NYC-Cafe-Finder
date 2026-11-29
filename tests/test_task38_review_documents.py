"""Task 38: mentions of review documents take the document's cafe, and staff names in
review text are scrubbed through ``scrub_names``.

A ``documents`` row with ``source_type = 'review'`` is about one known cafe
(``raw_meta.cafe_id``), so ``pipeline.extract`` skips the matcher for it: rule
``review_document``, ``needs_review`` false, the document's cafe_id.
"""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

from pipeline.extract.load import PROTECTED_RULES, REVIEW_DOCUMENT_RULE, build_mention_rows
from pipeline.extract.prepare import EXIT_OK, EXIT_USAGE, main, read_review_cafes
from pipeline.extract.rematch import build_report, plan_rematch, read_stored, render_rematch_sql
from pipeline.harvest.prepare import main as harvest_main
from pipeline.harvest.reviews import from_reviews
from tests.mention_load_support import (
    ABRACO_ID,
    attr,
    fixture_cafes,
    mention_entry,
    mentions_file,
    validate,
)

REVIEW_URL = "https://maps.firecrawl.dev/place/0x1%3A0x2#reviews-2026-11"
OTHER_URL = "https://example.com/blog/abraco-visit"
# The review body names a cafe the matcher could never pick from this name alone.
REVIEW_BODY = "[r1] (5/5, 2026-11-21) Great place to work. Lots of power chargers by the windows."
OTHER_BODY = (
    "Abraço in the East Village is tiny but the espresso is excellent. "
    "Great wifi and a few outlets by the window."
)
REVIEW_CAFE_ID = 4242
V2 = "agent-claude-opus-5-5-v2"


def _file() -> dict[str, object]:
    review = {
        "document_url": REVIEW_URL,
        "mentions": [
            mention_entry(
                "Some Branch Cafe",
                {"outlets": attr("many", "Lots of power chargers by the windows")},
            )
        ],
    }
    other = {
        "document_url": OTHER_URL,
        "mentions": [
            mention_entry("Abraco", {"wifi": attr("good", "Great wifi and a few outlets")})
        ],
    }
    return mentions_file(review, other)


def _documents() -> list[dict[str, object]]:
    return [
        {
            "id": 30,
            "url": REVIEW_URL,
            "body": REVIEW_BODY,
            "source_type": "review",
            "raw_meta": {"cafe_id": REVIEW_CAFE_ID, "platform": "google_maps"},
        },
        {"id": 31, "url": OTHER_URL, "body": OTHER_BODY, "source_type": "blog", "raw_meta": {}},
    ]


def test_task38_review_document_mentions_take_the_documents_cafe() -> None:
    report = validate(_file(), {REVIEW_URL: REVIEW_BODY, OTHER_URL: OTHER_BODY})
    documents = {REVIEW_URL: (30, REVIEW_BODY), OTHER_URL: (31, OTHER_BODY)}
    rows = {
        r.document_id: r
        for r in build_mention_rows(report, documents, fixture_cafes(), {30: REVIEW_CAFE_ID})
    }
    review = rows[30]
    assert review.cafe_id == REVIEW_CAFE_ID
    assert review.needs_review is False
    assert review.match_reasons == {"rule": REVIEW_DOCUMENT_RULE} == {"rule": "review_document"}
    assert review.match_candidates == []
    assert review.match_score == 100.0
    # Other documents are still matched.
    assert rows[31].cafe_id == ABRACO_ID
    assert rows[31].match_reasons.get("rule") != "review_document"


def test_task38_negation_guard_still_applies_to_review_documents() -> None:
    body = "[r1] (2/5, 2026-11-21) There are no power chargers by the windows."
    file = mentions_file(
        {
            "document_url": REVIEW_URL,
            "mentions": [
                mention_entry("Cafe", {"outlets": attr("many", "power chargers by the windows")})
            ],
        }
    )
    report = validate(file, {REVIEW_URL: body})
    [row] = build_mention_rows(report, {REVIEW_URL: (30, body)}, [], {30: REVIEW_CAFE_ID})
    assert row.cafe_id == REVIEW_CAFE_ID
    assert row.match_reasons["rule"] == "review_document"
    assert row.match_reasons["negation_nearby"] == ["outlets"]
    assert row.needs_review is True


def test_task38_read_review_cafes_only_reads_review_rows() -> None:
    assert read_review_cafes(_documents()) == {30: REVIEW_CAFE_ID}
    assert read_review_cafes([{"id": 1, "url": "u", "body": "b"}]) == {}


def _paths(root: Path, documents: list[dict[str, object]]) -> list[str]:
    (root / "mentions.json").write_text(json.dumps(_file()), encoding="utf-8")
    (root / "documents.json").write_text(json.dumps(documents), encoding="utf-8")
    (root / "cafes.json").write_text(
        json.dumps([asdict(c) for c in fixture_cafes()]), encoding="utf-8"
    )
    return [
        "--mentions",
        str(root / "mentions.json"),
        "--documents",
        str(root / "documents.json"),
        "--cafes",
        str(root / "cafes.json"),
        "--out",
        str(root / "out"),
        "--extractor-version",
        V2,
    ]


def test_task38_prepare_renders_review_document_rows(tmp_path: Path) -> None:
    assert main(_paths(tmp_path, _documents())) == EXIT_OK
    sql = "".join(f.read_text(encoding="utf-8") for f in sorted((tmp_path / "out").glob("*.sql")))
    assert f"(30, {REVIEW_CAFE_ID}, 'Some Branch Cafe'" in sql
    assert '\'{"rule":"review_document"}\'::jsonb' in sql
    stats = json.loads((tmp_path / "out" / "stats.json").read_text(encoding="utf-8"))
    assert stats["auto_matched"] == 2


def test_task38_review_row_without_integer_cafe_id_is_a_usage_error(tmp_path: Path) -> None:
    documents = _documents()
    documents[0]["raw_meta"] = {"cafe_id": "4242"}
    assert main(_paths(tmp_path, documents)) == EXIT_USAGE


PLACE = {
    "name": "Example Test Cafe",
    "maps_url": "https://maps.firecrawl.dev/place/0x1%3A0x2",
    "place_id": "p1",
    "feature_id": "0x1:0x2",
}
# Invented names and text: "Staffa" and "Staffb" stand for staff named in a review.
REVIEWS = [
    {
        "author_name": "Reviewerone Example",
        "rating": 5,
        "published_at_ms": 1795000000000,
        "review_id": "r-1",
        "text": "Staffa poured the flat white. STAFFA and STAFFB run the counter. Staffb waved.",
    }
]
STAFF = ("Staffa", "Staffb")


def test_task38_extra_names_are_scrubbed_from_review_text() -> None:
    row = from_reviews(PLACE, REVIEWS, 1, extra_names=STAFF)
    for name in (*STAFF, "STAFFA", "STAFFB"):
        assert name not in row.body
    assert row.body.count("[name]") == 4
    # Without them only the reviewer's own names are scrubbed.
    assert "Staffa" in from_reviews(PLACE, REVIEWS, 1).body


def test_task38_prepare_reads_scrub_names(tmp_path: Path) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    page = {"cafe_id": 1, "place": PLACE, "reviews": {"reviews": REVIEWS}}
    (raw / "a.json").write_text(json.dumps({**page, "scrub_names": list(STAFF)}), "utf-8")
    assert harvest_main(["--kind", "reviews", "--raw", str(raw), "--out", str(tmp_path / "o")]) == 0
    sql = (tmp_path / "o" / "0001.sql").read_text(encoding="utf-8")
    assert "Staffa" not in sql and "STAFFB" not in sql
    (raw / "a.json").write_text(json.dumps({**page, "scrub_names": "Staffa"}), "utf-8")
    assert harvest_main(["--kind", "reviews", "--raw", str(raw), "--out", str(tmp_path / "p")]) == 1


def test_task38_reviews_url_without_source_type_is_a_usage_error(tmp_path: Path) -> None:
    documents = _documents()
    del documents[0]["source_type"]
    assert main(_paths(tmp_path, documents)) == EXIT_USAGE
    # A url without the reviews fragment still needs no source_type.
    plain = [{"id": 31, "url": OTHER_URL, "body": OTHER_BODY}]
    assert read_review_cafes(plain) == {}


def _stored_row(id_: int, name: str, cafe_id: int | None, rule: str) -> dict[str, object]:
    return {
        "id": id_,
        "raw_name": name,
        "location_hint": "East Village",
        "cafe_id": cafe_id,
        "needs_review": False,
        "match_score": 100.0,
        "match_reasons": {
            "rule": rule,
            "hint": {"location_hint": "East Village", "borough": None, "address_hint": None},
        },
        "match_candidates": [],
    }


def test_task38_rematch_leaves_review_document_and_human_rows_alone() -> None:
    assert PROTECTED_RULES == frozenset({"human", "review_document"})
    rows = [
        # A review document's cafe the matcher could never find from this name.
        _stored_row(71, "Some Branch Cafe", REVIEW_CAFE_ID, "review_document"),
        _stored_row(72, "Some Branch Cafe", REVIEW_CAFE_ID, "human"),
        # An ordinary stale row, which the re-match does change.
        _stored_row(73, "Some Branch Cafe", REVIEW_CAFE_ID, "old_rule"),
    ]
    plan = plan_rematch(read_stored(rows), fixture_cafes())
    assert [c.id for c in plan.changes] == [73]
    assert plan.skipped_review_document == 1 and plan.skipped_human == 1
    assert plan.considered == 1
    report = build_report(plan)
    assert report["skipped_review_document"] == 1 and report["skipped_human_reviewed"] == 1
    (sql,) = render_rematch_sql(plan.changes)
    assert "(73, " in sql and "(71, " not in sql and "(72, " not in sql
    assert "m.match_reasons->>'rule' is distinct from 'human'" in sql
    assert "m.match_reasons->>'rule' is distinct from 'review_document'" in sql
