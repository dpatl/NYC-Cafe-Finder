-- Task 374 live check: run by the validator with execute_sql on project uxyvxepuscjnqdboptzg,
-- blocks 0 and 0b BEFORE and blocks 0 to 7 AFTER the orchestrator has run apply_migration
-- `creator_candidates` with the owner watching. Run each numbered block as its own
-- execute_sql call. Blocks 0 to 5 only read. Blocks 6 and 7 are DO blocks that write inside
-- the block and ALWAYS end by raising an exception, so every write is rolled back: the
-- expected result is an ERROR whose message starts with `T374 LIVE CHECK OK`. A message
-- starting with `T374 LIVE CHECK FAILED` names what is wrong. Nothing survives either way,
-- except that the identity sequence of creator_candidates is not transactional: block 6 uses
-- up a few ids (gaps only; no row is left behind).
--
-- Facts on 2026-12-29 (before): creator_candidates does not exist; 55 creators (1-20 seeded
-- 2026-11-27, 21-55 added by task 373); postgres is a member of anon and authenticated, so
-- block 7 can act as them. Out of scope for this task: running discover or promote.sql on
-- live data, so creator_candidates is expected empty and content_creators unchanged.

-- 0. Before AND after: does the table exist, and how many creators are there?
--    Expect (false, 55) before and (true, 55) after.
select to_regclass('public.creator_candidates') is not null as table_exists,
       (select count(*) from public.content_creators) as creators;

-- 0b. Rows 1-55 fingerprint (before AND after): expect the same md5 both times and
--     creators = 55 (the migration changes no creator row).
select count(*) as creators,
       md5(string_agg(to_jsonb(c)::text, ',' order by c.id)) as fingerprint
from public.content_creators c
where c.id between 1 and 55;

-- 1. Spec: list_migrations version and stored SQL; compare `statements` with the committed
--    supabase/migrations/<version>_creator_candidates.sql byte for byte.
select version, name, statements
from supabase_migrations.schema_migrations
where name = 'creator_candidates';

-- 2. Spec: the columns. Expect 13 rows in this order: id bigint NO, platform text NO,
--    handle text NO, display_name text YES, score numeric(4,3) NO, score_parts jsonb NO,
--    sources ARRAY (text[]) NO, evidence text NO, evidence_urls jsonb NO default '[]',
--    status text NO default 'candidate', creator_id bigint YES, first_seen_at and
--    last_scored_at timestamp with time zone, default now().
select column_name,
       data_type,
       udt_name,
       numeric_precision,
       numeric_scale,
       is_nullable,
       column_default,
       is_identity
from information_schema.columns
where table_schema = 'public'
  and table_name = 'creator_candidates'
order by ordinal_position;

-- 3. Criterion 1: constraints. Expect a primary key (p), UNIQUE (platform, handle) (u), a
--    foreign key creator_id -> content_creators(id) (f) and checks (c) on platform
--    ('tiktok', 'instagram', 'youtube'), score (0..1) and status ('candidate', 'promoted',
--    'rejected').
select conname, contype, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.creator_candidates'::regclass
order by contype, conname;

-- 4. Criterion 1 and spec: who may touch it. Expect one row: rls_enabled true, policies 0,
--    client_privileges {} (nothing for anon or authenticated on the table or its sequence),
--    service_role_select true.
select c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
       array(
         select r || ':' || p
         from unnest(array['anon', 'authenticated']) r,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                           'TRIGGER']) p
         where has_table_privilege(r, c.oid, p)
         union all
         select r || ':sequence ' || p
         from unnest(array['anon', 'authenticated']) r,
              unnest(array['USAGE', 'SELECT', 'UPDATE']) p
         where pg_get_serial_sequence('public.creator_candidates', 'id') is not null
           and has_sequence_privilege(
                 r, pg_get_serial_sequence('public.creator_candidates', 'id'), p)
         order by 1
       ) as client_privileges,
       has_table_privilege('service_role', c.oid, 'SELECT') as service_role_select
from pg_class c
where c.oid = 'public.creator_candidates'::regclass;

-- 5. Out of scope: nothing loaded yet. Expect candidates = 0.
select count(*) as candidates from public.creator_candidates;

-- 6. Criterion 1: the constraints hold. Inserts inside the block, then always raises.
--    Expect ERROR `T374 LIVE CHECK OK: constraints`.
do $$
declare
    failures text := '';
    row_status text;
    row_urls jsonb;
begin
    insert into public.creator_candidates (platform, handle, score, score_parts, sources, evidence)
    values ('tiktok', 't374_live_check_abc', 0.5, '{}'::jsonb, array['documents'], 'live check');

    select status, evidence_urls into row_status, row_urls
    from public.creator_candidates where platform = 'tiktok' and handle = 't374_live_check_abc';
    if row_status is distinct from 'candidate' then
        failures := failures || 'status default is ' || coalesce(row_status, 'null') || '; ';
    end if;
    if row_urls is distinct from '[]'::jsonb then
        failures := failures || 'evidence_urls default is ' || coalesce(row_urls::text, 'null') || '; ';
    end if;

    begin
        insert into public.creator_candidates (platform, handle, score, score_parts, sources, evidence)
        values ('tiktok', 't374_live_check_abc', 0.5, '{}'::jsonb, array['documents'], 'dup');
        failures := failures || 'duplicate (tiktok, handle) accepted; ';
    exception when unique_violation then null;
    end;

    begin
        insert into public.creator_candidates (platform, handle, score, score_parts, sources, evidence)
        values ('twitter', 't374_live_check_tw', 0.5, '{}'::jsonb, array['documents'], 'x');
        failures := failures || 'platform twitter accepted; ';
    exception when check_violation then null;
    end;

    begin
        insert into public.creator_candidates (platform, handle, score, score_parts, sources, evidence)
        values ('tiktok', 't374_live_check_hi', 1.2, '{}'::jsonb, array['documents'], 'x');
        failures := failures || 'score 1.2 accepted; ';
    exception when check_violation then null;
    end;

    begin
        insert into public.creator_candidates (platform, handle, score, score_parts, sources, evidence)
        values ('tiktok', 't374_live_check_lo', -0.001, '{}'::jsonb, array['documents'], 'x');
        failures := failures || 'score -0.001 accepted; ';
    exception when check_violation then null;
    end;

    begin
        insert into public.creator_candidates
            (platform, handle, score, score_parts, sources, evidence, status)
        values ('tiktok', 't374_live_check_st', 0.5, '{}'::jsonb, array['documents'], 'x', 'deleted');
        failures := failures || 'status deleted accepted; ';
    exception when check_violation then null;
    end;

    begin
        insert into public.creator_candidates (platform, handle, score, score_parts, sources, evidence)
        values ('instagram', 't374_live_check_abc', 1, '{}'::jsonb, array['documents'], 'x');
    exception when others then
        failures := failures || 'same handle on instagram refused (' || sqlstate || '); ';
    end;

    if failures = '' then
        raise exception 'T374 LIVE CHECK OK: constraints';
    end if;
    raise exception 'T374 LIVE CHECK FAILED: %', failures;
end;
$$;

-- 7. Criterion 1: anon and authenticated can neither read nor write. Each attempt runs as
--    that role in a sub-block that is rolled back. Expect ERROR
--    `T374 LIVE CHECK OK: clients refused`.
do $$
declare
    failures text := '';
    who text;
begin
    foreach who in array array['anon', 'authenticated'] loop
        begin
            execute format('set local role %I', who);
            perform count(*) from public.creator_candidates;
            raise exception using errcode = 'T3740', message = who || ' can select';
        exception
            when insufficient_privilege then null;
            when sqlstate 'T3740' then failures := failures || sqlerrm || '; ';
        end;
        begin
            execute format('set local role %I', who);
            insert into public.creator_candidates (platform, handle, score, score_parts, sources, evidence)
            values ('tiktok', 't374_live_check_client', 0.5, '{}'::jsonb, array['documents'], 'x');
            raise exception using errcode = 'T3740', message = who || ' can insert';
        exception
            when insufficient_privilege then null;
            when sqlstate 'T3740' then failures := failures || sqlerrm || '; ';
        end;
        begin
            execute format('set local role %I', who);
            update public.creator_candidates set status = 'rejected';
            raise exception using errcode = 'T3740', message = who || ' can update';
        exception
            when insufficient_privilege then null;
            when sqlstate 'T3740' then failures := failures || sqlerrm || '; ';
        end;
        begin
            execute format('set local role %I', who);
            delete from public.creator_candidates;
            raise exception using errcode = 'T3740', message = who || ' can delete';
        exception
            when insufficient_privilege then null;
            when sqlstate 'T3740' then failures := failures || sqlerrm || '; ';
        end;
    end loop;

    if failures = '' then
        raise exception 'T374 LIVE CHECK OK: clients refused';
    end if;
    raise exception 'T374 LIVE CHECK FAILED: %', failures;
end;
$$;
