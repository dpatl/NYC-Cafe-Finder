"""Render ``candidates.sql`` and ``promote.sql`` (pure; no database access).

Each file is meant to run as one ``execute_sql`` call, which is one transaction: it lands
whole or not at all, and running it again is safe.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, date, datetime

from pipeline.creators.candidates import Candidate
from pipeline.creators.score import score
from pipeline.places.sql import float_literal, jsonb_literal, text_literal

MAX_EVIDENCE_URLS = 5
ROWS_PER_STATEMENT = 200
DESCRIPTION_PREFIX = "Added by opportunity 129 discovery: "

_PLATFORM_HANDLE = (
    "case c.platform when 'tiktok' then cc.tiktok_handle"
    " when 'instagram' then cc.instagram_handle when 'youtube' then cc.youtube_handle end"
)


def _evidence(candidate: Candidate) -> str:
    total = candidate.items_seen
    named = sum(i.names_cafe for i in candidate.items)
    latest = max((i.posted_at for i in candidate.items if i.posted_at), default=None)
    when = latest.astimezone(UTC).date().isoformat() if latest else "date unknown"
    return f"{total} video{'' if total == 1 else 's'}, {named} naming a cafe, latest {when}"


def _evidence_urls(candidate: Candidate) -> list[str]:
    """Posts that name a cafe first, newest first within each group."""
    ordered = sorted(candidate.items, key=lambda i: not i.names_cafe)
    return [i.url for i in ordered if i.url][:MAX_EVIDENCE_URLS]


def _values(candidate: Candidate, today: date) -> str:
    result = score(candidate, today)
    sources = ", ".join(text_literal(s) for s in candidate.sources)
    return (
        f"({text_literal(candidate.platform)}, {text_literal(candidate.handle)},"
        f" {text_literal(candidate.display_name)}, {float_literal(result.score)},"
        f" {jsonb_literal(result.parts)}, array[{sources}]::text[],"
        f" {text_literal(_evidence(candidate))}, {jsonb_literal(_evidence_urls(candidate))})"
    )


def render_candidates_sql(candidates: Sequence[Candidate], today: date | None = None) -> str:
    """Upsert the candidates; status, creator_id and first_seen_at are never changed."""
    today = today or datetime.now(UTC).date()
    if not candidates:
        return "-- no candidates\nselect 0 as candidates;\n"
    rows = [_values(c, today) for c in candidates]
    return "".join(
        "insert into creator_candidates (platform, handle, display_name, score, score_parts,"
        " sources, evidence, evidence_urls)\nvalues\n"
        + ",\n".join(rows[start : start + ROWS_PER_STATEMENT])
        + "\non conflict (platform, handle) do update set"
        " score = excluded.score, score_parts = excluded.score_parts,"
        " evidence = excluded.evidence, evidence_urls = excluded.evidence_urls,"
        " sources = array(select distinct s from"
        " unnest(creator_candidates.sources || excluded.sources) as s order by s),"
        " last_scored_at = now();\n"
        for start in range(0, len(rows), ROWS_PER_STATEMENT)
    )


def render_promote_sql(threshold: float) -> str:
    """Create or link a creator for every eligible candidate, then link their documents.

    Eligible: status 'candidate', score >= ``threshold``, has named a cafe, and for
    Instagram a document by that account with an active cafe-linked mention. An existing
    creator with the handle is linked and its row left unchanged; ``link_creator_documents()``
    may still fill ``documents.creator_id`` for that creator's unlinked documents.
    """
    if not 0 <= threshold <= 1:
        raise ValueError(f"threshold must be between 0 and 1, not {threshold!r}")
    eligible = (
        "c.status = 'candidate'"
        f" and c.score >= {float_literal(threshold)}"
        " and (c.score_parts->>'naming')::numeric > 0"
        " and (c.platform <> 'instagram' or exists ("
        "select 1 from documents d join cafe_mentions m on m.document_id = d.id"
        " where d.source_name = 'instagram'"
        " and lower(ltrim(d.account_handle, '@')) = lower(c.handle)"
        " and m.cafe_id is not null and m.superseded_at is null))"
    )
    return (
        "insert into content_creators"
        " (name, niche, tiktok_handle, instagram_handle, youtube_handle, description)\n"
        "select coalesce(nullif(btrim(c.display_name), ''), c.handle), 'cafes',\n"
        "       case when c.platform = 'tiktok' then c.handle end,\n"
        "       case when c.platform = 'instagram' then c.handle end,\n"
        "       case when c.platform = 'youtube' then c.handle end,\n"
        f"       {text_literal(DESCRIPTION_PREFIX)} || c.evidence\n"
        "from creator_candidates c\n"
        f"where {eligible}\n"
        "order by c.id\n"
        "on conflict do nothing;\n\n"
        "update creator_candidates c set status = 'promoted', creator_id = cc.id\n"
        "from content_creators cc\n"
        f"where {eligible}\n"
        f"  and lower({_PLATFORM_HANDLE}) = lower(c.handle);\n\n"
        "select link_creator_documents();\n"
    )
