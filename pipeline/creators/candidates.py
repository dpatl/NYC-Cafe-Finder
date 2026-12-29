"""Observations of posts and their grouping into one candidate per (platform, handle)."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import datetime

PLATFORMS = ("tiktok", "instagram", "youtube")


@dataclass(frozen=True, kw_only=True)
class Observation:
    """One post by an account, as one discovery route saw it."""

    platform: str
    handle: str
    display_name: str | None
    url: str
    text: str
    posted_at: datetime | None
    names_cafe: bool
    nyc_signal: bool
    source: str


@dataclass(frozen=True, kw_only=True)
class Candidate:
    """One account on one platform; ``items`` holds one observation per post."""

    platform: str
    handle: str
    display_name: str | None
    items: tuple[Observation, ...]
    sources: tuple[str, ...]

    @property
    def items_seen(self) -> int:
        return len(self.items)


def normalize_handle(handle: str) -> str:
    """Lower case, without surrounding spaces or leading '@'."""
    return handle.strip().lstrip("@").strip().lower()


def _merge(first: Observation, other: Observation) -> Observation:
    """One post seen twice (same url): keep every signal either sighting had."""
    dates = [d for d in (first.posted_at, other.posted_at) if d is not None]
    return replace(
        first,
        display_name=first.display_name or other.display_name,
        posted_at=max(dates, default=None),
        names_cafe=first.names_cafe or other.names_cafe,
        nyc_signal=first.nyc_signal or other.nyc_signal,
    )


def _newest_first(item: Observation) -> tuple[float, str]:
    return (-item.posted_at.timestamp() if item.posted_at else float("inf"), item.url)


def aggregate(observations: Iterable[Observation]) -> list[Candidate]:
    """Candidates sorted by (platform, handle); empty handles are dropped.

    Observations with the same url count as one item, so a video returned by two searches
    does not weigh twice.
    """
    groups: dict[tuple[str, str], dict[object, Observation]] = {}
    sources: dict[tuple[str, str], set[str]] = {}
    for number, seen in enumerate(observations):
        handle = normalize_handle(seen.handle)
        if not handle:
            continue
        key = (seen.platform, handle)
        items = groups.setdefault(key, {})
        post: object = seen.url or number
        items[post] = _merge(items[post], seen) if post in items else seen
        sources.setdefault(key, set()).add(seen.source)
    out: list[Candidate] = []
    for (platform, handle), items in sorted(groups.items()):
        ordered = tuple(sorted(items.values(), key=_newest_first))
        out.append(
            Candidate(
                platform=platform,
                handle=handle,
                display_name=next((i.display_name for i in ordered if i.display_name), None),
                items=ordered,
                sources=tuple(sorted(sources[(platform, handle)])),
            )
        )
    return out
