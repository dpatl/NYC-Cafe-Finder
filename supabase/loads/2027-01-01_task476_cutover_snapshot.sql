-- Task 476: take the pre-cut-over snapshot. Run once, just before places_build / places_publish,
-- after migration places_cutover_snapshot. One transaction, one view of the live tables. A second
-- run fails on the snapshot keys and leaves the first snapshot as it was. Writes no live table.

begin;

set transaction isolation level repeatable read;

insert into public.places_cutover_cafes (id, name, chain, match_exclude, work_friendly)
select id, name, chain, match_exclude, work_friendly
from public.cafes;

insert into public.places_cutover_cafe_sources (source, source_id, cafe_id)
select source, source_id, cafe_id
from public.cafe_sources;

insert into public.places_cutover_match_reviews (source, source_id, candidate_cafe_id, status)
select source, source_id, candidate_cafe_id, status
from public.cafe_match_reviews;

insert into public.places_cutover_field_sources (id, cafe_id, field, harvest_request_id)
select id, cafe_id, field, harvest_request_id
from public.cafe_field_sources;

insert into public.places_cutover_mentions (id, cafe_id)
select id, cafe_id
from public.cafe_mentions;

commit;
