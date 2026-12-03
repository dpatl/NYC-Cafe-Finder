"""Acceptance tests for task 78, criterion 2: new mentions carry locators when loaded.

``python -m pipeline.extract.prepare`` reads the documents export (``id``, ``url``,
``body``, ``source_type``, ``raw_meta``; ``source_name`` may be added to the export) and
stores ``attributes.<attr>.locator`` on every attribute of every row it renders, as
``pipeline.provenance.locator.locate_quote`` computes it from the document body:
``found``, ``section``, a Reddit comment's ``comment_permalink``, and ``request_key`` from
the document's ``raw_meta.section_requests`` (task 78 per-section provenance). The value
and the verbatim ``evidence`` are left as they are. The upsert's update refreshes
``attributes``, so a re-extracted mention gets its locator too (executed on Postgres in
``tests/test_task78_postgres.py``).
"""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import pytest

from tests.mention_load_support import attr, fixture_cafes, mention_entry, mentions_file
from tests.task78_support import block_network, jsonb_literals
from tests.test_task77_locator import PERMALINK_A, PERMALINK_B

TIKTOK_URL = "https://www.tiktok.com/@t78creator/video/7700000000000000078"
REDDIT_URL = "https://www.reddit.com/r/Brooklyn/comments/t78loc/"
FEED_KEY = "t78:scrapecreators:tiktok/user-videos:7700000000000000078"
VIDEO_KEY = "t78:scrapecreators:tiktok/video:7700000000000000078"
REDDIT_KEY = "t78:scrapecreators:reddit/post-comments:t78loc"

TIKTOK_BODY = (
    "Abraço in the East Village has outlets at every table \U0001f50c\n\n"
    "#nyccafes #eastvillage\n\n"
    "Transcript:\n"
    "abraço is tiny but the wifi is great and it is quiet in the mornings\n\n"
    "On-screen text:\n"
    "Laptops are welcome before noon"
)
REDDIT_BODY = (
    "Where to work in the East Village?\n\n"
    "Need a quiet cafe with plugs.\n\n"
    f"[c {PERMALINK_A}] (+12) Abraço in the East Village has plenty of seats inside.\n\n"
    f"[c {PERMALINK_B}] (+4) Agreed, and the wifi at Abraço is solid."
)
DOCUMENTS = [
    {
        "id": 7801,
        "url": TIKTOK_URL,
        "body": TIKTOK_BODY,
        "source_type": "video",
        "source_name": "tiktok",
        "raw_meta": {
            "platform": "tiktok",
            "aweme_id": "7700000000000000078",
            "section_requests": {
                "caption": FEED_KEY,
                "on_screen_text": FEED_KEY,
                "transcript": VIDEO_KEY,
            },
        },
    },
    {
        "id": 7802,
        "url": REDDIT_URL,
        "body": REDDIT_BODY,
        "source_type": "reddit",
        "source_name": "reddit",
        "raw_meta": {
            "comments_kept": 2,
            "section_requests": {"title": REDDIT_KEY, "post": REDDIT_KEY, "comment": REDDIT_KEY},
        },
    },
]
TIKTOK_ATTRS = {
    "outlets": attr("many", "outlets at every table"),
    "wifi": attr("good", "the wifi is great"),
    "noise": attr("quiet", "quiet in the mornings"),
    "laptop_friendly": attr("yes", "Laptops are welcome before noon"),
}
REDDIT_ATTRS = {
    "seating": attr("ample", "plenty of seats inside"),
    "wifi": attr("good", "the wifi at Abraço is solid"),
}


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def run_extract(tmp_path: Path, documents: list[dict[str, Any]] = DOCUMENTS) -> Path:
    from pipeline.extract import prepare

    file = mentions_file(
        {"document_url": TIKTOK_URL, "mentions": [mention_entry("Abraco", TIKTOK_ATTRS)]},
        {"document_url": REDDIT_URL, "mentions": [mention_entry("Abraco", REDDIT_ATTRS)]},
    )
    paths = {name: tmp_path / f"{name}.json" for name in ("mentions", "documents", "cafes")}
    paths["mentions"].write_text(json.dumps(file), encoding="utf-8")
    paths["documents"].write_text(json.dumps(documents), encoding="utf-8")
    paths["cafes"].write_text(json.dumps([asdict(c) for c in fixture_cafes()]), encoding="utf-8")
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
    assert code == 0, stats
    assert stats["valid"] == 2, stats
    return out


def rendered_attributes(out: Path) -> list[dict[str, Any]]:
    """The ``attributes`` objects of the rendered mention rows."""
    sql = "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    found = [
        v
        for v in jsonb_literals(sql)
        if isinstance(v, dict)
        and v
        and all(isinstance(e, dict) and "evidence" in e for e in v.values())
    ]
    assert len(found) == 2, found
    return found


def _by_attrs(out: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    rows = rendered_attributes(out)
    tiktok = next(r for r in rows if "outlets" in r)
    reddit = next(r for r in rows if "seating" in r)
    return tiktok, reddit


def test_criterion_2_every_new_attribute_carries_a_locator(tmp_path: Path) -> None:
    for attributes in rendered_attributes(run_extract(tmp_path)):
        for name, entry in attributes.items():
            assert isinstance(entry.get("locator"), dict), f"{name} has no locator"
            assert entry["locator"]["found"] is True, name


def test_criterion_2_tiktok_locators_name_the_section_and_its_request(tmp_path: Path) -> None:
    tiktok, _ = _by_attrs(run_extract(tmp_path))
    assert tiktok["outlets"]["locator"] == {
        "found": True,
        "section": "caption",
        "request_key": FEED_KEY,
    }
    assert tiktok["wifi"]["locator"]["section"] == "transcript"
    assert tiktok["wifi"]["locator"]["request_key"] == VIDEO_KEY
    assert tiktok["noise"]["locator"]["request_key"] == VIDEO_KEY
    assert tiktok["laptop_friendly"]["locator"]["section"] == "on_screen_text"
    assert tiktok["laptop_friendly"]["locator"]["request_key"] == FEED_KEY


def test_criterion_2_reddit_locators_carry_the_comment_permalink(tmp_path: Path) -> None:
    _, reddit = _by_attrs(run_extract(tmp_path))
    assert reddit["seating"]["locator"] == {
        "found": True,
        "section": "comment",
        "comment_permalink": PERMALINK_A,
        "request_key": REDDIT_KEY,
    }
    assert reddit["wifi"]["locator"]["comment_permalink"] == PERMALINK_B


def test_criterion_2_locators_leave_value_and_evidence_unchanged(tmp_path: Path) -> None:
    tiktok, reddit = _by_attrs(run_extract(tmp_path))
    for got, given in ((tiktok, TIKTOK_ATTRS), (reddit, REDDIT_ATTRS)):
        for name, entry in given.items():
            assert got[name]["value"] == entry["value"]
            assert got[name]["evidence"] == entry["evidence"]


def test_criterion_2_document_without_section_requests_still_gets_locators(
    tmp_path: Path,
) -> None:
    documents = [
        {k: v for k, v in d.items() if k not in ("raw_meta", "source_name")} for d in DOCUMENTS
    ]
    documents[0]["raw_meta"] = {"platform": "tiktok"}
    tiktok, reddit = _by_attrs(run_extract(tmp_path, documents))
    assert tiktok["wifi"]["locator"]["section"] == "transcript"
    assert "request_key" not in tiktok["wifi"]["locator"]
    assert reddit["seating"]["locator"]["comment_permalink"] == PERMALINK_A
