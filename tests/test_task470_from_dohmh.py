"""Acceptance tests for task 470, criterion 3: ``pipeline.places.dohmh.from_dohmh``.

Records come from ``tests/fixtures/task470/cafes_raw_sample.json`` (real ``_cafes_raw``
records, invented phones). Pinned beyond the criterion, each from what ``cafes`` holds for
the same 2,209 permits:

- runs of spaces in ``street`` (333 records) become one space in the address;
- a record with no building has the street alone as address;
- ``0, 0`` coordinates (14 records) and borough ``0`` (5 records) are placeholders for
  "unknown": no candidate, and never a borough called ``0``.
"""

from __future__ import annotations

import copy
import re
from typing import Any

import pytest

from pipeline.places.candidate import CafeCandidate
from pipeline.places.prepare import check_candidate
from tests.task470_support import from_dohmh, sample

BOROUGHS = {"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"}
FIRST = sample()[0]


def _with(**over: Any) -> dict[str, Any]:
    return {**FIRST, **over}


def _without(*keys: str) -> dict[str, Any]:
    return {k: v for k, v in FIRST.items() if k not in keys}


def test_task470_criterion_3_first_record() -> None:
    c = from_dohmh(FIRST)
    assert isinstance(c, CafeCandidate)
    assert c.address == "557 ATLANTIC AVENUE"
    assert c.zipcode == "11217"
    assert c.borough == "Brooklyn"
    assert (c.source, c.source_id, c.name) == ("dohmh", "50158323", "DUNKIN")
    assert c.phone == FIRST["phone"]
    assert type(c.latitude) is float and type(c.longitude) is float
    assert (c.latitude, c.longitude) == (40.684732137724, -73.979177486228)
    assert dict(c.raw) == FIRST


@pytest.mark.parametrize("missing", [("latitude",), ("longitude",), ("latitude", "longitude")])
def test_task470_criterion_3_missing_coordinate_is_none(missing: tuple[str, ...]) -> None:
    assert from_dohmh(_without(*missing)) is None
    assert from_dohmh(_with(**dict.fromkeys(missing))) is None


@pytest.mark.parametrize("dba", ["", " ", "\t\n", "\u00a0\u2003", None, 7, ["DUNKIN"]])
def test_task470_criterion_3_blank_dba_is_none(dba: Any) -> None:
    assert from_dohmh(_with(dba=dba)) is None
    assert from_dohmh(_without("dba")) is None


@pytest.mark.parametrize("key", ["latitude", "longitude"])
@pytest.mark.parametrize(
    "value",
    ["", "  ", "abc", "40.68N", "40,68", "40.6 -73.9", "nan", "NaN", "inf", "-Infinity", "1e999"]
    + [True, [40.6], {"lat": 40.6}, float("nan"), float("inf")],
)
def test_task470_criterion_3_non_numeric_coordinate_is_none(key: str, value: Any) -> None:
    assert from_dohmh(_with(**{key: value})) is None


@pytest.mark.parametrize(
    ("lat", "lon"),
    [("90.0001", "-73.9"), ("-90.0001", "-73.9"), ("40.7", "180.0001"), ("40.7", "-180.0001")],
)
def test_task470_criterion_3_coordinates_out_of_range_are_none(lat: str, lon: str) -> None:
    assert from_dohmh(_with(latitude=lat, longitude=lon)) is None


@pytest.mark.parametrize("zero", ["0", "0.0", 0])
def test_task470_criterion_3_zero_coordinates_mean_unknown(zero: Any) -> None:
    assert from_dohmh(_with(latitude=zero, longitude=zero)) is None


def test_task470_criterion_3_json_number_coordinates_are_read() -> None:
    c = from_dohmh(_with(latitude=40.5, longitude=-74))
    assert (c.latitude, c.longitude) == (40.5, -74.0)
    assert type(c.longitude) is float


@pytest.mark.parametrize("camis", ["", "  ", None])
def test_task470_criterion_3_no_camis_is_none(camis: Any) -> None:
    assert from_dohmh(_with(camis=camis)) is None
    assert from_dohmh(_without("camis")) is None


@pytest.mark.parametrize(
    ("over", "address"),
    [
        ({"building": "338", "street": "EAST   92 STREET"}, "338 EAST 92 STREET"),
        ({"building": " 338 ", "street": " EAST 92 STREET "}, "338 EAST 92 STREET"),
        ({"building": "80-00", "street": "UTOPIA PARKWAY"}, "80-00 UTOPIA PARKWAY"),
        ({"building": None, "street": "LAGUARDIA AIRPORT"}, "LAGUARDIA AIRPORT"),
        ({"building": "", "street": "LAGUARDIA AIRPORT"}, "LAGUARDIA AIRPORT"),
        ({"building": None, "street": None}, None),
        ({"building": " ", "street": ""}, None),
    ],
)
def test_task470_criterion_3_address(over: dict[str, Any], address: str | None) -> None:
    assert from_dohmh(_with(**over)).address == address


def test_task470_criterion_3_borough_comes_from_boro() -> None:
    # The ZIP and the point say Brooklyn; the record's own borough wins.
    for borough in sorted(BOROUGHS):
        assert from_dohmh(_with(boro=borough)).borough == borough


@pytest.mark.parametrize("boro", ["0", "", None, 0])
def test_task470_criterion_3_placeholder_borough_is_never_kept(boro: Any) -> None:
    assert from_dohmh(_with(boro=boro)).borough in (None, "Brooklyn")


@pytest.mark.parametrize("key", ["zipcode", "phone"])
@pytest.mark.parametrize("value", ["", "  ", None])
def test_task470_criterion_3_blank_optional_field_is_none(key: str, value: Any) -> None:
    assert getattr(from_dohmh(_with(**{key: value})), key) is None


@pytest.mark.parametrize("record", [None, "", "DUNKIN", 0, 1.5, True, [], [FIRST], {}, {1: 2}])
def test_task470_criterion_3_not_a_record_is_none(record: Any) -> None:
    assert from_dohmh(record) is None


@pytest.mark.parametrize("key", sorted(FIRST))
@pytest.mark.parametrize("value", [None, "", 0, -1, 1.5, True, [], ["x"], {}, {"a": 1}, "\ud800"])
def test_task470_criterion_3_never_raises_on_a_wrong_type(key: str, value: Any) -> None:
    c = from_dohmh(_with(**{key: value}))
    assert c is None or isinstance(c, CafeCandidate)
    if c is not None:
        for text in (c.address, c.zipcode, c.borough, c.phone):
            assert text is None or (isinstance(text, str) and text.strip())


def test_task470_criterion_3_sweep_over_the_sample() -> None:
    records = sample()
    before = copy.deepcopy(records)
    mapped = {r["camis"]: from_dohmh(r) for r in records}
    assert records == before, "the mapper changed its input"

    no_point = {r["camis"] for r in records if r.get("latitude") in (None, "0")}
    assert len(no_point) == 4
    assert {k for k, c in mapped.items() if c is None} == no_point
    for r in records:
        c = mapped[r["camis"]]
        if c is None:
            continue
        check_candidate(c)  # every value can be written
        assert c.source_id == r["camis"]
        assert c.name.split() == r["dba"].split()  # accents, quotes and case untouched
        assert c.borough == r["boro"] and c.borough in BOROUGHS
        assert c.zipcode == r["zipcode"]
        assert c.address == re.sub(r"\s+", " ", f"{r['building']} {r['street']}")
        # The live placeholder phone ("347599268_") is no number: dropped or kept, not repaired.
        assert c.phone == r["phone"] or ("_" in r["phone"] and c.phone is None)
