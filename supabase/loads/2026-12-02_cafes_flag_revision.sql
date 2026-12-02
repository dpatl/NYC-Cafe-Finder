-- Task 73 (2026-12-02): revise task 71's cafes.match_exclude flags. not_a_cafe is only
-- for venues that could never pass the hotel, bar or public-space rules in
-- docs/extraction_guide.md; a row is flagged only when the case is clear-cut.
-- 4 rows are cleared (SPYSCAPE, the Intrepid's Aviator Grill, the Carnegie cigar
-- lounge, D'barbaros Billiards), 9 become not_a_cafe and 9 become generic_name.
-- Per-row reasons and reason kinds:
-- supabase/loads/2026-12-02_cafes_flag_revision_manifest.json.
--
-- Data fix, not a migration. Safe to re-run: a row is updated only when its id and name
-- still match and its flag or reason differs, so a second run updates 0 rows. No row is
-- removed or added and no other column changes besides updated_at.
with flags (id, name, kind, reason) as (
  values
    (454, 'CHEROKEE DELI', 'not_a_cafe', 'deli'),
    (894, 'HERITAGE DELI', 'not_a_cafe', 'deli'),
    (4605, 'Brooklyn Deli', 'not_a_cafe', 'deli'),
    (4427, 'Jassar Gourmet Deli', 'not_a_cafe', 'deli'),
    (2354, 'Abracadabra Magic Deli', 'not_a_cafe', 'deli'),
    (3721, 'Gem Spa', 'not_a_cafe', 'newsstand and merchandise shop'),
    (2263, 'ReServe Inc.', 'not_a_cafe', 'nonprofit office'),
    (1191, 'LUCKY 88 STORE INC.', 'not_a_cafe', 'convenience store'),
    (2352, 'Crown Fried Chicken & Coffee Shop', 'not_a_cafe', 'fried chicken fast-food outlet'),
    (2282, 'Office Hours', 'generic_name', 'whole name is a generic phrase'),
    (2551, 'Office Hours', 'generic_name', 'whole name is a generic phrase'),
    (2879, 'Canteen', 'generic_name', 'whole name is a generic phrase'),
    (4409, 'Green Cafe', 'generic_name', 'whole name is a generic phrase'),
    (4511, 'Green Cafe', 'generic_name', 'whole name is a generic phrase'),
    (4634, 'Green Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2969, 'Cafe Green', 'generic_name', 'whole name is a generic phrase'),
    (1379, 'NY COFFEE BAR', 'generic_name', 'whole name is a generic phrase'),
    (3564, 'Fresh Kitchen', 'generic_name', 'whole name is a generic phrase')
),
unflag (id, name) as (
  values
    (1641, 'SPYSCAPE'),
    (3423, 'Aviator Grill At Intrepid'),
    (2000, 'THE CARNEGIE CIGAR CLUB AND LOUNGE'),
    (3893, 'D''barbaros Billiards Inc')
),
flagged as (
  update cafes c
  set match_exclude = f.kind,
      match_exclude_reason = f.reason,
      updated_at = now()
  from flags f
  where c.id = f.id
    and c.name = f.name
    and (c.match_exclude is distinct from f.kind
         or c.match_exclude_reason is distinct from f.reason)
  returning c.id, c.name, c.match_exclude
),
cleared as (
  update cafes c
  set match_exclude = null,
      match_exclude_reason = null,
      updated_at = now()
  from unflag u
  where c.id = u.id
    and c.name = u.name
    and (c.match_exclude is not null or c.match_exclude_reason is not null)
  returning c.id, c.name, c.match_exclude
)
select 'flagged' as action, id, name, match_exclude from flagged
union all
select 'cleared' as action, id, name, match_exclude from cleared
order by action, id;
