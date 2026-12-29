"""Turn raw harvest responses saved by an agent into numbered documents SQL files.

Usage::

    python -m pipeline.harvest.prepare --kind reddit|tiktok|instagram|blog|reviews \\
        --raw <dir> --creators <creators.json> [--cafes <cafes.json>] \\
        [--stored <stored.json>] [--allow-downgrade-urls <urls.txt>] --out <dir>

``--raw`` is a directory of ``*.json`` files, read in file-name order; each holds one
raw response for ``--kind``:

- ``reddit``: a scrapecreators ``reddit/post-comments`` response,
  ``{"post": {...}, "comments": [...]}``. One document per file; posts on user
  profiles (``r/u_<name>``) are skipped and counted as ``skipped_profile_posts``;
  threads with nothing to store (``EmptyThreadError``: empty, a post reporting
  comments when none came back, even with selftext, or every comment deleted without
  selftext) as ``skipped_empty_threads``.
- ``tiktok``: a scrapecreators ``tiktok/user-videos`` response
  (``{"aweme_list": [...]}``) or a ``tiktok/video`` response (``{"aweme_detail":
  {...}}``). Transcripts are optional, as a top-level ``"transcripts"`` object added
  by the agent that maps ``aweme_id`` to text (a ``tiktok/video`` response's
  ``"transcript"`` string is used too). ``python -m pipeline.harvest.captions``,
  run right after the ``tiktok/video`` call, fills ``"transcripts"`` from the
  auto-caption WebVTT (task 48); TTS text is read from the item. One document per
  post. Task 182: or one Monid bundle ``{"monid": {"video_id", "video", "transcript",
  "comments"}}`` written by ``python -m pipeline.harvest.monid`` (layout in
  ``pipeline.harvest.monid_tiktok``): one document with ``Transcript:`` and
  ``Comments:`` blocks, and one ``monid`` request per section's run (``runId`` as the
  provider request id; ``section_requests`` maps ``caption``, ``transcript`` and
  ``comment``). Of a bundle's optional ``"harvest"`` object only ``factory_task_id`` and
  ``factory_run_id`` are read; they tag every record and do not change its
  ``request_key``. A bundle without a usable video exits 1.
- ``instagram``: a scrapecreators ``instagram/user-reels`` response (``{"items":
  [...]}``; live responses wrap each item as ``{"media": {...}}``, which is unwrapped)
  or an ``instagram/post`` response (one item under ``"item"`` or ``"data"``), with
  optional ``"transcripts"`` mapping the shortcode (``code`` or ``shortcode``) to text.
- ``blog``: ``{"url", "markdown", "title", "published_at"}`` saved by the agent, or a
  raw ``firecrawl_scrape`` result (``markdown`` plus ``metadata.sourceURL`` /
  ``metadata.url``, ``metadata.title``, ``metadata.publishedTime``).
- ``reviews``: ``{"cafe_id": <cafes.id>, "place": <one firecrawl-maps
  businesses/search result>, "reviews": <the businesses/reviews response>}``; the
  response's ``observed_at_ms`` names the fetch month. One document per file. An
  optional ``"scrub_names"`` list of strings names further people to scrub (staff
  named in the review text), as the reviewer names are; anything else there exits 1.

``--creators`` (needed for ``tiktok`` and ``instagram``, optional otherwise) is the
output of this query, saved as JSON (``null`` means no rows)::

    select json_agg(json_build_object(
        'id', id, 'tiktok_handle', tiktok_handle, 'instagram_handle', instagram_handle)
        order by id)
    from content_creators;

``--cafes`` (required for ``tiktok`` and ``instagram``, optional for ``reddit``,
``blog`` and ``reviews``) is a JSON array of known cafe names (``null`` means none),
for example::

    select json_agg(name order by id) from cafes;

Those names are never taken for account names or ``@ name`` mentions ("meet @
devocion", "devocion is a great account") in reddit and blog text; without it every
word is judged on its shape alone. Reddit authors are scrubbed whatever they are.
Since task 68 TikTok and Instagram text keeps every account as written, so the list
does not change social bodies; it is still required for those kinds.

``--stored`` (optional, every kind) is the export of the stored rows for the urls
being loaded (``null`` means none), for example::

    select json_agg(json_build_object('url', url, 'body', body,
        'raw_meta', raw_meta, 'content_hash', content_hash))
    from documents where source_name = 'reddit';

A row that ``pipeline.harvest.sql.should_replace`` refuses as a downgrade (fewer
kept Reddit comments, or a lost transcript) is not rendered and is counted in
``stats.json`` as ``refused_downgrades``; an equal-hash refetch is rendered (the
upsert leaves it alone) and is not counted. Without ``--stored`` the count is 0 and
the upsert's own downgrade guard still applies.

``--allow-downgrade-urls`` (optional, every kind) is a text file of urls, one per line
(blank lines and surrounding whitespace are ignored), whose refetch must land even
though it carries less than is stored: a Reddit thread whose comments were deleted
by their authors or removed by mods, or a post whose stored transcript was wrong.
Those urls are never refused by ``--stored`` and are rendered, in statements of their
own, with an update that keeps the content-hash guard but not the downgrade guard.
Lines are matched by ``pipeline.harvest.document.canonical_url`` as well as exactly,
so any spelling of a row's url works (no trailing slash, a Reddit url with its slug or
on ``old.reddit.com``, a mixed-case TikTok handle, an Instagram ``/reels/`` url). The
exact line is kept too, because the canonical form drops fragments and reviews urls
carry ``#reviews-YYYY-MM``. ``stats.json`` (and the summary line) count the rendered
rows matched as ``allowed_downgrades`` and the listed urls that matched no input row
as ``allowed_unmatched`` (several spellings of one url count once; check it is 0
before loading, or a listed url was misspelled); both are 0 without the flag. Every
other url keeps both guards. Remove a url from the file once its load has run.

``--out`` receives ``0001.sql``, ``0002.sql``, ... (one idempotent statement each, run
them in order with ``execute_sql``) and ``stats.json``; earlier numbered ``.sql``
files there are removed first. A row whose body is empty or whitespace only, of any
kind, is never rendered (it would wipe the stored body): it is counted in
``stats.json`` as ``skipped_empty_bodies``, and ``documents`` counts rendered rows.
When two inputs give the same url, the later file wins. One JSON summary line goes
to stdout. Exit codes: 0 ok, 1 invalid input content, 2 usage error or missing input
(nothing is written).

Provenance (task 78). Every rendered row gets one ``harvest_requests`` record per item
(``pipeline.provenance.requests``), written to ``<out>/harvest_requests.json`` and
counted in ``stats.json`` as ``harvest_requests``; each numbered SQL file starts with
the insert of the requests its documents link (``on conflict (request_key) do
nothing``), and every document sets ``harvest_request_id`` from its ``request_key``.
Defaults come from the response shape (scrapecreators ``tiktok/user-videos``,
``tiktok/video``, ``instagram/user-reels``, ``instagram/post``,
``reddit/post-comments``; firecrawl ``firecrawl_scrape``; places
``firecrawl-maps businesses/reviews``). An optional top-level ``"harvest"`` object in a
raw file overrides and adds to them::

    "harvest": {"provider", "capability", "params": {...}, "fetched_at", "request_id",
                "credits", "factory_task_id", "factory_run_id",
                "transcripts": {<post id or shortcode>: {provider, capability, params,
                                                         request_id, fetched_at}}}

``params`` merge into each item's ``query_or_params`` (secret-named keys and signed
urls are dropped); a provider outside the ``harvest_requests`` check list exits 1. The
provider request id is ``harvest.request_id``, else the response's ``requestId``, else
a scrape's ``metadata.scrapeId``; none is invented. Each row also gets
``raw_meta.section_requests`` (``{section: request_key}``: a transcript named in
``harvest.transcripts`` maps to that fetch, every other section to the item's own
request) and ``account_handle`` / ``account_url`` (the creator; ``r/<sub>`` for Reddit,
whose authors are scrubbed; the blog host).

Reddit searches (task 186): a ``--kind reddit`` file holding a ``reddit/search-posts``
response (``harvest.capability``, or a ``posts`` list and no ``post``) makes no document.
It gets one ``harvest_requests`` record with the call's parameters only, rendered in its
own statement before the documents, also when there are none.

Legacy rows: ``documents`` rows loaded before task 32 may have a null
``content_hash``. ``null is distinct from <hash>`` is true, so the first load that
reaches such a url overwrites its content and sets ``processed_at = null`` (it is
extracted again); after that, reloads of unchanged content are no-ops. Task 42
backfills ``content_hash`` on those rows to avoid the one-off re-extraction.

Text fields are cleaned of NUL characters and lone surrogates by the converters, so
one bad character does not fail the run.

Keep raw responses and output outside the repo (``scratch/`` and ``*.raw.json`` are
git-ignored). Nothing here touches the network or the database.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

from pipeline.harvest.blog import from_blog
from pipeline.harvest.document import DocumentRow, canonical_url, iso_from_epoch
from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.monid_tiktok import MonidBundle, from_monid, parse_bundle
from pipeline.harvest.reddit import EmptyThreadError, ProfilePostError, from_reddit_response
from pipeline.harvest.reviews import from_reviews
from pipeline.harvest.sql import render_documents_sql, should_replace, split_empty_bodies
from pipeline.harvest.tiktok import from_tiktok, normalize_handle
from pipeline.provenance.requests import (
    PROVIDERS,
    RequestRecord,
    clean_params,
    fingerprint,
    render_requests_sql,
    request_key,
)

EXIT_OK = 0
EXIT_BAD_INPUT = 1
EXIT_USAGE = 2
KINDS = ("reddit", "tiktok", "instagram", "blog", "reviews")
NEEDS_CREATORS = frozenset({"tiktok", "instagram"})
NEEDS_CAFES = frozenset({"tiktok", "instagram"})
DESCRIPTION = "Turn raw harvest responses into numbered documents SQL files."

Creators = dict[str, dict[str, int]]
Names = frozenset[str]


class InputError(Exception):
    """Input files exist but their content is not in the documented shape."""


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        self.print_usage(sys.stderr)
        print(f"error: {message}", file=sys.stderr)
        raise SystemExit(EXIT_USAGE)


def _parser() -> argparse.ArgumentParser:
    p = _Parser(prog="python -m pipeline.harvest.prepare", description=DESCRIPTION)
    p.add_argument("--kind", required=True, choices=KINDS)
    p.add_argument("--raw", required=True, type=Path, help="directory of raw json files")
    p.add_argument("--creators", type=Path, help="creators.json (content_creators export)")
    p.add_argument("--cafes", type=Path, help="cafes.json (a JSON array of cafe names)")
    p.add_argument("--stored", type=Path, help="stored.json (documents export by url)")
    p.add_argument(
        "--allow-downgrade-urls",
        type=Path,
        help="text file of urls (one per line) rendered without the downgrade guard",
    )
    p.add_argument("--out", required=True, type=Path, help="output directory")
    p.add_argument("--batch-size", type=int, default=50)
    return p


def _load_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as exc:
        raise InputError(f"{path.name}: {type(exc).__name__}") from exc


def _read_text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise InputError(f"{path.name}: {type(exc).__name__}") from exc


def _obj(value: object, name: str) -> Mapping[str, object]:
    if not isinstance(value, Mapping):
        raise InputError(f"{name}: expected a JSON object")
    return value


def _opt_map(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def _str(value: object) -> str | None:
    return value if isinstance(value, str) and value.strip() else None


def read_creators(data: object) -> Creators:
    """``{"tiktok": {handle: id}, "instagram": {handle: id}}`` from the export."""
    out: Creators = {"tiktok": {}, "instagram": {}}
    if data is None:
        return out
    if not isinstance(data, list):
        raise InputError("creators: expected a JSON array or null")
    for row in data:
        row = _obj(row, "creators")
        cid = row.get("id")
        if isinstance(cid, bool) or not isinstance(cid, int):
            raise InputError("creators: row without an integer id")
        for platform in ("tiktok", "instagram"):
            handle = _str(row.get(f"{platform}_handle"))
            if handle:
                out[platform][normalize_handle(handle)] = cid
    return out


def read_cafe_names(data: object) -> frozenset[str]:
    """Known cafe names from the ``--cafes`` export (a JSON array of strings, or null)."""
    if data is None:
        return frozenset()
    if not isinstance(data, list):
        raise InputError("cafes: expected a JSON array of names or null")
    names: set[str] = set()
    for value in data:
        if value is None:
            continue
        if not isinstance(value, str):
            raise InputError("cafes: every entry must be a string")
        if value.strip():
            names.add(value.strip())
    return frozenset(names)


Stored = dict[str, Mapping[str, object]]


def read_stored(data: object) -> Stored:
    """``{url: stored row}`` from the ``--stored`` export (a JSON array, or null)."""
    if data is None:
        return {}
    if not isinstance(data, list):
        raise InputError("stored: expected a JSON array or null")
    out: Stored = {}
    for row in data:
        row = _obj(row, "stored")
        url = _str(row.get("url"))
        if url is None:
            raise InputError("stored: row without a url")
        out[url] = row
    return out


def _allow_key(line: str) -> str:
    """One key per listed url: its canonical form, plus the fragment if it has one."""
    fragment = urlsplit(line).fragment
    canonical = canonical_url(line)
    return f"{canonical}#{fragment}" if fragment else canonical


def read_allowed_urls(text: str) -> dict[str, frozenset[str]]:
    """``{listed url: the spellings that match it}`` from an ``--allow-downgrade-urls``
    file (one url per line, blanks and surrounding whitespace ignored).

    Each line matches as written and as ``canonical_url(line)``; lines that are
    spellings of the same url share one entry.
    """
    forms: dict[str, set[str]] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if line:
            forms.setdefault(_allow_key(line), set()).update({line, canonical_url(line)})
    return {key: frozenset(v) for key, v in forms.items()}


def count_unmatched(allowed: Mapping[str, frozenset[str]], urls: frozenset[str]) -> int:
    """Listed urls none of whose spellings is among ``urls``."""
    return sum(1 for forms in allowed.values() if forms.isdisjoint(urls))


def split_downgrades(
    rows: Sequence[DocumentRow], stored: Stored, allowed: frozenset[str] = frozenset()
) -> tuple[list[DocumentRow], int]:
    """``(rows to render, number refused as downgrades of their stored row)``.

    An equal-hash row is kept (the upsert makes it a no-op) and not counted. A row
    whose url is in ``allowed`` is always kept.
    """
    kept: list[DocumentRow] = []
    refused = 0
    for row in rows:
        old = stored.get(row.url)
        if (
            row.url in allowed
            or old is None
            or old.get("content_hash") == row.content_hash
            or should_replace(old, row)
        ):
            kept.append(row)
        else:
            refused += 1
    return kept, refused


def _transcripts(page: Mapping[str, object]) -> dict[str, str]:
    return {k: v for k, v in _opt_map(page.get("transcripts")).items() if isinstance(v, str)}


def _items(page: Mapping[str, object], list_key: str, single_keys: Sequence[str]) -> list[object]:
    items = page.get(list_key)
    if isinstance(items, list):
        return items
    for key in single_keys:
        single = page.get(key)
        if isinstance(single, Mapping):
            return [single]
    return []


def _reddit(page: Mapping[str, object], _: Creators, keep: Names) -> list[DocumentRow]:
    post, comments = page.get("post"), page.get("comments")
    if not isinstance(post, Mapping):
        raise InputError("reddit: no post object")
    return [from_reddit_response(post, comments, keep)]


def _tiktok(page: Mapping[str, object], creators: Creators, keep: Names) -> list[DocumentRow]:
    if "monid" in page:
        return [from_monid(parse_bundle(page), creators["tiktok"])]
    transcripts = _transcripts(page)
    single = _str(page.get("transcript"))
    rows = []
    for item in _items(page, "aweme_list", ("aweme_detail",)):
        item = _obj(item, "tiktok item")
        post_id = _str(item.get("aweme_id")) or ""
        text = transcripts.get(post_id) or (single if "aweme_detail" in page else None)
        rows.append(from_tiktok(item, text, creators["tiktok"], keep))
    return rows


def _instagram(page: Mapping[str, object], creators: Creators, keep: Names) -> list[DocumentRow]:
    transcripts = _transcripts(page)
    rows = []
    for item in _items(page, "items", ("item", "data")):
        item = _obj(item, "instagram item")
        media = item.get("media")
        if isinstance(media, Mapping) and "code" not in item and "shortcode" not in item:
            item = media
        keys = (_str(item.get("code")), _str(item.get("shortcode")))
        text = next((transcripts[k] for k in keys if k and k in transcripts), None)
        rows.append(from_instagram(item, creators["instagram"], text, keep))
    return rows


def _blog(page: Mapping[str, object], _: Creators, keep: Names) -> list[DocumentRow]:
    meta = _opt_map(page.get("metadata"))
    url = _str(page.get("url")) or _str(meta.get("sourceURL")) or _str(meta.get("url"))
    markdown = page.get("markdown")
    if url is None or not isinstance(markdown, str):
        raise InputError("blog: needs url and markdown")
    title = _str(page.get("title")) or _str(meta.get("title"))
    published = _str(page.get("published_at")) or _str(meta.get("publishedTime"))
    return [from_blog(url, markdown, title, published, keep)]


def _reviews(page: Mapping[str, object], _: Creators, __: Names) -> list[DocumentRow]:
    place = page.get("place")
    cafe_id = page.get("cafe_id")
    if not isinstance(place, Mapping) or isinstance(cafe_id, bool) or not isinstance(cafe_id, int):
        raise InputError("reviews: needs place object and integer cafe_id")
    response = page.get("reviews")
    observed: object = None
    if isinstance(response, Mapping):
        observed = response.get("observed_at_ms")
        response = response.get("reviews")
    if not isinstance(response, list):
        raise InputError("reviews: needs a reviews list")
    fetched = observed if isinstance(observed, int) and not isinstance(observed, bool) else None
    extra = page.get("scrub_names", [])
    if not isinstance(extra, list) or not all(isinstance(n, str) for n in extra):
        raise InputError("reviews: scrub_names must be a list of strings")
    reviews = [_obj(r, "review") for r in response]
    return [from_reviews(place, reviews, cafe_id, fetched_at_ms=fetched, extra_names=extra)]


# --- provenance (task 78) ---------------------------------------------------------------

SOCIAL_SECTIONS = ("caption", "description", "on_screen_text")
SECTIONS_BY_KIND: dict[str, tuple[str, ...]] = {
    "reddit": ("title", "post", "comment"),
    "blog": ("post",),
    "reviews": ("review",),
}
_TRANSCRIPT_BLOCK = "Transcript:\n"


def _opt_int(value: object, name: str) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise InputError(f"harvest.{name} must be an integer")
    return value


def _opt_credits(value: object) -> float | int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int | float) or value != value:
        raise InputError("harvest.credits must be a number")
    return value


def _opt_time(value: object, name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise InputError(f"harvest.{name} must be an ISO 8601 timestamp")
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise InputError(f"harvest.{name} must be an ISO 8601 timestamp") from exc
    return value


def _provider(value: object, default: str) -> str:
    provider = default if value is None else value
    if not isinstance(provider, str) or provider not in PROVIDERS:
        raise InputError(
            f"harvest.provider {provider!r} is not one of {', '.join(sorted(PROVIDERS))}"
        )
    return provider


def _params(value: object) -> dict[str, object]:
    if value is None:
        return {}
    if not isinstance(value, Mapping):
        raise InputError("harvest.params must be a JSON object")
    cleaned = clean_params(value)
    assert isinstance(cleaned, dict)
    return cleaned


@dataclass(frozen=True)
class _Fetch:
    """What a raw file (or a transcript fetch named in it) says about its request."""

    provider: str
    capability: str | None
    params: dict[str, object]
    external_request_id: str | None
    fetched_at: str | None
    credits: float | int | None
    factory_task_id: int | None
    factory_run_id: int | None

    def record(self, item_id: str, item_params: Mapping[str, object], digest: str) -> RequestRecord:
        # The operator's (already cleaned) url names the fetch; every value is cleaned
        # again, so nothing taken from a raw page can carry a secret or an email.
        item = {k: v for k, v in item_params.items() if not (k == "url" and "url" in self.params)}
        cleaned = clean_params({**self.params, **item})
        assert isinstance(cleaned, dict)
        query: dict[str, object] = cleaned
        key = request_key(
            self.provider,
            self.capability,
            item_id,
            fingerprint(
                self.provider,
                self.capability,
                query,
                self.external_request_id,
                self.fetched_at,
                self.factory_run_id,
                digest,
            ),
        )
        return RequestRecord(
            request_key=key,
            provider=self.provider,
            capability=self.capability,
            query_or_params=query,
            external_request_id=self.external_request_id,
            fetched_at=self.fetched_at,
            credits=self.credits,
            factory_task_id=self.factory_task_id,
            factory_run_id=self.factory_run_id,
        )


def _fetch(
    block: Mapping[str, object],
    default_provider: str,
    default_capability: str | None,
    request_id: str | None = None,
    fetched_at: str | None = None,
    parent: _Fetch | None = None,
) -> _Fetch:
    capability = block.get("capability", default_capability)
    if capability is not None and not isinstance(capability, str):
        raise InputError("harvest.capability must be a string")
    own_id = block.get("request_id")
    if own_id is not None and not isinstance(own_id, str):
        raise InputError("harvest.request_id must be a string")
    task = _opt_int(block.get("factory_task_id"), "factory_task_id")
    run = _opt_int(block.get("factory_run_id"), "factory_run_id")
    return _Fetch(
        provider=_provider(block.get("provider"), default_provider),
        capability=capability,
        params=_params(block.get("params")),
        external_request_id=own_id or request_id,
        fetched_at=_opt_time(block.get("fetched_at"), "fetched_at") or fetched_at,
        credits=_opt_credits(block.get("credits")),
        factory_task_id=task if task is not None or parent is None else parent.factory_task_id,
        factory_run_id=run if run is not None or parent is None else parent.factory_run_id,
    )


def _default_fetch(kind: str, page: Mapping[str, object]) -> tuple[str, str]:
    if kind == "tiktok":
        return "scrapecreators", (
            "tiktok/video" if "aweme_detail" in page else "tiktok/user-videos"
        )
    if kind == "instagram":
        return "scrapecreators", (
            "instagram/user-reels" if isinstance(page.get("items"), list) else "instagram/post"
        )
    if kind == "reddit":
        return "scrapecreators", "reddit/post-comments"
    if kind == "blog":
        return "firecrawl", "firecrawl_scrape"
    return "places", "firecrawl-maps businesses/reviews"


def _reviews_fetched_at(page: Mapping[str, object]) -> str | None:
    response = page.get("reviews")
    observed = response.get("observed_at_ms") if isinstance(response, Mapping) else None
    if isinstance(observed, bool) or not isinstance(observed, int):
        return None
    return iso_from_epoch(observed / 1000)


def _item(kind: str, page: Mapping[str, object], row: DocumentRow) -> tuple[str, dict[str, object]]:
    """``(item id, item parameters)`` of one converted row. Never ``aweme_id`` or
    ``platform`` keys: those name a documents ``raw_meta``."""
    meta = row.raw_meta
    if kind == "tiktok":
        post = str(meta.get("aweme_id") or "")
        params: dict[str, object] = {"post_id": post, "handle": meta.get("handle")}
        if "aweme_detail" in page:
            params["url"] = row.url
        return post, params
    if kind == "instagram":
        code = str(meta.get("shortcode") or "")
        return code, {"shortcode": code, "handle": meta.get("handle")}
    if kind == "reddit":
        post = str(meta.get("post_id") or "")
        return post, {"post_id": post, "subreddit": meta.get("subreddit"), "url": row.url}
    if kind == "blog":
        # The canonical url (no query string or fragment): the raw page url may carry
        # tracking, token or email parameters (review round 3).
        return row.url, {"url": row.url}
    place = str(meta.get("place_id") or meta.get("feature_id") or row.url)
    params = {"place_id": meta.get("place_id"), "feature_id": meta.get("feature_id")}
    params["cafe_id"] = meta.get("cafe_id")
    return place, {k: v for k, v in params.items() if v is not None}


def _account(kind: str, row: DocumentRow) -> tuple[str | None, str | None]:
    """``documents.account_handle`` / ``account_url``: the creator, the subreddit (Reddit
    authors are scrubbed, so the subreddit is the account) or the blog host."""
    meta = row.raw_meta
    handle = meta.get("handle")
    if kind == "tiktok" and isinstance(handle, str) and handle:
        return handle, f"https://www.tiktok.com/@{handle}"
    if kind == "instagram" and isinstance(handle, str) and handle:
        return handle, f"https://www.instagram.com/{handle}/"
    sub = meta.get("subreddit")
    if kind == "reddit" and isinstance(sub, str) and sub:
        return f"r/{sub}", f"https://www.reddit.com/r/{sub}/"
    if kind == "blog" and row.source_name:
        return row.source_name, f"https://{row.source_name}/"
    return None, None


def _sections(kind: str, row: DocumentRow) -> tuple[str, ...]:
    if kind in ("tiktok", "instagram"):
        body = row.body
        has_transcript = body.startswith(_TRANSCRIPT_BLOCK) or f"\n\n{_TRANSCRIPT_BLOCK}" in body
        return SOCIAL_SECTIONS + (("transcript",) if has_transcript else ())
    return SECTIONS_BY_KIND[kind]


def _run_fetch(run: Mapping[str, object], default_endpoint: str) -> _Fetch:
    """A Monid run as a fetch: its endpoint, ``runId`` and completion time."""
    endpoint = _str(run.get("endpoint")) or default_endpoint
    when = _str(run.get("completedAt")) or _str(run.get("createdAt"))
    try:
        fetched = _opt_time(when, "fetched_at")
    except InputError:
        fetched = None
    return _Fetch(
        provider="monid",
        capability=endpoint,
        params={},
        external_request_id=_str(run.get("runId")),
        fetched_at=fetched,
        credits=None,
        factory_task_id=None,
        factory_run_id=None,
    )


def _monid_provenance(
    page: Mapping[str, object], rows: Sequence[DocumentRow]
) -> list[tuple[DocumentRow, list[RequestRecord]]]:
    """Task 182: one ``monid`` record per section's run (the video's search or video run
    for the caption, the transcript run, the comments run), each keyed by the video id.
    Task 200: the ``harvest`` block's factory ids are set on the records afterwards, so
    they stay out of ``request_key`` (a stored run is the same call under any factory
    run)."""
    block = page.get("harvest")
    block = {} if block is None else block
    if not isinstance(block, Mapping):
        raise InputError("harvest must be a JSON object")
    task = _opt_int(block.get("factory_task_id"), "factory_task_id")
    factory_run = _opt_int(block.get("factory_run_id"), "factory_run_id")
    bundle: MonidBundle = parse_bundle(page)
    out: list[tuple[DocumentRow, list[RequestRecord]]] = []
    for row in rows:
        vid = bundle.video_id
        video = bundle.video_run
        params: dict[str, object] = {"post_id": vid, "handle": row.raw_meta.get("handle")}
        query = _str(_opt_map(video.get("output")).get("query"))
        if query:
            params["query"] = query
        else:
            params["url"] = row.url
        own = _run_fetch(video, "/free/tiktok/search").record(vid, params, fingerprint(video))
        records = [own]
        mapping = {"caption": own.request_key}
        sections = (
            ("transcript", bundle.transcript_run, row.raw_meta.get("has_transcript") is True),
            ("comment", bundle.comments_run, bool(row.raw_meta.get("comments"))),
        )
        for section, run, present in sections:
            if run is None or not present:
                continue
            endpoint = "/free/tiktok/" + ("transcript" if section == "transcript" else "comments")
            record = _run_fetch(run, endpoint).record(vid, {"post_id": vid}, fingerprint(run))
            records.append(record)
            mapping[section] = record.request_key
        handle, url = _account("tiktok", row)
        new = replace(
            row,
            raw_meta={**row.raw_meta, "section_requests": mapping},
            harvest_request_key=own.request_key,
            account_handle=handle,
            account_url=url,
        )
        tagged = [replace(r, factory_task_id=task, factory_run_id=factory_run) for r in records]
        out.append((new, tagged))
    return out


def with_provenance(
    kind: str, page: Mapping[str, object], rows: Sequence[DocumentRow]
) -> list[tuple[DocumentRow, list[RequestRecord]]]:
    """Each row with its ``harvest_request_key``, account and ``raw_meta.section_requests``,
    plus the request records it needs (its own item request first, then a transcript
    fetch named in ``harvest.transcripts``). A Monid bundle (task 182) gets one record
    per section's run instead (``_monid_provenance``)."""
    if kind == "tiktok" and "monid" in page:
        return _monid_provenance(page, rows)
    raw_block = page.get("harvest")
    if raw_block is not None and not isinstance(raw_block, Mapping):
        raise InputError("harvest must be a JSON object")
    block: Mapping[str, object] = raw_block or {}
    provider, capability = _default_fetch(kind, page)
    request_id = _str(page.get("requestId")) or _str(_opt_map(page.get("metadata")).get("scrapeId"))
    fetched = _reviews_fetched_at(page) if kind == "reviews" else None
    fetch = _fetch(block, provider, capability, request_id, fetched)
    transcripts = block.get("transcripts")
    if transcripts is not None and not isinstance(transcripts, Mapping):
        raise InputError("harvest.transcripts must be a JSON object")
    digest = fingerprint(page)
    out: list[tuple[DocumentRow, list[RequestRecord]]] = []
    for row in rows:
        item_id, item_params = _item(kind, page, row)
        own = fetch.record(item_id, item_params, digest)
        records = [own]
        sections = _sections(kind, row)
        mapping = {s: own.request_key for s in sections}
        spec = (transcripts or {}).get(item_id)
        if spec is not None and "transcript" in sections:
            if not isinstance(spec, Mapping):
                raise InputError("harvest.transcripts entries must be JSON objects")
            id_key = "shortcode" if kind == "instagram" else "post_id"
            video = _fetch(spec, "scrapecreators", "tiktok/video", parent=fetch)
            extra = video.record(item_id, {id_key: item_id}, fingerprint(digest, dict(spec)))
            records.append(extra)
            mapping["transcript"] = extra.request_key
        handle, url = _account(kind, row)
        new = replace(
            row,
            raw_meta={**row.raw_meta, "section_requests": mapping},
            harvest_request_key=own.request_key,
            account_handle=handle,
            account_url=url,
        )
        out.append((new, records))
    return out


SEARCH_CAPABILITY = "reddit/search-posts"


def _is_reddit_search(page: Mapping[str, object]) -> bool:
    """Task 186: a ``reddit/search-posts`` response, by ``harvest.capability`` or shape."""
    if _opt_map(page.get("harvest")).get("capability") == SEARCH_CAPABILITY:
        return True
    return isinstance(page.get("posts"), list) and "post" not in page


def _search_record(page: Mapping[str, object]) -> RequestRecord:
    """The one record of a search call: its parameters only, never the post list (search
    results are not documents, and they carry usernames). The response goes into the
    fingerprint, so the key is the same for the same file."""
    block = page.get("harvest")
    if block is None:
        block = {}
    if not isinstance(block, Mapping):
        raise InputError("harvest must be a JSON object")
    fetch = _fetch(block, "scrapecreators", SEARCH_CAPABILITY, _str(page.get("requestId")))
    return fetch.record("search", {}, fingerprint(page))


CONVERTERS: dict[str, Callable[[Mapping[str, object], Creators, Names], list[DocumentRow]]] = {
    "reddit": _reddit,
    "tiktok": _tiktok,
    "instagram": _instagram,
    "blog": _blog,
    "reviews": _reviews,
}


@dataclass(frozen=True)
class ReadResult:
    """Rows from the raw directory, plus counts for ``stats.json``."""

    rows: list[DocumentRow]
    files: int
    duplicates: int
    skipped_profile_posts: int
    skipped_empty_threads: int = 0
    # Task 78: the harvest_requests records of each row, by url.
    requests: dict[str, list[RequestRecord]] = field(default_factory=dict)
    # Task 186: one record per Reddit search call; no document links them.
    searches: list[RequestRecord] = field(default_factory=list)


def read_rows(
    kind: str, raw_dir: Path, creators: Creators, cafe_names: Names = frozenset()
) -> ReadResult:
    """Rows from every file (later files win on a repeated url); ``cafe_names`` are
    known cafe names that are never scrubbed as usernames.

    Reddit posts on user profiles (``ProfilePostError``) and empty threads
    (``EmptyThreadError``) are skipped and counted.
    """
    convert = CONVERTERS[kind]
    files = sorted(p for p in raw_dir.iterdir() if p.suffix == ".json" and p.is_file())
    by_url: dict[str, DocumentRow] = {}
    requests: dict[str, list[RequestRecord]] = {}
    duplicates = skipped = empty = 0
    searches: list[RequestRecord] = []
    for path in files:
        page = _obj(_load_json(path), path.name)
        try:
            if kind == "reddit" and _is_reddit_search(page):
                searches.append(_search_record(page))
                continue
            rows_with_requests = with_provenance(kind, page, convert(page, creators, cafe_names))
        except ProfilePostError:
            skipped += 1
            continue
        except EmptyThreadError:
            empty += 1
            continue
        except (InputError, ValueError) as exc:
            raise InputError(f"{path.name}: {exc}") from exc
        for row, records in rows_with_requests:
            if row.url in by_url:
                duplicates += 1
                del by_url[row.url]
            by_url[row.url] = row
            requests[row.url] = records
    return ReadResult(
        list(by_url.values()), len(files), duplicates, skipped, empty, requests, searches
    )


def _unique_records(records: Iterable[RequestRecord]) -> list[RequestRecord]:
    """``records`` without repeats of a ``request_key`` (first kept), in order."""
    seen: dict[str, RequestRecord] = {}
    for record in records:
        seen.setdefault(record.request_key, record)
    return list(seen.values())


def _with_requests(
    rows: Sequence[DocumentRow],
    requests: Mapping[str, Sequence[RequestRecord]],
    sent: set[str],
    batch_size: int,
    guard_downgrades: bool,
) -> list[str]:
    """Documents statements, each led by the ``harvest_requests`` insert of the requests
    its rows link (task 78), so every numbered file inserts its requests before the
    documents that look them up, and no file names urls of another file. ``sent`` holds
    the keys already rendered, so a key shared by several rows is inserted once."""
    statements: list[str] = []
    for i in range(0, len(rows), batch_size):
        chunk = rows[i : i + batch_size]
        records = _unique_records(
            r for row in chunk for r in requests.get(row.url, []) if r.request_key not in sent
        )
        sent.update(r.request_key for r in records)
        documents = render_documents_sql(
            chunk, batch_size=batch_size, guard_downgrades=guard_downgrades
        )
        head = "".join(render_requests_sql(records))
        statements.append(head + "\n" + documents[0] if head else documents[0])
        statements.extend(documents[1:])
    return statements


def _fail(code: int, message: str) -> int:
    print(f"error: {message}", file=sys.stderr)
    return code


def main(argv: Sequence[str] | None = None) -> int:
    """Run the tool; returns the exit code."""
    args = _parser().parse_args(argv)
    if not args.raw.is_dir():
        return _fail(EXIT_USAGE, "--raw is not a directory")
    if args.creators is None and args.kind in NEEDS_CREATORS:
        return _fail(EXIT_USAGE, f"--creators is required for {args.kind}")
    if args.creators is not None and not args.creators.is_file():
        return _fail(EXIT_USAGE, "--creators is not a file")
    if args.cafes is None and args.kind in NEEDS_CAFES:
        return _fail(
            EXIT_USAGE,
            f"--cafes is required for {args.kind} (a JSON array of cafe names; "
            "select json_agg(name order by id) from cafes)",
        )
    if args.cafes is not None and not args.cafes.is_file():
        return _fail(EXIT_USAGE, "--cafes is not a file")
    if args.stored is not None and not args.stored.is_file():
        return _fail(EXIT_USAGE, "--stored is not a file")
    allow_path: Path | None = args.allow_downgrade_urls
    if allow_path is not None and not allow_path.is_file():
        return _fail(EXIT_USAGE, "--allow-downgrade-urls is not a file")
    if args.out.exists() and not args.out.is_dir():
        return _fail(EXIT_USAGE, "--out is not a directory")
    if args.batch_size < 1:
        return _fail(EXIT_USAGE, "--batch-size must be at least 1")

    try:
        creators = read_creators(_load_json(args.creators) if args.creators else None)
        cafes = read_cafe_names(_load_json(args.cafes) if args.cafes else None)
        result = read_rows(args.kind, args.raw, creators, cafes)
        stored = read_stored(_load_json(args.stored) if args.stored else None)
        listed = read_allowed_urls(_read_text(allow_path)) if allow_path else {}
        allowed = frozenset().union(*listed.values())
        allowed_unmatched = count_unmatched(listed, frozenset(r.url for r in result.rows))
        rows, skipped_empty_bodies = split_empty_bodies(result.rows)
        rows, refused_downgrades = split_downgrades(rows, stored, allowed)
        guarded = [r for r in rows if r.url not in allowed]
        unguarded = [r for r in rows if r.url in allowed]
        searches = _unique_records(result.searches)
        records = _unique_records(
            [*searches, *(r for row in rows for r in result.requests.get(row.url, []))]
        )
        sent = {r.request_key for r in searches}
        statements = render_requests_sql(searches)
        statements += _with_requests(guarded, result.requests, sent, args.batch_size, True)
        statements += _with_requests(unguarded, result.requests, sent, args.batch_size, False)
    except (InputError, ValueError) as exc:
        return _fail(EXIT_BAD_INPUT, str(exc))

    stats: dict[str, int] = {
        "allowed_downgrades": len(unguarded),
        "allowed_unmatched": allowed_unmatched,
        "body_chars": sum(len(r.body) for r in rows),
        "documents": len(rows),
        "duplicate_urls": result.duplicates,
        "harvest_requests": len(records),
        "raw_files": result.files,
        "refused_downgrades": refused_downgrades,
        "skipped_empty_bodies": skipped_empty_bodies,
        "skipped_empty_threads": result.skipped_empty_threads,
        "skipped_profile_posts": result.skipped_profile_posts,
        "statements": len(statements),
        "with_creator": sum(1 for r in rows if r.creator_id is not None),
    }

    args.out.mkdir(parents=True, exist_ok=True)
    for old in args.out.glob("[0-9][0-9][0-9][0-9].sql"):
        old.unlink()
    for i, statement in enumerate(statements, start=1):
        (args.out / f"{i:04d}.sql").write_text(statement, encoding="utf-8")
    (args.out / "harvest_requests.json").write_text(
        json.dumps([r.as_json() for r in records], indent=2, sort_keys=True, ensure_ascii=False)
        + "\n",
        encoding="utf-8",
    )
    (args.out / "stats.json").write_text(
        json.dumps(stats, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    summary = {"ok": True, "kind": args.kind, "files": len(statements), "stats": stats}
    print(json.dumps(summary, sort_keys=True))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
