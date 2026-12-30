# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-30 (about 12:55 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The app looks and works the same as at the previous report.** It does not yet look like your
picked mockup (option B "Floating cards"). The new home screen (idea 126) is now **being built**:
3 of its 10 planned tasks are merged, but they are parts under the surface. **The first visible
change comes with task 452**: a full-screen map, a floating search bar and the cafe list in a sheet
(a card that slides over the map).

**What this run finished:**

- The data for the new home: every cafe in one short list, with names no longer in capitals.
- The map's new full-screen mode, which can tell which cafes are in view.
- The logic for the search box and filter chips (small filter buttons).

**Also not built:** the cafe view over the map (idea 127, planned and approved, 7 tasks), the
score, "near me" and "open now". **No real cafe has opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 75 | 72 |
| Tasks approved and waiting | 18 | 0 |
| Draft tasks | 94 | 93 |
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

No task is blocked, and **building can go on without you** (18 tasks are approved). These are open.

**Questions that shape the new screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (questions in section 8). Until you answer, list rows show no score. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Your picked picture hides the search bar
  and chips. Keep them visible? Reply **"140: yes"** or **"140: no"**, ideally before task 461.
- **Rows with no facts (idea 136).** About 97% of cafes have no confirmed fact. To see 2 or 3
  versions of such a row, reply **"/factory-plan nyc-cafe-web 136"**.

**New drafts from this run** (all optional improvements; reply "approve" or "reject" with numbers)

- **493:** keep "NY" and other acronyms in capitals (six live names read "Ny").
- **494:** one rule for small words in names ("Flowers On the Park Cafe").
- **495:** on the full-screen map, the credit line can cut off the lowest pin.
- **496:** on phones the map credit repeats the same two names over two lines.
- **497:** turning off one chip can rarely change another, or leave filler words in the box.

**Older drafts**

- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **416:** delete five old font files the app no longer loads. Reply **"approve 416"**.
- **Small look fixes:** **"approve 419 420 421 425 426 427 429 430 431 433"**, or name some.
- **Small text and privacy fixes:** **"approve 394 395 396 387 388 397"** (includes never showing
  or linking a Reddit person's page).
- **Keys for live checks (361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **Old-page drafts (371, 385)** add controls and the score to the old cafe page, which idea 127
  replaces. We suggest **"reject 371 385"**.
- The other draft tasks are not listed one by one here.

**Other open items**

- **Ideas 44 and 62** (browser tests, "Show on map") stay open: 44 has no browser test command and
  its tasks were rejected, 62 has one draft test (203). Reply **"close 44 62"** or say what to do.
- **[PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207)** (run the checks on GitHub) is
  still open: **"merge 207"**.
- **Unpushed commit on your computer.** An earlier report found "cf"
  (`web/cloudflare.config.ts`) only in your local copy. We have no answer on record: push it or
  drop it?
- **Previews.** The app has no login, and we have no record that anyone checked who can open the
  Cloudflare preview copies: **"check who can open the previews"**.
- **Prices.** The config has no price for the 5.6 models: **"add 5-6 prices"**.

## 3. Recent changes

All three belong to **idea 126, map-first home**. Why: your pick opens on a map with the list and
chips over it. All three checks (lint, types, tests with a 13-page basic check) passed on each,
and each passed code review in one round. **None changes any data.**

### 454: search and chip state ([#268](https://github.com/dpatl/NYC-Cafe-Finder/pull/268))

- **What:** one set of rules for which chips are on, which cafes match, and how this is written in
  the page address, so a link can be shared. No screen uses it yet.
- **Why:** so pins and list always show the same cafes.
- **Tested:** 126 tests: every chip combination survives a round trip through the address; a cafe
  matches a wish only on a clear "yes"; 4,500 generated cafes filter in under 50 ms; no user
  location is taken. 8,199 tests passed.
- **Review:** passed; it also probed live Brooklyn cafes, and two follow-ups became draft 497.
- **Gaps:** 497. The list data has no borough and rounds positions, so a cafe on a neighborhood
  edge can differ from today's search (one found: cafe 263, Hell's Kitchen).

### 451: full-screen map ([#267](https://github.com/dpatl/NYC-Cafe-Finder/pull/267))

- **What:** the map can fill the window, leave room for the sheet, report what is in view and move
  on request. No page turns this on yet.
- **Why:** the base for the new home (452) and the list that follows the map (453).
- **Tested:** 81 tests with a stand-in map, older map tests unchanged. In a real browser against
  the real map style, at 390px and 1440px, light and dark: a requested pin landed within 1px of
  the middle of the uncovered area, and the credit stayed readable. 8,019 tests passed.
- **Review:** passed, with one comment fix; the real-browser usability check passed.
- **Gaps:** drafts 495, 496. If the map style fails to load, the map never reports its view; task
  452 is told not to wait for it.

### 450: home data and tidy names ([#266](https://github.com/dpatl/NYC-Cafe-Finder/pull/266))

- **What:** a compact list of every eligible cafe (name, area, position, clear facts only), and
  names rewritten from capitals ("DEVOCION" becomes "Devocion"). No screen uses it yet.
- **Why:** the map needs all cafes at once, without slowing the page.
- **Tested:** 135 tests, including a sample of 100 live capital-letter names; 4,500 generated
  cafes stay under 300 KB compressed. No quotes, sources or mention counts are included.
- **Review:** passed; "NY" and small words became drafts 493 and 494.
- **Gaps:** 493, 494.

**Not verified:** Safari, and a real phone. During test writing, one old test timed out once; it has
no follow-up task. An earlier attempt at 450 and 451 stopped silently for 3.5 hours; it left
nothing to reuse and both were redone.

## 4. Up next

All approved, with what they depend on already merged:

| Order | Task | Why it matters | How it will be judged |
| --- | --- | --- | --- |
| 1 | 452: new home | First visible change | Map, search bar and list on opening; drag and tap work by touch at 390px and mouse and keyboard at 1440px; no "No info on" text |
| 2 | 456: cafe pins | Pins as in your mockup | White disc with green cup; chosen pin stays visible inside a group; sharp in light and dark |
| 3 | 460: cafe sheet data | Base for idea 127 | Tidy addresses; directions links; summary, likes and complaints with none repeated |

Then 453 (list follows the map), 455 (chips), 457, 458 (near me) and 459 (final browser check).
Also approved: 437, 438, 439 (sheet polish) and 386 (a test that failed only on your computer).

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| Work (UTC 2026-12-30, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 450 | about 25 min | 367,091 | $1.79 |
| Task 451 | about 56 min | 671,534 | $3.18 |
| Task 454 (beside 451) | about 28 min | 340,546 | $1.62 |
| **This run in total** | about 57 min | **1,379,171** | **$6.59** |
| Before it: scoring ideas 144 to 150 | about 6 min | 569,657 | $3.19 |
| Before it: planning 126 and 127 | about 15 min | 689,335 | $3.25 |
| Before it: another code map | about 7 min | 217,319 | $0.61 |

**Idea 126** so far: 1,716,753 tokens, **$8.49 of its $50 cap**.

**All recorded front end work:** 51,470,447 tokens, **$294.51**. The total is incomplete: the
coordinating steps record no tokens, and 38 of 497 other finished steps recorded none.
