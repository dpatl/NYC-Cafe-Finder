"""Task 474, review round 1: the holds seed keeps each score exact on any session setting.

The live database runs with ``extra_float_digits = 0``, where a ``real`` turns into text, and so
into jsonb, with 6 digits. Only the seed runs at that setting here: at 0 a read of the stored
score as text is rounded too, so the scores are compared as ``real``.

Marked ``postgres``; skipped unless ``TEST_DATABASE_URL`` is set, never against Supabase.
"""

from __future__ import annotations

import pytest

from tests.test_task54_postgres import DATABASE_URL, ENV_VAR
from tests.test_task275_default_privileges_postgres import (  # noqa: F401 - fixtures
    _in_schema,
    built,
    migrated,
)
from tests.test_task474_compare_report import CORRECTION, LOADS
from tests.test_task474_match_holds_seed_postgres import HOLDS, ONE, Db, _seed, db  # noqa: F401

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.skipif(not DATABASE_URL, reason=f"{ENV_VAR} is not set"),
]


@pytest.mark.parametrize("digits", ["0", "1", "-15"])
def test_task474_criterion_4_scores_are_exact_on_any_session_setting(
    db: Db,  # noqa: F811
    digits: str,
) -> None:
    conn, _ = db
    # The score of the reviewer's example; its 6 digits, 42.8571, are another real.
    conn.execute("update cafe_match_reviews set score = 42.857143 where source_id = %s", (ONE,))
    conn.execute(f"set extra_float_digits = {digits}")
    _seed(db)
    assert conn.execute("show extra_float_digits").fetchone()[0] == digits  # not left changed
    [compared, wrong] = conn.execute(
        "select count(*), count(*) filter (where (r->>'score')::real is distinct from l.score)"
        " from cafe_match_holds h cross join jsonb_array_elements(h.reviews) r"
        " join cafe_match_reviews l on l.source = h.source and l.source_id = h.source_id"
        " and l.candidate_cafe_id is not distinct from (r->>'candidate_cafe_id')::bigint"
    ).fetchone()
    assert compared == sum(len(h["reviews"]) for h in HOLDS)
    assert wrong == 0


def test_task474_the_correction_restores_rounded_scores(db: Db) -> None:  # noqa: F811
    conn, schema = db
    conn.execute("update cafe_match_reviews set score = 42.857143 where source_id = %s", (ONE,))
    _seed(db)
    exact = "select source_id, reviews from cafe_match_holds order by source_id"
    want = conn.execute(exact).fetchall()
    # What the first live seed stored: the score written with 6 digits.
    conn.execute("set extra_float_digits = 0")
    conn.execute(
        "update cafe_match_holds h set reviews = (select jsonb_agg("
        " e || jsonb_build_object('score', (e->>'score')::real) order by pos)"
        " from jsonb_array_elements(h.reviews) with ordinality as x(e, pos))"
    )
    assert conn.execute(exact).fetchall() != want
    sql = _in_schema((LOADS / CORRECTION).read_text(encoding="utf-8"), schema)
    cur = conn.execute(sql)
    while cur.nextset():
        pass
    assert conn.execute(exact).fetchall() == want
