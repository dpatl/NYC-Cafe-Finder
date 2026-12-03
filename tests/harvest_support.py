"""Shared fixture loaders for the task 32 document-converter tests.

Not a test module (no ``test_`` prefix). Fixtures under ``tests/fixtures/firecrawl/``
are hand-made, with invented values, in the shapes of the Alexandria contracts and
recorded examples (scrapecreators ``reddit/post-comments``, ``tiktok/user-videos``,
``instagram/user-reels``; firecrawl-maps ``businesses/search`` and
``businesses/reviews``). The modules under test are imported at call time so a
missing module fails each test with a clear ``ModuleNotFoundError``.
"""

from __future__ import annotations

import copy
import hashlib
import importlib
import json
from pathlib import Path
from typing import Any

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "firecrawl"

# Columns of public.documents as queried from the live schema on 2026-11-29, plus the
# task 77 provenance columns (harvest_request_id, account_handle, account_url).
DOCUMENT_COLUMNS = frozenset(
    {
        "id",
        "source_type",
        "source_name",
        "url",
        "creator_id",
        "title",
        "body",
        "published_at",
        "collected_at",
        "processed_at",
        "raw_meta",
        "media_kind",
        "content_hash",
        "harvest_request_id",
        "account_handle",
        "account_url",
    }
)

# Every person-identifying value in the Reddit fixture (authors, user ids, flair).
REDDIT_PERSONAL_VALUES = (
    "laptopnomad99",
    "t2_8xk2mq",
    "Bushwick Resident",
    "flatwhitefred",
    "t2_4ab7cd",
    "Lower East Side",
    "cortadocarla",
    "t2_9zz1yy",
    "coffeefan",
    "espressoqueen",
)

REVIEWER_NAMES = (
    "Penelope Quartermaine",
    "Bartholomew Okonkwo-Reyes",
    "Bartholomew",
    "Wilhelmina Strathmore",
    "inventedphoto",
)


def module(name: str) -> Any:
    return importlib.import_module(name)


def load_json(name: str) -> Any:
    return copy.deepcopy(json.loads((FIXTURES / name).read_text(encoding="utf-8")))


def load_text(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def meta_text(row: Any) -> str:
    return json.dumps(row.raw_meta, ensure_ascii=False, sort_keys=True, default=str)


def all_text(row: Any) -> str:
    """Every stored text field of a row in one string, for privacy checks."""
    return "\n".join([row.body or "", row.title or "", meta_text(row)])
