"""Acceptance tests for task 50: a refetch that carries less never replaces a richer
stored document.

A later fetch can bring back less than is stored: a Reddit thread with 2 of its 200
comments, or a TikTok post re-run without its transcript. Upserting it would replace
the richer body and reset ``processed_at``.

Chosen interface (pure, offline; nothing reads the database):

- ``pipeline.harvest.sql.should_replace(stored, new) -> bool``. ``stored`` is one
  stored ``documents`` row as exported (a mapping with at least ``body``,
  ``raw_meta`` and ``content_hash``); ``new`` is the refetched ``DocumentRow``.
  ``False`` when the hashes are equal (a no-op, as today) or when the new row is a
  downgrade: Reddit ``raw_meta.comments_kept`` lower than stored, or a TikTok row
  without a transcript where the stored row had one (``raw_meta.has_transcript`` or
  a ``Transcript:`` section in the stored body). ``True`` otherwise.
- ``python -m pipeline.harvest.prepare ... --stored <stored.json>``: the export of
  stored rows for the urls being loaded (``null`` means none), for example::

      select json_agg(json_build_object('url', url, 'body', body,
          'raw_meta', raw_meta, 'content_hash', content_hash))
      from documents where source_name = 'reddit';

  Downgrades are not rendered and are counted in ``stats.json`` as
  ``refused_downgrades``. An equal-hash refetch is not counted as refused.

Criterion 4 ("all checks pass") is covered by the existing ruff/mypy/pytest suite.
"""

from __future__ import annotations

import dataclasses
import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.harvest.prepare import EXIT_OK, main
from pipeline.harvest.reddit import from_reddit_response
from pipeline.harvest.tiktok import from_tiktok
from tests.harvest_support import module

ROOT = Path(__file__).resolve().parents[1]

POST = {"id": "r50abc", "subreddit": "nyc", "title": "Laptop cafes?", "num_comments": 200}
HANDLE = "wheretoworknyc"
CREATORS = [{"id": 11, "tiktok_handle": HANDLE, "instagram_handle": None}]
TIKTOK_ITEM: dict[str, Any] = {
    "aweme_id": "7300000000000000050",
    "author": {"unique_id": HANDLE, "nickname": "Work Spots"},
    "desc": "Three laptop friendly cafes in the West Village",
    "create_time": 1700000000,
    "statistics": {"digg_count": 10},
}
TRANSCRIPT = "First up is Devocion, outlets everywhere and fast wifi."


def should_replace(stored: Any, new: Any) -> bool:
    result: bool = module("pipeline.harvest.sql").should_replace(stored, new)
    return result


def _comments(n: int) -> list[dict[str, Any]]:
    return [
        {
            "id": f"c{i}",
            "body": f"Cafe number {i} has good wifi and outlets",
            "author": f"user{i}",
            "parent_id": f"t3_{POST['id']}",
            "score": 100 - i,
        }
        for i in range(n)
    ]


def _reddit(n: int) -> Any:
    return from_reddit_response(POST, _comments(n))


def _tiktok(transcript: str | None) -> Any:
    return from_tiktok(TIKTOK_ITEM, transcript, {HANDLE: 11})


def _stored(row: Any) -> dict[str, Any]:
    """A row as the ``documents`` export holds it (json round trip)."""
    data = dataclasses.asdict(row)
    exported = {k: data[k] for k in ("url", "body", "raw_meta", "content_hash")}
    loaded: dict[str, Any] = json.loads(json.dumps(exported))
    return loaded


# --- should_replace -------------------------------------------------------------------


def test_criterion_1_reddit_refetch_with_fewer_kept_comments_is_not_replaced() -> None:
    stored, new = _reddit(5), _reddit(2)
    assert stored.raw_meta["comments_kept"] > new.raw_meta["comments_kept"]
    assert stored.content_hash != new.content_hash
    assert should_replace(_stored(stored), new) is False


def test_criterion_1_reddit_refetch_with_more_kept_comments_is_replaced() -> None:
    assert should_replace(_stored(_reddit(2)), _reddit(5)) is True


def test_criterion_2_tiktok_refetch_without_transcript_is_not_replaced() -> None:
    stored, new = _tiktok(TRANSCRIPT), _tiktok(None)
    assert stored.raw_meta["has_transcript"] is True
    assert should_replace(_stored(stored), new) is False


def test_criterion_2_stored_transcript_section_in_body_alone_blocks_the_downgrade() -> None:
    """Legacy rows may lack ``has_transcript``; the body's Transcript section counts."""
    stored = _stored(_tiktok(TRANSCRIPT))
    stored["raw_meta"].pop("has_transcript")
    assert "Transcript:" in stored["body"]
    assert should_replace(stored, _tiktok(None)) is False


def test_criterion_2_tiktok_refetch_that_adds_a_transcript_is_replaced() -> None:
    assert should_replace(_stored(_tiktok(None)), _tiktok(TRANSCRIPT)) is True


def test_criterion_2_tiktok_refetch_with_a_changed_transcript_is_replaced() -> None:
    stored = _stored(_tiktok(TRANSCRIPT))
    new = _tiktok(TRANSCRIPT + " Then Abraco for espresso.")
    assert should_replace(stored, new) is True


def test_equal_hash_refetch_is_a_no_op() -> None:
    row = _reddit(3)
    assert should_replace(_stored(row), row) is False


# --- prepare --stored and stats -------------------------------------------------------


def _write(path: Path, data: object) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def _prepare(tmp_path: Path, kind: str, *extra: str) -> tuple[int, str, dict[str, Any]]:
    out = tmp_path / "out"
    code = main(["--kind", kind, "--raw", str(tmp_path / "raw"), "--out", str(out), *extra])
    sql = "".join(p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql")))
    stats_path = out / "stats.json"
    stats = json.loads(stats_path.read_text(encoding="utf-8")) if stats_path.exists() else {}
    return code, sql, stats


def _tiktok_args(tmp_path: Path) -> list[str]:
    creators = _write(tmp_path / "creators.json", CREATORS)
    cafes = _write(tmp_path / "cafes.json", None)
    return ["--creators", str(creators), "--cafes", str(cafes)]


def test_criterion_3_reddit_downgrade_is_not_rendered_and_is_counted(tmp_path: Path) -> None:
    other = {**POST, "id": "r50new", "num_comments": 1}
    _write(tmp_path / "raw" / "a.json", {"post": POST, "comments": _comments(2)})
    _write(tmp_path / "raw" / "b.json", {"post": other, "comments": _comments(1)})
    stored = _write(tmp_path / "stored.json", [_stored(_reddit(5))])
    code, sql, stats = _prepare(tmp_path, "reddit", "--stored", str(stored))
    assert code == EXIT_OK
    assert f"/comments/{POST['id']}/" not in sql
    assert "/comments/r50new/" in sql
    assert stats["refused_downgrades"] == 1
    assert stats["documents"] == 1


def test_criterion_3_tiktok_downgrade_is_not_rendered_and_is_counted(tmp_path: Path) -> None:
    _write(tmp_path / "raw" / "a.json", {"aweme_detail": TIKTOK_ITEM})
    stored = _write(tmp_path / "stored.json", [_stored(_tiktok(TRANSCRIPT))])
    code, sql, stats = _prepare(
        tmp_path, "tiktok", *_tiktok_args(tmp_path), "--stored", str(stored)
    )
    assert code == EXIT_OK
    assert TIKTOK_ITEM["aweme_id"] not in sql
    assert stats["refused_downgrades"] == 1


def test_criterion_3_fuller_refetch_is_rendered_and_not_counted(tmp_path: Path) -> None:
    _write(tmp_path / "raw" / "a.json", {"post": POST, "comments": _comments(5)})
    stored = _write(tmp_path / "stored.json", [_stored(_reddit(2))])
    code, sql, stats = _prepare(tmp_path, "reddit", "--stored", str(stored))
    assert code == EXIT_OK
    assert f"/comments/{POST['id']}/" in sql
    assert stats["refused_downgrades"] == 0
    assert stats["documents"] == 1


def test_criterion_3_tiktok_with_new_transcript_is_rendered(tmp_path: Path) -> None:
    _write(tmp_path / "raw" / "a.json", {"aweme_detail": TIKTOK_ITEM, "transcript": TRANSCRIPT})
    stored = _write(tmp_path / "stored.json", [_stored(_tiktok(None))])
    code, sql, stats = _prepare(
        tmp_path, "tiktok", *_tiktok_args(tmp_path), "--stored", str(stored)
    )
    assert code == EXIT_OK
    assert TIKTOK_ITEM["aweme_id"] in sql
    assert stats["refused_downgrades"] == 0


def test_equal_hash_refetch_is_not_counted_as_refused(tmp_path: Path) -> None:
    _write(tmp_path / "raw" / "a.json", {"post": POST, "comments": _comments(3)})
    stored = _write(tmp_path / "stored.json", [_stored(_reddit(3))])
    code, _, stats = _prepare(tmp_path, "reddit", "--stored", str(stored))
    assert code == EXIT_OK
    assert stats["refused_downgrades"] == 0


@pytest.mark.parametrize("snapshot", [None, []])
def test_criterion_3_empty_snapshot_refuses_nothing(tmp_path: Path, snapshot: Any) -> None:
    _write(tmp_path / "raw" / "a.json", {"post": POST, "comments": _comments(2)})
    stored = _write(tmp_path / "stored.json", snapshot)
    code, sql, stats = _prepare(tmp_path, "reddit", "--stored", str(stored))
    assert code == EXIT_OK
    assert f"/comments/{POST['id']}/" in sql
    assert stats["refused_downgrades"] == 0


# --- CODEBASE.md note -----------------------------------------------------------------


def test_codebase_notes_the_empty_bodies_stats_rename() -> None:
    text = (ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    notes = [
        line
        for line in text.splitlines()
        if "skipped_empty_bodies" in line and "renamed" in line.lower()
    ]
    assert notes, "CODEBASE.md should note that stats key empty_bodies was renamed"
    assert any("`empty_bodies`" in line or " empty_bodies" in line for line in notes)
