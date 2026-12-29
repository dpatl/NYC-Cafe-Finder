-- Task 275 live check: run by the validator with execute_sql on project uxyvxepuscjnqdboptzg,
-- before and AFTER the orchestrator has run apply_migration `default_privileges` with the
-- owner watching. Read-only: blocks 1 to 6 only read the catalog; block 7 creates objects
-- inside a transaction that is always rolled back. No role is altered, nothing is dropped.
-- Run each numbered block as its own execute_sql call.
--
-- Facts on 2026-12-29 (before): postgres is not a superuser and not a member of
-- supabase_admin, so `alter default privileges for role supabase_admin` is refused to it.
-- Criterion 1 is REQUIRED for defaclrole = postgres; supabase_admin rows are REPORTED in
-- block 2 (expected unchanged unless the migration could change them), never faked.

-- 0. Who is running this, and can it change supabase_admin's defaults? Expect
--    current_user = postgres, is_superuser = false, member_of_supabase_admin = false.
select current_user,
       (select rolsuper from pg_roles where rolname = current_user) as is_superuser,
       pg_has_role(current_user, 'supabase_admin', 'USAGE') as usage_of_supabase_admin,
       current_setting('server_version_num')::int as server_version_num;

-- 1. Criterion 3: list_migrations version and stored SQL; compare `statements` with the
--    committed supabase/migrations/<version>_default_privileges.sql.
select version, name, statements
from supabase_migrations.schema_migrations
where name = 'default_privileges';

-- 2. Criterion 1 (sweep): every insert/update/delete/truncate (a/w/d/D) that a default ACL
--    in schema public still gives anon or authenticated.
--    REQUIRED: 0 rows with owner = 'postgres'.
--    REPORTED: rows with owner = 'supabase_admin' (postgres cannot alter them; before the
--    migration the r rows grant a, w, d, D and the S rows grant w). Copy them into the PR.
--    `extra` lists x/t/m (references, trigger, maintain) and is expected empty for postgres.
select d.defaclrole::regrole::text                                  as owner,
       d.defaclobjtype                                              as objtype,
       g.rolname                                                    as grantee,
       string_agg(a.privilege_type, ', ' order by a.privilege_type)
         filter (where a.privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'))
                                                                    as criterion_1_writes,
       string_agg(a.privilege_type, ', ' order by a.privilege_type)
         filter (where a.privilege_type in ('REFERENCES', 'TRIGGER', 'MAINTAIN'))
                                                                    as extra
from pg_default_acl d
cross join lateral aclexplode(d.defaclacl) a
join pg_roles g on g.oid = a.grantee and g.rolname in ('anon', 'authenticated')
where d.defaclnamespace = 'public'::regnamespace
group by 1, 2, 3
having bool_or(a.privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                                    'REFERENCES', 'TRIGGER', 'MAINTAIN'))
order by 1, 2, 3;

-- 3. Spec: service_role keeps its default privileges. Expect, for owner postgres, r with
--    every table privilege, S with USAGE, SELECT, UPDATE and f with EXECUTE (as before).
select d.defaclrole::regrole::text as owner, d.defaclobjtype as objtype,
       string_agg(a.privilege_type, ', ' order by a.privilege_type) as privileges
from pg_default_acl d
cross join lateral aclexplode(d.defaclacl) a
join pg_roles g on g.oid = a.grantee and g.rolname = 'service_role'
where d.defaclnamespace = 'public'::regnamespace
group by 1, 2
order by 1, 2;

-- 4. Criterion 5 (sweep): every write privilege anon/authenticated still hold on a public
--    view. Expect 0 rows. MAINTAIN (PostgreSQL 17) is included and also expected absent.
select r.rolname, c.relname, p.priv
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
cross join (values ('anon'), ('authenticated')) as r(rolname)
cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'),
                   ('TRIGGER'), ('MAINTAIN')) as p(priv)
where c.relkind in ('v', 'm')
  and (p.priv <> 'MAINTAIN' or current_setting('server_version_num')::int >= 170000)
  and has_table_privilege(r.rolname, c.oid, p.priv)
order by 1, 2, 3;

-- 5. Criterion 5, second half: SELECT on views unchanged. Expect 10 rows per role, all
--    true (attribute_evidence, cafe_field_provenance and the eight factory_* views), the
--    same as before the migration.
select r.rolname, c.relname, has_table_privilege(r.rolname, c.oid, 'SELECT') as can_select
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
cross join (values ('anon'), ('authenticated'), ('service_role')) as r(rolname)
where c.relkind = 'v'
order by 1, 2;

-- 6. Criterion 6: expect anon false, authenticated false, service_role true, public_holds
--    false. refresh_cafe_profiles() stays anon false, authenticated false, service_role true.
select p.oid::regprocedure::text as function,
       has_function_privilege('anon', p.oid, 'EXECUTE')          as anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  as service_role,
       exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               where a.grantee = 0)                              as public_holds
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('trace_cafe', 'refresh_cafe_profiles')
order by 1;

-- 6b. Criterion 7 (sweep): every privilege anon/authenticated still hold on an EXISTING
--     sequence in schema public (identity sequences included). Expect 0 rows. Before the
--     migration this returns 78 rows (13 sequences x 2 roles x USAGE, SELECT, UPDATE).
select r.rolname, c.relname, p.priv
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
cross join (values ('anon'), ('authenticated')) as r(rolname)
cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) as p(priv)
where c.relkind = 'S'
  and has_sequence_privilege(r.rolname, c.oid, p.priv)
order by 1, 2, 3;

-- 6c. Criterion 7, second half: service_role unchanged. Expect 13 rows, every column true
--     (the same as before the migration), and sequences = 13.
select c.relname,
       has_sequence_privilege('service_role', c.oid, 'USAGE')  as usage,
       has_sequence_privilege('service_role', c.oid, 'SELECT') as can_select,
       has_sequence_privilege('service_role', c.oid, 'UPDATE') as can_update,
       count(*) over ()                                         as sequences
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
order by 1;

-- 7. Criterion 2: objects created by postgres in a rolled-back transaction. The last select
--    returns one row per role and object; expect every write column false for anon and
--    authenticated, and true for service_role. Nothing survives the rollback; run
--    `select to_regclass('public.t275_live_check')` afterwards and expect null.
begin;
create table public.t275_live_check (
  id bigint generated always as identity primary key,
  x text
);
create view public.t275_live_check_v with (security_invoker = true) as
  select id, x from public.t275_live_check;
select r.rolname,
       o.obj,
       has_table_privilege(r.rolname, o.obj, 'INSERT')     as can_insert,
       has_table_privilege(r.rolname, o.obj, 'UPDATE')     as can_update,
       has_table_privilege(r.rolname, o.obj, 'DELETE')     as can_delete,
       has_table_privilege(r.rolname, o.obj, 'TRUNCATE')   as can_truncate,
       has_table_privilege(r.rolname, o.obj, 'REFERENCES') as can_references,
       has_table_privilege(r.rolname, o.obj, 'TRIGGER')    as can_trigger,
       case when current_setting('server_version_num')::int >= 170000
            then has_table_privilege(r.rolname, o.obj, 'MAINTAIN') end as can_maintain,
       has_sequence_privilege(r.rolname,
                              pg_get_serial_sequence('public.t275_live_check', 'id'),
                              'UPDATE')                     as can_setval
from (values ('anon'), ('authenticated'), ('service_role')) as r(rolname)
cross join (values ('public.t275_live_check'), ('public.t275_live_check_v')) as o(obj)
order by 1, 2;
rollback;
