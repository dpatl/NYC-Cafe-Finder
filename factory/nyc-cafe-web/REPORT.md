# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-30 (about 07:20 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**Your note that the UI is still terrible: it does not yet look like your picked mockup (option B
"Floating cards").** The new green colors, typeface and cards are in, but **every page still has its
old layout**. The orchestrator looked at the live app and saw:

- Home is a search form, a list of badges and a boxed map.
- A cafe page is nearly empty, and its small map is near black in dark mode.
- Cafe names are in capitals.

**What this run finished:** the design system (the colors and building blocks) is complete and
checked. Every part the new layout needs is on the main code: colors, buttons, chips (small filter
buttons), fact icons, score, cafe rows, floating sheet (a card that slides over the page) and dark
map. **No real page uses the new layout parts yet**; the sample page `/admin/design` shows them.

**What makes it look like your pick:** idea 126 (map-first home with chips and a synced list) and
idea 127 (cafe sheet over the map). Both are accepted but **not yet split into tasks**. The next
step is **`/factory-plan nyc-cafe-web 126`**, then `/factory-plan nyc-cafe-web 127`.

**Also not built:** the score itself, "near me" and "open now". **No real cafe has opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 72 | 70 |
| Tasks being built | 0 | 1 |
| Tasks approved and waiting | 0 | 1 |
| Draft tasks | 93 | 88 |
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

No task is blocked, and **no task is approved to build**. In order of effect on the look:

**The new layouts**

- **Plan the new home and cafe screens.** Reply **"/factory-plan nyc-cafe-web 126"**, then
  **"/factory-plan nyc-cafe-web 127"**. The plan comes back as drafts for you to approve.
- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (questions in section 8). No score code is built until you do, and the new list cards (126) are
  meant to show the score. Reply **"358: approve as written, floor A, means good place to work"**,
  or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Your picked picture hides the search bar
  and chips. Keep them visible? Reply **"140: yes"** or **"140: no"**, before 127 is planned.
- **Rows with no facts (idea 136).** Most cafes have no confirmed Wi-Fi, outlets or quiet icon.
  The factory would draw 2 or 3 versions of such a row. Reply
  **"/factory-plan nyc-cafe-web 136"**, ideally before the list is built.
- **Names in capitals (idea 100).** Reply **"/factory-plan nyc-cafe-web 100"**.

**New drafts from this run** (reply "approve" or "reject" with the numbers)

- **437:** the sheet's grab bar is very faint (contrast 1.14:1 light, 1.51:1 dark).
- **438:** the sheet's lowest position cuts off a header taller than about 72px. Needed before or
  with 126 and 127 if their headers are taller.
- **439:** in dark mode the sheet has almost no visible edge.
- **446:** "Show on map" links break voice control (an accessibility tool rates it serious).
- **447:** desktop cafe rows are 84px; your mockup draws 82px.

**Older drafts on the finished design plan**

- **416:** delete five old font files the app no longer loads. Reply **"approve 416"**.
- **Small look fixes:** **"approve 419 420 421 425 426 427 429 430 431 433"**, or name some.
  They are: "No Wi-Fi" badge look (419), pale warning outline (420), iPhone zoom on menus (421),
  no pressed state on buttons (425), focus ring crossing letters (426), faint hover in one owner
  table (427), short chart bars on phones (429), two-way switch shape (430), map losing cafes if a
  style fails to load (431), "selected" and keyboard focus looking alike (433).

**Other open items**

- **One test fails on this computer only** (`tests/scaffold.test.ts`, criterion 7). Your checkout's
  local `main` is behind the GitHub `main` and has one commit that was never pushed ("cf",
  `web/cloudflare.config.ts`). Reply **"approve 386"** to fix the test, and say whether to push or
  drop "cf".
- **New ideas not yet scored:** 144, 146, 148, 149, 150. Reply **"/factory-evaluate nyc-cafe-web"**.
- **Old-page drafts (371, 385)** add controls and the score to pages you have since moved. We
  suggest **"reject 371 385"**.
- **Keys for live checks (361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **Older small fixes:** **"approve 394 395 396 387 388 397"** (includes never showing or linking
  a Reddit person's page).
- **Ideas 44, 62 and 119 to 122** show as in progress with only draft tasks left. For 44 (browser
  tests) and 62 ("Show on map") reply **"close 44 62"** or say what to do.
- **[PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207)** (run the checks on GitHub) is
  still open: **"merge 207"**.
- **Previews.** The app has no login, and we have no record that anyone checked who can open the
  Cloudflare preview copies: **"check who can open the previews"**.
- **Prices.** The config has no price for the 5.6 models: **"add 5-6 prices"**.

The other draft tasks are not listed one by one here.

## 3. Recent changes

Plan 125 ("design system v2") is **closed as done**: all four of its finish criteria hold.

### 415: real-browser check against your mockup ([#256](https://github.com/dpatl/NYC-Cafe-Finder/pull/256))

- **What:** 8 pages checked at phone (390px) and desktop (1440px) width, light and dark, with a
  [written record](../../web/design/v2/README.md) and 8 screenshots. Three faults fixed: an
  unreadable label on the sample page, the sample sheet covering samples on desktop, and body text
  size. **Body text is now 15px (was 16px) on every page**, as in your mockup. **Desktop cafe rows
  are 84px high** (86.8px before).
- **Why:** to prove the finished design system matches your pick before the layouts use it.
- **Tested:** 32 page, width and theme combinations; no sideways scroll; lowest text contrast
  5.46:1 light, 6.14:1 dark (4.5:1 is the readability standard); sizes and colors of each part
  compared with the mockup. 7,938 tests passed, 12 skipped, 1 failed (the local-only one above);
  the 13-page basic check passed.
- **Review:** two rounds. Round 1 found desktop rows taller than the record said. The usability
  check passed: with 15px text nothing is clipped or overlapping.
- **Effect on data:** none.
- **Gaps:** drafts 446, 447. The record also lists the layout differences left for 126 and 127.

### 414: floating sheet for phone and desktop ([#253](https://github.com/dpatl/NYC-Cafe-Finder/pull/253))

- **What:** on a phone, a card that drags between three heights; on desktop, a side panel. It is on
  the sample page only.
- **Why:** the holder for the new list (126) and cafe view (127).
- **Tested:** drag, flick, keyboard, screen-reader labels and reduced motion by automated tests;
  sizes and touch drags in a real browser at both widths, light and dark.
- **Review:** code review passed first time. The usability check found that arrow keys scrolled the
  page behind the sheet; it was fixed and re-checked.
- **Effect on data:** none.
- **Gaps:** drafts 437, 438, 439.

Task 413 (chips, fact icons, score and cafe row, [#249](https://github.com/dpatl/NYC-Cafe-Finder/pull/249))
was merged by another run during this one and was covered in the previous report.

**Not verified:** Safari, and a real phone. Browser checks used Chrome on this computer.

## 4. Up next

**Nothing is approved to build.** The next step is yours:

| Order | Step | Why it matters | How it will be judged |
| --- | --- | --- | --- |
| 1 | Plan idea 126, map-first home | The first screen, where your mockup shows | Map and list on opening; chips and search filter both; works at 390px and 1440px |
| 2 | Plan idea 127, cafe sheet | Replaces the nearly empty cafe page | Every pin and row opens it; shareable address; Back restores list and map; both widths and themes |

Answer 358, 136 and 140 along the way. After that: 128 (owner pages). Also accepted and not
planned: 28, 88, 89, 93, 99, 100, 102, 112, 138, 141.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| Work (UTC 2026-12-30, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| This run: 414 (05:46 to 06:24) | about 38 min | 785,310 | $3.94 |
| This run: 415 (06:25 to 07:15) | about 51 min | 1,173,790 | $5.77 |
| **This run in total** | about 1 h 30 min | **1,959,100** | **$9.72** |
| Other run alongside: 412, 411, 413 (04:15 to 06:07, all its steps) | about 1 h 50 min | 2,468,462 | $11.58 |

**Plan 125** (design system, done): 6,128,021 tokens, **$30.08 of its $40 cap**.

**All recorded front end work:** 48,462,959 tokens, **$280.44**. The total is incomplete: the
coordinating steps record no tokens, and 36 of 473 other finished steps recorded none.
