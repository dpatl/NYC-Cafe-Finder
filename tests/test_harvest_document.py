"""Acceptance tests for task 32: ``pipeline.harvest.document``.

Covers criterion 4 (blog canonical urls) and the spec's ``canonical_url`` rules for
TikTok, Instagram and Reddit, plus the frozen ``DocumentRow`` and ``content_hash``.

Assumed interface: ``canonical_url(url: str) -> str`` dispatching on the host;
``DocumentRow`` is a frozen dataclass with fields ``source_type, source_name, url,
creator_id, title, body, published_at, media_kind, raw_meta, content_hash``.
"""

from __future__ import annotations

import dataclasses
from typing import Any

import pytest

from tests.harvest_support import module, sha256_hex

# Four of the 14 live documents rows (all TikTok photo posts), queried 2026-11-29.
EXISTING_TIKTOK_URLS = (
    "https://www.tiktok.com/@wheretoworknyc/photo/7712591503838776589",
    "https://www.tiktok.com/@wheretoworknyc/photo/7711886795927047438",
    "https://www.tiktok.com/@wheretoworknyc/photo/7711802804376997134",
    "https://www.tiktok.com/@wheretoworknyc/photo/7711531104364236045",
)


def canonical_url(url: str) -> str:
    result: str = module("pipeline.harvest.document").canonical_url(url)
    return result


def test_criterion_4_blog_urls_canonicalize_to_the_same_string() -> None:
    a = canonical_url("https://WWW.Eater.com/a/b/?utm=x#top")
    b = canonical_url("https://www.eater.com/a/b")
    assert a == b
    assert a == "https://www.eater.com/a/b"


@pytest.mark.parametrize(
    "url",
    [
        "https://www.eater.com/a/b?utm_source=x&utm_medium=y",
        "https://www.eater.com/a/b/",
        "https://www.eater.com/a/b#comments",
        "HTTPS://WWW.EATER.COM/a/b",
    ],
)
def test_criterion_4_blog_query_fragment_trailing_slash_and_host_case_dropped(url: str) -> None:
    assert canonical_url(url) == "https://www.eater.com/a/b"


def test_spec_blog_path_case_is_kept() -> None:
    assert (
        canonical_url("https://www.eater.com/A/Best-Cafes") == "https://www.eater.com/A/Best-Cafes"
    )


@pytest.mark.parametrize("url", EXISTING_TIKTOK_URLS)
def test_spec_tiktok_existing_urls_are_already_canonical(url: str) -> None:
    assert canonical_url(url) == url


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (
            "https://www.tiktok.com/@wheretoworknyc/photo/7712591503838776589?_r=1&u_code=x",
            "https://www.tiktok.com/@wheretoworknyc/photo/7712591503838776589",
        ),
        (
            "https://tiktok.com/@wheretoworknyc/video/7713000000000000001/",
            "https://www.tiktok.com/@wheretoworknyc/video/7713000000000000001",
        ),
        (
            "https://m.tiktok.com/@wheretoworknyc/video/7713000000000000001?lang=en#x",
            "https://www.tiktok.com/@wheretoworknyc/video/7713000000000000001",
        ),
    ],
)
def test_spec_tiktok_urls_normalise_to_www_handle_kind_id(raw: str, expected: str) -> None:
    assert canonical_url(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (
            "https://instagram.com/reel/DAbC1x2YzQ9/?igsh=abc",
            "https://www.instagram.com/reel/DAbC1x2YzQ9/",
        ),
        (
            "https://www.instagram.com/p/DAbC9z8YxW7",
            "https://www.instagram.com/p/DAbC9z8YxW7/",
        ),
    ],
)
def test_spec_instagram_urls_keep_shortcode_case_and_trailing_slash(
    raw: str, expected: str
) -> None:
    assert canonical_url(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "https://www.reddit.com/r/AskNYC/comments/1q2w3e4/quiet_cafe_in_the_east_village/",
        "https://old.reddit.com/r/AskNYC/comments/1q2w3e4/quiet_cafe/?share_id=zz9",
        "https://reddit.com/r/AskNYC/comments/1q2w3e4",
    ],
)
def test_spec_reddit_urls_reduce_to_subreddit_and_post_id(raw: str) -> None:
    assert canonical_url(raw) == "https://www.reddit.com/r/AskNYC/comments/1q2w3e4/"


def _row(**overrides: Any) -> Any:
    doc = module("pipeline.harvest.document")
    body = overrides.pop("body", "hello")
    fields: dict[str, Any] = {
        "source_type": "blog",
        "source_name": "www.eater.com",
        "url": "https://www.eater.com/a/b",
        "creator_id": None,
        "title": "T",
        "body": body,
        "published_at": None,
        "media_kind": "text",
        "raw_meta": {},
        "content_hash": sha256_hex(body),
    }
    fields.update(overrides)
    return doc.DocumentRow(**fields)


def test_spec_document_row_is_frozen() -> None:
    row = _row()
    assert dataclasses.is_dataclass(row)
    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(row, "body", "changed")  # noqa: B010
