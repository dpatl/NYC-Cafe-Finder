# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2027-01-02 (about 01:20 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**The redesigned home screen and cafe panel are finished.** The app opens on a map with a list.
Press a row or a pin and a panel opens with what we know about the cafe. It runs on your
computer: `npm --prefix web run viewer`. We know of **no public app**.

**What you can do today:**

- Open on a full-screen map (East Village / Union Square); the list shows the cafes in view.
- Press **Near me**, tap **Wi-Fi**, **Outlets**, **Quiet** or **Open now**, or search in plain words.
- When few or no cafes are in view, jump to the nearest ones, drop a filter or clear all.
- Open a cafe, read about it, get directions, follow a nearby suggestion, then close it.

**Finished:** idea 125 (the design system, meaning the shared look), idea 127 (the cafe panel)
and, new in this pass, **idea 126 (the home screen)**. All six of its finish-line items now pass.

**Not there yet:**

- **No real cafe has opening hours and no photos are stored**, so live cafes show neither.
- A cafe with too little information says "Not enough info yet for a summary."
- No score. "Open now" filters nothing and says so.
- A pin cannot be opened by keyboard; the list rows open the same cafes (draft 548).
- On a sideways phone the list covers the whole screen and reads empty (draft 500).
- With 4,500 cafes the desktop list can take 300 to 400 ms to follow a map drag (draft 550).
- A filter shows only cafes where the fact is **confirmed**, so it often leaves very few.

The browser checks used test data in headless Chrome. No real phone, Safari or screen reader.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 96 | 93 |
| Tasks approved and waiting | 1 | 0 |
| Draft tasks | 139 | 138 |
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

No task is blocked. One task is approved (533). This pass approved no planner draft by itself.

**New from this pass**

- **555: may the map credit start folded on phones?** It now starts as a small "i" button. The
  OpenStreetMap Foundation's guidelines say a credit should be visible first, and may fold after a
  tap, a map move or five seconds. We are outside that. We suggest **"555: a"** (start open, then
  fold). Other answers: **"555: b"** (short credit always shown) or **"555: c"** (keep as is).
- **556, 557:** bigger tap area, plain name and correct state for that "i" button. **558 to 560:**
  Near me tests, chip behaviour and wording. Reply **"approve 556 557 560"**; 558, 559 optional.

**Questions that shape the screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (three questions in section 8). Tasks 359, 360 and 385 wait on it. Reply **"358: approve as
  written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Keep it visible? **"140: yes"** or **"140: no"**.
- **Close after a page reload (task 537).** It drops your search; Back keeps it. We suggest
  keeping it. Reply **"537: keep"** or **"537: as is"**.
- **Rows with no facts (idea 136).** **"/factory-plan nyc-cafe-web 136"** shows 2 or 3 versions.

**Keys and blocked chains**

- **361, 365, 384** need `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `web/.env.local` (the anon key
  can only read). Add them, then reply **"approve 361 365 384"**.
- **371** depends on task 370, which you dropped. We suggest **"reject 371"**, and re-checking 385.
- **416** deletes unused old font files, so it was not auto-approved. Reply **"approve 416"**.

**Still waiting from before**

- **"approve 500 550"** (sideways and short phones; faster desktop list).
- **"approve 548 549"** (open a cafe from its pin by keyboard; pin under the search bar). 547 optional.
- **"approve 538 540 542"**. 539, 541, 543 to 546 are optional.
- **"approve 532 535 536"** (cafe panel: slow-feeling tap, Escape, highlighted row out of sight).
  534: short phones.
- **"approve 506 509 510 520"** (home screen faults).
- **526 to 528** (list at large text), **495, 496** (desktop map credit), **507, 515 to 518,
  521 to 523** (optional), **497 to 503** (chips, wording, short phones, focus), **493, 494**
  (capitals in names).
- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **Small look fixes:** "approve 419 420 421 425 426 427 429 430 431 433", or name some.
- **Small text and privacy fixes:** "approve 394 395 396 387 388 397" (includes never showing or
  linking a Reddit person's page).
- The other draft tasks are not listed one by one here.

**Other open items**

- **Ideas in progress with drafts only:** 44, 62, 119, 120, 121, 122. Say which to close, such as
  **"close 44 62"**.
- **Old branches to delete** (the factory may not): merged `factory/task-*` and `factory/report-*`
  branches, now including those of 505, 508 and 519.
- **Recorded at earlier reports, not rechecked now:**
  [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) was open (**"merge 207"**); a "cf"
  commit (`web/cloudflare.config.ts`) was only on your computer (push or drop it?); nobody is
  recorded as checking who can open the Cloudflare previews.

## 3. Recent changes

All checks (lint, types, tests with a basic page check) passed before each merge. **None changes
any data.** Each passed review on the first round and a usability check. Tasks 505, 508, 519 and
533 were approved since the last report, and draft 504 was dropped.

### 519: Near me after a failed request ([#309](https://github.com/dpatl/NYC-Cafe-Finder/pull/309))

- **What:** if a location request fails, the Near me chip stays off until one succeeds.
- **Why:** it could look on beside "Your location could not be found".
- **Tested:** 19 new tests; 13 failed before the fix. 9,394 tests passed. Checked by touch and
  keyboard, light and dark, and after going into a cafe and back.
- **Review:** two small tidy-ups, applied before merge.
- **Gaps:** 558, 559, 560; ideas 171 (mark the old dot as last known) and 172 (make "search a
  neighborhood" a button).

### 508: map credit no longer hides pins on phones ([#308](https://github.com/dpatl/NYC-Cafe-Finder/pull/308))

- **What:** on screens narrower than 900px the map credit is folded into an "i" button. A pin
  under the button is not counted as in view.
- **Why:** the only opening pin on test data was hidden under the credit. This was the last thing
  keeping idea 126 open.
- **Tested:** 46 new tests; 9,375 tests passed. In a real browser at 390 and 320 wide, the opening
  pin is whole and opens its cafe, and the credit opens and closes.
- **Review:** passed, and raised the credit guideline question (555).
- **Gaps:** 555, 556, 557.

### 505: the home map no longer turns or tilts ([#305](https://github.com/dpatl/NYC-Cafe-Finder/pull/305))

- **What:** twisting, tilting, right-drag and shift+arrow keys do nothing on the home map. Pinch
  zoom and drag still work.
- **Why:** on a turned map the list held cafes that were off screen.
- **Tested:** 40 new tests; real touch, mouse and keys in a real browser at phone and desktop width.
- **Review:** no findings. The separate `/map` page is unchanged.
- **Gaps:** none from this task.

Earlier passes, 2026-12-31: 459 ([#302](https://github.com/dpatl/NYC-Cafe-Finder/pull/302)), 466
([#301](https://github.com/dpatl/NYC-Cafe-Finder/pull/301)) and 439
([#300](https://github.com/dpatl/NYC-Cafe-Finder/pull/300)).

## 4. Up next

**533: show the whole keyboard outline on Directions and Website** (cafe panel). Its top edge is
cut off today. Passes when the whole outline shows at phone and desktop width, light and dark, and
the panel is otherwise unchanged.

Nothing else is approved. Two new ideas (171, 172) wait to be scored. If you approve drafts, 555,
548 and 500 matter most.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This pass (this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 505 | about 40 min | 450,319 | $2.27 |
| Task 508 | about 65 min | 629,691 | $3.05 |
| Task 519 | about 35 min | 352,852 | $1.77 |
| **Pass in total** | about 2 h 25 | **1,432,862** | **$7.09** |

The coordinating step's own tokens are not recorded.

- **Idea 125:** 7,540,441 tokens, $37.26 of its $40 cap.
- **Idea 126 (finished):** 9,222,031 tokens, **$45.13 of its $50 cap**, 13 of 15 tasks.
- **Idea 127:** 6,177,000 tokens, $30.01 of its $40 cap.

**All recorded front end work:** 68,864,095 tokens, **$379.03**. The total is incomplete: 287
steps, the coordinating ones among them, recorded no tokens.
