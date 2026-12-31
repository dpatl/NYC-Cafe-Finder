# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-31 (about 08:15 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**The cafe panel now has its content.** Press a row or a pin and a panel opens over the map. It
shows a summary, what people like and complain about, and hours and a photo when we have them. A
cafe with no details lists work-friendly cafes nearby. The open cafe's name sits under its pin and
the other cafes become small dots. It runs on your computer: `npm --prefix web run viewer`. We
know of **no public app**.

**What you can do today:**

- Open on a full-screen map (East Village / Union Square); the list shows the cafes in view.
- Press **Near me**, tap **Wi-Fi**, **Outlets**, **Quiet** or **Open now**, or search in plain words.
- When few or no cafes are in view, jump to the nearest ones, drop a filter or clear all.
- Open a cafe, read about it, get directions, follow a nearby suggestion, then close it.

**Not there yet:**

- **No real cafe has opening hours and no photos are stored**, so live cafes show neither.
- A cafe with too little information says "Not enough info yet for a summary."
- No score. "Open now" filters nothing and says so.
- The search bar and filter chips (small filter buttons) are hidden while a cafe is open (idea 140).
- A filter shows only cafes where the fact is **confirmed**, so it often leaves very few.

**Caution:** hours and photos were tested with made-up cafes. The final checks of the home screen
(task 459) and of the cafe panel (task 466) have not run.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 90 | 87 |
| Tasks approved and waiting | 3 | 6 |
| Draft tasks | 134 | 125 |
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

No task is blocked, and **building can go on without you** (3 tasks are approved). This run
approved no drafts by itself.

**Questions that shape the screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (three questions in section 8). Tasks 359, 360 and 385 wait on it, and so does the live check
  361. Reply **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Keep it visible? Reply **"140: yes"** or
  **"140: no"**.
- **Close after a page reload (task 537).** It drops your search; Back keeps it. We suggest
  keeping it. Reply **"537: keep"** or **"537: as is"**.
- **Rows with no facts (idea 136).** Reply **"/factory-plan nyc-cafe-web 136"** to see 2 or 3
  versions of such a row.

**New drafts from this run** (reply "approve" or "reject" with numbers)

- **We suggest "approve 538 540 542":**
  - **538:** at half height on a phone, nothing shows that there is more below.
  - **540:** the photo pops in at the end of a drag up.
  - **542:** after following a suggestion and pressing Back, keyboard focus is off screen.
- **Optional:** **539** (photo leaves little room on short screens), **541** (faint card edges in
  dark mode), **543** (blank space in cards without icons), **544** (blank map if the label font
  server hangs), **545** (very long one-word name), **546** (bolder name, as in your mockup).

**Still waiting from before**

- **We suggest "approve 532 533 535 536"** (cafe panel: a tap shows nothing until the panel
  arrives, also on nearby suggestions; a cut-off keyboard outline; Escape stops closing; the
  highlighted row out of sight). **534:** short phones.
- **We suggest "approve 506 508 509 510 519 520"** (home screen faults).
- **526 to 528** (list at large text), **495** (map credit hides pins), **518, 521 to 523**,
  **505, 507, 515, 516, 517** (optional).
- **496 to 504:** map credit, chip removal, address wording, short phones, keyboard focus. 503 now
  also covers the open pin hiding a cluster's count. **493, 494:** capitals in names.
- **Keys for live checks (361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**.
- **416:** deletes unused old font files. Reply **"approve 416"**.
- **371** waits on a retired task (370). We suggest **"reject 371"**, and re-checking 385.
- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **Small look fixes:** **"approve 419 420 421 425 426 427 429 430 431 433"**, or name some.
- **Small text and privacy fixes:** **"approve 394 395 396 387 388 397"** (includes never showing
  or linking a Reddit person's page).
- The other draft tasks are not listed one by one here.

**Other open items**

- **New ideas, not yet scored:** **166** (group the liked points, work facts first), **167** (show
  complaints higher), **168** (show suggested cafes on the map), **169** (a link back to the first
  cafe), **170** (on a phone the home can open with no pin visible). Reply
  **"/factory-evaluate nyc-cafe-web"** to score them.
- Ideas 163 and 165 were scored and **rejected**: too little gain.
- **Accepted, not planned:** 159 (a count on each chip), 160 (near matches), 161 (offer the nearest
  cafes when none are in view).
- **Six ideas have no open task but are not met:** 44, 62, 119, 120, 121, 122. Say which to close,
  such as **"close 44 62"**.
- **Add prices:** `claude-opus-5-6` and `claude-sonnet-5-6` have no row in the cost table. Reply
  **"add 5-6 prices"**.
- **Old branches to delete** (the factory may not): `factory/task-463-cafe-sheet-summary`,
  `factory/task-464-nearby-work-cafes`, `factory/task-465-open-cafe-map-label`, and earlier merged
  `factory/task-*` and `factory/report-*` branches.
- **Recorded at earlier reports, not rechecked now:**
  [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) was open (**"merge 207"**); a "cf"
  commit (`web/cloudflare.config.ts`) was only on your computer (push or drop it?); nobody is
  recorded as checking who can open the Cloudflare previews.

## 3. Recent changes

All checks (lint, types, tests with a basic page check) passed before each merge. **None changes
any data.** All three are part of idea 127.

### 465: the map around an open cafe ([#298](https://github.com/dpatl/NYC-Cafe-Finder/pull/298))

- **What:** the open cafe gets a ring and its name under the pin; other cafes become small dots.
- **Why:** so the chosen cafe stands out.
- **Tested:** tests written first; 9,096 passed. Real browser at phone and desktop width, light and
  dark: taps and Close work, the owner's map page is pixel-identical to before, and the pin still
  shows when map fonts fail.
- **Rounds:** review passed first time (one comment fix); usability check passed.
- **Gaps:** 544, 545, 546; note added to 503. A name can be painted over a cluster under the pin
  (left to idea 141).

### 464: nearby work-friendly cafes ([#297](https://github.com/dpatl/NYC-Cafe-Finder/pull/297))

- **What:** a cafe with no details lists up to three work-friendly cafes within 1,600 m (1 mile).
- **Why:** so a nearly empty cafe still leads somewhere.
- **Tested:** tests written first; 9,025 passed. 16 real-browser walks: following a suggestion does
  not reload the page, and one Back restores the list and map. No serious accessibility findings.
- **Rounds:** review passed first time; usability check passed. One old test was relaxed to allow a
  shared distance helper.
- **Gaps:** 541, 542, 543, ideas 168 and 169; note added to 532.

### 463: summary, likes, complaints, hours, photo ([#296](https://github.com/dpatl/NYC-Cafe-Finder/pull/296))

- **What:** the panel opens with these, when known. No quotes, sources or mention counts.
- **Why:** so the panel says what the cafe is like.
- **Tested:** tests written first; 8,883 passed. Real browser at phone and desktop width, light and
  dark, photo within 2px of your mockup, no accessibility findings.
- **Rounds:** two review rounds. The first found the keyboard outline on the panel's height button
  nearly invisible on some photos; fixed and confirmed. Usability check passed.
- **Gaps:** 538, 539, 540, ideas 166 and 167.

Earlier today: 461 ([#293](https://github.com/dpatl/NYC-Cafe-Finder/pull/293), a cafe opens over
the map), 462 ([#294](https://github.com/dpatl/NYC-Cafe-Finder/pull/294), Close and Back return
you where you were) and 438 ([#290](https://github.com/dpatl/NYC-Cafe-Finder/pull/290), the
list's low position fits its header).

**Not verified:** Safari and a real phone.

## 4. Up next

All approved. 466 and 439 are ready now.

| Task | Why it matters | How it will be judged |
| --- | --- | --- |
| 466: final cafe panel check | Proves idea 127 is finished | Real browser with a written record: 10 rows and 10 pins, direct links, Back and Close, keyboard, accessibility, page size and speed with about 4,500 cafes |
| 439: dark-mode list edge | The list can blend into the background | A visible edge in dark mode |
| 459: final home screen check (after 439) | Proves idea 126 is finished | Both widths, keyboard and touch, accessibility, speed with about 4,500 cafes |

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This run (from 2026-12-31 04:54 UTC, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 463 | about 1 h 10 | 933,725 | $4.69 |
| Task 464 | about 50 min | 692,859 | $3.41 |
| Task 465 | about 1 h 15 | 713,520 | $3.45 |
| **Run in total** | about 3 h 15 | **2,340,104** | **$11.55** |

The idea evaluation just before it (163, 165) used 203,658 tokens, $1.14. The 5.6 models are
priced with the 5.5 rows.

- **Idea 125:** 7,117,988 tokens, **$35.17 of its $40 cap**.
- **Idea 126:** 7,182,871 tokens, **$35.34 of its $50 cap**.
- **Idea 127:** 5,419,482 tokens, **$26.82 of its $40 cap**.

**All recorded front end work:** 64,874,315 tokens, **$360.02**. The total is incomplete: 271
finished steps, the coordinating ones among them, recorded no tokens.
