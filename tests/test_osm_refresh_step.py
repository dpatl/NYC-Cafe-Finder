"""Acceptance tests for task 29: the ``osm_refresh`` pipeline step.

Covers criteria 5 and 6. Assumed interface (from the spec): ``pipeline.steps.osm_refresh``
registers step ``osm_refresh`` (``pipeline.cli`` imports it). It fetches
``OVERPASS_QUERY`` with ``pipeline.places.overpass.fetch`` (default HTTP path), maps
elements with ``from_osm``, reads ``cafes`` and the ``osm`` rows of ``cafe_sources``
through ``ctx.client``, plans with ``build_plan``, writes with ``apply_plan`` and
reports counts in ``data`` (``stats`` from the plan and ``written`` from the writer,
as ``overture_refresh`` does).

Offline: sockets and DNS are blocked, ``urllib.request.urlopen`` is replaced by
``tests.osm_support.FakeUrlopen`` serving ``tests/fixtures/osm_overpass.json``, and
the client is the stateful ``tests.overture_support.FakeDB``.
"""

from __future__ import annotations

import importlib
import json
import os
import socket
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Any

import pytest

from pipeline.settings import Settings
from tests.osm_support import (
    DOHMH_CAFE_ID,
    DOHMH_CAFE_NAME,
    NODE_KEY,
    OUTSIDE_KEY,
    RELATION_KEY,
    WAY_KEY,
    FakeUrlopen,
    block_network,
    fixture_bytes,
    install_urlopen,
    no_sleep,
)
from tests.overture_support import FakeDB, existing_cafe_row

REPO_ROOT = Path(__file__).resolve().parent.parent
STEP = "osm_refresh"
STEP_MODULE = "pipeline.steps.osm_refresh"
SECRET = "sb-secret-service-key-osm-0123456789"
URL = "https://example.supabase.co"


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 6: no network at all; retry waits are not slept."""
    block_network(monkeypatch)
    no_sleep(monkeypatch)


@pytest.fixture
def overpass(monkeypatch: pytest.MonkeyPatch) -> FakeUrlopen:
    fake = FakeUrlopen([(200, fixture_bytes())])
    install_urlopen(monkeypatch, fake)
    return fake


def _seeded_db() -> FakeDB:
    """One existing DOHMH cafe at the node's spot, with its ``dohmh`` source row."""
    db = FakeDB()
    db.seed(
        "cafes",
        [
            existing_cafe_row(
                DOHMH_CAFE_ID, DOHMH_CAFE_NAME, 40.7265, -73.9830, address="10 AVENUE A"
            )
        ],
    )
    db.seed(
        "cafe_sources",
        [
            {
                "id": 1,
                "source": "dohmh",
                "source_id": str(50000000 + DOHMH_CAFE_ID),
                "cafe_id": DOHMH_CAFE_ID,
                "name": DOHMH_CAFE_NAME,
                "confidence": None,
                "raw": {},
            }
        ],
    )
    db.next_ids["cafe_sources"] = 2
    return db


def _ctx(client: Any) -> Any:
    from pipeline.steps import StepContext

    settings = Settings(supabase_url=URL, supabase_service_key=SECRET)
    return StepContext(settings=settings, client=client)


def _run(client: Any) -> Any:
    from pipeline.steps import STEPS, StepResult

    importlib.import_module(STEP_MODULE)
    assert STEP in STEPS, f"step {STEP!r} is not registered"
    result = STEPS[STEP](_ctx(client))
    assert isinstance(result, StepResult)
    json.dumps(result.data, allow_nan=False)  # the CLI must be able to print it
    return result


def _osm_sources(db: FakeDB) -> dict[tuple[str, str], Any]:
    return {
        (r["source"], r["source_id"]): r.get("cafe_id")
        for r in db.rows("cafe_sources")
        if r["source"] == "osm"
    }


# Criterion 5.


def test_criterion_5_links_element_matching_existing_dohmh_cafe(overpass: FakeUrlopen) -> None:
    db = _seeded_db()
    result = _run(db)
    assert result.ok, result.summary
    assert overpass.calls, "the step never fetched from Overpass"
    sources = _osm_sources(db)
    assert sources[NODE_KEY] == DOHMH_CAFE_ID
    # The DOHMH cafe is linked, not duplicated.
    assert [r["name"] for r in db.rows("cafes")].count(DOHMH_CAFE_NAME) == 1
    assert not any(r["name"] == "Tompkins Corner Coffee" for r in db.rows("cafes"))


def test_criterion_5_reports_counts_in_data(overpass: FakeUrlopen) -> None:
    result = _run(_seeded_db())
    assert result.ok, result.summary
    assert {"stats", "written"} <= set(result.data)
    stats, written = result.data["stats"], result.data["written"]
    assert isinstance(stats, dict) and isinstance(written, dict)
    assert stats["accept"] == 1
    assert stats["skipped_outside_nyc"] == 1
    assert stats["new_cafes"] == 1  # way/456: name, borough and website
    assert stats["review_queue"] == 1  # relation/321: no address, no website
    assert written["new_cafes"] == 1
    assert written["source_rows"] >= 3
    assert all(isinstance(v, int) and not isinstance(v, bool) for v in written.values())


def test_criterion_5_writes_new_cafe_and_pending_review(overpass: FakeUrlopen) -> None:
    db = _seeded_db()
    result = _run(db)
    assert result.ok, result.summary
    sources = _osm_sources(db)
    assert set(sources) == {NODE_KEY, WAY_KEY, RELATION_KEY}
    assert OUTSIDE_KEY not in sources
    new_ids = [r["id"] for r in db.rows("cafes") if r["name"] == "Fifth Avenue Beans"]
    assert len(new_ids) == 1 and sources[WAY_KEY] == new_ids[0]
    assert sources[RELATION_KEY] is None
    reviews = [(r["source"], r["source_id"]) for r in db.rows("cafe_match_reviews")]
    assert reviews == [RELATION_KEY]
    assert not any(r["name"] == "Prospect Kiosk Cafe" for r in db.rows("cafes"))


def test_criterion_5_linked_cafe_gets_opening_hours_filled(overpass: FakeUrlopen) -> None:
    db = _seeded_db()
    assert _run(db).ok
    cafe = next(r for r in db.rows("cafes") if r["id"] == DOHMH_CAFE_ID)
    assert cafe["opening_hours"] == "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00"
    assert cafe["phone"] is None, "phone belongs to DOHMH and is never written"


def test_criterion_5_raw_keeps_the_osm_tags(overpass: FakeUrlopen) -> None:
    db = _seeded_db()
    assert _run(db).ok
    row = next(r for r in db.rows("cafe_sources") if (r["source"], r["source_id"]) == NODE_KEY)
    raw = row["raw"]
    tags = raw.get("tags", raw)
    assert tags["internet_access"] == "wlan"
    assert tags["outdoor_seating"] == "yes"


def test_criterion_5_second_run_creates_nothing_new(overpass: FakeUrlopen) -> None:
    db = _seeded_db()
    first = _run(db)
    assert first.ok, first.summary
    counts = tuple(len(db.rows(t)) for t in ("cafes", "cafe_sources", "cafe_match_reviews"))
    assert counts == (2, 4, 1)

    second = _run(db)
    assert second.ok, second.summary
    assert tuple(len(db.rows(t)) for t in ("cafes", "cafe_sources", "cafe_match_reviews")) == (
        counts
    )
    stats = second.data["stats"]
    assert isinstance(stats, dict)
    assert stats["new_cafes"] == 0
    assert stats["review_queue"] == 0
    assert stats["linked_refresh"] == 3


def test_spec_overpass_failure_is_a_failed_step_without_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeUrlopen([(429, b"quota secret-osm-body"), (429, b"quota secret-osm-body")])
    install_urlopen(monkeypatch, fake)
    db = _seeded_db()
    result = _run(db)
    assert result.ok is False
    reported = result.summary + json.dumps(result.data, default=str)
    assert "secret-osm-body" not in reported
    assert SECRET not in reported
    assert not db.writes(), "nothing is written when the fetch fails"


# Criterion 6: listed by the CLI; the suite is offline.


def test_criterion_6_python_m_pipeline_list_includes_osm_refresh() -> None:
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
    names = proc.stdout.splitlines()
    assert STEP in names
    assert "overture_refresh" in names and "healthcheck" in names


def test_criterion_6_cli_registers_osm_refresh_on_import(
    capsys: pytest.CaptureFixture[str],
) -> None:
    from pipeline.cli import main

    assert main(["list"]) == 0
    assert STEP in capsys.readouterr().out.splitlines()


def test_criterion_6_network_is_unavailable_in_this_suite() -> None:
    with pytest.raises(AssertionError, match="network access attempted"):
        socket.create_connection(("overpass-api.de", 443), timeout=1)
    with pytest.raises(AssertionError, match="network access attempted"):
        socket.getaddrinfo("overpass-api.de", 443)
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        with pytest.raises(AssertionError, match="network access attempted"):
            s.connect(("127.0.0.1", 9))
    finally:
        s.close()


def test_criterion_6_default_fetch_cannot_reach_the_network_unpatched() -> None:
    """With urlopen left real, the blocked sockets stop the default fetch: no live call."""
    from tests.osm_support import osm_module, overpass_module

    query, fetch = osm_module().OVERPASS_QUERY, overpass_module().fetch
    assert urllib.request.urlopen.__module__ == "urllib.request"
    with pytest.raises(BaseException) as info:  # noqa: B017 - any failure, never a payload
        fetch(query)
    assert not isinstance(info.value, KeyboardInterrupt)


def test_criterion_6_step_runs_fully_offline(overpass: FakeUrlopen) -> None:
    result = _run(_seeded_db())
    assert result.ok, result.summary
    assert len(overpass.calls) >= 1
