"""Acceptance tests for task 204 (cafe profiles), criteria 1 to 8, executed on a real Postgres.

Pinned for the implementer (from the spec): a migration
``supabase/migrations/<version>_cafe_profiles.sql`` creates table ``cafe_profiles``
(``cafe_id`` primary key -> ``cafes``, ``linked``, ``mention_count``, ``document_count``,
``confirmed_document_count``, ``attributes`` jsonb, ``profile_version`` ``'v1'``,
``updated_at``), RLS with one select policy ``to anon, authenticated using (linked)``, and
``refresh_cafe_profiles() returns jsonb`` (``security invoker``) returning
``{"inserted", "updated", "unlinked", "unchanged", "profiles"}``.

Definitions the tests rely on: confirmed link = ``superseded_at is null and cafe_id is not
null and needs_review = false``; suggested link = the same with ``needs_review = true``. The
counting unit is the distinct ``document_id``.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
Each test gets a fresh schema built from the task 54 harness migrations plus this task's
migration. The Supabase roles ``anon``, ``authenticated`` and ``service_role`` are created
(``nologin``) when missing, and Supabase's default privileges (everything on new tables and
functions granted to those roles) are reproduced for the schema, so the migration's own
``revoke`` statements are what the role tests exercise. Seeded ids start at 860001.

The real-data sweep uses ``tests/fixtures/task204/mentions_sample.json``: every active linked
``cafe_mentions`` row of project ``uxyvxepuscjnqdboptzg`` on 2026-12-27 plus 40 superseded and
40 unlinked rows, ids remapped from 860001, only attribute values kept.
"""

from __future__ import annotations

import importlib
import json
import re
import uuid
from collections import defaultdict
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract.vocab import ATTRIBUTES, Kind
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "task204" / "mentions_sample.json"
SUPABASE_ROLES = ("anon", "authenticated", "service_role")
COUNT_KEYS = {"inserted", "updated", "unlinked", "unchanged", "profiles"}
LIST_KINDS = (Kind.ENUM_LIST, Kind.TEXT_LIST)

A, B, C, E, F = 860001, 860002, 860003, 860004, 860005  # cafes
D1, D2, D3, D4, D5, D6, D7, D8 = range(860001, 860009)  # documents


def _profiles_migration() -> str:
    found = sorted(p.name for p in MIGRATIONS.glob("*_cafe_profiles.sql"))
    assert len(found) == 1, f"expected one *_cafe_profiles.sql migration, found {found}"
    return found[0]


_PUBLIC_PATH = re.compile(r"(set\s+search_path\s*(?:=|to)\s*)public\b", re.IGNORECASE)


def _profiles_sql(schema: str) -> str:
    """The committed migration, run in the test schema.

    The spec pins ``set search_path = public`` on the function; in a throwaway schema that
    would resolve to the wrong tables, so that one clause is pointed at the test schema.
    ``set search_path from current`` (the task 77 convention) needs no rewrite.
    """
    sql = (MIGRATIONS / _profiles_migration()).read_text(encoding="utf-8")
    return _PUBLIC_PATH.sub(lambda m: m.group(1) + schema, sql)


@pytest.fixture()
def schema_conn() -> Iterator[tuple[Any, str]]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t204_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        for role in SUPABASE_ROLES:
            conn.execute(
                "do $$ begin if not exists (select 1 from pg_roles where rolname = '"
                + role
                + "') then create role "
                + role
                + " nologin; end if; end $$"
            )
        conn.execute(f"create schema {schema}")
        conn.execute(f"set search_path to {schema}")
        roles = ", ".join(SUPABASE_ROLES)
        conn.execute(f"grant usage on schema {schema} to {roles}")
        conn.execute(f"alter default privileges in schema {schema} grant all on tables to {roles}")
        conn.execute(
            f"alter default privileges in schema {schema} grant all on functions to {roles}"
        )
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        conn.execute(_profiles_sql(schema))
        yield conn, schema
    finally:
        conn.execute("reset role")
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


@pytest.fixture()
def db(schema_conn: tuple[Any, str]) -> Any:
    return schema_conn[0]


# --- seeding helpers ------------------------------------------------------------------


def _cafe(conn: Any, cafe_id: int) -> None:
    conn.execute(
        "insert into cafes (id, name) overriding system value values (%s, %s)"
        " on conflict do nothing",
        (cafe_id, f"T204 Cafe {cafe_id}"),
    )


def _doc(conn: Any, doc_id: int) -> None:
    conn.execute(
        "insert into documents (id, source_type, source_name, url, body)"
        " overriding system value values (%s, 'reddit', 'reddit', %s, 'body')"
        " on conflict do nothing",
        (doc_id, f"https://www.reddit.com/r/nyc/comments/t204{doc_id}/"),
    )


_next_mention = iter(range(860001, 870000))


def _mention(
    conn: Any,
    doc: int,
    cafe: int | None,
    attrs: Mapping[str, object],
    *,
    confirmed: bool,
    superseded: bool = False,
    mention_id: int | None = None,
) -> int:
    """Insert one mention; attributes are stored in the live shape {attr: {value, ...}}."""
    mid = mention_id if mention_id is not None else next(_next_mention)
    _doc(conn, doc)
    if cafe is not None:
        _cafe(conn, cafe)
    stored = {
        k: {"value": v, "evidence": f"T204-QUOTE-{mid}-{k}", "locator": {"found": True}}
        for k, v in attrs.items()
    }
    conn.execute(
        "insert into cafe_mentions (id, document_id, cafe_id, raw_name, attributes, needs_review,"
        " superseded_at) overriding system value values (%s, %s, %s, %s, %s::jsonb, %s,"
        " case when %s then now() else null end)",
        (mid, doc, cafe, f"T204 raw {mid}", json.dumps(stored), not confirmed, superseded),
    )
    return mid


def _refresh(conn: Any) -> dict[str, Any]:
    row = conn.execute("select refresh_cafe_profiles()").fetchone()
    assert row is not None
    result = row[0]
    if isinstance(result, str):
        result = json.loads(result)
    assert isinstance(result, dict), result
    return result


def _profile(conn: Any, cafe_id: int) -> dict[str, Any] | None:
    cur = conn.execute("select * from cafe_profiles where cafe_id = %s", (cafe_id,))
    names = [d.name for d in cur.description]
    row = cur.fetchone()
    return None if row is None else dict(zip(names, row, strict=True))


def _attrs(conn: Any, cafe_id: int) -> dict[str, Any]:
    prof = _profile(conn, cafe_id)
    assert prof is not None, f"no cafe_profiles row for {cafe_id}"
    attrs = prof["attributes"]
    assert isinstance(attrs, dict)
    return attrs


def _seed_criterion_1(conn: Any) -> None:
    _mention(conn, D1, A, {"wifi": "good"}, confirmed=True)
    _mention(conn, D2, A, {"wifi": "good"}, confirmed=True)
    _mention(conn, D3, A, {"wifi": "unreliable"}, confirmed=True)
    _mention(conn, D4, A, {"wifi": "unreliable"}, confirmed=False)


# --- criterion 1 ----------------------------------------------------------------------


def test_task204_criterion_1_wifi_profile_from_confirmed_basis(db: Any) -> None:
    _seed_criterion_1(db)
    counts = _refresh(db)
    assert set(counts) == COUNT_KEYS
    assert _attrs(db, A)["wifi"] == {
        "value": "good",
        "basis": "confirmed",
        "agree": 2,
        "conflict": 1,
        "values": {
            "good": {"confirmed": 2, "suggested": 0},
            "unreliable": {"confirmed": 1, "suggested": 1},
        },
    }


def test_task204_criterion_1_row_columns_and_counts(db: Any) -> None:
    _seed_criterion_1(db)
    counts = _refresh(db)
    prof = _profile(db, A)
    assert prof is not None
    assert prof["linked"] is True
    assert prof["mention_count"] == 4
    assert prof["document_count"] == 4
    assert prof["confirmed_document_count"] == 3
    assert prof["profile_version"] == "v1"
    assert prof["updated_at"] is not None
    assert counts == {"inserted": 1, "updated": 0, "unlinked": 0, "unchanged": 0, "profiles": 1}


def test_task204_criterion_1_suggested_majority_does_not_override_confirmed(db: Any) -> None:
    """Three suggested 'none' documents lose to one confirmed 'good': basis is confirmed."""
    _mention(db, D1, A, {"wifi": "good"}, confirmed=True)
    for doc in (D2, D3, D4):
        _mention(db, doc, A, {"wifi": "none"}, confirmed=False)
    _refresh(db)
    wifi = _attrs(db, A)["wifi"]
    assert (wifi["value"], wifi["basis"], wifi["agree"], wifi["conflict"]) == (
        "good",
        "confirmed",
        1,
        0,
    )
    assert wifi["values"]["none"] == {"confirmed": 0, "suggested": 3}


def test_task204_criterion_1_basis_is_chosen_per_attribute(db: Any) -> None:
    """A confirmed document stating wifi does not make outlets (only suggested) confirmed."""
    _mention(db, D1, A, {"wifi": "good"}, confirmed=True)
    _mention(db, D2, A, {"outlets": "few"}, confirmed=False)
    _refresh(db)
    attrs = _attrs(db, A)
    assert attrs["wifi"]["basis"] == "confirmed"
    assert attrs["outlets"]["basis"] == "suggested"
    assert (attrs["outlets"]["value"], attrs["outlets"]["agree"]) == ("few", 1)


def test_task204_criterion_1_profile_holds_no_quotes_or_locators(db: Any) -> None:
    _seed_criterion_1(db)
    _refresh(db)
    text = json.dumps(_attrs(db, A))
    assert "T204-QUOTE" not in text
    assert "evidence" not in text and "locator" not in text


def test_task204_criterion_1_bool_int_and_time_values_are_keyed_by_text(db: Any) -> None:
    _mention(
        db, D1, A, {"open_late": True, "time_limit_minutes": 90, "closes": "24:00"}, confirmed=True
    )
    _mention(db, D2, A, {"open_late": False, "time_limit_minutes": 120}, confirmed=True)
    _mention(db, D3, A, {"open_late": True}, confirmed=True)
    _refresh(db)
    attrs = _attrs(db, A)
    assert attrs["open_late"]["values"] == {
        "true": {"confirmed": 2, "suggested": 0},
        "false": {"confirmed": 1, "suggested": 0},
    }
    assert attrs["open_late"]["value"] in (True, "true")
    assert (attrs["open_late"]["agree"], attrs["open_late"]["conflict"]) == (2, 1)
    assert set(attrs["time_limit_minutes"]["values"]) == {"90", "120"}
    assert attrs["closes"]["values"] == {"24:00": {"confirmed": 1, "suggested": 0}}
    assert attrs["closes"]["value"] == "24:00"


# --- criterion 2 ----------------------------------------------------------------------


def test_task204_criterion_2_same_document_counts_once(db: Any) -> None:
    _mention(db, D1, A, {"outlets": "many"}, confirmed=True)
    _mention(db, D1, A, {"outlets": "many"}, confirmed=True)
    _refresh(db)
    outlets = _attrs(db, A)["outlets"]
    assert outlets["agree"] == 1
    assert outlets["conflict"] == 0
    assert outlets["values"] == {"many": {"confirmed": 1, "suggested": 0}}
    prof = _profile(db, A)
    assert prof is not None
    assert (prof["mention_count"], prof["document_count"]) == (2, 1)
    assert prof["confirmed_document_count"] == 1


def test_task204_criterion_2_one_document_with_two_values_counts_once_for_each(db: Any) -> None:
    """Contradictory mentions in one document: each value gets that document once."""
    _mention(db, D1, A, {"outlets": "many"}, confirmed=True)
    _mention(db, D1, A, {"outlets": "few"}, confirmed=True)
    _refresh(db)
    outlets = _attrs(db, A)["outlets"]
    assert outlets["values"] == {
        "few": {"confirmed": 1, "suggested": 0},
        "many": {"confirmed": 1, "suggested": 0},
    }
    assert outlets["value"] == "few"  # tie, no suggested, text ascending
    assert (outlets["agree"], outlets["conflict"]) == (1, 1)


def test_task204_criterion_2_other_cafe_in_same_document_is_not_counted(db: Any) -> None:
    _mention(db, D1, A, {"outlets": "many"}, confirmed=True)
    _mention(db, D1, B, {"outlets": "none"}, confirmed=True)
    _refresh(db)
    assert _attrs(db, A)["outlets"]["values"] == {"many": {"confirmed": 1, "suggested": 0}}
    assert _attrs(db, B)["outlets"]["values"] == {"none": {"confirmed": 1, "suggested": 0}}


# --- criterion 3 ----------------------------------------------------------------------


def test_task204_criterion_3_suggested_only_cafe_has_suggested_basis_everywhere(db: Any) -> None:
    _mention(db, D1, B, {"wifi": "good", "noise": "quiet"}, confirmed=False)
    _mention(db, D2, B, {"seating_types": ["bar"], "best_times": "early"}, confirmed=False)
    _refresh(db)
    prof = _profile(db, B)
    assert prof is not None
    assert prof["linked"] is True
    assert prof["confirmed_document_count"] == 0
    attrs = prof["attributes"]
    assert set(attrs) == {"wifi", "noise", "seating_types", "best_times"}
    assert {a["basis"] for a in attrs.values()} == {"suggested"}
    assert attrs["wifi"]["values"] == {"good": {"confirmed": 0, "suggested": 1}}


def test_task204_criterion_3_venue_only_confirmed_cafe_has_empty_attributes(db: Any) -> None:
    _mention(db, D1, C, {}, confirmed=True)
    _refresh(db)
    prof = _profile(db, C)
    assert prof is not None
    assert prof["attributes"] == {}
    assert (prof["mention_count"], prof["document_count"]) == (1, 1)
    assert prof["linked"] is True


def test_task204_criterion_3_venue_only_rows_count_toward_counts_only(db: Any) -> None:
    _mention(db, D1, C, {}, confirmed=True)
    _mention(db, D2, C, {}, confirmed=True)
    _mention(db, D3, C, {"wifi": "good"}, confirmed=False)
    _refresh(db)
    prof = _profile(db, C)
    assert prof is not None
    assert (prof["mention_count"], prof["document_count"]) == (3, 3)
    assert prof["confirmed_document_count"] == 2
    # Confirmed venue-only documents do not state wifi, so wifi's basis stays suggested.
    assert prof["attributes"]["wifi"]["basis"] == "suggested"
    assert prof["attributes"]["wifi"]["agree"] == 1


# --- criterion 4 ----------------------------------------------------------------------


def test_task204_criterion_4_superseded_and_unlinked_mentions_contribute_nothing(db: Any) -> None:
    _mention(db, D1, A, {"wifi": "good"}, confirmed=True)
    _mention(db, D2, A, {"wifi": "none", "outlets": "few"}, confirmed=True, superseded=True)
    _mention(db, D3, None, {"wifi": "none"}, confirmed=False)
    _mention(db, D1, None, {"wifi": "none"}, confirmed=True)
    _refresh(db)
    prof = _profile(db, A)
    assert prof is not None
    assert (prof["mention_count"], prof["document_count"]) == (1, 1)
    assert set(prof["attributes"]) == {"wifi"}
    assert prof["attributes"]["wifi"]["values"] == {"good": {"confirmed": 1, "suggested": 0}}
    assert db.execute("select count(*) from cafe_profiles").fetchone()[0] == 1


def test_task204_criterion_4_cafe_with_only_superseded_mention_gets_no_row(db: Any) -> None:
    _mention(db, D1, E, {"wifi": "good"}, confirmed=True, superseded=True)
    _cafe(db, F)  # a cafe with no mention at all
    counts = _refresh(db)
    assert _profile(db, E) is None
    assert _profile(db, F) is None
    assert counts["profiles"] == 0
    assert counts["inserted"] == 0


def test_task204_criterion_4_superseded_legacy_shape_is_ignored(db: Any) -> None:
    """Live superseded rows hold an older attribute shape (bare or null values)."""
    _doc(db, D1)
    _cafe(db, E)
    db.execute(
        "insert into cafe_mentions (id, document_id, cafe_id, raw_name, attributes, needs_review,"
        " superseded_at) overriding system value values (869001, %s, %s, 'legacy',"
        ' \'{"wifi": null, "open_late": true, "laptop_friendly": "yes"}\'::jsonb, true,'
        " now())",
        (D1, E),
    )
    _mention(db, D2, A, {"wifi": "good"}, confirmed=True)
    _refresh(db)
    assert _profile(db, E) is None
    assert set(_attrs(db, A)) == {"wifi"}


# --- criterion 5 ----------------------------------------------------------------------


def test_task204_criterion_5_seating_types_union_of_basis_documents(db: Any) -> None:
    _mention(db, D1, A, {"seating_types": ["outdoor"]}, confirmed=True)
    _mention(db, D2, A, {"seating_types": ["booths", "outdoor"]}, confirmed=True)
    _refresh(db)
    seating = _attrs(db, A)["seating_types"]
    assert seating["value"] == ["booths", "outdoor"]
    assert seating["basis"] == "confirmed"
    assert (seating["agree"], seating["conflict"]) == (2, 0)


def test_task204_criterion_5_list_ignores_elements_outside_the_basis(db: Any) -> None:
    _mention(db, D1, A, {"seating_types": ["outdoor"]}, confirmed=True)
    _mention(db, D2, A, {"seating_types": ["bar", "couches"]}, confirmed=False)
    _refresh(db)
    seating = _attrs(db, A)["seating_types"]
    assert seating["value"] == ["outdoor"]
    assert (seating["agree"], seating["conflict"]) == (1, 0)


def test_task204_criterion_5_list_same_document_twice_counts_once(db: Any) -> None:
    _mention(db, D1, A, {"what_to_order": ["latte", "bánh mì"]}, confirmed=True)
    _mention(db, D1, A, {"what_to_order": ["latte"]}, confirmed=True)
    _refresh(db)
    order = _attrs(db, A)["what_to_order"]
    assert sorted(order["value"]) == sorted(["latte", "bánh mì"])
    assert len(order["value"]) == 2
    assert (order["agree"], order["conflict"]) == (1, 0)


def test_task204_criterion_5_vibe_is_a_list_attribute(db: Any) -> None:
    """vibe is enum_list in vocab v2 (not free text), so it unions like seating_types."""
    _mention(db, D1, A, {"vibe": ["cozy", "study"]}, confirmed=True)
    _mention(db, D2, A, {"vibe": ["bright"]}, confirmed=True)
    _refresh(db)
    vibe = _attrs(db, A)["vibe"]
    assert vibe["value"] == ["bright", "cozy", "study"]
    assert (vibe["agree"], vibe["conflict"]) == (2, 0)


def test_task204_criterion_5_scalar_tie_more_suggested_wins(db: Any) -> None:
    _mention(db, D1, A, {"noise": "quiet"}, confirmed=True)
    _mention(db, D2, A, {"noise": "loud"}, confirmed=True)
    _mention(db, D3, A, {"noise": "quiet"}, confirmed=False)
    _refresh(db)
    noise = _attrs(db, A)["noise"]
    assert noise["value"] == "quiet"
    assert (noise["basis"], noise["agree"], noise["conflict"]) == ("confirmed", 1, 1)


def test_task204_criterion_5_scalar_tie_then_text_ascending(db: Any) -> None:
    _mention(db, D1, A, {"noise": "quiet"}, confirmed=True)
    _mention(db, D2, A, {"noise": "loud"}, confirmed=True)
    _mention(db, D3, A, {"noise": "moderate"}, confirmed=False)
    _refresh(db)
    noise = _attrs(db, A)["noise"]
    assert noise["value"] == "loud"
    assert (noise["agree"], noise["conflict"]) == (1, 1)


def test_task204_criterion_5_suggested_basis_tie_text_ascending(db: Any) -> None:
    _mention(db, D1, B, {"crowding": "moderate"}, confirmed=False)
    _mention(db, D2, B, {"crowding": "busy"}, confirmed=False)
    _refresh(db)
    crowding = _attrs(db, B)["crowding"]
    assert crowding["value"] == "busy"
    assert (crowding["basis"], crowding["agree"], crowding["conflict"]) == ("suggested", 1, 1)


def test_task204_criterion_5_more_documents_beats_text_order(db: Any) -> None:
    _mention(db, D1, A, {"laptop_friendly": "yes"}, confirmed=True)
    _mention(db, D2, A, {"laptop_friendly": "yes"}, confirmed=True)
    _mention(db, D3, A, {"laptop_friendly": "limited"}, confirmed=True)
    _mention(db, D4, A, {"laptop_friendly": "no"}, confirmed=True)
    _refresh(db)
    lf = _attrs(db, A)["laptop_friendly"]
    assert lf["value"] == "yes"
    assert (lf["agree"], lf["conflict"]) == (2, 2)
    # Task 205 applies option A from these per-value counts.
    assert lf["values"] == {
        "yes": {"confirmed": 2, "suggested": 0},
        "limited": {"confirmed": 1, "suggested": 0},
        "no": {"confirmed": 1, "suggested": 0},
    }


def test_task204_criterion_5_free_text_top_five_most_documents_first(db: Any) -> None:
    _mention(db, D1, A, {"best_times": "weekdays"}, confirmed=True)
    _mention(db, D2, A, {"best_times": "weekdays"}, confirmed=True)
    for doc, text in zip(
        (D3, D4, D5, D6, D7), ("evening", "dawn", "brunch", "afternoon", "close"), strict=True
    ):
        _mention(db, doc, A, {"best_times": text}, confirmed=True)
    _mention(db, D8, A, {"best_times": "aaa suggested only"}, confirmed=False)
    _refresh(db)
    bt = _attrs(db, A)["best_times"]
    assert bt["value"] == ["weekdays", "afternoon", "brunch", "close", "dawn"]
    assert bt["basis"] == "confirmed"
    assert (bt["agree"], bt["conflict"]) == (7, 0)
    assert "values" not in bt


def test_task204_criterion_5_free_text_case_and_unicode_variants_stay_distinct(db: Any) -> None:
    _mention(db, D1, A, {"best_times": "early"}, confirmed=True)
    _mention(db, D2, A, {"best_times": "Early"}, confirmed=True)
    _mention(db, D3, A, {"best_times": "café hours ☕"}, confirmed=True)
    _refresh(db)
    bt = _attrs(db, A)["best_times"]
    assert sorted(bt["value"]) == sorted(["early", "Early", "café hours ☕"])
    assert bt["agree"] == 3


# --- criterion 6 ----------------------------------------------------------------------


def _seed_mixed(conn: Any) -> None:
    _seed_criterion_1(conn)
    _mention(conn, D1, B, {"noise": "quiet", "seating_types": ["bar"]}, confirmed=False)
    _mention(conn, D5, C, {}, confirmed=True)


def test_task204_criterion_6_second_call_changes_nothing(db: Any) -> None:
    _seed_mixed(db)
    first = _refresh(db)
    assert first["inserted"] == 3
    before = {
        r[0]: r[1] for r in db.execute("select cafe_id, updated_at from cafe_profiles").fetchall()
    }
    second = _refresh(db)
    assert (second["inserted"], second["updated"], second["unlinked"]) == (0, 0, 0)
    assert second["unchanged"] == 3
    assert second["profiles"] == 3
    after = {
        r[0]: r[1] for r in db.execute("select cafe_id, updated_at from cafe_profiles").fetchall()
    }
    assert after == before


def test_task204_criterion_6_one_new_mention_updates_only_that_cafe(db: Any) -> None:
    _seed_mixed(db)
    _refresh(db)
    stamps = dict(db.execute("select cafe_id, updated_at from cafe_profiles").fetchall())
    _mention(db, D6, B, {"noise": "loud"}, confirmed=True)
    counts = _refresh(db)
    assert (counts["inserted"], counts["updated"], counts["unlinked"]) == (0, 1, 0)
    assert counts["unchanged"] == 2
    after = dict(db.execute("select cafe_id, updated_at from cafe_profiles").fetchall())
    assert after[A] == stamps[A] and after[C] == stamps[C]
    assert after[B] != stamps[B]
    assert _attrs(db, B)["noise"]["basis"] == "confirmed"


def test_task204_criterion_6_failure_part_way_writes_nothing(db: Any) -> None:
    """A refresh that fails on its second row leaves cafe_profiles as it was (atomic)."""
    _seed_mixed(db)
    db.execute(
        "create function t204_fail_second() returns trigger language plpgsql as $$"
        " begin if (select count(*) from cafe_profiles) >= 1 then"
        " raise exception 't204 injected failure'; end if; return new; end $$"
    )
    db.execute(
        "create trigger t204_fail before insert on cafe_profiles"
        " for each row execute function t204_fail_second()"
    )
    with pytest.raises(Exception, match="t204 injected failure"):
        _refresh(db)
    assert db.execute("select count(*) from cafe_profiles").fetchone()[0] == 0
    db.execute("drop trigger t204_fail on cafe_profiles")
    assert _refresh(db)["inserted"] == 3


# --- criterion 7 ----------------------------------------------------------------------


def test_task204_criterion_7_unlinked_cafe_keeps_row_with_linked_false(db: Any) -> None:
    only = _mention(db, D1, A, {"wifi": "good"}, confirmed=True)
    _mention(db, D2, B, {"noise": "quiet"}, confirmed=True)
    _refresh(db)
    before = _profile(db, A)
    assert before is not None
    db.execute("update cafe_mentions set superseded_at = now() where id = %s", (only,))
    counts = _refresh(db)
    assert counts["unlinked"] == 1
    assert (counts["inserted"], counts["updated"]) == (0, 0)
    after = _profile(db, A)
    assert after is not None
    assert after["linked"] is False
    for column in ("attributes", "mention_count", "document_count", "confirmed_document_count"):
        assert after[column] == before[column], column
    other = _profile(db, B)
    assert other is not None and other["linked"] is True


def test_task204_criterion_7_unlink_is_reported_once(db: Any) -> None:
    only = _mention(db, D1, A, {"wifi": "good"}, confirmed=True)
    _refresh(db)
    db.execute("update cafe_mentions set cafe_id = null where id = %s", (only,))
    assert _refresh(db)["unlinked"] == 1
    again = _refresh(db)
    assert (again["inserted"], again["updated"], again["unlinked"]) == (0, 0, 0)
    assert db.execute("select count(*) from cafe_profiles").fetchone()[0] == 1


def test_task204_criterion_7_relinked_cafe_becomes_linked_again(db: Any) -> None:
    only = _mention(db, D1, A, {"wifi": "good"}, confirmed=True)
    _refresh(db)
    db.execute("update cafe_mentions set superseded_at = now() where id = %s", (only,))
    _refresh(db)
    _mention(db, D2, A, {"wifi": "none"}, confirmed=True)
    counts = _refresh(db)
    assert counts["inserted"] == 0
    prof = _profile(db, A)
    assert prof is not None
    assert prof["linked"] is True
    assert prof["attributes"]["wifi"]["values"] == {"none": {"confirmed": 1, "suggested": 0}}


# --- criterion 8 ----------------------------------------------------------------------


def _as(conn: Any, role: str, sql: str) -> tuple[str, int]:
    """Run ``sql`` as ``role``: ``("ok", rowcount)`` or ``("error", sqlstate)``."""
    psycopg = importlib.import_module("psycopg")
    conn.execute(f"set role {role}")
    try:
        cur = conn.execute(sql)
        return "ok", cur.rowcount
    except psycopg.Error:
        return "error", 0
    finally:
        conn.execute("reset role")


def _linked_and_unlinked(conn: Any) -> None:
    only = _mention(conn, D1, A, {"wifi": "good"}, confirmed=True)
    _mention(conn, D2, B, {"noise": "quiet"}, confirmed=False)
    _refresh(conn)
    conn.execute("update cafe_mentions set superseded_at = now() where id = %s", (only,))
    _refresh(conn)


def test_task204_criterion_8_anon_reads_linked_rows_only(db: Any) -> None:
    _linked_and_unlinked(db)
    db.execute("set role anon")
    try:
        rows = db.execute("select cafe_id, linked from cafe_profiles order by cafe_id").fetchall()
    finally:
        db.execute("reset role")
    assert rows == [(B, True)]


def test_task204_criterion_8_authenticated_reads_linked_rows_only(db: Any) -> None:
    _linked_and_unlinked(db)
    db.execute("set role authenticated")
    try:
        rows = db.execute("select cafe_id from cafe_profiles").fetchall()
    finally:
        db.execute("reset role")
    assert rows == [(B,)]


@pytest.mark.parametrize("role", ["anon", "authenticated"])
@pytest.mark.parametrize(
    "sql",
    [
        f"insert into cafe_profiles (cafe_id, linked, profile_version) values ({C}, true, 'v1')",
        "update cafe_profiles set attributes = '{}'::jsonb, linked = true",
        "delete from cafe_profiles",
    ],
    ids=["insert", "update", "delete"],
)
def test_task204_criterion_8_clients_cannot_write(db: Any, role: str, sql: str) -> None:
    _linked_and_unlinked(db)
    _cafe(db, C)
    before = db.execute(
        "select cafe_id, linked, attributes from cafe_profiles order by cafe_id"
    ).fetchall()
    outcome, n = _as(db, role, sql)
    assert outcome == "error" or n == 0, (outcome, n)
    after = db.execute(
        "select cafe_id, linked, attributes from cafe_profiles order by cafe_id"
    ).fetchall()
    assert after == before


def test_task204_criterion_8_truncate_is_revoked_from_clients(db: Any) -> None:
    _linked_and_unlinked(db)
    for role in ("anon", "authenticated"):
        outcome, _ = _as(db, role, "truncate cafe_profiles")
        assert outcome == "error", role
    assert db.execute("select count(*) from cafe_profiles").fetchone()[0] == 2


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_task204_criterion_8_clients_cannot_run_the_refresh(db: Any, role: str) -> None:
    psycopg = importlib.import_module("psycopg")
    _mention(db, D1, A, {"wifi": "good"}, confirmed=True)
    db.execute(f"set role {role}")
    try:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            db.execute("select refresh_cafe_profiles()")
    finally:
        db.execute("reset role")
    assert db.execute("select count(*) from cafe_profiles").fetchone()[0] == 0


def test_task204_criterion_8_grants_rls_and_function_settings(db: Any) -> None:
    def scalar(sql: str) -> Any:
        return db.execute(sql).fetchone()[0]

    assert scalar("select relrowsecurity from pg_class where oid = 'cafe_profiles'::regclass")
    assert scalar(
        "select has_function_privilege('service_role', 'refresh_cafe_profiles()', 'execute')"
    )
    for role in ("anon", "authenticated"):
        assert not scalar(
            f"select has_function_privilege('{role}', 'refresh_cafe_profiles()', 'execute')"
        )
    # PUBLIC (grantee 0) must not keep the default execute grant.
    assert scalar(
        "select proacl is not null from pg_proc where proname = 'refresh_cafe_profiles'"
        " and pronamespace = current_schema()::regnamespace"
    ), "execute was never revoked from public"
    assert not scalar(
        "select count(*) from pg_proc p, aclexplode(p.proacl) a"
        " where p.proname = 'refresh_cafe_profiles'"
        " and p.pronamespace = current_schema()::regnamespace"
        " and a.grantee = 0 and a.privilege_type = 'EXECUTE'"
    )
    proc = db.execute(
        "select prosecdef, proconfig, pg_get_function_result(oid) from pg_proc"
        " where proname = 'refresh_cafe_profiles'"
        " and pronamespace = current_schema()::regnamespace"
    ).fetchone()
    assert proc is not None
    prosecdef, proconfig, result_type = proc
    assert prosecdef is False, "refresh_cafe_profiles must be security invoker"
    paths = [c.replace(" ", "") for c in proconfig or [] if c.startswith("search_path")]
    schema = db.execute("select current_schema()").fetchone()[0]
    assert len(paths) == 1 and schema in paths[0], f"search_path not pinned: {proconfig}"
    assert result_type == "jsonb"
    policies = db.execute(
        "select cmd, roles::text[], qual from pg_policies where tablename = 'cafe_profiles'"
        " and schemaname = current_schema()"
    ).fetchall()
    assert len(policies) == 1, policies
    cmd, roles, qual = policies[0]
    assert cmd == "SELECT"
    assert set(roles) == {"anon", "authenticated"}
    assert "linked" in qual


def test_task204_criterion_8_columns_and_constraints(db: Any) -> None:
    cols = {
        r[0]: (r[1], r[2], r[3])
        for r in db.execute(
            "select column_name, data_type, is_nullable, column_default"
            " from information_schema.columns"
            " where table_name = 'cafe_profiles' and table_schema = current_schema()"
        ).fetchall()
    }
    assert cols["cafe_id"][0] == "bigint" and cols["cafe_id"][1] == "NO"
    assert cols["linked"][:2] == ("boolean", "NO")
    assert cols["attributes"][:2] == ("jsonb", "NO")
    assert "'{}'" in (cols["attributes"][2] or "")
    assert cols["profile_version"][:2] == ("text", "NO")
    assert cols["updated_at"][:2] == ("timestamp with time zone", "NO")
    assert "now()" in (cols["updated_at"][2] or "")
    for name in ("mention_count", "document_count", "confirmed_document_count"):
        assert cols[name][0] == "integer", name
    psycopg = importlib.import_module("psycopg")
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        db.execute(
            "insert into cafe_profiles (cafe_id, linked, profile_version)"
            " values (869999, true, 'v1')"
        )


def test_task204_criterion_8_migration_is_rerunnable(schema_conn: tuple[Any, str]) -> None:
    db, schema = schema_conn
    _seed_mixed(db)
    _refresh(db)
    before = db.execute("select * from cafe_profiles order by cafe_id").fetchall()
    db.execute(_profiles_sql(schema))
    assert db.execute("select * from cafe_profiles order by cafe_id").fetchall() == before
    assert _refresh(db)["updated"] == 0


# --- sweep over the real sample ---------------------------------------------------------


def _load_sample(conn: Any) -> list[dict[str, Any]]:
    mentions: list[dict[str, Any]] = json.loads(FIXTURE.read_text(encoding="utf-8"))["mentions"]
    for m in mentions:
        _mention(
            conn,
            m["document_id"],
            m["cafe_id"],
            m["attributes"],
            confirmed=not m["needs_review"],
            superseded=m["superseded"],
            mention_id=m["id"],
        )
    return mentions


def _text(value: object) -> str:
    """How a scalar value is keyed in ``values``: JSON text without string quotes."""
    return value if isinstance(value, str) else json.dumps(value)


def test_task204_sweep_real_sample_matches_the_rules(db: Any) -> None:
    mentions = _load_sample(db)
    active = [m for m in mentions if not m["superseded"] and m["cafe_id"] is not None]
    by_cafe: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for m in active:
        by_cafe[m["cafe_id"]].append(m)

    counts = _refresh(db)
    assert counts["profiles"] == len(by_cafe) == counts["inserted"]

    stored = {
        r[0]: r
        for r in db.execute(
            "select cafe_id, linked, mention_count, document_count, confirmed_document_count,"
            " attributes, profile_version from cafe_profiles"
        ).fetchall()
    }
    assert set(stored) == set(by_cafe), "one row per cafe with an active linked mention, no more"

    problems: list[str] = []
    for cafe, rows in by_cafe.items():
        _, linked, n_mentions, n_docs, n_confirmed, attrs, version = stored[cafe]
        if not linked or version != "v1":
            problems.append(f"{cafe}: linked={linked} version={version}")
        if n_mentions != len(rows):
            problems.append(f"{cafe}: mention_count {n_mentions} != {len(rows)}")
        if n_docs != len({m["document_id"] for m in rows}):
            problems.append(f"{cafe}: document_count {n_docs}")
        confirmed_docs = {m["document_id"] for m in rows if not m["needs_review"]}
        if n_confirmed != len(confirmed_docs):
            problems.append(f"{cafe}: confirmed_document_count {n_confirmed}")
        expected_attrs = {k for m in rows for k in m["attributes"]}
        if set(attrs) != expected_attrs:
            problems.append(f"{cafe}: attributes {sorted(attrs)} != {sorted(expected_attrs)}")
            continue
        for name in expected_attrs:
            problems += _check_attribute(db, cafe, name, attrs[name], rows)
    assert not problems, "\n".join(problems[:40])

    assert "T204-QUOTE" not in json.dumps([r[5] for r in stored.values()]), "quotes leaked"

    again = _refresh(db)
    assert (again["inserted"], again["updated"], again["unlinked"]) == (0, 0, 0)
    assert again["unchanged"] == len(by_cafe)


def _db_order(conn: Any, texts: list[str]) -> list[str]:
    """``texts`` in the database's default collation (the spec does not pin a collation)."""
    row = conn.execute(
        "select coalesce(array_agg(t order by t), '{}') from unnest(%s::text[]) t", (texts,)
    ).fetchone()
    return list(row[0])


def _ordered_like(conn: Any, got: object, texts: list[str], rank: dict[str, int]) -> bool:
    """``got`` equals ``texts`` ranked by ``rank`` (descending) then text ascending, under
    either code-point or database collation order."""
    python = sorted(texts, key=lambda t: (-rank[t], t))
    position = {t: i for i, t in enumerate(_db_order(conn, texts))}
    database = sorted(texts, key=lambda t: (-rank[t], position[t]))
    return got in (python, database)


def _check_attribute(
    conn: Any, cafe: int, name: str, got: dict[str, Any], rows: list[dict[str, Any]]
) -> list[str]:
    where = f"{cafe}.{name}"
    stating = [m for m in rows if name in m["attributes"]]
    confirmed = {m["document_id"] for m in stating if not m["needs_review"]}
    basis = "confirmed" if confirmed else "suggested"
    basis_rows = [m for m in stating if (not m["needs_review"]) == (basis == "confirmed")]
    basis_docs = {m["document_id"] for m in basis_rows}
    out: list[str] = []
    if got.get("basis") != basis:
        out.append(f"{where}: basis {got.get('basis')} != {basis}")
        return out
    kind = ATTRIBUTES[name].kind
    if kind == Kind.TEXT:
        docs_per: dict[str, set[int]] = defaultdict(set)
        for m in basis_rows:
            docs_per[m["attributes"][name]].add(m["document_id"])
        rank = {t: len(d) for t, d in docs_per.items()}
        value = got.get("value")
        ok = isinstance(value, list) and len(value) == min(5, len(rank))
        if ok:
            full_py = sorted(rank, key=lambda t: (-rank[t], t))
            position = {t: i for i, t in enumerate(_db_order(conn, list(rank)))}
            full_db = sorted(rank, key=lambda t: (-rank[t], position[t]))
            ok = value in (full_py[:5], full_db[:5])
        if not ok:
            out.append(f"{where}: text value {value} not the top 5 of {rank}")
        if "values" in got:
            out.append(f"{where}: text attribute has values")
        if (got.get("agree"), got.get("conflict")) != (len(basis_docs), 0):
            out.append(f"{where}: agree/conflict {got.get('agree')}/{got.get('conflict')}")
    elif kind in LIST_KINDS:
        elements = sorted({e for m in basis_rows for e in m["attributes"][name]})
        if not _ordered_like(conn, got.get("value"), elements, dict.fromkeys(elements, 0)):
            out.append(f"{where}: list value {got.get('value')} != sorted {elements}")
        if (got.get("agree"), got.get("conflict")) != (len(basis_docs), 0):
            out.append(f"{where}: agree/conflict {got.get('agree')}/{got.get('conflict')}")
    else:
        per: dict[str, dict[str, set[int]]] = defaultdict(
            lambda: {"confirmed": set(), "suggested": set()}
        )
        for m in stating:
            side = "suggested" if m["needs_review"] else "confirmed"
            per[_text(m["attributes"][name])][side].add(m["document_id"])
        expected_values = {
            v: {"confirmed": len(s["confirmed"]), "suggested": len(s["suggested"])}
            for v, s in per.items()
        }
        if got.get("values") != expected_values:
            out.append(f"{where}: values {got.get('values')} != {expected_values}")
        in_basis = {v: len(s[basis]) for v, s in per.items() if s[basis]}
        best = sorted(in_basis, key=lambda v: (-in_basis[v], -len(per[v]["suggested"]), v))[0]
        if _text(got.get("value")) != best:
            out.append(f"{where}: value {got.get('value')} != {best}")
        agree = in_basis[best]
        conflict = len({d for v, s in per.items() if v != best for d in s[basis]})
        if (got.get("agree"), got.get("conflict")) != (agree, conflict):
            out.append(
                f"{where}: agree/conflict {got.get('agree')}/{got.get('conflict')}"
                f" != {agree}/{conflict}"
            )
    return out


def test_task204_sweep_real_sample_superseding_everything_unlinks_every_row(db: Any) -> None:
    _load_sample(db)
    first = _refresh(db)
    db.execute("update cafe_mentions set superseded_at = now() where superseded_at is null")
    counts = _refresh(db)
    assert counts["unlinked"] == first["profiles"]
    assert (counts["inserted"], counts["updated"]) == (0, 0)
    assert db.execute("select count(*) from cafe_profiles where linked").fetchone()[0] == 0
    assert db.execute("select count(*) from cafe_profiles").fetchone()[0] == first["profiles"]
