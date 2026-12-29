"""Task 375: spellings of a chain that differ only by an apostrophe are one chain."""

from __future__ import annotations

import pytest

from pipeline.creators.score import search_names, search_signals


@pytest.mark.parametrize("caption", ["dunkin in nyc", "dunkin' in nyc", "Dunkin’ in nyc"])
def test_apostrophe_variants_of_a_chain_never_name(caption: str) -> None:
    names = search_names(["Dunkin'"] * 3 + ["Dunkin", "Dunkin’"])
    assert search_signals(caption, names) == (False, True)
