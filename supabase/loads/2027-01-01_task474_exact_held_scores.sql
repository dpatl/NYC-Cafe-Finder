-- Task 474: correct the held scores the first holds seed rounded (owner decision 2027-01-01:
-- update in place, no delete and re-seed).
-- The seed (2026-12-30_task474_match_holds.sql, before 5edad07) ran where extra_float_digits
-- is 0, so each real score it put into jsonb was written with 6 digits: 3,059 of the 4,868 held
-- reviews no longer equal their cafe_match_reviews score. This rewrites only the "score" of
-- each held review, from the live review with the same (source, source_id, candidate_cafe_id),
-- keeping the order of the array and every other field. Only rows held_by = 'backfill' change.
-- One transaction. A second run changes 0 rows.

begin;
set local extra_float_digits = 1;

with fixed as (
    select h.source, h.source_id,
           jsonb_agg(
               case when r.score is null then e.elem
                    else jsonb_set(e.elem, '{score}', to_jsonb(r.score)) end
               order by e.pos) as reviews
    from public.cafe_match_holds h
    cross join lateral jsonb_array_elements(h.reviews) with ordinality as e(elem, pos)
    left join public.cafe_match_reviews r
      on r.source = h.source and r.source_id = h.source_id
     and r.candidate_cafe_id is not distinct from (e.elem->>'candidate_cafe_id')::bigint
    where h.held_by = 'backfill'
    group by h.source, h.source_id
)
update public.cafe_match_holds h
set reviews = f.reviews
from fixed f
where h.source = f.source and h.source_id = f.source_id and h.held_by = 'backfill'
  and h.reviews is distinct from f.reviews;

commit;
