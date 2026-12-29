# Coverage worklist, December 2026 (opportunity 21)

Which independent cafes still have no evidence, grouped by area, so a harvest run
searches for the areas and cafes that are missing. Built read-only from Supabase on
2026-12-08 (task 128) with the two queries in `docs/harvest/coverage_queries.sql`; the
full list of cafes without a mention, per area, is in
`docs/harvest/2026-12_coverage_worklist.json`.

## Baseline, read 2026-12-08

The criteria query returned:

| Column | Value | Meaning |
| --- | --- | --- |
| `c1_independent_cafes_linked` | 156 | independent cafes with at least one active linked mention |
| `c2_two_source_types` | 27 | cafes backed by two or more source types |
| `c3_laptop_or_wifi` | 99 | cafes with a `laptop_friendly` or `wifi` attribute |
| `c4_needs_review` | 415 | active mentions waiting for review |
| `c4_active` | 541 | active mentions in all |

Independent eligible cafes on the same day (`chain is null and match_exclude is null
and coalesce(is_airport, false) = false`): 3836. With a mention: 156. Without:
3680.

**Update 2026-12-28 (task 135):** 680 chain branches that had `chain` null (496 Dunkin',
83 Starbucks and 25 other existing chains) now carry their chain label, so the
independent eligible set is 3156 (was 3836) and `c1_independent_cafes_linked` is 460
(was 466; the 6 that left are real chain branches). 679 of the 680 were on the JSON
worklist below, which still lists them; treat its chain rows as out of scope. Two exact
name matches were reviewed and left unlabelled: 347 "CAFE COCO" and 3000 "Joe Coffee
Shop". Details: `supabase/loads/2026-12-28_task135_chain_dry_run.json`.

## How to read it

- An area is a borough plus a five-digit ZIP code. `cafes.zipcode` holds ZIP+4 values
  on 793 of these cafes; the export query folds them into their five-digit ZIP.
- "With a mention" means at least one `cafe_mentions` row with `superseded_at is null`
  and `cafe_id` equal to the cafe; rows still waiting for review count.
- One name is repaired by the export query: cafe 3474 is stored as a double-encoded
  `Caonabo CafÃ©` and is listed as `Caonabo Café`. Every other name and address is as
  stored.
- Neighbourhood names are the names people search for: the names in
  `pipeline/matching/neighborhoods.py` where one fits, otherwise the common name. A
  ZIP code is not a neighbourhood, so the names are search terms, not borders.
- The JSON holds all 207 areas. 8 cafes have no ZIP code (borough kept, `zipcode` null) and
  4 have no borough (`borough` null; their ZIP codes are outside the five boroughs
  or not a street ZIP), so the sums equal the database counts. Those null-key areas
  and Staten Island 10311 are deliberately left without neighbourhood names (10311 is
  a single-cafe area with no common neighbourhood name).

## Per-borough totals

| Borough | Areas | Independent cafes | With a mention | Without |
| --- | --- | --- | --- | --- |
| Manhattan | 63 | 1663 | 88 | 1575 |
| Brooklyn | 39 | 1131 | 47 | 1084 |
| Queens | 63 | 721 | 20 | 701 |
| Bronx | 25 | 217 | 1 | 216 |
| Staten Island | 13 | 100 | 0 | 100 |
| No borough recorded | 4 | 4 | 0 | 4 |
| All | 207 | 3836 | 156 | 3680 |

## Areas with 10 or more independent cafes (98 areas)

Sorted by cafes without a mention, most first. They hold 3397 of the 3836
independent cafes; the other 109 areas (439 cafes) are in the JSON only.

| Borough | ZIP | Neighbourhood names | Independent cafes | With a mention | Without |
| --- | --- | --- | --- | --- | --- |
| Manhattan | 10003 | East Village, Union Square, NoHo, Gramercy | 118 | 9 | 109 |
| Manhattan | 10012 | SoHo, Nolita, NoHo, Greenwich Village | 101 | 6 | 95 |
| Manhattan | 10019 | Hell's Kitchen, Midtown | 87 | 1 | 86 |
| Manhattan | 10013 | Tribeca, Chinatown, Little Italy, SoHo | 91 | 8 | 83 |
| Manhattan | 10001 | Chelsea, NoMad, Koreatown, Hudson Yards | 87 | 4 | 83 |
| Brooklyn | 11215 | Park Slope, Gowanus, Windsor Terrace | 82 | 1 | 81 |
| Manhattan | 10002 | Lower East Side, Chinatown | 85 | 6 | 79 |
| Manhattan | 10018 | Midtown, Garment District | 78 | 2 | 76 |
| Brooklyn | 11201 | Downtown Brooklyn, Brooklyn Heights, DUMBO, Boerum Hill | 77 | 1 | 76 |
| Queens | 11101 | Long Island City | 77 | 1 | 76 |
| Manhattan | 10016 | Murray Hill, Kips Bay, NoMad | 75 | 3 | 72 |
| Manhattan | 10011 | Chelsea, Greenwich Village | 71 | 2 | 69 |
| Brooklyn | 11211 | Williamsburg, East Williamsburg | 77 | 9 | 68 |
| Manhattan | 10036 | Hell's Kitchen, Midtown, Times Square | 67 | 1 | 66 |
| Queens | 11354 | Flushing | 63 | 0 | 63 |
| Manhattan | 10022 | Midtown East | 60 | 0 | 60 |
| Manhattan | 10014 | West Village, Meatpacking District, Hudson Square | 67 | 8 | 59 |
| Brooklyn | 11222 | Greenpoint | 63 | 9 | 54 |
| Manhattan | 10017 | Midtown East | 53 | 0 | 53 |
| Queens | 11385 | Ridgewood, Glendale | 52 | 2 | 50 |
| Brooklyn | 11238 | Prospect Heights, Clinton Hill, Crown Heights | 52 | 3 | 49 |
| Manhattan | 10009 | East Village, Alphabet City, Stuyvesant Town | 52 | 4 | 48 |
| Brooklyn | 11249 | Williamsburg | 51 | 6 | 45 |
| Brooklyn | 11216 | Bedford-Stuyvesant, Crown Heights | 46 | 3 | 43 |
| Brooklyn | 11237 | Bushwick | 46 | 3 | 43 |
| Queens | 11103 | Astoria | 45 | 3 | 42 |
| Brooklyn | 11206 | East Williamsburg, Bushwick, Bedford-Stuyvesant | 44 | 2 | 42 |
| Brooklyn | 11231 | Carroll Gardens, Red Hook, Cobble Hill | 41 | 0 | 41 |
| Brooklyn | 11209 | Bay Ridge | 40 | 0 | 40 |
| Brooklyn | 11217 | Boerum Hill, Park Slope, Fort Greene | 37 | 2 | 35 |
| Brooklyn | 11214 | Bensonhurst, Bath Beach | 35 | 0 | 35 |
| Manhattan | 10025 | Upper West Side, Manhattan Valley, Morningside Heights | 40 | 6 | 34 |
| Manhattan | 10024 | Upper West Side | 37 | 3 | 34 |
| Brooklyn | 11220 | Sunset Park | 35 | 1 | 34 |
| Brooklyn | 11232 | Sunset Park, Greenwood Heights | 33 | 0 | 33 |
| Brooklyn | 11221 | Bushwick, Bedford-Stuyvesant | 34 | 2 | 32 |
| Brooklyn | 11223 | Gravesend | 32 | 0 | 32 |
| Queens | 11373 | Elmhurst | 34 | 3 | 31 |
| Manhattan | 10021 | Upper East Side | 33 | 2 | 31 |
| Manhattan | 10010 | Flatiron, Gramercy | 31 | 0 | 31 |
| Manhattan | 10027 | Harlem, Morningside Heights | 33 | 3 | 30 |
| Manhattan | 10029 | East Harlem | 32 | 2 | 30 |
| Manhattan | 10065 | Upper East Side | 30 | 1 | 29 |
| Brooklyn | 11225 | Crown Heights, Prospect Lefferts Gardens | 29 | 0 | 29 |
| Manhattan | 10023 | Upper West Side, Lincoln Square | 30 | 2 | 28 |
| Queens | 11105 | Astoria, Ditmars | 30 | 2 | 28 |
| Brooklyn | 11235 | Brighton Beach, Sheepshead Bay, Manhattan Beach | 28 | 0 | 28 |
| Manhattan | 10028 | Upper East Side, Yorkville | 28 | 2 | 26 |
| Brooklyn | 11205 | Clinton Hill, Fort Greene, Bedford-Stuyvesant | 27 | 2 | 25 |
| Brooklyn | 11226 | Flatbush, Ditmas Park | 27 | 2 | 25 |
| Queens | 11358 | Flushing, Auburndale | 25 | 0 | 25 |
| Queens | 11368 | Corona | 24 | 0 | 24 |
| Staten Island | 10314 | Bulls Head, New Springville, Westerleigh | 24 | 0 | 24 |
| Manhattan | 10007 | Tribeca, Civic Center | 23 | 0 | 23 |
| Queens | 11372 | Jackson Heights | 24 | 2 | 22 |
| Bronx | 10458 | Fordham, Belmont | 22 | 1 | 21 |
| Queens | 11377 | Woodside | 23 | 3 | 20 |
| Queens | 11106 | Astoria | 21 | 1 | 20 |
| Queens | 11361 | Bayside | 20 | 0 | 20 |
| Manhattan | 10038 | Financial District, South Street Seaport | 22 | 3 | 19 |
| Manhattan | 10004 | Financial District | 20 | 1 | 19 |
| Bronx | 10461 | Morris Park, Pelham Bay, Westchester Square | 19 | 0 | 19 |
| Manhattan | 10128 | Upper East Side, Yorkville, Carnegie Hill | 22 | 4 | 18 |
| Brooklyn | 11230 | Midwood | 19 | 1 | 18 |
| Bronx | 10451 | Grand Concourse, Melrose | 17 | 0 | 17 |
| Brooklyn | 11218 | Kensington, Windsor Terrace | 17 | 0 | 17 |
| Staten Island | 10306 | New Dorp, Midland Beach | 17 | 0 | 17 |
| Manhattan | 10033 | Washington Heights | 17 | 1 | 16 |
| Queens | 11375 | Forest Hills | 17 | 1 | 16 |
| Bronx | 10462 | Parkchester, Van Nest | 16 | 0 | 16 |
| Brooklyn | 11207 | East New York, Bushwick | 16 | 0 | 16 |
| Brooklyn | 11233 | Bedford-Stuyvesant, Ocean Hill | 16 | 0 | 16 |
| Manhattan | 10026 | Harlem | 16 | 0 | 16 |
| Queens | 11355 | Flushing | 16 | 0 | 16 |
| Manhattan | 10006 | Financial District | 15 | 0 | 15 |
| Queens | 11430 | JFK Airport | 15 | 0 | 15 |
| Queens | 11102 | Astoria | 16 | 2 | 14 |
| Manhattan | 10032 | Washington Heights | 15 | 1 | 14 |
| Bronx | 10463 | Kingsbridge, Riverdale | 14 | 0 | 14 |
| Brooklyn | 11204 | Bensonhurst, Borough Park | 14 | 0 | 14 |
| Brooklyn | 11219 | Borough Park | 14 | 0 | 14 |
| Manhattan | 10005 | Financial District | 14 | 0 | 14 |
| Queens | 11104 | Sunnyside | 14 | 0 | 14 |
| Queens | 11432 | Jamaica | 14 | 0 | 14 |
| Manhattan | 10031 | Hamilton Heights | 14 | 1 | 13 |
| Brooklyn | 11229 | Sheepshead Bay, Homecrest | 12 | 0 | 12 |
| Manhattan | 10035 | East Harlem | 12 | 1 | 11 |
| Bronx | 10454 | Mott Haven, Port Morris | 11 | 0 | 11 |
| Bronx | 10468 | Fordham, Kingsbridge Heights | 11 | 0 | 11 |
| Brooklyn | 11203 | East Flatbush | 11 | 0 | 11 |
| Brooklyn | 11210 | Flatbush, Midwood | 11 | 0 | 11 |
| Brooklyn | 11213 | Crown Heights | 11 | 0 | 11 |
| Brooklyn | 11234 | Marine Park, Flatlands, Mill Basin | 11 | 0 | 11 |
| Manhattan | 10034 | Inwood | 11 | 0 | 11 |
| Manhattan | 10075 | Upper East Side | 11 | 0 | 11 |
| Bronx | 10474 | Hunts Point | 10 | 0 | 10 |
| Manhattan | 10030 | Harlem | 10 | 0 | 10 |
| Queens | 11378 | Maspeth | 10 | 0 | 10 |

## Target lists for the harvest tasks

The areas of the table above, split three ways so each harvest task has its own
list. Each line: ZIP, names to search for, cafes without a mention of the independent
cafes there. Most missing first.

### Manhattan

37 areas, 1521 of 1608 cafes without a mention.

- 10003 (East Village, Union Square, NoHo, Gramercy): 109 of 118
- 10012 (SoHo, Nolita, NoHo, Greenwich Village): 95 of 101
- 10019 (Hell's Kitchen, Midtown): 86 of 87
- 10013 (Tribeca, Chinatown, Little Italy, SoHo): 83 of 91
- 10001 (Chelsea, NoMad, Koreatown, Hudson Yards): 83 of 87
- 10002 (Lower East Side, Chinatown): 79 of 85
- 10018 (Midtown, Garment District): 76 of 78
- 10016 (Murray Hill, Kips Bay, NoMad): 72 of 75
- 10011 (Chelsea, Greenwich Village): 69 of 71
- 10036 (Hell's Kitchen, Midtown, Times Square): 66 of 67
- 10022 (Midtown East): 60 of 60
- 10014 (West Village, Meatpacking District, Hudson Square): 59 of 67
- 10017 (Midtown East): 53 of 53
- 10009 (East Village, Alphabet City, Stuyvesant Town): 48 of 52
- 10025 (Upper West Side, Manhattan Valley, Morningside Heights): 34 of 40
- 10024 (Upper West Side): 34 of 37
- 10021 (Upper East Side): 31 of 33
- 10010 (Flatiron, Gramercy): 31 of 31
- 10027 (Harlem, Morningside Heights): 30 of 33
- 10029 (East Harlem): 30 of 32
- 10065 (Upper East Side): 29 of 30
- 10023 (Upper West Side, Lincoln Square): 28 of 30
- 10028 (Upper East Side, Yorkville): 26 of 28
- 10007 (Tribeca, Civic Center): 23 of 23
- 10038 (Financial District, South Street Seaport): 19 of 22
- 10004 (Financial District): 19 of 20
- 10128 (Upper East Side, Yorkville, Carnegie Hill): 18 of 22
- 10033 (Washington Heights): 16 of 17
- 10026 (Harlem): 16 of 16
- 10006 (Financial District): 15 of 15
- 10032 (Washington Heights): 14 of 15
- 10005 (Financial District): 14 of 14
- 10031 (Hamilton Heights): 13 of 14
- 10035 (East Harlem): 11 of 12
- 10034 (Inwood): 11 of 11
- 10075 (Upper East Side): 11 of 11
- 10030 (Harlem): 10 of 10

### Brooklyn

32 areas, 1041 of 1088 cafes without a mention.

- 11215 (Park Slope, Gowanus, Windsor Terrace): 81 of 82
- 11201 (Downtown Brooklyn, Brooklyn Heights, DUMBO, Boerum Hill): 76 of 77
- 11211 (Williamsburg, East Williamsburg): 68 of 77
- 11222 (Greenpoint): 54 of 63
- 11238 (Prospect Heights, Clinton Hill, Crown Heights): 49 of 52
- 11249 (Williamsburg): 45 of 51
- 11216 (Bedford-Stuyvesant, Crown Heights): 43 of 46
- 11237 (Bushwick): 43 of 46
- 11206 (East Williamsburg, Bushwick, Bedford-Stuyvesant): 42 of 44
- 11231 (Carroll Gardens, Red Hook, Cobble Hill): 41 of 41
- 11209 (Bay Ridge): 40 of 40
- 11217 (Boerum Hill, Park Slope, Fort Greene): 35 of 37
- 11214 (Bensonhurst, Bath Beach): 35 of 35
- 11220 (Sunset Park): 34 of 35
- 11232 (Sunset Park, Greenwood Heights): 33 of 33
- 11221 (Bushwick, Bedford-Stuyvesant): 32 of 34
- 11223 (Gravesend): 32 of 32
- 11225 (Crown Heights, Prospect Lefferts Gardens): 29 of 29
- 11235 (Brighton Beach, Sheepshead Bay, Manhattan Beach): 28 of 28
- 11205 (Clinton Hill, Fort Greene, Bedford-Stuyvesant): 25 of 27
- 11226 (Flatbush, Ditmas Park): 25 of 27
- 11230 (Midwood): 18 of 19
- 11218 (Kensington, Windsor Terrace): 17 of 17
- 11207 (East New York, Bushwick): 16 of 16
- 11233 (Bedford-Stuyvesant, Ocean Hill): 16 of 16
- 11204 (Bensonhurst, Borough Park): 14 of 14
- 11219 (Borough Park): 14 of 14
- 11229 (Sheepshead Bay, Homecrest): 12 of 12
- 11203 (East Flatbush): 11 of 11
- 11210 (Flatbush, Midwood): 11 of 11
- 11213 (Crown Heights): 11 of 11
- 11234 (Marine Park, Flatlands, Mill Basin): 11 of 11

### Queens, Bronx and Staten Island

29 areas, 680 of 701 cafes without a mention.

- 11101 (Queens, Long Island City): 76 of 77
- 11354 (Queens, Flushing): 63 of 63
- 11385 (Queens, Ridgewood, Glendale): 50 of 52
- 11103 (Queens, Astoria): 42 of 45
- 11373 (Queens, Elmhurst): 31 of 34
- 11105 (Queens, Astoria, Ditmars): 28 of 30
- 11358 (Queens, Flushing, Auburndale): 25 of 25
- 11368 (Queens, Corona): 24 of 24
- 10314 (Staten Island, Bulls Head, New Springville, Westerleigh): 24 of 24
- 11372 (Queens, Jackson Heights): 22 of 24
- 10458 (Bronx, Fordham, Belmont): 21 of 22
- 11377 (Queens, Woodside): 20 of 23
- 11106 (Queens, Astoria): 20 of 21
- 11361 (Queens, Bayside): 20 of 20
- 10461 (Bronx, Morris Park, Pelham Bay, Westchester Square): 19 of 19
- 10451 (Bronx, Grand Concourse, Melrose): 17 of 17
- 10306 (Staten Island, New Dorp, Midland Beach): 17 of 17
- 11375 (Queens, Forest Hills): 16 of 17
- 10462 (Bronx, Parkchester, Van Nest): 16 of 16
- 11355 (Queens, Flushing): 16 of 16
- 11430 (Queens, JFK Airport): 15 of 15
- 11102 (Queens, Astoria): 14 of 16
- 10463 (Bronx, Kingsbridge, Riverdale): 14 of 14
- 11104 (Queens, Sunnyside): 14 of 14
- 11432 (Queens, Jamaica): 14 of 14
- 10454 (Bronx, Mott Haven, Port Morris): 11 of 11
- 10468 (Bronx, Fordham, Kingsbridge Heights): 11 of 11
- 10474 (Bronx, Hunts Point): 10 of 10
- 11378 (Queens, Maspeth): 10 of 10
