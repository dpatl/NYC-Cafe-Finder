-- Task 60 (2026-11-29): supersede the mentions that the guide-v2 re-extraction of
-- documents 1, 3, 18 and 29 (non-cafe venue policy) and of documents 9 and 14 (Frame Cafe
-- re-keyed to Nolita) no longer produces. extractor_version agent-claude-opus-5-5-v2.
--
-- Run after the v2 mentions load (pipeline.extract.prepare --rows-per-statement 8
-- --extractor-version agent-claude-opus-5-5-v2), or the two Frame Cafe rows are left alone.
-- Data fix, not a migration. One statement, safe to re-run: it only touches rows whose
-- superseded_at is still null, so a second run updates 0 rows. Nothing is deleted, no cafe
-- is created, and no attribute, evidence or cafe_id is changed.
--
-- Non-cafe venues (guide, "Non-cafe venues"): hotels, libraries, bars and bookstores get a
-- mention only when their own line presents them for coffee, work or study. These rows
-- fail that and have no replacement (new_key null, superseded_by null):
--   138 doc 1  "11 Howard"           hotel; its line is the bare pin "📍 11 Howard", only
--                                    the caption hook ("a hotel lounge in soho") frames it.
--   163 doc 18 "Beer Run"            bar; "Beer Run (UWS) on a nice day when they open the
--                                    front windows" says nothing of coffee, work or study.
--   174 doc 18 "Greats of Craft"     craft beer bar; bare "Greats of Craft and La
--                                    Bombiniera (UES)" (La Bombiniera, a cafe, is kept).
--   195 doc 18 "the drama book shop" bookstore; bare "the drama book shop (midtown)".
--   319 doc 18 "Schomburg Center"    library, and 322 doc 18 "The Malin" (hotel, "the
--                                    Malin hotel"): named only in a comment whose claim
--                                    is "All those are where I go for quieter vibes. I
--                                    work 100% remote so my list is long". A list-level
--                                    vibe or work theme does not pass a non-cafe venue.
--                                    Both were inserted by this task's load and
--                                    superseded after review.
--   234 doc 29 "bar contra"          bar; bare pin, only the hook says "work spots".
--   235 doc 29 "bar revival"         bar; bare pin.
--   237 doc 29 "double chicken please" cocktail bar; bare pin.
--   239 doc 29 "funny bar"           bar; bare pin.
--
-- Frame Cafe (guide, "Branch labels in the name"): the pin reads "Frame Cafe Soho" but both
-- captions place the cafe in Nolita, so the stated neighbourhood wins. The upsert keys on
-- (document_id, mention_key) and never rewrites location_hint, so the re-key is a new row
-- ('frame cafe|nolita') and the old 'frame cafe|soho' row is superseded by it. These two are
-- only superseded once their replacement exists.
with replaced (old_id, document_id, old_key, new_key) as (
  values
    (138, 1, '11 howard|', null::text),
    (163, 18, 'beer run|uws', null),
    (174, 18, 'greats of craft|ues', null),
    (195, 18, 'the drama book shop|midtown', null),
    (319, 18, 'schomburg center|', null),
    (322, 18, 'the malin|', null),
    (234, 29, 'bar contra|', null),
    (235, 29, 'bar revival|', null),
    (237, 29, 'double chicken please|', null),
    (239, 29, 'funny bar|', null),
    (249, 9, 'frame cafe|soho', 'frame cafe|nolita'),
    (254, 14, 'frame cafe|soho', 'frame cafe|nolita')
),
target as (
  select r.old_id, r.document_id, r.old_key,
         (select n.id
          from cafe_mentions n
          where n.document_id = r.document_id
            and n.mention_key = r.new_key
            and n.superseded_at is null
            and n.extractor_version = 'agent-claude-opus-5-5-v2'
          limit 1) as new_id,
         r.new_key
  from replaced r
)
update cafe_mentions m
set superseded_at = now(),
    superseded_by = t.new_id,
    updated_at = now()
from target t
where m.id = t.old_id
  and m.document_id = t.document_id
  and m.mention_key = t.old_key
  and m.superseded_at is null
  and (t.new_key is null or t.new_id is not null)
returning m.id, m.document_id, m.superseded_by;
