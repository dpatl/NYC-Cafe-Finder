"""Acceptance tests for task 372, criterion 6: the ``creators_link`` pipeline step.

Assumed interface (from the spec): ``pipeline/steps/creators_link.py`` registers step
``creators_link`` (picked up by ``discover_steps``). It calls
``ctx.client.rpc("link_creator_documents")`` and ``.execute()``; the function returns the
number of documents it linked (PostgREST gives a bare integer as ``data``). The step returns
``StepResult(ok=True, summary="linked N documents", data={"linked": N})``. An rpc error is
``ok=False`` with a one-line summary that names the exception type only, never its message
(repo convention, as ``profiles_refresh``).

Offline: the client is a hand-written fake; ``main`` is driven with ``client_factory``. The
database side (the function itself) is in ``tests/test_task372_creator_links_postgres.py``.
"""

from __future__ import annotations

import importlib
import json
import os
import subprocess
import sys
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from pipeline.cli import EXIT_OK, EXIT_STEP_FAILED, main
from pipeline.settings import Settings

REPO_ROOT = Path(__file__).resolve().parent.parent
STEP = "creators_link"
FUNCTION = "link_creator_documents"
SECRET = "sb-secret-service-key-creators-0123456789"
ENV = {"SUPABASE_URL": "https://example.supabase.co", "SUPABASE_SERVICE_KEY": SECRET}


class LinkRpcError(RuntimeError):
    """Raised by the fake; its message must never reach the output."""


@dataclass
class _Response:
    data: Any


@dataclass
class _Call:
    client: FakeClient

    def execute(self) -> _Response:
        if self.client.raise_on_execute is not None:
            raise self.client.raise_on_execute
        return _Response(self.client.result)


@dataclass
class FakeClient:
    result: Any = 3
    raise_on_rpc: Exception | None = None
    raise_on_execute: Exception | None = None
    calls: list[tuple[str, Any]] = field(default_factory=list)

    def rpc(self, name: str, params: Mapping[str, Any] | None = None, **_: Any) -> _Call:
        self.calls.append((name, dict(params or {})))
        if self.raise_on_rpc is not None:
            raise self.raise_on_rpc
        return _Call(self)

    def table(self, name: str) -> Any:
        raise AssertionError(f"creators_link must not touch table {name!r} directly")

    from_ = table


@dataclass
class Factory:
    client: FakeClient
    settings: list[Settings] = field(default_factory=list)

    def __call__(self, settings: Settings) -> Any:
        self.settings.append(settings)
        return self.client


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)


def _run(client: FakeClient, capsys: pytest.CaptureFixture[str]) -> tuple[int, dict[str, Any]]:
    code = main(["run", STEP], env=dict(ENV), client_factory=Factory(client))
    out = capsys.readouterr().out
    lines = [line for line in out.splitlines() if line.strip()]
    assert len(lines) == 1, f"expected one JSON line on stdout, got {out!r}"
    return code, json.loads(lines[0])


def _step_fn() -> Any:
    from pipeline.steps import STEPS, discover_steps

    discover_steps()
    assert STEP in STEPS, f"step {STEP!r} is not registered"
    return STEPS[STEP]


def _context(client: FakeClient) -> Any:
    from pipeline.steps import StepContext

    settings = Settings(supabase_url=ENV["SUPABASE_URL"], supabase_service_key=SECRET)
    return StepContext(settings=settings, client=client)  # type: ignore[arg-type]


# --- criterion 6: listed ---------------------------------------------------------------------


def test_task372_criterion_6_step_module_file_exists() -> None:
    assert (REPO_ROOT / "pipeline" / "steps" / "creators_link.py").is_file()


def test_task372_criterion_6_python_m_pipeline_list_shows_creators_link() -> None:
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in {"SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"}
    }
    proc = subprocess.run(
        [sys.executable, "-m", "pipeline", "list"],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert STEP in proc.stdout.splitlines()


def test_task372_criterion_6_registered_by_discovery_not_by_hand_import() -> None:
    """Registered "like the others": a module in pipeline/steps, no hand-written import."""
    init = (REPO_ROOT / "pipeline" / "steps" / "__init__.py").read_text(encoding="utf-8")
    assert "import pipeline.steps.creators_link" not in init
    assert "from pipeline.steps.creators_link" not in init
    module = importlib.import_module("pipeline.steps.creators_link")
    assert module is not None
    assert _step_fn() is not None


# --- criterion 6: fake client returning 3 --------------------------------------------------


def test_task372_criterion_6_fake_client_returning_3_gives_ok_and_linked_3() -> None:
    client = FakeClient(result=3)
    result = _step_fn()(_context(client))
    assert result.ok is True
    assert result.data == {"linked": 3}
    assert result.summary == "linked 3 documents"
    assert [name for name, _ in client.calls] == [FUNCTION]
    assert client.calls[0][1] == {}, "link_creator_documents() takes no arguments"


def test_task372_criterion_6_cli_prints_one_json_line(capsys: pytest.CaptureFixture[str]) -> None:
    code, line = _run(FakeClient(result=3), capsys)
    assert code == EXIT_OK
    assert line["step"] == STEP
    assert line["ok"] is True
    assert line["data"] == {"linked": 3}
    assert line["summary"] == "linked 3 documents"


def test_task372_criterion_4_rerun_linking_nothing_is_still_ok(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """A second run finds nothing to link: 0 is a success, not a failure."""
    code, line = _run(FakeClient(result=0), capsys)
    assert (code, line["ok"]) == (EXIT_OK, True)
    assert line["data"] == {"linked": 0}
    assert line["summary"] == "linked 0 documents"


def test_task372_criterion_6_live_count_today_is_zero_and_ok() -> None:
    """Live on 2026-12-29 no unlinked document matches a creator, so the first run links 0."""
    result = _step_fn()(_context(FakeClient(result=0)))
    assert result.ok is True
    assert result.data == {"linked": 0}


def test_task372_criterion_6_large_count_reported_exactly() -> None:
    result = _step_fn()(_context(FakeClient(result=338)))
    assert (result.ok, result.data, result.summary) == (
        True,
        {"linked": 338},
        "linked 338 documents",
    )


# --- criterion 6: rpc error ------------------------------------------------------------------


@pytest.mark.parametrize("where", ["rpc", "execute"])
def test_task372_criterion_6_rpc_error_gives_ok_false_with_one_line_summary(
    capsys: pytest.CaptureFixture[str], where: str
) -> None:
    error = LinkRpcError(f"permission denied for function link\ndetail-xyz {SECRET}")
    client = (
        FakeClient(raise_on_rpc=error) if where == "rpc" else FakeClient(raise_on_execute=error)
    )
    code = main(["run", STEP], env=dict(ENV), client_factory=Factory(client))
    captured = capsys.readouterr()
    lines = [line for line in captured.out.splitlines() if line.strip()]
    assert len(lines) == 1, captured.out
    line = json.loads(lines[0])
    assert code == EXIT_STEP_FAILED
    assert line["ok"] is False
    summary = line["summary"]
    assert isinstance(summary, str) and summary.strip()
    assert "\n" not in summary and "\r" not in summary, "summary must be one line"
    assert "LinkRpcError" in summary
    everything = captured.out + captured.err
    assert "detail-xyz" not in everything, "the exception message leaked"
    assert SECRET not in everything


def test_task372_criterion_6_rpc_error_is_handled_by_the_step_not_the_cli() -> None:
    """The step itself returns ok=False; it does not raise into the CLI's catch-all."""
    result = _step_fn()(_context(FakeClient(raise_on_execute=LinkRpcError("detail-xyz"))))
    assert result.ok is False
    assert "\n" not in result.summary
    assert "detail-xyz" not in result.summary


@pytest.mark.parametrize(
    "bad",
    [None, "3", "three", True, False, [], {"linked": 3}, 2.5, -1],
    ids=["none", "numeric-string", "string", "true", "false", "list", "dict", "float", "negative"],
)
def test_task372_criterion_6_malformed_rpc_result_is_not_ok(bad: object) -> None:
    """The function returns a non-negative integer; anything else is reported, not trusted.

    ``True`` is an ``int`` in Python, so a bare ``isinstance(x, int)`` check would pass it.
    """
    result = _step_fn()(_context(FakeClient(result=bad)))
    assert result.ok is False, f"{bad!r} must not be reported as a link count"
    assert "\n" not in result.summary


# --- criterion 7 (docs part of the spec) ------------------------------------------------------


def test_task372_spec_codebase_lists_step_and_function() -> None:
    text = (REPO_ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    assert "creators_link" in text, "factory/CODEBASE.md step list must name creators_link"
    assert "link_creator_documents" in text, "factory/CODEBASE.md schema must name the function"
