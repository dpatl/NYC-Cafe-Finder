"""Lineage contract of the places steps (task 472, opportunity 152).

``pipeline.lineage`` declares what every places step reads and writes (``STEP_IO``),
finds what the code really does (``table_calls``) and finds cycles (``find_cycles``).
These tests hold the declared design to its shape, and the code to the declaration.

A case of ``test_criterion_4_code_matches_its_declaration`` whose step still has the old
read-then-write path is ``xfail(strict=True)`` and names the task
that flips it. That task removes the mark: strict makes a forgotten mark fail the suite.
"""

from __future__ import annotations

import graphlib
import importlib
import os
import random
import subprocess
import sys
import textwrap
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parent.parent
STEPS_DIR = ROOT / "pipeline" / "steps"

Edge = tuple[str, str]

LIVE = {"cafes", "cafe_sources", "cafe_field_sources", "cafe_match_reviews"}
STATE = {"cafe_identity", "match_decisions", "cafe_overrides", "cafe_match_holds"}
LANDING = {
    "dohmh_land": "dohmh_places",
    "overture_refresh": "overture_places",
    "osm_refresh": "osm_places",
}
SHADOW = {
    "places_build_cafes",
    "places_build_sources",
    "places_build_field_sources",
    "places_build_reviews",
}
STEPS = {*LANDING, "places_build", "places_publish"}

# What overture_refresh and osm_refresh do before task 475 makes them land-only.
OLD_READS = LIVE
OLD_WRITES = LIVE | {"harvest_requests"}


@pytest.fixture
def lineage() -> Any:
    """The module under test, loaded per test so each test reports its own failure."""
    return importlib.import_module("pipeline.lineage")


def _edges(step_io: Mapping[str, tuple[Iterable[str], Iterable[str]]]) -> list[Edge]:
    """Read table -> step, and step -> written table."""
    edges: list[Edge] = []
    for step, (reads, writes) in step_io.items():
        edges += [(table, step) for table in reads]
        edges += [(step, table) for table in writes]
    return edges


def _nodes(cycles: Iterable[Iterable[str]]) -> set[frozenset[str]]:
    """Each cycle as its set of nodes: start node and a repeated end node do not matter."""
    return {frozenset(cycle) for cycle in cycles}


def _calls(lineage: Any, path: Path) -> tuple[set[str], set[str]]:
    reads, writes = lineage.table_calls(path)
    return set(reads), set(writes)


def _module(tmp_path: Path, source: str) -> Path:
    path = tmp_path / "fixture_step.py"
    path.write_text(textwrap.dedent(source), encoding="utf-8")
    return path


# --- criterion 1: today's code has the cycle, the declared design has none ------------


@pytest.mark.parametrize("step", ["overture_refresh", "osm_refresh"])
def test_criterion_1_todays_refresh_code_has_the_cycle(lineage: Any, step: str) -> None:
    """Runs on the live step modules, so task 475 (land-only refreshes) deletes this test;
    the recorded edges below keep the regression."""
    reads, writes = _calls(lineage, STEPS_DIR / f"{step}.py")
    assert reads == OLD_READS
    assert writes == OLD_WRITES
    cycles = lineage.find_cycles(_edges({step: (reads, writes)}))
    assert any(LIVE <= set(cycle) for cycle in cycles), cycles


def test_criterion_1_recorded_old_flow_is_one_cycle_through_all_four_live_tables(
    lineage: Any,
) -> None:
    old = {step: (OLD_READS, OLD_WRITES) for step in ("overture_refresh", "osm_refresh")}
    cycles = lineage.find_cycles(_edges(old))
    assert any(LIVE <= set(cycle) for cycle in cycles), cycles
    # Written by both and read by neither, so on no cycle.
    assert all("harvest_requests" not in cycle for cycle in cycles)


def test_criterion_1_declared_design_has_no_cycle(lineage: Any) -> None:
    edges = _edges(lineage.STEP_IO)
    assert edges, "STEP_IO declares nothing"
    assert lineage.find_cycles(edges) == []


@pytest.mark.parametrize("table", sorted(LIVE))
def test_criterion_1_build_reading_a_live_table_would_be_caught(lineage: Any, table: str) -> None:
    """The regression this contract exists for: publish -> live table -> build -> publish."""
    cycles = lineage.find_cycles([*_edges(lineage.STEP_IO), (table, "places_build")])
    assert any({table, "places_build", "places_publish"} <= set(c) for c in cycles), cycles


# --- criterion 2: find_cycles ---------------------------------------------------------


def test_criterion_2_self_edge_is_one_cycle(lineage: Any) -> None:
    cycles = lineage.find_cycles([("a", "a")])
    assert len(cycles) == 1
    assert set(cycles[0]) == {"a"}


def test_criterion_2_three_node_ring_is_one_cycle_whatever_the_edge_order(lineage: Any) -> None:
    ring = [("a", "b"), ("b", "c"), ("c", "a")]
    for edges in (ring, ring[::-1], [ring[1], ring[2], ring[0]], [*ring, ring[0]]):
        cycles = lineage.find_cycles(edges)
        assert len(cycles) == 1, edges
        assert set(cycles[0]) == {"a", "b", "c"}


@pytest.mark.parametrize(
    "edges",
    [
        pytest.param([], id="empty"),
        pytest.param([("a", "b")], id="one-edge"),
        pytest.param([("a", "b"), ("a", "b")], id="repeated-edge"),
        pytest.param([("a", "b"), ("a", "c"), ("b", "d"), ("c", "d")], id="diamond"),
        pytest.param([("a", "c"), ("b", "c"), ("a", "b")], id="shortcut"),
    ],
)
def test_criterion_2_dag_has_no_cycle(lineage: Any, edges: list[Edge]) -> None:
    assert lineage.find_cycles(edges) == []


def test_criterion_2_separate_cycles_are_each_returned(lineage: Any) -> None:
    edges = [("x", "a"), ("a", "b"), ("b", "a"), ("b", "c"), ("c", "d"), ("d", "c"), ("s", "s")]
    cycles = lineage.find_cycles(edges)
    assert len(cycles) == 3
    assert _nodes(cycles) == {frozenset("ab"), frozenset("cd"), frozenset("s")}


def test_criterion_2_sweep_random_graphs_find_exactly_the_nodes_on_a_cycle(lineage: Any) -> None:
    rng = random.Random(472)
    cyclic = 0
    for _ in range(300):
        names = "abcdefgh"[: rng.randint(1, 8)]
        edges = [(rng.choice(names), rng.choice(names)) for _ in range(rng.randint(0, 10))]
        reach = set(edges)
        for via in names:
            reach |= {(a, d) for a, b in reach if b == via for c, d in reach if c == via}
        on_a_cycle = {n for n in names if (n, n) in reach}

        sorter: graphlib.TopologicalSorter[str] = graphlib.TopologicalSorter()
        for a, b in edges:
            sorter.add(b, a)
        try:
            sorter.prepare()
            assert not on_a_cycle
        except graphlib.CycleError:
            assert on_a_cycle
            cyclic += 1

        cycles = lineage.find_cycles(edges)
        assert {n for cycle in cycles for n in cycle} == on_a_cycle, edges
    assert 50 < cyclic < 250  # the sample holds plenty of both kinds


# --- criterion 3: table_calls ---------------------------------------------------------


def test_criterion_3_select_upsert_and_rpc(lineage: Any, tmp_path: Path) -> None:
    path = _module(
        tmp_path,
        """
        def run(ctx):
            ctx.client.table("landed").select("id,name").execute()
            ctx.client.table("shadow").upsert([{"id": 1}], on_conflict="id").execute()
            ctx.client.rpc("publish_it", {"dry_run": True}).execute()
        """,
    )
    assert _calls(lineage, path) == ({"landed"}, {"shadow", "publish_it"})


@pytest.mark.parametrize(
    ("call", "is_write"),
    [
        ('.select("*")', False),
        (".insert({})", True),
        (".upsert({})", True),
        (".update({})", True),
        (".delete()", True),
    ],
)
def test_criterion_3_each_verb_is_classified(
    lineage: Any, tmp_path: Path, call: str, is_write: bool
) -> None:
    path = _module(
        tmp_path,
        f"""
        def run(client):
            return (
                client.table("t")
                {call}
                .eq("id", 1)
                .execute()
            )
        """,
    )
    assert _calls(lineage, path) == ((set(), {"t"}) if is_write else ({"t"}, set()))


def test_criterion_3_table_read_and_written_is_in_both_sets(lineage: Any, tmp_path: Path) -> None:
    path = _module(
        tmp_path,
        """
        def run(client):
            client.table('both').select('id').execute()
            client.table('both').update({'a': 1}).eq('id', 1).execute()
        """,
    )
    assert _calls(lineage, path) == ({"both"}, {"both"})


def test_criterion_3_comments_and_docstrings_are_not_calls(lineage: Any, tmp_path: Path) -> None:
    path = _module(
        tmp_path,
        '''
        """Once did client.table("in_docstring").select("*") and client.rpc("in_doc", {})."""

        # client.table("in_comment").upsert([])
        NAME = "just_a_string"
        ''',
    )
    assert _calls(lineage, path) == (set(), set())


def test_criterion_3_module_is_read_not_run(lineage: Any, tmp_path: Path) -> None:
    path = _module(
        tmp_path,
        """
        raise RuntimeError("table_calls must not execute the module")

        def run(client):
            client.table("t").select("*").execute()
        """,
    )
    assert _calls(lineage, path) == ({"t"}, set())


def test_criterion_3_calls_behind_a_pipeline_places_import_are_found(
    lineage: Any, tmp_path: Path
) -> None:
    path = _module(
        tmp_path,
        """
        from pipeline.places.provenance import record_request

        def run(client):
            return record_request(client, "osm", "overpass", {}, "2026-12-30")
        """,
    )
    _, writes = _calls(lineage, path)
    assert "harvest_requests" in writes


@pytest.mark.parametrize(
    ("step", "rpc"),
    [
        ("creators_link", "link_creator_documents"),
        ("profiles_refresh", "refresh_cafe_profiles"),
    ],
)
def test_criterion_3_real_rpc_steps(lineage: Any, step: str, rpc: str) -> None:
    assert _calls(lineage, STEPS_DIR / f"{step}.py") == (set(), {rpc})


@pytest.mark.parametrize("name", ['"places_publish"', "RPC"], ids=["literal", "constant"])
def test_task473_places_publish_rpc_counts_as_the_tables_behind_it(
    lineage: Any, tmp_path: Path, name: str
) -> None:
    """Only this function is known: another rpc in the same module is still its own name."""
    path = _module(
        tmp_path,
        f"""
        RPC = "places_publish"

        def run(client):
            client.rpc({name}, {{"dry_run": True}}).execute()
            client.rpc("places_publish_other", {{}}).execute()
        """,
    )
    assert _calls(lineage, path) == (SHADOW, LIVE | {"places_publish_other"})


# --- criterion 4: shape of the declared design, and code against declaration ----------


def test_criterion_4_declares_every_places_step(lineage: Any) -> None:
    assert set(lineage.STEP_IO) >= STEPS


@pytest.mark.parametrize("step", sorted(LANDING))
def test_criterion_4_landing_step_touches_only_its_own_table(lineage: Any, step: str) -> None:
    reads, writes = lineage.STEP_IO[step]
    # Reading its own landing table back would be a cycle, so only the raw input is read.
    assert set(reads) == ({"_cafes_raw"} if step == "dohmh_land" else set())
    assert set(writes) == {LANDING[step], "harvest_requests"}


def test_criterion_4_only_places_publish_writes_the_live_tables(lineage: Any) -> None:
    writers = {
        table: {step for step, (_, writes) in lineage.STEP_IO.items() if table in writes}
        for table in LIVE
    }
    assert writers == {table: {"places_publish"} for table in LIVE}


def test_criterion_4_places_build_reads_landing_and_state_never_live(lineage: Any) -> None:
    reads, writes = lineage.STEP_IO["places_build"]
    assert not set(reads) & LIVE
    assert set(reads) == {*LANDING.values(), *STATE}
    assert set(writes) == SHADOW


def test_criterion_4_places_publish_moves_shadow_to_live(lineage: Any) -> None:
    reads, writes = lineage.STEP_IO["places_publish"]
    assert set(reads) == SHADOW
    assert set(writes) == LIVE


def test_criterion_4_no_step_writes_the_state_tables(lineage: Any) -> None:
    written = {table for _, writes in lineage.STEP_IO.values() for table in writes}
    assert not written & STATE


def _until(step: str, task: int, why: str) -> Any:
    mark = pytest.mark.xfail(
        strict=True, raises=AssertionError, reason=f"task {task} flips this: {why}"
    )
    return pytest.param(step, marks=mark, id=step)


@pytest.mark.parametrize(
    "step",
    [
        "dohmh_land",
        "places_build",
        "places_publish",
        _until("overture_refresh", 475, "the step still reads and writes the live tables"),
        _until("osm_refresh", 475, "the step still reads and writes the live tables"),
    ],
)
def test_criterion_4_code_matches_its_declaration(lineage: Any, step: str) -> None:
    path = STEPS_DIR / f"{step}.py"
    assert path.is_file(), f"{step} has no module yet"
    reads, writes = lineage.STEP_IO[step]
    assert _calls(lineage, path) == (set(reads), set(writes))


# --- criterion 5: the printed edge list -----------------------------------------------


def test_criterion_5_module_prints_one_sorted_line_per_edge(lineage: Any) -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("SUPABASE")}
    result = subprocess.run(
        [sys.executable, "-m", "pipeline.lineage"],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert result.returncode == 0, result.stderr
    lines = result.stdout.splitlines()
    expected = [
        f"{kind} {first} {second}"
        for step, (reads, writes) in lineage.STEP_IO.items()
        for kind, first, second in (
            *(("reads", table, step) for table in set(reads)),
            *(("writes", step, table) for table in set(writes)),
        )
    ]
    assert lines == sorted(expected)
    assert "reads _cafes_raw dohmh_land" in lines
    assert "writes places_publish cafes" in lines
