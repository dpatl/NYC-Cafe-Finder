# Profile spot check, 2026-12-28 (task 206)

15 linked profiles from live data, checked read-only against the `cafe_profiles` row,
`cafes.work_friendly` and `select * from trace_cafe(<id>, '<attr>')`.

## How the 15 were chosen

Deterministic for the same data: five per category, ordered by `md5('task206:' || cafe_id)`,
each cafe in one category only.

```sql
with base as (
  select p.cafe_id, md5('task206:' || p.cafe_id) as k,
         exists (select 1 from jsonb_each(p.attributes) e
                 where (e.value ->> 'conflict')::int > 0) as has_conflict,
         p.work_friendly_source
  from public.cafe_profiles p where p.linked
),
c as (select cafe_id, 'conflicts' as category from base
      where has_conflict order by k limit 5),
m as (select cafe_id, 'mentions' as category from base
      where work_friendly_source = 'mentions'
        and cafe_id not in (select cafe_id from c) order by k limit 5),
r as (select cafe_id, 'random' as category from base
      where cafe_id not in (select cafe_id from c union all select cafe_id from m)
      order by k limit 5)
select * from c union all select * from m union all select * from r
order by category, cafe_id;
```

## Profiles checked

| cafe_id | name | category | mentions / documents / confirmed |
|---|---|---|---|
| 328 | CAFE AMBROSIA | conflicts | 2/2/2 |
| 417 | CAPITAL ONE CAFE | conflicts | 3/3/3 |
| 1444 | PARTNERS COFFEE | conflicts | 4/4/0 |
| 2727 | The Bean | conflicts | 2/2/0 |
| 4007 | Pause Cafe | conflicts | 4/4/3 |
| 1039 | KINSHIP COFFEE ROASTERS | mentions | 1/1/1 |
| 1193 | LUDLOW COFFEE SUPPLY | mentions | 2/2/1 |
| 1359 | NO MORE CAFE | mentions | 3/3/1 |
| 1563 | ROOT HILL CAFE | mentions | 1/1/1 |
| 1992 | THE BEAN | mentions | 3/3/1 |
| 74 | ANEW CAFE & GOODS | random | 1/1/0 |
| 408 | CAFFETTO | random | 1/1/1 |
| 543 | CORONA CORNER COFFEE | random | 1/1/1 |
| 2157 | VOLARE ESPRESSO BAR | random | 2/2/1 |
| 4554 | Eat Pretty | random | 1/1/1 |

The mention and document counts match the active `cafe_mentions` rows of each cafe.

## Verdicts

"agree/conflict" is the number of agreeing and conflicting documents in the profile.

| cafe_id | category | attribute | value | agree/conflict | basis | verdict | note |
|---|---|---|---|---|---|---|---|
| 328 | conflicts | vibe | cozy,music | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 328 | conflicts | wifi | available | 1/1 | confirmed | mismatch | trace: 1970 "available" (checklist), 3069 "good" ("free and fast Wi-Fi"). Neither disputes the other; conflict 1 is wrong. task 233 |
| 328 | conflicts | outlets | some | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 328 | conflicts | seating | ample | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 328 | conflicts | bathroom | yes | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 328 | conflicts | crowding | busy | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 328 | conflicts | what_to_order | tiramisu latte | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 328 | conflicts | laptop_friendly | yes | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 328 | conflicts | work_friendly | true | - | - | match | true (mentions; yes 1, mention 1970); cafes and profile agree |
| 417 | conflicts | vibe | bright | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 417 | conflicts | wifi | available | 1/1 | confirmed | mismatch | trace: 587 "available" ("free WiFi"), 697 "good" ("fast Wi-Fi"). Not a disagreement. task 233 |
| 417 | conflicts | outlets | many | 3/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 417 | conflicts | seating | ample | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 417 | conflicts | bathroom | yes | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 417 | conflicts | crowding | busy | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 417 | conflicts | laptop_friendly | yes | 3/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 417 | conflicts | work_friendly | true | - | - | match | true (mentions; yes 3, mentions 587, 611, 697); cafes and profile agree |
| 1444 | conflicts | wifi | available | 1/1 | suggested | mismatch | trace: 470 "available" ("WiFi is reported here"), 3015 "good" ("Reliable wifi"). Not a disagreement. task 233 |
| 1444 | conflicts | noise | loud | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 1444 | conflicts | seating | ample | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 1444 | conflicts | crowding | busy | 1/0 | suggested | match | trace 407; "hard to get a seat" sits beside seating=ample from 470, but was not extracted as a seating value |
| 1444 | conflicts | what_to_order | flat white,pour over | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 1444 | conflicts | laptop_friendly | yes | 2/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 1444 | conflicts | work_friendly | null | - | - | match | null (no confirmed evidence); cafes and profile agree |
| 2727 | conflicts | wifi | available | 1/1 | suggested | mismatch | trace: 517 "available" ("free WiFi"), 1846 "good" ("fast and free WiFi"). Not a disagreement. task 233 |
| 2727 | conflicts | opens | 07:00 | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 2727 | conflicts | closes | 21:00 | 2/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 2727 | conflicts | outlets | many | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 2727 | conflicts | seating | ample | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 2727 | conflicts | open_late | true | 2/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 2727 | conflicts | laptop_friendly | yes | 2/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 2727 | conflicts | work_friendly | null | - | - | match | null (no confirmed evidence); cafes and profile agree |
| 4007 | conflicts | food | light_menu | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 4007 | conflicts | wifi | available | 2/1 | confirmed | mismatch | trace: 1814, 1845 "available", 515 "good" ("reliable WiFi"). All three say wifi is there; conflict 1 is wrong. task 233 |
| 4007 | conflicts | opens | 07:00 | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 4007 | conflicts | closes | 20:00 | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 4007 | conflicts | outlets | few | 2/1 | confirmed | match | real disagreement: 515 says "plenty" (many), 1814 and 1845 say "a few" |
| 4007 | conflicts | seating | ample | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 4007 | conflicts | open_late | false | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 4007 | conflicts | seating_types | communal_table,small_tables | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 4007 | conflicts | laptop_friendly | yes | 2/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 4007 | conflicts | work_friendly | true | - | - | match | true (mentions; yes 2, mentions 515, 1845); cafes and profile agree |
| 1039 | mentions | wifi | good | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1039 | mentions | seating | ample | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1039 | mentions | bathroom | yes | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1039 | mentions | seating_types | outdoor | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1039 | mentions | laptop_friendly | yes | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1039 | mentions | work_friendly | true | - | - | match | true (mentions; yes 1, mention 539); cafes and profile agree |
| 1193 | mentions | opens | 07:00 | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1193 | mentions | closes | 19:00 | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1193 | mentions | seating | ample | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1193 | mentions | open_late | false | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1193 | mentions | what_to_order | Iced matcha latte,maple latte,Viet coffee | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1193 | mentions | laptop_friendly | yes | 1/0 | confirmed | match | 1843 confirmed, 149 suggested: values show confirmed 1, suggested 1 |
| 1193 | mentions | work_friendly | true | - | - | match | true (mentions; yes 1, mention 1843); cafes and profile agree |
| 1359 | mentions | closes | 24:00 | 1/0 | confirmed | match | 115 confirmed, 669 suggested, both "midnight" |
| 1359 | mentions | open_late | true | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1359 | mentions | laptop_friendly | yes | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1359 | mentions | work_friendly | true | - | - | match | true (mentions; yes 1, mention 115); cafes and profile agree |
| 1563 | mentions | laptop_friendly | yes | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1563 | mentions | work_friendly | true | - | - | match | true (mentions; yes 1, mention 2071); cafes and profile agree |
| 1992 | mentions | wifi | available | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | opens | 07:00 | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | closes | 21:00 | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | outlets | some | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | seating | ample | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | crowding | busy | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | open_late | true | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | laptop_friendly | yes | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 1992 | mentions | work_friendly | true | - | - | match | true (mentions; yes 1, mention 1816); cafes and profile agree |
| 74 | random | wifi | available | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 74 | random | outlets | some | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 74 | random | seating | ample | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 74 | random | bathroom | yes | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 74 | random | seating_types | outdoor | 1/0 | suggested | match | value, counts and quotes agree with trace_cafe |
| 74 | random | work_friendly | null | - | - | match | null (no laptop fact); cafes and profile agree |
| 408 | random | (none) | {} | - | - | match | venue-only mention 1139; profile attributes {} and trace_cafe returns no rows |
| 408 | random | work_friendly | null | - | - | match | null (no laptop fact); cafes and profile agree |
| 543 | random | (none) | {} | - | - | match | venue-only mention 3158 (same street address); attributes {} and no trace rows |
| 543 | random | work_friendly | null | - | - | match | null (no laptop fact); cafes and profile agree |
| 2157 | random | what_to_order | Iced Matcha,Nutella Latte,Pistachio Croissant | 1/0 | confirmed | match | value, counts and quotes agree with trace_cafe |
| 2157 | random | work_friendly | null | - | - | match | null (no laptop fact); cafes and profile agree |
| 4554 | random | seating_types | outdoor | 1/0 | confirmed | match | trace 950. The quote also says "not much indoor seating", which extraction did not record as a seating value |
| 4554 | random | work_friendly | null | - | - | match | null (no laptop fact); cafes and profile agree |

Mismatches: 5

All 5 are one cause: the refresh counts a presence-only wifi value ("available") and a
more specific one ("good") as conflicting. The numbers follow the function's rule, but not
the evidence. Follow-up draft: task 233 (one task for all five). Across live data, 9 of the
13 linked profiles with a wifi conflict have both values.

## Seen while checking (not counted as mismatches)

The profiles agree with the extracted attributes; these are limits of extraction, not of
the profile: cafe 4554 ("not much indoor seating") and 1444 ("hard to get a seat") have no
`seating` value from those quotes.

## `pipeline.yml` `workflow_dispatch`

Not triggered: it cannot be started from the build session. The record of the re-run is the
second direct call of `refresh_cafe_profiles()` (every write count 0). Both direct calls were made
by the orchestrator through Supabase MCP during task 205's verification, right after the owner
approved that migration: the first wrote at 2026-12-28 02:53:06.173131+00 (94 set true, 9 set
false, 428 unchanged, 0 evidence lost), the second at 02:53:17 wrote nothing. Task 206 did not
call the refresh; it measured the result.
