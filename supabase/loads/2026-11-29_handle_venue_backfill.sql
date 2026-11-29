-- Task 67 review round 2 (2026-11-29): bring two of the handle-venue rows loaded by
-- supabase/loads/2026-11-29_handle_venue_manifest.json in line with the round 2 loader.
--
-- 706 (doc 177, Fellini Coffee): an attributed row whose first quote names the cafe
--     only by @fellinicoffee now records match_reasons.name_from_handle.
-- 707 (doc 183, Conwell Coffee Hall): its line is a hashtag cloud, and other hashtags
--     are no longer words in the weak-line check, so it gets weak_venue_line
--     ["name_only"]. needs_review is already true, so only match_reasons changes.
--
-- These are exactly the two values that a re-run of pipeline.extract.prepare for these
-- documents (all 4,648 cafes) renders differently from the first load. Data fix, not a
-- migration. Safe to re-run: each row is touched only while active, not set by a human,
-- and still missing the key, so a second run updates 0 rows. Nothing is deleted and no
-- cafe_id, attribute, evidence or needs_review value is changed.
with fix (id, document_id, mention_key, reason_key, reason_value) as (
  values
    (706, 177, 'fellini coffee|', 'name_from_handle', '"@fellinicoffee"'::jsonb),
    (707, 183, 'conwell coffee hall|', 'weak_venue_line', '["name_only"]'::jsonb)
)
update cafe_mentions m
set match_reasons = m.match_reasons || jsonb_build_object(f.reason_key, f.reason_value),
    updated_at = now()
from fix f
where m.id = f.id
  and m.document_id = f.document_id
  and m.mention_key = f.mention_key
  and m.superseded_at is null
  and m.match_reasons->>'rule' is distinct from 'human'
  and not m.match_reasons ? f.reason_key
returning m.id, m.match_reasons;
