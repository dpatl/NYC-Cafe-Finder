"""Task 26 tests for ``python -m pipeline.places.prepare``, as far as they still apply.

Task 78 (review round 3, decision 2026-12-03): the CLI recorded no provenance, so it now
refuses to run and points to ``python -m pipeline run overture_refresh``. Its CLI tests
(numbered SQL, stats, one JSON line, determinism, docstring queries) were retired; the
refusal is pinned in ``tests/test_task78_review_round3.py``. Its pure helper
``check_candidate`` is still used by the refresh steps and tested in
``tests/test_places_hardening.py`` and ``tests/test_places_plan_convergence.py``.
"""

from __future__ import annotations

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent


def test_task26_spec_gitignore_blocks_scratch_and_overture_json() -> None:
    text = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
    lines = {line.strip() for line in text.splitlines() if line.strip()}
    assert "scratch/" in lines
    assert "*.overture.json" in lines
