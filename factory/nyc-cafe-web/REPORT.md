# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-31 (about 04:30 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**A cafe now opens over the map.** Press a row or a pin and a panel about that cafe slides in while
the map stays. It has its own web address, and Close or Back brings you back to the same list and
map position. It runs on your computer: `npm --prefix web run viewer`. We know of **no public app**.

**What you can do today:**

- Open on a full-screen map (East Village / Union Square); the list shows the cafes in view.
- Press **Near me**, tap **Wi-Fi**, **Outlets**, **Quiet** or **Open now**, or search in plain words.
- When few or no cafes are in view, jump to the nearest ones, drop a filter or clear all.
- Open a cafe for its area, address, directions, website and the facts we have, then close it.

**Not there yet:**

- The cafe panel has **no summary, likes, complaints, photo or hours** yet (task 463, approved).
- The search bar and filter chips (small filter buttons) are hidden while a cafe is open (idea 140).
- No score. "Open now" filters nothing and says so: **no real cafe has opening hours.**
- A filter shows only cafes where the fact is **confirmed**, so it often leaves very few.

**Caution:** the browser checks used made-up test data. The final checks of the home screen (task
459) and of the cafe panel (task 466) have not run.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 87 | 84 |
| Tasks approved and waiting | 6 | 9 |
| Draft tasks | 125 | 116 |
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

No task is blocked, and **building can go on without you** (6 tasks are approved). The last run
approved no drafts by itself.

**Questions that shape the screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (three questions in section 8). Tasks 359, 360, 361 and 385 wait on it. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** It is now hidden, as in your picked
  picture. Keep it visible? Reply **"140: yes"** or **"140: no"**.
- **Close after a page reload (task 537).** It drops your search; Back keeps it. We suggest
  keeping it. Reply **"537: keep"** or **"537: as is"**.
- **Rows with no facts (idea 136).** Reply **"/factory-plan nyc-cafe-web 136"** to see 2 or 3
  versions of such a row.

**New drafts from this run** (reply "approve" or "reject" with numbers)

- **Cafe panel, visible faults. We suggest "approve 532 533 535 536":**
  - **532:** a tap shows nothing until the panel arrives (seen on a slowed connection).
  - **533:** the keyboard outline on Directions and Website is cut off at the top.
  - **535:** the Escape key stops closing the panel after a click on its text, or on a direct link.
  - **536:** after Back from a cafe opened by its pin, the highlighted row can be out of sight.
- **534:** on short phones, keep some map and the pin visible.
- **List at large text:** **526** (map spacing follows the list's real height), **527** (filter
  text is cut off), **528** (a growing header is cut off for a quarter second).

**Still waiting from before**

- **We suggest "approve 506 508 509 510 519 520"** (home screen faults: a search can look failed,
  hidden pins, a chip that looks on, Back after reload, two Near me messages).
- **495** (map credit hides pins; goes well with 508). **518, 521 to 523** (Near me dot, two
  checks, grab bar in "forced colours" mode). **505, 507, 515, 516, 517** are optional.
- **496 to 504:** map credit, chip removal, address wording, short phones, keyboard focus.
  **493, 494:** capitals in names.
- **Keys for live checks (361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **416:** deletes unused old font files. Reply **"approve 416"**.
- **371** waits on a retired task (370). It was written for the old cafe page, now removed. 385 should
  be re-checked for the same reason. We suggest **"reject 371"**.
- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **Small look fixes:** **"approve 419 420 421 425 426 427 429 430 431 433"**, or name some.
- **Small text and privacy fixes:** **"approve 394 395 396 387 388 397"** (includes never showing
  or linking a Reddit person's page).
- The other draft tasks are not listed one by one here.

**Other open items**

- **New ideas, not yet scored:** **163** (on a phone, skip the full height when the panel fits at
  half) and **165** (briefly highlight the cafe you just closed).
- **Accepted, not planned:** 159 (a count on each chip), 160 (near matches), 161 (offer the nearest
  cafes when none are in view).
- **Six ideas have no open task but are not met:** 44, 62, 119, 120, 121, 122 (for example no
  browser test command, no approved score, no timeline). Say which to close, such as
  **"close 44 62"**.
- **Old branches to delete** (the factory may not): the merged `factory/task-*` branches, including
  `task-438-sheet-peek-height`, `task-461-cafe-sheet-over-map`, `task-462-close-back-restore`, and
  earlier `factory/report-*` branches.
- **Recorded at earlier reports, not rechecked now:**
  [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) was open (**"merge 207"**); a "cf"
  commit (`web/cloudflare.config.ts`) was only on your computer (push or drop it?); nobody is
  recorded as checking who can open the Cloudflare previews.
- The config has no price for the 5.6 models (**"add 5-6 prices"**).

## 3. Recent changes

All checks (lint, types, tests with a basic page check) passed before each merge. **None changes
any data.**

### 462: Close and Back return you where you were ([#294](https://github.com/dpatl/NYC-Cafe-Finder/pull/294)), idea 127

- **What:** Close, Back and the Escape key bring back the same map position, list scroll and search.
  Back from any cafe goes to the list in one step.
- **Why:** so looking at one cafe does not lose your place.
- **Tested:** new tests (8,807 passed in all). Real browser at phone and desktop width: the map and
  list came back with no measurable difference.
- **Rounds:** two review rounds. The first review and usability check found the keyboard position
  going to the list heading after a direct link; the review also found Close going dead after a tap
  on the open cafe's own pin. Both fixed; the second review confirmed it in the browser. The
  usability check was not run again.
- **Gaps:** 535, 536, 537. Noted without a task: on a phone, closing cafe 163 (no map position)
  after a direct link shows "No cafes here".

### 461: a cafe opens over the map ([#293](https://github.com/dpatl/NYC-Cafe-Finder/pull/293)), idea 127

- **What:** rows and pins open a panel at `/cafes/<id>`. The old cafe page and its small map are gone.
- **Why:** the first visible step of the cafe panel in your redesign.
- **Tested:** tests written first (161 failed before the build; 8,680 passed after). Real browser:
  the pin sits within 1px of the middle, the panel appears in under half a second, no
  accessibility findings (axe tool), no sideways scrolling.
- **Rounds:** two review rounds and one usability check. Review caught that Back on a phone could
  say "0 matches" where there were 2; fixed.
- **Gaps:** 532, 533, 534.

### 438: the list's low position fits its header ([#290](https://github.com/dpatl/NYC-Cafe-Finder/pull/290)), idea 125

- **What:** at its lowest, the floating list now grows to show its whole header, above the phone's
  bottom edge.
- **Why:** it was fixed at 96px, so a taller header was cut off.
- **Tested:** new tests (8,663 passed). Real browser with tall headers and a simulated phone edge,
  light and dark.
- **Rounds:** the first review passed, but the usability check caught the list opening cut off and
  then visibly growing. Fixed; review and check passed.
- **Gaps:** 526, 527, 528. Noted without a task: at full height the list ignores the phone's top
  edge when dragged down.

**Not verified:** Safari and a real phone.

## 4. Up next

All approved. 439, 463, 464 and 465 are ready now.

| Task | Why it matters | How it will be judged |
| --- | --- | --- |
| 439: dark-mode list edge | The list can blend into the background | A visible edge in dark mode, screenshots |
| 463: summary, likes, complaints, photo, hours | The panel says what the cafe is like | Each part shown once or left out; no quotes or counts; both widths, light and dark |
| 464: nearby work-friendly cafes | A cafe with no details still leads somewhere | Shown in the panel for cafes with no details |
| 465: map around an open cafe | Makes the chosen cafe stand out | Its name under the pin, other cafes as small dots |
| 459: final home screen check (after 439) | Proves idea 126 is finished | Both widths, keyboard and touch, accessibility, speed with about 4,500 cafes |
| 466: final cafe panel check (after 463 to 465) | Proves idea 127 is finished | Real browser against its finish line, with a record |

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This run (from 2026-12-30 23:54 UTC, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 438 | about 50 min | 678,367 | $3.53 |
| Task 461 | about 1 h 45 | 1,283,663 | $6.28 |
| Task 462 | about 2 h | 987,707 | $4.94 |
| **Run in total** | about 4 h 30 | **2,949,737** | **$14.75** |

The idea evaluation before it (161) used 98,829 tokens, $0.55. The 5.6 models are priced with the
5.5 rows.

- **Idea 125:** 7,117,988 tokens, **$35.17 of its $40 cap**. Little room is left for task 439 and drafts.
- **Idea 126:** 7,182,871 tokens, **$35.34 of its $50 cap**.
- **Idea 127:** 3,079,378 tokens, **$15.27 of its $40 cap**.

**All recorded front end work:** 62,201,636 tokens, **$346.96**. The total is incomplete: 263
finished steps, the coordinating ones among them, recorded no tokens.
