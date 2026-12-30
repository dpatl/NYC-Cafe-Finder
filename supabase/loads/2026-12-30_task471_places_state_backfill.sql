-- Task 471: seed overture_places, cafe_identity and cafe_overrides from the live tables.
-- Inserts only, each `on conflict do nothing`, so a re-run adds 0 rows and rows already there
-- win. One transaction. Reads cafes, cafe_sources and harvest_requests; changes none of them.
-- match_decisions gets nothing: no review is resolved (all pending).

begin;

-- A record is linked to a request only when its raw names that request's release. No live
-- row names one (2026-12-30), so harvest_request_id is null on all of them. Request 114
-- (release 2026-11-18.0) is their origin (its notes count 8053 + 54 = 8107); it is not
-- linked because raw names no release.
insert into public.overture_places
    (source_id, name, raw, harvest_request_id, first_seen_at, last_seen_at)
select s.source_id,
       s.name,
       s.raw,
       (select h.id
        from public.harvest_requests h
        where h.provider = 'overture' and h.query_or_params ->> 'release' = s.raw ->> 'release'
        order by h.fetched_at, h.id
        limit 1),
       s.fetched_at,
       s.fetched_at
from public.cafe_sources s
where s.source = 'overture'
on conflict (source_id) do nothing;

insert into public.cafe_identity (source, source_id, cafe_id, pinned_by)
select s.source, s.source_id, s.cafe_id, 'backfill'
from public.cafe_sources s
where s.cafe_id is not null
on conflict (source, source_id) do nothing;

-- The only hand-set base field on cafes: task 136. The value is read from cafes.
insert into public.cafe_overrides (cafe_id, field, value, reason)
select c.id, 'name', c.name, 'task 136 repair of double-encoded name'
from public.cafes c
where c.id = 3474
on conflict (cafe_id, field) do nothing;

commit;
