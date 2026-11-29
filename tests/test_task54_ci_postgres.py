"""Acceptance tests for task 54, criterion 2: CI runs the Postgres tests.

``tests/test_task54_postgres.py`` is marked ``postgres`` and skips unless
``TEST_DATABASE_URL`` is set, so a plain local ``uv run pytest`` stays green. These
plain tests make sure CI cannot skip it silently: ``ci.yml`` must start a postgres
service container and run pytest with ``TEST_DATABASE_URL`` set, and the driver and
marker must be declared.
"""

from __future__ import annotations

import tomllib
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
CI = ROOT / ".github" / "workflows" / "ci.yml"
ENV_VAR = "TEST_DATABASE_URL"


def _jobs() -> dict[str, dict[str, Any]]:
    data = yaml.safe_load(CI.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    jobs = data.get("jobs")
    assert isinstance(jobs, dict)
    return {str(k): v for k, v in jobs.items() if isinstance(v, dict)}


def _postgres_services(job: dict[str, Any]) -> list[dict[str, Any]]:
    services = job.get("services")
    if not isinstance(services, dict):
        return []
    return [
        s
        for s in services.values()
        if isinstance(s, dict) and str(s.get("image", "")).split(":")[0].endswith("postgres")
    ]


def _env(mapping: dict[str, Any]) -> dict[str, str]:
    env = mapping.get("env")
    return {str(k): str(v) for k, v in env.items()} if isinstance(env, dict) else {}


def _pytest_steps_with_url(job: dict[str, Any]) -> list[tuple[dict[str, Any], str]]:
    """``(step, TEST_DATABASE_URL value)`` for each pytest step that sees the variable."""
    found = []
    job_env = _env(job)
    for step in job.get("steps") or []:
        if not isinstance(step, dict) or "pytest" not in str(step.get("run", "")):
            continue
        env = {**job_env, **_env(step)}
        if ENV_VAR in env:
            found.append((step, env[ENV_VAR]))
    return found


def _postgres_jobs() -> list[tuple[str, dict[str, Any]]]:
    return [(name, job) for name, job in _jobs().items() if _postgres_services(job)]


def test_criterion_2_ci_defines_a_postgres_service_container() -> None:
    assert _postgres_jobs(), "no job in ci.yml has a postgres service container"


def test_criterion_2_ci_runs_pytest_with_test_database_url_next_to_the_service() -> None:
    jobs = _postgres_jobs()
    assert any(_pytest_steps_with_url(job) for _, job in jobs), (
        f"no job with a postgres service runs pytest with {ENV_VAR} set"
    )


def test_criterion_2_ci_database_url_is_a_throwaway_local_service_not_a_secret() -> None:
    urls = [url for _, job in _postgres_jobs() for _, url in _pytest_steps_with_url(job)]
    assert urls
    for url in urls:
        assert url.startswith(("postgresql://", "postgres://")), url
        assert "secrets." not in url, "CI postgres must use a throwaway password, not a secret"
        assert "supabase" not in url.lower(), "CI must never point at the live Supabase DB"
        assert "localhost" in url or "127.0.0.1" in url, url


def test_criterion_2_ci_postgres_step_does_not_deselect_the_postgres_tests() -> None:
    steps = [step for _, job in _postgres_jobs() for step, _ in _pytest_steps_with_url(job)]
    assert steps
    for step in steps:
        run = str(step.get("run", ""))
        assert "not postgres" not in run
        assert "test_task54_postgres" not in run or "--deselect" not in run


def test_criterion_2_ci_postgres_service_has_a_health_check() -> None:
    """Without one, pytest can start before the server accepts connections."""
    services = [s for _, job in _postgres_jobs() for s in _postgres_services(job)]
    assert services
    assert all("pg_isready" in str(s.get("options", "")) for s in services)


def _pyproject() -> dict[str, Any]:
    with (ROOT / "pyproject.toml").open("rb") as f:
        return tomllib.load(f)


def test_criterion_2_postgres_marker_is_registered() -> None:
    options = _pyproject()["tool"]["pytest"]["ini_options"]
    markers = [str(m) for m in options.get("markers", [])]
    assert any(m.split(":")[0].strip() == "postgres" for m in markers), markers


def test_criterion_2_psycopg_is_a_dev_dependency() -> None:
    dev = [str(d) for d in _pyproject()["dependency-groups"]["dev"]]
    assert any(d.startswith("psycopg") and not d.startswith("psycopg2") for d in dev), dev
    runtime = [str(d) for d in _pyproject()["project"]["dependencies"]]
    assert not any(d.startswith("psycopg") for d in runtime), "the driver is for tests only"
