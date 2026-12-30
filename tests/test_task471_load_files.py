"""Acceptance tests for task 471: the committed backfill load and its manifest (no database).

The load itself is executed in ``tests/test_task471_backfill_postgres.py``. Live criteria are
checked with ``supabase/checks/places_state_backfill_live_check.sql``.

Pinned for the implementer:

- one ``supabase/loads/<date>_task471_places_state_backfill.sql``: plain ``insert`` statements
  into ``overture_places``, ``cafe_identity`` and ``cafe_overrides`` only, each
  ``on conflict ... do nothing`` (``begin``/``commit`` allowed). Rows are read from the live
  tables, not pasted, and no row count is hard-coded, so the file also runs on a test database;
- one ``supabase/loads/<date>_task471_places_state_backfill_manifest.json``::

    {"task_id": 471,
     "load": "supabase/loads/<the sql file>",
     "counts": {"overture_places": 8107, "cafe_identity": 5703,
                "cafe_overrides": <n>, "match_decisions": 0},
     "cafe_identity_by_source": {"dohmh": 2209, "overture": 3494},
     "overture_harvest_requests": {"matched": <n>, "unmatched": <n>},
     "pending_reviews": 4868,
     "overrides": [{"cafe_id": 3474, "field": "name", "value": "...", "reason": "..."}],
     "rerun_inserted": {"overture_places": 0, "cafe_identity": 0, "cafe_overrides": 0},
     "live_tables": {"cafes": {"before": <n>, "after": <n>}, ... the four live tables}}

  More keys are fine.

No live Overture ``raw`` names a release (checked on all 8,107 rows, 2026-12-30), so the spec's
"release matches raw" does not say what to do with them. Either reading passes: null and
counted as unmatched, or the request of release 2026-11-18.0. The manifest must agree with
what the file does, and a wrong request is never accepted.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

import pytest

from pipeline.places.encoding import looks_double_encoded
from tests.test_task206_criteria_queries import statements, write_problems
from tests.test_task467_migration_file import LIVE_TABLES, OVERRIDE_FIELDS

ROOT = Path(__file__).resolve().parents[1]
LOADS = ROOT / "supabase" / "loads"
LIVE_CHECK = ROOT / "supabase" / "checks" / "places_state_backfill_live_check.sql"
SQL_GLOB = "*_task471_places_state_backfill.sql"
MANIFEST_GLOB = "*_task471_places_state_backfill_manifest.json"
TARGETS = ("overture_places", "cafe_identity", "cafe_overrides")
WRAPPERS = {"begin", "commit", "start transaction", "begin transaction", "commit transaction"}


def _only(pattern: str) -> Path:
    found = sorted(LOADS.glob(pattern))
    assert len(found) == 1, f"commit exactly one supabase/loads/{pattern}, found {found}"
    return found[0]


def load_sql() -> str:
    return _only(SQL_GLOB).read_text(encoding="utf-8")


def manifest() -> dict[str, Any]:
    data = json.loads(_only(MANIFEST_GLOB).read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def _normal(sql: str) -> list[str]:
    """The statements, lower case, without comments, literals or schema."""
    found = [re.sub(r"\s+", " ", s.lower()).strip() for s in statements(sql)]
    return [re.sub(r'"?public"?\.', "", s) for s in found if s]


def load_problems(sql: str) -> list[str]:
    """Why the load may do something other than insert-if-absent into the three tables."""
    problems = []
    targets = set()
    for stmt in _normal(sql):
        if stmt in WRAPPERS:
            continue
        into = re.findall(r"\binsert into \"?(\w+)", stmt)
        targets.update(into)
        if not re.match(r"(insert|with)\b", stmt) or not into:
            problems.append(f"not an insert: {stmt[:60]!r}")
        if extra := sorted(set(into) - set(TARGETS)):
            problems.append(f"inserts into {extra}")
        if len(re.findall(r"\bon conflict\b[^;]*?\bdo nothing\b", stmt)) != len(into):
            problems.append(f"insert without on conflict do nothing: {stmt[:60]!r}")
        words = re.findall(r"\b(update|delete|merge|truncate|alter|drop|create|copy|call)\b", stmt)
        if words:
            problems.append(f"{sorted(set(words))} in {stmt[:60]!r}")
    problems += [f"nothing loads {t}" for t in TARGETS if t not in targets]
    return problems


GOOD = """
-- update cafes; delete from cafes;
insert into public.overture_places (source_id) select source_id from cafe_sources
  where source = 'overture; delete' on conflict (source_id) do nothing;
insert into cafe_identity select 1 on conflict do nothing;
insert into cafe_overrides values (1, 'name', 'x', 'task 136 update') on conflict do nothing;
"""


@pytest.mark.parametrize(
    ("sql", "expected"),
    [
        (GOOD, []),
        (f"begin; {GOOD} commit;", []),
        (GOOD + "update cafes set name = 'x';", ["not an insert", "['update'] in"]),
        (GOOD + "delete from cafe_sources;", ["not an insert", "['delete'] in"]),
        (GOOD + "insert into cafes values (1) on conflict do nothing;", ["inserts into"]),
        (GOOD + "insert into cafe_identity values (1);", ["insert without on conflict"]),
        (
            GOOD + "insert into cafe_identity select 1 on conflict (source) do update set a = 1;",
            ["insert without on conflict", "['update'] in"],
        ),
        (
            GOOD + "with d as (delete from cafe_sources returning 1)"
            " insert into cafe_identity select * from d on conflict do nothing;",
            ["['delete'] in"],
        ),
        ("", [f"nothing loads {t}" for t in TARGETS]),
    ],
)
def test_task471_checker_of_the_load_file(sql: str, expected: list[str]) -> None:
    """The checker itself (passes today)."""
    found = load_problems(sql)
    assert len(found) == len(expected), found
    assert all(want in got for got, want in zip(found, expected, strict=True)), found


def test_task471_criteria_4_and_5_load_only_inserts_absent_rows() -> None:
    assert load_problems(load_sql()) == []


def test_task471_criterion_1_manifest_counts() -> None:
    data = manifest()
    assert data["task_id"] == 471
    assert ROOT / data["load"] == _only(SQL_GLOB)
    assert data["counts"] == {
        "overture_places": 8107,
        "cafe_identity": 5703,
        "cafe_overrides": len(data["overrides"]),
        "match_decisions": 0,
    }
    assert data["cafe_identity_by_source"] == {"dohmh": 2209, "overture": 3494}
    assert data["pending_reviews"] == 4868  # why match_decisions stays empty
    requests = data["overture_harvest_requests"]
    assert set(requests) == {"matched", "unmatched"}
    assert min(requests.values()) >= 0
    assert sum(requests.values()) == 8107


def test_task471_criterion_3_manifest_lists_every_override_with_its_reason() -> None:
    overrides = manifest()["overrides"]
    keys = [(o["cafe_id"], o["field"]) for o in overrides]
    assert len(set(keys)) == len(keys)
    for o in overrides:
        assert set(o) >= {"cafe_id", "field", "value", "reason"}, o
        assert type(o["cafe_id"]) is int and 1 <= o["cafe_id"] <= 4648, o
        # Not chain, match_exclude or work_friendly: the build does not own them.
        assert o["field"] in OVERRIDE_FIELDS, o
        assert o["value"] is None or isinstance(o["value"], str), o
        assert isinstance(o["reason"], str) and o["reason"].strip(), o
        assert not looks_double_encoded(o["value"] or ""), o
    repaired = overrides[keys.index((3474, "name"))]
    assert repaired["value"] == unicodedata.normalize("NFC", "Caonabo Café")
    assert "136" in repaired["reason"]


def test_task471_criterion_3_every_committed_base_field_update_has_an_override() -> None:
    """Sweep over the committed loads: each hand ``update cafes`` of a base field."""
    updated = set()
    for path in sorted(LOADS.glob("*.sql")):
        for clause in re.findall(
            r"\bupdate (?:only )?cafes(?: as)?(?: \w+)? set (.*?)(?: from | where |$)",
            " ; ".join(_normal(path.read_text(encoding="utf-8"))),
        ):
            columns = set(re.findall(r"(\w+) =", clause)) & set(OVERRIDE_FIELDS)
            updated |= {(path.name, column) for column in columns}
    # Task 136 is the only one; a new entry here needs its cafes in the overrides too.
    assert updated == {("2026-12-28_task136_cafe_3474_name.sql", "name")}
    assert (3474, "name") in {(o["cafe_id"], o["field"]) for o in manifest()["overrides"]}


def test_task471_criteria_4_and_5_manifest_records_the_rerun_and_the_live_counts() -> None:
    data = manifest()
    assert data["rerun_inserted"] == dict.fromkeys(TARGETS, 0)
    assert set(data["live_tables"]) == set(LIVE_TABLES)
    for table, counts in data["live_tables"].items():
        assert counts["before"] == counts["after"] > 0, table
    assert data["live_tables"]["cafes"]["after"] == 4648  # criterion 2


def test_task471_live_check_is_read_only() -> None:
    assert write_problems(LIVE_CHECK.read_text(encoding="utf-8")) == []
