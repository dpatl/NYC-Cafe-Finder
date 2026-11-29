"""Acceptance tests for task 54, criterion 1: ``prepare --allow-downgrade-urls``.

The never-downgrade guard (task 50) refuses a correct Reddit refetch that kept fewer
comments, and keeps refusing it forever. ``--allow-downgrade-urls <file>`` names the
urls (one per line) whose refetch must land anyway.

Chosen interface (through the CLI only; the render function's signature is left to
the implementer):

- ``python -m pipeline.harvest.prepare ... --allow-downgrade-urls <file>``. The file
  holds one url per line; blank lines and surrounding whitespace are ignored. A path
  that is not a file is a usage error (exit 2), like ``--stored``.
- A listed url is never refused by ``--stored`` and is rendered with an unguarded
  update variant: the ``on conflict`` update keeps the content-hash guard
  (``documents.content_hash is distinct from excluded.content_hash``) but not
  ``pipeline.harvest.sql.DOWNGRADE_GUARD``. A statement never mixes listed and
  unlisted urls. Unlisted urls keep the guard, and keep being refused by
  ``--stored``.
- ``stats.json`` gains ``allowed_downgrades``: the number of rendered rows that were
  rendered with the unguarded variant (listed urls present in the input). A listed
  url that is not in the input is not counted. Without the flag it is 0.

The optional merge mode from the spec is out of scope for these tests.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from pipeline.harvest.prepare import EXIT_OK, EXIT_USAGE, main
from pipeline.harvest.reddit import from_reddit_response
from tests.harvest_support import module

POST_A: dict[str, Any] = {
    "id": "r54aaa",
    "subreddit": "nyc",
    "title": "Laptop cafes?",
    "num_comments": 200,
}
POST_B: dict[str, Any] = {**POST_A, "id": "r54bbb", "title": "Quiet cafes?"}
URL_A = "https://www.reddit.com/r/nyc/comments/r54aaa/"
URL_B = "https://www.reddit.com/r/nyc/comments/r54bbb/"
HASH_GUARD = "documents.content_hash is distinct from excluded.content_hash"


def _guard() -> str:
    guard: str = module("pipeline.harvest.sql").DOWNGRADE_GUARD
    return guard


def _comments(post: dict[str, Any], n: int) -> list[dict[str, Any]]:
    return [
        {
            "id": f"{post['id']}c{i}",
            "body": f"Cafe number {i} has good wifi and outlets",
            "author": f"user{i}",
            "parent_id": f"t3_{post['id']}",
            "score": 100 - i,
        }
        for i in range(n)
    ]


def _stored(post: dict[str, Any], n: int) -> dict[str, Any]:
    row = from_reddit_response(post, _comments(post, n))
    exported = {
        "url": row.url,
        "body": row.body,
        "raw_meta": dict(row.raw_meta),
        "content_hash": row.content_hash,
    }
    loaded: dict[str, Any] = json.loads(json.dumps(exported))
    return loaded


def _write(path: Path, data: object) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def _allow_file(path: Path, *lines: str) -> Path:
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def _raw(tmp_path: Path, *posts: tuple[dict[str, Any], int]) -> None:
    for i, (post, n) in enumerate(posts):
        _write(tmp_path / "raw" / f"{i:02d}.json", {"post": post, "comments": _comments(post, n)})


def _prepare(tmp_path: Path, *extra: str) -> tuple[int, list[str], dict[str, Any]]:
    out = tmp_path / "out"
    code = main(["--kind", "reddit", "--raw", str(tmp_path / "raw"), "--out", str(out), *extra])
    statements = [p.read_text(encoding="utf-8") for p in sorted(out.glob("*.sql"))]
    stats_path = out / "stats.json"
    stats = json.loads(stats_path.read_text(encoding="utf-8")) if stats_path.exists() else {}
    return code, statements, stats


def _with(statements: list[str], url: str) -> list[str]:
    return [s for s in statements if url in s]


def _normalized(sql: str) -> str:
    return re.sub(r"\s+", " ", sql)


# --- rendering ------------------------------------------------------------------------


def test_criterion_1_listed_url_is_rendered_without_the_downgrade_guard(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2))
    allow = _allow_file(tmp_path / "allow.txt", URL_A)
    code, statements, _ = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    [statement] = _with(statements, URL_A)
    assert _normalized(_guard()) not in _normalized(statement)


def test_criterion_1_listed_url_keeps_the_content_hash_guard(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2))
    allow = _allow_file(tmp_path / "allow.txt", URL_A)
    code, statements, _ = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    [statement] = _with(statements, URL_A)
    assert "on conflict (url) do update" in statement
    assert HASH_GUARD in statement


def test_criterion_1_unlisted_urls_keep_the_downgrade_guard(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2), (POST_B, 2))
    allow = _allow_file(tmp_path / "allow.txt", URL_A)
    code, statements, _ = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    [statement] = _with(statements, URL_B)
    assert _normalized(_guard()) in _normalized(statement)
    assert HASH_GUARD in statement


def test_criterion_1_no_statement_mixes_listed_and_unlisted_urls(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2), (POST_B, 2))
    allow = _allow_file(tmp_path / "allow.txt", URL_A)
    code, statements, stats = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    assert stats["documents"] == 2
    assert not [s for s in statements if URL_A in s and URL_B in s]
    assert stats["statements"] == len(statements) == 2


def test_criterion_1_without_the_flag_every_url_keeps_the_guard(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2), (POST_B, 2))
    code, statements, stats = _prepare(tmp_path)
    assert code == EXIT_OK
    assert statements
    assert all(_normalized(_guard()) in _normalized(s) for s in statements)
    assert stats["allowed_downgrades"] == 0


def test_criterion_1_allow_file_ignores_blank_lines_and_whitespace(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2), (POST_B, 2))
    allow = _allow_file(tmp_path / "allow.txt", "", f"   {URL_A}  ", "", "\t")
    code, statements, stats = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    [listed] = _with(statements, URL_A)
    [unlisted] = _with(statements, URL_B)
    assert _normalized(_guard()) not in _normalized(listed)
    assert _normalized(_guard()) in _normalized(unlisted)
    assert stats["allowed_downgrades"] == 1


def test_criterion_1_missing_allow_file_is_a_usage_error(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2))
    code, statements, _ = _prepare(
        tmp_path, "--allow-downgrade-urls", str(tmp_path / "missing.txt")
    )
    assert code == EXIT_USAGE
    assert statements == []


# --- interplay with --stored and stats ------------------------------------------------


def test_criterion_1_listed_downgrade_is_rendered_not_refused(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2))
    stored = _write(tmp_path / "stored.json", [_stored(POST_A, 5)])
    allow = _allow_file(tmp_path / "allow.txt", URL_A)
    code, statements, stats = _prepare(
        tmp_path, "--stored", str(stored), "--allow-downgrade-urls", str(allow)
    )
    assert code == EXIT_OK
    assert len(_with(statements, URL_A)) == 1
    assert stats["refused_downgrades"] == 0
    assert stats["allowed_downgrades"] == 1
    assert stats["documents"] == 1


def test_criterion_1_unlisted_downgrade_is_still_refused(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_A, 2), (POST_B, 2))
    stored = _write(tmp_path / "stored.json", [_stored(POST_A, 5), _stored(POST_B, 5)])
    allow = _allow_file(tmp_path / "allow.txt", URL_A)
    code, statements, stats = _prepare(
        tmp_path, "--stored", str(stored), "--allow-downgrade-urls", str(allow)
    )
    assert code == EXIT_OK
    assert len(_with(statements, URL_A)) == 1
    assert _with(statements, URL_B) == []
    assert stats["refused_downgrades"] == 1
    assert stats["allowed_downgrades"] == 1
    assert stats["documents"] == 1


def test_criterion_1_listed_url_absent_from_input_is_not_counted(tmp_path: Path) -> None:
    _raw(tmp_path, (POST_B, 2))
    allow = _allow_file(tmp_path / "allow.txt", URL_A)
    code, statements, stats = _prepare(tmp_path, "--allow-downgrade-urls", str(allow))
    assert code == EXIT_OK
    assert _with(statements, URL_A) == []
    [unlisted] = _with(statements, URL_B)
    assert _normalized(_guard()) in _normalized(unlisted)
    assert stats["allowed_downgrades"] == 0


def test_criterion_1_prepare_docstring_documents_the_flag() -> None:
    doc = module("pipeline.harvest.prepare").__doc__ or ""
    assert "--allow-downgrade-urls" in doc
    assert "allowed_downgrades" in doc
