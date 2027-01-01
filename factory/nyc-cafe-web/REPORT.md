# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-31 (about 11:20 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**The new home screen and cafe panel are built and have had their final browser checks.** The app
opens on a map with a list. Press a row or a pin and a panel opens with what we know about the
cafe. It runs on your computer: `npm --prefix web run viewer`. We know of **no public app**.

**What you can do today:**

- Open on a full-screen map (East Village / Union Square); the list shows the cafes in view.
- Press **Near me**, tap **Wi-Fi**, **Outlets**, **Quiet** or **Open now**, or search in plain words.
- When few or no cafes are in view, jump to the nearest ones, drop a filter or clear all.
- Open a cafe, read about it, get directions, follow a nearby suggestion, then close it.

**Finished:** idea 125 (the design system, meaning the shared look) and idea 127 (the cafe panel).
**Not quite finished:** idea 126 (the home screen). One finish-line item fails on phones: on the
made-up test data, the only pin on the opening screen is hidden under the map credit strip, so no
pin is seen (draft 508).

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
| Tasks merged | 93 | 90 |
| Tasks approved and waiting | 0 | 3 |
| Draft tasks | 138 | 134 |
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

No task is blocked, but **nothing is approved, so no building can start**. The next pass would
plan new work (idea 141, map label crowding, is top of the accepted list) unless you approve
drafts. This pass approved nothing by itself.

**To finish the home screen**

- **508:** stop the map credit hiding pins. This is what keeps idea 126 open. Reply **"approve 508"**.
- **500:** sideways and short phones. **550:** faster desktop list. Reply **"approve 500 550"**.

**Questions that shape the screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (three questions in section 8). Tasks 359, 360, 361 and 385 wait on it. Reply **"358: approve as
  written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Keep it visible? Reply **"140: yes"** or
  **"140: no"**.
- **Close after a page reload (task 537).** It drops your search; Back keeps it. We suggest
  keeping it. Reply **"537: keep"** or **"537: as is"**.
- **Rows with no facts (idea 136).** Reply **"/factory-plan nyc-cafe-web 136"** to see 2 or 3
  versions of such a row.

**New drafts from this pass**

- **548:** open a cafe from its pin with the keyboard. **549:** a search can leave a matching pin
  under the search bar. **547:** a visible edge on the cafe panel in dark mode. We suggest
  **"approve 548 549"**; 547 is optional.

**Still waiting from before**

- **We suggest "approve 538 540 542"** (more below at half height; photo pops in late; focus off
  screen after Back). **539, 541, 543 to 546** are optional.
- **We suggest "approve 532 533 535 536"** (cafe panel: slow-feeling tap, cut-off keyboard outline,
  Escape, highlighted row out of sight). **534:** short phones.
- **We suggest "approve 506 509 510 519 520"** (home screen faults).
- **526 to 528** (list at large text), **495, 496** (map credit), **505, 507, 515 to 518, 521 to 523**
  (optional), **497 to 504** (chips, wording, short phones, focus), **493, 494** (capitals in names).
- **Keys for live checks (361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**.
- **416:** deletes unused old font files. Reply **"approve 416"**.
- **371** depends on task 370, which you rejected. We suggest **"reject 371"**, and re-checking 385.
- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **Small look fixes:** **"approve 419 420 421 425 426 427 429 430 431 433"**, or name some.
- **Small text and privacy fixes:** **"approve 394 395 396 387 388 397"** (includes never showing
  or linking a Reddit person's page).
- The other draft tasks are not listed one by one here.

**Other open items**

- **Ideas scored this pass:** **168** (show suggested cafes on the map) and **169** (a link back to
  the first cafe) were accepted. **166**, **167** and **170** were rejected: they help too few
  cafes, or are already covered.
- **In progress with drafts only and not finished:** 44, 62, 119, 120, 121, 122. Say which to
  close, such as **"close 44 62"**.
- **Add prices:** `claude-opus-5-6` and `claude-sonnet-5-6` have no row in the cost table. Reply
  **"add 5-6 prices"**.
- **Old branches to delete** (the factory may not): merged `factory/task-*` and `factory/report-*`
  branches.
- **Recorded at earlier reports, not rechecked now:**
  [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) was open (**"merge 207"**); a "cf"
  commit (`web/cloudflare.config.ts`) was only on your computer (push or drop it?); nobody is
  recorded as checking who can open the Cloudflare previews.

## 3. Recent changes

All checks (lint, types, tests with a basic page check) passed before each merge. **None changes
any data.** Each passed review on the first round and a usability check.

### 459: final home screen check ([#302](https://github.com/dpatl/NYC-Cafe-Finder/pull/302))

- **What:** a written [record](../../web/design/v2-home/README.md) of the home screen in a real
  browser, and one small fix (a round face behind the search box's clear cross).
- **Why:** to prove idea 126 meets its finish line.
- **Tested:** 9,291 tests passed. Phone and desktop width, light and dark, touch, mouse and
  keyboard. List and pins matched at every step; no accessibility findings. With 4,500 cafes pins
  appear in under 2 seconds.
- **Review:** four wording fixes to the record. It confirmed the slow desktop list is usual.
- **Gaps:** opening pin hidden on phones (508), sideways phone (500), slow desktop list (550).

### 466: final cafe panel check ([#301](https://github.com/dpatl/NYC-Cafe-Finder/pull/301))

- **What:** a written [record](../../web/design/v2-cafe/README.md), and one fix: the map now shows
  a clear outline when reached by keyboard.
- **Why:** to prove idea 127 meets its finish line. It does; 127 is closed.
- **Tested:** 9,229 tests passed. Rows, pins, direct links, Back and Close in a real browser; Back
  brought the map back exactly; no serious accessibility findings. With 4,500 cafes a direct link
  shows the panel in under 2 seconds.
- **Review:** the record was spot-checked and found true; three wording fixes.
- **Gaps:** pins by keyboard (548), pin hidden under the search bar (549), short phones (534).

### 439: edge of the home list in dark mode ([#300](https://github.com/dpatl/NYC-Cafe-Finder/pull/300))

- **What:** a thin outline around the floating list in dark mode.
- **Why:** it could blend into the dark map.
- **Tested:** 9,163 tests passed. Measured in a real browser: the edge went from nearly invisible
  (contrast about 1.0) to about 4.5 (higher is clearer). Light mode is pixel-identical.
- **Gaps:** the cafe panel still has no such edge (547).

Earlier today: 463 ([#296](https://github.com/dpatl/NYC-Cafe-Finder/pull/296), panel content), 464
([#297](https://github.com/dpatl/NYC-Cafe-Finder/pull/297), nearby cafes) and 465
([#298](https://github.com/dpatl/NYC-Cafe-Finder/pull/298), name of the open cafe on the map).

## 4. Up next

**No task is approved.** If you approve them, these matter most:

| Draft | Why it matters | How it should be judged |
| --- | --- | --- |
| 508: map credit hides pins | Closes idea 126 | The opening pin is visible on a phone and can be tapped |
| 548: pins by keyboard | Keyboard users cannot use pins | A pin opens its cafe by keyboard |
| 500: sideways phone | The screen looks empty there | Map, pins and search stay usable |

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This pass (2026-12-31, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Idea scoring (five ideas) | about 7 min | 641,458 | $3.59 |
| Task 439 | about 40 min | 422,453 | $2.09 |
| Task 466 | about 1 h 50 | 639,845 | $2.86 |
| Task 459 | about 1 h 35 | 606,298 | $2.70 |
| **Pass in total** | about 2 h 25 | **2,310,054** | **$11.24** |

Tasks ran side by side, so their times add up to more than the total. The 5.6 models are priced
with the 5.5 rows.

- **Idea 125:** 7,540,441 tokens, **$37.26 of its $40 cap**.
- **Idea 126:** 7,789,169 tokens, **$38.04 of its $50 cap**.
- **Idea 127:** 6,177,000 tokens, **$30.01 of its $40 cap**.

**All recorded front end work:** 67,302,042 tokens, **$371.58**. The total is incomplete: 279
finished steps, the coordinating ones among them, recorded no tokens.
