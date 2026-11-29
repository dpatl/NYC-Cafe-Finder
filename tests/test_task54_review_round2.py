"""Task 54 review round 2: ``--allow-downgrade-urls`` matches urls by canonical form.

Rows carry ``pipeline.harvest.document.canonical_url`` forms, so an allow-file line
spelled any other way (no trailing slash, the browser url with its slug, the
``old.reddit.com`` host, a mixed-case TikTok handle, an Instagram ``/reels/`` url)
must still match its row. The raw stripped line is kept as well, so a reviews url
with its ``#reviews-YYYY-MM`` fragment still matches when written exactly (the
canonical form drops fragments).

New stat ``allowed_unmatched``: listed urls that matched no input row. It is in
``stats.json`` and in the printed summary line.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.prepare import EXIT_OK, main
from pipeline.harvest.reviews import from_reviews
from pipeline.harvest.tiktok import from_tiktok
from tests.harvest_support import load_json
from tests.test_task54_allow_downgrade import (
    _allow_file,
    _guard,
    _normalized,
    _raw,
    _stored,
    _with,
    _write,
)

POST: dict[str, Any] = {
    "id": "abc123",
    "subreddit": "nyc",
    "title": "Laptop cafes?",
    "num_comments": 200,
}
CANONICAL = "https://www.reddit.com/r/nyc/comments/abc123/"
TRANSCRIPT = "First up is Devocion, outlets everywhere and fast wifi."


def _prepare(
    tmp_path: Path, *extra: str, kind: str = "reddit"
) -> tuple[int, list[str], dict[str, Any]]:
    out = tmp_path / "out"
    code = main(["--kind", kind, "--raw", str(tmp_path / "raw"), "--out", str(out), *extra])
    statements = [p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql"))]
    stats_path = out / "stats.json"
    stats = json.loads(stats_path.read_text(encoding="utf-8")) if stats_path.exists() else {}
    return code, statements, stats


def _assert_allowed(stats: dict[str, Any]) -> None:
    assert stats["allowed_downgrades"] == 1, stats
    assert stats["refused_downgrades"] == 0, stats
    assert stats["documents"] == 1, stats


def _reddit_case(tmp_path: Path, line: str) -> tuple[int, list[str], dict[str, Any]]:
    _raw(tmp_path, (POST, 2))
    stored = _write(tmp_path / "stored.json", [_stored(POST, 5)])
    allow = _allow_file(tmp_path / "allow.txt", line)
    return _prepare(tmp_path, "--stored", str(stored), "--allow-downgrade-urls", str(allow))


@pytest.mark.parametrize(
    "line",
    [
        pytest.param(CANONICAL, id="canonical"),
        pytest.param(CANONICAL.rstrip("/"), id="no-trailing-slash"),
        pytest.param(CANONICAL + "laptop_cafes/", id="browser-slug"),
        pytest.param(CANONICAL.replace("www.reddit.com", "old.reddit.com"), id="old-reddit"),
    ],
)
def test_round2_reddit_url_spellings_match_the_row(tmp_path: Path, line: str) -> None:
    code, statements, stats = _reddit_case(tmp_path, line)
    assert code == EXIT_OK
    _assert_allowed(stats)
    [statement] = _with(statements, CANONICAL)
    assert _normalized(_guard()) not in _normalized(statement)
    assert stats["allowed_unmatched"] == 0


# --- TikTok ---------------------------------------------------------------------------

HANDLE = "wheretoworknyc"
TIKTOK_ITEM: dict[str, Any] = {
    "aweme_id": "7300000000000000054",
    "author": {"unique_id": HANDLE, "nickname": "Work Spots"},
    "desc": "Three laptop friendly cafes in the West Village",
    "create_time": 1700000000,
    "statistics": {"digg_count": 10},
}


def _export(row: Any) -> dict[str, Any]:
    exported = {
        "url": row.url,
        "body": row.body,
        "raw_meta": dict(row.raw_meta),
        "content_hash": row.content_hash,
    }
    loaded: dict[str, Any] = json.loads(json.dumps(exported))
    return loaded


def _social_args(tmp_path: Path, creators: object) -> list[str]:
    c = _write(tmp_path / "creators.json", creators)
    cafes = _write(tmp_path / "cafes.json", None)
    return ["--creators", str(c), "--cafes", str(cafes)]


def test_round2_tiktok_mixed_case_handle_matches_the_row(tmp_path: Path) -> None:
    stored_row = from_tiktok(TIKTOK_ITEM, TRANSCRIPT, {HANDLE: 11})
    assert stored_row.url == f"https://www.tiktok.com/@{HANDLE}/video/{TIKTOK_ITEM['aweme_id']}"
    _write(tmp_path / "raw" / "a.json", {"aweme_detail": TIKTOK_ITEM})
    stored = _write(tmp_path / "stored.json", [_export(stored_row)])
    allow = _allow_file(
        tmp_path / "allow.txt",
        f"https://www.tiktok.com/@WhereToWorkNYC/video/{TIKTOK_ITEM['aweme_id']}",
    )
    creators = [{"id": 11, "tiktok_handle": HANDLE, "instagram_handle": None}]
    code, statements, stats = _prepare(
        tmp_path,
        *_social_args(tmp_path, creators),
        "--stored",
        str(stored),
        "--allow-downgrade-urls",
        str(allow),
        kind="tiktok",
    )
    assert code == EXIT_OK
    _assert_allowed(stats)
    [statement] = _with(statements, stored_row.url)
    assert _normalized(_guard()) not in _normalized(statement)


# --- Instagram ------------------------------------------------------------------------


def test_round2_instagram_reels_form_matches_the_row(tmp_path: Path) -> None:
    item = load_json("instagram_user_reels.json")["items"][0]
    assert item.get("product_type") == "clips"
    code_ = item["code"]
    stored_row = from_instagram(item, {}, TRANSCRIPT)
    assert stored_row.url == f"https://www.instagram.com/reel/{code_}/"
    _write(tmp_path / "raw" / "a.json", {"items": [item]})
    stored = _write(tmp_path / "stored.json", [_export(stored_row)])
    allow = _allow_file(tmp_path / "allow.txt", f"https://www.instagram.com/reels/{code_}/")
    code, statements, stats = _prepare(
        tmp_path,
        *_social_args(tmp_path, None),
        "--stored",
        str(stored),
        "--allow-downgrade-urls",
        str(allow),
        kind="instagram",
    )
    assert code == EXIT_OK
    _assert_allowed(stats)
    [statement] = _with(statements, stored_row.url)
    assert _normalized(_guard()) not in _normalized(statement)


# --- reviews: the raw form is kept ----------------------------------------------------


def test_round2_reviews_url_with_fragment_matches_when_written_exactly(tmp_path: Path) -> None:
    place, response = load_json("maps_place.json"), load_json("maps_reviews.json")
    row = from_reviews(
        place,
        response["reviews"],
        7,
        fetched_at_ms=response["observed_at_ms"],
    )
    assert "#reviews-" in row.url
    _write(tmp_path / "raw" / "a.json", {"cafe_id": 7, "place": place, "reviews": response})
    allow = _allow_file(tmp_path / "allow.txt", row.url)
    code, statements, stats = _prepare(
        tmp_path, "--allow-downgrade-urls", str(allow), kind="reviews"
    )
    assert code == EXIT_OK
    assert stats["allowed_downgrades"] == 1
    assert stats["allowed_unmatched"] == 0
    [statement] = _with(statements, row.url)
    assert _normalized(_guard()) not in _normalized(statement)


# --- allowed_unmatched ----------------------------------------------------------------


def test_round2_listed_url_absent_from_input_counts_as_unmatched(tmp_path: Path) -> None:
    _raw(tmp_path, (POST, 2))
    allow = _allow_file(tmp_path / "allow.txt", "https://www.reddit.com/r/nyc/comments/zzz999/")
    code, _, stats = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    assert stats["allowed_downgrades"] == 0
    assert stats["allowed_unmatched"] == 1


def test_round2_two_spellings_of_one_matched_url_are_not_unmatched(tmp_path: Path) -> None:
    _raw(tmp_path, (POST, 2))
    allow = _allow_file(tmp_path / "allow.txt", CANONICAL, CANONICAL + "laptop_cafes/")
    code, _, stats = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    assert stats["allowed_downgrades"] == 1
    assert stats["allowed_unmatched"] == 0


def test_round2_without_the_flag_allowed_unmatched_is_zero(tmp_path: Path) -> None:
    _raw(tmp_path, (POST, 2))
    code, _, stats = _prepare(tmp_path)
    assert code == EXIT_OK
    assert stats["allowed_unmatched"] == 0


def test_round2_allowed_unmatched_is_in_the_printed_summary(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _raw(tmp_path, (POST, 2))
    allow = _allow_file(tmp_path / "allow.txt", "https://www.reddit.com/r/nyc/comments/zzz999/")
    out = tmp_path / "out"
    code = main(
        ["--kind", "reddit", "--raw", str(tmp_path / "raw"), "--out", str(out)]
        + ["--allow-downgrade-urls", str(allow)]
    )
    assert code == EXIT_OK
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    summary = json.loads(lines[-1])
    assert summary["stats"]["allowed_unmatched"] == 1
