"""Acceptance tests for task 205, build item 3: the offline ``profiles_refresh`` step passes
the new work_friendly counts through and its summary names how many work_friendly values
were set.

Assumed interface: the counts returned by ``refresh_cafe_profiles()`` gain
``work_friendly_set_true``, ``work_friendly_set_false``, ``work_friendly_unchanged`` and
``work_friendly_evidence_lost``; the step copies all nine keys into ``data`` (all are
required, like task 204's five) and keeps task 204's summary as its prefix, then names the
work_friendly values set (true and false, or their total).

Offline: the client is task 204's hand-written fake.
"""

from __future__ import annotations

import json
import re
from typing import Any

import pytest

from pipeline.cli import EXIT_OK, EXIT_STEP_FAILED, main
from tests.test_task204_profiles_step import ENV, STEP, Factory, FakeClient

COUNTS = {
    "inserted": 2,
    "updated": 1,
    "unlinked": 1,
    "unchanged": 310,
    "profiles": 313,
    "work_friendly_set_true": 7,
    "work_friendly_set_false": 4,
    "work_friendly_unchanged": 302,
    "work_friendly_evidence_lost": 3,
}
WF_KEYS = [k for k in COUNTS if k.startswith("work_friendly_")]


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)


def _run(result: Any, capsys: pytest.CaptureFixture[str]) -> tuple[int, dict[str, Any]]:
    code = main(["run", STEP], env=dict(ENV), client_factory=Factory(FakeClient(result=result)))
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert len(lines) == 1, lines
    return code, json.loads(lines[0])


def _work_friendly_part(summary: str) -> str:
    assert summary.startswith("profiles: 313 (2 new, 1 changed, 1 unlinked)"), summary
    rest = summary[len("profiles: 313 (2 new, 1 changed, 1 unlinked)") :]
    assert "work_friendly" in rest or "work-friendly" in rest or "work friendly" in rest, summary
    return rest


def test_task205_step_passes_the_work_friendly_counts_through(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, line = _run(dict(COUNTS), capsys)
    assert (code, line["ok"]) == (EXIT_OK, True)
    assert line["data"] == COUNTS


def test_task205_step_summary_names_how_many_values_were_set(
    capsys: pytest.CaptureFixture[str],
) -> None:
    _, line = _run(dict(COUNTS), capsys)
    rest = _work_friendly_part(line["summary"])
    numbers = set(re.findall(r"\d+", rest))
    assert {"7", "4"} <= numbers or "11" in numbers, line["summary"]


def test_task205_step_summary_with_nothing_set(capsys: pytest.CaptureFixture[str]) -> None:
    counts = dict(COUNTS, work_friendly_set_true=0, work_friendly_set_false=0)
    _, line = _run(counts, capsys)
    rest = _work_friendly_part(line["summary"])
    assert "7" not in rest and "11" not in rest, line["summary"]
    assert "0" in rest, line["summary"]


@pytest.mark.parametrize("missing", WF_KEYS)
def test_task205_step_result_missing_a_work_friendly_count_is_not_ok(
    capsys: pytest.CaptureFixture[str], missing: str
) -> None:
    counts = {k: v for k, v in COUNTS.items() if k != missing}
    code, line = _run(counts, capsys)
    assert (code, line["ok"]) == (EXIT_STEP_FAILED, False)


@pytest.mark.parametrize("bad", ["7", 7.0, None, True], ids=repr)
def test_task205_step_non_integer_work_friendly_count_is_not_ok(
    capsys: pytest.CaptureFixture[str], bad: object
) -> None:
    code, line = _run(dict(COUNTS, work_friendly_set_true=bad), capsys)
    assert (code, line["ok"]) == (EXIT_STEP_FAILED, False)
