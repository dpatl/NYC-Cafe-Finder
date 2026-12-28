"""Acceptance tests for task 2: Supabase client helpers and healthcheck.

The Supabase client is replaced by ``FakeClient`` below. It mimics the part of the
supabase-py query builder that ``pipeline.db.count_rows`` uses:

    client.table(name).select("*", count="exact", head=True).execute().count

No network access happens in these tests and no real key is needed.
"""

from __future__ import annotations

import socket
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

import pytest

ENV_VARS = ("SUPABASE_URL", "SUPABASE_SERVICE_KEY")

REAL_COUNTS: dict[str, int] = {
    "cafes": 2209,
    "content_creators": 20,
    "documents": 14,
    "cafe_mentions": 23,
    # Task 271: the service-only canary table the healthcheck also counts.
    "cafe_sources": 10316,
}


class FakeQueryError(Exception):
    """Raised by the fake client to simulate a failed request for one table."""


@dataclass
class FakeResponse:
    """Stands in for postgrest's APIResponse: ``data`` plus ``count``."""

    data: list[dict[str, Any]]
    count: int | None


@dataclass
class SelectCall:
    table: str
    columns: tuple[str, ...]
    count: Any
    head: Any


@dataclass
class FakeQuery:
    client: FakeClient
    name: str
    selected: SelectCall | None = None

    def select(self, *columns: str, count: Any = None, head: Any = None, **_: Any) -> FakeQuery:
        self.selected = SelectCall(self.name, columns, count, head)
        self.client.select_calls.append(self.selected)
        return self

    def execute(self) -> FakeResponse:
        if self.name in self.client.errors:
            raise self.client.errors[self.name]
        if self.name not in self.client.counts:
            raise FakeQueryError(f'relation "public.{self.name}" does not exist')
        return FakeResponse(data=[], count=self.client.counts[self.name])


@dataclass
class FakeClient:
    """Minimal fake of ``supabase.Client`` for read-only exact counts."""

    counts: dict[str, int | None]
    errors: dict[str, Exception] = field(default_factory=dict)
    select_calls: list[SelectCall] = field(default_factory=list)

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self, name)

    def from_(self, name: str) -> FakeQuery:
        return FakeQuery(self, name)


def make_client(
    counts: Mapping[str, int | None], errors: dict[str, Exception] | None = None
) -> Any:
    """Return the fake typed as Any so it can stand in for ``supabase.Client``."""
    return FakeClient(counts=dict(counts), errors=dict(errors or {}))


def _method_value(value: Any) -> Any:
    """CountMethod.exact is a str enum; compare by its value."""
    return getattr(value, "value", value)


@pytest.fixture(autouse=True)
def _offline_and_no_credentials(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 8: no Supabase variables and no network for every test here."""
    for name in ENV_VARS:
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# Spec: PRODUCT_TABLES lists the four product tables.


def test_spec_product_tables_constant() -> None:
    from pipeline.healthcheck import PRODUCT_TABLES

    assert PRODUCT_TABLES == ("cafes", "content_creators", "documents", "cafe_mentions")


# Spec: count_rows(client, table) uses an exact count head request.


def test_spec_count_rows_returns_count_from_exact_head_request() -> None:
    from pipeline.db import count_rows

    client = make_client(REAL_COUNTS)

    assert count_rows(client, "cafes") == 2209
    assert count_rows(client, "documents") == 14

    calls = client.select_calls
    assert [c.table for c in calls] == ["cafes", "documents"]
    for call in calls:
        assert _method_value(call.count) == "exact"
        assert call.head is True


def test_spec_count_rows_returns_zero() -> None:
    from pipeline.db import count_rows

    assert count_rows(make_client({"cafes": 0}), "cafes") == 0


def test_spec_count_rows_propagates_errors() -> None:
    from pipeline.db import count_rows

    client = make_client({}, errors={"documents": FakeQueryError("boom")})

    with pytest.raises(FakeQueryError):
        count_rows(client, "documents")


def test_spec_get_client_wraps_create_client(monkeypatch: pytest.MonkeyPatch) -> None:
    import supabase

    import pipeline.db as db
    from pipeline.settings import Settings

    sentinel = object()
    seen: list[tuple[str, str]] = []

    def fake_create_client(url: str, key: str, *args: Any, **kwargs: Any) -> Any:
        seen.append((url, key))
        return sentinel

    monkeypatch.setattr(supabase, "create_client", fake_create_client)
    if hasattr(db, "create_client"):
        monkeypatch.setattr(db, "create_client", fake_create_client)

    settings = Settings(supabase_url="https://x.supabase.co", supabase_service_key="k")

    assert db.get_client(settings) is sentinel
    assert seen == [("https://x.supabase.co", "k")]


# Criterion 5: real-looking counts give ok, the four counts and no problems.


def test_criterion_5_healthy_counts_report_ok() -> None:
    from pipeline.healthcheck import run_healthcheck

    report = run_healthcheck(make_client(REAL_COUNTS))

    assert report.ok is True
    assert report.counts == REAL_COUNTS
    assert report.problems == []


def test_criterion_5_healthcheck_only_reads_product_tables() -> None:
    """Widened by task 271: the product tables plus the service-only canary."""
    from pipeline.healthcheck import PRODUCT_TABLES, run_healthcheck

    client = make_client(REAL_COUNTS)
    run_healthcheck(client)

    assert {c.table for c in client.select_calls} == {*PRODUCT_TABLES, "cafe_sources"}


def test_criterion_5_other_tables_may_be_empty() -> None:
    from pipeline.healthcheck import run_healthcheck

    counts = {
        "cafes": 2209,
        "content_creators": 0,
        "documents": 0,
        "cafe_mentions": 0,
        "cafe_sources": 10316,
    }
    report = run_healthcheck(make_client(counts))

    assert report.ok is True
    assert report.counts == counts
    assert report.problems == []


# Criterion 6: 0 cafes is not ok and the problem explains the wrong key.


def test_criterion_6_zero_cafes_is_not_ok_and_blames_the_key() -> None:
    from pipeline.healthcheck import run_healthcheck

    counts = {**REAL_COUNTS, "cafes": 0}
    report = run_healthcheck(make_client(counts))

    assert report.ok is False
    assert report.counts["cafes"] == 0
    matching = [p for p in report.problems if "cafes" in p and "key" in p.lower()]
    assert len(matching) == 1, report.problems


def test_criterion_6_all_zero_counts_is_not_ok() -> None:
    from pipeline.healthcheck import run_healthcheck

    counts = dict.fromkeys(REAL_COUNTS, 0)
    report = run_healthcheck(make_client(counts))

    assert report.ok is False
    assert any("cafes" in p and "key" in p.lower() for p in report.problems)


# Criterion 7: an error on one table is reported; the others still get counts.


def test_criterion_7_error_on_documents_is_reported_others_counted() -> None:
    from pipeline.healthcheck import run_healthcheck

    client = make_client(REAL_COUNTS, errors={"documents": FakeQueryError("permission denied")})
    report = run_healthcheck(client)

    assert report.ok is False
    for table in ("cafes", "content_creators", "cafe_mentions"):
        assert report.counts[table] == REAL_COUNTS[table]
    assert any("documents" in p for p in report.problems), report.problems


def test_criterion_7_error_on_cafes_is_not_ok() -> None:
    from pipeline.healthcheck import run_healthcheck

    client = make_client(REAL_COUNTS, errors={"cafes": FakeQueryError("timeout")})
    report = run_healthcheck(client)

    assert report.ok is False
    assert any("cafes" in p for p in report.problems), report.problems
    for table in ("content_creators", "documents", "cafe_mentions"):
        assert report.counts[table] == REAL_COUNTS[table]


# Criterion 8: the healthcheck needs no credentials or network (fixture above).


def test_criterion_8_runs_without_credentials_or_network() -> None:
    import os

    from pipeline.healthcheck import run_healthcheck

    assert "SUPABASE_URL" not in os.environ
    assert "SUPABASE_SERVICE_KEY" not in os.environ

    assert run_healthcheck(make_client(REAL_COUNTS)).ok is True


# Task 12: a missing count (None) is an error, not 0 rows.


def test_task_12_criterion_1_count_rows_raises_when_count_is_none() -> None:
    from pipeline.db import count_rows

    client = make_client({"cafes": None})

    with pytest.raises(RuntimeError, match="no row count"):
        count_rows(client, "cafes")


def test_task_12_criterion_1_count_rows_still_returns_real_zero() -> None:
    from pipeline.db import count_rows

    assert count_rows(make_client({"cafes": 0}), "cafes") == 0


def test_task_12_criterion_2_none_cafes_count_is_failed_count_not_wrong_key() -> None:
    from pipeline.healthcheck import ZERO_CAFES_PROBLEM, run_healthcheck

    counts: dict[str, int | None] = {**REAL_COUNTS, "cafes": None}
    report = run_healthcheck(make_client(counts))

    assert report.ok is False
    assert "cafes" not in report.counts, report.counts
    assert ZERO_CAFES_PROBLEM not in report.problems, report.problems
    assert not any("key" in p.lower() for p in report.problems), report.problems
    failed = [p for p in report.problems if p.startswith("cafes") and "count failed" in p]
    assert len(failed) == 1, report.problems
    for table in ("content_creators", "documents", "cafe_mentions"):
        assert report.counts[table] == REAL_COUNTS[table]


def test_task_12_criterion_2_none_count_on_other_table_is_failed_count() -> None:
    from pipeline.healthcheck import run_healthcheck

    counts: dict[str, int | None] = {**REAL_COUNTS, "documents": None}
    report = run_healthcheck(make_client(counts))

    assert report.ok is False
    assert "documents" not in report.counts, report.counts
    assert report.counts["cafes"] == REAL_COUNTS["cafes"]
    assert any(p.startswith("documents") and "count failed" in p for p in report.problems)
