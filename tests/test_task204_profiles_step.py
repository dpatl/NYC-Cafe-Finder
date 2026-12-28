"""Acceptance tests for task 204, criterion 10: the ``profiles_refresh`` pipeline step.

Assumed interface (from the spec): ``pipeline/steps/profiles_refresh.py`` registers step
``profiles_refresh`` (picked up by ``discover_steps``). It calls
``ctx.client.rpc("refresh_cafe_profiles")`` and ``.execute()``, and returns
``StepResult(ok=True, summary="profiles: <n> (<inserted> new, <updated> changed, <unlinked>
unlinked)", data=<the returned counts>)``. A failure is reported as ``ok=False`` naming the
exception type only, never its message (repo convention).

Offline: the client is a hand-written fake; ``main`` is driven with ``client_factory``.
"""

from __future__ import annotations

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
STEP = "profiles_refresh"
SECRET = "sb-secret-service-key-profiles-0123456789"
ENV = {"SUPABASE_URL": "https://example.supabase.co", "SUPABASE_SERVICE_KEY": SECRET}
# Task 205 adds four work_friendly counts to the function's result; the step requires them.
WF_COUNTS = {
    "work_friendly_set_true": 0,
    "work_friendly_set_false": 0,
    "work_friendly_unchanged": 0,
    "work_friendly_evidence_lost": 0,
}
COUNTS = {
    "inserted": 2,
    "updated": 1,
    "unlinked": 1,
    "unchanged": 310,
    "profiles": 313,
    **WF_COUNTS,
}


class ProfilesRpcError(RuntimeError):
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
    result: Any = field(default_factory=lambda: dict(COUNTS))
    raise_on_rpc: Exception | None = None
    raise_on_execute: Exception | None = None
    calls: list[tuple[str, Any]] = field(default_factory=list)

    def rpc(self, name: str, params: Mapping[str, Any] | None = None, **_: Any) -> _Call:
        self.calls.append((name, dict(params or {})))
        if self.raise_on_rpc is not None:
            raise self.raise_on_rpc
        return _Call(self)

    def table(self, name: str) -> Any:
        raise AssertionError(f"profiles_refresh must not touch table {name!r} directly")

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


def test_task204_criterion_10_success_prints_one_json_line_with_counts(
    capsys: pytest.CaptureFixture[str],
) -> None:
    client = FakeClient()
    code, line = _run(client, capsys)
    assert code == EXIT_OK
    assert line["step"] == STEP
    assert line["ok"] is True
    assert line["data"] == COUNTS
    # Task 205 appends the work_friendly values set to this summary.
    assert line["summary"].startswith("profiles: 313 (2 new, 1 changed, 1 unlinked)")
    assert [name for name, _ in client.calls] == ["refresh_cafe_profiles"]
    assert client.calls[0][1] == {}


def test_task204_criterion_10_rerun_with_nothing_changed(
    capsys: pytest.CaptureFixture[str],
) -> None:
    counts = {
        "inserted": 0,
        "updated": 0,
        "unlinked": 0,
        "unchanged": 313,
        "profiles": 313,
        **WF_COUNTS,
    }
    code, line = _run(FakeClient(result=dict(counts)), capsys)
    assert code == EXIT_OK
    assert line["ok"] is True
    assert line["data"] == counts
    assert line["summary"].startswith("profiles: 313 (0 new, 0 changed, 0 unlinked)")


def test_task204_criterion_10_empty_database(capsys: pytest.CaptureFixture[str]) -> None:
    counts = {
        "inserted": 0,
        "updated": 0,
        "unlinked": 0,
        "unchanged": 0,
        "profiles": 0,
        **WF_COUNTS,
    }
    code, line = _run(FakeClient(result=dict(counts)), capsys)
    assert (code, line["ok"]) == (EXIT_OK, True)
    assert line["summary"].startswith("profiles: 0 (0 new, 0 changed, 0 unlinked)")


@pytest.mark.parametrize("where", ["rpc", "execute"])
def test_task204_criterion_10_raising_rpc_reports_exception_type_only(
    capsys: pytest.CaptureFixture[str], where: str
) -> None:
    error = ProfilesRpcError(f"permission denied detail-xyz {SECRET}")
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
    assert "ProfilesRpcError" in line["summary"]
    everything = captured.out + captured.err
    assert "detail-xyz" not in everything, "the exception message leaked"
    assert SECRET not in everything


def test_task204_criterion_10_failure_is_handled_by_the_step_not_the_cli(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """The step itself returns ok=False (no traceback on stderr from the CLI's catch-all)."""
    client = FakeClient(raise_on_execute=ProfilesRpcError("detail-xyz"))
    main(["run", STEP], env=dict(ENV), client_factory=Factory(client))
    err = capsys.readouterr().err
    assert "Traceback" not in err
    assert "Step raised" not in err


@pytest.mark.parametrize(
    "bad",
    [None, [], "not json", {"inserted": 1}],
    ids=["none", "list", "string", "missing-keys"],
)
def test_task204_criterion_10_malformed_rpc_result_is_not_ok(
    capsys: pytest.CaptureFixture[str], bad: object
) -> None:
    code, line = _run(FakeClient(result=bad), capsys)
    assert code == EXIT_STEP_FAILED
    assert line["ok"] is False


def test_task204_criterion_10_step_is_registered_and_listed() -> None:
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


def test_task204_spec_step_module_file_exists() -> None:
    assert (REPO_ROOT / "pipeline" / "steps" / "profiles_refresh.py").is_file()
