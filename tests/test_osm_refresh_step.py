"""Tests of the ``osm_refresh`` step (task 29; task 475).

Task 475 made the step land-only: it upserts ``osm_places`` and one ``harvest_requests`` row
(``tests/test_task475_refresh_land_only.py`` pins that). What task 29 asked of the loaded
elements (criterion 5: link, new cafe, pending review, hours) is checked here on the build of
the landed rows, next to a landed and pinned DOHMH cafe at the node's spot.

Offline: sockets and DNS are blocked, ``urllib.request.urlopen`` is replaced by
``tests.osm_support.FakeUrlopen`` serving ``tests/fixtures/osm_overpass.json``.
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Any

import pytest

from pipeline.places.osm import OVERPASS_QUERY
from tests.osm_support import (
    DOHMH_CAFE_NAME,
    NODE_KEY,
    OUTSIDE_KEY,
    RELATION_KEY,
    WAY_KEY,
    FakeUrlopen,
    block_network,
    body_text,
    fixture_bytes,
    no_sleep,
)
from tests.task470_support import REQUESTS
from tests.task475_support import (
    OSM,
    TOMPKINS_ID,
    build_landed,
    cafes,
    dohmh_inputs,
    landed,
    links,
    memory,
    refresh,
    reviews,
    same_build,
    serve,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
STEP = "osm_refresh"


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 6: no network at all; retry waits are not slept."""
    block_network(monkeypatch)
    no_sleep(monkeypatch)


@pytest.fixture
def overpass(monkeypatch: pytest.MonkeyPatch) -> FakeUrlopen:
    return serve(monkeypatch, [(200, fixture_bytes())])


@pytest.fixture
def built(monkeypatch: pytest.MonkeyPatch, overpass: FakeUrlopen) -> Any:
    """The shadow tables built from the landed elements."""
    db = memory(OSM)
    refresh(db, OSM)
    return build_landed(monkeypatch, (db, OSM), **dohmh_inputs())


# Criterion 5, on the build.


def test_criterion_5_links_element_matching_existing_dohmh_cafe(built: Any) -> None:
    assert links(built, "osm")[NODE_KEY[1]] == TOMPKINS_ID
    names = [c["name"] for c in cafes(built).values()]
    assert names.count(DOHMH_CAFE_NAME) == 1  # linked, not duplicated
    assert "Tompkins Corner Coffee" not in names


def test_criterion_5_builds_new_cafe_and_pending_review(built: Any) -> None:
    found = links(built, "osm")
    assert set(found) == {NODE_KEY[1], WAY_KEY[1], RELATION_KEY[1]}
    assert OUTSIDE_KEY[1] not in found
    (new,) = [i for i, c in cafes(built).items() if c["name"] == "Fifth Avenue Beans"]
    assert found[WAY_KEY[1]] == new
    assert found[RELATION_KEY[1]] is None  # no address, no website
    assert reviews(built) == {(*RELATION_KEY, None): 1}
    assert [r["status"] for r in built["places_build_reviews"]] == ["pending"]


def test_criterion_5_linked_cafe_gets_opening_hours_filled(built: Any) -> None:
    assert cafes(built)[TOMPKINS_ID]["opening_hours"] == "Mo-Fr 07:00-19:00; Sa,Su 08:00-18:00"


def test_criterion_5_raw_keeps_the_osm_tags(overpass: FakeUrlopen) -> None:
    db = memory(OSM)
    refresh(db, OSM)
    tags = landed(db, OSM)[NODE_KEY[1]]["raw"]["tags"]
    assert (tags["internet_access"], tags["outdoor_seating"]) == ("wlan", "yes")


def test_criterion_5_second_run_builds_the_same(
    monkeypatch: pytest.MonkeyPatch, overpass: FakeUrlopen
) -> None:
    db = memory(OSM)
    refresh(db, OSM)
    first = build_landed(monkeypatch, (db, OSM), **dohmh_inputs())
    refresh(db, OSM)
    assert same_build(build_landed(monkeypatch, (db, OSM), **dohmh_inputs())) == same_build(first)


def test_task78_criterion_1_the_request_row_holds_the_query_sent(overpass: FakeUrlopen) -> None:
    db = memory(OSM)
    refresh(db, OSM)
    (request,) = db.tables[REQUESTS]
    assert OVERPASS_QUERY in request["query_or_params"].values()
    assert OVERPASS_QUERY in body_text(overpass.calls[0].request.data)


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
