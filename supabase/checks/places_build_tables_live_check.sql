-- Task 467 live check: run by the validator with execute_sql on project uxyvxepuscjnqdboptzg,
-- block 0 BEFORE and blocks 0 to 6 AFTER apply_migration `places_build_tables`. This file is
-- not strictly read-only: blocks 0 to 4 only read, but blocks 5 and 6 are write-capable `DO`
-- blocks that ALWAYS end by raising an exception, so they always roll back. Run each numbered
-- block as its own execute_sql call. For blocks 5 and 6 an ERROR starting with
-- `T467 LIVE CHECK OK` is the pass result; one starting with `T467 LIVE CHECK FAILED` names
-- what is wrong.

-- 0. Criterion 5: counts and fingerprints. Expect the same row before and after (planning
--    time: 4648 / 10316 / 30508 / 4868; other work may have changed it since).
select (select count(*) from public.cafes) as cafes,
       (select count(*) from public.cafe_sources) as cafe_sources,
       (select count(*) from public.cafe_field_sources) as cafe_field_sources,
       (select count(*) from public.cafe_match_reviews) as cafe_match_reviews,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafes t) as cafes_md5,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafe_sources t) as sources_md5,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafe_field_sources t) as fields_md5,
       (select md5(string_agg(md5(t::text), '' order by id)) from public.cafe_match_reviews t) as reviews_md5;

-- 1. Criterion 1: version and stored SQL; compare `statements` byte for byte with the
--    committed supabase/migrations/<version>_places_build_tables.sql.
select version, name, statements
from supabase_migrations.schema_migrations
where name = 'places_build_tables';

-- 2. Criterion 1: columns. Expect the ten tables with the spec's columns.
select table_name,
       string_agg(column_name || ' ' || data_type || case is_nullable when 'NO' then ' not null' else '' end
                  || coalesce(' default ' || column_default, ''), ', ' order by ordinal_position) as columns
from information_schema.columns
where table_schema = 'public'
  and table_name in ('dohmh_places', 'overture_places', 'osm_places', 'cafe_identity',
                     'match_decisions', 'cafe_overrides', 'places_build_cafes',
                     'places_build_sources', 'places_build_field_sources', 'places_build_reviews')
group by table_name
order by table_name;

-- 3. Criteria 2 and 3: constraints of the landing and state tables.
select conrelid::regclass as table_name, contype, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('public.dohmh_places'::regclass, 'public.overture_places'::regclass,
                   'public.osm_places'::regclass, 'public.cafe_identity'::regclass,
                   'public.match_decisions'::regclass, 'public.cafe_overrides'::regclass)
order by 1, 2, 3;

-- 4. Criterion 4: expect ten rows, each rls_enabled true, policies 0, client_privileges {},
--    service_role_all true.
select c.relname,
       c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname) as policies,
       array(
         select r || ':' || p
         from unnest(array['anon', 'authenticated']) r,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                           'TRIGGER']) p
         where has_table_privilege(r, c.oid, p)
         order by 1
       ) as client_privileges,
       has_table_privilege('service_role', c.oid, 'SELECT')
         and has_table_privilege('service_role', c.oid, 'INSERT')
         and has_table_privilege('service_role', c.oid, 'UPDATE')
         and has_table_privilege('service_role', c.oid, 'DELETE') as service_role_all
from pg_class c
where c.oid in ('public.dohmh_places'::regclass, 'public.overture_places'::regclass,
                'public.osm_places'::regclass, 'public.cafe_identity'::regclass,
                'public.match_decisions'::regclass, 'public.cafe_overrides'::regclass,
                'public.places_build_cafes'::regclass, 'public.places_build_sources'::regclass,
                'public.places_build_field_sources'::regclass,
                'public.places_build_reviews'::regclass)
order by c.relname;

-- 5. Criteria 2 and 3: the constraints hold. Expect ERROR `T467 LIVE CHECK OK: constraints`.
do $$
declare
    failures text := '';
    bad text;
begin
    insert into public.cafe_identity (source, source_id, cafe_id) values ('osm', 't467-live', 1);
    begin
        insert into public.cafe_identity (source, source_id, cafe_id) values ('osm', 't467-live', 2);
        failures := failures || 'duplicate identity key accepted; ';
    exception when unique_violation then null;
    end;
    foreach bad in array array['work_friendly', 'chain'] loop
        begin
            insert into public.cafe_overrides (cafe_id, field, value, reason)
            values (1, bad, 'x', 'T467 live check');
            failures := failures || 'override field ' || bad || ' accepted; ';
        exception when check_violation then null;
        end;
    end loop;
    begin
        insert into public.match_decisions (source, source_id, candidate_cafe_id, decision)
        values ('osm', 't467-live', 1, 'pending');
        failures := failures || 'decision pending accepted; ';
    exception when check_violation then null;
    end;
    insert into public.match_decisions (source, source_id, candidate_cafe_id, decision)
    values ('osm', 't467-live', 1, 'rejected'), ('osm', 't467-live', 2, 'merged'),
           ('osm', 't467-live', null, 'new');
    begin
        insert into public.match_decisions (source, source_id, candidate_cafe_id, decision)
        values ('osm', 't467-live', 1, 'merged');
        failures := failures || 'second decision for one candidate accepted; ';
    exception when unique_violation then null;
    end;
    begin
        insert into public.match_decisions (source, source_id, candidate_cafe_id, decision)
        values ('osm', 't467-live', null, 'new');
        failures := failures || 'second null candidate accepted; ';
    exception when unique_violation then null;
    end;
    if failures = '' then
        raise exception 'T467 LIVE CHECK OK: constraints';
    end if;
    raise exception 'T467 LIVE CHECK FAILED: %', failures;
end;
$$;

-- 6. Criterion 4: anon and authenticated cannot read any table. A select that returns 0 rows
--    also passes the criterion, but the revoke should refuse it, so it is reported here.
--    Expect ERROR `T467 LIVE CHECK OK: clients refused`.
do $$
declare
    failures text := '';
    who text;
    tbl text;
begin
    foreach who in array array['anon', 'authenticated'] loop
        foreach tbl in array array['dohmh_places', 'overture_places', 'osm_places',
                                   'cafe_identity', 'match_decisions', 'cafe_overrides',
                                   'places_build_cafes', 'places_build_sources',
                                   'places_build_field_sources', 'places_build_reviews'] loop
            begin
                execute format('set local role %I', who);
                execute format('select count(*) from public.%I', tbl);
                raise exception using errcode = 'T4670', message = who || ' can select ' || tbl;
            exception
                when insufficient_privilege then null;
                when sqlstate 'T4670' then failures := failures || sqlerrm || '; ';
            end;
        end loop;
    end loop;
    if failures = '' then
        raise exception 'T467 LIVE CHECK OK: clients refused';
    end if;
    raise exception 'T467 LIVE CHECK FAILED: %', failures;
end;
$$;
