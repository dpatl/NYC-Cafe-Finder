# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-30 (about 23:00 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**The map home screen now has "Near me": one press centers the map on where you are.** The list
follows the map, and filter chips (small filter buttons) filter pins and list together. It runs on
your computer: `npm --prefix web run viewer`. We know of **no public app**.

**What you can do today:**

- Open on a full-screen map (East Village / Union Square) and pan or zoom; the list shows the
  cafes in view.
- Press **Near me** to jump to your location (asked only when you press it).
- Tap **Wi-Fi**, **Outlets**, **Quiet** or **Open now**, or search in plain words.
- When few or no cafes are in view, jump to the nearest ones, drop a filter or clear all.
- Tap a row or pin to open a page for that cafe.

**Not there yet:**

- **A cafe still opens as the old page**, not over the map (idea 127).
- No score. "Open now" filters nothing and says so: **no real cafe has opening hours.**
- A filter shows only cafes where the fact is **confirmed**, so it often leaves very few.

**Caution:** the browser checks used mostly made-up test data and simulated locations. The final
check of the whole home screen (task 459) has not run.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 84 | 81 |
| Tasks approved and waiting | 9 | 12 |
| Draft tasks | 116 | 110 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`), same counts as the previous report:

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

No task is blocked, and **building can go on without you** (12 tasks are approved). These are open.

**Questions that shape the screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (three questions in section 8). Tasks 359, 360 and 385 wait on it. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Your picked picture hides the search bar
  and chips. Keep them visible? Reply **"140: yes"** or **"140: no"**, ideally before task 461.
- **Rows with no facts (idea 136).** Most cafes have no confirmed fact. To see 2 or 3 versions of
  such a row, reply **"/factory-plan nyc-cafe-web 136"**.

**New drafts** (reply "approve" or "reject" with numbers)

- **From this run:**
  - **518:** the "you are here" dot is lost after Back from a cafe.
  - **519:** a failed second press can leave Near me looking on beside a failure message.
  - **520:** on a phone, the failure message is hidden when the list is at full height.
  - **521, 522:** tighten two automated checks. **523:** keep the grab bar (the list's drag
    handle) visible in Windows-style "forced colours" mode.
- **From the run before, still waiting:** **506** (a search can look failed), **508** (map credit
  hides pins on phones), **509** (a chip can look on although ignored), **510** (Back after reload).
- **We suggest "approve 506 508 509 510 519 520"** (visible faults).
- **Optional:** **505** (rotated or tilted map; Near me's chip also stays off when tilted), **507**,
  **515**, **516**, **517**.

**Still waiting from before**

- **495:** also about the map credit hiding pins. **"approve 495"** goes well with 508.
- **500 to 504:** short-phone sheet height (on very small screens it also covers Near me), search
  wording, keyboard focus, pin details.
- **493, 494, 498, 499:** capitals in names and addresses. **496, 497:** map credit, chip removal.
- **Keys for live checks (361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **416:** deletes unused old font files. Reply **"approve 416"**.
- **371** waits on a retired task (370), and it and 385 add to the old cafe page that idea 127
  replaces. We suggest **"reject 371 385"**.
- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **Small look fixes:** **"approve 419 420 421 425 426 427 429 430 431 433"**, or name some.
- **Small text and privacy fixes:** **"approve 394 395 396 387 388 397"** (includes never showing
  or linking a Reddit person's page).
- The other draft tasks are not listed one by one here.

**Other open items**

- **Ideas:** 159 (a count on each chip) was **accepted**, rank 14. 160 ("3 quiet cafes nearby,
  outlets not confirmed") was **accepted**, rank 27. 158 (search without reloading) was
  **rejected**: task 455 already does it. 156 was accepted earlier.
- **New idea, not yet scored:** 161 (nothing in view with no filter on: offer the nearest cafes).
- **Ideas 44 and 62** (browser tests, "Show on map") stay open. Reply **"close 44 62"** or say
  what to do.
- **Old branches to delete** (this session may not): `factory/task-453-list-follows-map`,
  `factory/task-455-filter-chips`, `factory/task-457-few-or-no-cafes`,
  `factory/task-458-near-me`, `factory/task-386-scaffold-base-ref`,
  `factory/task-437-grab-bar-contrast`, and earlier `factory/report-*` branches.
- **Recorded at earlier reports, not rechecked now:**
  [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) was open (**"merge 207"**); a "cf"
  commit (`web/cloudflare.config.ts`) was only on your computer (push or drop it?); nobody is
  recorded as checking who can open the Cloudflare previews.
- The config has no price for the 5.6 models (**"add 5-6 prices"**).

## 3. Recent changes

All checks (lint, types, tests with a basic page check) passed before each merge. **None changes
any data.**

### 437: a grab bar you can see ([#287](https://github.com/dpatl/NYC-Cafe-Finder/pull/287)), idea 125

- **What:** the drag handle on the floating list is darker, in light and dark.
- **Why:** it was too faint to see (contrast 1.14 to 1.51; 3 to 1 is the usual minimum).
- **Tested:** new tests; the review recomputed contrast and broke the code on purpose seven times,
  and each was caught. In a real browser it measured 3.29 to 4.50 at every list height. 8,616
  tests passed.
- **Rounds:** one review and one usability check, both passed; one document line added.
- **Gaps:** 523.

### 386: a test that failed on an out-of-date copy ([#286](https://github.com/dpatl/NYC-Cafe-Finder/pull/286)), idea 122

- **What:** the tests now compare your work with the shared version first, not your local copy.
- **Why:** a stale local copy made one test fail for no real reason.
- **Tested:** 10 new tests on a throwaway repository; the review reproduced the stale-copy case and
  all tests passed there (the old code failed 3). The safety checks still catch changes outside
  `web/`. 8,607 tests passed.
- **Rounds:** one review, passed.
- **Gaps:** 521, 522.

### 458: Near me ([#285](https://github.com/dpatl/NYC-Cafe-Finder/pull/285)), idea 126

- **What:** a Near me chip centers the map on you and draws a dot.
- **Why:** to start where you are.
- **Tested:** 66 new tests; real browser by touch at phone width and by keyboard on desktop, light
  and dark, with allow, refuse, outside New York and a 10-second timeout. Your location never left
  the browser tab. An accessibility check (axe) found nothing. 8,594 tests passed.
- **Rounds:** one review and one usability check, both passed; two small wording fixes.
- **Gaps:** 518, 519, 520; notes added to 500 and 505. Also noted but not turned into tasks:
  Jersey City counts as New York, and "williamsburg near me" gives 0 matches.

**Not verified:** Safari and a real phone.

## 4. Up next

All approved. 438 and 439 are ready now.

| Order | Task | Why it matters | How it will be judged |
| --- | --- | --- | --- |
| 1 | 438: list's low position fits its header | Needed before the cafe view | A tall header stays visible above the phone's bottom edge |
| 1 | 439: dark-mode edge | The list can blend into the background | A visible edge in dark mode |
| 2 | 459: final check of the home screen (after 439) | Proves idea 126 is finished | Both widths, keyboard and touch, accessibility, speed with about 4,500 cafes |
| 2 | 461: a cafe opens over the map (after 438) | Starts idea 127 | The cafe view has its own web address over the live map |

Housekeeping: the engineers' map `factory/nyc-cafe-web/CODEBASE.md` (lines 38-43) still describes
the old comparison order from before task 386; refresh it at the next mapping.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This run (UTC 2026-12-30, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 458 | about 1 h | 678,387 | $3.22 |
| Task 386 | about 30 min | 233,340 | $1.10 |
| Task 437 | about 30 min | 311,600 | $1.56 |
| **Run in total** | about 2 h | **1,223,327** | **$5.88** |

The idea evaluation before it (158 to 160) used 444,570 tokens, $2.49. The 5.6 models are priced
with the 5.5 rows.

**Idea 126** so far: 7,048,942 tokens, **$34.59 of its $50 cap**.
**Idea 127** so far: 808,008 tokens, **$4.05 of its $40 cap**.

**All recorded front end work:** 58,910,724 tokens, **$330.61**. The total is incomplete: 255
finished steps, the coordinating ones among them, recorded no tokens.
