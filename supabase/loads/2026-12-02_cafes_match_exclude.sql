-- Task 71 (2026-12-02): flag cafes rows that are not cafes, or whose whole name is a
-- generic phrase, so mention matching and handle naming skip them. Owner rule: never delete
-- from cafes, so the rows stay and only cafes.match_exclude / match_exclude_reason are set
-- (migration 20261202031621_cafes_match_exclude).
--
--   not_a_cafe   (65 rows): a store, office, gas station, club, restaurant, deli or
--                placeholder whose name names no cafe. Left out of the mention matcher and
--                of handle naming. not_a_cafe is only for venues that could never pass the
--                hotel, bar or public-space rules in docs/extraction_guide.md.
--   generic_name (68 rows): the whole name is a generic phrase ("Coffee Shop", "Coffee
--                Time", "WORK CAFE", "The Corner", "The Gallery", "The Coffee Shop"), so a
--                hashtag such as #coffeeshop would name it. Never names a venue by handle and
--                is never auto-matched; it may still be suggested for review (WORK CAFE is
--                the Santander Work Cafe in Williamsburg).
--
-- Chains such as Starbucks, Dunkin and Panera stay cafes. Per-row reasons:
-- supabase/loads/2026-12-02_cafes_match_exclude_manifest.json.
--
-- Data fix, not a migration. One statement, safe to re-run: a row is updated only when its
-- id and name still match and its flag differs, so a second run updates 0 rows. No row is
-- deleted and no other column changes.
--
-- Round 2 (review): hotels, bars, a food court, an atrium and a museum cafe licence can pass
-- the guide's hotel, bar or public-space rules, so they are not not_a_cafe. The ten rows in
-- `unflag` are cleared (match_exclude and match_exclude_reason set to null) when their id and
-- name still match and either column is still set; a second run clears 0 rows.
with flags (id, name, kind, reason) as (
  values
    (37, 'A BAR', 'generic_name', 'whole name is a generic phrase'),
    (45, 'ACCENTURE WATER ST.', 'not_a_cafe', 'corporate office (consulting firm)'),
    (49, 'AIME LEON DORE SOHO', 'not_a_cafe', 'clothing retailer'),
    (81, 'AON', 'not_a_cafe', 'corporate office (insurance broker)'),
    (86, 'ARAMARK SERVICES (CHUBB)', 'not_a_cafe', 'corporate catering contractor'),
    (90, 'ARITZIA', 'not_a_cafe', 'clothing retailer; its in-store cafe is row 80 A-OK CAFE BY ARITZIA'),
    (268, 'BOBA TEA TIME', 'generic_name', 'whole name is a generic phrase'),
    (285, 'BREW BAR', 'generic_name', 'whole name is a generic phrase'),
    (373, 'CAFE LOUNGE', 'generic_name', 'whole name is a generic phrase'),
    (380, 'CAFE NEW', 'generic_name', 'whole name is a generic phrase'),
    (386, 'CAFE TO GO', 'generic_name', 'whole name is a generic phrase'),
    (396, 'CAFFE CAFE', 'generic_name', 'whole name is a generic phrase'),
    (475, 'CIRCLE LINE LIBERTY (Sat and Sun in Fall)', 'not_a_cafe', 'sightseeing boat concession'),
    (476, 'CIRCLE LINE STATEN ISLAND', 'not_a_cafe', 'sightseeing boat concession'),
    (498, 'COFFEE & DONUTS', 'generic_name', 'whole name is a generic phrase'),
    (500, 'COFFEE AT', 'generic_name', 'whole name is a generic phrase'),
    (502, 'COFFEE BAR', 'generic_name', 'whole name is a generic phrase'),
    (503, 'COFFEE BAR', 'generic_name', 'whole name is a generic phrase'),
    (504, 'COFFEE BREAK CAFE', 'generic_name', 'whole name is a generic phrase'),
    (615, 'DICHTER PHARMACY', 'not_a_cafe', 'pharmacy'),
    (720, 'ERNST & YOUNG - 8TH FLOOR', 'not_a_cafe', 'corporate office (accounting firm)'),
    (721, 'ERNST AND YOUNG', 'not_a_cafe', 'corporate office (accounting firm)'),
    (731, 'EXPRESS CAFFE', 'generic_name', 'whole name is a generic phrase'),
    (735, 'FAST TIMES AT BUCK MASON', 'not_a_cafe', 'clothing retailer'),
    (753, 'FISHS EDDY', 'not_a_cafe', 'housewares retailer'),
    (888, 'HEINEKEN 0.0 ULTIMATE', 'not_a_cafe', 'beer brand pop-up'),
    (1020, 'JUST FUN FOR KIDS', 'not_a_cafe', 'children''s play space'),
    (1102, 'LA NAZIONALE SOCCER CLUB', 'not_a_cafe', 'members'' soccer club'),
    (1173, 'LOBBY COFFEE BAR', 'generic_name', 'whole name is a generic phrase'),
    (1232, 'MASTERCARD', 'not_a_cafe', 'corporate office (payments company)'),
    (1294, 'MOELIS & COMPANY KITCHEN', 'not_a_cafe', 'corporate staff kitchen (investment bank)'),
    (1373, 'NOVA SOCCER CLUB', 'not_a_cafe', 'members'' soccer club'),
    (1528, 'RAPHA CYCLE CLUB', 'not_a_cafe', 'cycling apparel retailer'),
    (1554, 'RL HEALTH PHARMACY', 'not_a_cafe', 'pharmacy'),
    (1569, 'ROYAL BANK OF CANADA: FOR THE WORLD', 'not_a_cafe', 'bank'),
    (1639, 'SPORTS CLUB OF GLENDALE', 'not_a_cafe', 'members'' sports club'),
    (1641, 'SPYSCAPE', 'not_a_cafe', 'museum (spy attraction)'),
    (1920, 'STILLWELL SOCCER SPORTS', 'not_a_cafe', 'members'' soccer club'),
    (1923, 'STUDIO CAFE', 'generic_name', 'whole name is a generic phrase'),
    (1928, 'SUI YOGA', 'not_a_cafe', 'yoga studio'),
    (1961, 'TEA BAR', 'generic_name', 'whole name is a generic phrase'),
    (1964, 'TEA SPOT', 'generic_name', 'whole name is a generic phrase'),
    (2000, 'THE CARNEGIE CIGAR CLUB AND LOUNGE', 'not_a_cafe', 'cigar lounge'),
    (2006, 'THE COFFEE CLUB', 'generic_name', 'whole name is a generic phrase'),
    (2008, 'THE COFFEE SHOP', 'generic_name', 'whole name is a generic phrase'),
    (2012, 'THE CORNER', 'generic_name', 'whole name is a generic phrase'),
    (2023, 'THE HUB @ SHEPPARD MULLIN', 'not_a_cafe', 'corporate staff cafeteria (law firm)'),
    (2024, 'THE HUNTING CLUB', 'not_a_cafe', 'members'' social club'),
    (2078, 'THUMA', 'not_a_cafe', 'furniture retailer'),
    (2162, 'WATCHES OF SWITZERLAND', 'not_a_cafe', 'watch retailer'),
    (2175, 'WORK CAFE', 'generic_name', 'whole name is a generic phrase'),
    (2241, 'New City Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2303, 'Happy Hour', 'generic_name', 'whole name is a generic phrase'),
    (2308, 'Bistro Caterers', 'not_a_cafe', 'caterer'),
    (2375, 'Best Coffee Shop', 'generic_name', 'whole name is a generic phrase'),
    (2402, 'City Island', 'not_a_cafe', 'neighbourhood name, not a venue'),
    (2412, 'The Avenue Cafe Nyc', 'generic_name', 'whole name is a generic phrase'),
    (2425, 'City Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2506, 'Tea Time', 'generic_name', 'whole name is a generic phrase'),
    (2546, 'Cafe Store', 'generic_name', 'whole name is a generic phrase'),
    (2547, 'Oriental Kitchen', 'not_a_cafe', 'restaurant'),
    (2571, 'Cafe One', 'generic_name', 'whole name is a generic phrase'),
    (2579, 'Supermario 12 Grill', 'not_a_cafe', 'grill restaurant'),
    (2661, 'Sunoco', 'not_a_cafe', 'gas station'),
    (2683, 'The Avenue Cafe NYC', 'generic_name', 'whole name is a generic phrase'),
    (2700, 'Corner Cafe & Bakery', 'generic_name', 'whole name is a generic phrase'),
    (2732, 'Sips Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2772, 'Judy''s Spanish Restaurant', 'not_a_cafe', 'restaurant'),
    (2790, 'The Spot Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2797, 'Dean Street, Brooklyn NY', 'not_a_cafe', 'restaurant (Dean Street, Prospect Heights)'),
    (2824, 'Corner Cafe & Bakery', 'generic_name', 'whole name is a generic phrase'),
    (2826, 'Corner Spot Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2835, 'McDonald''s', 'not_a_cafe', 'fast-food restaurant'),
    (2850, 'Tasty Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2859, 'International Cafe', 'generic_name', 'whole name is a generic phrase'),
    (2883, 'Boba Coffee', 'generic_name', 'whole name is a generic phrase'),
    (2909, 'MZ Deli Grocery', 'not_a_cafe', 'deli grocery'),
    (2949, 'Coffee Break', 'generic_name', 'whole name is a generic phrase'),
    (2962, 'West Greenwich Village', 'not_a_cafe', 'neighbourhood name, not a venue'),
    (2963, 'Coffee Spot Cafe', 'generic_name', 'whole name is a generic phrase'),
    (3025, 'Coffee Pot', 'generic_name', 'whole name is a generic phrase'),
    (3055, 'Tea & Snacks', 'generic_name', 'whole name is a generic phrase'),
    (3065, 'Color Matrix Salon,Inc', 'not_a_cafe', 'hair salon'),
    (3086, 'The Station Café', 'generic_name', 'whole name is a generic phrase'),
    (3094, 'Val Pizza', 'not_a_cafe', 'pizzeria'),
    (3104, 'International Coffee Shop', 'generic_name', 'whole name is a generic phrase'),
    (3160, 'MATCHA HOUSE', 'generic_name', 'whole name is a generic phrase'),
    (3293, 'Market Cafe', 'generic_name', 'whole name is a generic phrase'),
    (3313, 'Ellens Stardust Diner', 'not_a_cafe', 'diner'),
    (3319, 'Coffee Pot', 'generic_name', 'whole name is a generic phrase'),
    (3327, 'Bayonne Deli & Grill', 'not_a_cafe', 'deli and grill'),
    (3418, 'American Coffee Shop', 'generic_name', 'whole name is a generic phrase'),
    (3423, 'Aviator Grill At Intrepid', 'not_a_cafe', 'museum grill restaurant'),
    (3433, 'Madison Ave', 'not_a_cafe', 'street name, not a venue'),
    (3456, 'Your House Cafe', 'generic_name', 'whole name is a generic phrase'),
    (3459, 'Chilpancingo Restaurant', 'not_a_cafe', 'restaurant'),
    (3529, 'Omnipak Import Enterprises Inc', 'not_a_cafe', 'import wholesaler'),
    (3539, 'Perista Restaurant', 'not_a_cafe', 'restaurant'),
    (3550, 'Cafe Studio NYC', 'generic_name', 'whole name is a generic phrase'),
    (3565, 'The Gallery', 'generic_name', 'whole name is a generic phrase'),
    (3635, 'McDonald''s', 'not_a_cafe', 'fast-food restaurant'),
    (3644, 'Law & Order Special Victims Unit', 'not_a_cafe', 'television series, not a place'),
    (3648, 'Dumpling D''or', 'not_a_cafe', 'dumpling restaurant'),
    (3660, 'The Corner Cafe', 'generic_name', 'whole name is a generic phrase'),
    (3683, 'Studio Cafe', 'generic_name', 'whole name is a generic phrase'),
    (3714, 'Happy Coffee Shop INC.', 'generic_name', 'whole name is a generic phrase'),
    (3717, 'Coffee', 'generic_name', 'whole name is a generic phrase'),
    (3758, 'McDonald''s', 'not_a_cafe', 'fast-food restaurant'),
    (3759, 'Central Cafe & Deli', 'generic_name', 'whole name is a generic phrase'),
    (3800, 'Cavendish Bridge Club', 'not_a_cafe', 'bridge (card game) club'),
    (3822, 'APlus at Sunoco', 'not_a_cafe', 'gas station convenience store'),
    (3865, 'Taqueria Los Carnales', 'not_a_cafe', 'taqueria'),
    (3893, 'D''barbaros Billiards Inc', 'not_a_cafe', 'billiards hall'),
    (3924, 'Corner Cafe', 'generic_name', 'whole name is a generic phrase'),
    (3934, 'NA', 'not_a_cafe', 'placeholder name ''NA'''),
    (3966, 'Al Naimat Restaurant & Sweets', 'not_a_cafe', 'restaurant'),
    (4010, 'Coffee Time', 'generic_name', 'whole name is a generic phrase'),
    (4028, 'Coffee Shop', 'generic_name', 'whole name is a generic phrase'),
    (4072, 'T J Deli & Grill Corp', 'not_a_cafe', 'deli and grill'),
    (4090, 'Flowers for all Occasions', 'not_a_cafe', 'florist'),
    (4258, 'Cafe & Sweets', 'generic_name', 'whole name is a generic phrase'),
    (4327, 'Beecher''s Handmade Cheese - LaGuardia Airport', 'not_a_cafe', 'cheese shop and restaurant'),
    (4340, 'Hot Tasty Bakery Coffee', 'generic_name', 'whole name is a generic phrase'),
    (4394, 'Cafe', 'generic_name', 'whole name is a generic phrase'),
    (4413, 'Market place Cafe', 'generic_name', 'whole name is a generic phrase'),
    (4441, 'Twins Dumpling King 孖宝饼屋', 'not_a_cafe', 'dumpling restaurant'),
    (4446, 'Rainbow Mix BBQ', 'not_a_cafe', 'barbecue restaurant'),
    (4447, 'Avenue Coffee House', 'generic_name', 'whole name is a generic phrase'),
    (4488, 'Coffee Ave', 'generic_name', 'whole name is a generic phrase'),
    (4500, 'Café', 'generic_name', 'whole name is a generic phrase'),
    (4582, 'Juice Bar Nyc', 'generic_name', 'whole name is a generic phrase'),
    (4596, 'Cafe Cafe', 'generic_name', 'whole name is a generic phrase'),
    (4609, 'NYC Manhattan Chinatown -  紐約 華埠 唐人街', 'not_a_cafe', 'neighbourhood name, not a venue')
),
unflag (id, name) as (
  values
    (155, 'BEST WESTERN PREMIER HOTEL'),
    (942, 'HYATT PLACE'),
    (2039, 'THE MOORE HOTEL'),
    (1155, 'LIBRARY BAR AT SHERATON NEW YORK TIMES SQUARE'),
    (1269, 'MILAN SPORTS BAR'),
    (701, 'EATALY WINE BAR T8 (Gate 45)'),
    (3895, 'The Archway Bar & Grill'),
    (2988, '45 Broadway Atrium'),
    (3593, 'Port Authority Food Court'),
    (64, 'AMERICAN MUSEUM OF THE MOVING IMAGE')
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
select 'cleared' as action, id, name, match_exclude from cleared;
