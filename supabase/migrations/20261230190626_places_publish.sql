-- Task 473: places_publish(build_id, dry_run) merges one build from the places_build_* shadow
-- tables into cafes, cafe_sources, cafe_field_sources and cafe_match_reviews. It only adds rows,
-- fills empty links and moves build-owned columns of cafes; chain, match_exclude(_reason),
-- work_friendly, category, location_count, is_airport and not_yet_inspected are never written.
-- Applying this file only defines the function. Service role only. Re-runnable.

create or replace function public.places_publish(build_id uuid, dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_build constant uuid := places_publish.build_id;
    v_conflicts jsonb;
    v_released bigint[];
    v_cafes_inserted bigint;
    v_cafes_updated bigint;
    v_sources_inserted bigint;
    v_sources_updated bigint;
    v_fields_inserted bigint;
    v_reviews_inserted bigint;
begin
    -- places_build replaces these rows without a transaction, and two publishes must not
    -- interleave: hold writers off until this call ends.
    lock table places_build_cafes, places_build_sources, places_build_field_sources,
        places_build_reviews in share row exclusive mode;
    -- Their rows are all new at each build: without statistics the joins below go quadratic.
    analyze places_build_cafes, places_build_sources, places_build_field_sources,
        places_build_reviews;

    -- A partial build can sit under one build_id, so completeness is checked here.
    if not exists (select 1 from places_build_cafes p where p.build_id = v_build) then
        raise exception 'places_publish: no cafes under this build id';
    end if;
    if exists (
        select 1 from places_build_cafes p
        where p.build_id = v_build and not exists (
            select 1 from places_build_sources s where s.build_id = v_build and s.cafe_id = p.id)
    ) then
        raise exception 'places_publish: incomplete build, a cafe has no source row';
    end if;
    -- Cafes without a name are left out of the build; their source rows have no name either.
    if exists (
        select 1 from places_build_sources s
        where s.build_id = v_build and s.name is not null and s.cafe_id is not null
            and not exists (
                select 1 from places_build_cafes p where p.build_id = v_build and p.id = s.cafe_id)
    ) then
        raise exception 'places_publish: incomplete build, a named source row has no cafe';
    end if;

    -- A live link is never moved; report every key the build puts on another cafe.
    select coalesce(jsonb_agg(to_jsonb(c) order by c.source, c.source_id), '[]'::jsonb)
    into v_conflicts
    from (
        select distinct on (s.source, s.source_id)
            s.source, s.source_id, l.cafe_id as live_cafe_id, s.cafe_id as build_cafe_id
        from places_build_sources s
        join cafe_sources l on l.source = s.source and l.source_id = s.source_id
        where s.build_id = v_build and l.cafe_id <> s.cafe_id
        order by s.source, s.source_id, s.cafe_id
    ) c;

    -- One subtransaction: a dry run does the same writes, then rolls them back.
    begin
        -- A live cafe keeps its camis while the live dohmh row of that camis is linked to it,
        -- whatever the build says. Any other camis the build takes away is freed first (it is
        -- unique), so that its new cafe gets it in this publish and not in the next one.
        with released as (
            update cafes c set camis = null
            from places_build_cafes p
            where p.build_id = v_build and p.id = c.id and c.camis is not null
                and c.camis is distinct from p.camis
                and not exists (
                    select 1 from cafe_sources l
                    where l.source = 'dohmh' and l.source_id = c.camis and l.cafe_id = c.id)
            returning c.id
        )
        select coalesce(array_agg(r.id), '{}') into v_released from released r;

        -- A camis still set here stays; a cafe without one takes the build's only if no live
        -- cafe holds it.
        update cafes c set
            camis = b.camis, name = b.name, address = b.address, borough = b.borough,
            zipcode = b.zipcode, phone = b.phone, website = b.website, latitude = b.latitude,
            longitude = b.longitude, opening_hours = b.opening_hours, source = b.source,
            last_inspection_date = b.last_inspection_date,
            neighborhood_code = b.neighborhood_code, updated_at = now()
        from (
            select
                p.id,
                case when l.camis is not null
                        or exists (select 1 from cafes o where o.camis = p.camis)
                    then l.camis else p.camis end as camis,
                p.name, p.address, p.borough, p.zipcode, p.phone, p.website, p.latitude,
                p.longitude, p.opening_hours, p.source, p.last_inspection_date,
                p.neighborhood_code
            from places_build_cafes p
            join cafes l on l.id = p.id
            where p.build_id = v_build
        ) b
        where c.id = b.id
            and (c.id = any (v_released)
                 or (c.camis, c.name, c.address, c.borough, c.zipcode, c.phone, c.website,
                     c.latitude, c.longitude, c.opening_hours, c.source, c.last_inspection_date,
                     c.neighborhood_code)
                 is distinct from
                    (b.camis, b.name, b.address, b.borough, b.zipcode, b.phone, b.website,
                     b.latitude, b.longitude, b.opening_hours, b.source, b.last_inspection_date,
                     b.neighborhood_code));
        get diagnostics v_cafes_updated = row_count;

        -- A new cafe whose keys all belong to live cafes already would be a duplicate with no
        -- source: it is not inserted.
        insert into cafes (
            id, camis, name, address, borough, zipcode, phone, website, latitude, longitude,
            opening_hours, source, last_inspection_date, neighborhood_code)
        overriding system value
        select
            p.id,
            case when exists (select 1 from cafes o where o.camis = p.camis)
                then null else p.camis end,
            p.name, p.address, p.borough, p.zipcode, p.phone, p.website, p.latitude, p.longitude,
            p.opening_hours, p.source, p.last_inspection_date, p.neighborhood_code
        from places_build_cafes p
        where p.build_id = v_build
            and not exists (select 1 from cafes c where c.id = p.id)
            and exists (
                select 1 from places_build_sources s
                left join cafe_sources l on l.source = s.source and l.source_id = s.source_id
                where s.build_id = v_build and s.cafe_id = p.id and l.cafe_id is null)
        on conflict (id) do nothing;
        get diagnostics v_cafes_inserted = row_count;

        -- Only the empty link is filled; a live row's name, confidence and raw stay.
        update cafe_sources l set cafe_id = s.cafe_id, updated_at = now()
        from places_build_sources s
        where s.build_id = v_build and l.source = s.source and l.source_id = s.source_id
            and l.cafe_id is null
            and exists (select 1 from cafes c where c.id = s.cafe_id);
        get diagnostics v_sources_updated = row_count;

        -- Rows of a cafe that is not live (no name, or not inserted above) are left out.
        insert into cafe_sources (cafe_id, source, source_id, name, confidence, raw)
        select s.cafe_id, s.source, s.source_id, s.name, s.confidence, s.raw
        from places_build_sources s
        where s.build_id = v_build
            and (s.cafe_id is null or exists (select 1 from cafes c where c.id = s.cafe_id))
        on conflict (source, source_id) do nothing;
        get diagnostics v_sources_inserted = row_count;

        insert into cafe_field_sources (
            cafe_id, field, value, source, source_record_id, fetched_at, harvest_request_id,
            notes)
        select
            f.cafe_id, f.field, f.value, f.source, f.source_record_id, f.fetched_at,
            f.harvest_request_id, f.notes
        from places_build_field_sources f
        where f.build_id = v_build and exists (select 1 from cafes c where c.id = f.cafe_id)
        on conflict (cafe_id, field, source) do nothing;
        get diagnostics v_fields_inserted = row_count;

        insert into cafe_match_reviews (
            source, source_id, candidate_cafe_id, score, reasons, status)
        select r.source, r.source_id, r.candidate_cafe_id, r.score, r.reasons, r.status
        from places_build_reviews r
        where r.build_id = v_build
            and exists (
                select 1 from cafe_sources l
                where l.source = r.source and l.source_id = r.source_id)
            and (r.candidate_cafe_id is null
                 or exists (select 1 from cafes c where c.id = r.candidate_cafe_id))
        on conflict (source, source_id, candidate_cafe_id) do nothing;
        get diagnostics v_reviews_inserted = row_count;

        -- Anything but an explicit false is a dry run. The counts survive the rollback.
        if dry_run is not false then
            raise exception using errcode = 'DR473';
        end if;
    exception when sqlstate 'DR473' then
        null;
    end;

    return jsonb_build_object(
        'counts', jsonb_build_object(
            'cafes', jsonb_build_object(
                'inserted', v_cafes_inserted, 'updated', v_cafes_updated,
                'deleted', 0, 'id_conflicts', 0),
            'cafe_sources', jsonb_build_object(
                'inserted', v_sources_inserted, 'updated', v_sources_updated,
                'deleted', 0, 'id_conflicts', jsonb_array_length(v_conflicts)),
            'cafe_field_sources', jsonb_build_object(
                'inserted', v_fields_inserted, 'updated', 0, 'deleted', 0, 'id_conflicts', 0),
            'cafe_match_reviews', jsonb_build_object(
                'inserted', v_reviews_inserted, 'updated', 0, 'deleted', 0, 'id_conflicts', 0)),
        'id_conflicts', v_conflicts);
end;
$$;

comment on function public.places_publish(uuid, boolean) is
    'Task 473: merge one places build into the live tables without removing rows; dry_run rolls back.';

revoke all on function public.places_publish(uuid, boolean) from public, anon, authenticated;
grant execute on function public.places_publish(uuid, boolean) to service_role;
