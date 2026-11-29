"""Acceptance tests for task 28: the ``overture_refresh`` pipeline step.

Public interface assumed (from the task spec):

- ``pipeline.steps.overture_refresh`` registers step ``overture_refresh``
  (``pipeline.cli`` imports it). The step reads ``OVERTURE_RELEASE`` from the
  environment (default ``pipeline.places.overture_parquet.DEFAULT_RELEASE``), turns
  it into a source glob with ``release_url``, reads places with ``query_places``,
  reads existing ``cafes`` and ``cafe_sources`` rows through ``ctx.client``, builds
  the plan with ``build_plan``, writes it with ``apply_plan`` and returns
  ``StepResult`` with ``data`` holding ``release``, ``stats`` and ``written``.

To stay offline, ``release_url`` is replaced (in ``overture_parquet`` and, if the
step imported the name, in the step module) by a function that records the release
and returns a glob over a local parquet fixture in ``tmp_path``; ``query_places`` is
wrapped by a spy that records the glob it receives and delegates to the real one.
The client is the stateful ``tests.overture_support.FakeDB``. Sockets are blocked
and DuckDB cannot install or load extensions.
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
from tests.overture_support import (
    IN_BBOX_CAFE_IDS,
    NEW_CAFE_IDS,
    REVIEW_ID,
    FakeDB,
    existing_cafe_row,
    fail_reviews_with,
    offline_duckdb,
    write_places_parquet,
)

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


def _ctx(client: Any) -> Any:
    from pipeline.steps import StepContext

    settings = Settings(supabase_url=URL, supabase_service_key=SECRET)
    return StepContext(settings=settings, client=client)


def _run(client: Any) -> Any:
    from pipeline.steps import STEPS, StepResult

    _step_module()
    assert STEP in STEPS, f"step {STEP!r} is not registered"
    result = STEPS[STEP](_ctx(client))
    assert isinstance(result, StepResult)
    json.dumps(result.data, allow_nan=False)  # the CLI must be able to print it
    return result


# Step behaviour: local glob only, plan from existing rows, data shape.


def test_spec_step_reads_only_the_local_glob(local_source: LocalSource) -> None:
    _run(FakeDB())
    assert local_source.globs, "the step never called query_places"
    for glob in local_source.globs:
        assert glob == local_source.glob, glob
        assert not glob.startswith("s3://")


def test_spec_step_loads_fixture_into_empty_db(local_source: LocalSource) -> None:
    db = FakeDB()
    result = _run(db)
    assert result.ok, result.summary
    assert {"release", "stats", "written"} <= set(result.data)
    assert {r["name"] for r in db.rows("cafes")} == {
        "Abraco",
        "Sunset Park Cafe",
        "Harlem Tea Room",
        "Flushing Boba",
    }
    sources = {r["source_id"]: r for r in db.rows("cafe_sources")}
    assert set(sources) == IN_BBOX_CAFE_IDS
    assert all(sources[i]["cafe_id"] is not None for i in NEW_CAFE_IDS)
    assert sources[REVIEW_ID].get("cafe_id") is None
    assert [r["source_id"] for r in db.rows("cafe_match_reviews")] == [REVIEW_ID]
    stats = result.data["stats"]
    assert isinstance(stats, dict)
    assert stats["new_cafes"] == 4
    assert stats["review_queue"] == 1


def test_spec_step_builds_plan_with_existing_cafes_and_links(local_source: LocalSource) -> None:
    db = FakeDB()
    # 1500 far-away cafes first: the matching cafe sits past the first 1000 rows,
    # so the step must page through ``cafes`` (PostgREST caps a response at 1000).
    db.seed(
        "cafes",
        [
            existing_cafe_row(i, f"Filler Deli {i}", 40.50 + i * 1e-5, -74.25)
            for i in range(1, 1501)
        ],
    )
    db.seed("cafes", [existing_cafe_row(1600, "Abraco", 40.7270, -73.9862)])
    db.seed("cafes", [existing_cafe_row(1700, "Harlem Tea Room", 40.8110, -73.9460)])
    db.seed(
        "cafe_sources",
        [
            {
                "id": 1,
                "source": "overture",
                "source_id": "ov-tea",
                "cafe_id": 1700,
                "name": "Harlem Tea Room",
                "confidence": 0.9,
                "raw": {},
            }
        ],
    )
    db.next_ids["cafe_sources"] = 2

    result = _run(db)
    assert result.ok, result.summary
    linked = {r["source_id"]: r.get("cafe_id") for r in db.rows("cafe_sources")}
    assert linked["ov-abraco"] == 1600
    assert linked["ov-tea"] == 1700
    names = [r["name"] for r in db.rows("cafes") if r["id"] > 1700]
    assert sorted(names) == ["Flushing Boba", "Sunset Park Cafe"]
    stats = result.data["stats"]
    assert isinstance(stats, dict)
    assert stats["accept"] == 1
    assert stats["linked_refresh"] == 1
    assert stats["new_cafes"] == 2


# Criterion 2: OVERTURE_RELEASE unset -> pinned default, reported in data.release.


def test_criterion_2_default_release_is_used_and_reported(local_source: LocalSource) -> None:
    assert "OVERTURE_RELEASE" not in os.environ
    result = _run(FakeDB())
    default = _parquet().DEFAULT_RELEASE
    assert result.data["release"] == default
    assert local_source.releases and set(local_source.releases) == {default}


def test_criterion_2_overture_release_env_overrides_the_default(
    local_source: LocalSource, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("OVERTURE_RELEASE", "2026-10-22.0")
    result = _run(FakeDB())
    assert result.data["release"] == "2026-10-22.0"
    assert set(local_source.releases) == {"2026-10-22.0"}


# Criterion 4: one failing batch -> ok=false, exception type only, others applied.


def test_criterion_4_failing_batch_reports_type_only_and_applies_others(
    local_source: LocalSource,
) -> None:
    db = FakeDB()
    db.fail_rules.append(fail_reviews_with("server said: secret-response-text " + SECRET))
    result = _run(db)
    assert result.ok is False
    reported = result.summary + json.dumps(result.data, default=str)
    assert "FakeWriteError" in reported
    assert "secret-response-text" not in reported
    assert SECRET not in reported
    assert len(db.rows("cafes")) == 4
    assert {r["source_id"] for r in db.rows("cafe_sources")} == IN_BBOX_CAFE_IDS


# Criterion 5: a second run against the persisted state adds nothing.


def test_criterion_5_second_run_creates_no_cafes_and_no_reviews(local_source: LocalSource) -> None:
    db = FakeDB()
    first = _run(db)
    assert first.ok, first.summary
    cafes, sources, reviews = (
        len(db.rows(t)) for t in ("cafes", "cafe_sources", "cafe_match_reviews")
    )
    assert (cafes, sources, reviews) == (4, 5, 1)

    second = _run(db)
    assert second.ok, second.summary
    assert len(db.rows("cafes")) == cafes
    assert len(db.rows("cafe_match_reviews")) == reviews
    assert len(db.rows("cafe_sources")) == sources
    stats = second.data["stats"]
    assert isinstance(stats, dict)
    assert stats["new_cafes"] == 0
    assert stats["review_queue"] == 0
    assert stats["linked_refresh"] == 5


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
        return FakeDB()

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

    db = FakeDB()
    if failing:
        db.fail_rules.append(fail_reviews_with("denied for key " + SECRET))
    summary = tmp_path / "summary.md"
    env = {"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": SECRET, "GITHUB_STEP_SUMMARY": str(summary)}
    client: Any = db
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
