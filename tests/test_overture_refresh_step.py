"""Tests of the ``overture_refresh`` step on a real parquet file (task 28; task 475).

Task 475 made the step land-only: it upserts ``overture_places`` and one ``harvest_requests``
row. What it must land is pinned in ``tests/test_task475_refresh_land_only.py``; this file
keeps the release setting, the DuckDB read, the command line and the dependency.

To stay offline, ``release_url`` is replaced (in ``overture_parquet`` and in the step module)
by a function that records the release and returns a glob over a local parquet fixture in
``tmp_path``; ``query_places`` is wrapped by a spy that records the glob it receives and
delegates to the real one. Sockets are blocked and DuckDB cannot install or load extensions.
"""

from __future__ import annotations

import importlib
import json
import os
import socket
import subprocess
import sys
import tomllib
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from pipeline.settings import Settings
from tests.overture_support import IN_BBOX_CAFE_IDS, offline_duckdb, write_places_parquet
from tests.task470_support import REQUESTS, FakeClient
from tests.task475_support import OVERTURE, landed, memory

REPO_ROOT = Path(__file__).resolve().parent.parent
STEP = "overture_refresh"
SECRET = "sb-secret-service-key-0123456789"
URL = "https://example.supabase.co"
PARQUET = "pipeline.places.overture_parquet"
STEP_MODULE = "pipeline.steps.overture_refresh"


@dataclass
class LocalSource:
    """Records what the step asked for and where it read from."""

    glob: str
    releases: list[str] = field(default_factory=list)
    globs: list[str] = field(default_factory=list)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    offline_duckdb(monkeypatch, tmp_path)
    monkeypatch.delenv("OVERTURE_RELEASE", raising=False)


def _parquet() -> Any:
    return importlib.import_module(PARQUET)


def _step_module() -> Any:
    return importlib.import_module(STEP_MODULE)


@pytest.fixture
def local_source(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[LocalSource]:
    parquet = _parquet()
    step_module = _step_module()
    directory = tmp_path / "overture" / "theme=places" / "type=place"
    write_places_parquet(directory, "new")
    source = LocalSource(glob=str(directory) + "/*")
    real_query = parquet.query_places

    def fake_release_url(release: str) -> str:
        source.releases.append(release)
        return source.glob

    def spy_query(con: Any, source_glob: str, bbox: Any) -> Iterator[dict[str, Any]]:
        source.globs.append(source_glob)
        return real_query(con, source_glob, bbox)  # type: ignore[no-any-return]

    for module in (parquet, step_module):
        monkeypatch.setattr(module, "release_url", fake_release_url, raising=False)
        monkeypatch.setattr(module, "query_places", spy_query, raising=False)
    yield source


def _run(client: Any) -> Any:
    from pipeline.steps import STEPS, StepContext, StepResult

    _step_module()
    assert STEP in STEPS, f"step {STEP!r} is not registered"
    settings = Settings(supabase_url=URL, supabase_service_key=SECRET)
    result = STEPS[STEP](StepContext(settings=settings, client=client))
    assert isinstance(result, StepResult)
    json.dumps(result.data, allow_nan=False)  # the CLI must be able to print it
    return result


def _client() -> Any:
    return FakeClient(memory(OVERTURE))


def test_spec_step_reads_only_the_local_glob(local_source: LocalSource) -> None:
    _run(_client())
    assert local_source.globs, "the step never called query_places"
    for glob in local_source.globs:
        assert glob == local_source.glob, glob
        assert not glob.startswith("s3://")


def test_task475_criterion_2_the_parquet_cafes_land(local_source: LocalSource) -> None:
    """Not the place outside the box, nor the two that are no cafes."""
    db = memory(OVERTURE)
    result = _run(FakeClient(db))
    assert result.ok, result.summary
    rows = landed(db, OVERTURE)
    assert set(rows) == IN_BBOX_CAFE_IDS
    assert rows["ov-abraco"]["name"] == "Abraco"
    assert rows["ov-abraco"]["raw"]["websites"] == ["https://abraconyc.com/"]


# Criterion 2: OVERTURE_RELEASE unset -> pinned default, reported in data.release.


def test_criterion_2_default_release_is_used_and_reported(local_source: LocalSource) -> None:
    assert "OVERTURE_RELEASE" not in os.environ
    db = memory(OVERTURE)
    result = _run(FakeClient(db))
    default = _parquet().DEFAULT_RELEASE
    assert result.data["release"] == default
    (request,) = db.tables[REQUESTS]
    assert default in json.dumps(request["query_or_params"])
    assert local_source.releases and set(local_source.releases) == {default}


def test_criterion_2_overture_release_env_overrides_the_default(
    local_source: LocalSource, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("OVERTURE_RELEASE", "2026-10-22.0")
    result = _run(_client())
    assert result.data["release"] == "2026-10-22.0"
    assert set(local_source.releases) == {"2026-10-22.0"}


# Criterion 6: registered and listed; run without settings exits 3.


def test_criterion_6_python_m_pipeline_list_includes_overture_refresh() -> None:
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
    assert "healthcheck" in proc.stdout.splitlines()


def test_criterion_6_run_without_settings_exits_3(capsys: pytest.CaptureFixture[str]) -> None:
    from pipeline.cli import main

    calls: list[Any] = []

    def factory(settings: Any) -> Any:
        calls.append(settings)
        return _client()

    assert main(["run", STEP], env={}, client_factory=factory) == 3
    assert calls == []
    assert "SUPABASE_SERVICE_KEY" in capsys.readouterr().err


# The service key never appears in output, on success or on failure.


@pytest.mark.parametrize("failing", [False, True])
def test_spec_key_never_appears_in_cli_output(
    local_source: LocalSource,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
    failing: bool,
) -> None:
    from pipeline.cli import main

    client = _client()
    if failing:

        def denied(_call: Any) -> bool:
            raise RuntimeError("denied for key " + SECRET)

        client.fail = denied
    summary = tmp_path / "summary.md"
    env = {"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": SECRET, "GITHUB_STEP_SUMMARY": str(summary)}
    code = main(["run", STEP], env=env, client_factory=lambda _s: client)
    out, err = capsys.readouterr()
    assert code == (1 if failing else 0), out + err
    line = json.loads(out.strip().splitlines()[-1])
    assert line["step"] == STEP
    assert line["ok"] is (not failing)
    for text in (out, err, summary.read_text(encoding="utf-8")):
        assert SECRET not in text


# Criterion 7 (offline part): duckdb is a bounded runtime dependency and locked.


def test_criterion_7_duckdb_is_a_bounded_runtime_dependency() -> None:
    project = tomllib.loads((REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    deps = [d.replace(" ", "") for d in project["project"]["dependencies"]]
    duck = [d for d in deps if d.lower().startswith("duckdb")]
    assert duck, f"duckdb missing from runtime dependencies: {deps}"
    assert ">=1.1" in duck[0] and "<2" in duck[0], duck[0]


def test_criterion_7_lockfile_lists_duckdb_for_the_project() -> None:
    lock = tomllib.loads((REPO_ROOT / "uv.lock").read_text(encoding="utf-8"))
    project = next(p for p in lock["package"] if p["name"] == "nyc-cafe-finder-pipeline")
    names = {d["name"] for d in project.get("dependencies", [])}
    assert "duckdb" in names, sorted(names)
