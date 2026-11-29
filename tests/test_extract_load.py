"""Acceptance tests for task 33, criteria 6 to 8 and the appended orchestrator notes,
for ``pipeline.extract.load`` (``build_mention_rows``, ``render_mentions_sql``) and
the task 33 additions to ``pipeline.extract.mentions.validate``.

Appended notes covered here:

- Multi-cafe documents: evidence more than 400 characters from every occurrence of
  the mention's (normalised) ``cafe_name`` is dropped with reason
  ``evidence_not_near_cafe`` (assumed to be checked in ``validate``, next to the
  other per-attribute reason codes).
- Negation guard: a negation word in the 4 words before the evidence keeps the
  mention but sets ``needs_review`` and records ``negation_nearby`` in
  ``match_reasons``.
- ``on conflict (document_id, mention_key) where mention_key is not null`` (the
  unique index is partial) and ``updated_at = now()`` in the do-update.
- A ``MentionsFile`` that repeats a ``document_url`` is rejected.

Live schema facts the SQL must respect (read 2026-11-29): ``cafe_mentions.id`` is
``generated always as identity`` (never inserted); ``documents`` has no
``updated_at`` column.
"""

from __future__ import annotations

import json
import re
from typing import Any

import pytest

from tests.mention_load_support import (
    ABRACO_ID,
    DEVOCION_ID,
    DOC_IDS,
    EXTRACTOR_VERSION,
    LISTICLE_URL,
    NEGATION_URL,
    SINGLE_URL,
    attr,
    build_rows,
    listicle_doc,
    mention_entry,
    mentions_file,
    mentions_module,
    negation_doc,
    reasons_of,
    render,
    single_doc,
    squash,
    validate,
)

ALL_DOCS = (single_doc, listicle_doc, negation_doc)


def _all_file() -> dict[str, object]:
    return mentions_file(*(d() for d in ALL_DOCS))


def _rows_by(rows: list[Any]) -> dict[tuple[int, str], Any]:
    return {(r.document_id, r.raw_name): r for r in rows}


def _documents_statement(sql: str) -> str:
    flat = squash(sql)
    start = flat.find("update documents")
    assert start >= 0, "no update documents statement"
    end = flat.find(";", start)
    return flat[start : end if end >= 0 else len(flat)]


# --- Rows ------------------------------------------------------------------------


def test_spec_row_fields_for_a_single_cafe_document() -> None:
    rows = build_rows(mentions_file(single_doc()))
    assert len(rows) == 1
    row = rows[0]
    assert row.document_id == DOC_IDS[SINGLE_URL]
    assert row.cafe_id == ABRACO_ID
    assert row.needs_review is False
    assert row.raw_name == "Abraco"
    assert row.location_hint == "East Village"
    assert row.sentiment == "positive"
    assert row.attributes == {
        "wifi": {"value": "good", "evidence": "Great wifi and a few outlets"},
        "outlets": {"value": "few", "evidence": "a few outlets by the window"},
    }
    # The evidence column holds the first attribute's quote.
    assert row.evidence == "Great wifi and a few outlets"
    assert row.extractor_version == EXTRACTOR_VERSION
    assert row.mention_key == mentions_module().mention_key("Abraco", "East Village")
    assert isinstance(row.match_score, float | int) and row.match_score >= 92
    assert isinstance(row.match_reasons, dict) and row.match_reasons.get("rule")
    assert isinstance(row.match_candidates, list)


# --- Criterion 6 (load side) ------------------------------------------------------


def test_criterion_6_absent_cafe_row_and_no_cafe_insert() -> None:
    doc = {
        "document_url": SINGLE_URL,
        "mentions": [
            mention_entry("Brand New Roasters", {"wifi": attr("good", "Great wifi and a few")})
        ],
    }
    rows = build_rows(mentions_file(doc))
    assert len(rows) == 1
    assert rows[0].cafe_id is None
    assert rows[0].needs_review is True
    assert rows[0].match_candidates == []
    sql = squash(render(rows))
    assert "insert into cafe_mentions" in sql
    assert "insert into cafes" not in sql
    assert not re.search(r"insert into (public\.)?cafes\b", sql)


# --- Criterion 7 -----------------------------------------------------------------


def test_criterion_7_on_conflict_targets_the_partial_unique_index() -> None:
    sql = squash(render(build_rows(_all_file())))
    assert re.search(
        r"on conflict \(\s*document_id\s*,\s*mention_key\s*\) where mention_key is not null"
        r" do update",
        sql,
    ), sql


def test_criterion_7_human_rule_guard_is_present() -> None:
    sql = squash(render(build_rows(_all_file())))
    assert re.search(r"match_reasons\s*->>\s*'rule'", sql), sql
    assert "'human'" in sql


def test_criterion_7_build_and_render_twice_is_identical() -> None:
    first = render(build_rows(_all_file()))
    second = render(build_rows(_all_file()))
    assert first == second


def test_spec_do_update_sets_updated_at_now() -> None:
    sql = squash(render(build_rows(_all_file())))
    do_update = sql[sql.find("do update") :]
    assert re.search(r"updated_at\s*=\s*now\(\)", do_update), do_update


def test_spec_insert_lists_the_live_columns_and_never_the_identity_id() -> None:
    sql = squash(render(build_rows(_all_file())))
    match_ = re.search(r"insert into (?:public\.)?cafe_mentions\s*\(([^)]*)\)", sql)
    assert match_, sql
    columns = {c.strip() for c in match_.group(1).split(",")}
    assert "id" not in columns
    assert {
        "document_id",
        "cafe_id",
        "raw_name",
        "location_hint",
        "attributes",
        "sentiment",
        "evidence",
        "extractor_version",
        "mention_key",
        "match_score",
        "match_reasons",
        "match_candidates",
        "needs_review",
    } <= columns


def test_spec_documents_in_the_file_are_marked_processed() -> None:
    sql = render(build_rows(_all_file()))
    statement = _documents_statement(sql)
    assert re.search(r"update documents set processed_at = now\(\) where id in \(", statement)
    ids = {int(x) for x in re.findall(r"\d+", statement[statement.find("in (") :])}
    assert set(DOC_IDS.values()) <= ids


def test_spec_documents_update_does_not_touch_a_missing_updated_at_column() -> None:
    """Live ``documents`` has no ``updated_at``; setting it would fail the statement."""
    assert "updated_at" not in _documents_statement(render(build_rows(_all_file())))


def test_spec_text_values_are_rendered_as_safe_literals() -> None:
    body = "Lucy's Place on Avenue B is great. Great wifi and a few outlets here."
    doc = {
        "document_url": SINGLE_URL,
        "mentions": [mention_entry("Lucy's Place", {"wifi": attr("good", "Great wifi and a few")})],
    }
    sql = render(build_rows(mentions_file(doc), bodies={SINGLE_URL: body}))
    assert "'Lucy''s Place'" in sql
    assert "'Lucy's Place'" not in sql


# --- Criterion 8 (rows) ---------------------------------------------------------


def test_criterion_8_row_json_round_trips_strictly() -> None:
    rows = build_rows(_all_file())
    assert rows
    for row in rows:
        json.dumps(row.match_reasons, allow_nan=False)
        json.dumps(row.match_candidates, allow_nan=False)
        json.dumps(row.attributes, allow_nan=False)


# --- Note: 400-character proximity rule for multi-cafe documents ---------------


def test_note_listicle_drops_evidence_far_from_its_cafe() -> None:
    report = validate(mentions_file(listicle_doc()))
    far = [
        e
        for e in report.errors
        if e.reason == "evidence_not_near_cafe" and e.mention_index == 0 and e.attribute == "wifi"
    ]
    assert len(far) == 1
    assert far[0].document_url == LISTICLE_URL


def test_note_listicle_keeps_evidence_near_its_cafe_with_name_normalised() -> None:
    """Mention ``Abraco`` matches ``Abraço`` in the body; Devoción's quotes are near it."""
    report = validate(mentions_file(listicle_doc()))
    by_name = {m.cafe_name: m for m in report.valid_mentions}
    assert set(by_name["Abraco"].attributes) == {"outlets"}
    assert set(by_name["Devoción"].attributes) == {"seating", "wifi"}
    assert reasons_of(report.errors) == ["evidence_not_near_cafe"]


def test_note_proximity_rule_does_not_apply_to_single_cafe_documents() -> None:
    body = "Abraço in the East Village. " + ("Lots to say here. " * 40) + "Great wifi upstairs."
    doc = {
        "document_url": SINGLE_URL,
        "mentions": [mention_entry("Abraco", {"wifi": attr("good", "Great wifi upstairs")})],
    }
    report = validate(mentions_file(doc), {SINGLE_URL: body})
    assert reasons_of(report.errors) == []
    assert len(report.valid_mentions) == 1


def test_note_multi_cafe_mention_whose_name_is_absent_is_dropped() -> None:
    doc = listicle_doc()
    mentions = doc["mentions"]
    assert isinstance(mentions, list)
    mentions.append(
        mention_entry("Ghost Roasters", {"seating": attr("ample", "ample seating and great wifi")})
    )
    report = validate(mentions_file(doc))
    ghost = [e for e in report.errors if e.mention_index == 2]
    assert reasons_of(ghost) == ["evidence_not_near_cafe"]
    assert "Ghost Roasters" not in {m.cafe_name for m in report.valid_mentions}


def test_note_listicle_rows_follow_the_validated_attributes() -> None:
    rows = _rows_by(build_rows(mentions_file(listicle_doc())))
    abraco = rows[(DOC_IDS[LISTICLE_URL], "Abraco")]
    assert set(abraco.attributes) == {"outlets"}
    devocion = rows[(DOC_IDS[LISTICLE_URL], "Devoción")]
    assert devocion.cafe_id == DEVOCION_ID


# --- Note: negation guard ------------------------------------------------------


def test_note_negation_keeps_mention_but_forces_review() -> None:
    """ "... there is no wifi here on weekends": the quote alone reads as wifi available."""
    rows = build_rows(mentions_file(negation_doc()))
    assert len(rows) == 1
    row = rows[0]
    assert row.needs_review is True
    assert "negation_nearby" in json.dumps(row.match_reasons)
    assert row.attributes["wifi"]["evidence"] == "wifi here on weekends"


def _negation_case(prefix: str) -> Any:
    body = f"Abraço in the East Village is lovely but {prefix} wifi here on weekends."
    doc = {
        "document_url": NEGATION_URL,
        "mentions": [mention_entry("Abraco", {"wifi": attr("good", "wifi here on weekends")})],
    }
    rows = build_rows(mentions_file(doc), bodies={NEGATION_URL: body})
    assert len(rows) == 1
    return rows[0]


@pytest.mark.parametrize(
    "prefix",
    [
        "there is no",
        "there is not",
        "there is never",
        "it is without",
        "there is zero",
        "it isn't good",
        "it doesn't have",
        "they don't offer",
        "you can't get",
        "they won't share",
        "it wouldn't have",
    ],
)
def test_note_negation_words_within_four_words_force_review(prefix: str) -> None:
    row = _negation_case(prefix)
    assert row.needs_review is True
    assert "negation_nearby" in json.dumps(row.match_reasons)


@pytest.mark.parametrize(
    "prefix",
    [
        "you know the",  # "know" is not "no"
        "there is notably good",  # "notably" is not "not"
        "no, but the cafe really has",  # "no" is the 6th word back
    ],
)
def test_note_no_negation_within_four_words_leaves_the_match_alone(prefix: str) -> None:
    row = _negation_case(prefix)
    assert row.needs_review is False
    assert "negation_nearby" not in json.dumps(row.match_reasons)


# --- Note: a repeated document_url rejects the file ---------------------------


def test_note_repeated_document_url_rejects_the_file() -> None:
    report = validate(mentions_file(single_doc(), negation_doc(), single_doc()))
    assert report.valid_mentions == []
    assert report.errors
    assert any(
        e.document_url == SINGLE_URL or SINGLE_URL in str(getattr(e, "detail", ""))
        for e in report.errors
    )
