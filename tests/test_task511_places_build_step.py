"""Acceptance tests for task 511: the ``places_build`` step reads ``cafe_match_holds``.

Pinned here where the spec leaves it open: ``data["holds"]["ended"]`` may list the reasons that
did not occur with 0, or leave them out. A held ``record`` that cannot be mapped ends its hold
as ``changed`` and never stops the build.

That the step reads exactly the seven inputs, and writes nothing when a read fails, is
checked for every input table by ``tests/test_task469_places_build_step.py``. No network, no
database (``tests/places_build_step_support.py``).
"""

from __future__ import annotations

import copy
from typing import Any

import pytest

from tests import places_build_step_support as s
from tests.places_build_step_support import FakeClient, Row
from tests.test_task469_places_build_step import (
    COUNT_KEYS,
    _dry,
    _offline_and_clean_environment,  # noqa: F401 - autouse fixture
    _ok,
)

TABLE = "cafe_match_holds"
STORED: Row = {"rule": "stored_by_hand", "name_score": 12.5}
PINNED = {"two": 2, "pinned": 3}


def _review(candidate: int | None = None) -> Row:
    return {"candidate_cafe_id": candidate, "score": 12.5, "reasons": STORED}


def _lumen(source_id: str, **over: Any) -> Row:
    """An accept-level match of pinned cafe 2."""
    return s.place(source_id, "Cafe Lumen", 40.70, **over)


def _osm(number: int, **tags: str) -> Row:
    return {
        "type": "node",
        "id": number,
        "lat": 40.70,
        "lon": -73.98,
        "tags": {"amenity": "cafe", "name": "Cafe Lumen", "addr:postcode": "10003", **tags},
    }


def _inputs(**more: list[Row]) -> dict[str, list[Row]]:
    base: dict[str, list[Row]] = {
        "overture_places": [s.overture_row(_lumen("two"))],
        "osm_places": [],
        "cafe_identity": [s.pin("overture", k, i) for k, i in PINNED.items()],
        "match_decisions": [],
        TABLE: [],
    }
    for table, rows in more.items():
        base[table] = [*base[table], *rows]
    return base


def _holds(result: Any) -> dict[str, Any]:
    """``data["holds"]`` without the reasons counted 0."""
    holds = result.data["holds"]
    assert set(holds) == {"kept", "ended"}
    assert set(result.data["counts"]) == COUNT_KEYS
    return {"kept": holds["kept"], "ended": {k: n for k, n in holds["ended"].items() if n}}


def _links(client: FakeClient) -> dict[tuple[str, str], int | None]:
    return {
        (r["source"], r["source_id"]): r["cafe_id"] for r in client.tables["places_build_sources"]
    }


def _written_reviews(client: FakeClient, source_id: str) -> list[Row]:
    return [
        {k: r[k] for k in ("candidate_cafe_id", "score", "reasons")}
        for r in client.tables["places_build_reviews"]
        if r["source_id"] == source_id
    ]


# One key per way a hold can go, first match first: (landed, pins, decisions, hold).
EVERY_REASON: dict[str, tuple[Row | None, list[Row], list[Row], Row]] = {
    "kept": (_lumen("kept"), [], [], s.hold("overture", "kept", _lumen("kept"), [_review(2)])),
    "pinned": (
        s.place("pinned", "Blue Lantern", 40.60),
        [],  # in PINNED
        [s.decision("overture", "pinned", 2, "rejected")],
        s.hold("overture", "pinned", {}, [_review(999)]),
    ),
    "decided": (
        None,
        [],
        [s.decision("overture", "decided", 2, "rejected")],
        s.hold("overture", "decided", {}, [_review(999)]),
    ),
    "not_landed": (None, [], [], s.hold("overture", "gone", {}, [_review(999)])),
    "changed": (
        _lumen("changed"),
        [],
        [],
        s.hold("overture", "changed", _lumen("changed", confidence=0.5), [_review(999)]),
    ),
    "cafe_gone": (
        _lumen("orphan"),
        [],
        [],
        s.hold("overture", "orphan", _lumen("orphan"), [_review(2), _review(999)]),
    ),
}


def _every_reason() -> dict[str, list[Row]]:
    cases = EVERY_REASON.values()
    return _inputs(
        overture_places=[s.overture_row(c[0]) for c in cases if c[0] is not None],
        match_decisions=[d for c in cases for d in c[2]],
        **{TABLE: [c[3] for c in cases]},
    )


@pytest.mark.parametrize("reason", EVERY_REASON)
def test_task511_criterion_6_the_first_reason_that_applies_is_reported(reason: str) -> None:
    """Each hold but the kept one also has every later reason it can have."""
    landed, pins, decisions, hold = EVERY_REASON[reason]
    client = FakeClient(
        _inputs(
            overture_places=[] if landed is None else [s.overture_row(landed)],
            cafe_identity=pins,
            match_decisions=decisions,
            **{TABLE: [hold]},
        )
    )
    want = {"kept": 1, "ended": {}} if reason == "kept" else {"kept": 0, "ended": {reason: 1}}
    assert _holds(_ok(client)) == want


def test_task511_criterion_6_reports_kept_and_ended_and_writes_the_kept_reviews(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = FakeClient(_every_reason())
    want = {"kept": 1, "ended": {reason: 1 for reason in EVERY_REASON if reason != "kept"}}
    assert _holds(_dry(monkeypatch, client)) == want
    assert _holds(_ok(client)) == want
    assert client.reads == set(s.INPUTS)
    assert {c.table for c in client.writes} == set(s.SHADOW)
    assert _links(client) == {
        ("overture", "two"): 2,
        ("overture", "pinned"): 3,
        ("overture", "kept"): None,
        ("overture", "changed"): 2,
        ("overture", "orphan"): 2,
    }
    assert _written_reviews(client, "kept") == [_review(2)]
    assert len(client.tables["places_build_reviews"]) == 1


def test_task511_criterion_6_without_holds_the_report_is_zero() -> None:
    assert _holds(_ok(FakeClient())) == {"kept": 0, "ended": {}}
    assert _holds(_ok(FakeClient(_inputs()))) == {"kept": 0, "ended": {}}


def test_task511_criterion_6_an_osm_hold_is_read_as_osm() -> None:
    """``changed`` covers a place that closed: OSM says so in its opening hours."""
    same, closed = _osm(5, website="https://a.example"), _osm(6, opening_hours="closed")
    client = FakeClient(
        _inputs(
            osm_places=[s.osm_row(same), s.osm_row(closed)],
            **{
                TABLE: [
                    s.hold("osm", "node/5", _osm(5, website="https://b.example"), [_review()]),
                    s.hold("osm", "node/6", _osm(6), [_review()]),
                ]
            },
        )
    )
    assert _holds(_ok(client)) == {"kept": 1, "ended": {"changed": 1}}
    assert _links(client)["osm", "node/5"] is None
    assert _written_reviews(client, "node/5") == [_review()]
    assert _review() not in _written_reviews(client, "node/6")


@pytest.mark.parametrize(
    "record",
    [{}, [], "text", 7, {"id": "x"}, _lumen("x", latitude=None), _lumen("x", names={})],
    ids=["empty", "list", "text", "number", "only-an-id", "no-latitude", "no-name"],
)
def test_task511_criterion_2_a_held_record_that_cannot_be_mapped_has_changed(record: Any) -> None:
    client = FakeClient(
        _inputs(
            overture_places=[s.overture_row(_lumen("x"))],
            **{TABLE: [s.hold("overture", "x", record, [_review()])]},
        )
    )
    result = _ok(client)
    assert _holds(result) == {"kept": 0, "ended": {"changed": 1}}
    assert not any(result.data["unreadable"].values()), "it counts landed rows only"
    assert _links(client)["overture", "x"] == 2


def test_task511_criterion_2_a_landed_row_that_cannot_be_read_is_not_landed() -> None:
    unreadable = {**s.overture_row(_lumen("x")), "raw": {"id": "x"}}
    client = FakeClient(
        _inputs(
            overture_places=[unreadable],
            **{TABLE: [s.hold("overture", "x", _lumen("x"), [_review()])]},
        )
    )
    result = _ok(client)
    assert _holds(result) == {"kept": 0, "ended": {"not_landed": 1}}
    assert result.data["unreadable"]["overture_places"] == 1
    assert ("overture", "x") not in _links(client)


@pytest.mark.parametrize("cap", [1000, 3])
def test_task511_criterion_6_holds_are_paged_by_their_whole_key(cap: int) -> None:
    """The same id text in both sources: neither column alone orders the rows."""
    n = 1205 if cap == 1000 else 11
    elements = [_osm(i) for i in range(n)]
    twins = [_lumen(f"node/{i}") for i in range(n)]
    client = FakeClient(
        _inputs(
            osm_places=[s.osm_row(e) for e in elements],
            overture_places=[s.overture_row(p) for p in twins],
            **{
                TABLE: [
                    s.hold(source, f"node/{i}", raw, [_review()])
                    for source, records in (("osm", elements), ("overture", twins))
                    for i, raw in enumerate(records)
                ]
            },
        ),
        cap=cap,
    )
    assert _holds(_ok(client)) == {"kept": 2 * n, "ended": {}}
    assert len(client.tables["places_build_reviews"]) == 2 * n


def test_task511_criterion_6_a_second_run_gives_the_same_rows_and_leaves_the_holds() -> None:
    client = FakeClient(_every_reason())
    before = copy.deepcopy(client.tables[TABLE])
    first = _ok(client)
    rows = s.content(client.shadow())
    second = _ok(client)
    assert s.content(client.shadow()) == rows
    assert second.data["holds"] == first.data["holds"]
    assert client.tables[TABLE] == before
