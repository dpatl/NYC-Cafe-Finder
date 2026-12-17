-- Task 182: provider 'monid' (the Monid free TikTok endpoints: search, video,
-- transcript, comments) in the harvest_requests provider check. Every existing value
-- is kept. Drop and re-add under the same name, so the migration is re-runnable.
-- Non-destructive: no row changes; existing rows all satisfy the wider check.
alter table harvest_requests drop constraint if exists harvest_requests_provider_check;
alter table harvest_requests add constraint harvest_requests_provider_check check (provider in (
  'firecrawl', 'scrapecreators', 'reddit_json', 'blog_fetch', 'overpass', 'overture',
  'places', 'dohmh', 'legacy_unknown', 'monid'
));
