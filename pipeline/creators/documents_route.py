"""The documents-author route: observations from an exported JSON of ``documents`` rows."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import UTC, datetime
from typing import Any

from pipeline.creators.candidates import PLATFORMS, Observation, normalize_handle
from pipeline.creators.score import text_has_nyc_signal

SOURCE = "documents"


def parse_posted_at(value: object) -> datetime | None:
    """An ISO timestamp (UTC assumed without an offset), or None; raises ``ValueError``."""
    if value is None or value == "":
        return None
    parsed = datetime.fromisoformat(str(value))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def observations_from_documents(rows: Iterable[Mapping[str, Any]]) -> list[Observation]:
    """One observation per document with an author on a creator platform."""
    out: list[Observation] = []
    for row in rows:
        platform = row.get("source_name")
        handle = row.get("account_handle") or ""
        if platform not in PLATFORMS or not normalize_handle(handle):
            continue
        body = row.get("body") or ""
        linked = bool(row.get("has_active_cafe_mention"))
        out.append(
            Observation(
                platform=platform,
                handle=handle,
                display_name=None,
                url=row.get("url") or "",
                text=body,
                posted_at=parse_posted_at(row.get("published_at")),
                names_cafe=linked,
                nyc_signal=linked or text_has_nyc_signal(body),
                source=SOURCE,
            )
        )
    return out
