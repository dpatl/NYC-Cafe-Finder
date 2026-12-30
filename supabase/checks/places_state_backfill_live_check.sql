-- Task 471 live check, read-only. Run each block as its own execute_sql call.

-- 1. Criteria 1, 3 and 5: run before the load, after it, and after a second run.
--    After the load expect overture_places 8107, cafe_identity 5703, match_decisions 0 and
--    cafe_overrides as in the manifest; the second run changes nothing. The four live tables'
--    counts and fingerprints must be the same every time.
select (select count(*) from public.overture_places) as overture_places,
       (select count(*) from public.overture_places where harvest_request_id is null)
         as overture_unmatched,
       (select count(*) from public.cafe_identity) as cafe_identity,
       (select count(*) from public.cafe_overrides) as cafe_overrides,
       (select count(*) from public.match_decisions) as match_decisions,
       (select count(*) from public.cafes) as cafes,
       (select count(*) from public.cafe_sources) as cafe_sources,
       (select count(*) from public.cafe_field_sources) as cafe_field_sources,
       (select count(*) from public.cafe_match_reviews) as cafe_match_reviews,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafes t) as cafes_md5,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafe_sources t)
         as sources_md5,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafe_field_sources t)
         as fields_md5,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafe_match_reviews t)
         as reviews_md5;

-- 2. Criteria 1, 2 and 3: expect no rows after the load.
select 'overture record missing or different' as problem, s.source_id as key
from public.cafe_sources s
left join public.overture_places p on p.source_id = s.source_id
where s.source = 'overture'
  and (p.source_id is null or p.name is distinct from s.name or p.raw is distinct from s.raw
       or p.first_seen_at is distinct from s.fetched_at
       or p.last_seen_at is distinct from s.fetched_at)
union all
select 'overture_places row not in cafe_sources', p.source_id
from public.overture_places p
where not exists (select 1 from public.cafe_sources s
                  where s.source = 'overture' and s.source_id = p.source_id)
union all
select 'overture_places row on a request of another provider', p.source_id
from public.overture_places p
join public.harvest_requests h on h.id = p.harvest_request_id
where h.provider <> 'overture'
union all
select 'link missing or different in cafe_identity', s.source || ':' || s.source_id
from public.cafe_sources s
left join public.cafe_identity i on i.source = s.source and i.source_id = s.source_id
where s.cafe_id is not null
  and (i.cafe_id is distinct from s.cafe_id or i.pinned_by is distinct from 'backfill')
union all
select 'pin that is not a live link', i.source || ':' || i.source_id
from public.cafe_identity i
where not exists (select 1 from public.cafe_sources s
                  where s.source = i.source and s.source_id = i.source_id
                    and s.cafe_id = i.cafe_id)
union all
select 'cafe with no pin', c.id::text
from public.cafes c
where not exists (select 1 from public.cafe_identity i where i.cafe_id = c.id)
union all
select 'cafe 3474 has no name override with its current name', c.id::text
from public.cafes c
where c.id = 3474
  and not exists (select 1 from public.cafe_overrides o
                  where o.cafe_id = c.id and o.field = 'name' and o.value = c.name)
order by 1, 2;

-- 3. Criterion 3: compare with `overrides` in the manifest.
select cafe_id, field, value, reason from public.cafe_overrides order by cafe_id, field;
