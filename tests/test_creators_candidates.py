"""Acceptance tests for task 374, criterion 3 (aggregate) and the documents-author route.

Offline. Interface as pinned in ``tests/creators_support.py``. Real data: the 193 tiktok and
instagram documents and 55 creators of 2026-12-29 (``tests/fixtures/task374/``).

Pinned for the documents route (spec: "observations from an exported JSON of documents"):
one ``Observation`` per document whose ``source_name`` is a creator platform ('tiktok',
'instagram', 'youtube') and whose ``account_handle`` is not empty once stripped of '@' and
whitespace; ``source`` 'documents'; ``names_cafe`` = ``has_active_cafe_mention``;
``nyc_signal`` = ``has_active_cafe_mention`` or an NYC word in ``body``; ``posted_at`` parsed
from ``published_at`` (null stays ``None``).
"""

from __future__ import annotations

from collections import Counter
from datetime import UTC, datetime
from typing import Any

import pytest

from tests.creators_support import DOCUMENTS, export_row, mod, obs


def _aggregate(observations: list[Any]) -> list[Any]:
    return list(mod("candidates").aggregate(observations))


def _key(candidate: Any) -> tuple[str, str]:
    return (candidate.platform, candidate.handle)


# ---------------------------------------------------------------------------
# Criterion 3: one candidate per (platform, lower handle).
# ---------------------------------------------------------------------------


def test_task374_criterion_3_at_and_case_variants_form_one_candidate() -> None:
    found = _aggregate([obs("@PaiPaiMill"), obs("paipaimill", days_ago=40)])
    assert len(found) == 1
    assert _key(found[0]) == ("tiktok", "paipaimill")
    assert found[0].items_seen == 2


def test_task374_criterion_3_same_handle_on_instagram_is_a_separate_candidate() -> None:
    found = _aggregate(
        [obs("@PaiPaiMill"), obs("paipaimill"), obs("paipaimill", platform="instagram")]
    )
    by_key = {_key(c): c for c in found}
    assert set(by_key) == {("tiktok", "paipaimill"), ("instagram", "paipaimill")}
    assert by_key[("tiktok", "paipaimill")].items_seen == 2
    assert by_key[("instagram", "paipaimill")].items_seen == 1


@pytest.mark.parametrize(
    "variant",
    ["PAIPAIMILL", "@paipaimill", "@@PaiPaiMill", " paipaimill ", "@PaiPaiMill\t"],
)
def test_task374_criterion_3_handle_variants_normalise_to_lower_without_at(variant: str) -> None:
    found = _aggregate([obs(variant), obs("paipaimill")])
    assert [_key(c) for c in found] == [("tiktok", "paipaimill")]


@pytest.mark.parametrize(
    "other",
    [
        "paipaimil",
        "paipaimill2",
        "pai.pai.mill",
        "pai_pai_mill",
        "paipaimill\u200b",
        "pa\u00efpaimill",
    ],
)
def test_task374_criterion_3_prefixes_and_lookalikes_stay_separate(other: str) -> None:
    """Prefix, superstring, punctuation, zero-width and accented lookalikes are other people."""
    found = _aggregate([obs("paipaimill"), obs(other)])
    assert len(found) == 2, [_key(c) for c in found]


def test_task374_criterion_3_sources_are_merged_distinct() -> None:
    found = _aggregate(
        [
            obs("paipaimill", source="documents"),
            obs("PaiPaiMill", source="monid_search"),
            obs("@paipaimill", source="documents"),
        ]
    )
    assert len(found) == 1
    sources = list(found[0].sources)
    assert sorted(sources) == ["documents", "monid_search"]
    assert len(sources) == len(set(sources))


@pytest.mark.parametrize("handle", ["", "   ", "@", "@@", "@ "])
def test_task374_spec_empty_handles_form_no_candidate(handle: str) -> None:
    found = _aggregate([obs(handle), obs("paipaimill")])
    assert [_key(c) for c in found] == [("tiktok", "paipaimill")]


def test_task374_spec_no_observations_no_candidates() -> None:
    assert _aggregate([]) == []


# ---------------------------------------------------------------------------
# The documents route.
# ---------------------------------------------------------------------------


def _route(rows: list[dict[str, Any]]) -> list[Any]:
    return list(mod("documents_route").observations_from_documents(rows))


def _row(**over: Any) -> dict[str, Any]:
    row: dict[str, Any] = {
        "account_handle": "paipaimill",
        "source_name": "tiktok",
        "url": "https://www.tiktok.com/@paipaimill/video/1",
        "published_at": "2026-12-01T10:00:00+00:00",
        "body": "matcha at a cafe",
        "has_active_cafe_mention": False,
    }
    row.update(over)
    return row


def test_task374_spec_documents_route_reads_one_observation_per_document() -> None:
    found = _route([_row(account_handle="@PaiPaiMill", has_active_cafe_mention=True)])
    assert len(found) == 1
    o = found[0]
    assert (o.platform, o.source, o.url) == (
        "tiktok",
        "documents",
        "https://www.tiktok.com/@paipaimill/video/1",
    )
    assert o.handle.lstrip("@").lower() == "paipaimill"
    assert o.names_cafe is True
    assert o.nyc_signal is True, "a document with an active cafe-linked mention is an NYC signal"
    assert o.posted_at == datetime(2026, 12, 1, 10, tzinfo=UTC)


def test_task374_spec_documents_route_nyc_word_without_mention() -> None:
    o = _route([_row(body="best cafes in the West Village, NYC")])[0]
    assert (o.names_cafe, o.nyc_signal) == (False, True)


def test_task374_spec_documents_route_no_mention_no_nyc_word() -> None:
    o = _route([_row(body="matcha latte review, 8/10")])[0]
    assert (o.names_cafe, o.nyc_signal) == (False, False)


@pytest.mark.parametrize("source_name", ["reddit", "www.theinfatuation.com", None, "", "TikTokx"])
def test_task374_spec_documents_route_skips_non_creator_platforms(source_name: str | None) -> None:
    assert _route([_row(source_name=source_name)]) == []


@pytest.mark.parametrize("handle", [None, "", "   ", "@"])
def test_task374_spec_documents_route_skips_documents_without_an_author(handle: str | None) -> None:
    assert _route([_row(account_handle=handle)]) == []


def test_task374_spec_documents_route_missing_date_and_body() -> None:
    o = _route([_row(published_at=None, body=None)])[0]
    assert o.posted_at is None
    assert o.nyc_signal is False


def test_task374_spec_documents_route_youtube_is_a_platform() -> None:
    o = _route([_row(source_name="youtube", account_handle="@Cafe.Tube.NYC")])[0]
    assert o.platform == "youtube"


def test_task374_live_documents_route_and_aggregate_sweep() -> None:
    """Over the 193 live documents: one candidate per (platform, author), nothing lost.

    Live: 60 tiktok authors (45 creators plus 15 untracked) and 4 instagram authors; the 15
    untracked authors have no cafe-linked document. Property: items_seen is the author's
    document count, handles are lower case without '@', and every candidate's observations
    come from its own platform.
    """
    rows = [export_row(d) for d in DOCUMENTS]
    observations = _route(rows)
    assert len(observations) == 193
    assert Counter(o.source for o in observations) == {"documents": 193}
    assert sum(o.names_cafe for o in observations) == sum(
        d["has_active_cafe_mention"] for d in DOCUMENTS
    )
    candidates = _aggregate(observations)
    expected = Counter((d["source_name"], d["account_handle"]) for d in DOCUMENTS)
    got = {_key(c): c.items_seen for c in candidates}
    assert got == dict(expected)
    assert len(candidates) == 64
    assert Counter(c.platform for c in candidates) == {"tiktok": 60, "instagram": 4}
    for c in candidates:
        assert c.handle == c.handle.lower().lstrip("@").strip(), c.handle
        assert list(c.sources) == ["documents"]
