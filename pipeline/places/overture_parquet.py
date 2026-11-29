"""Read Overture places from the public GeoParquet release with DuckDB.

The release is a step setting, not discovered by scraping: the environment variable
``OVERTURE_RELEASE`` names it (for example ``2026-11-18.0``) and, when it is unset or
blank, the pinned ``DEFAULT_RELEASE`` = ``2026-11-18.0`` is used. Bump the pin when a
newer release has been checked; Overture keeps only recent releases in the bucket.

``release_url`` gives the anonymous S3 glob of a release's places files.
``query_places`` reads any parquet glob (S3 or local) through a DuckDB connection,
keeps rows whose ``bbox`` struct lies inside the given box and whose category
passes the policy, and yields plain JSON-safe records that ``from_overture`` maps:
``latitude``/``longitude`` are the centre of ``bbox`` (Overture places are points,
so it is the point itself) and ``geometry`` is never selected, so no spatial
extension is needed. Both schemas are handled: ``categories`` (before September
2026) and ``basic_category`` + ``taxonomy`` (from September 2026).

Reading S3 needs DuckDB's ``httpfs`` extension: call ``enable_s3`` on the connection
first (the step does this only for ``s3://`` globs). It runs ``INSTALL httpfs``,
which downloads the extension, so tests never call it.
"""

from __future__ import annotations

import math
import os
from collections.abc import Iterator, Mapping
from typing import Any

import duckdb

from pipeline.places.nyc import BBox
from pipeline.places.policy import CAFE_CATEGORIES, COFFEE_ALTERNATES, SECONDARY_CATEGORIES

DEFAULT_RELEASE = "2026-11-18.0"
RELEASE_VAR = "OVERTURE_RELEASE"
S3_BUCKET = "overturemaps-us-west-2"
S3_REGION = "us-west-2"
FETCH_SIZE = 2000

# Columns every record carries (``from_overture`` reads these).
_BASE_SELECT = (
    "id",
    'struct_pack("primary" := names."primary") as names',
    "confidence",
    "websites",
    "phones",
    "brand",
    "addresses",
    "operating_status",
    "(bbox.ymin + bbox.ymax) / 2.0 as latitude",
    "(bbox.xmin + bbox.xmax) / 2.0 as longitude",
)


def release_from_env(env: Mapping[str, str] | None = None) -> str:
    """``OVERTURE_RELEASE`` from ``env`` (default ``os.environ``), else ``DEFAULT_RELEASE``."""
    source = os.environ if env is None else env
    value = source.get(RELEASE_VAR, "").strip()
    return value or DEFAULT_RELEASE


def release_url(release: str) -> str:
    """The S3 glob of the places files in ``release``."""
    return f"s3://{S3_BUCKET}/release/{release}/theme=places/type=place/*"


def enable_s3(con: duckdb.DuckDBPyConnection) -> None:
    """Prepare ``con`` for anonymous reads of the public Overture bucket (downloads httpfs).

    The bucket is public, so requests go unsigned: an explicit secret with empty keys,
    scoped to the bucket, overrides any ``AWS_*`` credentials in the environment
    (DuckDB would otherwise sign with them, and S3 refuses unknown keys with 403).
    """
    con.execute("INSTALL httpfs")
    con.execute("LOAD httpfs")
    con.execute(f"SET s3_region = '{S3_REGION}'")
    con.execute(
        "CREATE OR REPLACE SECRET overture_public (TYPE s3, PROVIDER config,"
        f" KEY_ID '', SECRET '', REGION '{S3_REGION}', SCOPE 's3://{S3_BUCKET}')"
    )


def _quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _list(values: frozenset[str]) -> str:
    return "[" + ", ".join(_quote(v) for v in sorted(values)) + "]"


def _columns(con: duckdb.DuckDBPyConnection, source: str) -> set[str]:
    rows = con.execute(f"describe select * from {source}").fetchall()
    return {str(r[0]) for r in rows}


def _category_sql(columns: set[str]) -> tuple[list[str], str]:
    """Category columns to select and the policy filter, for the schema in ``columns``."""
    main = _list(CAFE_CATEGORIES | SECONDARY_CATEGORIES)
    coffee = _list(COFFEE_ALTERNATES)
    select: list[str] = []
    conditions: list[str] = []
    if "categories" in columns:
        select.append("categories")
        conditions += [
            f'list_contains({main}, categories."primary")',
            f"list_has_any(coalesce(categories.alternate, []), {coffee})",
        ]
    if "taxonomy" in columns:
        select.append("taxonomy")
        conditions += [
            f'list_contains({main}, taxonomy."primary")',
            f"list_has_any(coalesce(taxonomy.alternates, []), {coffee})",
            f"list_has_any(coalesce(taxonomy.hierarchy, []), {coffee})",
        ]
    if "basic_category" in columns:
        select.append("basic_category")
        conditions.append(f"list_contains({main}, basic_category)")
    if not conditions:
        raise ValueError("source has no categories, taxonomy or basic_category column")
    return select, "(" + " or ".join(f"coalesce({c}, false)" for c in conditions) + ")"


def query_places(
    con: duckdb.DuckDBPyConnection, source_glob: str, bbox: BBox
) -> Iterator[dict[str, Any]]:
    """Yield the cafe-like places in ``bbox`` from the parquet files at ``source_glob``."""
    source = f"read_parquet({_quote(source_glob)}, hive_partitioning = false)"
    category_select, category_filter = _category_sql(_columns(con, source))
    select = ", ".join((*_BASE_SELECT, *category_select))
    sql = (
        f"select {select} from {source}"
        " where bbox.xmin >= ? and bbox.xmax <= ? and bbox.ymin >= ? and bbox.ymax <= ?"
        f" and {category_filter} order by id"
    )
    params = [bbox.min_lon, bbox.max_lon, bbox.min_lat, bbox.max_lat]
    return _rows(con.execute(sql, params))


def _rows(cursor: duckdb.DuckDBPyConnection) -> Iterator[dict[str, Any]]:
    names = [str(d[0]) for d in cursor.description or ()]
    while True:
        batch = cursor.fetchmany(FETCH_SIZE)
        if not batch:
            return
        for row in batch:
            yield {k: _plain(v) for k, v in zip(names, row, strict=True)}


def _plain(value: object) -> Any:
    """``value`` with tuples as lists, nested values made plain and NaN/inf as None."""
    if isinstance(value, Mapping):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_plain(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


__all__ = [
    "DEFAULT_RELEASE",
    "RELEASE_VAR",
    "enable_s3",
    "query_places",
    "release_from_env",
    "release_url",
]
