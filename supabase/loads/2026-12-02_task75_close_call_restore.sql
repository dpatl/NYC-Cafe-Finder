-- Task 75 (2026-12-02): owner answer 2, "close calls are allowed". A restaurant whose own
-- text welcomes laptop work, working or studying counts even when the text does not state
-- ample space (docs/extraction_guide.md, "Restaurants and other food-first venues").
-- Restore the task 69 supersedes (2026-12-02_restaurant_rule_supersede.sql) that pass the
-- relaxed rule; the other nine stay superseded. Per-row decisions and reasons:
-- supabase/loads/2026-12-02_task75_close_call_manifest.json.
--
--   661 doc 215 "Queensboro"        drip coffee; "you can sit all day ... a great place
--                                   to work". Owner-named close call.
--   120 doc 10  "Café Maud"         all-day pizza bar with coffee and wifi, "where you can
--                                   open your laptop". Owner-named close call.
--   582 doc 208 "Citizens of Soho"  brunch restaurant with free wifi, plenty of outlets,
--                                   "weekday mornings are calm enough to work".
--                                   Owner-named close call.
--   70  doc 24  "daily provisions"  "People are always working at daily provisions around
--                                   8pm", its own reply in a work-spot thread.
--   504 doc 203 "Cafe Cluny"        "a place where you can truly relax and dig into your
--                                   notes", "perfect for studying offline".
--
-- Data fix, not a migration. One statement, safe to re-run: guarded on id, document_id and
-- mention_key (the task 69 values), skips a row that was replaced (superseded_by set), and
-- only touches a row that is still superseded, so a second run updates 0 rows. Nothing is
-- deleted; no attribute, evidence, cafe_id or match field changes.
with restore (id, document_id, mention_key) as (
  values
    (661, 215, 'queensboro|'),
    (120, 10, 'cafe maud|east village'),
    (582, 208, 'citizens of soho|soho'),
    (70, 24, 'daily provisions|'),
    (504, 203, 'cafe cluny|')
)
update cafe_mentions m
set superseded_at = null,
    updated_at = now()
from restore r
where m.id = r.id
  and m.document_id = r.document_id
  and m.mention_key = r.mention_key
  and m.superseded_by is null
  and m.superseded_at is not null
returning m.id, m.document_id, m.mention_key;
