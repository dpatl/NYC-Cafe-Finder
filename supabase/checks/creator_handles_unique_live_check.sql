-- Task 372 live check: run by the validator with execute_sql on project uxyvxepuscjnqdboptzg,
-- block 0 BEFORE and blocks 1 to 7 AFTER the orchestrator has run apply_migration
-- `creator_handles_unique` with the owner watching. Run each numbered block as its own
-- execute_sql call. Blocks 0 to 5 only read. Blocks 6 and 7 are DO blocks that write inside
-- the block and ALWAYS end by raising an exception, so every write is rolled back: the
-- expected result is an ERROR whose message starts with `T372 LIVE CHECK OK`. A message
-- starting with `T372 LIVE CHECK FAILED` names what is wrong. Nothing survives either way,
-- except that identity sequences are not transactional: blocks 6 and 7 use up a few ids of
-- content_creators and documents (gaps only; no row is left behind).
--
-- Facts on 2026-12-29 (before): 20 creators, no handle repeated on a platform (case
-- insensitive); 338 documents, 66 tiktok documents with creator_id null, none of whose
-- account_handle matches a creator handle, so the first link_creator_documents() call is
-- expected to link 0 rows live.

-- 0. Precondition (before AND after): handles repeated on a platform, ignoring case.
--    Expect 0 rows. Any row means create unique index will fail: stop and ask the owner.
select platform, lower(handle) as handle, array_agg(id order by id) as creator_ids
from (
  select id, 'tiktok' as platform, tiktok_handle as handle from public.content_creators
  union all
  select id, 'instagram', instagram_handle from public.content_creators
  union all
  select id, 'youtube', youtube_handle from public.content_creators
) h
where handle is not null
group by 1, 2
having count(*) > 1
order by 1, 2;

-- 0b. Rows 1-20 fingerprint (before AND after): expect the same md5 both times and
--     creators = 20 (the migration and the link change no creator row).
select count(*) as creators,
       md5(string_agg(to_jsonb(c)::text, ',' order by c.id)) as fingerprint
from public.content_creators c
where c.id between 1 and 20;

-- 1. Spec: list_migrations version and stored SQL; compare `statements` with the committed
--    supabase/migrations/<version>_creator_handles_unique.sql byte for byte.
select version, name, statements
from supabase_migrations.schema_migrations
where name = 'creator_handles_unique';

-- 2. Criterion 1: expect exactly 3 rows, one per platform column, each unique, partial
--    (`where <col> is not null`) and on lower(<col>).
select ix.indexrelid::regclass::text as index,
       ix.indisunique              as is_unique,
       pg_get_expr(ix.indexprs, ix.indrelid) as expression,
       pg_get_expr(ix.indpred, ix.indrelid)  as predicate
from pg_index ix
join pg_class i on i.oid = ix.indexrelid
where ix.indrelid = 'public.content_creators'::regclass
  and ix.indexprs is not null
order by 1;

-- 3. Criterion 5 and spec: expect one row: returns integer, security_definer false, anon
--    false, authenticated false, service_role true, public_holds false.
select p.oid::regprocedure::text                                as function,
       pg_get_function_result(p.oid)                            as returns,
       p.prosecdef                                              as security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE')          as anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  as service_role,
       exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               where a.grantee = 0)                              as public_holds
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname = 'link_creator_documents';

-- 4. Read-only preview (sweep): the documents the next call would link, with the creator
--    each would get. Expect 0 rows on 2026-12-29. Every row must have exactly one
--    candidate (`candidates` = 1); a document whose handle matches a creator on ANOTHER
--    platform must not appear.
select d.id, d.source_name, d.account_handle,
       array_agg(c.id order by c.id) as creator_ids,
       count(*)                      as candidates
from public.documents d
join public.content_creators c
  on lower(ltrim(d.account_handle, '@')) = lower(case d.source_name
       when 'tiktok' then c.tiktok_handle
       when 'instagram' then c.instagram_handle
       when 'youtube' then c.youtube_handle
     end)
where d.creator_id is null
group by 1, 2, 3
order by 1;

-- 5. Linked documents that disagree with their creator's handle for the platform (report
--    only; the function never changes a non-null creator_id). Expect 0 rows on 2026-12-29.
select d.id, d.source_name, d.account_handle, d.creator_id,
       case d.source_name when 'tiktok' then c.tiktok_handle
                          when 'instagram' then c.instagram_handle
                          when 'youtube' then c.youtube_handle end as creator_handle
from public.documents d
join public.content_creators c on c.id = d.creator_id
where d.source_name in ('tiktok', 'instagram', 'youtube')
  and lower(ltrim(coalesce(d.account_handle, ''), '@')) is distinct from lower(
        case d.source_name when 'tiktok' then c.tiktok_handle
                           when 'instagram' then c.instagram_handle
                           when 'youtube' then c.youtube_handle end)
order by 1;

-- 6. Criterion 1 on the live table, rolled back: a second creator whose handle differs
--    only in case is refused on each platform; two null handles are allowed. Expect
--    ERROR `T372 LIVE CHECK OK: unique per platform`.
do $$
declare
  failures text[] := '{}';
  col text;
  existing text;
begin
  insert into public.content_creators (name, youtube_handle)
  values ('t372 live check yt', 't372.live.check.yt');
  foreach col in array array['tiktok_handle', 'instagram_handle', 'youtube_handle'] loop
    execute format('select %I from public.content_creators where %I is not null'
                   ' order by id limit 1', col, col) into existing;
    begin
      execute format('insert into public.content_creators (name, %I) values ($1, $2)', col)
        using 't372 live check dup', upper(existing);
      failures := failures || (col || ': ' || upper(existing) || ' accepted');
    exception when unique_violation then
      null;
    end;
  end loop;
  insert into public.content_creators (name) values ('t372 live check null 1');
  insert into public.content_creators (name) values ('t372 live check null 2');
  if cardinality(failures) > 0 then
    raise exception 'T372 LIVE CHECK FAILED: %', array_to_string(failures, '; ');
  end if;
  raise exception 'T372 LIVE CHECK OK: unique per platform';
end;
$$;

-- 7. Criteria 3 and 4 on live data, rolled back: with creator 12 (tiktok 'stamped.by.ana')
--    and creator 15, three synthetic documents (a) tiktok '@Stamped.By.Ana' unlinked,
--    (b) the same handle linked to 15, (c) instagram 'stamped.by.ana' unlinked. Expect
--    ERROR `T372 LIVE CHECK OK: first call 1, second call 0` (1 assumes block 4 returned
--    0 rows; if it returned N rows, the first call is N + 1 and the message says so).
do $$
declare
  others integer;
  first_call integer;
  second_call integer;
  a_id bigint;
  b_id bigint;
  c_id bigint;
  a_creator bigint;
  b_creator bigint;
  c_creator bigint;
  before_fp text;
  after_fp text;
  creators_before text;
  creators_after text;
begin
  if not exists (select 1 from public.content_creators where id = 12
                 and lower(tiktok_handle) = 'stamped.by.ana') then
    raise exception 'T372 LIVE CHECK FAILED: creator 12 is not stamped.by.ana';
  end if;
  select count(distinct d.id) into others
  from public.documents d
  join public.content_creators c
    on lower(ltrim(d.account_handle, '@')) = lower(case d.source_name
         when 'tiktok' then c.tiktok_handle
         when 'instagram' then c.instagram_handle
         when 'youtube' then c.youtube_handle end)
  where d.creator_id is null;
  select md5(string_agg(to_jsonb(c)::text, ',' order by c.id)) into creators_before
  from public.content_creators c;
  insert into public.documents (source_type, source_name, url, account_handle, creator_id)
  values ('video', 'tiktok', 'https://t372.invalid/a', '@Stamped.By.Ana', null)
  returning id into a_id;
  insert into public.documents (source_type, source_name, url, account_handle, creator_id)
  values ('video', 'tiktok', 'https://t372.invalid/b', '@Stamped.By.Ana', 15)
  returning id into b_id;
  insert into public.documents (source_type, source_name, url, account_handle, creator_id)
  values ('video', 'instagram', 'https://t372.invalid/c', 'stamped.by.ana', null)
  returning id into c_id;
  first_call := public.link_creator_documents();
  select creator_id into a_creator from public.documents where id = a_id;
  select creator_id into b_creator from public.documents where id = b_id;
  select creator_id into c_creator from public.documents where id = c_id;
  select md5(string_agg(to_jsonb(d)::text, ',' order by d.id)) into before_fp
  from public.documents d;
  second_call := public.link_creator_documents();
  select md5(string_agg(to_jsonb(d)::text, ',' order by d.id)) into after_fp
  from public.documents d;
  select md5(string_agg(to_jsonb(c)::text, ',' order by c.id)) into creators_after
  from public.content_creators c;
  if first_call <> others + 1 or a_creator is distinct from 12 or b_creator <> 15
     or c_creator is not null or second_call <> 0 or before_fp <> after_fp
     or creators_before <> creators_after then
    raise exception 'T372 LIVE CHECK FAILED: others %, first %, a %, b %, c %, second %,'
                    ' documents unchanged %, creators unchanged %',
      others, first_call, a_creator, b_creator, c_creator, second_call,
      before_fp = after_fp, creators_before = creators_after;
  end if;
  raise exception 'T372 LIVE CHECK OK: first call %, second call %', first_call, second_call;
end;
$$;
