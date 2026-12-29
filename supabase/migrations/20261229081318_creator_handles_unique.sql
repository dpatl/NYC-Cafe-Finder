-- Task 372: a creator handle is unique per platform, ignoring case, and
-- link_creator_documents() links documents to their creators. No row changes on apply.
-- Re-runnable.

create unique index if not exists content_creators_tiktok_handle_lower_key
    on content_creators (lower(tiktok_handle)) where tiktok_handle is not null;
create unique index if not exists content_creators_instagram_handle_lower_key
    on content_creators (lower(instagram_handle)) where instagram_handle is not null;
create unique index if not exists content_creators_youtube_handle_lower_key
    on content_creators (lower(youtube_handle)) where youtube_handle is not null;

-- Fills documents.creator_id, only where it is null, from the creator whose handle for the
-- document's platform (source_name) equals account_handle without its leading '@', ignoring
-- case. The indexes above allow at most one such creator. Returns the rows linked.
create or replace function link_creator_documents()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
    linked integer;
begin
    update documents d
       set creator_id = c.id
      from content_creators c
     where d.creator_id is null
       and lower(ltrim(d.account_handle, '@')) = lower(case d.source_name
               when 'tiktok' then c.tiktok_handle
               when 'instagram' then c.instagram_handle
               when 'youtube' then c.youtube_handle
           end);
    get diagnostics linked = row_count;
    return linked;
end;
$$;

-- New functions are executable by the client roles by default (task 275).
revoke execute on function link_creator_documents() from public, anon, authenticated;
grant execute on function link_creator_documents() to service_role;
