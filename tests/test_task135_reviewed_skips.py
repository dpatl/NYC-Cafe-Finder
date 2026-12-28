"""Task 135 review: cafes on the reviewed skip list are not labelled."""

from __future__ import annotations

from pipeline.matching.chains import ChainCafe, plan_chain_updates

_JOE = ChainCafe(id=1, name="JOE COFFEE COMPANY", chain="Joe Coffee")


def test_task135_reviewed_skip_leaves_cafe_3000_alone() -> None:
    assert plan_chain_updates([_JOE, ChainCafe(3000, "Joe Coffee Shop", None)]) == []


def test_task135_reviewed_skip_is_for_that_cafe_and_name_only() -> None:
    other = ChainCafe(2, "Joe Coffee Shop", None)
    renamed = ChainCafe(3000, "Joe Coffee", None)
    assert [u.cafe_id for u in plan_chain_updates([_JOE, other, renamed])] == [2, 3000]
