"""Acceptance tests for task 22: ``StepResult`` validates its field types at runtime.

Public interface assumed (from the task spec):

- ``pipeline.steps.StepResult(ok, summary, data)`` checks at construction that ``ok``
  is a ``bool``, ``summary`` a ``str`` and ``data`` a ``dict`` whose keys are ``str``.
  A wrong type raises one clear error (``TypeError`` or ``ValueError``) whose message
  names the field and the type it got. Values inside ``data`` are not restricted here
  (the CLI already handles NaN, cycles and unprintable values).
- ``pipeline.cli.main`` reports a step whose result has a wrong field type (raised at
  construction, or smuggled past it) as a failed run: exit 1, one JSON line with
  ``ok: false`` and a summary naming the field, and a "failed" ``GITHUB_STEP_SUMMARY``.

The second half pins that every registered step still builds a valid ``StepResult``
on its success and failure paths, so the new validation cannot break them. Offline:
sockets are blocked and every client is a fake.
"""

from __future__ import annotations

import importlib
import json
import socket
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from pipeline.settings import Settings
from tests.osm_support import FakeUrlopen, fixture_bytes, install_urlopen, no_sleep
from tests.refresh_harness import use_recorded_places
from tests.task470_support import FakeClient, Memory
from tests.test_healthcheck import REAL_COUNTS, make_client

URL = "https://example.supabase.co"
SECRET = "task22-secret-key"
BAD_DATA_STEP = "_test_task22_bad_data"
SMUGGLED_DATA_STEP = "_test_task22_smuggled_data"
SMUGGLED_OK_STEP = "_test_task22_smuggled_ok"
TASK22_STEPS = (BAD_DATA_STEP, SMUGGLED_DATA_STEP, SMUGGLED_OK_STEP)
EXISTING_STEPS = {
    "healthcheck",
    "osm_refresh",
    "overture_refresh",
    "places_build",  # task 469
    "places_publish",  # task 473
    "profiles_refresh",  # task 204
    "creators_link",  # task 372
    "dohmh_land",  # task 470
}
VALIDATION_ERRORS = (TypeError, ValueError)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    no_sleep(monkeypatch)


def _step_result() -> Any:
    from pipeline.steps import StepResult

    return StepResult


# ---------------------------------------------------------------------------
# Criterion 1: a wrong field type raises one clear error naming the field.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("value", "type_name"),
    [(1, "int"), (0, "int"), ("true", "str"), (None, "NoneType"), (1.0, "float")],
)
def test_criterion_1_ok_must_be_bool(value: object, type_name: str) -> None:
    with pytest.raises(VALIDATION_ERRORS) as info:
        _step_result()(ok=value, summary="s", data={})
    message = str(info.value)
    assert "ok" in message, message
    assert type_name in message, message


@pytest.mark.parametrize(
    ("value", "type_name"),
    [(None, "NoneType"), (5, "int"), (b"bytes", "bytes"), (["a"], "list")],
)
def test_criterion_1_summary_must_be_str(value: object, type_name: str) -> None:
    with pytest.raises(VALIDATION_ERRORS) as info:
        _step_result()(ok=True, summary=value, data={})
    message = str(info.value)
    assert "summary" in message, message
    assert type_name in message, message


@pytest.mark.parametrize(
    ("value", "type_name"),
    [([1, 2], "list"), (None, "NoneType"), ("x", "str"), ((("k", 1),), "tuple")],
)
def test_criterion_1_data_must_be_dict(value: object, type_name: str) -> None:
    with pytest.raises(VALIDATION_ERRORS) as info:
        _step_result()(ok=True, summary="s", data=value)
    message = str(info.value)
    assert "data" in message, message
    assert type_name in message, message


@pytest.mark.parametrize("bad_key", [1, None, ("a", "b"), b"k"])
def test_criterion_1_data_keys_must_be_str(bad_key: object) -> None:
    with pytest.raises(VALIDATION_ERRORS) as info:
        _step_result()(ok=True, summary="s", data={"fine": 1, bad_key: "v"})
    message = str(info.value)
    assert "data" in message, message
    assert "key" in message.lower(), message


def test_criterion_1_several_wrong_fields_raise_one_error() -> None:
    with pytest.raises(VALIDATION_ERRORS) as info:
        _step_result()(ok="yes", summary=None, data=[])
    message = str(info.value)
    assert any(f in message for f in ("ok", "summary", "data")), message


def test_criterion_1_positional_construction_is_validated_too() -> None:
    with pytest.raises(VALIDATION_ERRORS) as info:
        _step_result()(1, "s", {})
    assert "ok" in str(info.value)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"ok": True, "summary": "fine", "data": {"n": 1}},
        {"ok": False, "summary": "", "data": {}},
        {"ok": True, "summary": "default data"},
        {
            "ok": True,
            "summary": "values are not restricted",
            "data": {
                "none": None,
                "nan": float("nan"),
                "rows": [{"score": 1.5}],
                "nested": {"any": {"depth": [1, "two"]}},
                "obj": object(),
            },
        },
    ],
)
def test_criterion_1_valid_results_still_construct(kwargs: dict[str, Any]) -> None:
    result = _step_result()(**kwargs)
    assert result.ok is kwargs["ok"]
    assert result.summary == kwargs["summary"]
    assert set(result.data) == set(kwargs.get("data", {}))


# ---------------------------------------------------------------------------
# Criterion 1, CLI boundary: a bad result is a failed run naming the field.
# ---------------------------------------------------------------------------


@pytest.fixture
def task22_steps() -> Iterator[None]:
    importlib.import_module("pipeline.cli")  # built-ins registered before the snapshot
    from pipeline.steps import STEPS, StepResult, step

    before = dict(STEPS)

    @step(BAD_DATA_STEP)
    def _bad_data(ctx: Any) -> Any:
        return StepResult(ok=True, summary="data is a list", data=[1, 2])  # type: ignore[arg-type]

    @step(SMUGGLED_DATA_STEP)
    def _smuggled_data(ctx: Any) -> Any:
        result = StepResult(ok=True, summary="valid at first", data={})
        object.__setattr__(result, "data", ["not", "a", "dict"])
        return result

    @step(SMUGGLED_OK_STEP)
    def _smuggled_ok(ctx: Any) -> Any:
        result = StepResult(ok=True, summary="valid at first", data={})
        object.__setattr__(result, "ok", "yes")
        return result

    try:
        yield
    finally:
        STEPS.clear()
        STEPS.update(before)


def _main(name: str, capsys: pytest.CaptureFixture[str], tmp_path: Path) -> Any:
    from pipeline.cli import main

    summary = tmp_path / "summary.md"
    env = {"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": SECRET}
    env["GITHUB_STEP_SUMMARY"] = str(summary)
    try:
        code = main(["run", name], env=env, client_factory=lambda _s: make_client(REAL_COUNTS))
    except Exception as exc:  # the CLI must never crash with a traceback
        pytest.fail(f"main raised {type(exc).__name__}: {exc}")
    out, err = capsys.readouterr()
    lines = out.splitlines()
    assert len(lines) == 1, f"expected exactly one stdout line, got {lines!r}"
    parsed = json.loads(lines[0])
    text = summary.read_text(encoding="utf-8") if summary.exists() else ""
    return code, parsed, err, text


@pytest.mark.parametrize(
    ("name", "field_name"),
    [(BAD_DATA_STEP, "data"), (SMUGGLED_DATA_STEP, "data"), (SMUGGLED_OK_STEP, "ok")],
)
def test_criterion_1_cli_reports_bad_result_as_failed_run_naming_field(
    name: str,
    field_name: str,
    task22_steps: None,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    code, parsed, err, _ = _main(name, capsys, tmp_path)

    assert code == 1, (code, parsed)
    assert parsed["ok"] is False, parsed
    assert parsed["step"] == name
    assert isinstance(parsed["data"], dict), parsed
    assert field_name in parsed["summary"], parsed["summary"]
    assert field_name in err, err
    assert "Traceback" not in err


@pytest.mark.parametrize("name", [BAD_DATA_STEP, SMUGGLED_DATA_STEP, SMUGGLED_OK_STEP])
def test_criterion_1_cli_bad_result_still_writes_a_failed_step_summary(
    name: str, task22_steps: None, capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    _, _, err, summary_text = _main(name, capsys, tmp_path)

    assert "could not write GITHUB_STEP_SUMMARY" not in err, err
    assert f"`{name}`" in summary_text, summary_text
    assert "failed" in summary_text, summary_text


# ---------------------------------------------------------------------------
# Every existing step still builds a valid StepResult (success and failure paths).
# ---------------------------------------------------------------------------


def _assert_valid_fields(result: Any) -> None:
    """The exact contract the new validation enforces, checked independently of it."""
    from pipeline.steps import StepResult

    assert isinstance(result, StepResult)
    assert type(result.ok) is bool, result.ok
    assert isinstance(result.summary, str), result.summary
    assert isinstance(result.data, dict), result.data
    assert all(isinstance(k, str) for k in result.data), list(result.data)


def _ctx(client: Any) -> Any:
    from pipeline.steps import StepContext

    settings = Settings(supabase_url=URL, supabase_service_key=SECRET)
    return StepContext(settings=settings, client=client)


def _run_step(name: str, client: Any) -> Any:
    from pipeline.steps import STEPS

    importlib.import_module("pipeline.cli")  # registers every built-in step
    result = STEPS[name](_ctx(client))
    _assert_valid_fields(result)
    return result


class _DatabaseFailsClient:
    """A client whose every table call raises, for the database failure path."""

    def table(self, _name: str) -> Any:
        raise RuntimeError("database unavailable")


def test_existing_steps_are_exactly_the_ones_covered_here() -> None:
    """A new built-in step must be added to the checks below."""
    from pipeline.steps import STEPS

    importlib.import_module("pipeline.cli")
    registered = {n for n in STEPS if not n.startswith("_test")}
    assert registered == EXISTING_STEPS


def test_existing_step_healthcheck_builds_valid_results() -> None:
    assert _run_step("healthcheck", make_client(REAL_COUNTS)).ok is True
    assert _run_step("healthcheck", make_client({**REAL_COUNTS, "cafes": 0})).ok is False


def _landing(table: str) -> Any:
    return FakeClient(Memory(landed=table))


def test_existing_step_osm_refresh_builds_valid_results(monkeypatch: pytest.MonkeyPatch) -> None:
    install_urlopen(monkeypatch, FakeUrlopen([(200, fixture_bytes())]))
    assert _run_step("osm_refresh", _landing("osm_places")).ok is True

    install_urlopen(monkeypatch, FakeUrlopen([(429, b"quota"), (429, b"quota")]))
    assert _run_step("osm_refresh", _landing("osm_places")).ok is False

    install_urlopen(monkeypatch, FakeUrlopen([(200, fixture_bytes())]))
    assert _run_step("osm_refresh", _DatabaseFailsClient()).ok is False


def test_existing_step_overture_refresh_builds_valid_results(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    use_recorded_places(monkeypatch)
    assert _run_step("overture_refresh", _landing("overture_places")).ok is True
    assert _run_step("overture_refresh", _DatabaseFailsClient()).ok is False

    module = importlib.import_module("pipeline.steps.overture_refresh")

    def _read_fails(*_args: Any, **_kwargs: Any) -> Any:
        raise RuntimeError("overture read failed")

    monkeypatch.setattr(module, "query_places", _read_fails)
    assert _run_step("overture_refresh", _landing("overture_places")).ok is False


def test_existing_step_places_build_builds_valid_results(monkeypatch: pytest.MonkeyPatch) -> None:
    """Task 469: the step returns a valid StepResult on success and on a failing read."""
    from tests.places_build_step_support import FakeClient

    monkeypatch.delenv("PLACES_BUILD_DRY_RUN", raising=False)
    assert _run_step("places_build", FakeClient()).ok is True
    assert _run_step("places_build", _DatabaseFailsClient()).ok is False


def test_existing_step_places_publish_builds_valid_results(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Task 473: the step returns a valid StepResult on success and on a failing read."""
    from tests.test_task473_places_publish_step import FakeClient

    monkeypatch.delenv("PLACES_PUBLISH_DRY_RUN", raising=False)
    assert _run_step("places_publish", FakeClient()).ok is True
    assert _run_step("places_publish", _DatabaseFailsClient()).ok is False


def test_existing_step_profiles_refresh_builds_valid_results() -> None:
    """Task 204: the step returns a valid StepResult on success and on a failing rpc."""
    from tests.test_task204_profiles_step import FakeClient

    assert _run_step("profiles_refresh", FakeClient()).ok is True
    failing = FakeClient(raise_on_execute=RuntimeError("rpc failed"))
    assert _run_step("profiles_refresh", failing).ok is False


def test_existing_step_creators_link_builds_valid_results() -> None:
    """Task 372: the step returns a valid StepResult on success and on a failing rpc."""
    from tests.test_creators_link import FakeClient

    assert _run_step("creators_link", FakeClient(result=3)).ok is True
    failing = FakeClient(raise_on_execute=RuntimeError("rpc failed"))
    assert _run_step("creators_link", failing).ok is False
