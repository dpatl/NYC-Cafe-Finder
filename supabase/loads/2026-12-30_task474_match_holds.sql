-- Task 474: seed cafe_match_holds with the keys live holds for review.
-- One row per unlinked cafe_sources key: its landed raw record and its live reviews, as
-- stored, so that places_build re-emits them instead of matching the key again.
-- One transaction, so it writes all or nothing. A re-run adds 0 rows; a hold already there is
-- kept. If a guard finds something, its row in "problems" is inserted too: the reason is not a
-- valid source, so the check constraint raises, the error shows the reason, and no row is
-- written.
-- "score" is a real, and jsonb gets it as text: where extra_float_digits is 0, as on the live
-- database, that is 6 digits and another number. At 1 the text is exact. "set local" needs the
-- transaction, so begin and commit are part of the load.

begin;
set local extra_float_digits = 1;

with problems (why) as (
    select 'task 474: a review is not pending'
    where exists (select 1 from public.cafe_match_reviews where status <> 'pending')
    union all
    select 'task 474: a review of a key that is not unlinked'
    where exists (
        select 1 from public.cafe_match_reviews r
        where not exists (
            select 1 from public.cafe_sources s
            where s.source = r.source and s.source_id = r.source_id and s.cafe_id is null))
    union all
    select 'task 474: an unlinked key has no review'
    where exists (
        select 1 from public.cafe_sources s
        where s.cafe_id is null and not exists (
            select 1 from public.cafe_match_reviews r
            where r.source = s.source and r.source_id = s.source_id))
    union all
    select 'task 474: an unlinked key has no landed record'
    where exists (
        select 1 from public.cafe_sources s
        where s.cafe_id is null
          and not exists (
              select 1 from public.overture_places p
              where s.source = 'overture' and p.source_id = s.source_id and p.raw is not null)
          and not exists (
              select 1 from public.osm_places p
              where s.source = 'osm' and p.source_id = s.source_id and p.raw is not null))
)
insert into public.cafe_match_holds (source, source_id, record, reviews, held_by)
select s.source, s.source_id, l.raw, v.reviews, 'backfill'
from public.cafe_sources s
join (
    select 'overture' as source, source_id, raw from public.overture_places
    union all
    select 'osm', source_id, raw from public.osm_places
) l on l.source = s.source and l.source_id = s.source_id
join (
    select source, source_id,
           jsonb_agg(
               jsonb_build_object(
                   'candidate_cafe_id', candidate_cafe_id, 'score', score, 'reasons', reasons)
               order by candidate_cafe_id) as reviews
    from public.cafe_match_reviews
    group by source, source_id
) v on v.source = s.source and v.source_id = s.source_id
where s.cafe_id is null
union all
select why, why, '{}'::jsonb, '[]'::jsonb, 'backfill' from problems
on conflict (source, source_id) do nothing;

commit;
