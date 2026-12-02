-- Task 75 (2026-12-02): owner answer 1, "not a cafe". Restaurants, fast food and delis
-- (the food-first reason kinds restaurant, fast_food and grocery_deli) stay
-- cafes.match_exclude = 'not_a_cafe', and a mention of such a row is never linked to it
-- (docs/extraction_guide.md, "Restaurants and other food-first venues"). The setting does
-- not matter for a food-first cafes row: a museum or a pier does not make its restaurant
-- row a cafe.
--
--   3423 Aviator Grill At Intrepid: the Intrepid Museum's own restaurant on Pier 86.
--        Task 73 cleared it because the public-space rule "can admit" a museum's venue;
--        under the clarified rule it is a food-first venue, so it is flagged again.
--   4327 Beecher's Handmade Cheese - LaGuardia Airport: cheese shop and restaurant, already
--        not_a_cafe; its flag stays and its reason text now cites the food-first rule.
--   3695 Café Maud is a pizza bar left unflagged on purpose: its mention 120 passes as a
--        close call, so it is a recorded exception (manifest only, not in this file).
--        3895 The Archway Bar & Grill is judged by the bar rule and stays unflagged.
--
-- Per-row reasons: supabase/loads/2026-12-02_task75_food_first_flags_manifest.json.
--
-- Data fix, not a migration. Safe to re-run: a row is updated only when its id and name
-- still match and its flag or reason text differs, so a second run updates 0 rows. No row
-- is removed or added and no other column changes besides updated_at.
with flags (id, name, kind, reason) as (
  values
    (3423, 'Aviator Grill At Intrepid', 'not_a_cafe', 'museum restaurant (food-first venue)'),
    (4327, 'Beecher''s Handmade Cheese - LaGuardia Airport', 'not_a_cafe', 'cheese shop and restaurant (food-first venue)')
)
update cafes c
set match_exclude = f.kind,
    match_exclude_reason = f.reason,
    updated_at = now()
from flags f
where c.id = f.id
  and c.name = f.name
  and (c.match_exclude is distinct from f.kind
       or c.match_exclude_reason is distinct from f.reason)
returning c.id, c.name, c.match_exclude, c.match_exclude_reason;
