"""Recorded input of the ``overture_refresh`` step (task 43; land-only since task 475).

Not a test module (no ``test_`` prefix). Holds 346 Overture place records from the East
Village (``tests/fixtures/overture_recorded/places.json``, the shape ``query_places`` yields,
read from the 2026-11 release), the 38 DOHMH cafes in the same box (``existing_cafes.json``,
``[id, name, address, phone, lat, lon]``), and ``use_places`` / ``use_recorded_places``, which
point the step at given records (``release_url`` and ``query_places`` replaced in the step
module; DuckDB is still opened, in memory). No network, no database.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "overture_recorded"
STEP_MODULE = "pipeline.steps.overture_refresh"


def recorded_places() -> list[dict[str, Any]]:
    """The recorded Overture records, as ``query_places`` would yield them."""
    data = json.loads((FIXTURES / "places.json").read_text(encoding="utf-8"))
    assert isinstance(data, list)
    return data


def recorded_cafe_rows() -> list[dict[str, Any]]:
    """The recorded DOHMH ``cafes`` rows (no website, no opening hours yet)."""
    rows = json.loads((FIXTURES / "existing_cafes.json").read_text(encoding="utf-8"))
    return [
        {
            "id": cafe_id,
            "source": "dohmh",
            "camis": str(50000000 + cafe_id),
            "name": name,
            "address": address,
            "borough": "Manhattan",
            "zipcode": None,
            "phone": phone,
            "website": None,
            "latitude": lat,
            "longitude": lon,
            "opening_hours": None,
        }
        for cafe_id, name, address, phone, lat, lon in rows
    ]


# (source_id, name) of recorded keys that are new cafes: two single-record cafes and one key
# of a two-record cafe ("C&B"). Seeded as live unlinked rows with no review, the debris of a
# failed run of the old flow, by ``tests/test_task475_places_flow_postgres.py``.
RELINK_SEED: tuple[tuple[str, str], ...] = (
    ("001a4257-91dc-407d-a6d4-857dae02569e", "Three Seat Espresso"),
    ("01b4165c-e235-4894-bd07-fcb96d2934eb", "Ourika"),
    ("7e369429-c828-45e6-a4a5-e0fb27c46347", "C&B"),
)


def use_places(monkeypatch: pytest.MonkeyPatch, records: list[dict[str, Any]]) -> None:
    """Make the step read ``records`` instead of an Overture release."""
    import importlib

    module = importlib.import_module(STEP_MODULE)

    def fake_query(_con: Any, _glob: str, _bbox: Any) -> Iterator[dict[str, Any]]:
        return iter(copy.deepcopy(records))

    monkeypatch.setattr(module, "release_url", lambda release: f"recorded/{release}/*")
    monkeypatch.setattr(module, "query_places", fake_query)


def use_recorded_places(monkeypatch: pytest.MonkeyPatch) -> None:
    """Make the step read the recorded East Village records."""
    use_places(monkeypatch, recorded_places())
