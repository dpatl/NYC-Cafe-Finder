# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-30 (about 15:50 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**The new home screen is here. You open the app on a full-screen map with a floating search bar
and a list of cafes in a sheet (a card that slides over the map).** Pins look like your picked
mockup (option B "Floating cards"). It runs on your computer: `npm --prefix web run viewer`. We
know of **no public app**.

**What you can do today:** move the map, search in plain words, tap a row or pin, and open a page
for that cafe.

**Not there yet, or gone for now:**

- **The list does not follow the map.** It shows the opening area (East Village / Union Square),
  or your search results, at most 100 rows (task 453 makes it follow).
- **No filter chips** (small filter buttons). The old home's removable filters are gone until
  task 455 brings chips. The old example search links and "Show more" are gone too.
- **A cafe still opens as the old page**, not over the map (idea 127).
- No score, no "near me", no "open now". **No real cafe has opening hours.**

**Caution:** the browser checks used made-up test data (42 mapped cafes). We have no record that
the new home was checked in a browser against your live cafes.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 78 | 75 |
| Tasks approved and waiting | 15 | 18 |
| Draft tasks | 101 | 94 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`), unchanged since the previous report:

| Data | Now |
| --- | --- |
| Cafes / eligible to show | 4,648 / 4,500 |
| Cafes with a map position / with a website | 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 |
| Creators / documents | 150 / 435 |
| Mentions (current): linked to a cafe / not linked | 1,930: 1,054 / 876 |
| Mentions flagged for review / cafe match reviews pending | 1,390 / 4,868 |
| Eligible cafes with a confirmed mention | 369 |

"Confirmed" means matched to the cafe with no review flag.

## 2. Needs the owner

No task is blocked, and **building can go on without you** (15 tasks are approved). These are open.

**Questions that shape the new screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (questions in section 8). Tasks 359, 360 and 385 wait on it. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Your picked picture hides the search bar
  and chips. Keep them visible? Reply **"140: yes"** or **"140: no"**, ideally before task 461.
- **Rows with no facts (idea 136).** About 97% of cafes have no confirmed fact. To see 2 or 3
  versions of such a row, reply **"/factory-plan nyc-cafe-web 136"**.

**New drafts from this run** (optional improvements; reply "approve" or "reject" with numbers)

- **500:** on short phones and in landscape the sheet covers most of the screen or the search bar.
- **501:** during a search the list still says "Cafes nearby"; "Show all cafes" is misleading.
- **502:** after "Clear", keyboard users lose their place.
- **503, 504:** the chosen pin can hide a group's count; the hand cursor can vanish.
- **498, 499:** addresses read "Jfk" or "Of The"; three repeat their area.
- **495** (updated): on phones the map credit hides part of a pin, and a tap just below it opens
  the OpenStreetMap page instead of the cafe. We suggest **"approve 495"**.

**Still waiting from before**

- **493, 494:** capitals and small words in names. **496:** phone map credit repeats names.
  **497:** turning off a chip can rarely change another.
- **Keys for live checks (361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **416:** delete five unused font files. Reply **"approve 416"**.
- **371** waits on a retired task (370), and it and 385 add to the old cafe page that idea 127
  replaces. We suggest **"reject 371 385"**.
- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **Small look fixes:** **"approve 419 420 421 425 426 427 429 430 431 433"**, or name some.
- **Small text and privacy fixes:** **"approve 394 395 396 387 388 397"** (includes never showing
  or linking a Reddit person's page).
- The other draft tasks are not listed one by one here.

**Other open items**

- **Two new ideas, not yet scored:** 156 (a search for a place with no cafes should move the map
  there) and 157 (on a phone, show more than one clear pin on opening).
- **Ideas 44 and 62** (browser tests, "Show on map") stay open: 44 has no browser test command and
  62 has one draft test (203). Reply **"close 44 62"** or say what to do.
- **Recorded at earlier reports, not rechecked now:**
  [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) was open (**"merge 207"**); a "cf"
  commit (`web/cloudflare.config.ts`) was only on your computer (push or drop it?); nobody is
  recorded as checking who can open the Cloudflare previews; the config has no price for the
  5.6 models (**"add 5-6 prices"**).

## 3. Recent changes

All checks (lint, types, tests with a basic page check) passed before each merge. **None changes
any data.**

### 456: cup pins ([#273](https://github.com/dpatl/NYC-Cafe-Finder/pull/273)), idea 126

- **What:** a single cafe is now a white disc with a green ring and a cup. A chosen cafe is a
  larger green pin that stays visible even inside a group of pins.
- **Why:** to match your picked mockup, and to be ready for the cafe view.
- **Tested:** 92 new tests (light, dark, theme change, a plain-circle fallback). Real browser at
  390px and 1440px, light and dark: pins 28px, sharp, and a tap within 20px opens the cafe.
- **Rounds:** one review and one usability check, both passed. Combined with task 452, one test
  failed on a design note; it was fixed before merging. 8,249 tests passed.
- **Gaps:** 495, 503, 504.

### 452: new home ([#272](https://github.com/dpatl/NYC-Cafe-Finder/pull/272)), idea 126

- **What:** the full-screen map, floating search bar and list sheet replace the old home page.
- **Why:** the first visible step of your redesign.
- **Tested:** real browser by touch on a phone size and by mouse and keyboard on desktop, light
  and dark, with an automated accessibility check (axe). Also no scripts, no 3D graphics, no
  matches and a data failure. With 4,500 made-up cafes the page answered in about 0.11 s.
- **Rounds:** one review passed. The usability check first **asked for a change**: the keyboard
  focus outline was cut off on rows scrolled into view. It was fixed and passed the second time.
  8,157 tests passed.
- **Gaps:** 500, 501, 502. Using Back can leave old text in the search box (draft 304).

### 460: data for the cafe view ([#270](https://github.com/dpatl/NYC-Cafe-Finder/pull/270)), idea 127

- **What:** one tidy bundle per cafe: address out of capitals, summary, likes, complaints and
  directions links. **Nothing on screen changes yet.**
- **Why:** the cafe view (task 461 on) is built on it.
- **Tested:** 184 tests, including 100 live addresses; no quotes, sources or mention counts are
  included. The reviewer also tried 41,116 made-up cafes and found no repeated or lost point.
- **Rounds:** one review, passed; two small wording fixes. 8,464 tests passed.
- **Gaps:** 498, 499. "Work friendly" can appear beside a laptop complaint, as the task asks;
  task 463 should check how that reads.

**Not verified:** Safari and a real phone.

## 4. Up next

All approved, with what they depend on already merged:

| Order | Task | Why it matters | How it will be judged |
| --- | --- | --- | --- |
| 1 | 453: list follows the map | Panning should change the list | Cafes in view, updated as you pan and zoom |
| 2 | 438, 437, 439: sheet polish | 438 is needed before the cafe view | Sheet height fits phones; grab bar and dark edge easy to see |
| 3 | 386: a test fix | A test failed on an out-of-date local copy | The test compares with the shared version first |

Then 455 (chips), 457 (few cafes in view), 458 (near me) and 459 (final browser check). The cafe
view starts with 461, after 455 and 438.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This run (UTC 2026-12-30, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 452 | about 1 h 30 min | 1,096,152 | $5.34 |
| Task 456 (beside 452) | about 1 h 55 min, part of it waiting for 452 | 693,229 | $3.17 |
| Task 460 (beside both) | about 35 min | 465,002 | $2.13 |
| **Run in total** | about 2 h | **2,254,383** | **$10.64** |

**Idea 126** so far: 3,506,134 tokens, **$16.99 of its $50 cap**.
**Idea 127** so far: 808,008 tokens, **$4.05 of its $40 cap**.

**All recorded front end work:** 53,832,524 tokens, **$305.45**. The total is incomplete: the
coordinating steps record no tokens, and 38 of 514 other finished steps recorded none.
