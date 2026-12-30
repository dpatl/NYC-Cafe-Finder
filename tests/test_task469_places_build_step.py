"""Acceptance tests for task 469: the ``places_build`` step.

Interface pinned here where the spec leaves it open:

- the dry run is chosen by the environment variable ``PLACES_BUILD_DRY_RUN`` (``os.environ``):
  ``1`` is a dry run; unset, empty or ``0`` is a real one; any other value never writes;
- ``data["counts"]`` has exactly the eight keys of the spec, in a real run too. ``legacy`` is
  the pinned cafes, ``new`` the others, ``links`` / ``unlinked`` the source rows with and
  without a cafe;
- two cafes with one id: ``ok=False``, nothing written, ``counts["id_collisions"] >= 1``;
- ``data["unreadable"]``: landing table -> number of rows the mapper cannot read (no usable
  name, not an object, ...). They are left out of the build, never dropped silently;
- a cafe with no name: its id is in the result, and no null name is written. Whether the
  rest of the build is still written, or refused whole, is left open;
- a failed write: ``ok=False``, error type only, and no half build left in the tables.

DOHMH records are read as the live cafes were made from them: ``"0"`` and missing
coordinates and borough ``"0"`` are null, runs of spaces are one space. A record without
coordinates is still that cafe's record.

No network, no database (``tests/places_build_step_support.py``).
"""

from __future__ import annotations

import copy
import dataclasses
import importlib
import json
import os
import socket
import subprocess
import sys
import uuid
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

import pytest

from pipeline.places import build as build_module
from pipeline.places.build import DohmhRecord, MatchDecisionRow, Override, build_cafes
from pipeline.places.osm import from_osm
from pipeline.places.overture import from_overture
from pipeline.settings import Settings
from tests import places_build_step_support as s
from tests.places_build_step_support import Call, FakeApiError, FakeClient, Row

ROOT = Path(__file__).resolve().parent.parent
STEP = "places_build"
DRY = "PLACES_BUILD_DRY_RUN"
COUNT_KEYS = {
    "cafes",
    "legacy",
    "new",
    "links",
    "unlinked",
    "reviews",
    "field_sources",
    "id_collisions",
}
SECRET = "sb_secret_do_not_print at https://db.internal/rest"
STALE = "00000000-0000-4000-8000-0000000000aa"
STALE_2 = "ffffffff-ffff-4fff-bfff-ffffffffffff"
COLLIDING = ("test-7805366", "test-45521362")  # one id under the id rule (task 468)


@pytest.fixture(autouse=True)
def _offline_and_clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (DRY, "SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# --- helpers ---------------------------------------------------------------------------


def _run(client: FakeClient) -> Any:
    from pipeline.steps import STEPS, StepContext, StepResult, discover_steps

    discover_steps()
    assert STEP in STEPS, "the step places_build is not registered"
    settings = Settings(supabase_url="https://example.supabase.co", supabase_service_key="k")
    context = StepContext(settings=settings, client=client)  # type: ignore[arg-type]
    result = STEPS[STEP](context)
    assert isinstance(result, StepResult)
    text = _text(result)  # also: data must be strict JSON
    assert SECRET not in text and "sb_secret" not in text
    return result


def _text(result: Any) -> str:
    return str(result.summary) + json.dumps(result.data, allow_nan=False, ensure_ascii=False)


def _ok(client: FakeClient) -> Any:
    result = _run(client)
    assert result.ok, result.summary
    return result


def _dry(monkeypatch: pytest.MonkeyPatch, client: FakeClient) -> Any:
    monkeypatch.setenv(DRY, "1")
    result = _run(client)
    monkeypatch.delenv(DRY)
    assert client.writes == []
    return result


def _dohmh_record(raw: Row, live: Row) -> DohmhRecord:
    return DohmhRecord(
        camis=raw["camis"],
        phone=raw["phone"],
        **{
            k: live[k]
            for k in (
                "name",
                "address",
                "borough",
                "zipcode",
                "latitude",
                "longitude",
                "neighborhood_code",
                "last_inspection_date",
            )
        },
    )


@dataclasses.dataclass
class Recorded:
    """Real landed rows and hand-kept state, and what the pure build makes of them."""

    inputs: dict[str, list[Row]]
    output: Any

    def expected(self) -> dict[str, list[Row]]:
        """The shadow rows without ``build_id``, as the fake stores them."""
        parts = (
            self.output.cafes,
            self.output.sources,
            self.output.field_sources,
            self.output.reviews,
        )
        extra: Row = {"fetched_at": None, "notes": None}
        return {
            name: [
                {
                    **(extra if name == "places_build_field_sources" else {}),
                    **{f.name: _plain(getattr(row, f.name)) for f in dataclasses.fields(row)},
                }
                for row in rows
            ]
            for name, rows in zip(s.SHADOW, parts, strict=True)
        }


def _plain(value: Any) -> Any:
    return dict(value) if hasattr(value, "items") else value


def _oracle(inputs: dict[str, list[Row]], dohmh: Iterable[DohmhRecord]) -> Any:
    """``build_cafes`` on the same rows, read without the step."""
    overture = [from_overture(r["raw"]) for r in inputs["overture_places"]]
    osm = [from_osm(r["raw"]) for r in inputs["osm_places"]]
    return build_cafes(
        {
            "overture": [c for c in overture if c is not None],
            "osm": [c for c in osm if c is not None],
        },
        {(r["source"], r["source_id"]): r["cafe_id"] for r in inputs["cafe_identity"]},
        [
            MatchDecisionRow(r["source"], r["source_id"], r["candidate_cafe_id"], r["decision"])
            for r in inputs["match_decisions"]
        ],
        [Override(r["cafe_id"], r["field"], r["value"]) for r in inputs["cafe_overrides"]],
        list(dohmh),
        harvest_request_ids={
            (source, r["source_id"]): r["harvest_request_id"]
            for source in ("dohmh", "overture", "osm")
            for r in inputs[f"{source}_places"]
        },
    )


def _make_recorded(places: int | None = None) -> Recorded:
    """183 + 38 DOHMH records on their live cafes, 346 + 7 Overture places, OSM elements.

    A tenth of the DOHMH keys is left unpinned (new cafes). The decisions are taken on keys
    the build holds for review without them, so every kind of decision has an effect.
    """
    live = s.dohmh_live()
    sampled = {v["id"] for _, v in live}
    live += [(raw, v) for raw, v in s.east_village_dohmh() if v["id"] not in sampled]
    odd = s.load("task469", "overture_odd_live_2026-12-30.json")
    recorded = s.load("overture_recorded", "places.json")[:places]
    elements = [e for e in s.load("osm_overpass.json")["elements"] if from_osm(e) is not None]
    assert elements
    inputs: dict[str, list[Row]] = {
        "dohmh_places": [s.dohmh_row(raw, 11) for raw, _ in live],
        "overture_places": [
            s.overture_row(raw, 22 if i % 3 else None)
            for i, raw in enumerate([*recorded, *(o["raw"] for o in odd)])
        ],
        "osm_places": [s.osm_row(e, 33) for e in elements],
        "cafe_identity": [
            *(s.pin("dohmh", raw["camis"], v["id"]) for i, (raw, v) in enumerate(live) if i % 10),
            *(s.pin("overture", o["raw"]["id"], o["cafe_id"]) for o in odd if o["cafe_id"]),
        ],
        "match_decisions": [],
        "cafe_overrides": [
            s.override(live[1][1]["id"], "name", "Café “Übung” ☕"),
            s.override(live[2][1]["id"], "latitude", "40.7"),
            s.override(live[3][1]["id"], "phone", None),
        ],
        # Task 511: its key is not landed, so it changes nothing in the build.
        "cafe_match_holds": [
            s.hold(
                "overture",
                "never-landed",
                s.place("never-landed", "Never Landed", 40.7),
                [{"candidate_cafe_id": None, "score": 1.0, "reasons": {}}],
            )
        ],
    }
    dohmh = [_dohmh_record(raw, v) for raw, v in live]
    held = [
        r for r in _oracle(inputs, dohmh).reviews if r.candidate_cafe_id is not None
    ]  # sorted by key
    keys = list({(r.source, r.source_id): r.candidate_cafe_id for r in held}.items())
    assert len(keys) >= 3
    for i, ((source, source_id), candidate) in enumerate(keys[:6]):
        what = ("rejected", "merged", "new")[i % 3]
        inputs["match_decisions"].append(
            s.decision(source, source_id, None if what == "new" else candidate, what)
        )
    return Recorded(inputs, _oracle(inputs, dohmh))


_CACHE: dict[int | None, Recorded] = {}


def _cached(places: int | None) -> Recorded:
    if places not in _CACHE:
        _CACHE[places] = _make_recorded(places)
    return copy.deepcopy(_CACHE[places])


@pytest.fixture
def recorded() -> Recorded:
    return _cached(None)


@pytest.fixture
def compact() -> Recorded:
    """The same with 60 of the 346 places, for the many failure cases."""
    return _cached(60)


def _small() -> dict[str, list[Row]]:
    """A pinned DOHMH cafe with an Overture member, a new cafe and a far OSM one."""
    raw, live = s.dohmh_live()[0]
    website: Row = {"websites": ["https://example.com/a"]}
    return {
        "dohmh_places": [s.dohmh_row(raw, 11)],
        "overture_places": [
            s.overture_row(s.place("ov-a", "Pinned Beans", 40.70, **website), 22),
            s.overture_row(s.place("ov-b", "Lonely Lantern", 40.60)),
        ],
        "osm_places": [
            s.osm_row(
                {
                    "type": "node",
                    "id": 5,
                    "lat": 40.85,
                    "lon": -73.88,
                    "tags": {
                        "amenity": "cafe",
                        "name": "Bronx Kettle",
                        "addr:postcode": "10458",
                        "website": "https://bronxkettle.example",
                    },
                },
                33,
            )
        ],
        "cafe_identity": [
            s.pin("dohmh", raw["camis"], live["id"]),
            s.pin("overture", "ov-a", live["id"]),
        ],
        "match_decisions": [],
        "cafe_overrides": [],
    }


def _expected_counts(client: FakeClient, inputs: dict[str, list[Row]]) -> dict[str, int]:
    """The counts, taken from the written rows."""
    rows = client.shadow()
    cafes = {r["id"] for r in rows["places_build_cafes"]}
    pinned = {r["cafe_id"] for r in inputs["cafe_identity"]}
    links = [r["cafe_id"] for r in rows["places_build_sources"]]
    return {
        "cafes": len(rows["places_build_cafes"]),
        "legacy": len(cafes & pinned),
        "new": len(cafes - pinned),
        "links": sum(c is not None for c in links),
        "unlinked": sum(c is None for c in links),
        "reviews": len(rows["places_build_reviews"]),
        "field_sources": len(rows["places_build_field_sources"]),
        "id_collisions": 0,
    }


def _seed_stale(client: FakeClient, build_id: str) -> None:
    """Rows of an earlier build of other inputs."""
    client.tables["places_build_cafes"].append(
        {
            **dict.fromkeys(s.SHADOW_COLUMNS["places_build_cafes"]),
            "build_id": build_id,
            "id": 1,
            "name": "Gone",
        }
    )
    client.tables["places_build_sources"].append(
        {
            "build_id": build_id,
            "cafe_id": 1,
            "source": "overture",
            "source_id": "gone",
            "name": "Gone",
            "confidence": None,
            "raw": {},
        }
    )


# --- criterion 1: the tables it names --------------------------------------------------


def test_criterion_1_reads_the_seven_inputs_and_writes_the_four_shadow_tables(
    recorded: Recorded,
) -> None:
    client = FakeClient(recorded.inputs)
    before = copy.deepcopy({name: client.tables[name] for name in s.INPUTS})
    _ok(client)
    assert {kind for kind, _ in client.named} == {"table"}
    assert {name for _, name in client.named} == {*s.INPUTS, *s.SHADOW}
    assert client.reads == set(s.INPUTS)
    assert {c.table for c in client.writes} == set(s.SHADOW)
    assert {c.method for c in client.writes} <= {"insert", "delete"}
    assert {name: client.tables[name] for name in s.INPUTS} == before


def test_criterion_1_shadow_rows_are_the_builds_output(recorded: Recorded) -> None:
    """Real records with pins, all three decisions and overrides, under one new build id."""
    client = FakeClient(recorded.inputs)
    _ok(client)
    assert s.content(client.shadow()) == s.content(recorded.expected())
    (build_id,) = client.build_ids()
    assert uuid.UUID(build_id)
    assert all(client.shadow().values()), "the sample must put rows in every shadow table"


def test_criterion_1_sweep_dohmh_records_give_the_live_cafe_values() -> None:
    """Every sampled DOHMH record, odd ones included, reads as its live cafe does."""
    sample = s.dohmh_live()
    client = FakeClient(
        {
            "dohmh_places": [s.dohmh_row(raw) for raw, _ in sample],
            "cafe_identity": [s.pin("dohmh", raw["camis"], v["id"]) for raw, v in sample],
        }
    )
    result = _ok(client)
    assert not any(result.data["unreadable"].values())
    built = {r["id"]: r for r in client.tables["places_build_cafes"]}
    wrong = [
        (raw, column, built[live["id"]][column])
        for raw, live in sample
        for column, value in {**live, "camis": raw["camis"], "phone": raw["phone"]}.items()
        if built[live["id"]][column] != value
    ]
    assert wrong == []
    assert len(built) == len(sample)
    # A placeholder is no value, so it has no source either.
    fields = client.tables["places_build_field_sources"]
    assert [f for f in fields if f["value"] in ("0", "0.0", "")] == []
    assert "zipcode" not in {f["field"] for f in fields}


def test_criterion_1_field_sources_carry_the_landed_rows_request_id() -> None:
    client = FakeClient(_small())
    _ok(client)
    ids = {
        (f["source"], f["source_record_id"]): f["harvest_request_id"]
        for f in client.tables["places_build_field_sources"]
    }
    camis = s.dohmh_live()[0][0]["camis"]
    assert ids == {
        ("dohmh", camis): 11,
        ("overture", "ov-a"): 22,
        ("overture", "ov-b"): None,
        ("osm", "node/5"): 33,
    }


@pytest.mark.parametrize("cap", [1000, 40])
def test_criterion_1_reads_past_the_response_cap(recorded: Recorded, cap: int) -> None:
    """Pages need an order by a unique key; ``id`` does not exist in these tables."""
    client = FakeClient(recorded.inputs, cap=cap)
    _ok(client)
    assert s.content(client.shadow()) == s.content(recorded.expected())


def test_criterion_1_more_than_a_thousand_rows_in_every_paged_table() -> None:
    n = 1205
    fields = ("address", "borough", "name", "opening_hours", "phone", "website", "zipcode")
    width = len(fields)  # so that a page ends inside one cafe's overrides
    places = [s.place(f"ov-{i:05d}", f"Place {i}", 40.55 + i * 0.0002) for i in range(n)]
    ids = [r["id"] for r in places]
    inputs = {
        "overture_places": [s.overture_row(p) for p in places],
        "cafe_identity": [s.pin("overture", k, 100 + i) for i, k in enumerate(ids)],
        # Several rows per cafe and per key: neither table is unique on its first column.
        "cafe_overrides": [
            s.override(100 + i // width, fields[i % width], f"value {i}") for i in range(n)
        ],
        "match_decisions": [
            s.decision("overture", ids[i // 2], 5000 + i, "rejected") for i in range(n)
        ],
    }
    client = FakeClient(inputs)
    counts = _ok(client).data["counts"]
    assert (counts["cafes"], counts["legacy"], counts["links"]) == (n, n, n)
    cafes = {r["id"]: r for r in client.tables["places_build_cafes"]}
    assert len(client.tables["places_build_cafes"]) == n
    for i in range(n):
        assert cafes[100 + i // width][fields[i % width]] == f"value {i}"


@pytest.mark.parametrize(
    ("table", "change", "readable"),
    [
        pytest.param("overture_places", {"latitude": None}, False, id="overture-no-latitude"),
        pytest.param("overture_places", {"names": {"primary": " "}}, False, id="overture-no-name"),
        pytest.param("overture_places", None, False, id="overture-raw-is-a-list"),
        pytest.param("dohmh_places", {"dba": "  "}, False, id="dohmh-blank-name"),
        pytest.param("dohmh_places", {"dba": 7}, False, id="dohmh-name-is-a-number"),
        pytest.param("dohmh_places", None, False, id="dohmh-raw-is-a-list"),
        pytest.param("dohmh_places", {"latitude": "abc"}, True, id="dohmh-text-latitude"),
        pytest.param("dohmh_places", {"latitude": "NaN"}, True, id="dohmh-nan-latitude"),
        pytest.param("dohmh_places", {"longitude": "-inf"}, True, id="dohmh-inf-longitude"),
        pytest.param("dohmh_places", {"street": None, "building": None}, True, id="dohmh-no-road"),
        pytest.param("osm_places", {"tags": {"amenity": "cafe"}}, False, id="osm-no-name"),
    ],
)
def test_spec_an_unreadable_landed_row_is_counted_and_never_stops_the_build(
    table: str, change: Row | None, readable: bool
) -> None:
    inputs = _small()
    inputs["cafe_identity"] = []
    row = copy.deepcopy(inputs[table][-1])
    source_id = {"dohmh_places": "99999999", "overture_places": "ov-bad", "osm_places": "node/6"}
    row["source_id"] = source_id[table]
    key = {"dohmh_places": "camis", "overture_places": "id", "osm_places": "id"}[table]
    row["raw"][key] = 6 if table == "osm_places" else row["source_id"]
    row["raw"] = [] if change is None else {**row["raw"], **change}
    inputs[table].append(row)
    client = FakeClient(inputs)
    result = _ok(client)
    unreadable = {k: v for k, v in result.data["unreadable"].items() if v}
    assert unreadable == ({} if readable else {table: 1})
    keys = {r["source_id"] for r in client.tables["places_build_sources"]}
    assert (row["source_id"] in keys) == readable
    assert {"ov-a", "ov-b", "node/5"} <= keys
    if readable:
        cafes = {r["camis"]: r for r in client.tables["places_build_cafes"]}
        assert "nan" not in json.dumps(cafes[row["source_id"]]).lower()


# --- criterion 2: dry run --------------------------------------------------------------


def test_criterion_2_dry_run_counts_and_writes_nothing(
    recorded: Recorded, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = FakeClient(recorded.inputs)
    _seed_stale(client, STALE)
    before = client.shadow()
    result = _dry(monkeypatch, client)
    assert result.ok is True, result.summary
    assert client.reads == set(s.INPUTS)
    assert client.shadow() == before
    counts = result.data["counts"]
    assert set(counts) == COUNT_KEYS
    assert all(type(v) is int for v in counts.values())
    assert counts["new"] and counts["reviews"] and counts["unlinked"]

    # The same numbers a real run writes.
    real = _ok(client)
    assert real.data["counts"] == counts == _expected_counts(client, recorded.inputs)


def test_criterion_2_dry_run_on_empty_tables(monkeypatch: pytest.MonkeyPatch) -> None:
    """The live state until the landing and backfill tasks have run."""
    result = _dry(monkeypatch, FakeClient())
    assert result.ok is True, result.summary
    assert result.data["counts"] == dict.fromkeys(COUNT_KEYS, 0)


@pytest.mark.parametrize("value", ["true", "TRUE", "yes", " 1 ", "2", "dry"])
def test_criterion_2_an_unclear_dry_run_value_never_writes(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    client = FakeClient(_small())
    _seed_stale(client, STALE)
    monkeypatch.setenv(DRY, value)
    _run(client)
    assert client.writes == []


@pytest.mark.parametrize("value", [None, "", "0"])
def test_criterion_2_unset_empty_or_zero_is_a_real_run(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    if value is not None:
        monkeypatch.setenv(DRY, value)
    client = FakeClient(_small())
    _ok(client)
    assert {c.table for c in client.writes} == set(s.SHADOW)


def test_criterion_2_dry_run_through_the_command_line(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from pipeline.cli import main

    client = FakeClient(_small())
    monkeypatch.setenv(DRY, "1")
    factory: Callable[[Settings], Any] = lambda _settings: client  # noqa: E731
    env = {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_KEY": "key", DRY: "1"}
    assert main(["run", STEP], env=env, client_factory=factory) == 0
    (line,) = capsys.readouterr().out.splitlines()
    assert set(json.loads(line)["data"]["counts"]) == COUNT_KEYS
    assert client.writes == []


def test_criterion_2_the_step_documents_its_environment_variable() -> None:
    path = ROOT / "pipeline" / "steps" / "places_build.py"
    assert path.is_file(), "the step places_build has no module yet"
    module = importlib.import_module("pipeline.steps.places_build")
    assert DRY in (module.__doc__ or "")


# --- criterion 3: running twice --------------------------------------------------------


def test_criterion_3_second_run_leaves_the_same_rows_and_counts(recorded: Recorded) -> None:
    client = FakeClient(recorded.inputs)
    first = _ok(client)
    rows, build = s.content(client.shadow()), client.build_ids()
    second = _ok(client)
    assert s.content(client.shadow()) == rows
    assert second.data["counts"] == first.data["counts"]
    assert len(client.build_ids()) == 1
    assert client.build_ids() != build, "every build has a new id"


def test_criterion_3_rows_of_every_earlier_build_are_replaced() -> None:
    """Including two leftovers at once, as after a run that could not delete."""
    client = FakeClient(_small())
    _seed_stale(client, STALE)
    _seed_stale(client, STALE_2)
    _ok(client)
    assert len(client.build_ids()) == 1
    assert not client.build_ids() & {STALE, STALE_2}
    assert "Gone" not in {r["name"] for r in client.tables["places_build_cafes"]}


def test_criterion_3_a_changed_input_shows_in_the_next_build() -> None:
    client = FakeClient(_small())
    _ok(client)
    client.tables["overture_places"] = [
        r for r in client.tables["overture_places"] if r["source_id"] != "ov-b"
    ]
    _ok(client)
    names = {r["name"] for r in client.tables["places_build_cafes"]}
    assert "Bronx Kettle" in names and "Lonely Lantern" not in names


# --- criterion 4: a failed read --------------------------------------------------------


@pytest.mark.parametrize("dry", [False, True], ids=["real", "dry"])
@pytest.mark.parametrize("nth", [1, 2], ids=["first-page", "second-page"])
@pytest.mark.parametrize("table", s.INPUTS)
def test_criterion_4_failed_read_names_the_table_and_type_and_writes_nothing(
    compact: Recorded, monkeypatch: pytest.MonkeyPatch, table: str, nth: int, dry: bool
) -> None:
    client = FakeClient(compact.inputs, cap=2)
    _seed_stale(client, STALE)
    before = client.shadow()
    seen = 0

    def rule(call: Call, when: str) -> Exception | None:
        nonlocal seen
        if call.table != table or when != "before":
            return None
        seen += 1
        return FakeApiError(SECRET) if seen == nth else None

    client.fail = rule
    if dry:
        monkeypatch.setenv(DRY, "1")
    result = _run(client)
    assert result.ok is False
    assert table in result.summary and "FakeApiError" in result.summary
    assert not [t for t in (*s.INPUTS, *s.SHADOW) if t != table and t in result.summary]
    assert client.writes == []
    assert client.shadow() == before


# --- a failed write leaves no half build -----------------------------------------------


@pytest.mark.parametrize("when", ["before", "after"], ids=["refused", "landed-but-error"])
@pytest.mark.parametrize("table", s.SHADOW)
def test_spec_failed_insert_leaves_no_half_build(compact: Recorded, table: str, when: str) -> None:
    client = FakeClient(compact.inputs)
    _ok(client)
    whole, old = s.content(client.shadow()), client.build_ids()
    failed = False

    def rule(call: Call, at: str) -> Exception | None:
        nonlocal failed
        if failed or call.table != table or call.method != "insert" or at != when:
            return None
        failed = True
        return FakeApiError(SECRET)

    client.fail = rule
    result = _run(client)
    assert failed
    assert result.ok is False
    assert "FakeApiError" in _text(result)
    # The earlier build may still be there; whatever is there is a whole build.
    assert client.build_ids() <= old
    for build_id in client.build_ids():
        assert s.content(client.shadow(), build_id) == whole

    client.fail = None
    _ok(client)
    assert len(client.build_ids()) == 1
    assert s.content(client.shadow()) == whole


@pytest.mark.parametrize("table", s.SHADOW)
def test_spec_failed_delete_is_not_ok_and_the_next_run_cleans_up(
    compact: Recorded, table: str
) -> None:
    client = FakeClient(compact.inputs)
    _ok(client)
    whole = s.content(client.shadow())

    def rule(call: Call, when: str) -> Exception | None:
        hit = call.table == table and call.method == "delete" and when == "before"
        return FakeApiError(SECRET) if hit else None

    client.fail = rule
    assert _run(client).ok is False
    left = client.build_ids()
    assert not left or any(s.content(client.shadow(), b) == whole for b in left)

    client.fail = None
    _ok(client)
    assert len(client.build_ids()) == 1
    assert s.content(client.shadow()) == whole


@pytest.mark.parametrize("table", s.SHADOW)
def test_spec_a_table_that_refuses_every_write_is_reported_and_healed_later(
    compact: Recorded, table: str
) -> None:
    client = FakeClient(compact.inputs)
    client.fail = lambda call, when: (
        FakeApiError(SECRET) if call.table == table and call.method != "select" else None
    )
    assert _run(client).ok is False
    client.fail = None
    _ok(client)
    assert len(client.build_ids()) == 1
    assert s.content(client.shadow()) == s.content(compact.expected())


# --- checks before writing -------------------------------------------------------------


def _refused(client: FakeClient, monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    """The results of a dry and a real run, both not ok and without a write."""
    _seed_stale(client, STALE)
    before = client.shadow()
    results = [_dry(monkeypatch, client), _run(client)]
    assert [r.ok for r in results] == [False, False]
    assert client.writes == []
    assert client.shadow() == before
    return results


@pytest.mark.parametrize("pinned", [False, True], ids=["two-new-cafes", "new-and-pinned"])
def test_spec_an_id_collision_is_counted_and_nothing_is_written(
    monkeypatch: pytest.MonkeyPatch, pinned: bool
) -> None:
    places = [s.place(k, f"Collide {i}", 40.6 + i / 10) for i, k in enumerate(COLLIDING)]
    inputs = {"overture_places": [s.overture_row(p) for p in places]}
    if pinned:
        first = from_overture(places[0])
        assert first is not None
        alone = build_cafes({"overture": [first]}, {}, [], [], [], harvest_request_ids={})
        inputs["cafe_identity"] = [s.pin("overture", COLLIDING[0], alone.cafes[0].id)]
    for result in _refused(FakeClient(inputs), monkeypatch):
        assert result.data["counts"]["id_collisions"] >= 1


@pytest.mark.parametrize(
    ("part", "change"),
    [
        ("cafes", {"name": "Twin"}),
        ("sources", {"cafe_id": None}),
        ("field_sources", {"value": "other"}),
    ],
)
def test_spec_duplicate_output_keys_are_refused_before_writing(
    monkeypatch: pytest.MonkeyPatch, part: str, change: Row
) -> None:
    """The shadow tables have no keys, so the step must check the build's output itself."""
    from pipeline.steps import discover_steps

    discover_steps()
    original = build_module.build_cafes

    def doubled(*args: Any, **kwargs: Any) -> Any:
        out = original(*args, **kwargs)
        rows = getattr(out, part)
        more: Row = {part: (*rows, dataclasses.replace(rows[0], **change))}
        return dataclasses.replace(out, **more)

    for name, module in list(sys.modules.items()):
        if name.startswith("pipeline.") and getattr(module, "build_cafes", None) is original:
            monkeypatch.setattr(module, "build_cafes", doubled)
    _refused(FakeClient(_small()), monkeypatch)


@pytest.mark.parametrize(
    "state",
    [
        pytest.param(
            {"match_decisions": [s.decision("overture", "ov-b", None, "merged")]},
            id="merged-without-a-cafe",
        ),
        pytest.param({"cafe_overrides": [s.override(1, "latitude", "north")]}, id="bad-latitude"),
        pytest.param({"cafe_overrides": [s.override(1, "name", None)]}, id="null-name"),
    ],
)
def test_spec_state_the_build_refuses_is_not_ok_and_writes_nothing(
    monkeypatch: pytest.MonkeyPatch, state: dict[str, list[Row]]
) -> None:
    _refused(FakeClient({**_small(), **state}), monkeypatch)


def test_spec_a_pinned_cafe_without_a_record_is_reported_and_no_null_name_is_written() -> None:
    inputs = _small()
    inputs["cafe_identity"].append(s.pin("overture", "ov-vanished", 987654))
    client = FakeClient(inputs)
    _seed_stale(client, STALE)
    result = _run(client)
    assert "987654" in _text(result)
    tried = [r for c in client.writes if c.table == "places_build_cafes" for r in c.rows]
    assert all(r["name"] for r in tried)
    if result.ok:  # the rest of the build landed
        names = {r["name"] for r in client.tables["places_build_cafes"]}
        assert {"Lonely Lantern", "Bronx Kettle"} <= names
        assert client.build_ids() != {STALE}
    else:
        assert client.build_ids() == {STALE}


def test_spec_a_pinned_cafe_without_a_record_but_with_a_name_override_is_written() -> None:
    inputs = _small()
    inputs["cafe_identity"].append(s.pin("overture", "ov-vanished", 987654))
    inputs["cafe_overrides"].append(s.override(987654, "name", "Kept By Hand"))
    client = FakeClient(inputs)
    _ok(client)
    names = {r["id"]: r["name"] for r in client.tables["places_build_cafes"]}
    assert names[987654] == "Kept By Hand"


# --- criterion 5: the step is listed ---------------------------------------------------


def test_criterion_5_pipeline_list_includes_places_build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("SUPABASE")}
    result = subprocess.run(
        [sys.executable, "-m", "pipeline", "list"],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert result.returncode == 0, result.stderr
    assert STEP in result.stdout.split()
