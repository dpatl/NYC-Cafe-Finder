-- Task 69 (2026-12-02): supersede the active mentions of restaurants and other food-first
-- venues that fail the restaurant rule (docs/extraction_guide.md, "Restaurants and other
-- food-first venues"). Owner decision 2026-12-02: restaurants are non-cafes unless the text
-- presents BOTH a cafe-like drinks offering (coffee, tea, espresso drinks) AND ample space
-- where working or co-working is welcome or encouraged.
--
-- Data fix, not a migration. One statement, safe to re-run: it only touches rows whose
-- superseded_at is still null and whose document_id and mention_key still match, so a second
-- run updates 0 rows. Nothing is deleted, no cafe is created or changed, and no attribute,
-- evidence or cafe_id is changed. No replacement rows: superseded_by stays null.
--
--   717 doc 36  "Kiko"               restaurant post ("Which NYC restaurant", dinner); no
--                                    drinks, no work.
--   718 doc 39  "Norte New York"     Mexican steakhouse; no drinks, no work.
--   719 doc 54  "JONGRO BBQ MARKET"  Korean BBQ (AYCE dinner); no drinks, no work.
--   720 doc 83  "CHAAT DOG"          food stall at Time Out Market; no drinks, no work.
--   721 doc 84  "SEE JOY"            hot pot restaurant; no cafe drinks, no work.
--   236 doc 29  "c as in charlie"    widely known restaurant; bare pin, only the "remote work
--                                    spots" hook frames it.
--   242 doc 29  "kiki's"             widely known restaurant; bare pin under the same hook.
--   120 doc 10  "Café Maud"          "all-day pizza bar" with coffee, wifi and laptops, but
--                                    nothing on space: one half only.
--   273 doc 57  "Majorelle"          restaurant in the Lowell Hotel; afternoon tea (drinks
--                                    half) but nothing on working.
--   340 doc 189 "McCarren Parkhouse" restaurant and bar; only a question about its wifi, no
--                                    drinks, no space.
--   504 doc 203 "Cafe Cluny"         "a charming mix between a brunch spot and a cozy
--                                    outdoor cafe": a restaurant hybrid, so the restaurant
--                                    rule applies. The space half fails (outdoor tables
--                                    only, "the least laptop-friendly on this list", no
--                                    wifi or outlets) and no coffee or tea is stated.
--   582 doc 208 "Citizens of Soho"   "more of a brunch restaurant than a coffee shop"; wifi,
--                                    outlets, calm to work, but no coffee and no space stated.
--   661 doc 215 "Queensboro"         restaurant; drip coffee and "a great place to work", but
--                                    nothing on space: one half only.
--   70  doc 24  "daily provisions"   all-day restaurant and bakery; bare reply "People are
--                                    always working at daily provisions around 8pm",
--                                    nothing on drinks or space.
with failed (old_id, document_id, old_key) as (
  values
    (717, 36, 'kiko|hudson square'),
    (718, 39, 'norte new york|flatiron'),
    (719, 54, 'jongro bbq market|koreatown'),
    (720, 83, 'chaat dog|time out market'),
    (721, 84, 'see joy|midtown'),
    (236, 29, 'c as in charlie|'),
    (242, 29, 'kiki s|'),
    (120, 10, 'cafe maud|east village'),
    (273, 57, 'majorelle|upper east side'),
    (340, 189, 'mccarren parkhouse|greenpoint'),
    (504, 203, 'cafe cluny|'),
    (582, 208, 'citizens of soho|soho'),
    (661, 215, 'queensboro|'),
    (70, 24, 'daily provisions|')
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
