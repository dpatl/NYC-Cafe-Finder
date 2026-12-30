"""Acceptance tests for task 473: the ``places_publish`` step, offline.

The merge itself is SQL and is tested by ``tests/test_task473_places_publish_postgres.py``,
which also runs this step against the real function. Here the function's answer is canned.

Interface pinned where the spec leaves it open:

- the function ``places_publish(build_id uuid, dry_run boolean)`` returns
  ``{"counts": {<live table>: {"inserted", "updated", "deleted", "id_conflicts"}},
  "id_conflicts": [{"source", "source_id", "live_cafe_id", "build_cafe_id"}]}``
  (other top-level keys are allowed);
- the step's ``data`` holds ``counts`` and ``id_conflicts`` as returned, and ``build_id``;
- ``PLACES_PUBLISH_DRY_RUN`` reads as ``PLACES_BUILD_DRY_RUN`` does: unset, empty or ``0`` is a
  real run, ``1`` a dry run, and any other value is never a real run;
- errors are reported by type only, and an answer without counts is not a success.
"""

from __future__ import annotations

import copy
import json
import socket
from typing import Any

import pytest

from pipeline.settings import Settings
from tests.places_build_step_support import SHADOW_COLUMNS, FakeApiError, Response
from tests.places_build_step_support import FakeClient as BuildClient

STEP = "places_publish"
DRY = "PLACES_PUBLISH_DRY_RUN"
SECRET = "sb_secret_do_not_print at https://db.internal/rest"
BUILD_ID = "00000000-0000-4000-8000-000000000473"
LIVE_TABLES = ("cafes", "cafe_sources", "cafe_field_sources", "cafe_match_reviews")
COUNT_KEYS = ("inserted", "updated", "deleted", "id_conflicts")
CONFLICT = {
    "source": "overture",
    "source_id": "880dcd91-b06e-419c-916b-caab12b38b9a",
    "live_cafe_id": 3474,
    "build_cafe_id": 1_000_000_000_473,
}


def answer(conflicts: int = 0) -> dict[str, Any]:
    counts = {t: dict.fromkeys(COUNT_KEYS, 0) for t in LIVE_TABLES}
    counts["cafes"] |= {"inserted": 2, "updated": 1}
    counts["cafe_sources"] |= {"inserted": 3, "id_conflicts": conflicts}
    return {"counts": counts, "id_conflicts": [dict(CONFLICT)] * conflicts}


class FakeClient(BuildClient):
    """The shadow tables holding one whole build, and a canned ``places_publish``."""

    def __init__(self, result: Any = None, *, build: bool = True) -> None:
        super().__init__()
        self.result = answer() if result is None else result
        self.error: tuple[str, Exception] | None = None
        self.rpcs: list[tuple[str, dict[str, Any]]] = []
        if build:
            cafe = dict.fromkeys(SHADOW_COLUMNS["places_build_cafes"])
            self.tables["places_build_cafes"].append(
                {**cafe, "build_id": BUILD_ID, "id": 161, "name": "Birch Coffee"}
            )
            source = dict.fromkeys(SHADOW_COLUMNS["places_build_sources"])
            key = {"source": "dohmh", "source_id": "50012309", "name": "BIRCH COFFEE"}
            self.tables["places_build_sources"].append(
                {**source, **key, "build_id": BUILD_ID, "cafe_id": 161, "raw": {}}
            )

    def rpc(self, name: str, params: Any = None, **_: Any) -> Any:
        self.named.append(("rpc", name))
        self.rpcs.append((name, dict(params or {})))
        if self.error is not None and self.error[0] == "rpc":
            raise self.error[1]
        return self

    def execute(self) -> Response:
        if self.error is not None:
            raise self.error[1]
        data: Any = copy.deepcopy(self.result)
        return Response(data)


@pytest.fixture(autouse=True)
def _offline_and_clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (DRY, "SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)


def run_step(client: Any) -> Any:
    from pipeline.steps import STEPS, StepContext, StepResult, discover_steps

    discover_steps()
    assert STEP in STEPS, "the step places_publish is not registered"
    settings = Settings(supabase_url="https://example.supabase.co", supabase_service_key="k")
    result = STEPS[STEP](StepContext(settings=settings, client=client))
    assert isinstance(result, StepResult)
    text = result.summary + json.dumps(result.data, allow_nan=False)  # data is strict JSON
    assert "sb_secret" not in text and "db.internal" not in text
    assert "\n" not in result.summary
    return result


def test_task473_step_publishes_the_stored_build_and_returns_the_counts() -> None:
    client = FakeClient()
    result = run_step(client)
    assert result.ok, result.summary
    assert client.rpcs == [(STEP, {"build_id": BUILD_ID, "dry_run": False})]
    assert client.writes == [], "the step itself writes nothing"
    assert result.data["counts"] == answer()["counts"]
    assert result.data["id_conflicts"] == []
    assert result.data["build_id"] == BUILD_ID


@pytest.mark.parametrize(
    ("value", "is_dry"),
    [("", False), ("0", False), ("1", True), ("true", True), ("no", True), (" 1 ", True)],
)
def test_task473_criterion_4_dry_run_environment_variable(
    monkeypatch: pytest.MonkeyPatch, value: str, is_dry: bool
) -> None:
    monkeypatch.setenv(DRY, value)
    client = FakeClient()
    result = run_step(client)
    assert result.ok, result.summary
    assert client.rpcs == [(STEP, {"build_id": BUILD_ID, "dry_run": is_dry})]
    assert ("dry run" in result.summary.lower()) is is_dry
    assert result.data["counts"] == answer()["counts"]


@pytest.mark.parametrize("dry", [False, True])
def test_task473_criterion_2_an_id_conflict_is_not_ok(
    monkeypatch: pytest.MonkeyPatch, dry: bool
) -> None:
    monkeypatch.setenv(DRY, "1" if dry else "0")
    result = run_step(FakeClient(answer(conflicts=1)))
    assert result.ok is False
    assert result.data["id_conflicts"] == [CONFLICT]
    assert result.data["counts"]["cafe_sources"]["id_conflicts"] == 1
    assert "conflict" in result.summary


@pytest.mark.parametrize("where", ["rpc", "execute"])
def test_task473_an_rpc_error_is_not_ok_and_names_only_its_type(where: str) -> None:
    client = FakeClient()
    client.error = (where, FakeApiError(SECRET))
    result = run_step(client)
    assert result.ok is False
    assert "FakeApiError" in result.summary


def test_task473_a_failed_read_of_the_build_is_not_ok_and_publishes_nothing() -> None:
    client = FakeClient()
    client.fail = lambda _call, _when: FakeApiError(SECRET)
    result = run_step(client)
    assert result.ok is False
    assert client.rpcs == []


def test_task473_no_build_is_not_ok_and_publishes_nothing() -> None:
    client = FakeClient(build=False)
    result = run_step(client)
    assert result.ok is False
    assert client.rpcs == []


def _without(*path: str) -> dict[str, Any]:
    bad = answer()
    node = bad
    for key in path[:-1]:
        node = node[key]
    del node[path[-1]]
    return bad


@pytest.mark.parametrize(
    "bad",
    [
        pytest.param([], id="list"),
        pytest.param("not json", id="text"),
        pytest.param({}, id="empty"),
        pytest.param(_without("counts"), id="no-counts"),
        pytest.param(_without("counts", "cafe_match_reviews"), id="a-table-missing"),
        pytest.param(_without("counts", "cafes", "updated"), id="a-count-missing"),
        pytest.param(_without("id_conflicts"), id="no-conflict-list"),
        pytest.param({**answer(), "counts": None}, id="null-counts"),
    ],
)
def test_task473_a_malformed_answer_is_not_ok(bad: Any) -> None:
    assert run_step(FakeClient(bad)).ok is False


def test_task473_a_null_answer_is_not_ok() -> None:
    client = FakeClient()
    client.result = None
    assert run_step(client).ok is False
