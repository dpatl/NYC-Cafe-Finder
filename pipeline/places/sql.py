"""Render a ``LoadPlan`` as idempotent SQL statements (pure; no database access).

Each returned string is one statement, safe to run on its own (each is its own
transaction under ``execute_sql``) and safe to re-run. Statements come in the order
the foreign keys need:

1. ``cafe_sources`` upserts: ``on conflict (source, source_id) do update`` refreshes
   name, confidence and raw, keeps an existing link (``coalesce``), sets
   ``updated_at = now()``.
2. New cafes: one data-modifying CTE per cafe inserts the ``cafes`` row only
   ``where not exists`` a ``cafe_sources`` row for any of its source keys, then links
   every key (``on conflict (source, source_id) do nothing``). Re-running never makes
   a second cafe.
3. ``cafes`` fills: ``website``/``opening_hours`` via ``coalesce`` and only where
   null, ``updated_at = now()``. ``phone`` is never written.
4. Pending reviews: ``on conflict (source, source_id, candidate_cafe_id) do nothing``
   (the unique is nulls-not-distinct), after the ``cafe_sources`` rows they reference.

Values are rendered as literals: text in standard single quotes with quotes doubled,
or, when it contains a backslash, as an ``E'...'`` string with backslashes and quotes
doubled, so the SQL means the same whatever ``standard_conforming_strings`` is set to;
jsonb as ``'...'::jsonb`` (or ``E'...'::jsonb``). NaN, infinity, NUL characters and
lone surrogates raise ``ValueError``. A statement holds at most ``batch_size`` rows
and stays under ``MAX_STATEMENT_BYTES``.
"""

from __future__ import annotations

import json
import math
from collections.abc import Callable, Mapping, Sequence

from pipeline.places.plan import CafeUpdate, LoadPlan, NewCafe, Review, SourceRow

# Hard limit is 1.5 MB per statement; stay well below it.
MAX_STATEMENT_BYTES = 1_000_000


def _check_text(value: str, what: str) -> None:
    """Reject what Postgres text cannot hold: NUL characters and lone surrogates."""
    if "\x00" in value:
        raise ValueError(f"NUL character in {what}")
    if any("\ud800" <= ch <= "\udfff" for ch in value):
        raise ValueError(f"lone surrogate in {what}")


def text_literal(value: str | None) -> str:
    """``value`` as an SQL string literal, or ``null``.

    A value with a backslash becomes ``E'...'`` with backslashes and quotes doubled;
    any other value is a standard literal with quotes doubled. Both decode the same
    with ``standard_conforming_strings`` on or off.
    """
    if value is None:
        return "null"
    _check_text(value, "text value")
    quoted = value.replace("'", "''")
    if "\\" in value:
        return "E'" + quoted.replace("\\", "\\\\") + "'"
    return "'" + quoted + "'"


def float_literal(value: float | None) -> str:
    """A finite float as a numeric literal, or ``null``; NaN and infinity raise."""
    if value is None:
        return "null"
    if isinstance(value, bool) or not math.isfinite(value):
        raise ValueError(f"non-finite number {value!r}")
    return repr(float(value))


def int_literal(value: int | None) -> str:
    """An integer literal, or ``null``."""
    if value is None:
        return "null"
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"not an integer: {value!r}")
    return str(value)


def _check_json(value: object) -> None:
    """Reject what jsonb cannot hold: NUL, lone surrogates, non-finite numbers, odd types."""
    if isinstance(value, str):
        _check_text(value, "json value")
    elif isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("non-finite number in json value")
    elif isinstance(value, Mapping):
        for k, v in value.items():
            if not isinstance(k, str):
                raise ValueError("non-string json key")
            _check_json(k)
            _check_json(v)
    elif isinstance(value, list | tuple):
        for v in value:
            _check_json(v)
    elif value is not None and not isinstance(value, bool | int):
        raise ValueError(f"value of type {type(value).__name__} is not json")


def jsonb_literal(value: Mapping[str, object] | Sequence[object]) -> str:
    """``value`` (an object or array) as ``'...'::jsonb`` with sorted keys, so output is
    byte-identical."""
    _check_json(value)
    text = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return text_literal(text) + "::jsonb"


def _source_values(row: SourceRow, cafe_id: str) -> str:
    return (
        f"({text_literal(row.source)}, {text_literal(row.source_id)}, {cafe_id}, "
        f"{text_literal(row.name)}, {float_literal(row.confidence)}::real, "
        f"{jsonb_literal(row.raw)})"
    )


def _sources_statement(rows: Sequence[str]) -> str:
    return (
        "insert into cafe_sources (source, source_id, cafe_id, name, confidence, raw)\nvalues\n"
        + ",\n".join(rows)
        + "\non conflict (source, source_id) do update set"
        " cafe_id = coalesce(cafe_sources.cafe_id, excluded.cafe_id),"
        " name = excluded.name, confidence = excluded.confidence,"
        " raw = excluded.raw, updated_at = now();\n"
    )


def _new_cafe_ctes(n: int, cafe: NewCafe) -> str:
    keys = ", ".join(
        f"({text_literal(s.source)}, {text_literal(s.source_id)})" for s in cafe.sources
    )
    values = ",\n    ".join(_source_values(s, "null::bigint") for s in cafe.sources)
    return (
        f"c{n} as (\n"
        "  insert into cafes (source, camis, name, address, borough, zipcode, phone,"
        " website, latitude, longitude, opening_hours)\n"
        f"  select {text_literal(cafe.source)}, null, {text_literal(cafe.name)},"
        f" {text_literal(cafe.address)}, {text_literal(cafe.borough)},"
        f" {text_literal(cafe.zipcode)}, {text_literal(cafe.phone)},"
        f" {text_literal(cafe.website)}, {float_literal(cafe.latitude)},"
        f" {float_literal(cafe.longitude)}, {text_literal(cafe.opening_hours)}\n"
        "  where not exists (select 1 from cafe_sources s"
        f" where (s.source, s.source_id) in ({keys}))\n"
        "  returning id\n"
        f"), s{n} as (\n"
        "  insert into cafe_sources (cafe_id, source, source_id, name, confidence, raw)\n"
        f"  select c{n}.id, v.source, v.source_id, v.name, v.confidence, v.raw from c{n}\n"
        "  cross join (values\n"
        f"    {values}\n"
        "  ) as v(source, source_id, cafe_id, name, confidence, raw)\n"
        "  on conflict (source, source_id) do nothing\n"
        "  returning cafe_id\n"
        ")"
    )


def _new_cafes_statement(parts: Sequence[str]) -> str:
    count = len(parts)
    ctes = ",\n".join(part for part in parts)
    union = " union all ".join(f"select id from c{i}" for i in range(count))
    return f"with {ctes}\nselect count(*) as new_cafes from ({union}) as created;\n"


def _update_values(update: CafeUpdate) -> str:
    return (
        f"({int_literal(update.cafe_id)}::bigint,"
        f" {text_literal(update.values.get('website'))}::text,"
        f" {text_literal(update.values.get('opening_hours'))}::text)"
    )


def _updates_statement(rows: Sequence[str]) -> str:
    return (
        "update cafes as c set"
        " website = coalesce(c.website, v.website),"
        " opening_hours = coalesce(c.opening_hours, v.opening_hours),"
        " updated_at = now()\nfrom (values\n"
        + ",\n".join(rows)
        + "\n) as v(id, website, opening_hours)\n"
        "where c.id = v.id and ((c.website is null and v.website is not null)"
        " or (c.opening_hours is null and v.opening_hours is not null));\n"
    )


def _review_values(review: Review) -> str:
    return (
        f"({text_literal(review.source)}, {text_literal(review.source_id)},"
        f" {int_literal(review.candidate_cafe_id)}::bigint,"
        f" {float_literal(review.score)}::real, {jsonb_literal(review.reasons)}, 'pending')"
    )


def _reviews_statement(rows: Sequence[str]) -> str:
    return (
        "insert into cafe_match_reviews"
        " (source, source_id, candidate_cafe_id, score, reasons, status)\nvalues\n"
        + ",\n".join(rows)
        + "\non conflict (source, source_id, candidate_cafe_id) do nothing;\n"
    )


def _pack(parts: Sequence[str], batch_size: int, wrap: Callable[[Sequence[str]], str]) -> list[str]:
    """Group rendered parts into statements of at most ``batch_size`` parts and bytes."""
    statements: list[str] = []
    batch: list[str] = []
    size = 0
    overhead = len(wrap(["x"]).encode("utf-8"))
    for part in parts:
        n = len(part.encode("utf-8")) + 2
        if n + overhead >= MAX_STATEMENT_BYTES:
            raise ValueError("one row is too large for a single statement")
        if batch and (len(batch) >= batch_size or size + n + overhead >= MAX_STATEMENT_BYTES):
            statements.append(wrap(batch))
            batch, size = [], 0
        batch.append(part)
        size += n
    if batch:
        statements.append(wrap(batch))
    return statements


def _pack_new_cafes(cafes: Sequence[NewCafe], batch_size: int) -> list[str]:
    """Like ``_pack``, but CTE names are numbered within each statement."""
    statements: list[str] = []
    batch: list[NewCafe] = []
    size = 0
    for cafe in cafes:
        n = len(_new_cafe_ctes(0, cafe).encode("utf-8")) + 64
        if n >= MAX_STATEMENT_BYTES:
            raise ValueError("one new cafe is too large for a single statement")
        if batch and (len(batch) >= batch_size or size + n >= MAX_STATEMENT_BYTES):
            statements.append(_render_new(batch))
            batch, size = [], 0
        batch.append(cafe)
        size += n
    if batch:
        statements.append(_render_new(batch))
    return statements


def _render_new(batch: Sequence[NewCafe]) -> str:
    return _new_cafes_statement([_new_cafe_ctes(i, c) for i, c in enumerate(batch)])


def render_sql(plan: LoadPlan, batch_size: int = 200) -> list[str]:
    """Return the plan as a list of idempotent statements, in foreign-key order."""
    if batch_size < 1:
        raise ValueError("batch_size must be at least 1")
    sources = [_source_values(r, f"{int_literal(r.cafe_id)}::bigint") for r in plan.source_rows]
    updates = [_update_values(u) for u in plan.cafe_updates]
    reviews = [_review_values(r) for r in plan.reviews]
    return [
        *_pack(sources, batch_size, _sources_statement),
        *_pack_new_cafes(plan.new_cafes, batch_size),
        *_pack(updates, batch_size, _updates_statement),
        *_pack(reviews, batch_size, _reviews_statement),
    ]
