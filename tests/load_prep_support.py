"""Shared fixtures and SQL-text helpers for the task 26 load-prep tests.

Not a test module (no ``test_`` prefix). Candidates sit on a meridian through
Abraço (81 E 7th St); offsets are far from every matcher threshold. The modules
under test (``pipeline.places.plan``, ``pipeline.places.sql``) are imported at call
time so a missing module fails each test with a clear ``ModuleNotFoundError``.
"""

from __future__ import annotations

import importlib
import re
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from pipeline.matching.cafe_match import ExistingCafe
from pipeline.places.candidate import CafeCandidate
from pipeline.places.nyc import borough_for

BASE_LAT = 40.7270
BASE_LON = -73.9862
M_PER_DEG_LAT = 111_195.0

# Hoboken, NJ: inside the NYC bounding box, but its ZIP is not an NYC ZIP.
HOBOKEN_LAT = 40.7440
HOBOKEN_LON = -74.0320


def plan_module() -> Any:
    return importlib.import_module("pipeline.places.plan")


def sql_module() -> Any:
    return importlib.import_module("pipeline.places.sql")


def build_plan(
    candidates: Sequence[CafeCandidate],
    existing: Sequence[ExistingCafe] = (),
    already_linked: Mapping[tuple[str, str], int | None] | None = None,
) -> Any:
    return plan_module().build_plan(list(candidates), list(existing), dict(already_linked or {}))


def render_sql(plan: Any, batch_size: int = 200) -> list[str]:
    result = sql_module().render_sql(plan, batch_size=batch_size)
    assert isinstance(result, list)
    assert all(isinstance(s, str) for s in result)
    return result


def north(meters: float) -> float:
    return BASE_LAT + meters / M_PER_DEG_LAT


def cand(
    source_id: str,
    name: str,
    *,
    north_m: float = 0.0,
    lat: float | None = None,
    lon: float = BASE_LON,
    zipcode: str | None = "10003",
    confidence: float | None = 0.9,
    category: str | None = "coffee_shop",
    alternates: tuple[str, ...] = (),
    hierarchy: tuple[str, ...] = (),
    status: str | None = "open",
    phone: str | None = None,
    website: str | None = None,
    address: str | None = None,
    opening_hours: str | None = None,
    raw: Mapping[str, object] | None = None,
    source: str = "overture",
) -> CafeCandidate:
    latitude = north(north_m) if lat is None else lat
    return CafeCandidate(
        source=source,
        source_id=source_id,
        name=name,
        address=address,
        zipcode=zipcode,
        borough=borough_for(zipcode, latitude, lon),
        phone=phone,
        website=website,
        latitude=latitude,
        longitude=lon,
        primary_category=category,
        alternate_categories=alternates,
        category_hierarchy=hierarchy,
        confidence=confidence,
        operating_status=status,
        brand=None,
        opening_hours=opening_hours,
        raw=dict(raw) if raw is not None else {"id": source_id, "name": name},
    )


def cafe(
    cafe_id: int,
    name: str,
    *,
    north_m: float = 0.0,
    phone: str | None = None,
    website: str | None = None,
    address: str | None = None,
) -> ExistingCafe:
    return ExistingCafe(
        id=cafe_id,
        name=name,
        address=address,
        phone=phone,
        website=website,
        latitude=north(north_m),
        longitude=BASE_LON,
    )


def key(row: Any) -> tuple[str, str]:
    return (row.source, row.source_id)


# --- SQL text helpers -----------------------------------------------------------------


def sql_literal_tokens(
    sql: str, *, standard_conforming_strings: bool = True
) -> list[tuple[bool, str]]:
    """Decode every single-quoted literal in ``sql`` as ``(is_e_string, value)``.

    Standard literals double a quote (``''``) and keep backslashes as-is; ``E'...'``
    literals also honour backslash escapes (``\\`` is one backslash, ``\'`` a quote).
    With ``standard_conforming_strings=False`` every literal honours backslash escapes,
    as Postgres does with that setting off, so comparing both modes shows whether the
    SQL depends on the setting. Fails on an unterminated literal. ``--`` comments
    outside literals are skipped. Dollar quoting and octal/hex/unicode escapes are not
    expected and are not handled.
    """
    out: list[tuple[bool, str]] = []
    i, n = 0, len(sql)
    simple = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f"}
    while i < n:
        ch = sql[i]
        if ch == "-" and sql.startswith("--", i):
            nl = sql.find("\n", i)
            i = n if nl < 0 else nl + 1
            continue
        if ch != "'":
            i += 1
            continue
        e_prefix = (
            i > 0
            and sql[i - 1] in "eE"
            and (i < 2 or not (sql[i - 2].isalnum() or sql[i - 2] == "_"))
        )
        escaped = e_prefix or not standard_conforming_strings
        i += 1
        buf: list[str] = []
        while True:
            assert i < n, "unterminated string literal in rendered SQL"
            c = sql[i]
            if escaped and c == "\\":
                assert i + 1 < n, "dangling backslash in E'' literal"
                nxt = sql[i + 1]
                buf.append(simple.get(nxt, nxt))
                i += 2
                continue
            if c == "'":
                if i + 1 < n and sql[i + 1] == "'":
                    buf.append("'")
                    i += 2
                    continue
                i += 1
                break
            buf.append(c)
            i += 1
        out.append((e_prefix, "".join(buf)))
    return out


def sql_literals(sql: str, *, standard_conforming_strings: bool = True) -> list[str]:
    """The decoded values of :func:`sql_literal_tokens`."""
    return [
        value
        for _, value in sql_literal_tokens(
            sql, standard_conforming_strings=standard_conforming_strings
        )
    ]


def all_literals(statements: Iterable[str]) -> list[str]:
    return [lit for s in statements for lit in sql_literals(s)]


def norm(sql: str) -> str:
    """Lowercase and collapse whitespace, for keyword checks."""
    return re.sub(r"\s+", " ", sql.lower())


_INSERT = re.compile(r"insert into (?:public\.)?([a-z_]+)")
_UPDATE = re.compile(r"update (?:public\.)?cafes\b")


def insert_segments(statement: str) -> list[tuple[str, str]]:
    """Split one statement at each ``insert into <table>``: ``[(table, text), ...]``.

    Each segment runs from its ``insert into`` to the next one (or the end of the
    statement), lowercased with whitespace collapsed.
    """
    text = norm(statement)
    matches = list(_INSERT.finditer(text))
    segments: list[tuple[str, str]] = []
    for idx, m in enumerate(matches):
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        segments.append((m.group(1), text[m.start() : end]))
    return segments


def update_cafes_segments(statements: Iterable[str]) -> list[str]:
    """Every ``update cafes ...`` clause, up to the next ``;``, insert or update."""
    out: list[str] = []
    for s in statements:
        text = norm(s)
        for m in _UPDATE.finditer(text):
            rest = text[m.start() :]
            cut = len(rest)
            for stop in (";", "insert into", "update "):
                pos = rest.find(stop, 1 if stop == "update " else 0)
                if pos > 0:
                    cut = min(cut, pos)
            out.append(rest[:cut])
    return out


def quoted(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"
