-- Coverage queries for opportunity 21 (task 128). Both only read; run them with the
-- Supabase MCP `execute_sql` or any read-only connection.

-- 1. Criteria query: the four done criteria of opportunity 21 as five integers.
with am as (select m.cafe_id, m.needs_review, m.attributes, d.source_type
            from cafe_mentions m join documents d on d.id = m.document_id
            where m.superseded_at is null),
ind as (select id from cafes where chain is null and match_exclude is null
        and coalesce(is_airport, false) = false)
select (select count(distinct cafe_id) from am where cafe_id in (select id from ind)) as c1_independent_cafes_linked,
       (select count(*) from (select cafe_id from am where cafe_id is not null
                              group by 1 having count(distinct source_type) >= 2) x) as c2_two_source_types,
       (select count(distinct cafe_id) from am where cafe_id is not null
          and (attributes ? 'laptop_friendly' or attributes ? 'wifi')) as c3_laptop_or_wifi,
       (select count(*) from am where needs_review) as c4_needs_review,
       (select count(*) from am) as c4_active;

-- 2. Worklist export: one row per independent eligible cafe, its ZIP folded to five digits (ZIP+4 included), and whether it has an active linked mention.
-- Grouping these rows by (borough, zip5) gives the areas of the worklist JSON; a cafe
-- with no ZIP or no borough keeps a null there.
-- The `name` case repairs a double-encoded name (UTF-8 read as Latin-1: cafe 3474,
-- stored as "Caonabo CafÃ©"); every other name comes back as stored.
-- The repair can raise: a name that mixes a double-encoded sequence with a real Latin-1
-- accent makes `convert_from` fail and the whole export error out (no such row on 2026-12-08).
-- To move the result without retyping it,
-- wrap the select in `json_agg(...)` and add a `repeat('#', 70000) as pad` column (see
-- "Moving large inputs" in factory/CODEBASE.md).
select c.id,
       case when c.name ~ 'Ã[\u0080-\u00BF]' and c.name !~ '[^\u0001-\u00FF]'
            then convert_from(convert_to(c.name, 'LATIN1'), 'UTF8') else c.name end as name,
       c.address, c.borough,
       substring(c.zipcode from '^\s*(\d{5})(?:-\d{4})?\s*$') as zip5,
       exists (select 1 from cafe_mentions m
               where m.superseded_at is null and m.cafe_id = c.id) as has_mention
from cafes c
where c.chain is null and c.match_exclude is null
  and coalesce(c.is_airport, false) = false
order by c.id;
