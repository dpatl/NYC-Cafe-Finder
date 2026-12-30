"""Compare the ``places_build_*`` shadow tables with the live tables (task 474). Read-only.

``compare`` is pure: rows in, report out. ``read_tables`` only selects. The report is
``{build_id, counts, unnamed_cafes, differences}`` with one group of ``differences`` per
(kind, cause); rows that differ for the same reason share a cause.

A cafe that the build's sources link to, but with no name in any of them, is left out of
``places_build_cafes`` by ``places_build``: it is listed in ``unnamed_cafes`` and none of its
rows is a difference. Field sources are only checked where the build emits the same
(cafe, field, source), because publishing never deletes one.

What only the build has is ``extra_cafe``, ``extra_link`` (a key the build links and live
links to no cafe) and ``extra_review``.
"""

from __future__ import annotations

import unicodedata
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

PAGE_SIZE = 1000

# The columns of places_build_cafes besides build_id and id: what the build owns on cafes.
OWNED = (
    "camis",
    "name",
    "address",
    "borough",
    "zipcode",
    "phone",
    "website",
    "latitude",
    "longitude",
    "opening_hours",
    "source",
    "last_inspection_date",
    "neighborhood_code",
)

# table -> (columns to select, the unique key to page in the order of)
LIVE_TABLES: dict[str, tuple[str, tuple[str, ...]]] = {
    "cafes": (",".join(("id", *OWNED)), ("id",)),
    "cafe_sources": ("cafe_id,source,source_id", ("id",)),
    "cafe_field_sources": ("cafe_id,field,source,harvest_request_id", ("id",)),
    "cafe_match_reviews": ("source,source_id,candidate_cafe_id,status", ("id",)),
    "cafe_mentions": ("id,cafe_id", ("id",)),
}
SHADOW_TABLES: dict[str, tuple[str, tuple[str, ...]]] = {
    "places_build_cafes": (",".join(("build_id", "id", *OWNED)), ("id", "build_id")),
    "places_build_sources": ("cafe_id,source,source_id,name", ("source", "source_id")),
    "places_build_field_sources": (
        "cafe_id,field,source,harvest_request_id",
        ("cafe_id", "field", "source"),
    ),
    "places_build_reviews": (
        "source,source_id,candidate_cafe_id,status",
        ("source", "source_id", "candidate_cafe_id"),
    ),
}

Row = Mapping[str, Any]
Tables = Mapping[str, Sequence[Row]]


class CompareError(Exception):
    """The comparison cannot run; the message holds no row data and no response text."""


def _read(
    client: Any, table: str, columns: str, key: tuple[str, ...], build_id: str | None
) -> list[Row]:
    """Every row of ``table`` (of one build), read until a page comes back empty."""
    rows: list[Row] = []
    try:
        while True:
            query = client.table(table).select(columns)
            if build_id is not None:
                query = query.eq("build_id", build_id)
            for column in key:
                query = query.order(column)
            page = query.range(len(rows), len(rows) + PAGE_SIZE - 1).execute().data
            if not page:
                return rows
            rows.extend(page)
    except Exception as exc:  # reported by type only
        raise CompareError(f"reading {table} failed: {type(exc).__name__}") from None


def _build_id(build_cafes: Sequence[Row]) -> str:
    found = {str(row["build_id"]) for row in build_cafes}
    if len(found) != 1:
        what = "no build" if not found else f"{len(found)} builds, not one build,"
        raise CompareError(f"{what} to compare in places_build_cafes; run places_build")
    return found.pop()


def read_tables(client: Any) -> tuple[str, dict[str, list[Row]]]:
    """The build id and the rows of the live and shadow tables. Only selects."""
    columns, key = SHADOW_TABLES["places_build_cafes"]
    tables = {"places_build_cafes": _read(client, "places_build_cafes", columns, key, None)}
    build_id = _build_id(tables["places_build_cafes"])
    for table, (columns, key) in SHADOW_TABLES.items():
        if table != "places_build_cafes":
            tables[table] = _read(client, table, columns, key, build_id)
    for table, (columns, key) in LIVE_TABLES.items():
        tables[table] = _read(client, table, columns, key, None)
    return build_id, tables


# --- causes ----------------------------------------------------------------------------


def _spaces(text: str) -> str:
    return " ".join(text.split())


def _value_cause(field: str, live: object, build: object) -> str:
    """Why two unequal values of ``field`` differ, as far as the two values tell."""
    if live is None:
        return f"{field}: a value only in the build"
    if build is None:
        return f"{field}: a value only live"
    if isinstance(live, str) and isinstance(build, str):
        if _spaces(live) == _spaces(build):
            return f"{field}: differs in spacing only"
        if unicodedata.normalize("NFC", live) == unicodedata.normalize("NFC", build):
            return f"{field}: the same text in another Unicode form"
        if live.casefold() == build.casefold():
            return f"{field}: differs in letter case only"
    return f"{field}: another value"


def _request_cause(live: object, build: object) -> str:
    if build is None:
        return "the build has no harvest request"
    if live is None:
        return "live has no harvest request"
    return "the build's record carries another harvest request"


# --- compare ---------------------------------------------------------------------------


def _source_key(row: Row) -> tuple[str, str]:
    return (row["source"], row["source_id"])


def _review_key(row: Row) -> tuple[str, str, int | None]:
    return (row["source"], row["source_id"], row["candidate_cafe_id"])


def _null_first(value: int | None) -> tuple[bool, int]:
    return (value is not None, value or 0)


def _unnamed(missing: Iterable[int], build_sources: Iterable[Row]) -> set[int]:
    """The ``missing`` cafes that have source rows in the build, none of them named."""
    named: dict[int, bool] = {}
    for row in build_sources:
        if row["cafe_id"] is not None:
            named[row["cafe_id"]] = named.get(row["cafe_id"], False) or bool(row["name"])
    return {cafe_id for cafe_id in missing if named.get(cafe_id) is False}


class _Differences:
    def __init__(self) -> None:
        self.groups: dict[tuple[str, str], list[dict[str, Any]]] = {}

    def add(self, kind: str, cause: str, **item: Any) -> None:
        self.groups.setdefault((kind, cause), []).append(item)

    def listed(self) -> list[dict[str, Any]]:
        out = []
        for (kind, cause), items in sorted(self.groups.items()):
            group: dict[str, Any] = {
                "kind": kind,
                "cause": cause,
                "count": len(items),
                "items": items,
            }
            if kind == "field_source_request":
                group["by_source"] = dict(sorted(Counter(i["source"] for i in items).items()))
            out.append(group)
        return out


def compare(build_id: str, tables: Tables) -> dict[str, Any]:
    """The report on the build in ``tables`` against the live rows in ``tables``."""
    found = _Differences()
    live_cafes = {row["id"]: row for row in tables["cafes"]}
    built = {row["id"]: row for row in tables["places_build_cafes"]}
    build_sources = tables["places_build_sources"]
    unnamed = _unnamed(set(live_cafes) - set(built), build_sources)

    extra_cafes = sorted(set(built) - set(live_cafes))
    for cafe_id in extra_cafes:
        found.add("extra_cafe", "live has no such cafe", cafe_id=cafe_id)

    for cafe_id, live in sorted(live_cafes.items()):
        if cafe_id not in built:
            if cafe_id not in unnamed:
                found.add("missing_cafe", "the build has no such cafe", cafe_id=cafe_id)
            continue
        for name in OWNED:
            old, new = live[name], built[cafe_id][name]
            if old != new:
                cause = _value_cause(name, old, new)
                found.add("value", cause, cafe_id=cafe_id, field=name, live=old, build=new)

    links = {
        _source_key(r): r["cafe_id"] for r in tables["cafe_sources"] if r["cafe_id"] is not None
    }
    build_links = {_source_key(r): r["cafe_id"] for r in build_sources}
    same_links = 0
    for key, cafe_id in sorted(links.items()):
        new = build_links.get(key)
        if new == cafe_id:
            same_links += 1
            continue
        if key not in build_links:
            cause = "the build has no row for the key"
        elif new is None:
            cause = "the build holds the key for review"
        else:
            cause = "the build links the key to another cafe"
        found.add("relinked_key", cause, source=key[0], source_id=key[1], live=cafe_id, build=new)

    extra_links = sorted(
        (key, cafe_id)
        for key, cafe_id in build_links.items()
        if cafe_id is not None and key not in links
    )
    for key, cafe_id in extra_links:
        cause = "live links the key to no cafe"
        found.add("extra_link", cause, source=key[0], source_id=key[1], live=None, build=cafe_id)

    statuses = {_review_key(r): r["status"] for r in tables["places_build_reviews"]}
    same_reviews = 0
    for row in sorted(
        tables["cafe_match_reviews"],
        key=lambda r: (*_source_key(r), _null_first(r["candidate_cafe_id"])),
    ):
        key3 = _review_key(row)
        item = {"source": key3[0], "source_id": key3[1], "candidate_cafe_id": key3[2]}
        if key3 not in statuses:
            found.add("missing_review", "the build has no such review", **item)
        elif statuses[key3] != row["status"]:
            status = statuses[key3]
            cause = f"live status {row['status']}, build status {status}"
            found.add("changed_review", cause, **item, live=row["status"], build=status)
        else:
            same_reviews += 1

    live_reviews = {_review_key(r) for r in tables["cafe_match_reviews"]}
    extra_reviews = sorted(
        set(statuses) - live_reviews, key=lambda k: (k[0], k[1], _null_first(k[2]))
    )
    for source, source_id, candidate in extra_reviews:
        cause = "live has no such review"
        item = {"source": source, "source_id": source_id, "candidate_cafe_id": candidate}
        found.add("extra_review", cause, **item)

    requests = {
        (r["cafe_id"], r["field"], r["source"]): r["harvest_request_id"]
        for r in tables["places_build_field_sources"]
    }
    for row in sorted(
        tables["cafe_field_sources"], key=lambda r: (r["cafe_id"], r["field"], r["source"])
    ):
        key3 = (row["cafe_id"], row["field"], row["source"])
        old = row["harvest_request_id"]
        if key3 in requests and requests[key3] != old:
            new = requests[key3]
            found.add(
                "field_source_request",
                _request_cause(old, new),
                cafe_id=row["cafe_id"],
                field=row["field"],
                source=row["source"],
                live=old,
                build=new,
            )

    mentions = [r for r in tables["cafe_mentions"] if r["cafe_id"] is not None]
    for row in sorted(mentions, key=lambda r: r["id"]):
        if row["cafe_id"] not in built and row["cafe_id"] not in unnamed:
            cause = "the build has no such cafe"
            found.add("missing_mention_cafe", cause, mention_id=row["id"], cafe_id=row["cafe_id"])

    return {
        "build_id": build_id,
        "counts": {
            "cafes": len(live_cafes),
            "cafes_present": sum(cafe_id in built for cafe_id in live_cafes),
            "linked_keys": len(links),
            "linked_keys_same": same_links,
            "reviews": len(tables["cafe_match_reviews"]),
            "reviews_same": same_reviews,
            "linked_mentions": len(mentions),
            "linked_mentions_present": sum(r["cafe_id"] in built for r in mentions),
            "build_cafes": len(built),
            "build_reviews": len(statuses),
            "extra_cafes": len(extra_cafes),
            "extra_links": len(extra_links),
            "extra_reviews": len(extra_reviews),
        },
        "unnamed_cafes": sorted(unnamed),
        "differences": found.listed(),
    }


def render_text(report: Mapping[str, Any], limit: int = 20) -> str:
    """The report as text, with at most ``limit`` items shown per group."""
    lines = [f"build {report['build_id']}"]
    lines += [f"{name}: {value}" for name, value in report["counts"].items()]
    unnamed = report["unnamed_cafes"]
    if unnamed:
        lines.append(f"unnamed cafes ({len(unnamed)}): {', '.join(map(str, unnamed))}")
    if not report["differences"]:
        lines.append("no differences")
    for group in report["differences"]:
        lines.append(f"{group['kind']}: {group['cause']} ({group['count']})")
        lines += [
            "  " + " ".join(f"{name}={value!r}" for name, value in item.items())
            for item in group["items"][:limit]
        ]
        if group["count"] > limit:
            lines.append(f"  ... and {group['count'] - limit} more (see --json)")
    return "\n".join(lines)
