-- Task 272 live check: run by the validator with execute_sql on project uxyvxepuscjnqdboptzg
-- AFTER the orchestrator has run apply_migration `viewer_select_policies` with the owner
-- watching. Read-only: every role test runs inside a transaction that is rolled back.
-- Run each numbered block as its own execute_sql call.

-- 0. BEFORE apply_migration (criterion 8): record the service-role row counts. Run again
--    after; the two results must be identical.
select (select count(*) from public.cafes)              as cafes,
       (select count(*) from public.cafe_mentions)      as cafe_mentions,
       (select count(*) from public.documents)          as documents,
       (select count(*) from public.content_creators)   as content_creators,
       (select count(*) from public.cafe_match_reviews) as cafe_match_reviews,
       (select count(*) from public.cafe_sources)       as cafe_sources,
       (select count(*) from public.cafe_profiles)      as cafe_profiles;

-- 1. Criterion 1: the version list_migrations reports must equal the committed file's
--    14-digit prefix, and the stored SQL must equal the file.
-- Compare `statements` with the committed file text (ignoring trailing whitespace).
select version, name, statements
from supabase_migrations.schema_migrations
where name = 'viewer_select_policies';

-- 2. Criterion 2 and the extra criterion: every public policy. Expect exactly six rows:
--    <t>_viewer_select, SELECT, {anon,authenticated}, true for cafe_match_reviews,
--    cafe_mentions, cafes, content_creators, documents; and cafe_profiles_read_linked
--    (SELECT, {anon,authenticated}, linked) unchanged. No row for cafe_sources, and none
--    with cmd in INSERT/UPDATE/DELETE/ALL.
select tablename, policyname, cmd, roles, qual
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

-- 3. Criterion 5 (sweep): every write privilege the client roles still hold on a public base
--    table. Expect 0 rows.
select r.rolname, c.relname, p.priv
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
cross join (values ('anon'), ('authenticated')) as r(rolname)
cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(priv)
where c.relkind in ('r', 'p')
  and has_table_privilege(r.rolname, c.oid, p.priv)
order by 1, 2, 3;

-- 4. Criterion 7 (sweep): every column the client roles can select on documents and
--    cafe_match_reviews. Expect, for each role, exactly the 11 documents columns id,
--    source_type, source_name, url, creator_id, title, published_at, collected_at,
--    media_kind, account_handle, account_url and the 7 cafe_match_reviews columns id,
--    source, source_id, candidate_cafe_id, score, reasons, status.
select r.rolname, a.table_name, string_agg(a.column_name, ', ' order by a.ordinal_position)
from information_schema.columns a
cross join (values ('anon'), ('authenticated')) as r(rolname)
where a.table_schema = 'public'
  and a.table_name in ('documents', 'cafe_match_reviews')
  and has_column_privilege(r.rolname, format('public.%I', a.table_name), a.column_name, 'SELECT')
group by 1, 2
order by 1, 2;

-- Note: criterion 6 says "returns 0"; with all grants revoked anon gets SQLSTATE 42501
-- (permission denied) instead, which is stricter. Both are accepted below.
-- 5. Criteria 3, 4, 6, 7 as anon (repeat with `authenticated` in place of `anon`). Raises
--    an exception naming the first failed check; on success the last select returns
--    'task 272 live check passed'. Everything is rolled back.
begin;
do $$
declare
  t text;
begin
  -- Service-role counts first, in the same session (criterion 3).
  foreach t in array array['cafes', 'cafe_mentions', 'documents', 'content_creators',
                           'cafe_match_reviews', 'cafe_profiles']
  loop
    execute format('select set_config(%L, (select count(*) from public.%I)::text, true)',
                   't272.' || t, t);
  end loop;
  perform set_config('t272.linked_profiles',
                     (select count(*) from public.cafe_profiles where linked)::text, true);
end $$;
set local role anon;
do $$
declare
  t text;
  n bigint;
  ok boolean;
begin
  -- Criterion 3: the viewer tables read in full.
  select count(*) into n from public.cafes;
  if n < 4648 then raise exception 'C3: anon sees % cafes (< 4648)', n; end if;
  foreach t in array array['cafes', 'cafe_mentions', 'documents', 'content_creators',
                           'cafe_match_reviews']
  loop
    execute format('select count(*) from public.%I', t) into n;
    if n::text <> current_setting('t272.' || t) then
      raise exception 'C3: anon count on % is %, service role %', t, n, current_setting('t272.' || t);
    end if;
  end loop;

  -- Criterion 4: writes fail with 42501 (insufficient_privilege). A write that succeeds
  -- raises P0001, which the handler does not catch, so the block fails.
  begin
    insert into public.cafes (name) values ('x');
    raise exception 'C4: insert into cafes succeeded as anon';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.cafe_mentions set sentiment = sentiment
      where id = (select min(id) from public.cafe_mentions);
    raise exception 'C4: update cafe_mentions succeeded as anon';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.documents where id = (select min(id) from public.documents);
    raise exception 'C4: delete from documents succeeded as anon';
  exception when insufficient_privilege then null;
  end;
  foreach t in array array['cafes', 'cafe_mentions', 'documents', 'content_creators',
                           'cafe_match_reviews', 'cafe_sources']
  loop
    begin
      execute format('truncate public.%I cascade', t);
      raise exception 'C4: truncate % succeeded as anon', t;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Criterion 6: service-only tables read 0 rows or are denied; cafe_profiles unchanged.
  foreach t in array array['factory_events', 'factory_opportunities', 'factory_plan_reports',
                           'factory_runs', 'factory_task_deps', 'factory_tasks',
                           'harvest_requests', '_cafes_raw', 'cafe_sources',
                           'cafe_field_sources']
  loop
    begin
      execute format('select count(*) from public.%I', t) into n;
      if n <> 0 then raise exception 'C6: anon reads % rows of %', n, t; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  select count(*) into n from public.cafe_profiles;
  if n::text <> current_setting('t272.linked_profiles') then
    raise exception 'C6: anon sees % cafe_profiles rows, expected % (linked)',
      n, current_setting('t272.linked_profiles');
  end if;

  -- Criterion 7: hidden columns are denied, the viewer's columns are not.
  foreach t in array array['select body from public.documents limit 1',
                           'select raw_meta from public.documents limit 1',
                           'select content_hash from public.documents limit 1',
                           'select harvest_request_id from public.documents limit 1',
                           'select processed_at from public.documents limit 1',
                           'select created_at from public.cafe_match_reviews limit 1',
                           'select resolved_at from public.cafe_match_reviews limit 1']
  loop
    begin
      execute t;
      raise exception 'C7: succeeded as anon: %', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform id, source_type, source_name, url, creator_id, title, published_at, collected_at,
          media_kind, account_handle, account_url
    from public.documents order by id limit 5;
  perform id, source, source_id, candidate_cafe_id, score, reasons, status
    from public.cafe_match_reviews
    where status = 'pending' and candidate_cafe_id is not null order by id limit 5;
end $$;
select 'task 272 live check passed' as result;
rollback;

-- 6. Criterion 0 again (after) must match block 0; then criterion 10 and the extra
--    criterion: run the `healthcheck` step with the service key (GitHub Actions
--    workflow_dispatch on pipeline.yml, step=healthcheck) and confirm ok=true with a
--    cafe_sources count above 0.
