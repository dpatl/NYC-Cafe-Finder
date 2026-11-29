"""Acceptance tests for task 31, criterion 8: the firecrawl budget block in config."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent


def _config() -> dict[str, Any]:
    with (REPO_ROOT / "factory" / "config.json").open(encoding="utf-8") as f:
        data: dict[str, Any] = json.load(f)
    return data


def test_task31_criterion_8_firecrawl_block_exists() -> None:
    assert isinstance(_config().get("firecrawl"), dict)


def test_task31_criterion_8_credit_budget_per_run_is_300() -> None:
    assert _config()["firecrawl"]["credit_budget_per_run"] == 300


def test_task31_criterion_8_opportunity_14_budget_is_1200() -> None:
    assert _config()["firecrawl"]["credit_budget_opportunity_14"] == 1200


def test_task31_criterion_8_budgets_are_positive_integers() -> None:
    block = _config()["firecrawl"]
    for key in ("credit_budget_per_run", "credit_budget_opportunity_14"):
        value = block[key]
        assert type(value) is int, key
        assert value > 0, key


def test_task31_criterion_8_firecrawl_note_says_where_credits_are_logged() -> None:
    note = _config()["firecrawl"]["note"]
    assert isinstance(note, str)
    assert "factory_runs.metadata.firecrawl_credits" in note
