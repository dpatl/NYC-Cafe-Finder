"""Task 449: the owner stopped YouTube search on 2026-12-30 (robots.txt disallows /results).

The CLI must make no request for an unsaved query, the default getter must refuse without
opening a connection, and searches saved before the stop are still read.
"""

from __future__ import annotations

import contextlib
import io
import socket
import urllib.request
from pathlib import Path
from typing import Any

import pytest

from tests.youtube_support import PAGE, TODAY, FakeGet, lines, ok, run, write_cafes, youtube


@pytest.fixture
def no_network(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    opened: list[str] = []

    def refuse(*args: Any, **kwargs: Any) -> Any:
        opened.append(repr(args))
        raise AssertionError("a network connection was opened")

    monkeypatch.setattr(socket, "create_connection", refuse)
    monkeypatch.setattr(urllib.request, "urlopen", refuse)
    return opened


def _main_default(argv: list[str]) -> tuple[int, str, str]:
    stdout, stderr = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        code = youtube().main(argv, today=TODAY)
    return int(code), stdout.getvalue(), stderr.getvalue()


def test_criterion_1_unsaved_query_makes_no_request_and_exits_2(
    tmp_path: Path, no_network: list[str]
) -> None:
    argv = [
        "--query",
        "nyc cafe",
        "--cafes",
        str(write_cafes(tmp_path)),
        "--out",
        str(tmp_path / "o"),
    ]
    code, stdout, stderr = _main_default(argv)
    assert code == 2
    assert "stopped by the owner" in stderr and "robots.txt" in stderr
    assert stdout == ""
    assert no_network == []
    assert not (tmp_path / "o").exists(), "nothing is written when the run is refused"


def test_criterion_2_default_getter_refuses_without_a_connection(no_network: list[str]) -> None:
    module = youtube()
    with pytest.raises(module.SearchStoppedError):
        module.default_http_get("https://www.youtube.com/results?search_query=x", {}, 1)
    with pytest.raises(module.SearchStoppedError):
        module.fetch_search("nyc cafe")
    assert no_network == []


def test_criterion_3_saved_searches_are_still_read(tmp_path: Path, no_network: list[str]) -> None:
    cafes = write_cafes(tmp_path)
    out = tmp_path / "o"
    code, _, _ = run(FakeGet(default=ok(PAGE)), cafes, out, "nyc cafe")
    assert code == 0
    before = lines(out)
    (out / "observations.jsonl").unlink()
    code, stdout, _ = _main_default(
        ["--query", "nyc cafe", "--cafes", str(cafes), "--out", str(out)]
    )
    assert code == 0
    assert '"requests": 0' in stdout
    assert lines(out) == before
    assert no_network == []


def test_criterion_4_decision_is_recorded() -> None:
    root = Path(__file__).resolve().parents[1]
    claude = (root / "CLAUDE.md").read_text(encoding="utf-8")
    codebase = (root / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    assert "YouTube search stopped (2026-12-30)" in claude
    assert "Stopped by the owner on 2026-12-30" in codebase
