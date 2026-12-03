"""Render the task 77 provenance loads (literal, guarded, re-runnable SQL).

Pure functions: the recorded facts come in as values, SQL text comes out. Every insert
uses ``on conflict ... do nothing`` (``harvest_requests.request_key`` and the
``cafe_field_sources (cafe_id, field, source)`` key), every update is guarded so a
second run changes nothing, and nothing is ever deleted.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

LEGACY_UNKNOWN_NOTE = (
    "legacy_unknown: no factory run, manifest, event or raw_meta records how this "
    "document was acquired; linked explicitly instead of guessing. No request id is known."
)


@dataclass(frozen=True)
class HarvestRequest:
    """One ``harvest_requests`` row, keyed by a stable ``request_key``."""

    key: str
    provider: str
    capability: str | None
    query: dict[str, object]
    notes: str
    credits: float | None = None
    factory_task_id: int | None = None
    factory_run_id: int | None = None
    external_request_id: str | None = None
    fetched_at: str | None = None


@dataclass(frozen=True)
class DocumentLink:
    """A document (guarded by id and url) and the request that produced its body."""

    document_id: int
    url: str
    request_key: str
    account_handle: str | None
    account_url: str | None


@dataclass(frozen=True)
class LocatorRow:
    """Locator of one attribute (``*`` = every attribute) of an active mention.

    ``comment_id`` is the Reddit comment id; the load reads the full permalink from the
    body's ``[c <permalink>]`` marker ending in that id, so the stored permalink is
    always the one in the document.
    """

    mention_id: int
    attribute: str
    section: str
    comment_id: str | None = None


def sql_literal(value: object) -> str:
    """A SQL literal for ``value`` (text in standard single quotes, never E'')."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int | float):
        return repr(value)
    text = str(value)
    return "'" + text.replace("'", "''") + "'"


def jsonb_literal(value: object) -> str:
    return sql_literal(json.dumps(value, ensure_ascii=False, sort_keys=True)) + "::jsonb"


def render_requests_insert(requests: Sequence[HarvestRequest]) -> str:
    """One idempotent insert of ``requests`` (existing keys are left as they are)."""
    keys = [r.key for r in requests]
    if len(set(keys)) != len(keys):
        raise ValueError("duplicate request_key")
    rows = ",\n".join(
        "  ("
        + ", ".join(
            [
                sql_literal(r.key),
                sql_literal(r.provider),
                sql_literal(r.capability),
                jsonb_literal(r.query),
                sql_literal(r.external_request_id),
                (sql_literal(r.fetched_at) + "::timestamptz") if r.fetched_at else "null",
                sql_literal(r.credits),
                sql_literal(r.factory_task_id),
                sql_literal(r.factory_run_id),
                sql_literal(r.notes),
            ]
        )
        + ")"
        for r in requests
    )
    return (
        "insert into harvest_requests (request_key, provider, capability, query_or_params,\n"
        "  external_request_id, fetched_at, credits, factory_task_id, factory_run_id, notes)\n"
        f"values\n{rows}\non conflict (request_key) do nothing;\n"
    )


def render_document_links(links: Sequence[DocumentLink]) -> str:
    """Link documents (matched by id and url) to their request and fill their account.

    The request is set only where ``harvest_request_id`` is null and the account only
    where both account columns are null, so a re-run (or a value set by hand) is kept.
    """
    rows = ",\n".join(
        f"  ({link.document_id}, {sql_literal(link.url)}, {sql_literal(link.request_key)},"
        f" {sql_literal(link.account_handle)}, {sql_literal(link.account_url)})"
        for link in links
    )
    return (
        "update documents d\n"
        "set harvest_request_id = coalesce(d.harvest_request_id, r.id),\n"
        "  account_handle = case when d.account_handle is null and d.account_url is null\n"
        "    then v.account_handle else d.account_handle end,\n"
        "  account_url = case when d.account_handle is null and d.account_url is null\n"
        "    then v.account_url else d.account_url end\n"
        f"from (values\n{rows}\n)"
        " as v(document_id, url, request_key, account_handle, account_url)\n"
        "join harvest_requests r on r.request_key = v.request_key\n"
        "where d.id = v.document_id and d.url = v.url\n"
        "  and (d.harvest_request_id is null\n"
        "    or (d.account_handle is null and d.account_url is null\n"
        "        and (v.account_handle is not null or v.account_url is not null)));\n"
    )


LEGACY_SOURCE_SQL = "case when d.source_type = 'blog' then 'blog' else d.source_name end"


def render_legacy_unknown() -> str:
    """One explicit legacy_unknown request per source, then link every unlinked document.

    The source is ``documents.source_name`` (``tiktok``, ``instagram``, ``reddit``,
    ``google_maps``), and ``blog`` for every blog host.
    """
    note = sql_literal(LEGACY_UNKNOWN_NOTE)
    return (
        "insert into harvest_requests (request_key, provider, capability, query_or_params,"
        " notes)\n"
        f"select distinct 'legacy_unknown:' || {LEGACY_SOURCE_SQL}, 'legacy_unknown',\n"
        f"  {LEGACY_SOURCE_SQL}, '{{}}'::jsonb, {note}\n"
        "from documents d\n"
        "where d.harvest_request_id is null\n"
        "on conflict (request_key) do nothing;\n\n"
        "update documents d\n"
        "set harvest_request_id = r.id\n"
        "from harvest_requests r\n"
        f"where d.harvest_request_id is null\n"
        f"  and r.request_key = 'legacy_unknown:' || {LEGACY_SOURCE_SQL};\n"
    )


_QUOTE_PATTERN_SQL = (
    "regexp_replace(regexp_replace(btrim(e.value ->> 'evidence'),"
    " '([.^$*+?()\\[\\]{}|\\\\])', '\\\\\\1', 'g'), '\\s+', '\\\\s+', 'g')"
)


def render_locator_load(rows: Iterable[LocatorRow]) -> str:
    """Add ``attributes.<attr>.locator`` to active mentions; values and evidence untouched.

    Guards: the mention is active, the attribute is still there and its evidence is still
    found in the document body (case-insensitive, whitespace-folded), a comment row's
    permalink is read from the body, and a locator equal to the stored one is skipped,
    so a re-run updates nothing.
    """
    values = ",\n".join(
        f"  ({r.mention_id}, {sql_literal(r.attribute)}, {sql_literal(r.section)},"
        f" {sql_literal(r.comment_id)})"
        for r in rows
    )
    return f"""with v(mention_id, attribute, section, comment_id) as (values
{values}
),
computed as (
  select
    m.id as mention_id,
    e.key as attribute,
    jsonb_build_object('found', true, 'section', v.section)
      || case when v.comment_id is null then '{{}}'::jsonb
              else jsonb_build_object('comment_permalink', substring(d.body from
                     '\\[c (https://\\S+/' || v.comment_id || '/)\\] \\(\\+?-?\\d+\\)'))
         end as locator,
    e.value -> 'locator' as stored
  from v
  join cafe_mentions m on m.id = v.mention_id and m.superseded_at is null
  join documents d on d.id = m.document_id
  cross join lateral jsonb_each(m.attributes) as e
  where (v.attribute = '*' or v.attribute = e.key)
    and jsonb_typeof(e.value) = 'object'
    and btrim(coalesce(e.value ->> 'evidence', '')) <> ''
    and regexp_instr(d.body, {_QUOTE_PATTERN_SQL}, 1, 1, 0, 'i') > 0
    and (v.comment_id is null or d.body ~ ('\\[c https://\\S+/' || v.comment_id || '/\\]'))
),
changed as (
  select c.mention_id, jsonb_object_agg(c.attribute, c.locator) as locators
  from computed c
  where c.stored is distinct from c.locator
  group by c.mention_id
)
update cafe_mentions m
set attributes = (
  select jsonb_object_agg(a.key, case when ch.locators ? a.key
    then a.value || jsonb_build_object('locator', ch.locators -> a.key) else a.value end)
  from jsonb_each(m.attributes) as a
)
from changed ch
where m.id = ch.mention_id and m.superseded_at is null and m.attributes ?| array(
  select jsonb_object_keys(ch.locators));
"""


FIELD_SOURCES_SQL = (
    "insert into cafe_field_sources (cafe_id, field, value, source, source_record_id,\n"
    + """  fetched_at, harvest_request_id, notes)
select f.cafe_id, f.field, f.value, f.source, f.source_record_id, f.fetched_at, hr.id, f.notes
from (
  select
    c.id as cafe_id,
    x.field,
    x.value,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then 'dohmh'
      when ov.source_id is not null then 'overture'
      when c.source = 'overture' then 'overture'
      else 'legacy_unknown'
    end as source,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then c.camis
      else ov.source_id
    end as source_record_id,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then null
      else ov.fetched_at
    end as fetched_at,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then 'dohmh:cafes_seed:2026-11-27'
      when ov.source_id is not null or c.source = 'overture'
        then 'overture:refresh:2026-11-29:run173'
    end as request_key,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours')
        then 'DOHMH inspection record (camis) from the 2026-11-27 seed load'
      when ov.source_id is not null and ov.links > 1
        then 'one of ' || ov.links || ' Overture records linked to this cafe; '
          || case when ov.matched then 'this one holds the value'
                  else 'none holds the value verbatim, lowest id shown' end
      when ov.source_id is not null and x.field = 'borough'
        then 'borough derived by pipeline.places from the Overture record'
      when ov.source_id is not null
        then 'Overture place record (cafe_sources) from the 2026-11-29 refresh'
      when c.source = 'overture' then 'Overture refresh row with no linked cafe_sources record'
      else 'cafes value with no recorded source (source ' || coalesce(c.source, 'null') || ')'
    end as notes
  from cafes c
  cross join lateral (values
    ('name', c.name),
    ('address', c.address),
    ('borough', c.borough),
    ('phone', c.phone),
    ('website', c.website),
    ('opening_hours', c.opening_hours),
    ('latitude', c.latitude::text),
    ('longitude', c.longitude::text)
  ) as x(field, value)
  left join lateral (
    select
      s.source_id,
      s.fetched_at,
      count(*) over () as links,
      position(lower(coalesce(x.value, '')) in lower(s.raw::text)) > 0 as matched
    from cafe_sources s
    where s.cafe_id = c.id and s.source = 'overture'
    order by position(lower(coalesce(x.value, '')) in lower(s.raw::text)) > 0 desc, s.source_id
    limit 1
  ) as ov on true
  where x.value is not null
) as f
left join harvest_requests hr on hr.request_key = f.request_key
on conflict (cafe_id, field, source) do nothing;
"""
)
