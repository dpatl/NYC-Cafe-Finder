-- Task 77: datapoint provenance. Where every cafe fact came from.
-- Adds tables, columns, views and one function only; the backfills are loads under
-- supabase/loads/2026-12-03_task77_*. Re-runnable (if-not-exists / or-replace forms).
--
-- harvest_requests: one row per recorded acquisition (a provider call or a batch of
-- them): provider, capability or endpoint, the query or parameters (never secrets or
-- signed urls), the provider's request id when one was logged, credits, and the
-- factory task and run (plain ids: the factory tables are not part of this schema).
-- provider 'legacy_unknown' marks documents whose acquisition was never recorded.
-- request_key is a stable natural key so loads can insert and look rows up idempotently.
create table if not exists harvest_requests (
  id bigint generated always as identity primary key,
  provider text not null check (provider in (
    'firecrawl', 'scrapecreators', 'reddit_json', 'blog_fetch',
    'overpass', 'overture', 'places', 'dohmh', 'legacy_unknown'
  )),
  capability text,
  query_or_params jsonb not null default '{}'::jsonb,
  external_request_id text,
  fetched_at timestamptz,
  credits numeric,
  factory_task_id bigint,
  factory_run_id bigint,
  notes text,
  request_key text unique,
  created_at timestamptz not null default now()
);

create index if not exists harvest_requests_provider_idx
  on harvest_requests using btree (provider);

alter table harvest_requests enable row level security;

-- documents: the request that produced the stored body, and the social account (or
-- subreddit / publisher context) the document belongs to, where already known.
-- Names are allowed (owner decision 2026-12-02); emails never.
alter table documents
  add column if not exists harvest_request_id bigint references harvest_requests (id),
  add column if not exists account_handle text,
  add column if not exists account_url text;

create index if not exists documents_harvest_request_id_idx
  on documents using btree (harvest_request_id);

-- cafe_field_sources: which source supplied each base field of a cafe.
-- source_record_id: camis (dohmh), Overture id, OSM id or Places id.
create table if not exists cafe_field_sources (
  id bigint generated always as identity primary key,
  cafe_id bigint not null references cafes (id),
  field text not null check (field in (
    'name', 'address', 'borough', 'phone', 'website', 'opening_hours',
    'latitude', 'longitude'
  )),
  value text,
  source text not null,
  source_record_id text,
  fetched_at timestamptz,
  harvest_request_id bigint references harvest_requests (id),
  notes text,
  created_at timestamptz not null default now(),
  unique (cafe_id, field, source)
);

create index if not exists cafe_field_sources_cafe_id_idx
  on cafe_field_sources using btree (cafe_id);

alter table cafe_field_sources enable row level security;

-- attribute_evidence: one row per active mention x attribute, with the whole chain
-- from the cafe to the harvest request. security_invoker: callers see only what the
-- RLS of the underlying tables lets them see.
create or replace view attribute_evidence with (security_invoker = true) as
select
  m.cafe_id,
  c.name as cafe_name,
  e.key as attribute,
  e.value -> 'value' as value,
  e.value ->> 'evidence' as quote,
  e.value -> 'locator' as locator,
  d.url as document_url,
  d.source_type,
  coalesce(d.raw_meta ->> 'platform', d.source_name) as platform,
  d.account_handle,
  d.account_url,
  cc.name as creator_name,
  d.published_at,
  d.collected_at,
  hr.provider as harvest_provider,
  hr.capability as harvest_capability,
  hr.query_or_params as harvest_query,
  hr.external_request_id,
  m.id as mention_id,
  m.match_reasons ->> 'rule' as match_rule,
  m.needs_review,
  d.id as document_id,
  hr.id as harvest_request_id,
  hr.fetched_at as harvest_fetched_at,
  hr.credits as harvest_credits,
  hr.factory_task_id as harvest_factory_task_id,
  hr.factory_run_id as harvest_factory_run_id,
  hr.notes as harvest_notes
from cafe_mentions m
cross join lateral jsonb_each(
  case when jsonb_typeof(m.attributes) = 'object' then m.attributes else '{}'::jsonb end
) as e
join documents d on d.id = m.document_id
left join cafes c on c.id = m.cafe_id
left join content_creators cc on cc.id = d.creator_id
left join harvest_requests hr on hr.id = d.harvest_request_id
where m.superseded_at is null;

-- cafe_field_provenance: each recorded source of a cafe base field, with its harvest
-- request and whether the value is the one the cafes row holds now.
create or replace view cafe_field_provenance with (security_invoker = true) as
select
  f.cafe_id,
  c.name as cafe_name,
  f.field,
  f.value,
  f.source,
  f.source_record_id,
  f.fetched_at,
  f.notes,
  f.harvest_request_id,
  hr.provider as harvest_provider,
  hr.capability as harvest_capability,
  hr.query_or_params as harvest_query,
  hr.external_request_id,
  hr.fetched_at as harvest_fetched_at,
  hr.factory_task_id as harvest_factory_task_id,
  hr.factory_run_id as harvest_factory_run_id,
  f.value is not distinct from (
    case f.field
      when 'name' then c.name
      when 'address' then c.address
      when 'borough' then c.borough
      when 'phone' then c.phone
      when 'website' then c.website
      when 'opening_hours' then c.opening_hours
      when 'latitude' then c.latitude::text
      when 'longitude' then c.longitude::text
    end
  ) as is_current
from cafe_field_sources f
join cafes c on c.id = f.cafe_id
left join harvest_requests hr on hr.id = f.harvest_request_id;

-- trace_cafe: every active attribute of a cafe (or only one attribute) with its full
-- chain; the same rows as attribute_evidence. Runs with the caller's rights.
create or replace function trace_cafe(p_cafe_id bigint, p_attribute text default null)
returns setof attribute_evidence
language sql
stable
security invoker
set search_path from current
as $$
  select *
  from attribute_evidence ae
  where ae.cafe_id = p_cafe_id
    and (p_attribute is null or ae.attribute = p_attribute)
  order by ae.attribute, ae.mention_id
$$;

comment on table harvest_requests is
  'Task 77: one row per recorded acquisition (provider call or batch); legacy_unknown marks unrecorded provenance. No secrets or signed urls.';
comment on table cafe_field_sources is
  'Task 77: which source supplied each base field of a cafe (camis, Overture, OSM or Places id).';
comment on column documents.harvest_request_id is
  'Task 77: the harvest request that produced the stored body (legacy_unknown when unrecorded).';
comment on column documents.account_handle is
  'Task 77: social account handle, or subreddit / publisher context; never an email.';
comment on column documents.account_url is
  'Task 77: url of that account, subreddit or publisher.';
comment on view attribute_evidence is
  'Task 77: one row per active mention attribute with its quote, locator, document, account and harvest request.';
comment on view cafe_field_provenance is
  'Task 77: recorded sources of each cafe base field with their harvest requests.';
comment on function trace_cafe(bigint, text) is
  'Task 77: attribute_evidence rows for one cafe, optionally one attribute.';
