-- Task 474: keep two live websites the places build would drop.
-- cafes 267 and 642 took their website from a linked Overture record that is now marked
-- permanently_closed; the build takes no value from a closed record. The value is read from
-- cafes. Inserts only, so a re-run adds 0 rows.

insert into public.cafe_overrides (cafe_id, field, value, reason)
select c.id, 'website', c.website,
       'task 474: live website came from a linked Overture record marked permanently_closed'
from public.cafes c
where c.id in (267, 642) and c.website is not null
on conflict (cafe_id, field) do nothing;
