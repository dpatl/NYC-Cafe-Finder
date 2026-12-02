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
  post.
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
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from pipeline.harvest.blog import from_blog
from pipeline.harvest.document import DocumentRow, canonical_url
from pipeline.harvest.instagram import from_instagram
from pipeline.harvest.reddit import EmptyThreadError, ProfilePostError, from_reddit_response
from pipeline.harvest.reviews import from_reviews
from pipeline.harvest.sql import render_documents_sql, should_replace, split_empty_bodies
from pipeline.harvest.tiktok import from_tiktok, normalize_handle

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
    duplicates = skipped = empty = 0
    for path in files:
        page = _obj(_load_json(path), path.name)
        try:
            rows = convert(page, creators, cafe_names)
        except ProfilePostError:
            skipped += 1
            continue
        except EmptyThreadError:
            empty += 1
            continue
        except (InputError, ValueError) as exc:
            raise InputError(f"{path.name}: {exc}") from exc
        for row in rows:
            if row.url in by_url:
                duplicates += 1
                del by_url[row.url]
            by_url[row.url] = row
    return ReadResult(list(by_url.values()), len(files), duplicates, skipped, empty)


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
        statements = render_documents_sql(guarded, batch_size=args.batch_size)
        statements += render_documents_sql(
            unguarded, batch_size=args.batch_size, guard_downgrades=False
        )
    except (InputError, ValueError) as exc:
        return _fail(EXIT_BAD_INPUT, str(exc))

    stats: dict[str, int] = {
        "allowed_downgrades": len(unguarded),
        "allowed_unmatched": allowed_unmatched,
        "body_chars": sum(len(r.body) for r in rows),
        "documents": len(rows),
        "duplicate_urls": result.duplicates,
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
    (args.out / "stats.json").write_text(
        json.dumps(stats, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    summary = {"ok": True, "kind": args.kind, "files": len(statements), "stats": stats}
    print(json.dumps(summary, sort_keys=True))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
