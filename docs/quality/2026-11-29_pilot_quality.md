# Pilot quality check (task 36, 2026-11-29)

Is the pilot data (task 34 harvest plus the task 35 re-extraction of the 14
legacy TikTok posts) good enough to scale up? This note measures attribute
precision, match precision and extraction recall. It also settles the
whole-list-claim question.

**Headline:** attribute precision 45/60 = 75.0% (Reddit 29/30 = 96.7%, TikTok
16/30 = 53.3%). Auto-match precision 19/19 = 100%. Review-match precision 13/15
= 86.7% (1 wrong, 1 unsure). Recall 35/45 = 77.8% on the 14 legacy posts and
14/20 = 70.0% on 5 random pilot documents, 49/65 = 75.4% combined.
**No-go** (details at the end).

## 1. Method

Pool, queried 2026-11-29: non-superseded mentions whose `extractor_version` is
like `agent-%`. That gives 96 mentions (50 Reddit, 46 TikTok) with 156
attributes (74 Reddit, 82 TikTok). 34 mentions have `cafe_id` set: 19
auto-matches (`needs_review = false`) and 15 review matches (`needs_review =
true`). The 23 legacy mentions are superseded and excluded.

- **Attribute sample.** There is one row per (mention, attribute key) in the pool.
  `select setseed(0.36)`, then `random()` per row, then the first 30 rows per
  source by that order (`row_number() over (partition by source_name order by
  random)`). 60 of 156 attributes, stratified at 30 Reddit and 30 TikTok (the spec
  asks for at least 20 each).
- **Match sample.** The pool has fewer linked mentions than the spec's 40 (34),
  and fewer auto-matches than 25 (19). So **every** linked mention was judged:
  all 19 auto and all 15 review. There was no sampling. The report has 34 match
  judgements, not 40, because the pool holds only 34 linked mentions.
- **Attribute judgement.** Each evidence quote was read in the full document
  body. Verdicts: `correct`, `wrong value`, `wrong cafe` (the quote is about
  another venue), `unsupported` (the quote does not support the value). Quotes
  that serve as evidence for several venues of one list got a sub-verdict under
  the rule in section 4: `list_explicit` (counted as correct) or
  `unsupported_hook` (counted as unsupported).
- **Match judgement.** The mention (raw name, location hint, the comment or
  caption around it) was compared with the cafe row (name, address, borough).
  Verdicts: correct, wrong, unsure.
- **Recall.** For the legacy set, every attribute clearly stated about a specific
  venue was labelled, by hand, in all 14 legacy posts (documents 1 to 14), then
  compared with the extracted attributes. The same was done for 5 random pilot
  documents: `select setseed(0.3636)`, then `random()` over documents 15 to 112,
  first 5, which gave 49, 18, 48, 57 and 63. "Clearly stated" means the text
  assigns the value to that venue. List headlines and question context do not
  count.

## 2. Sample ids

Attribute sample, 60 (mention id: attribute):

- Reddit (30): 28:food, 30:wifi, 31:laptop_friendly, 32:outlets, 34:seating,
  35:open_late, 36:open_late, 37:outlets, 37:wifi, 39:bathroom,
  39:seating_types, 40:vibe, 42:noise, 44:best_times, 46:vibe, 47:noise,
  50:laptop_policy, 52:laptop_policy, 54:laptop_friendly, 55:wifi,
  56:laptop_policy, 59:laptop_policy, 63:wifi, 64:laptop_friendly,
  68:laptop_friendly, 68:outlets, 69:what_to_order, 74:seating,
  75:laptop_friendly, 77:vibe.
- TikTok (30): 79:laptop_friendly, 80:laptop_friendly, 82:laptop_friendly,
  83:laptop_friendly, 85:laptop_friendly, 89:laptop_friendly, 91:wifi,
  94:what_to_order, 99:what_to_order, 100:what_to_order, 102:laptop_friendly,
  102:open_late, 104:open_late, 105:laptop_friendly, 106:laptop_friendly,
  107:noise, 111:laptop_friendly, 112:laptop_friendly, 114:open_late,
  114:what_to_order, 115:laptop_friendly, 116:open_late, 116:wifi,
  117:laptop_friendly, 119:laptop_friendly, 120:what_to_order, 121:seating,
  122:outlets, 123:noise, 124:laptop_friendly.

Mentions in the attribute sample (54 distinct): 28, 30, 31, 32, 34, 35, 36, 37,
39, 40, 42, 44, 46, 47, 50, 52, 54, 55, 56, 59, 63, 64, 68, 69, 74, 75, 77, 79,
80, 82, 83, 85, 89, 91, 94, 99, 100, 102, 104, 105, 106, 107, 111, 112, 114,
115, 116, 117, 119, 120, 121, 122, 123, 124.

Match sample, all 34 linked mentions:

- Auto (19): 28, 32, 37, 38, 46, 50, 53, 58, 67, 71, 72, 75, 76, 94, 103, 112,
  115, 120, 123.
- Review (15): 31, 35, 36, 45, 47, 54, 57, 59, 83, 88, 93, 102, 106, 109, 111.

Recall documents: legacy 1 to 14; pilot 18, 48, 49, 57, 63.

## 3. Attribute judgements (60)

| Mention | Doc | Source | Attribute = value | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 28 | 16 | reddit | food = light_menu | correct | "has breakfast and lunch food" |
| 30 | 16 | reddit | wifi = good | correct | |
| 31 | 16 | reddit | laptop_friendly = yes | correct | |
| 32 | 16 | reddit | outlets = many | correct | "a lot of plugs" |
| 34 | 17 | reddit | seating = limited | correct | |
| 35 | 17 | reddit | open_late = true | correct | |
| 36 | 17 | reddit | open_late = true | correct | "24/7" |
| 37 | 17 | reddit | outlets = many | correct | |
| 37 | 17 | reddit | wifi = good | correct | |
| 39 | 18 | reddit | bathroom = yes | correct | |
| 39 | 18 | reddit | seating_types = [outdoor] | correct | |
| 40 | 18 | reddit | vibe = [cozy] | correct | |
| 42 | 18 | reddit | noise = quiet | list_explicit | "All those are where I go for quieter vibes" (7-item list) |
| 44 | 18 | reddit | best_times = weekdays... | correct | |
| 46 | 18 | reddit | vibe = [cozy] | correct | |
| 47 | 18 | reddit | noise = quiet | list_explicit | same quote as 42 |
| 50 | 19 | reddit | laptop_policy = no_laptops | correct | |
| 52 | 19 | reddit | laptop_policy = no_laptops | correct | |
| 54 | 19 | reddit | laptop_friendly = limited | correct | "no laptops during certain hours" |
| 55 | 19 | reddit | wifi = none | correct | |
| 56 | 19 | reddit | laptop_policy = weekends_no_laptops | correct | |
| 59 | 19 | reddit | laptop_policy = no_laptops | correct | |
| 63 | 20 | reddit | wifi = available | unsupported | "Most places require you to have a hotspot, but [it] is fantastic": wifi is inferred, not stated |
| 64 | 20 | reddit | laptop_friendly = yes | list_explicit | "All laptop / work friendly" (3-item list) |
| 68 | 22 | reddit | laptop_friendly = yes | correct | |
| 68 | 22 | reddit | outlets = many | correct | |
| 69 | 22 | reddit | what_to_order = [tea] | correct | |
| 74 | 25 | reddit | seating = ample | correct | chain-wide "locations are often pretty big" |
| 75 | 25 | reddit | laptop_friendly = yes | correct | |
| 77 | 25 | reddit | vibe = [bright] | correct | "amazing light" |
| 79 | 26 | tiktok | laptop_friendly = yes | unsupported_hook | "nyc spots to work from that feel like a christmas movie" |
| 80 | 26 | tiktok | laptop_friendly = yes | unsupported_hook | same hook |
| 82 | 27 | tiktok | laptop_friendly = yes | unsupported_hook | "these five have a dedicated laptop room or tables built for it": part of the opening hook, and hedged by "most of them are laptop friendly monday through friday" |
| 83 | 27 | tiktok | laptop_friendly = yes | unsupported_hook | same |
| 85 | 27 | tiktok | laptop_friendly = yes | unsupported_hook | same |
| 89 | 28 | tiktok | laptop_friendly = yes | unsupported_hook | "work cafes in nyc for a full day at your laptop" |
| 91 | 29 | tiktok | wifi = available | unsupported_hook | "remote work spots in nyc where you can post up with wifi and outlets"; the list also pins cocktail bars |
| 94 | 30 | tiktok | what_to_order = [cookie] | correct | |
| 99 | 88 | tiktok | what_to_order = 4 desserts | correct | |
| 100 | 89 | tiktok | what_to_order = [salt breads] | correct | |
| 102 | 1 | tiktok | laptop_friendly = yes | unsupported_hook | "late night cafes in nyc where you can actually get work done on a laptop" (5 pins) |
| 102 | 1 | tiktok | open_late = true | correct | "stays open til 3am" |
| 104 | 1 | tiktok | open_late = true | unsupported_hook | "where to work in nyc after 10pm without a bar tab" |
| 105 | 1 | tiktok | laptop_friendly = yes | unsupported_hook | same hook as 102 |
| 106 | 2 | tiktok | laptop_friendly = yes | unsupported_hook | "where you can actually open a laptop and stay a while" (4 pins) |
| 107 | 2 | tiktok | noise = quiet | unsupported_hook | "quiet cafes with plants in nyc" |
| 111 | 3 | tiktok | laptop_friendly = yes | unsupported_hook | "cafes in nyc where you can work all day"; the body's "these laptop spots" would have been list_explicit |
| 112 | 3 | tiktok | laptop_friendly = yes | unsupported_hook | same |
| 114 | 4 | tiktok | open_late = true | correct | "stays open til 11" |
| 114 | 4 | tiktok | what_to_order = [chai lattes] | correct | |
| 115 | 5 | tiktok | laptop_friendly = yes | correct | single-venue post |
| 116 | 6 | tiktok | open_late = true | correct | |
| 116 | 6 | tiktok | wifi = available | correct | |
| 117 | 7 | tiktok | laptop_friendly = yes | correct | single-venue post |
| 119 | 9 | tiktok | laptop_friendly = yes | correct | |
| 120 | 10 | tiktok | what_to_order = [margherita] | correct | |
| 121 | 11 | tiktok | seating = ample | correct | |
| 122 | 12 | tiktok | outlets = many | correct | |
| 123 | 13 | tiktok | noise = quiet | correct | |
| 124 | 14 | tiktok | laptop_friendly = yes | correct | |

Verdict counts: 42 correct, 3 list_explicit, 14 unsupported_hook, 1 unsupported.
0 wrong value, 0 wrong cafe.

### Precision

| Scope | Under the list rule (section 4) | Strict (no list claims) | Lenient (every list claim) |
| --- | --- | --- | --- |
| Overall | **45/60 = 75.0%** | 42/60 = 70.0% | 59/60 = 98.3% |
| Reddit | **29/30 = 96.7%** | 26/30 = 86.7% | 29/30 = 96.7% |
| TikTok | **16/30 = 53.3%** | 16/30 = 53.3% | 30/30 = 100% |

The headline is the first column. The lenient column shows that the outcome
depends entirely on the list rule. Every TikTok failure is a list headline used
as evidence for one venue.

Per attribute, under the list rule:

| Attribute | Correct / judged |
| --- | --- |
| laptop_friendly | 9/20 = 45% |
| wifi | 4/6 = 67% |
| open_late | 5/6 = 83% |
| noise | 3/4 = 75% |
| what_to_order | 6/6 |
| outlets | 4/4 |
| laptop_policy | 4/4 |
| seating | 3/3 |
| vibe | 3/3 |
| food, bathroom, seating_types, best_times | 1/1 each |

## 4. Decision: one claim about a whole list

**Question (task 34 review).** Does one claim about a whole TikTok list ("these
five have a laptop room") count as evidence for each venue in it?

**Decision.** It counts for each venue only when all three conditions hold:

1. The sentence quantifies over the listed venues explicitly ("these five", "all
   of these", "All those are", "each of them", "both").
2. The document does not hedge it ("most of them", "some of these").
3. The value is the claim itself, not something read into a theme.

Such attributes are kept, and should be stored with `scope: "list"` (see changes)
so the front end can weight them below a venue-specific statement. A **hook**
does not count for any venue: a headline or SEO line of the form "cafes in nyc
where you can X" or "quiet cafes with plants". That is a topic label, not a claim
about each pin. Document 29's hook "where you can post up with wifi and outlets"
pins cocktail bars next to cafes. For a single-venue post the headline is about
that venue and counts as direct evidence.

Document 27 fails the rule. "these five have a dedicated laptop room or tables
built for it" is part of the opening hook, and the next sentence, "most of them
are laptop friendly monday through friday", hedges exactly the value stored
(laptop_friendly = yes for every pin). It breaks condition 2, so mentions 82, 83
and 85 were judged unsupported_hook.

Document 3 is a quoting failure, not an extraction failure. Its laptop_friendly
values are supported elsewhere in the post ("these laptop spots ... have back
tables and crowds that are mostly on macbooks"), but the stored quote is the
hook. The fix is to re-quote these four mentions, not to drop them.

**How often it happens** (whole pool, evidence string shared by at least 2
mentions of one document):

| Source | Shared-evidence attributes | Documents with any | laptop_friendly shared |
| --- | --- | --- | --- |
| TikTok | 38/82 = 46% | 7 of 24 | 25/35 = 71% |
| Reddit | 11/74 = 15% | 4 of 8 | 6/19 = 32% |
| All | 49/156 = 31% | 11 of 32 | 31/54 = 57% |

In the sample, 17 of 60 attributes were list-scoped: 3 met the rule and 14 were
hooks. The validator cannot catch hooks today. `NEAR_CAFE_CHARS = 400` is longer
than a whole TikTok caption, so a headline is "near" every pin.

## 5. Match judgements (34)

Auto (19), all correct:

| Mention | Raw name, hint | Cafe (address, borough) | Verdict |
| --- | --- | --- | --- |
| 28 | Brew Memories, Park Slope | Brew Memories (295 7th Ave, Brooklyn) | correct |
| 32 | Padmore's, Bed Stuy | PADMORE'S (1223 Bedford Ave, Brooklyn) | correct |
| 37 | Mokafe, Times Square | MOKAFÉ (687 8th Ave, Manhattan) | correct (Brooklyn and Queens namesakes avoided) |
| 38 | Seoul Sweets, Koreatown | Seoul Sweets (308 5th Ave, Manhattan) | correct |
| 46 | paper coffee, Nomad | Paper Coffee (44 W 29th St, Manhattan) | correct |
| 50 | Abraco, East Village | ABRACO (81 E 7th St, Manhattan) | correct |
| 53 | Dear Han cafe, Woodside | DEAR HAN CAFE (59-02 Woodside Ave, Queens) | correct |
| 58 | Madame Bonte Cafe, Upper East Side | MADAME BONTE (1834 2nd Ave, Manhattan) | correct (comment says "on 84th"; it is the only cafe of that name in the table, so read as a misremembered street) |
| 67 | Cafe Flor, Chelsea | Cafe-Flor (218 8th Ave, Manhattan) | correct |
| 71 | kosmic community anti bar, Alphabet City | KOSMIC COMMUNITY ANTI BAR (115 Ave C, Manhattan) | correct |
| 72 | red rover, Greenpoint | RED ROVER (928 Manhattan Ave, Brooklyn) | correct |
| 75 | Madame Bonte, Upper East Side | MADAME BONTE (1834 2nd Ave, Manhattan) | correct |
| 76 | Stella & Fly, Upper East Side | STELLA & FLY (1705 1st Ave, Manhattan) | correct |
| 94 | Culture Espresso, Midtown | CULTURE ESPRESSO (72 W 38th St, Manhattan) | correct |
| 103 | No More Cafe, East Village | NO MORE CAFE (352 E 13th St, Manhattan) | correct |
| 112 | Ludlow Coffee Supply, Lower East Side | LUDLOW COFFEE SUPPLY (176 Ludlow St, Manhattan) | correct |
| 115 | No More Cafe, East Village | NO MORE CAFE (352 E 13th St, Manhattan) | correct |
| 120 | Café Maud, East Village | Café Maud (132 2nd Ave, Manhattan) | correct |
| 123 | Still Life, Gowanus | Still Life (573 Sackett St, Brooklyn) | correct |

Review (15):

| Mention | Raw name, hint | Candidate cafe | Verdict |
| --- | --- | --- | --- |
| 31 | Grizzly coffee, Coney Island Ave | Grizzly Coffee (992 Coney Island Ave, Brooklyn) | correct (the street hint matches the address, see changes) |
| 35 | Cafe Reggio, none | Caffe Reggio (119 MacDougal St) | correct |
| 36 | Corgi cafe, none | CORGI CAFE (121 E 27th St) | unsure (no place in the comment) |
| 45 | Mushtari Cafe, none | MUSHTARI CAFE (34 W 126th St) | correct |
| 47 | Plowshare, none | PLOWSHARES COFFEE (2730 Broadway, near 105th) | **wrong**: comment says "Plowshare (125th)"; the 125th St branch is PLOWSHARES COFFEE ROASTERS (1351 Amsterdam Ave, cafe 1485) |
| 54 | Ground Support, none | GROUND SUPPORT CAFE (399 W Broadway) | correct |
| 57 | La Cabra, Bushwick | LA CABRA (1329 Willoughby Ave, Brooklyn) | correct ("roastery in Bushwick") |
| 59 | Sey Coffee, none | SEY COFFEE (18 Grattan St, Brooklyn) | correct |
| 83, 88, 93, 111 | Hungry Llama, none | Hungry Llama (679 Washington St) | correct (4) |
| 102 | Caffe Reggio, none | Caffe Reggio (119 MacDougal St) | correct |
| 106 | Lazy Suzy Cafe & Shop, none | LAZY SUZY CAFE & SHOP (703 Hart St, Brooklyn) | correct |
| 109 | Urban Backyard, Hudson Square | URBAN BACKYARD (161 6th Ave) | correct (the Mulberry St branch was correctly passed over) |

| Match type | Correct / judged |
| --- | --- |
| Auto | **19/19 = 100%** |
| Review | **13/15 = 86.7%** (13/14 = 92.9% excluding the unsure one) |

**Wrong auto-matches fixed: 0.** No product row was changed. The one wrong
candidate (mention 47) is a review match, already `needs_review = true`, so it is
out of this task's fix scope and listed under changes.

## 6. Recall

### Legacy labelled set (documents 1 to 14)

Clearly stated, venue-specific attributes (✓ extracted with the right value, ✗
missed or lossy):

| Doc | Venue | Labelled attributes |
| --- | --- | --- |
| 1 | Caffe Reggio | closes 27:00 ✓, open_late ✓ |
| 1 | The West Brooklyn | wifi available ✓, open_late ✗ ("free wifi until 2am") |
| 1 | No More Cafe | open_late ✓ (the "zero-proof cafe in the east village" for "after 10pm") |
| 1 | 11 Howard | no mention extracted (a hotel lounge, so arguably out of scope; venue recall miss) |
| 2 | 4 pins | none: the only claims are the hook and unassigned features ("swing chairs, a big communal table") |
| 3 | 4 pins | none direct; list_explicit laptop_friendly for all 4 ("these laptop spots ... mostly on macbooks"), extracted 4/4 but quoting the hook |
| 4 | Dayglow | closes 23:00 ✓, open_late ✓, what_to_order ✗ (has "chai lattes" but missed "the totoro"), laptop_friendly ✓ |
| 5 | No More Cafe | open_late ✓, laptop_friendly ✓, closes 24:00 ✗ ("until midnight") |
| 6 | The West Brooklyn | wifi ✓, closes 26:00 ✓, open_late ✓, laptop_friendly ✓, outlets ✗ ("plugs"), opens 07:00 ✗ ("from 7am") |
| 7 | Rêve Coffee | opens ✓, wifi ✓, what_to_order ✓, laptop_friendly ✓, outlets ✗ |
| 8 | SEMM | seating ✓, laptop_friendly ✓, wifi ✗ (stored `available`; text says "on all week except weekends") |
| 9 | Frame Cafe Soho | wifi ✓, what_to_order ✓, laptop_friendly ✓, outlets ✗ |
| 10 | Café Maud | wifi ✓, what_to_order ✓, laptop_friendly ✓, food full_menu ✗ ("all-day pizza bar") |
| 11 | SEMM | seating ✓, laptop_friendly ✓ (a "booth" has no seating_types value) |
| 12 | Dark Matter Coffee | opens ✓, outlets ✓, seating ✓, what_to_order ✓, laptop_friendly ✓ |
| 13 | Still Life | noise ✓ |
| 14 | Frame Cafe Soho | wifi ✓, laptop_friendly ✓, outlets ✗ |

Legacy recall: **35/45 = 77.8%**. Venue recall: 23/24 pins.

| Attribute | Recall |
| --- | --- |
| laptop_friendly | 10/10 |
| what_to_order | 4/5 |
| seating | 3/3 |
| noise | 1/1 |
| wifi | 6/7 |
| open_late | 5/6 |
| closes | 3/4 |
| opens | 2/3 |
| outlets | **1/5** |
| food | 0/1 |

This confirms the known misses from task 35: outlets in docs 6, 7, 9 and 14, the
missing 11 Howard mention, and SEMM's partial-week wifi. The root cause of the
outlets misses is that the text states only presence ("wifi, outlets", "plugs"),
and `outlets` has no value for "present, amount unknown". The agent left it out
rather than guess `few` or `many`.

The 14 legacy posts also carry 58 extracted attributes. 22 of those are not in
the labelled set: 12 in doc 2, plus the hook-only laptop_friendly and open_late
on the doc 1 pins.

### 5 random pilot documents (18, 48, 49, 57, 63)

| Doc | Content | Labelled | Extracted correctly |
| --- | --- | --- | --- |
| 48 | caption with no venue | 0 | 0 |
| 49 | hashtags only, no venue | 0 | 0 |
| 63 | one drink, no venue named | 0 | 0 |
| 57 | tea-room guide, 5 venues | 7 (what_to_order for 4 venues, Prince vibe bright, Soft Hours vibe minimal, Majorelle price $$$) | 2 (both vibes); 3 of 5 venues got no mention |
| 18 | Reddit thread | 13 direct (anew: wifi, outlets, bathroom, seating, seating_types; Boyfriend Co-Op: vibe, food; Lulla's: vibe, best_times; paper coffee vibe; devocion best_times; Hide and Seek and Sweetleaf laptop_friendly) | 12 (anew outlets missed); list_explicit "quieter vibes" 3/4 |

Pilot recall: **14/20 = 70.0%**. Combined: **49/65 = 75.4%**. Three of the five
random pilot documents have no extractable venue: a third of the TikTok harvest
is noise for this product.

## 7. Top failure patterns

1. **List hooks used as per-venue evidence (TikTok).** This causes 14 of the 15
   precision failures, and laptop_friendly takes 11 of them. Examples: "cafes in
   nyc where you can work all day" is stored as laptop_friendly = yes for every
   pin. "quiet cafes with plants in nyc" is stored as noise = quiet for four
   venues.
2. **Presence without quantity is dropped (outlets).** Recall for outlets is 1/5:
   "free wifi and plugs from 7am" and "it has outlets, wifi and french windows"
   got wifi but no outlets.
3. **Times and closings left implicit.** "work until midnight", "plugs from 7am"
   and "free wifi until 2am" were not turned into `closes`, `opens` or
   `open_late`.
4. **Partial-schedule values collapse.** "the wifi is on all week except
   weekends" became wifi = available.
5. **Inference stored as fact (Reddit, rare).** "Most places require you to have
   a hotspot, but [it] is fantastic" became wifi = available.
6. **Location hints in brackets and street names are not used.** "Plowshare
   (125th)" got no hint and was matched to the 105th St branch. "Grizzly coffee
   on Coney Island Ave" was kept as a location hint, not an `address_hint`, so a
   correct match went to review.
7. **Multi-venue guide posts lose venues.** Doc 57 has five venues; three got no
   mention.

## 8. Gate and changes

Gate: attribute precision >= 90% and auto-match precision >= 95%.

- Attribute precision 45/60 = 75.0%: **fails** (Reddit alone passes at 29/30).
- Auto-match precision 19/19 = 100%: passes.

Concrete changes, in priority order:

1. **Validator: block shared hook evidence.** In a document with more than one
   mention, reject an attribute whose normalised evidence is used by 2 or more
   mentions (reason `shared_evidence`), unless the attribute carries `scope:
   "list"` and the quote contains a list quantifier (`these`, `all`, `each`,
   `every`, `both`, `those`). Also require that the cafe name nearest to the
   evidence is the mention's own name; skip this nearest-name check when `scope`
   is `"list"`, since a list claim is by design nearest to only one of its pins.
   Expected effect on the sample: the 14 hook attributes are rejected and the 16
   remaining TikTok attributes are all correct. The validator cannot detect a
   hedge such as doc 27's "most of them" (that quote contains "these" and would
   pass with `scope: "list"`), so the extraction guide must handle hedges: a
   hedged list claim is not evidence for any single venue.
2. **Vocabulary v2** (bump `VOCAB_VERSION`):
   - add `outlets = "some"` (present, amount unknown);
   - add `wifi = "weekdays_only"`, or a general `wifi_schedule` text field;
   - add `booths` to `seating_types`;
   - add an optional per-attribute `scope` (`venue` | `list`, default `venue`).
3. **Extraction instructions for the agent:**
   - never use a headline or hook as evidence for one pin of several;
   - extract "until midnight", "from 7am" and "til 2am" as `closes`, `opens` and
     `open_late`;
   - record presence-only outlets and wifi;
   - put street and cross-street hints ("125th", "Coney Island Ave", "on 84th")
     in `address_hint`;
   - emit one mention per numbered or emoji-headed venue in guide posts;
   - mark list claims with `scope: "list"`;
   - skip documents with no named venue.
4. **Matcher:**
   - when `address_hint` names a street that matches the candidate's address
     street, treat it as `address_match` (it would have auto-matched mention 31);
   - when `address_hint` is a cross-street number, prefer the branch whose
     address is nearer (it would have picked cafe 1485 for mention 47).
   No constant changes are needed: auto precision is 100%, and
   `AUTO_MATCH_NAME_SCORE = 92` and `HINT_SLACK_M = 300` held. The sample is
   small (19), so re-measure after the first scaled run.
5. **Re-run extraction for the 7 TikTok list documents** (1, 2, 3, 26, 27, 28,
   29) after changes 1 to 3. Re-measure this gate before task 37.

No-go: attribute precision 75.0% (45/60) is below the 90% gate; auto-match precision 100% (19/19) passes.
