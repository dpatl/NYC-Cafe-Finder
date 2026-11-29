"""Turn raw place pages plus a snapshot of the database into numbered SQL files.

Usage::

    python -m pipeline.places.prepare --source overture --places <dir> \\
        --existing <cafes.json> --linked <sources.json> --out <dir>

``--places`` is a directory of ``*.json`` pages, each an Alexandria
``places_in_bbox`` response with the records under ``"places"`` (a bare JSON array
of records is accepted too). Pages are read in file-name order. ``--out`` receives
``0001.sql``, ``0002.sql``, ... (one idempotent statement each, run in order) and
``stats.json``; earlier numbered ``.sql`` files there are removed first. One JSON
summary line goes to stdout. Exit codes: 0 ok, 1 invalid input content, 2 usage
error or missing input (nothing is written).

A record that cannot become valid SQL (NUL characters, NaN or infinity, lone
surrogates, anywhere in it including ``raw``) or lacks an id, name or coordinates is
skipped, not fatal: ``stats.json`` counts it in ``skipped_invalid`` and lists its
``source_id`` (when it has one) in ``skipped_invalid_ids``, sorted.

Loading procedure (the plan is only correct against the database it was prepared
from):

1. Export both snapshots (``--existing`` and ``--linked``, queries below) fresh,
   after the SQL from the previous run has been applied in full.
2. Pass all pages in one run: every page for the load goes in ``--places`` together,
   so duplicates and twins across pages are planned as one batch.
3. Apply the numbered files in order. Never prepare batches ahead of loading: a
   batch prepared before the previous one is applied works from a stale snapshot
   and can create duplicate cafes.

Keep raw pages and output in a scratch directory outside the repo (``scratch/``
and ``*.overture.json`` are git-ignored).

``--existing`` is the output of this query, saved as JSON::

    select coalesce(json_agg(json_build_object(
        'id', id, 'name', name, 'address', address, 'phone', phone,
        'website', website, 'latitude', latitude, 'longitude', longitude)
        order by id), '[]'::json)
    from cafes;

``--linked`` is the output of this query (JSON ``null`` means no rows)::

    select json_agg(json_build_object(
        'source', source, 'source_id', source_id, 'cafe_id', cafe_id)
        order by source, source_id)
    from cafe_sources
    where source = 'overture';

After loading, this audit query must return no rows (every unlinked
``cafe_sources`` row has a pending review)::

    select s.source, s.source_id
    from cafe_sources s
    where s.cafe_id is null
      and not exists (
        select 1 from cafe_match_reviews r
        where r.source = s.source and r.source_id = s.source_id
          and r.status = 'pending');
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.places.candidate import CafeCandidate
from pipeline.places.overture import from_overture
from pipeline.places.plan import SourceKey, build_plan
from pipeline.places.sql import float_literal, jsonb_literal, render_sql, text_literal

EXIT_OK = 0
EXIT_BAD_INPUT = 1
EXIT_USAGE = 2
SOURCES = ("overture",)
DESCRIPTION = "Turn raw place pages plus a database snapshot into numbered SQL files."


class InputError(Exception):
    """Input files exist but their content is not what the queries produce."""


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        self.print_usage(sys.stderr)
        print(f"error: {message}", file=sys.stderr)
        raise SystemExit(EXIT_USAGE)


def _parser() -> argparse.ArgumentParser:
    p = _Parser(prog="python -m pipeline.places.prepare", description=DESCRIPTION)
    p.add_argument("--source", required=True, choices=SOURCES)
    p.add_argument("--places", required=True, type=Path, help="directory of raw json pages")
    p.add_argument("--existing", required=True, type=Path, help="cafes.json")
    p.add_argument("--linked", required=True, type=Path, help="sources.json")
    p.add_argument("--out", required=True, type=Path, help="output directory")
    p.add_argument("--batch-size", type=int, default=200)
    return p


def _load_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as exc:
        raise InputError(f"{path.name}: {type(exc).__name__}") from exc


def _records(page: object, name: str) -> list[object]:
    if isinstance(page, Mapping):
        page = page.get("places")
    if not isinstance(page, list):
        raise InputError(f"{name}: expected a list of places")
    return page


def check_candidate(c: CafeCandidate) -> None:
    """Raise ValueError if any value of ``c`` (``raw`` included) cannot be rendered as SQL."""
    for text in (
        c.source,
        c.source_id,
        c.name,
        c.address,
        c.zipcode,
        c.borough,
        c.phone,
        c.website,
        c.primary_category,
        c.operating_status,
        c.brand,
        c.opening_hours,
        *c.alternate_categories,
        *c.category_hierarchy,
    ):
        text_literal(text)
    for number in (c.latitude, c.longitude, c.confidence):
        float_literal(number)
    jsonb_literal(c.raw)


def _record_id(record: object) -> str | None:
    value = record.get("id") if isinstance(record, Mapping) else None
    return value if isinstance(value, str) and value else None


def read_candidates(places_dir: Path) -> tuple[list[CafeCandidate], int, int, list[str]]:
    """Candidates from every page; also the page count, the invalid record count and the
    sorted ``source_id`` of every invalid record that has one."""
    candidates: list[CafeCandidate] = []
    pages = sorted(p for p in places_dir.iterdir() if p.suffix == ".json" and p.is_file())
    invalid = 0
    invalid_ids: list[str] = []
    for page in pages:
        for record in _records(_load_json(page), page.name):
            c = from_overture(record) if isinstance(record, Mapping) else None
            if c is not None:
                try:
                    check_candidate(c)
                except ValueError:
                    c = None
            if c is None:
                invalid += 1
                rid = _record_id(record)
                if rid is not None:
                    invalid_ids.append(rid)
            else:
                candidates.append(c)
    return candidates, len(pages), invalid, sorted(invalid_ids)


def _rows(data: object, name: str) -> list[Mapping[str, object]]:
    if data is None:
        return []
    if not isinstance(data, list) or not all(isinstance(r, Mapping) for r in data):
        raise InputError(f"{name}: expected a JSON array of objects or null")
    return list(data)


def _opt_str(row: Mapping[str, object], k: str) -> str | None:
    v = row.get(k)
    return v if isinstance(v, str) else None


def _opt_float(row: Mapping[str, object], k: str) -> float | None:
    v = row.get(k)
    if isinstance(v, bool) or not isinstance(v, int | float):
        return None
    return float(v)


def _int(value: object, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise InputError(f"{name}: expected an integer id")
    return value


def read_existing(data: object) -> list[ExistingCafe]:
    """``ExistingCafe`` rows from the ``cafes`` json_agg output."""
    out: list[ExistingCafe] = []
    for row in _rows(data, "existing"):
        name = _opt_str(row, "name")
        if name is None:
            raise InputError("existing: cafe without a name")
        out.append(
            ExistingCafe(
                id=_int(row.get("id"), "existing"),
                name=name,
                address=_opt_str(row, "address"),
                phone=_opt_str(row, "phone"),
                website=_opt_str(row, "website"),
                latitude=_opt_float(row, "latitude"),
                longitude=_opt_float(row, "longitude"),
            )
        )
    return out


def read_linked(data: object) -> dict[SourceKey, int | None]:
    """``(source, source_id) -> cafe_id`` from the ``cafe_sources`` json_agg output."""
    out: dict[SourceKey, int | None] = {}
    for row in _rows(data, "linked"):
        source, source_id = _opt_str(row, "source"), _opt_str(row, "source_id")
        if source is None or source_id is None:
            raise InputError("linked: row without source or source_id")
        cafe_id = row.get("cafe_id")
        out[(source, source_id)] = None if cafe_id is None else _int(cafe_id, "linked")
    return out


def _fail(code: int, message: str) -> int:
    print(f"error: {message}", file=sys.stderr)
    return code


def main(argv: Sequence[str] | None = None) -> int:
    """Run the tool; returns the exit code."""
    args = _parser().parse_args(argv)
    if not args.places.is_dir():
        return _fail(EXIT_USAGE, "--places is not a directory")
    for flag, path in (("--existing", args.existing), ("--linked", args.linked)):
        if not path.is_file():
            return _fail(EXIT_USAGE, f"{flag} is not a file")
    if args.out.exists() and not args.out.is_dir():
        return _fail(EXIT_USAGE, "--out is not a directory")
    if args.batch_size < 1:
        return _fail(EXIT_USAGE, "--batch-size must be at least 1")

    try:
        candidates, pages, invalid, invalid_ids = read_candidates(args.places)
        existing = read_existing(_load_json(args.existing))
        linked = read_linked(_load_json(args.linked))
        plan = build_plan(candidates, existing, linked)
        statements = render_sql(plan, batch_size=args.batch_size)
    except (InputError, ValueError) as exc:
        return _fail(EXIT_BAD_INPUT, str(exc))

    stats: dict[str, object] = {
        **plan.stats,
        "pages": pages,
        "skipped_invalid": invalid,
        "skipped_invalid_ids": invalid_ids,
        "statements": len(statements),
    }
    stats = dict(sorted(stats.items()))

    args.out.mkdir(parents=True, exist_ok=True)
    for old in args.out.glob("[0-9][0-9][0-9][0-9].sql"):
        old.unlink()
    files = []
    for i, statement in enumerate(statements, start=1):
        path = args.out / f"{i:04d}.sql"
        path.write_text(statement, encoding="utf-8")
        files.append(path.name)
    (args.out / "stats.json").write_text(
        json.dumps(stats, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    summary = {"ok": True, "source": args.source, "files": len(files), "stats": stats}
    print(json.dumps(summary, sort_keys=True))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
