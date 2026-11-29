-- Task 53 (2026-11-29): supersede the agent mentions that the v2 re-extraction of
-- documents 1, 2, 3, 16, 18, 20, 24, 26, 27, 28 and 29 replaced under a new mention_key.
--
-- Run after the v2 mentions load, or superseded_by comes out null.
-- Data fix, not a migration. One statement, safe to re-run: it only touches rows whose
-- superseded_at is still null, so a second run updates 0 rows. Nothing is deleted and no
-- attribute, evidence or cafe_id is changed.
--
-- The v2 upsert (pipeline.extract.load) updates a row in place when the new mention has
-- the same (document_id, mention_key), so only the 11 rows below, whose key no longer
-- appears in the re-extraction, are superseded here. Each key changed because a
-- location_hint was dropped (it was not in the text: guide, "Street hints go in
-- address_hint" and "Do not infer a value") or a branch moved from the name into
-- location_hint ("A chain is one name"). superseded_by is the active v2 mention for the
-- same venue on the same document (new_key below), or null when there is none.
with replaced (old_id, document_id, old_key, new_key) as (
  values
    (103, 1, 'no more cafe|east village', 'no more cafe|'),
    (105, 1, 'the west brooklyn|williamsburg', 'the west brooklyn|'),
    (112, 3, 'ludlow coffee supply|lower east side', 'ludlow coffee supply|'),
    (31, 16, 'grizzly coffee|coney island ave', 'grizzly coffee|'),
    (61, 20, '9th st espresso|east village', '9th st espresso|'),
    (63, 20, 'book club|east village', 'book club|'),
    (65, 20, 'smør bakery|east village', 'smør bakery|'),
    (66, 20, 'the bean|east village', 'the bean|'),
    (81, 27, 'frame cafe soho|', 'frame cafe|soho'),
    (85, 27, 'stone street coffee soho|', 'stone street coffee|soho'),
    (89, 28, 'stone street coffee soho|', 'stone street coffee|soho')
)
update cafe_mentions m
set superseded_at = now(),
    superseded_by = (
      select n.id
      from cafe_mentions n
      where n.document_id = r.document_id
        and n.mention_key = r.new_key
        and n.superseded_at is null
        and n.extractor_version = 'agent-claude-opus-5-5-v1'
      limit 1
    ),
    updated_at = now()
from replaced r
where m.id = r.old_id
  and m.document_id = r.document_id
  and m.mention_key = r.old_key
  and m.superseded_at is null
returning m.id, m.document_id, m.superseded_by;
