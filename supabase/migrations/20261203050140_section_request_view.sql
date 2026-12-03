-- Task 83: attribute_evidence (and so trace_cafe) prefer the section's harvest request.
-- A quote's locator may name the request that fetched its section
-- (attributes.<attr>.locator.request_key, tasks 78/79), which can differ from the
-- request that produced the document body (e.g. a caption from a tiktok/user-videos
-- listing on a document whose transcript came from tiktok/video). Every harvest_*
-- column now comes from one request: the locator's when its key is a string naming a
-- harvest_requests row, else the document's. harvest_source says which ('section' or
-- 'document'; null when the row has neither). Malformed or unknown keys fall back to
-- the document's request. Column order is unchanged; harvest_source is appended.
-- Replaces the view and function only; re-runnable.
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
  hr.notes as harvest_notes,
  case
    when sr.id is not null then 'section'
    when hr.id is not null then 'document'
  end as harvest_source
from cafe_mentions m
cross join lateral jsonb_each(
  case when jsonb_typeof(m.attributes) = 'object' then m.attributes else '{}'::jsonb end
) as e
cross join lateral (
  select case
    when jsonb_typeof(e.value) = 'object'
      and jsonb_typeof(e.value -> 'locator') = 'object'
      and jsonb_typeof(e.value -> 'locator' -> 'request_key') = 'string'
    then nullif(e.value -> 'locator' ->> 'request_key', '')
  end as request_key
) as k
join documents d on d.id = m.document_id
left join cafes c on c.id = m.cafe_id
left join content_creators cc on cc.id = d.creator_id
left join harvest_requests sr on sr.request_key = k.request_key
left join harvest_requests hr on hr.id = coalesce(sr.id, d.harvest_request_id)
where m.superseded_at is null;

-- trace_cafe: unchanged contract (the same rows as attribute_evidence, now with
-- harvest_source); restated so the definition and its caller's-rights mode are explicit.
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

comment on view attribute_evidence is
  'Task 77/83: one row per active mention attribute with its quote, locator, document, account and harvest request (the locator''s section request when its request_key resolves, else the document''s; harvest_source says which).';
comment on function trace_cafe(bigint, text) is
  'Task 77/83: attribute_evidence rows for one cafe, optionally one attribute, including harvest_source.';
