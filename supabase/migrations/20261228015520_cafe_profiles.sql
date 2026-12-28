-- Task 204 (opportunity 6): one aggregated profile per cafe, readable by the web app.
-- cafe_profiles holds what the active linked cafe_mentions of a cafe say; rows are never
-- removed, linked turns false once a cafe has no active linked mention. Only
-- refresh_cafe_profiles() (service role) writes it. Re-runnable.

create table if not exists cafe_profiles (
    cafe_id bigint primary key references cafes (id),
    linked boolean not null,
    mention_count integer,
    document_count integer,
    confirmed_document_count integer,
    attributes jsonb not null default '{}',
    profile_version text not null,
    updated_at timestamptz not null default now()
);

alter table cafe_profiles enable row level security;

drop policy if exists cafe_profiles_read_linked on cafe_profiles;
create policy cafe_profiles_read_linked on cafe_profiles
    for select to anon, authenticated using (linked);

revoke all on cafe_profiles from anon, authenticated;
grant select on cafe_profiles to anon, authenticated;
grant select, insert, update on cafe_profiles to service_role;

-- Counting unit: the distinct document_id. Confirmed link: needs_review = false; suggested:
-- needs_review = true. An attribute's basis is 'confirmed' when any confirmed document
-- states it, else 'suggested'. A scalar's value is the one with most basis documents, then
-- most suggested documents, then text ascending; conflict counts basis documents stating any
-- other value. Lists are the union over basis documents, free text the top 5 strings.
create or replace function refresh_cafe_profiles()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    text_attributes constant text[] := array['best_times'];
    result jsonb;
begin
    -- One refresh at a time; readers are not blocked.
    lock table cafe_profiles in share row exclusive mode;

    with active as (
        select cafe_id, document_id, needs_review, attributes
        from cafe_mentions
        where superseded_at is null and cafe_id is not null
    ),
    cafe_counts as (
        select cafe_id,
               count(*)::integer as mention_count,
               count(distinct document_id)::integer as document_count,
               (count(distinct document_id) filter (where not needs_review))::integer
                   as confirmed_document_count
        from active
        group by cafe_id
    ),
    stated as (
        select a.cafe_id, a.document_id, a.needs_review, e.key as attr, e.value -> 'value' as val
        from active a
        cross join lateral jsonb_each(a.attributes) e
        where jsonb_typeof(e.value -> 'value') <> 'null'
    ),
    bases as (
        select cafe_id,
               attr,
               bool_or(not needs_review) as has_confirmed,
               bool_or(jsonb_typeof(val) = 'array') as is_list,
               attr = any (text_attributes) as is_text
        from stated
        group by cafe_id, attr
    ),
    basis_rows as (
        select s.cafe_id, s.attr, s.document_id, s.val, b.is_list, b.is_text
        from stated s
        join bases b using (cafe_id, attr)
        where (not s.needs_review) = b.has_confirmed
    ),
    basis_documents as (
        select cafe_id, attr, count(distinct document_id) as documents
        from basis_rows
        group by cafe_id, attr
    ),
    -- Scalars: per value, the confirmed and suggested document counts.
    scalar_values as (
        select s.cafe_id,
               s.attr,
               s.val #>> '{}' as txt,
               (array_agg(s.val order by s.val))[1] as val,
               count(distinct s.document_id) filter (where not s.needs_review) as confirmed,
               count(distinct s.document_id) filter (where s.needs_review) as suggested,
               b.has_confirmed
        from stated s
        join bases b using (cafe_id, attr)
        where not b.is_list and not b.is_text
        group by s.cafe_id, s.attr, s.val #>> '{}', b.has_confirmed
    ),
    scalar_winners as (
        select distinct on (cafe_id, attr)
               cafe_id,
               attr,
               txt,
               val,
               case when has_confirmed then confirmed else suggested end as agree
        from scalar_values
        where case when has_confirmed then confirmed else suggested end > 0
        order by cafe_id, attr,
                 case when has_confirmed then confirmed else suggested end desc,
                 suggested desc,
                 txt
    ),
    scalar_conflicts as (
        select w.cafe_id, w.attr, count(distinct r.document_id) as conflict
        from scalar_winners w
        left join basis_rows r
            on r.cafe_id = w.cafe_id and r.attr = w.attr and r.val #>> '{}' <> w.txt
        group by w.cafe_id, w.attr
    ),
    scalar_json as (
        select cafe_id,
               attr,
               jsonb_object_agg(
                   txt, jsonb_build_object('confirmed', confirmed, 'suggested', suggested)
               ) as per_value
        from scalar_values
        group by cafe_id, attr
    ),
    -- Lists: the sorted union of the elements the basis documents state.
    list_values as (
        select r.cafe_id,
               r.attr,
               coalesce(
                   jsonb_agg(distinct x.element order by x.element)
                       filter (where x.element is not null),
                   '[]'
               ) as value
        from basis_rows r
        left join lateral jsonb_array_elements_text(
            case when jsonb_typeof(r.val) = 'array' then r.val else jsonb_build_array(r.val) end
        ) x (element) on true
        where r.is_list
        group by r.cafe_id, r.attr
    ),
    -- Free text: up to 5 distinct strings, most documents first.
    text_ranked as (
        select cafe_id,
               attr,
               val #>> '{}' as txt,
               row_number() over (
                   partition by cafe_id, attr
                   order by count(distinct document_id) desc, val #>> '{}'
               ) as position
        from basis_rows
        where is_text
        group by cafe_id, attr, val #>> '{}'
    ),
    text_values as (
        select cafe_id, attr, jsonb_agg(txt order by position) as value
        from text_ranked
        where position <= 5
        group by cafe_id, attr
    ),
    attribute_json as (
        select b.cafe_id,
               b.attr,
               jsonb_build_object(
                   'value', coalesce(t.value, l.value, w.val),
                   'basis', case when b.has_confirmed then 'confirmed' else 'suggested' end,
                   'agree', coalesce(w.agree, d.documents),
                   'conflict', coalesce(c.conflict, 0)
               ) || case
                   when j.per_value is null then '{}'::jsonb
                   else jsonb_build_object('values', j.per_value)
               end as body
        from bases b
        join basis_documents d using (cafe_id, attr)
        left join scalar_winners w using (cafe_id, attr)
        left join scalar_conflicts c using (cafe_id, attr)
        left join scalar_json j using (cafe_id, attr)
        left join list_values l using (cafe_id, attr)
        left join text_values t using (cafe_id, attr)
    ),
    cafe_attributes as (
        select cafe_id, jsonb_object_agg(attr, body) as attributes
        from attribute_json
        group by cafe_id
    ),
    computed as (
        select n.cafe_id,
               n.mention_count,
               n.document_count,
               n.confirmed_document_count,
               coalesce(a.attributes, '{}') as attributes
        from cafe_counts n
        left join cafe_attributes a using (cafe_id)
    ),
    -- Only rows whose content differs are written.
    written as (
        insert into cafe_profiles as p (
            cafe_id, linked, mention_count, document_count, confirmed_document_count,
            attributes, profile_version
        )
        select cafe_id, true, mention_count, document_count, confirmed_document_count,
               attributes, 'v1'
        from computed
        order by cafe_id
        on conflict (cafe_id) do update set
            linked = excluded.linked,
            mention_count = excluded.mention_count,
            document_count = excluded.document_count,
            confirmed_document_count = excluded.confirmed_document_count,
            attributes = excluded.attributes,
            profile_version = excluded.profile_version,
            updated_at = now()
        where (
            p.linked, p.mention_count, p.document_count, p.confirmed_document_count,
            p.attributes, p.profile_version
        ) is distinct from (
            excluded.linked, excluded.mention_count, excluded.document_count,
            excluded.confirmed_document_count, excluded.attributes, excluded.profile_version
        )
        returning p.cafe_id
    ),
    unlinked as (
        update cafe_profiles p
        set linked = false, updated_at = now()
        where p.linked
          and not exists (select 1 from computed c where c.cafe_id = p.cafe_id)
        returning p.cafe_id
    ),
    -- cafe_profiles here is the table as it was before this statement wrote to it.
    totals as (
        select count(*) filter (where o.cafe_id is null) as inserted,
               count(*) filter (where o.cafe_id is not null) as updated
        from written w
        left join cafe_profiles o on o.cafe_id = w.cafe_id
    )
    select jsonb_build_object(
        'inserted', t.inserted,
        'updated', t.updated,
        'unlinked', (select count(*) from unlinked),
        'unchanged', (select count(*) from computed) - t.inserted - t.updated,
        'profiles', (select count(*) from computed)
    )
    into result
    from totals t;

    return result;
end;
$$;

revoke execute on function refresh_cafe_profiles() from public, anon, authenticated;
grant execute on function refresh_cafe_profiles() to service_role;
