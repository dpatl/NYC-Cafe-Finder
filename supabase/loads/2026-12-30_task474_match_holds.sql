-- Task 474: seed cafe_match_holds with the keys live holds for review.
-- One row per unlinked cafe_sources key: its landed raw record and its live reviews, as
-- stored, so that places_build re-emits them instead of matching the key again.
-- One block, so it writes all or nothing. A re-run adds 0 rows; a hold already there is kept.

do $$
declare
    bad bigint;
begin
    select count(*) into bad from public.cafe_match_reviews where status <> 'pending';
    if bad > 0 then
        raise exception 'task 474: % review(s) are not pending', bad;
    end if;

    select count(*) into bad
    from public.cafe_match_reviews r
    where not exists (
        select 1 from public.cafe_sources s
        where s.source = r.source and s.source_id = r.source_id and s.cafe_id is null);
    if bad > 0 then
        raise exception 'task 474: % review(s) of a key that is not unlinked', bad;
    end if;

    select count(*) into bad
    from public.cafe_sources s
    where s.cafe_id is null and not exists (
        select 1 from public.cafe_match_reviews r
        where r.source = s.source and r.source_id = s.source_id);
    if bad > 0 then
        raise exception 'task 474: % unlinked key(s) have no review', bad;
    end if;

    select count(*) into bad
    from public.cafe_sources s
    where s.cafe_id is null
      and not exists (
          select 1 from public.overture_places p
          where s.source = 'overture' and p.source_id = s.source_id and p.raw is not null)
      and not exists (
          select 1 from public.osm_places p
          where s.source = 'osm' and p.source_id = s.source_id and p.raw is not null);
    if bad > 0 then
        raise exception 'task 474: % unlinked key(s) have no landed record', bad;
    end if;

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
                       'candidate_cafe_id', candidate_cafe_id,
                       'score', score,
                       'reasons', reasons)
                   order by candidate_cafe_id) as reviews
        from public.cafe_match_reviews
        group by source, source_id
    ) v on v.source = s.source and v.source_id = s.source_id
    where s.cafe_id is null
    on conflict (source, source_id) do nothing;
end
$$;
