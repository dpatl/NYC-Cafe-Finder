"""Acceptance tests for task 32: ``python -m pipeline.harvest.prepare``.

Covers criterion 7 and the spec's ``.gitignore`` item. The CLI runs as a subprocess,
exactly as the agent will run it, on files in pytest tmp dirs.

Assumed input formats (the spec leaves them to the documented export query):

- ``--raw``: a directory of ``*.json`` files, each one raw response for ``--kind``:
  a scrapecreators ``reddit/post-comments`` response (``post`` + ``comments``) for
  ``reddit``, a ``tiktok/user-videos`` response (``aweme_list``) for ``tiktok``.
- ``--creators``: a JSON array of ``content_creators`` rows with ``id``,
  ``tiktok_handle``, ``instagram_handle`` (the live table's columns).

Outputs: numbered ``.sql`` files and ``stats.json`` in ``--out``; one JSON line on
stdout; exit code 2 when the raw directory is missing.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from tests.harvest_support import REDDIT_PERSONAL_VALUES, load_json
from tests.load_prep_support import all_literals, norm

REPO_ROOT = Path(__file__).resolve().parent.parent
CREATORS = [
    {"id": 11, "tiktok_handle": "wheretoworknyc", "instagram_handle": None},
    {"id": 1, "tiktok_handle": None, "instagram_handle": "newyorkespresso"},
]


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "pipeline.harvest.prepare", *args],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def _setup(tmp_path: Path, kind: str) -> tuple[Path, Path, Path]:
    raw = tmp_path / "raw"
    raw.mkdir()
    if kind == "reddit":
        (raw / "thread1.json").write_text(
            json.dumps(load_json("reddit_post_comments.json")), encoding="utf-8"
        )
    else:
        (raw / "page1.json").write_text(
            json.dumps(load_json("tiktok_user_videos.json")), encoding="utf-8"
        )
    creators = tmp_path / "creators.json"
    creators.write_text(json.dumps(CREATORS), encoding="utf-8")
    return raw, creators, tmp_path / "out"


def _args(kind: str, raw: Path, creators: Path, out: Path) -> list[str]:
    args = ["--kind", kind, "--raw", str(raw), "--creators", str(creators), "--out", str(out)]
    if kind in ("tiktok", "instagram"):
        # Task 45: --cafes is required for the social kinds (null means no names).
        cafes = creators.parent / "cafes.json"
        if not cafes.exists():
            cafes.write_text("null", encoding="utf-8")
        args += ["--cafes", str(cafes)]
    return args


def _sql_files(out: Path) -> list[Path]:
    return sorted(out.glob("*.sql"))


def test_criterion_7_reddit_writes_sql_and_stats_and_one_json_line(tmp_path: Path) -> None:
    raw, creators, out = _setup(tmp_path, "reddit")
    result = _run(*_args("reddit", raw, creators, out))
    assert result.returncode == 0, result.stderr
    lines = [line for line in result.stdout.splitlines() if line.strip()]
    assert len(lines) == 1
    summary = json.loads(lines[0])
    assert isinstance(summary, dict)
    files = _sql_files(out)
    assert files, "no .sql files written"
    assert all(f.stem.isdigit() for f in files), [f.name for f in files]
    stats = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert isinstance(stats, dict)
    sql = "\n".join(f.read_text(encoding="utf-8") for f in files)
    assert "on conflict (url) do update" in norm(sql)
    assert "https://www.reddit.com/r/AskNYC/comments/1q2w3e4/" in all_literals([sql])


def test_criterion_7_reddit_output_has_no_usernames(tmp_path: Path) -> None:
    raw, creators, out = _setup(tmp_path, "reddit")
    result = _run(*_args("reddit", raw, creators, out))
    assert result.returncode == 0, result.stderr
    produced = result.stdout + "".join(p.read_text(encoding="utf-8") for p in sorted(out.iterdir()))
    for value in REDDIT_PERSONAL_VALUES:
        assert value not in produced


def test_criterion_7_tiktok_resolves_creator_ids(tmp_path: Path) -> None:
    raw, creators, out = _setup(tmp_path, "tiktok")
    result = _run(*_args("tiktok", raw, creators, out))
    assert result.returncode == 0, result.stderr
    sql = "\n".join(f.read_text(encoding="utf-8") for f in _sql_files(out))
    literals = all_literals([sql])
    assert "https://www.tiktok.com/@wheretoworknyc/photo/7712591503838776589" in literals
    assert "https://www.tiktok.com/@wheretoworknyc/video/7713000000000000001" in literals
    assert "11" in norm(sql)


def test_criterion_7_rerun_writes_identical_files(tmp_path: Path) -> None:
    raw, creators, out = _setup(tmp_path, "reddit")
    assert _run(*_args("reddit", raw, creators, out)).returncode == 0
    first = {f.name: f.read_text(encoding="utf-8") for f in _sql_files(out)}
    assert _run(*_args("reddit", raw, creators, out)).returncode == 0
    second = {f.name: f.read_text(encoding="utf-8") for f in _sql_files(out)}
    assert first == second


def test_criterion_7_missing_raw_dir_exits_2(tmp_path: Path) -> None:
    _, creators, out = _setup(tmp_path, "reddit")
    result = _run(*_args("reddit", tmp_path / "nope", creators, out))
    assert result.returncode == 2
    assert not out.exists() or not _sql_files(out)


def test_criterion_7_unknown_kind_is_a_usage_error(tmp_path: Path) -> None:
    raw, creators, out = _setup(tmp_path, "reddit")
    result = _run(*_args("myspace", raw, creators, out))
    assert result.returncode == 2


def test_spec_prepare_docstring_documents_creators_export_query() -> None:
    import importlib

    doc = importlib.import_module("pipeline.harvest.prepare").__doc__ or ""
    assert "json_agg" in doc
    assert "content_creators" in doc


def test_spec_gitignore_blocks_scratch_and_raw_json() -> None:
    lines = {
        line.strip() for line in (REPO_ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    }
    assert "scratch/" in lines
    assert "*.raw.json" in lines
