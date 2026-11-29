-- Task 66 (2026-11-29): supersede the mentions that the guide-v2 re-extraction of the ten
-- TikTok documents re-scrubbed by parts (36, 38, 39, 52, 54, 83, 84, 89, 111, 112) no
-- longer produces. extractor_version agent-claude-opus-5-5-v2.
--
-- Run after the v2 mentions load (pipeline.extract.prepare --rows-per-statement 8
-- --extractor-version agent-claude-opus-5-5-v2), which wrote no rows for these documents
-- and only set processed_at. Data fix, not a migration. One statement, safe to re-run: it
-- only touches rows whose superseded_at is still null, so a second run updates 0 rows.
-- Nothing is deleted, no cafe is created, and no attribute, evidence or cafe_id is changed.
-- Neither row has a replacement (superseded_by null).
--
--   95  doc 38 "Altbau"         Non-cafe venues: the text shows it is a bakery ("opens a
--                               bakery", "your next NYC bakery run") and nothing presents
--                               it for coffee, work or study. Its v1 row predates the rule.
--   100 doc 89 "Salt Bread Ko"  The pin and every line name the venue only through the
--                               words of its tagged account, which task 66 scrubs as a
--                               person's ("[name] [name] Ko"), so no real name is left.
with gone (old_id, document_id, old_key) as (
  values
    (95, 38, 'altbau|williamsburg'),
    (100, 89, 'salt bread ko|koreatown')
)
update cafe_mentions m
set superseded_at = now(),
    superseded_by = null,
    updated_at = now()
from gone g
where m.id = g.old_id
  and m.document_id = g.document_id
  and m.mention_key = g.old_key
  and m.superseded_at is null
returning m.id, m.document_id, m.superseded_by;
