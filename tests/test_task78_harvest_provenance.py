"""Acceptance tests for task 78, criterion 1: new harvests and loads always record provenance.

Pinned for the implementer (review follow-ups (a) and (b) of task 77 included):

``python -m pipeline.harvest.prepare`` (every kind: tiktok, instagram, reddit, blog,
reviews) also writes ``<out>/harvest_requests.json``: a JSON array with ONE record per
item (per ``aweme_id``, Instagram shortcode, Reddit post, blog url, reviewed place),
never one per batch. Each record has the ``harvest_requests`` columns ``request_key``
(stable and unique, so ``on conflict (request_key)`` makes loads re-runnable),
``provider`` (one of the table's check values), ``capability``, ``query_or_params``
(holding the item id, so the query alone can reproduce the fetch), ``external_request_id``
(the provider's request id when known, else null), ``fetched_at``, ``credits``,
``factory_task_id`` and ``factory_run_id``. ``stats.json`` counts them as
``harvest_requests``. The numbered SQL files insert those rows (``insert into
harvest_requests``) before any ``documents`` statement and every document statement links
its row by ``request_key``.

Defaults come from the raw response's shape (scrapecreators ``tiktok/user-videos``,
``tiktok/video``, ``instagram/user-reels``, ``reddit/post-comments``; firecrawl
``firecrawl_scrape`` for blogs; ``places`` for reviews). An optional top-level
``"harvest"`` object in a raw file overrides and adds to them::

    "harvest": {"provider": ..., "capability": ..., "params": {...},
                "fetched_at": ..., "request_id": ..., "credits": ...,
                "factory_task_id": ..., "factory_run_id": ...,
                "transcripts": {<post id>: {provider, capability, params, request_id,
                                            fetched_at}}}

``params`` are merged into each item's ``query_or_params``; a provider outside the
``harvest_requests`` check list exits 1 with nothing written. The provider request id is
``harvest.request_id``, else the response's top-level ``requestId`` (Firecrawl execution
results), else a firecrawl scrape's ``metadata.scrapeId``. No secret (a parameter named
like ``api_key``, ``token``, ``authorization``, ``secret``, ``password``) and no signed url
(TikTok caption links with ``x-signature`` / ``x-expires``) ever reaches the output.

The loader: ``DocumentRow`` gains ``harvest_request_key: str | None`` (default None;
``make_row(..., harvest_request_key=...)``). ``render_documents_sql`` raises
``ValueError`` (naming the url) for a row without one, unless called with
``allow_legacy=True``; with a key it sets ``documents.harvest_request_id`` from
``harvest_requests.request_key`` on insert AND in the do-update, so a rewritten body always
points at the request that produced it. A legacy row never clears a stored link. The
database behaviour is executed in ``tests/test_task78_postgres.py``.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from tests.load_prep_support import norm
from tests.task78_support import (
    BLOG_SCRAPE_ID,
    BLOG_URL,
    INSTAGRAM_CODES,
    PLACE_ID,
    PROVIDERS,
    REDDIT_POST_ID,
    REQUEST_FIELDS,
    SIGNED_MARKERS,
    TIKTOK_FEED_IDS,
    TIKTOK_VIDEO_ID,
    all_out_text,
    block_network,
    query_values,
    raw_page,
    requests_file,
    run_prepare,
    sql_text,
)

SECRET = "sc-live-SECRET-task78-0123456789"
FEED_HARVEST: dict[str, Any] = {
    "provider": "scrapecreators",
    "capability": "tiktok/user-videos",
    "params": {"handle": "wheretoworknyc", "amount": 30, "api_key": SECRET, "token": SECRET},
    "fetched_at": "2026-12-03T02:00:00+00:00",
    "request_id": "req-t78-feed-0001",
    "credits": 1,
    "factory_task_id": 78,
    "factory_run_id": 470,
}


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _prepared(tmp_path: Path, kind: str, page: dict[str, Any] | None = None) -> Path:
    code, out = run_prepare(tmp_path, kind, [page or raw_page(kind)])
    assert code == 0
    return out


def _by_item(records: list[dict[str, Any]], item_ids: tuple[str, ...]) -> dict[str, Any]:
    found: dict[str, Any] = {}
    for item in item_ids:
        hits = [r for r in records if item in query_values(r)]
        assert len(hits) == 1, f"expected one request naming {item}, got {len(hits)}"
        found[item] = hits[0]
    return found


# --- one harvest request record per item, per harvest path ---------------------------

ITEMS: list[tuple[str, tuple[str, ...], str, str]] = [
    # (kind, item ids, provider, capability)
    ("tiktok", TIKTOK_FEED_IDS, "scrapecreators", "tiktok/user-videos"),
    ("tiktok_video", (TIKTOK_VIDEO_ID,), "scrapecreators", "tiktok/video"),
    ("instagram", INSTAGRAM_CODES, "scrapecreators", "instagram/user-reels"),
    ("reddit", (REDDIT_POST_ID,), "scrapecreators", "reddit/post-comments"),
]


@pytest.mark.parametrize(("kind", "items", "provider", "capability"), ITEMS)
def test_criterion_1_social_and_reddit_harvest_writes_one_request_per_item(
    tmp_path: Path, kind: str, items: tuple[str, ...], provider: str, capability: str
) -> None:
    records = requests_file(_prepared(tmp_path, kind))
    assert len(records) == len(items), "one harvest request per item, not per batch"
    for record in _by_item(records, items).values():
        assert REQUEST_FIELDS <= set(record), REQUEST_FIELDS - set(record)
        assert record["provider"] == provider
        assert record["capability"] == capability
        assert isinstance(record["query_or_params"], dict)
    assert len({r["request_key"] for r in records}) == len(records), "request_key not unique"


def test_criterion_1_blog_harvest_records_url_and_firecrawl_scrape_id(tmp_path: Path) -> None:
    (record,) = requests_file(_prepared(tmp_path, "blog"))
    assert record["provider"] in {"firecrawl", "blog_fetch"}
    assert BLOG_URL in query_values(record)
    assert record["external_request_id"] == BLOG_SCRAPE_ID


def test_criterion_1_review_harvest_records_the_place(tmp_path: Path) -> None:
    (record,) = requests_file(_prepared(tmp_path, "reviews"))
    assert record["provider"] == "places"
    assert "reviews" in str(record["capability"])
    assert PLACE_ID in query_values(record)


@pytest.mark.parametrize(
    "kind", ["tiktok", "tiktok_video", "instagram", "reddit", "blog", "reviews"]
)
def test_criterion_1_every_provider_is_a_harvest_requests_check_value(
    tmp_path: Path, kind: str
) -> None:
    for record in requests_file(_prepared(tmp_path, kind)):
        assert record["provider"] in PROVIDERS


@pytest.mark.parametrize("kind", ["tiktok", "instagram", "reddit", "blog", "reviews"])
def test_criterion_1_request_keys_are_stable_across_runs(tmp_path: Path, kind: str) -> None:
    first = requests_file(_prepared(tmp_path / "a", kind))
    second = requests_file(_prepared(tmp_path / "b", kind))
    assert sorted(r["request_key"] for r in first) == sorted(r["request_key"] for r in second)


@pytest.mark.parametrize("kind", ["tiktok", "instagram", "reddit", "blog", "reviews"])
def test_criterion_1_stats_count_harvest_requests(tmp_path: Path, kind: str) -> None:
    out = _prepared(tmp_path, kind)
    stats = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert stats["harvest_requests"] == len(requests_file(out))


@pytest.mark.parametrize("kind", ["tiktok", "instagram", "reddit", "blog", "reviews"])
def test_criterion_1_sql_inserts_requests_before_documents_and_links_each_key(
    tmp_path: Path, kind: str
) -> None:
    out = _prepared(tmp_path, kind)
    records = requests_file(out)
    sql = norm(sql_text(out))
    assert "insert into harvest_requests" in sql
    assert sql.index("insert into harvest_requests") < sql.index("insert into documents")
    documents_sql = sql[sql.index("insert into documents") :]
    assert "harvest_request_id" in documents_sql
    for record in records:
        assert record["request_key"] in documents_sql, "a document does not link its request"


# --- the optional "harvest" block --------------------------------------------------------


def test_criterion_1_harvest_block_sets_request_id_dates_task_and_params(tmp_path: Path) -> None:
    page = raw_page("tiktok")
    page["harvest"] = FEED_HARVEST
    records = requests_file(_prepared(tmp_path, "tiktok", page))
    assert len(records) == len(TIKTOK_FEED_IDS)
    for record in _by_item(records, TIKTOK_FEED_IDS).values():
        assert record["external_request_id"] == "req-t78-feed-0001"
        assert str(record["fetched_at"]).startswith("2026-12-03T02:00:00")
        assert record["factory_task_id"] == 78
        assert record["factory_run_id"] == 470
        assert {"wheretoworknyc", "30"} <= query_values(record)


def test_criterion_1_top_level_request_id_of_the_response_is_recorded(tmp_path: Path) -> None:
    page = raw_page("reddit")
    page["requestId"] = "fc-req-t78-reddit-42"
    (record,) = requests_file(_prepared(tmp_path, "reddit", page))
    assert record["external_request_id"] == "fc-req-t78-reddit-42"


def test_criterion_1_no_request_id_is_invented(tmp_path: Path) -> None:
    for record in requests_file(_prepared(tmp_path, "instagram")):
        assert record["external_request_id"] is None


def test_criterion_1_secrets_never_reach_records_or_sql(tmp_path: Path) -> None:
    page = raw_page("tiktok")
    page["harvest"] = {
        **FEED_HARVEST,
        "params": {**FEED_HARVEST["params"], "Authorization": f"Bearer {SECRET}"},
    }
    out = _prepared(tmp_path, "tiktok", page)
    assert SECRET not in all_out_text(out)
    for record in requests_file(out):
        lowered = {str(k).lower() for k in record["query_or_params"]}
        assert not lowered & {"api_key", "token", "authorization"}


def test_criterion_1_signed_caption_urls_never_reach_records_or_sql(tmp_path: Path) -> None:
    page = raw_page("tiktok_video")
    page["harvest"] = {
        "provider": "scrapecreators",
        "capability": "tiktok/video",
        "params": {
            "url": "https://www.tiktok.com/@wheretoworknyc/video/7714000000000000048",
            "caption_url": "https://v16-webapp.tiktok.com/invented48/en.vtt"
            "?x-expires=1792007200&x-signature=SIGINVENTED",
        },
    }
    out = _prepared(tmp_path, "tiktok_video", page)
    text = all_out_text(out)
    for marker in SIGNED_MARKERS:
        assert marker not in text, marker


def test_criterion_1_unknown_provider_exits_1_and_writes_nothing(tmp_path: Path) -> None:
    page = raw_page("tiktok")
    page["harvest"] = {**FEED_HARVEST, "provider": "tiktok_scraper"}
    code, out = run_prepare(tmp_path, "tiktok", [page])
    assert code == 1
    assert not out.exists() or not list(out.glob("*.sql"))


# --- the loader rejects documents without provenance ---------------------------------


def _row(**extra: Any) -> Any:
    from pipeline.harvest.document import make_row

    return make_row(
        source_type="reddit",
        source_name="reddit",
        url="https://www.reddit.com/r/AskNYC/comments/t78rej/",
        creator_id=None,
        title="t78",
        body="a body worth storing",
        published_at=None,
        media_kind=None,
        raw_meta={"comments_kept": 1},
        **extra,
    )


def test_criterion_1_document_row_carries_its_request_key() -> None:
    assert _row().harvest_request_key is None
    assert _row(harvest_request_key="t78:key").harvest_request_key == "t78:key"


def test_criterion_1_loader_rejects_a_document_without_provenance() -> None:
    from pipeline.harvest.sql import render_documents_sql

    with pytest.raises(ValueError, match="t78rej"):
        render_documents_sql([_row()])


def test_criterion_1_loader_rejects_a_batch_with_one_document_without_provenance() -> None:
    from dataclasses import replace

    from pipeline.harvest.sql import render_documents_sql

    good = _row(harvest_request_key="t78:key")
    bad = replace(_row(), url="https://www.reddit.com/r/AskNYC/comments/t78bad/")
    with pytest.raises(ValueError, match="t78bad"):
        render_documents_sql([good, bad])


def test_criterion_1_legacy_flag_allows_a_document_without_provenance() -> None:
    from pipeline.harvest.sql import render_documents_sql

    statements = render_documents_sql([_row()], allow_legacy=True)
    assert len(statements) == 1


def test_criterion_1_loader_sets_and_updates_the_request_link() -> None:
    from pipeline.harvest.sql import render_documents_sql

    (statement,) = render_documents_sql([_row(harvest_request_key="t78:key")])
    text = norm(statement)
    assert "'t78:key'" in text
    assert "harvest_requests" in text
    head, _, update = text.partition("do update set")
    assert "harvest_request_id" in head, "the insert does not set harvest_request_id"
    assert "harvest_request_id" in update, "a rewrite does not update harvest_request_id"


def test_criterion_1_a_new_fetch_of_the_same_item_gets_a_new_request_key(tmp_path: Path) -> None:
    first = raw_page("reddit")
    first["harvest"] = {"fetched_at": "2026-12-03T02:00:00+00:00", "factory_run_id": 470}
    second = raw_page("reddit")
    second["harvest"] = {"fetched_at": "2026-12-04T02:00:00+00:00", "factory_run_id": 480}
    (a,) = requests_file(_prepared(tmp_path / "a", "reddit", first))
    (b,) = requests_file(_prepared(tmp_path / "b", "reddit", second))
    assert a["request_key"] != b["request_key"], "a later fetch would reuse the old request"
