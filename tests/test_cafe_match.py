"""Acceptance tests for task 25: ``pipeline.matching.cafe_match``.

Covers criteria 3 to 8 and 10. Fixtures are hand-made ``CafeCandidate`` and
``ExistingCafe`` records around real East Village / Midtown spots; distances are
offsets along a meridian, far enough from every threshold that the earth radius the
implementation picks does not matter.

Assumed interface (from the spec): ``ExistingCafe(id, name, address, phone, website,
latitude, longitude)``; ``GridIndex(cafes)`` from ``pipeline.matching.geo``;
``match(candidate, index) -> MatchDecision(kind, cafe_id, score, reasons)``; ``reasons``
has keys ``name_score``, ``distance_m``, ``phone_equal``, ``address_equal`` and ``rule``.
Modules are imported at call time so failures name the missing module.
"""

from __future__ import annotations

import importlib
import json
import re
import socket
import tomllib
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from pipeline.places.candidate import CafeCandidate

REPO_ROOT = Path(__file__).resolve().parent.parent

# Abraço, 81 E 7th St (approximate).
BASE_LAT = 40.7270
BASE_LON = -73.9862
M_PER_DEG_LAT = 111_195.0  # 2 * pi * 6371 km / 360

REQUIRED_REASON_KEYS = {"name_score", "distance_m", "phone_equal", "address_equal", "rule"}

_decisions: list[Any] = []


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """These tests never touch the network."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def _cm() -> Any:
    return importlib.import_module("pipeline.matching.cafe_match")


def _geo() -> Any:
    return importlib.import_module("pipeline.matching.geo")


def _north(meters: float) -> float:
    return BASE_LAT + meters / M_PER_DEG_LAT


def _candidate(
    name: str,
    *,
    lat: float = BASE_LAT,
    lon: float = BASE_LON,
    phone: str | None = None,
    address: str | None = None,
) -> CafeCandidate:
    return CafeCandidate(
        source="overture",
        source_id=f"ovt-{name.lower().replace(' ', '-')}",
        name=name,
        address=address,
        zipcode="10003",
        borough="Manhattan",
        phone=phone,
        website=None,
        latitude=lat,
        longitude=lon,
        primary_category="coffee_shop",
        alternate_categories=(),
        confidence=0.9,
        operating_status="open",
        brand=None,
        opening_hours=None,
        raw={},
    )


def _existing(
    cid: int,
    name: str,
    *,
    north_m: float | None = 0.0,
    phone: str | None = None,
    address: str | None = None,
) -> Any:
    lat = None if north_m is None else _north(north_m)
    lon = None if north_m is None else BASE_LON
    return _cm().ExistingCafe(
        id=cid,
        name=name,
        address=address,
        phone=phone,
        website=None,
        latitude=lat,
        longitude=lon,
    )


def _match(candidate: CafeCandidate, *cafes: Any) -> Any:
    decision = _cm().match(candidate, _geo().GridIndex(list(cafes)))
    _decisions.append(decision)
    return decision


def _ints_in(value: object) -> Iterator[int]:
    if isinstance(value, bool):
        return
    if isinstance(value, int):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from _ints_in(v)
    elif isinstance(value, list | tuple | set):
        for v in value:
            yield from _ints_in(v)


def _assert_reasons_shape(decision: Any) -> None:
    assert REQUIRED_REASON_KEYS <= set(decision.reasons), decision.reasons
    assert isinstance(decision.reasons["rule"], str) and decision.reasons["rule"]
    json.dumps(decision.reasons, allow_nan=False)


# Criterion 3: same cafe, accents and "Cafe" differ, different phone.


def test_task25_criterion_3_abraco_cafe_20m_accepts_with_rule() -> None:
    d = _match(
        _candidate("Abraco Cafe", phone="2125550199"),
        _existing(101, "Abraço", north_m=20, phone="2123889731"),
    )
    assert d.kind == "accept"
    assert d.cafe_id == 101
    assert d.reasons["phone_equal"] is False
    _assert_reasons_shape(d)


# Criterion 4: phone rules.


def _felix_name_score() -> float:
    """Sanity guard: the fixture names really score in [70, 90)."""
    fuzz = importlib.import_module("rapidfuzz.fuzz")  # rapidfuzz is added by the implementer
    n = importlib.import_module("pipeline.matching.normalize")
    a, b = n.normalize_name("Felix Roasting Co."), n.normalize_name("Felix Roasters")
    score = float(fuzz.token_set_ratio(a, b))
    assert 70 <= score < 90
    return score


def test_task25_criterion_4_same_phone_120m_name_75_accepts() -> None:
    score = _felix_name_score()
    d = _match(
        _candidate("Felix Roasting Co.", phone="6465550123"),
        _existing(201, "Felix Roasters", north_m=120, phone="6465550123"),
    )
    assert d.kind == "accept"
    assert d.cafe_id == 201
    assert d.reasons["phone_equal"] is True
    assert d.reasons["name_score"] == pytest.approx(score, abs=0.5)
    _assert_reasons_shape(d)


def test_task25_criterion_4_same_phone_1_5km_reviews() -> None:
    d = _match(
        _candidate("Felix Roasting Co.", phone="6465550123"),
        _existing(202, "Felix Roasters", north_m=1500, phone="6465550123"),
    )
    assert d.kind == "review"
    assert d.reasons["phone_equal"] is True
    _assert_reasons_shape(d)


def test_task25_criterion_4_same_phone_3km_different_name_is_new() -> None:
    d = _match(
        _candidate("Felix Roasting Co.", phone="6465550123"),
        _existing(203, "Ninth Street Espresso", north_m=3000, phone="6465550123"),
    )
    assert d.kind == "new"
    assert d.cafe_id is None
    _assert_reasons_shape(d)


def test_spec_phone_compared_after_normalisation() -> None:
    d = _match(
        _candidate("Felix Roasting Co.", phone="6465550123"),
        _existing(204, "Felix Roasters", north_m=120, phone="(646) 555-0123"),
    )
    assert d.kind == "accept"
    assert d.reasons["phone_equal"] is True


# Criterion 5: chains.


def test_task25_criterion_5_two_starbucks_40m_and_60m_review_both_ids() -> None:
    d = _match(
        _candidate("Starbucks"),
        _existing(301, "Starbucks", north_m=40),
        _existing(302, "Starbucks", north_m=-60),
    )
    assert d.kind == "review"
    assert {301, 302} <= set(_ints_in(d.reasons)), d.reasons
    _assert_reasons_shape(d)


def test_task25_criterion_5_starbucks_30m_and_400m_accepts_near_one() -> None:
    d = _match(
        _candidate("Starbucks"),
        _existing(311, "Starbucks", north_m=400),
        _existing(312, "Starbucks", north_m=30),
    )
    assert d.kind == "accept"
    assert d.cafe_id == 312
    _assert_reasons_shape(d)


# Criterion 6: different name nearby is new; same brand slightly further is review.


def test_task25_criterion_6_blue_bottle_50m_from_joe_coffee_is_new() -> None:
    d = _match(_candidate("Blue Bottle"), _existing(401, "Joe Coffee", north_m=50))
    assert d.kind == "new"
    assert d.cafe_id is None
    _assert_reasons_shape(d)


def test_task25_criterion_6_joe_coffee_company_150m_reviews() -> None:
    d = _match(_candidate("Joe Coffee Company"), _existing(402, "Joe Coffee", north_m=150))
    assert d.kind == "review"
    _assert_reasons_shape(d)


# Criterion 7: existing cafe without coordinates.


def test_task25_criterion_7_no_coordinates_same_street_key_reviews() -> None:
    d = _match(
        _candidate("Abraco", address="81 East 7th Street"),
        _existing(501, "ABRACO", north_m=None, address="81 E 7TH ST"),
    )
    assert d.kind == "review"
    assert d.reasons["address_equal"] is True
    _assert_reasons_shape(d)


def test_task25_criterion_7_no_coordinates_never_accept_even_with_all_signals() -> None:
    d = _match(
        _candidate("Abraco", address="81 East 7th Street", phone="2123889731"),
        _existing(502, "Abraço", north_m=None, address="81 E 7TH ST", phone="2123889731"),
    )
    assert d.kind == "review"
    _assert_reasons_shape(d)


def test_spec_no_coordinates_same_phone_reviews() -> None:
    d = _match(
        _candidate("Abraco", phone="2123889731"),
        _existing(503, "Abraço", north_m=None, phone="2123889731"),
    )
    assert d.kind == "review"


def test_spec_no_coordinates_name_only_is_new() -> None:
    d = _match(_candidate("Abraco"), _existing(504, "Abraço", north_m=None))
    assert d.kind == "new"
    _assert_reasons_shape(d)


# Spec rules not named by a criterion.


def test_spec_address_equal_name_80_within_100m_accepts() -> None:
    d = _match(
        _candidate("Felix Roasting Co.", address="104 Franklin Ave"),
        _existing(601, "Felix Roasting", north_m=90, address="104 Franklin Avenue"),
    )
    assert d.kind == "accept"
    assert d.cafe_id == 601
    assert d.reasons["address_equal"] is True


def test_spec_address_equal_any_name_reviews() -> None:
    d = _match(
        _candidate("Blue Bottle", address="65 East 4th Street"),
        _existing(602, "Joe Coffee", north_m=500, address="65 E 4TH ST"),
    )
    assert d.kind == "review"
    assert d.reasons["address_equal"] is True


def test_spec_same_name_beyond_200m_is_new() -> None:
    d = _match(_candidate("Abraco"), _existing(603, "Abraço", north_m=350))
    assert d.kind == "new"


def test_spec_no_existing_cafes_is_new() -> None:
    d = _match(_candidate("Abraco"))
    assert d.kind == "new"
    assert d.cafe_id is None
    _assert_reasons_shape(d)


def test_spec_decision_is_frozen() -> None:
    d = _match(_candidate("Abraco"), _existing(604, "Abraço", north_m=10))
    with pytest.raises(AttributeError):
        d.kind = "new"


def test_spec_thresholds_are_module_constants() -> None:
    cm = _cm()
    values = {
        v
        for k, v in vars(cm).items()
        if re.fullmatch(r"_?[A-Z][A-Z0-9_]*", k) and isinstance(v, int | float)
    }
    for threshold in (90, 75, 70, 150, 80, 100, 200, 2000):
        assert threshold in values, f"no module constant equal to {threshold}"


# Criterion 8: every decision's reasons are strict JSON. Runs after the tests above
# (pytest keeps file order) and also checks a fresh set so it stands alone.


def test_task25_criterion_8_all_reasons_round_trip_strict_json() -> None:
    fresh = [
        _match(_candidate("Abraco Cafe"), _existing(801, "Abraço", north_m=20)),
        _match(_candidate("Blue Bottle"), _existing(802, "Joe Coffee", north_m=50)),
        _match(
            _candidate("Abraco", address="81 East 7th Street"),
            _existing(803, "ABRACO", north_m=None, address="81 E 7TH ST"),
        ),
        _match(
            _candidate("Starbucks"),
            _existing(804, "Starbucks", north_m=40),
            _existing(805, "Starbucks", north_m=-60),
        ),
        _match(_candidate("Abraco")),
    ]
    for d in [*_decisions, *fresh]:
        text = json.dumps(d.reasons, allow_nan=False)
        assert json.loads(text) == json.loads(json.dumps(d.reasons))
        assert isinstance(d.score, float | int)


# Criterion 10: rapidfuzz is declared with bounds and locked.


def test_task25_criterion_10_rapidfuzz_runtime_dependency_bounded() -> None:
    with (REPO_ROOT / "pyproject.toml").open("rb") as f:
        deps = [str(d).replace(" ", "") for d in tomllib.load(f)["project"]["dependencies"]]
    matching = [d for d in deps if d.lower().startswith("rapidfuzz")]
    assert matching, deps
    assert ">=3.9" in matching[0] and "<4" in matching[0]


def test_task25_criterion_10_rapidfuzz_in_lock() -> None:
    lock = (REPO_ROOT / "uv.lock").read_text()
    assert re.search(r'^name = "rapidfuzz"$', lock, re.MULTILINE)
