-- Task 272 (opportunity 52): the viewer roles get select-only access to the five viewer
-- tables, and every write privilege they hold on a public base table is revoked. No row
-- changes; service_role and postgres grants are untouched. Re-runnable.
--
-- The anon key is public, so whatever is granted to anon here is effectively public.
-- cafe_sources must stay without any policy: it is the healthcheck's service-only canary.

drop policy if exists cafes_viewer_select on cafes;
create policy cafes_viewer_select on cafes
    for select to anon, authenticated using (true);

drop policy if exists cafe_mentions_viewer_select on cafe_mentions;
create policy cafe_mentions_viewer_select on cafe_mentions
    for select to anon, authenticated using (true);

drop policy if exists documents_viewer_select on documents;
create policy documents_viewer_select on documents
    for select to anon, authenticated using (true);

drop policy if exists content_creators_viewer_select on content_creators;
create policy content_creators_viewer_select on content_creators
    for select to anon, authenticated using (true);

drop policy if exists cafe_match_reviews_viewer_select on cafe_match_reviews;
create policy cafe_match_reviews_viewer_select on cafe_match_reviews
    for select to anon, authenticated using (true);

-- Every public base table. Revoking the table privileges also revokes column privileges.
revoke all on cafes from anon, authenticated;
revoke all on cafe_mentions from anon, authenticated;
revoke all on documents from anon, authenticated;
revoke all on content_creators from anon, authenticated;
revoke all on cafe_match_reviews from anon, authenticated;
revoke all on cafe_profiles from anon, authenticated;
revoke all on cafe_sources from anon, authenticated;
revoke all on cafe_field_sources from anon, authenticated;
revoke all on _cafes_raw from anon, authenticated;
revoke all on harvest_requests from anon, authenticated;
revoke all on factory_events from anon, authenticated;
revoke all on factory_opportunities from anon, authenticated;
revoke all on factory_plan_reports from anon, authenticated;
revoke all on factory_runs from anon, authenticated;
revoke all on factory_task_deps from anon, authenticated;
revoke all on factory_tasks from anon, authenticated;

grant select on cafes to anon, authenticated;
grant select on cafe_mentions to anon, authenticated;
grant select on content_creators to anon, authenticated;
grant select on cafe_profiles to anon, authenticated;

-- Column-level (owner decision D1): no body, raw_meta, content_hash, harvest_request_id or
-- processed_at.
grant select (
    id, source_type, source_name, url, creator_id, title, published_at, collected_at,
    media_kind, account_handle, account_url
) on documents to anon, authenticated;

-- Column-level (owner decision D2).
grant select (
    id, source, source_id, candidate_cafe_id, score, reasons, status
) on cafe_match_reviews to anon, authenticated;
