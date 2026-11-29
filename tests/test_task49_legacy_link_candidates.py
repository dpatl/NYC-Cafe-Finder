"""Acceptance tests for task 49, part 2: re-rendering a mention keeps ``legacy_link``.

Task 35 put the cafe a superseded legacy mention was linked to first in the v1
mention's ``match_candidates``, with ``"reason": "legacy_link"`` (documents 1, 4, 6,
12). ``pipeline.extract.prepare`` re-runs upsert the mention again through
``pipeline.extract.load.render_mentions_sql``, whose ``on conflict ... do update``
overwrote ``match_candidates`` with the fresh match and dropped those entries.

There is no Postgres in the test environment and no in-memory evaluator of the
rendered SQL, so these tests read the rendered SQL text: the ``match_candidates``
assignment of the do-update must read the stored row's entries whose reason is
``legacy_link`` and put them before the fresh (``excluded``) candidates, and rows
reviewed by a human must still keep their stored candidates.
"""

from __future__ import annotations

import re
from typing import Any

from pipeline.extract.load import MentionRow, render_mentions_sql

STORED = "cafe_mentions.match_candidates"
FRESH = "excluded.match_candidates"


def _row(document_id: int = 4, key: str = "abraco|east village") -> MentionRow:
    return MentionRow(
        document_id=document_id,
        cafe_id=None,
        raw_name="Abraco",
        location_hint="East Village",
        attributes={"wifi": {"value": True, "evidence": "fast wifi"}},
        sentiment="positive",
        evidence="fast wifi",
        extractor_version="agent-test-model-v1",
        mention_key=key,
        match_score=0.55,
        match_reasons={"rule": "name_only"},
        match_candidates=[{"cafe_id": 101, "name": "Abraco", "score": 0.55}],
        needs_review=True,
    )


def _statements(*rows: MentionRow) -> list[str]:
    sql: Any = render_mentions_sql(list(rows))
    return [sql] if isinstance(sql, str) else list(sql)


def _upserts(statements: list[str]) -> list[str]:
    found = [s for s in statements if re.search(r"insert\s+into\s+cafe_mentions", s, re.I)]
    assert found, "no cafe_mentions upsert rendered"
    return found


def _split_top_level(text: str) -> list[str]:
    """Split on commas outside parentheses and single-quoted literals."""
    parts: list[str] = []
    depth = 0
    quoted = False
    current: list[str] = []
    i = 0
    while i < len(text):
        ch = text[i]
        if quoted:
            current.append(ch)
            if ch == "'":
                if i + 1 < len(text) and text[i + 1] == "'":
                    current.append("'")
                    i += 1
                else:
                    quoted = False
        elif ch == "'":
            quoted = True
            current.append(ch)
        elif ch == "(":
            depth += 1
            current.append(ch)
        elif ch == ")":
            depth -= 1
            current.append(ch)
        elif ch == "," and depth == 0:
            parts.append("".join(current))
            current = []
        else:
            current.append(ch)
        i += 1
    parts.append("".join(current))
    return [p.strip() for p in parts if p.strip()]


def _assignment(upsert: str, column: str) -> str:
    match = re.search(r"do\s+update\s+set\s", upsert, re.I)
    assert match, "upsert has no do update set clause"
    clause = upsert[match.end() :].rstrip().rstrip(";")
    clause = re.split(r"\swhere\s(?![^()]*\))", clause, maxsplit=1, flags=re.I)[0]
    for part in _split_top_level(clause):
        name, _eq, expr = part.partition("=")
        if name.strip() == column:
            return " ".join(expr.split())
    raise AssertionError(f"no {column} assignment in the do-update")


def _non_human_branch(expr: str) -> str:
    """The part of the expression after the human guard's ``then <stored>``, if any."""
    guard = re.search(r"'human'\s+then\s+cafe_mentions\.match_candidates\s+else\s", expr, re.I)
    return expr[guard.end() :] if guard else expr


def test_criterion_2_rerender_reads_stored_legacy_link_candidates() -> None:
    for upsert in _upserts(_statements(_row())):
        expr = _assignment(upsert, "match_candidates")
        assert "'legacy_link'" in expr, f"match_candidates drops legacy_link entries: {expr}"
        branch = _non_human_branch(expr)
        assert STORED in branch, f"fresh branch does not read the stored row: {branch}"
        assert FRESH in branch, f"fresh candidates are no longer written: {branch}"


def test_criterion_2_legacy_link_candidates_stay_before_fresh_candidates() -> None:
    expr = _assignment(_upserts(_statements(_row()))[0], "match_candidates")
    branch = _non_human_branch(expr)
    assert STORED in branch and FRESH in branch
    assert branch.index(STORED) < branch.index(FRESH), (
        f"stored legacy_link entries must come first in match_candidates: {branch}"
    )


def test_criterion_2_fresh_duplicate_of_a_legacy_link_cafe_is_dropped() -> None:
    # Decision (coordinator, task 49): when a cafe_id is in both lists, the stored
    # legacy_link entry is kept and the fresh duplicate is left out. Read from the SQL
    # text: the fresh candidates are filtered against the stored legacy_link cafe_ids.
    branch = _non_human_branch(_assignment(_upserts(_statements(_row()))[0], "match_candidates"))
    after_fresh = branch[branch.index(FRESH) :]
    assert STORED in after_fresh, f"fresh candidates are not checked against stored: {branch}"
    assert "'legacy_link'" in after_fresh and "'cafe_id'" in after_fresh, branch


def test_criterion_2_legacy_link_kept_in_every_upsert_batch() -> None:
    rows = [_row(document_id=d, key=f"cafe {d}|soho") for d in range(1, 452)]
    upserts = _upserts(_statements(*rows))
    assert len(upserts) > 1, "expected the rows to span several statements"
    for upsert in upserts:
        assert "'legacy_link'" in _assignment(upsert, "match_candidates")


def test_criterion_2_human_reviewed_rows_still_keep_their_stored_candidates() -> None:
    expr = _assignment(_upserts(_statements(_row()))[0], "match_candidates")
    assert "'human'" in expr
    assert re.search(r"'human'\s+then\s+cafe_mentions\.match_candidates\b", expr, re.I), expr


def test_criterion_2_rendering_with_legacy_preservation_is_deterministic() -> None:
    assert _statements(_row(), _row(6, "joe|west village")) == _statements(
        _row(6, "joe|west village"), _row()
    )
