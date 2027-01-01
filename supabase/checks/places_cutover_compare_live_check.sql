-- Task 476 live check, read-only: the cut-over snapshot (places_cutover_*) against the live
-- tables. Run each block as its own execute_sql call. Rows added since the snapshot are not
-- differences.

-- 1. One row per measure: `snapshot` rows checked, `same` of them still as they were.
select 'cafes' as measure, count(*) as snapshot, count(l.id) as same
from public.places_cutover_cafes s
left join public.cafes l on l.id = s.id
union all
select 'linked_keys', count(*), count(*) filter (where l.cafe_id = s.cafe_id)
from public.places_cutover_cafe_sources s
left join public.cafe_sources l on l.source = s.source and l.source_id = s.source_id
where s.cafe_id is not null
union all
select 'reviews', count(*), count(*) filter (where exists (
    select 1 from public.cafe_match_reviews l
    where l.source = s.source and l.source_id = s.source_id
      and l.candidate_cafe_id is not distinct from s.candidate_cafe_id
      and l.status = s.status))
from public.places_cutover_match_reviews s
union all
select 'field_sources', count(*), count(*) filter (
    where l.id is not null and l.harvest_request_id is not distinct from s.harvest_request_id)
from public.places_cutover_field_sources s
left join public.cafe_field_sources l on l.id = s.id
union all
select 'mentions', count(*), count(*) filter (where l.cafe_id = s.cafe_id)
from public.places_cutover_mentions s
left join public.cafe_mentions l on l.id = s.id
where s.cafe_id is not null
union all
select 'name', count(*), count(*) filter (
    where l.id is not null and l.name is not distinct from s.name)
from public.places_cutover_cafes s
left join public.cafes l on l.id = s.id
union all
select 'chain', count(*), count(*) filter (
    where l.id is not null and l.chain is not distinct from s.chain)
from public.places_cutover_cafes s
left join public.cafes l on l.id = s.id
union all
select 'match_exclude', count(*), count(*) filter (
    where l.id is not null and l.match_exclude is not distinct from s.match_exclude)
from public.places_cutover_cafes s
left join public.cafes l on l.id = s.id
union all
select 'work_friendly', count(*), count(*) filter (
    where l.id is not null and l.work_friendly is not distinct from s.work_friendly)
from public.places_cutover_cafes s
left join public.cafes l on l.id = s.id
union all
select 'chain_set', count(*), count(*) filter (where l.chain = s.chain)
from public.places_cutover_cafes s
left join public.cafes l on l.id = s.id
where s.chain is not null
union all
select 'match_exclude_set', count(*), count(*) filter (where l.match_exclude = s.match_exclude)
from public.places_cutover_cafes s
left join public.cafes l on l.id = s.id
where s.match_exclude is not null;

-- 2. One row per difference; no rows means nothing changed.
select 'missing_cafe' as kind, s.id::text as key, null::text as field,
       s.id::text as snapshot, null::text as live
from public.places_cutover_cafes s
where not exists (select 1 from public.cafes l where l.id = s.id)
union all
select 'relinked_key', s.source || ':' || s.source_id, null, s.cafe_id::text, l.cafe_id::text
from public.places_cutover_cafe_sources s
left join public.cafe_sources l on l.source = s.source and l.source_id = s.source_id
where s.cafe_id is not null and l.cafe_id is distinct from s.cafe_id
union all
select case when l.id is null then 'missing_review' else 'changed_review' end,
       s.source || ':' || s.source_id || ':' || coalesce(s.candidate_cafe_id::text, 'none'),
       null, s.status, l.status
from public.places_cutover_match_reviews s
left join public.cafe_match_reviews l
  on l.source = s.source and l.source_id = s.source_id
 and l.candidate_cafe_id is not distinct from s.candidate_cafe_id
where l.id is null or l.status is distinct from s.status
union all
select case when l.id is null then 'missing_field_source' else 'field_source_request' end,
       s.id::text, null, s.harvest_request_id::text, l.harvest_request_id::text
from public.places_cutover_field_sources s
left join public.cafe_field_sources l on l.id = s.id
where l.id is null or l.harvest_request_id is distinct from s.harvest_request_id
union all
select 'mention_cafe', s.id::text, null, s.cafe_id::text, l.cafe_id::text
from public.places_cutover_mentions s
left join public.cafe_mentions l on l.id = s.id
where s.cafe_id is not null and l.cafe_id is distinct from s.cafe_id
union all
select 'value', s.id::text, v.field, v.snapshot, v.live
from public.places_cutover_cafes s
join public.cafes l on l.id = s.id
cross join lateral (values
    ('name', s.name, l.name),
    ('chain', s.chain, l.chain),
    ('match_exclude', s.match_exclude, l.match_exclude),
    ('work_friendly', s.work_friendly::text, l.work_friendly::text)
) as v (field, snapshot, live)
where v.snapshot is distinct from v.live
order by 1, 2, 3;
