-- Task 59 (2026-11-29): supersede the agent mentions that the guide-v2 re-extraction of
-- documents 4-14, 19 and 57 (extractor_version agent-claude-opus-5-5-v2) replaced under a
-- new mention_key.
--
-- Run after the v2 mentions load (pipeline.extract.prepare --extractor-version
-- agent-claude-opus-5-5-v2), or superseded_by comes out null.
-- Data fix, not a migration. One statement, safe to re-run: it only touches rows whose
-- superseded_at is still null, so a second run updates 0 rows. Nothing is deleted, no cafe
-- is created, and no attribute, evidence or cafe_id is changed.
--
-- The upsert updates a row in place when the new mention has the same
-- (document_id, mention_key), so only the 2 rows below, whose key no longer appears in the
-- re-extraction, are superseded here. Both keys changed because the branch moved out of the
-- name ("Frame Cafe Soho" -> "Frame Cafe" with location_hint "Soho"; guide, "A chain is one
-- name"), as task 53 did for doc 27. superseded_by is the active v2 mention for the same
-- venue on the same document (new_key below), or null when there is none.
with replaced (old_id, document_id, old_key, new_key) as (
  values
    (119, 9, 'frame cafe soho|nolita', 'frame cafe|soho'),
    (124, 14, 'frame cafe soho|nolita', 'frame cafe|soho')
)
update cafe_mentions m
set superseded_at = now(),
    superseded_by = (
      select n.id
      from cafe_mentions n
      where n.document_id = r.document_id
        and n.mention_key = r.new_key
        and n.superseded_at is null
        and n.extractor_version = 'agent-claude-opus-5-5-v2'
      limit 1
    ),
    updated_at = now()
from replaced r
where m.id = r.old_id
  and m.document_id = r.document_id
  and m.mention_key = r.old_key
  and m.superseded_at is null
returning m.id, m.document_id, m.superseded_by;
