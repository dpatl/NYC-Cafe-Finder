"""``harvest_requests`` records for new harvests (task 78): build, clean and render them.

Pure, offline code used by ``pipeline.harvest.prepare``. One record per fetched item (a
TikTok ``aweme_id``, an Instagram shortcode, a Reddit post, a blog url, a reviewed
place), never one per batch, with the item id in ``query_or_params`` so the query alone
says how to fetch it again.

- ``request_key`` is ``<provider>:<capability>:<item id>:<fingerprint>``, lower case. The
  fingerprint is a short sha256 of everything known about the fetch (parameters, fetch
  time, provider request id, factory run and the raw response itself), so re-running
  prepare on the same raw file gives the same key (``on conflict (request_key) do
  nothing`` keeps loads re-runnable) while a later fetch of the same item gets a new one.
- ``clean_params`` drops every parameter named like a secret (``SECRET_NAME``: api key,
  token, authorization, secret, password, cookie, signature, credential) and every value
  that looks like a signed or bearer url (``SIGNED_VALUE``: TikTok caption links carry
  ``x-signature`` / ``x-expires``), at any depth. Neither ever reaches a record.
- ``render_requests_sql`` renders idempotent inserts; ``PROVIDERS`` are the
  ``harvest_requests.provider`` check values a new harvest may use (``legacy_unknown``
  is reserved for the task 77 backfill).
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass

from pipeline.places.sql import int_literal, jsonb_literal, text_literal

PROVIDERS: frozenset[str] = frozenset(
    {
        "firecrawl",
        "scrapecreators",
        "reddit_json",
        "blog_fetch",
        "overpass",
        "overture",
        "places",
        "dohmh",
    }
)
SECRET_NAME = re.compile(
    r"api[_-]?key|apikey|token|authori[sz]ation|secret|passw(?:or)?d|cookie|signature"
    r"|credential|session",
    re.IGNORECASE,
)
SIGNED_VALUE = re.compile(
    r"x-signature|x-expires|[?&](?:signature|sig|token|expires|x-amz-[a-z-]+|policy)="
    r"|\bbearer\s",
    re.IGNORECASE,
)
ROWS_PER_STATEMENT = 200


@dataclass(frozen=True)
class RequestRecord:
    """One ``harvest_requests`` row as prepare writes it to ``harvest_requests.json``."""

    request_key: str
    provider: str
    capability: str | None
    query_or_params: Mapping[str, object]
    external_request_id: str | None = None
    fetched_at: str | None = None
    credits: float | int | None = None
    factory_task_id: int | None = None
    factory_run_id: int | None = None

    def as_json(self) -> dict[str, object]:
        data = asdict(self)
        data["query_or_params"] = dict(self.query_or_params)
        return data


def clean_params(value: object) -> object:
    """``value`` without secret-named keys or signed/bearer values (recursively)."""
    if isinstance(value, Mapping):
        return {
            str(k): clean_params(v)
            for k, v in value.items()
            if not SECRET_NAME.search(str(k)) and not _signed(v)
        }
    if isinstance(value, list | tuple):
        return [clean_params(v) for v in value if not _signed(v)]
    return value


def _signed(value: object) -> bool:
    return isinstance(value, str) and SIGNED_VALUE.search(value) is not None


def fingerprint(*parts: object) -> str:
    """A short, stable digest of ``parts`` (JSON with sorted keys)."""
    text = json.dumps(parts, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def request_key(provider: str, capability: str | None, item_id: str, digest: str) -> str:
    """Lower case, so the key reads the same in any SQL text; the item id keeps its case
    in ``query_or_params`` and in the digest, so case-only twins still get two keys."""
    return f"{provider}:{capability or '-'}:{item_id}:{digest}".lower()


def _credits(value: float | int | None) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool) or not isinstance(value, int | float) or value != value:
        raise ValueError(f"credits must be a number: {value!r}")
    return repr(value)


def _values(r: RequestRecord) -> str:
    fetched = f"{text_literal(r.fetched_at)}::timestamptz" if r.fetched_at else "null"
    return (
        f"({text_literal(r.request_key)}, {text_literal(r.provider)},"
        f" {text_literal(r.capability)}, {jsonb_literal(dict(r.query_or_params))},"
        f" {text_literal(r.external_request_id)}, {fetched}, {_credits(r.credits)},"
        f" {int_literal(r.factory_task_id)}, {int_literal(r.factory_run_id)})"
    )


def render_requests_sql(
    records: Sequence[RequestRecord], rows_per_statement: int = ROWS_PER_STATEMENT
) -> list[str]:
    """Idempotent ``insert into harvest_requests`` statements (existing keys untouched)."""
    keys = [r.request_key for r in records]
    if len(set(keys)) != len(keys):
        raise ValueError("duplicate request_key")
    for r in records:
        if r.provider not in PROVIDERS:
            raise ValueError(f"provider {r.provider!r} is not a harvest_requests provider")
    statements = []
    for i in range(0, len(records), rows_per_statement):
        batch = records[i : i + rows_per_statement]
        statements.append(
            "insert into harvest_requests (request_key, provider, capability, query_or_params,"
            " external_request_id, fetched_at, credits, factory_task_id, factory_run_id)\n"
            "values\n"
            + ",\n".join(_values(r) for r in batch)
            + "\non conflict (request_key) do nothing;\n"
        )
    return statements
