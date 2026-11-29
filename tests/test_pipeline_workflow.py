"""Acceptance tests for task 4: scheduled GitHub Actions workflow that runs pipeline steps."""

from __future__ import annotations

import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "pipeline.yml"
EXPECTED_SUPABASE_URL = "https://uxyvxepuscjnqdboptzg.supabase.co"
SECRET_REF = re.compile(r"^\$\{\{\s*secrets\.SUPABASE_SERVICE_KEY\s*\}\}$")


def _workflow_text() -> str:
    assert WORKFLOW_PATH.is_file(), f"{WORKFLOW_PATH.relative_to(REPO_ROOT)} does not exist"
    return WORKFLOW_PATH.read_text(encoding="utf-8")


def _workflow() -> dict[Any, Any]:
    data = yaml.safe_load(_workflow_text())
    assert isinstance(data, dict), "pipeline.yml does not parse to a mapping"
    return data


def _triggers() -> dict[str, Any]:
    wf = _workflow()
    # YAML 1.1 parses the bare key `on` as boolean True.
    raw = wf["on"] if "on" in wf else wf.get(True)
    assert raw is not None, "workflow has no `on` triggers"
    if isinstance(raw, str):
        return {raw: None}
    if isinstance(raw, list):
        return {str(t): None for t in raw}
    assert isinstance(raw, dict)
    return {str(k): v for k, v in raw.items()}


def _jobs() -> dict[str, Any]:
    jobs = _workflow().get("jobs")
    assert isinstance(jobs, dict) and jobs, "workflow has no jobs"
    return {str(k): v for k, v in jobs.items()}


def _the_job() -> dict[str, Any]:
    jobs = _jobs()
    assert len(jobs) == 1, f"expected exactly one job, found {sorted(jobs)}"
    job = next(iter(jobs.values()))
    assert isinstance(job, dict)
    return job


def _steps() -> list[dict[str, Any]]:
    steps: list[dict[str, Any]] = []
    for job in _jobs().values():
        assert isinstance(job, dict)
        for s in job.get("steps") or []:
            if isinstance(s, dict):
                steps.append(s)
    assert steps, "workflow has no steps"
    return steps


def _run_values() -> list[str]:
    return [str(s["run"]) for s in _steps() if "run" in s]


def _env_maps() -> Iterator[dict[str, Any]]:
    """Every `env:` mapping in the workflow: top level, job level and step level."""
    wf = _workflow()
    if isinstance(wf.get("env"), dict):
        yield wf["env"]
    for job in _jobs().values():
        assert isinstance(job, dict)
        if isinstance(job.get("env"), dict):
            yield job["env"]
        for s in job.get("steps") or []:
            if isinstance(s, dict) and isinstance(s.get("env"), dict):
                yield s["env"]


def _env_values(name: str) -> list[str]:
    return [str(env[name]) for env in _env_maps() if name in env]


def _crons() -> list[str]:
    schedule = _triggers().get("schedule")
    assert isinstance(schedule, list), f"schedule is {schedule!r}, expected a list"
    crons = [
        str(entry["cron"]) for entry in schedule if isinstance(entry, dict) and "cron" in entry
    ]
    return crons


# Criterion 1: pipeline.yml parses as YAML; triggers are exactly schedule and workflow_dispatch.


def test_criterion_1_workflow_parses_as_yaml() -> None:
    assert isinstance(_workflow(), dict)


def test_criterion_1_triggers_are_exactly_schedule_and_workflow_dispatch() -> None:
    assert set(_triggers()) == {"schedule", "workflow_dispatch"}


def test_criterion_1_no_pull_request_or_push_trigger() -> None:
    triggers = _triggers()
    for forbidden in ("pull_request", "pull_request_target", "push"):
        assert forbidden not in triggers, f"{forbidden} trigger on a workflow that carries a secret"


# Criterion 2: exactly one cron entry, five fields, minute field not `0`.


def test_criterion_2_exactly_one_cron_entry() -> None:
    schedule = _triggers()["schedule"]
    assert isinstance(schedule, list) and len(schedule) == 1, f"schedule is {schedule!r}"
    assert len(_crons()) == 1


def test_criterion_2_cron_has_five_fields() -> None:
    (cron,) = _crons()
    assert len(cron.split()) == 5, f"cron {cron!r} does not have five fields"


def test_criterion_2_cron_minute_is_not_zero() -> None:
    (cron,) = _crons()
    minute = cron.split()[0]
    assert minute not in ("0", "00"), f"cron {cron!r} runs on the hour"


def test_spec_cron_is_daily_at_09_17_utc() -> None:
    assert _crons() == ["17 9 * * *"]


# Criterion 3: workflow_dispatch has an input `step` whose default is `healthcheck`.


def test_criterion_3_dispatch_input_step_defaults_to_healthcheck() -> None:
    dispatch = _triggers()["workflow_dispatch"]
    assert isinstance(dispatch, dict), "workflow_dispatch has no inputs"
    inputs = dispatch.get("inputs")
    assert isinstance(inputs, dict) and "step" in inputs, "workflow_dispatch has no `step` input"
    step_input = inputs["step"]
    assert isinstance(step_input, dict)
    assert step_input.get("default") == "healthcheck"


def test_spec_dispatch_input_step_is_a_string() -> None:
    dispatch = _triggers()["workflow_dispatch"]
    assert isinstance(dispatch, dict)
    assert dispatch["inputs"]["step"].get("type", "string") == "string"


# Criterion 4: permissions {contents: read}; concurrency group set, cancel-in-progress false.


def test_criterion_4_permissions_contents_read_only() -> None:
    assert _workflow().get("permissions") == {"contents": "read"}


def test_criterion_4_concurrency_group_set_and_not_cancelling() -> None:
    concurrency = _workflow().get("concurrency")
    assert isinstance(concurrency, dict), f"concurrency is {concurrency!r}, expected a mapping"
    group = concurrency.get("group")
    assert isinstance(group, str) and group.strip(), "concurrency.group is not set"
    assert concurrency.get("cancel-in-progress") is False


# Criterion 5: the job runs on ubuntu-latest with timeout-minutes between 1 and 60.


def test_criterion_5_job_runs_on_ubuntu_latest() -> None:
    assert _the_job().get("runs-on") == "ubuntu-latest"


def test_criterion_5_job_timeout_between_1_and_60_minutes() -> None:
    timeout = _the_job().get("timeout-minutes")
    assert isinstance(timeout, int) and not isinstance(timeout, bool), (
        f"timeout-minutes is {timeout!r}, expected an integer"
    )
    assert 1 <= timeout <= 60


def test_spec_job_is_named_run() -> None:
    assert list(_jobs()) == ["run"]


# Criterion 6: some run contains `uv sync --frozen`; some run contains `python -m pipeline run`.


def test_criterion_6_step_runs_uv_sync_frozen() -> None:
    assert any("uv sync --frozen" in run for run in _run_values()), (
        f"no step runs `uv sync --frozen`; run values: {_run_values()}"
    )


def test_criterion_6_step_runs_pipeline_cli() -> None:
    assert any("python -m pipeline run" in run for run in _run_values()), (
        f"no step runs `python -m pipeline run`; run values: {_run_values()}"
    )


def test_spec_step_name_reaches_cli_through_env() -> None:
    # The dispatch input must reach the script via an env var, not ${{ }} interpolation.
    cli_steps = [s for s in _steps() if "python -m pipeline run" in str(s.get("run", ""))]
    assert cli_steps, "no step runs the pipeline CLI"
    for s in cli_steps:
        assert "$STEP" in str(s["run"]) or "${STEP}" in str(s["run"]), (
            f"CLI step does not pass $STEP: {s['run']!r}"
        )
    step_values = _env_values("STEP")
    assert step_values, "no env entry named STEP"
    assert all("inputs.step" in v for v in step_values), f"STEP env values: {step_values}"
    assert all("healthcheck" in v for v in step_values), (
        f"STEP does not fall back to healthcheck on schedule: {step_values}"
    )


# Criterion 7: SUPABASE_SERVICE_KEY only from secrets.SUPABASE_SERVICE_KEY; SUPABASE_URL fixed.


def test_criterion_7_service_key_set_only_from_secret() -> None:
    values = _env_values("SUPABASE_SERVICE_KEY")
    assert values, "SUPABASE_SERVICE_KEY is not set in any env"
    for value in values:
        assert SECRET_REF.match(value.strip()), (
            "SUPABASE_SERVICE_KEY is not set from secrets.SUPABASE_SERVICE_KEY"
        )


def test_criterion_7_only_secret_referenced_is_service_key() -> None:
    refs = set(re.findall(r"secrets\.([A-Za-z0-9_]+)", _workflow_text()))
    assert refs == {"SUPABASE_SERVICE_KEY"}, f"secrets referenced: {sorted(refs)}"


def test_criterion_7_supabase_url_is_project_url() -> None:
    values = _env_values("SUPABASE_URL")
    assert values, "SUPABASE_URL is not set in any env"
    assert all(v == EXPECTED_SUPABASE_URL for v in values), f"SUPABASE_URL values: {values}"


# Criterion 8: no `run:` script contains `${{`.


def test_criterion_8_no_expression_interpolation_in_run_scripts() -> None:
    runs = _run_values()
    assert runs, "workflow has no run steps"
    offending = [run for run in runs if "${{" in run]
    assert not offending, f"run scripts interpolate expressions: {offending}"


# Criterion 9: no string that looks like a Supabase key.


def test_criterion_9_no_supabase_key_like_strings() -> None:
    text = _workflow_text()
    assert "eyJ" not in text, "workflow contains a JWT-like string"
    assert "sb_secret_" not in text, "workflow contains an sb_secret_ key"


# Criterion 10: README has a "Scheduled runs" heading and mentions SUPABASE_SERVICE_KEY.


def _readme() -> str:
    return (REPO_ROOT / "README.md").read_text(encoding="utf-8")


def test_criterion_10_readme_has_scheduled_runs_heading() -> None:
    headings = [
        line.lstrip("#").strip() for line in _readme().splitlines() if re.match(r"^#{1,6}\s", line)
    ]
    assert "Scheduled runs" in headings, f"README headings: {headings}"


def test_criterion_10_readme_scheduled_runs_section_names_secret() -> None:
    readme = _readme()
    match = re.search(r"^#{1,6}\s+Scheduled runs\s*$(.*?)(?=^#{1,6}\s|\Z)", readme, re.M | re.S)
    assert match, "README has no Scheduled runs section"
    assert "SUPABASE_SERVICE_KEY" in match.group(1)


# Criterion 11 (lint, typecheck and test commands exit 0) is checked by running the
# factory/config.json checks themselves, not from inside the suite.


# Task 40: scope the Supabase secret to the pipeline run step.

SCOPED_NAMES = ("SUPABASE_SERVICE_KEY", "SUPABASE_URL")


def _pipeline_steps() -> list[dict[str, Any]]:
    steps = [s for s in _steps() if "python -m pipeline run" in str(s.get("run", ""))]
    assert len(steps) == 1, (
        f"expected exactly one step running the pipeline CLI, found {len(steps)}"
    )
    return steps


def _scheduled_runs_section() -> str:
    match = re.search(r"^#{1,6}\s+Scheduled runs\s*$(.*?)(?=^#{1,6}\s|\Z)", _readme(), re.M | re.S)
    assert match, "README has no Scheduled runs section"
    # Collapse line wrapping so phrases split across lines still match.
    return " ".join(match.group(1).split())


def test_task40_criterion_1_service_key_not_in_workflow_level_env() -> None:
    env = _workflow().get("env") or {}
    assert isinstance(env, dict)
    for name in SCOPED_NAMES:
        assert name not in env, f"{name} is set in workflow-level env"


def test_task40_criterion_1_service_key_not_in_job_level_env() -> None:
    for job_name, job in _jobs().items():
        assert isinstance(job, dict)
        env = job.get("env") or {}
        assert isinstance(env, dict)
        for name in SCOPED_NAMES:
            assert name not in env, f"{name} is set in the env of job {job_name!r}"


def test_task40_criterion_1_service_key_in_pipeline_step_env_from_secret() -> None:
    (step,) = _pipeline_steps()
    env = step.get("env")
    assert isinstance(env, dict), "the pipeline run step has no env"
    assert "SUPABASE_SERVICE_KEY" in env, "SUPABASE_SERVICE_KEY is not in the run step's env"
    assert SECRET_REF.match(str(env["SUPABASE_SERVICE_KEY"]).strip())
    assert env.get("SUPABASE_URL") == EXPECTED_SUPABASE_URL, (
        f"SUPABASE_URL in the run step's env is {env.get('SUPABASE_URL')!r}"
    )


def test_task40_criterion_1_service_key_absent_from_every_other_step() -> None:
    steps = _steps()
    others = [s for s in steps if "python -m pipeline run" not in str(s.get("run", ""))]
    assert len(steps) - len(others) == 1, "expected exactly one step running the pipeline CLI"
    for s in others:
        label = s.get("name") or s.get("uses") or s.get("run")
        env = s.get("env") or {}
        assert isinstance(env, dict)
        for name in SCOPED_NAMES:
            assert name not in env, f"{name} is set in the env of step {label!r}"
        # Nor may the secret be handed to an action through `with:` or anywhere else.
        assert "secrets." not in str(s), f"step {label!r} references a secret"


def test_task40_criterion_1_service_key_appears_in_exactly_one_env() -> None:
    maps = [env for env in _env_maps() if "SUPABASE_SERVICE_KEY" in env]
    assert len(maps) == 1, f"SUPABASE_SERVICE_KEY is set in {len(maps)} env mappings"


def test_task40_criterion_2_checkout_does_not_persist_credentials() -> None:
    checkouts = [s for s in _steps() if str(s.get("uses", "")).startswith("actions/checkout@")]
    assert checkouts, "no actions/checkout step"
    for s in checkouts:
        with_ = s.get("with")
        assert isinstance(with_, dict), f"{s['uses']} has no `with:`"
        persist = with_.get("persist-credentials")
        assert persist is False, f"{s['uses']} persist-credentials is {persist!r}, expected false"


def test_task40_criterion_3_readme_says_a_queued_run_can_be_dropped() -> None:
    section = _scheduled_runs_section().lower()
    assert re.search(r"\b(queued|pending|waiting)\b", section), (
        "Scheduled runs section does not mention a queued or pending run"
    )
    assert re.search(
        r"\b(dropped|drops|cancel(?:l)?ed|discarded|replaced|superseded)\b", section
    ), "Scheduled runs section does not say a queued run can be dropped"


def test_task40_criterion_3_readme_qualifies_60_day_pause_for_public_repos() -> None:
    section = _scheduled_runs_section()
    assert re.search(r"60[- ]day|60 days", section), "Scheduled runs section lost the 60-day note"
    assert re.search(r"\bpublic\b", section, re.I), (
        "the 60-day pause note does not say it applies to public repositories"
    )
