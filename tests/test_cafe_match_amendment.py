"""Regression tests for the task 25 spec amendments (reviews on real ``cafes`` names).

1. Subset names (``token_set_ratio`` = 100) never auto-accept on name and distance alone.
2. Phones shared by 3 or more existing cafes do not identify a cafe.
3. Equal street keys only count within 2 km.
4. ``street_key`` cuts at ``@`` and reads a leading ``St`` as Saint.
5. ``normalize_name`` strips store numbers and parenthesised parts.
"""

from __future__ import annotations

import json

import pytest

from pipeline.matching.cafe_match import (
    ACCEPT_ADDRESS_NAME_SCORE,
    ACCEPT_PHONE_NAME_SCORE,
    ExistingCafe,
    MatchDecision,
    match,
)
from pipeline.matching.geo import GridIndex
from pipeline.matching.normalize import normalize_name, street_key
from pipeline.places.candidate import CafeCandidate

BASE_LAT = 40.7270
BASE_LON = -73.9862
M_PER_DEG_LAT = 111_195.0


def _candidate(name: str, *, phone: str | None = None, address: str | None = None) -> CafeCandidate:
    return CafeCandidate(
        source="overture",
        source_id=f"ovt-{name}",
        name=name,
        address=address,
        zipcode=None,
        borough="Manhattan",
        phone=phone,
        website=None,
        latitude=BASE_LAT,
        longitude=BASE_LON,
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
    north_m: float | None,
    *,
    phone: str | None = None,
    address: str | None = None,
) -> ExistingCafe:
    return ExistingCafe(
        id=cid,
        name=name,
        address=address,
        phone=phone,
        website=None,
        latitude=None if north_m is None else BASE_LAT + north_m / M_PER_DEG_LAT,
        longitude=None if north_m is None else BASE_LON,
    )


def _match(candidate: CafeCandidate, *cafes: ExistingCafe) -> MatchDecision:
    decision = match(candidate, GridIndex(list(cafes)))
    json.dumps(decision.reasons, allow_nan=False)
    return decision


# 1. Subset names.


@pytest.mark.parametrize(
    ("candidate", "existing", "north_m"),
    [
        ("Joe & The Juice", "JOE COFFEE", 40),
        ("Le Pain Quotidien", "LE CAFE COFFEE", 30),
        ("Bar Pisellino", "COFFEE BAR", 30),
        ("New York Bagel Deli", "CAFE NEW", 30),
        ("Star Bagels", "STAR CAFE", 30),
        ("West Village Pizza", "THE WEST", 30),
        ("Coco Fresh Tea & Juice", "COCO", 5),
    ],
)
def test_amendment_subset_name_probes_are_not_accept(
    candidate: str, existing: str, north_m: float
) -> None:
    d = _match(_candidate(candidate), _existing(1, existing, north_m))
    assert d.kind != "accept", d.reasons
    assert d.reasons["name_subset"] is True
    assert "name_sort_score" in d.reasons


def test_amendment_subset_name_with_same_phone_but_low_sort_is_review() -> None:
    # Second amendment: the phone rule also needs token_sort_ratio >= 70; "starbucks
    # reserve" vs "starbucks" sorts at 69, so a shared phone no longer accepts it.
    d = _match(
        _candidate("Starbucks Reserve", phone="2125550100"),
        _existing(10, "STARBUCKS COFFEE #49550", 20, phone="(212) 555-0100"),
    )
    assert d.kind == "review"
    assert d.cafe_id == 10


def test_amendment_starbucks_reserve_alone_by_name_is_review() -> None:
    d = _match(_candidate("Starbucks Reserve"), _existing(11, "STARBUCKS COFFEE #49550", 20))
    assert d.kind == "review"
    assert d.cafe_id == 11


def test_amendment_starbucks_reserve_never_accepts_between_two_stores() -> None:
    d = _match(
        _candidate("Starbucks Reserve", phone="2125550100"),
        _existing(12, "STARBUCKS COFFEE #49550", 20, phone="2125550100"),
        _existing(13, "STARBUCKS COFFEE #49551", -40, phone="2125550100"),
    )
    assert d.kind == "review"


def test_amendment_two_stores_same_name_and_phone_are_ambiguous() -> None:
    d = _match(
        _candidate("Starbucks", phone="2125550100"),
        _existing(14, "STARBUCKS COFFEE #49550", 20, phone="2125550100"),
        _existing(15, "STARBUCKS COFFEE #49551", -40, phone="2125550100"),
    )
    assert d.kind == "review"
    ids = d.reasons["ambiguous_ids"]
    assert isinstance(ids, list)
    assert {14, 15} <= set(ids)


def test_amendment_name_rule_needs_sort_score() -> None:
    d = _match(_candidate("Abraco"), _existing(16, "Abraço", 20))
    assert d.kind == "accept"
    assert d.reasons["name_sort_score"] == 100


# 2. Shared phones.


def test_amendment_phone_shared_by_three_cafes_is_ignored() -> None:
    phone = "2125550111"
    d = _match(
        _candidate("Felix Roasting Co.", phone=phone),
        _existing(20, "Felix Roasters", 120, phone=phone),
        _existing(21, "Ninth Street Espresso", 1500, phone=phone),
        _existing(22, "Abraço", 1800, phone=phone),
    )
    assert d.kind == "review"  # name >= 70 within 200 m, not the phone accept
    assert d.cafe_id == 20
    assert d.reasons["shared_phone"] is True
    assert d.reasons["phone_equal"] is True
    assert d.reasons["rule"] == "review_name_distance"


def test_amendment_shared_phone_alone_is_new() -> None:
    phone = "2125550111"
    d = _match(
        _candidate("Felix Roasting Co.", phone=phone),
        _existing(23, "Ninth Street Espresso", 1500, phone=phone),
        _existing(24, "Abraço", 1600, phone=phone),
        _existing(25, "Joe Coffee", None, phone=phone),
    )
    assert d.kind == "new"
    assert d.cafe_id is None


def test_amendment_phone_shared_by_two_still_counts() -> None:
    phone = "2125550111"
    d = _match(
        _candidate("Felix Roasting Co.", phone=phone),
        _existing(26, "Felix Roasters", 120, phone=phone),
        _existing(27, "Ninth Street Espresso", 1500, phone=phone),
    )
    assert d.kind == "accept"
    assert d.reasons["shared_phone"] is False


# 3. Address within 2 km.


def test_amendment_same_address_beyond_2km_is_new() -> None:
    d = _match(
        _candidate("Blue Bottle", address="65 East 4th Street"),
        _existing(30, "Joe Coffee", 2500, address="65 E 4TH ST"),
    )
    assert d.kind == "new"
    assert d.reasons["address_too_far"] is True


def test_amendment_same_address_within_2km_reviews() -> None:
    d = _match(
        _candidate("Blue Bottle", address="65 East 4th Street"),
        _existing(31, "Joe Coffee", 1500, address="65 E 4TH ST"),
    )
    assert d.kind == "review"
    assert d.reasons["rule"] == "review_address"


# 4. street_key.


def test_amendment_street_key_saint() -> None:
    assert street_key("60 St Nicholas Ave") == street_key("60 SAINT NICHOLAS AVENUE")
    assert street_key("2 St. Marks Pl") == street_key("2 Saint Marks Place")
    assert street_key("10 W St Marks Pl") == street_key("10 West Saint Marks Place")


def test_amendment_street_key_street_suffix_not_saint() -> None:
    assert street_key("65 E 4th St") == "65 e 4 st"


def test_amendment_street_key_cuts_at_at_sign() -> None:
    assert street_key("100 Main St @ 5th Ave") == street_key("100 Main Street")


# 5. normalize_name.


def test_amendment_normalize_name_strips_store_number() -> None:
    assert normalize_name("STARBUCKS COFFEE #49550") == normalize_name("Starbucks")
    assert normalize_name("Starbucks # 12") == "starbucks"


def test_amendment_normalize_name_strips_parenthesised_parts() -> None:
    assert normalize_name("Joe Coffee (Grand Central)") == normalize_name("Joe")
    assert normalize_name("Ralph's Coffee (Midtown") == normalize_name("Ralphs")


# Second amendment (real Midtown multi-tenant buildings and chains).


def _candidate_at(
    name: str, north_m: float, *, phone: str | None = None, address: str | None = None
) -> CafeCandidate:
    c = _candidate(name, phone=phone, address=address)
    return CafeCandidate(**{**c.__dict__, "latitude": BASE_LAT + north_m / M_PER_DEG_LAT})


@pytest.mark.parametrize(
    ("candidate", "existing", "address"),
    [
        ("Le Pain Quotidien", "LE CAFE COFFEE", "1 Penn Plaza"),
        ("Grace Farms Coffee Bar", "COFFEE BAR", "270 Park Ave"),
        ("Jpmorgan Coffee Bar", "COFFEE BAR", "270 Park Ave"),
        ("Coffee At Saks", "COFFEE AT", "611 Fifth Avenue"),
        ("Weather Room Bar", "The Weather Room", "30 Rockefeller Plaza"),
    ],
)
def test_amendment2_equal_address_does_not_lift_subset_guard(
    candidate: str, existing: str, address: str
) -> None:
    d = _match(
        _candidate_at(candidate, 10, address=address),
        _existing(40, existing, 0, address=address.upper()),
    )
    assert d.kind == "review", d.reasons
    assert d.reasons["address_equal"] is True
    assert d.reasons["name_subset"] is True


def test_amendment2_le_pain_quotidien_1_penn_plaza_spellings() -> None:
    assert street_key("1 Penn Plaza") == street_key("1 PENN PLZ")
    d = _match(
        _candidate("Le Pain Quotidien", address="1 Penn Plz"),
        _existing(41, "LE CAFE COFFEE", 10, address="1 PENN PLAZA"),
    )
    assert d.kind != "accept"


def test_amendment2_address_rule_needs_sort_score() -> None:
    # Not a strict subset, token_set >= 80 but token_sort < 80: no address accept.
    d = _match(
        _candidate("Grace Farms Kiosk Bar", address="270 Park Avenue"),
        _existing(42, "Grace Farms Kiosk Pantry Lounge", 90, address="270 PARK AVENUE"),
    )
    assert d.reasons["name_subset"] is False
    assert d.reasons["name_score"] >= ACCEPT_ADDRESS_NAME_SCORE  # type: ignore[operator]
    assert d.reasons["name_sort_score"] < ACCEPT_ADDRESS_NAME_SCORE  # type: ignore[operator]
    assert d.kind == "review"


def test_amendment2_starbucks_different_avenue_of_americas_numbers_49m() -> None:
    d = _match(
        _candidate("STARBUCKS", address="1301 AVENUE OF THE AMERICAS"),
        _existing(43, "STARBUCKS", 49, address="1290 AVENUE OF THE AMERICAS"),
    )
    assert d.kind == "review"
    assert d.reasons["street_keys_differ"] is True


def test_amendment2_circle_line_shared_phone_and_address_is_not_accept() -> None:
    phone = "6466482579"
    d = _match(
        _candidate(
            "CIRCLE LINE LIBERTY (Sat and Sun in Fall)", phone=phone, address="83 W 42ND ST"
        ),
        _existing(
            44, "CIRCLE LINE STATEN ISLAND", 0, phone=phone, address="83 W 42ND ST @ HUDSON RIVER"
        ),
    )
    assert d.reasons["phone_equal"] is True
    assert d.reasons["shared_phone"] is False
    assert d.reasons["address_equal"] is True
    assert d.reasons["name_sort_score"] < ACCEPT_PHONE_NAME_SCORE  # type: ignore[operator]
    assert d.kind == "review"


def test_amendment2_positive_control_same_storefront_accepts() -> None:
    d = _match(
        _candidate("Sweetea", phone="(917) 306-3453", address="28 E 33rd St"),
        _existing(45, "SWEETEA", 15, phone="9173063453", address="28 EAST 33 STREET"),
        _existing(46, "SWEETEA", -10, phone="8606057611", address="167 MADISON AVENUE"),
    )
    assert d.kind == "accept"
    assert d.cafe_id == 45


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("611 FIFTH AVENUE", "611 5 AVENUE"),
        ("611 5th Ave", "611 Fifth Avenue"),
        ("1290 Avenue of the Americas", "1290 6 AVENUE"),
        ("1290 Avenue of Americas", "1290 6th Ave"),
        ("30 Rockefeller Plaza", "30 ROCKEFELLER PLZ"),
    ],
)
def test_amendment2_street_key_avenue_and_plaza_folds(a: str, b: str) -> None:
    assert street_key(a) == street_key(b)
    assert street_key(a) is not None
