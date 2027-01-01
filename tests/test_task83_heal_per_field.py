"""Acceptance tests for task 83, criteria 2 and 3: the field-source heal pass.

Pinned for the implementer:

- Criterion 2: the heal pass heals per field. For a cafe of the refresh's source with a
  linked record of that source, it writes one row for each non-null base field
  (``FIELDS``) that has no ``cafe_field_sources`` row yet, whatever request wrote the
  rows the cafe already has. A field that already has a row (from any request, any source,
  or a null request) is never written again. Cafes of another source, and cafes with no
  linked record of the source, are still never attributed to it. This holds for
  ``pipeline.places.provenance.heal_field_source_rows``. Since task 475 no step heals: the
  build lists every field source and ``places_publish`` adds the missing ones
  (``tests/test_task475_places_flow_postgres.py``).
- Criterion 3: ``HEAL_NOTE`` is neutral: it says the row was healed and what
  ``harvest_request_id`` names, but does not claim which run created the cafe (the run
  being healed may be the one that created it).

The function is pure. No network.
"""

from __future__ import annotations

import itertools
from typing import Any

import pytest

from pipeline.places.plan import SourceRow
from pipeline.places.provenance import FIELDS, HEAD_FIELDS, HEAL_NOTE, heal_field_source_rows

THIS_RUN = 9100
OTHER_RUN = 9001
CAFE_ID = 830001


def _cafe(**over: Any) -> dict[str, Any]:
    cafe: dict[str, Any] = {
        "id": CAFE_ID,
        "source": "osm",
        "name": "T83 Corner Cafe",
        "address": "83 Test Street",
        "borough": "Brooklyn",
        "phone": "+1 718 555 0183",
        "website": "https://t83cafe.example",
        "opening_hours": "Mo-Su 08:00-18:00",
        "latitude": 40.6783,
        "longitude": -73.9483,
    }
    cafe.update(over)
    return cafe


def _linked(cafe_id: int = CAFE_ID) -> list[SourceRow]:
    return [
        SourceRow(
            source="osm",
            source_id="node/8300001",
            cafe_id=cafe_id,
            name="T83 Corner Cafe",
            confidence=None,
            raw={"addr:street": "Test Street", "phone": "+1 718 555 0183"},
        )
    ]


def _row(field: str, request: int | None, source: str = "osm") -> dict[str, Any]:
    return {
        "id": hash((field, request)) % 10**6,
        "cafe_id": CAFE_ID,
        "field": field,
        "harvest_request_id": request,
        "source": source,
    }


def _heal(cafe: dict[str, Any], existing: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return heal_field_source_rows(
        [cafe], {CAFE_ID: existing}, {CAFE_ID: _linked()}, "osm", THIS_RUN
    )


def _non_null(cafe: dict[str, Any]) -> set[str]:
    return {f for f in FIELDS if cafe.get(f) not in (None, "")}


# --- criterion 2: heal per missing field (unit) ------------------------------------------


def test_criterion_2_heal_fills_missing_fields_when_another_request_wrote_one() -> None:
    cafe = _cafe()
    rows = _heal(cafe, [_row("name", OTHER_RUN)])
    assert {r["field"] for r in rows} == _non_null(cafe) - {"name"}
    for r in rows:
        assert r["harvest_request_id"] == THIS_RUN
        assert r["source"] == "osm"
        assert r["value"] == str(cafe[r["field"]])
        assert r["source_record_id"] == "node/8300001"
        assert r["notes"] == HEAL_NOTE


def test_criterion_2_heal_fills_missing_fields_when_a_dohmh_row_exists() -> None:
    """A DOHMH-sourced row for one field (another source, another request) does not stop
    the other fields of an osm cafe from being healed."""
    cafe = _cafe()
    rows = _heal(cafe, [_row("phone", OTHER_RUN, source="dohmh")])
    assert {r["field"] for r in rows} == _non_null(cafe) - {"phone"}


def test_criterion_2_adversarial_field_with_a_legacy_null_request_row_is_not_rewritten() -> None:
    cafe = _cafe()
    rows = _heal(cafe, [_row("address", None), _row("website", OTHER_RUN)])
    assert {r["field"] for r in rows} == _non_null(cafe) - {"address", "website"}


def test_criterion_2_adversarial_this_runs_rows_are_not_duplicated() -> None:
    cafe = _cafe()
    rows = _heal(cafe, [_row("name", THIS_RUN), _row("borough", OTHER_RUN)])
    assert {r["field"] for r in rows} == _non_null(cafe) - {"name", "borough"}


def test_criterion_2_adversarial_fully_covered_cafe_heals_nothing() -> None:
    cafe = _cafe()
    assert _heal(cafe, [_row(f, OTHER_RUN) for f in FIELDS]) == []


def test_criterion_2_adversarial_null_fields_are_never_written() -> None:
    cafe = _cafe(phone=None, website="", opening_hours=None)
    rows = _heal(cafe, [_row("name", OTHER_RUN)])
    assert {r["field"] for r in rows} == {"address", "borough", "latitude", "longitude"}


def test_criterion_2_adversarial_other_source_cafe_is_still_left_alone() -> None:
    cafe = _cafe(source="dohmh")
    assert _heal(cafe, [_row("name", OTHER_RUN)]) == []
    assert _heal(cafe, []) == []


def test_criterion_2_adversarial_cafe_without_linked_record_is_still_left_alone() -> None:
    rows = heal_field_source_rows(
        [_cafe()], {CAFE_ID: [_row("name", OTHER_RUN)]}, {}, "osm", THIS_RUN
    )
    assert rows == []


@pytest.mark.parametrize("k", range(len(FIELDS) + 1))
def test_criterion_2_sweep_every_subset_of_covered_fields_heals_exactly_the_rest(k: int) -> None:
    cafe = _cafe()
    for covered in itertools.combinations(FIELDS, k):
        for request in (OTHER_RUN, THIS_RUN, None):
            existing = [_row(f, request) for f in covered]
            rows = _heal(cafe, existing)
            fields = [r["field"] for r in rows]
            assert len(fields) == len(set(fields)), (covered, request)
            assert set(fields) == _non_null(cafe) - set(covered), (covered, request)
            for r in rows:
                if r["field"] in HEAD_FIELDS:
                    assert r["source_record_id"] == "node/8300001"


# --- criterion 3: neutral heal note ------------------------------------------------------


def test_criterion_3_heal_note_does_not_claim_which_run_created_the_cafe() -> None:
    note = HEAL_NOTE.lower()
    assert "heal" in note
    for claim in ("earlier run", "created by", "previous run", "prior run", "was created"):
        assert claim not in note, f"HEAL_NOTE claims {claim!r}: {HEAL_NOTE!r}"


def test_criterion_3_heal_note_still_says_what_harvest_request_id_names() -> None:
    assert "harvest_request_id" in HEAL_NOTE


def test_criterion_3_healed_rows_carry_the_neutral_note() -> None:
    rows = _heal(_cafe(), [])
    assert rows
    assert {r["notes"] for r in rows} == {HEAL_NOTE}
