-- Task 35 (2026-11-29): supersede the 23 legacy cafe_mentions (extractor_version is null)
-- with the v1 agent mentions re-extracted from the same 14 TikTok documents.
--
-- Data fix, not a migration. One statement, safe to re-run: every write is driven by
-- legacy rows whose superseded_at is still null, so a second run updates 0 rows.
--
-- Step 4: each legacy row gets superseded_at = now() and superseded_by = the active v1
--   mention on the same document with the same mention_key (pipeline.extract.mentions
--   .mention_key(raw_name, location_hint), listed below and checked against the row's
--   raw_name and location_hint), or null when there is none. Legacy attributes, evidence
--   and cafe_id are never changed; nothing is deleted.
-- Step 5: when the legacy row had a cafe_id and the matching v1 mention has cafe_id null,
--   that cafe goes first in the v1 row's match_candidates with reason 'legacy_link'
--   (any other entry for the same cafe is dropped) and needs_review stays true.
with legacy_keys (legacy_id, raw_name, location_hint, mention_key) as (
  values
    (1, 'Caffe Reggio', null, 'caffe reggio|'),
    (2, 'No More Cafe', 'East Village', 'no more cafe|east village'),
    (3, 'The West Brooklyn', 'Williamsburg', 'the west brooklyn|williamsburg'),
    (4, 'Qahwah House', 'West Village', 'qahwah house|west village'),
    (5, 'The Concrete Jungle - Coffee & Plant Shop', null, 'the concrete jungle coffee plant shop|'),
    (6, 'Lazy Suzy Cafe & Shop', null, 'lazy suzy cafe shop|'),
    (7, 'PlantShed', null, 'plantshed|'),
    (8, 'Urban Backyard', 'Hudson Square', 'urban backyard|hudson square'),
    (9, 'Georgie''s Cafe & Bar', null, 'georgie s cafe bar|'),
    (10, 'Hungry Llama', null, 'hungry llama|'),
    (11, 'Ludlow Coffee Supply', 'Lower East Side', 'ludlow coffee supply|lower east side'),
    (12, 'Variety Coffee Roasters', null, 'variety coffee roasters|'),
    (13, 'Dayglow', 'Bushwick', 'dayglow|bushwick'),
    (14, 'No More Cafe', 'East Village', 'no more cafe|east village'),
    (15, 'The West Brooklyn', 'Williamsburg', 'the west brooklyn|williamsburg'),
    (16, 'Rêve Coffee', 'Chelsea', 'reve coffee|chelsea'),
    (17, 'SEMM', 'NoHo', 'semm|noho'),
    (18, 'Frame Cafe Soho', 'Nolita', 'frame cafe soho|nolita'),
    (19, 'Café Maud', 'East Village', 'cafe maud|east village'),
    (20, 'SEMM', 'NoHo', 'semm|noho'),
    (21, 'Dark Matter Coffee', 'East Village', 'dark matter coffee|east village'),
    (22, 'Still Life', 'Gowanus', 'still life|gowanus'),
    (23, 'Frame Cafe Soho', 'Nolita', 'frame cafe soho|nolita')
),
legacy as (
  select m.id, m.document_id, m.cafe_id, k.mention_key
  from cafe_mentions m
  join legacy_keys k
    on k.legacy_id = m.id
   and k.raw_name = m.raw_name
   and k.location_hint is not distinct from m.location_hint
  where m.extractor_version is null
    and m.superseded_at is null
),
pairs as (
  select l.id as legacy_id, l.cafe_id as legacy_cafe_id, n.id as new_id, n.cafe_id as new_cafe_id
  from legacy l
  left join cafe_mentions n
    on n.document_id = l.document_id
   and n.mention_key = l.mention_key
   and n.extractor_version is not null
   and n.superseded_at is null
),
carried as (
  update cafe_mentions n
  set match_candidates =
        jsonb_build_array(jsonb_build_object(
          'cafe_id', p.legacy_cafe_id, 'name', c.name, 'reason', 'legacy_link',
          'legacy_mention_id', p.legacy_id))
        || coalesce((
          select jsonb_agg(e order by o)
          from jsonb_array_elements(n.match_candidates) with ordinality as x(e, o)
          where (e->>'cafe_id') is distinct from p.legacy_cafe_id::text), '[]'::jsonb),
      needs_review = true,
      updated_at = now()
  from pairs p
  join cafes c on c.id = p.legacy_cafe_id
  where n.id = p.new_id
    and p.new_cafe_id is null
  returning n.id
),
superseded as (
  update cafe_mentions m
  set superseded_at = now(),
      superseded_by = p.new_id,
      updated_at = now()
  from pairs p
  where m.id = p.legacy_id
    and m.superseded_at is null
  returning m.id, m.superseded_by
)
select
  (select count(*) from superseded) as superseded,
  (select count(*) from superseded where superseded_by is not null) as linked,
  (select count(*) from carried) as legacy_links_carried;
