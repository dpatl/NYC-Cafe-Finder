-- Opportunity 6 done criteria, measured on live data (task 206). Read-only: selects only.
-- "Active linked mention": superseded_at is null and cafe_id is not null.
-- "Confirmed": also needs_review = false. Rule v1: true when yes > limited + no.
-- Fixed literals below record the live baseline taken just before the first run of the
-- work_friendly refresh: 4376 null, 272 true, 0 false. That first run wrote its rows at
-- 2026-12-28 02:53:06.173131+00; it ran during task 205's verification, not under task 206.

-- done criterion 1: one profile row per cafe with an active linked mention
with linked_cafes as (
    select distinct cafe_id
    from public.cafe_mentions
    where superseded_at is null and cafe_id is not null
)
select (select count(*) from linked_cafes) as cafes_with_active_linked_mention,
       (select count(*) from public.cafe_profiles where linked) as linked_profiles,
       (select count(*) from linked_cafes l
         where not exists (select 1 from public.cafe_profiles p
                           where p.cafe_id = l.cafe_id and p.linked)) as cafes_missing_profile,
       (select count(*) from public.cafe_profiles p
         where p.linked
           and not exists (select 1 from linked_cafes l where l.cafe_id = p.cafe_id))
           as profiles_without_mention;

-- every attribute carries a value, an agreeing count and a conflicting count
select count(*) as profile_attributes,
       count(*) filter (where not (e.value ? 'value' and e.value ? 'agree'
                                   and e.value ? 'conflict')) as attributes_missing_a_field
from public.cafe_profiles p
cross join lateral jsonb_each(p.attributes) e
where p.linked;

-- done criterion 2: violators (confirmed laptop fact, but work_friendly unset, not the
-- rule's value, or not recorded as set from mentions)
with evidence as (
    select cafe_id,
           count(distinct document_id)
               filter (where attributes -> 'laptop_friendly' ->> 'value' = 'yes') as yes,
           count(distinct document_id)
               filter (where attributes -> 'laptop_friendly' ->> 'value' = 'limited') as limited,
           count(distinct document_id)
               filter (where attributes -> 'laptop_friendly' ->> 'value' = 'no'
                          or attributes -> 'laptop_policy' ->> 'value' = 'no_laptops') as no
    from public.cafe_mentions
    where superseded_at is null and cafe_id is not null and not needs_review
      and (attributes -> 'laptop_friendly' ->> 'value' in ('yes', 'limited', 'no')
           or attributes -> 'laptop_policy' ->> 'value' = 'no_laptops')
    group by cafe_id
)
select count(*) as cafes_with_confirmed_fact,
       count(*) filter (
           where c.work_friendly is null
              or c.work_friendly is distinct from (e.yes > e.limited + e.no)
              or p.work_friendly is distinct from c.work_friendly
              or p.work_friendly_source is distinct from 'mentions'
       ) as violators
from evidence e
join public.cafes c on c.id = e.cafe_id
left join public.cafe_profiles p on p.cafe_id = e.cafe_id;

-- seed values not overwritten without evidence. A violator is a false
-- cafe (none existed before) whose profile does not show no + limited >= yes from mentions.
select count(*) as false_cafes,
       count(*) filter (
           where p.work_friendly_source is distinct from 'mentions'
              or coalesce((p.work_friendly_evidence ->> 'no')::int
                          + (p.work_friendly_evidence ->> 'limited')::int
                          < (p.work_friendly_evidence ->> 'yes')::int, true)
              or coalesce((p.work_friendly_evidence ->> 'no')::int
                          + (p.work_friendly_evidence ->> 'limited')::int = 0, true)
       ) as violators
from public.cafes c
left join public.cafe_profiles p on p.cafe_id = c.id
where c.work_friendly = false;

-- the 272 seed-true cafes are still true and untouched. They are the
-- true cafes not written by the first run; the baseline hash of id:updated_at over them
-- was 0d1e1e61beb6155d3339e0fa3d840191.
select count(*) as true_cafes_not_written_by_first_run,
       md5(string_agg(id || ':' || updated_at, ',' order by id)) as id_updated_at_md5
from public.cafes
where work_friendly and updated_at is distinct from timestamptz '2026-12-28 02:53:06.173131+00';

-- done criterion 3: null count fell by the number of newly set cafes; false is used
select count(*) filter (where work_friendly is null) as null_now,
       count(*) filter (where work_friendly) as true_now,
       count(*) filter (where not work_friendly) as false_now,
       4376 - count(*) filter (where work_friendly is null) as null_fall_from_4376,
       count(*) filter (where work_friendly is not null) - 272 as newly_set_over_272
from public.cafes;

-- done criterion 4: the anon role reads the linked profiles
select count(*) as linked_profiles,
       count(work_friendly) as linked_with_work_friendly
from public.cafe_profiles
where linked;

begin;
set local role anon;
select count(*) as anon_rows,
       count(*) filter (where not linked) as anon_unlinked_rows,
       count(work_friendly) as anon_with_work_friendly
from public.cafe_profiles;
rollback;

-- re-run changes 0 rows. The second live run returned every write count 0;
-- the latest write time of both tables should still be that of the first run (a later load
-- of mentions would move it).
select (select max(updated_at) from public.cafes where work_friendly is not null)
           as last_cafe_work_friendly_write,
       (select max(updated_at) from public.cafe_profiles) as last_profile_write;

-- acceptance criterion 3: profile sources (mentions, seed, none)
select work_friendly_source, count(*) as profiles
from public.cafe_profiles
group by work_friendly_source
order by work_friendly_source nulls last;
