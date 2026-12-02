-- Task 71 (2026-12-02): supersede active mentions of venues outside NYC and of bars that
-- fail the non-cafe rule (docs/extraction_guide.md, "Non-cafe venues"; the guide's new
-- "Venues outside New York City" and "Public spaces and food halls" sections).
--
-- Data fix, not a migration. One statement, safe to re-run: it only touches rows whose
-- superseded_at is still null and whose document_id and mention_key still match, so a second
-- run updates 0 rows. Nothing is deleted, no cafe is created or changed, and no attribute,
-- evidence or cafe_id is changed. No replacement rows: superseded_by stays null.
--
-- Outside NYC. Doc 191 is an r/williamsburg thread; one reply lists "The Wormhole, Caffe
-- Streets, Alliance Bakery, Goddess and the Grocer, Ipsento 606 and Gallery Cafe". All six
-- are Wicker Park / Bucktown cafes in Chicago (outside knowledge; Gallery Cafe is 1760 W
-- North Ave, Chicago, checked on its own site). None is an NYC venue.
--   370 doc 191 "The Wormhole"            Chicago (Milwaukee Ave, Wicker Park).
--   357 doc 191 "Caffe Streets"           Chicago (Division St, Wicker Park).
--   363 doc 191 "Ipsento 606"             Chicago (on the 606 trail, Bucktown).
--   361 doc 191 "Goddess and the Grocer"  Chicago (Damen Ave, Bucktown).
--   360 doc 191 "Gallery Cafe"            Chicago (W North Ave, Bucktown); it was suggested
--                                         to NYC row 3565 "The Gallery", a different venue.
--
-- Bars (Non-cafe venues: the bar's own line, sentence or comment must present it as a place
-- to sit with coffee or tea, to work or to study; a thread's question never counts).
--   664 doc 216 "Evil Twin"    "a shockingly good setup for this": "this" is the thread's
--                              question (laptops at bars after 6pm), so the work reading
--                              comes only from the question. Widely known brewery taproom.
-- Kept (each presents the bar for work in its own comment): 567, 644, 646, 649, 650, 662,
-- 665, 668. 644 Burp Castle (doc 213) is kept on review: its own comment l4ysnlq says
-- "you'll see people coworking quietly", which passes the bar rule as written. The top reply
-- (l4z6uju, +36) disputes it; whether a reply can rebut a comment is an open owner question.
-- Round 1 superseded it; 2026-12-02_burp_castle_restore.sql restores it. Per-row decisions
-- in 2026-12-02_noncity_bar_manifest.json. Public spaces kept: 652 and 672 Pier 57, 653 The
-- Cloisters.
with failed (old_id, document_id, old_key) as (
  values
    (370, 191, 'the wormhole|'),
    (357, 191, 'caffe streets|'),
    (363, 191, 'ipsento 606|'),
    (361, 191, 'goddess and the grocer|'),
    (360, 191, 'gallery cafe|'),
    (664, 216, 'evil twin|dumbo')
)
update cafe_mentions m
set superseded_at = now(),
    updated_at = now()
from failed f
where m.id = f.old_id
  and m.document_id = f.document_id
  and m.mention_key = f.old_key
  and m.superseded_at is null
returning m.id, m.document_id, m.mention_key;
