"""Reusable partial-failure harness for the ``overture_refresh`` step (task 43).

Not a test module (no ``test_`` prefix). Holds:

- a recorded, realistic input: 346 Overture place records from the East Village
  (``tests/fixtures/overture_recorded/places.json``, the shape ``query_places``
  yields, read from the 2026-11 release) and the 38 DOHMH cafes in the same box
  (``existing_cafes.json``, ``[id, name, address, phone, lat, lon]``);
- ``use_recorded_places``: points the step at those records (``release_url`` and
  ``query_places`` replaced in the step module; DuckDB is still opened, in memory);
- ``seed_recorded_db``: a ``FakeDB`` holding the recorded cafes and, as debris of an
  earlier failed run, unlinked ``cafe_sources`` rows with no review for three recorded
  keys that a run makes new cafes (``RELINK_SEED``), so every run from this state
  exercises the relink of an existing unlinked row (stage ``source_update``);
- ``run_step``: runs the registered step against a client;
- ``WRITE_STAGES``: one predicate per write stage of the refresh, classifying the
  ``Call`` records of ``FakeDB``; ``fail_stage`` builds a fail rule for a stage and a
  mode (``once``, ``every_other``, ``whole_run``);
- ``snapshot`` / ``compare``: a run-order independent view of the three tables
  (cafes by name and coordinates, never by id) and the differences between two.

Small batches (``SMALL_BATCH``) make every stage span several batches, so a partial
failure really is partial. No network, no database.
"""

from __future__ import annotations

import collections
import copy
import json
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest

from pipeline.places.writer import HEAL_RULE
from pipeline.settings import Settings
from tests.overture_support import Call, FailRule, FakeDB, FakeWriteError

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "overture_recorded"
SMALL_BATCH = 15
TABLES = ("cafes", "cafe_sources", "cafe_match_reviews")
STEP = "overture_refresh"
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


# (source_id, name) of recorded keys a run turns into new cafes: two single-record
# cafes and one key of a two-record cafe ("C&B").
RELINK_SEED: tuple[tuple[str, str], ...] = (
    ("001a4257-91dc-407d-a6d4-857dae02569e", "Three Seat Espresso"),
    ("01b4165c-e235-4894-bd07-fcb96d2934eb", "Ourika"),
    ("7e369429-c828-45e6-a4a5-e0fb27c46347", "C&B"),
)


def seed_recorded_db() -> FakeDB:
    """A fresh ``FakeDB``: the recorded cafes plus the ``RELINK_SEED`` unlinked rows.

    New cafe ids start at 10000.
    """
    db = FakeDB()
    db.seed("cafes", recorded_cafe_rows())
    db.next_ids["cafes"] = 10000
    db.seed(
        "cafe_sources",
        [
            {
                "id": i,
                "source": "overture",
                "source_id": source_id,
                "cafe_id": None,
                "name": name,
                "confidence": None,
                "raw": {},
            }
            for i, (source_id, name) in enumerate(RELINK_SEED, start=1)
        ],
    )
    db.next_ids["cafe_sources"] = len(RELINK_SEED) + 1
    return db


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


def run_step(client: Any) -> Any:
    """Run the registered ``overture_refresh`` step against ``client``."""
    import importlib

    from pipeline.steps import STEPS, StepContext, StepResult

    importlib.import_module(STEP_MODULE)
    settings = Settings(supabase_url="https://example.supabase.co", supabase_service_key="k")
    result = STEPS[STEP](StepContext(settings=settings, client=client))
    assert isinstance(result, StepResult)
    return result


def row_counts(db: FakeDB) -> dict[str, int]:
    return {t: len(db.rows(t)) for t in TABLES}


# ---------------------------------------------------------------------------
# Write stages
# ---------------------------------------------------------------------------


def _upsert_sources(c: Call) -> bool:
    return c.table == "cafe_sources" and c.method == "upsert" and bool(c.rows)


def _linked_source(c: Call) -> bool:
    """Plan source rows that carry a link (refresh of a linked key, or an accept)."""
    return (
        _upsert_sources(c)
        and not c.kwargs.get("ignore_duplicates")
        and all(r.get("cafe_id") is not None for r in c.rows)
    )


def _source_create(c: Call) -> bool:
    """The create half of an unlinked batch: ``ignore_duplicates`` with a null link."""
    return (
        _upsert_sources(c)
        and bool(c.kwargs.get("ignore_duplicates"))
        and all("cafe_id" in r and r["cafe_id"] is None for r in c.rows)
    )


def _source_refresh(c: Call) -> bool:
    """The refresh half of an unlinked batch: no ``cafe_id`` key at all."""
    return (
        _upsert_sources(c)
        and not c.kwargs.get("ignore_duplicates")
        and all("cafe_id" not in r for r in c.rows)
    )


def _link_upsert(c: Call) -> bool:
    """Links of new cafes' keys to their returned ids (``ignore_duplicates``)."""
    return (
        _upsert_sources(c)
        and bool(c.kwargs.get("ignore_duplicates"))
        and all(r.get("cafe_id") is not None for r in c.rows)
    )


def _source_update(c: Call) -> bool:
    """Any update of existing ``cafe_sources`` rows (e.g. linking an unlinked row)."""
    return c.table == "cafe_sources" and c.method == "update"


def _cafes_insert(c: Call) -> bool:
    return c.table == "cafes" and c.method == "insert"


def _fills(c: Call) -> bool:
    return c.table == "cafes" and c.method == "update"


def _reviews(c: Call) -> bool:
    return c.table == "cafe_match_reviews" and c.method != "select"


def _harvest_request(c: Call) -> bool:
    """Task 78: the run's ``harvest_requests`` row (its Overture release)."""
    return c.table == "harvest_requests" and c.method != "select"


def _field_sources(c: Call) -> bool:
    """Task 78: ``cafe_field_sources`` rows for the fields a run writes on cafes."""
    return c.table == "cafe_field_sources" and c.method != "select"


@dataclass(frozen=True)
class Stage:
    name: str
    matches: Callable[[Call], bool]
    # A stage a clean run of the recorded input must exercise. Optional stages are
    # write kinds an implementation may or may not use.
    required: bool = True


WRITE_STAGES: tuple[Stage, ...] = (
    Stage("linked_source", _linked_source),
    Stage("source_create", _source_create),
    Stage("source_refresh", _source_refresh),
    Stage("cafes_insert", _cafes_insert),
    Stage("link_upsert", _link_upsert),
    Stage("source_update", _source_update),
    Stage("fills", _fills),
    Stage("reviews", _reviews),
    # Task 78 provenance writes; optional so the convergence checks do not depend on them.
    Stage("harvest_request", _harvest_request, required=False),
    Stage("field_sources", _field_sources, required=False),
)
STAGES_BY_NAME: dict[str, Stage] = {s.name: s for s in WRITE_STAGES}
FAIL_MODES = ("once", "every_other", "whole_run")


def stages_of(call: Call) -> list[str]:
    """Names of the stages ``call`` belongs to (exactly one for a write call)."""
    return [s.name for s in WRITE_STAGES if s.matches(call)]


def fail_stage(stage: str, mode: str) -> tuple[FailRule, dict[str, int]]:
    """A rule failing writes of ``stage`` per ``mode``; and a counter of hits."""
    matches = STAGES_BY_NAME[stage].matches
    if mode not in FAIL_MODES:
        raise ValueError(mode)
    hits = {"seen": 0, "failed": 0}

    def rule(call: Call) -> Exception | None:
        if call.method == "select" or not matches(call):
            return None
        hits["seen"] += 1
        fail = (
            mode == "whole_run"
            or (mode == "once" and hits["seen"] == 1)
            or (mode == "every_other" and hits["seen"] % 2 == 1)
        )
        if fail:
            hits["failed"] += 1
            return FakeWriteError(f"injected {stage} failure")
        return None

    return rule, hits


# ---------------------------------------------------------------------------
# Snapshots
# ---------------------------------------------------------------------------

CafeIdentity = tuple[str, float, float]
Key = tuple[str, str]


@dataclass(frozen=True)
class Snapshot:
    """The three tables with cafe ids replaced by (name, lat, lon)."""

    cafes: collections.Counter[tuple[CafeIdentity, str | None, str | None]]
    sources: dict[Key, CafeIdentity | None]
    # key -> candidate identities (None for a null candidate) of its reviews
    review_candidates: dict[Key, set[CafeIdentity | None]]
    healed_keys: frozenset[Key]
    unreviewed_unlinked: frozenset[Key]


def _identity(row: Mapping[str, Any]) -> CafeIdentity:
    return (str(row["name"]), round(float(row["latitude"]), 7), round(float(row["longitude"]), 7))


def snapshot(db: FakeDB) -> Snapshot:
    cafes = {int(c["id"]): c for c in db.rows("cafes")}

    def ident(cafe_id: Any) -> CafeIdentity | None:
        return None if cafe_id is None else _identity(cafes[int(cafe_id)])

    sources = {
        (str(r["source"]), str(r["source_id"])): ident(r.get("cafe_id"))
        for r in db.rows("cafe_sources")
    }
    candidates: dict[Key, set[CafeIdentity | None]] = {}
    healed: set[Key] = set()
    for r in db.rows("cafe_match_reviews"):
        key = (str(r["source"]), str(r["source_id"]))
        candidates.setdefault(key, set()).add(ident(r.get("candidate_cafe_id")))
        reasons = r.get("reasons") or {}
        if isinstance(reasons, Mapping) and reasons.get("rule") == HEAL_RULE:
            healed.add(key)
    unreviewed = frozenset(k for k, link in sources.items() if link is None and k not in candidates)
    return Snapshot(
        cafes=collections.Counter(
            (_identity(c), c.get("website"), c.get("opening_hours")) for c in cafes.values()
        ),
        sources=sources,
        review_candidates=candidates,
        healed_keys=frozenset(healed),
        unreviewed_unlinked=unreviewed,
    )


def compare(got: Snapshot, want: Snapshot) -> list[str]:
    """Ways ``got`` falls short of the no-failure state ``want`` (empty if none).

    Cafes (with website and opening hours) and the cafe each source key links to must
    be equal. Reviews must exist for the same keys, and every real candidate the
    no-failure run queued for a key must be queued for it here too (extra candidates
    are allowed: a key re-matched after other rows landed can see more cafes). No key
    may be left unlinked without a review, and no key may be healed with a null
    candidate unless the no-failure state healed it too.
    """
    problems: list[str] = []
    if got.cafes != want.cafes:
        extra = sorted(map(str, (got.cafes - want.cafes).elements()))[:5]
        missing = sorted(map(str, (want.cafes - got.cafes).elements()))[:5]
        problems.append(f"cafes differ: extra {extra}, missing {missing}")
    if got.sources != want.sources:
        keys = sorted(
            k
            for k in set(got.sources) | set(want.sources)
            if got.sources.get(k, "absent") != want.sources.get(k, "absent")
        )
        problems.append(
            f"{len(keys)} cafe_sources link(s) differ, e.g. "
            + "; ".join(
                f"{k[1]}: {got.sources.get(k, 'absent')} != {want.sources.get(k, 'absent')}"
                for k in keys[:3]
            )
        )
    if set(got.review_candidates) != set(want.review_candidates):
        only_got = sorted(set(got.review_candidates) - set(want.review_candidates))
        only_want = sorted(set(want.review_candidates) - set(got.review_candidates))
        problems.append(f"review keys differ: extra {only_got[:3]}, missing {only_want[:3]}")
    lost = sorted(
        k
        for k, cands in want.review_candidates.items()
        if not (cands - {None}) <= got.review_candidates.get(k, set())
    )
    if lost:
        problems.append(f"{len(lost)} key(s) lost a real review candidate, e.g. {lost[:3]}")
    if got.unreviewed_unlinked:
        problems.append(f"{len(got.unreviewed_unlinked)} unlinked key(s) without a review")
    healed = sorted(got.healed_keys - want.healed_keys)
    if healed:
        problems.append(f"{len(healed)} key(s) healed with a null candidate, e.g. {healed[:3]}")
    return problems
