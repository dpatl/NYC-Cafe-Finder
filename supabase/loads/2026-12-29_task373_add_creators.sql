-- Task 373 (opportunity 129): add every untracked TikTok author who has at least one document
-- with an active cafe-linked mention as a content_creators row, then link their documents.
-- Insert only; re-runnable (on conflict against the task 372 unique index adds nothing).
-- Run with the service role (Supabase MCP execute_sql). Spend: 0 external calls.

with sel as (
    select lower(ltrim(d.account_handle, '@')) as h,
           count(distinct d.id) as docs,
           count(distinct d.id) filter (where exists (
               select 1 from cafe_mentions m
               where m.document_id = d.id and m.superseded_at is null and m.cafe_id is not null)) as matched
    from documents d
    where d.source_name = 'tiktok' and d.creator_id is null and coalesce(d.account_handle, '') <> ''
    group by 1
)
insert into content_creators (name, niche, tiktok_handle, description)
select h, 'cafes', h,
       'Added by opportunity 129 from Monid keyword search documents: ' || docs || ' docs, '
           || matched || ' with a cafe-linked mention'
from sel
where matched > 0
  and not exists (select 1 from content_creators c where lower(c.tiktok_handle) = sel.h)
order by h
on conflict do nothing;

select link_creator_documents();
