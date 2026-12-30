# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-30 (about 20:35 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**The map home screen now does its main job: the list follows the map, and filter chips (small
filter buttons) filter pins and list together.** It runs on your computer:
`npm --prefix web run viewer`. We know of **no public app**.

**What you can do today:**

- Open on a full-screen map (East Village / Union Square) and pan or zoom; the list shows the
  cafes in view.
- Tap **Wi-Fi**, **Outlets**, **Quiet** or **Open now**, or search in plain words.
- When few or no cafes are in view, jump to the nearest ones, drop a filter or clear all.
- Tap a row or pin to open a page for that cafe.

**Not there yet:**

- **No "Near me"** (task 458 is next).
- **A cafe still opens as the old page**, not over the map (idea 127).
- No score. "Open now" filters nothing and says so: **no real cafe has opening hours.**
- A filter shows only cafes where the fact is **confirmed**, so it often leaves very few.

**Caution:** the browser checks used mostly made-up test data. The final check of the whole home
screen (task 459) has not run.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 81 | 78 |
| Tasks approved and waiting | 12 | 15 |
| Draft tasks | 110 | 101 |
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

**New drafts from this run** (reply "approve" or "reject" with numbers)

- **We suggest "approve 506 508 509 510"** (visible faults):
  - **506:** a search can show a row, then remove it, so it looks like it failed.
  - **508:** on phones the map credit hides pins; at 320 x 640 it covers all the tappable map.
  - **509:** a "Name: ..." chip can look on although its words were ignored.
  - **510:** after a reload, Back can leave the map in the wrong place.
- **Optional:** **505** (a rotated map lists off-screen cafes), **507** (say when better matches
  are elsewhere), **515** (offer to drop a chip when nothing matches), **516** (show the ways on
  when the sheet is low), **517** (one message, not three).

**Still waiting from before**

- **495:** also about the map credit hiding pins. **"approve 495"** goes well with 508.
- **500 to 504:** short-phone sheet height, search wording, keyboard focus, pin details.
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

- **Ideas:** 156 (a search for a place with no cafes moves the map there) was **accepted**; 157
  (more pins on a phone's opening view) was **rejected**, as the single pin came from test data.
- **Three new ideas, not yet scored:** 158 (search without reloading the page), 159 (a count on
  each chip), 160 ("3 quiet cafes nearby, outlets not confirmed").
- **Ideas 44 and 62** (browser tests, "Show on map") stay open. Reply **"close 44 62"** or say
  what to do.
- **Old branches to delete** (this session may not): `factory/task-453-list-follows-map`,
  `factory/task-455-filter-chips`, `factory/task-457-few-or-no-cafes`.
- **Recorded at earlier reports, not rechecked now:**
  [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) was open (**"merge 207"**); a "cf"
  commit (`web/cloudflare.config.ts`) was only on your computer (push or drop it?); nobody is
  recorded as checking who can open the Cloudflare previews.
- The config has no price for the 5.6 models (**"add 5-6 prices"**).

## 3. Recent changes

All checks (lint, types, tests with a basic page check) passed before each merge. **None changes
any data.**

### 457: ways on when few or no cafes are in view ([#283](https://github.com/dpatl/NYC-Cafe-Finder/pull/283)), idea 126

- **What:** with a filter on and 0 to 2 cafes in view, the list offers "Show the nearest", "Drop
  <filter> (count)" and "Clear all". With no filter and no cafe, "Back to New York cafes".
- **Why:** facts are rare, so an almost empty list is common.
- **Tested:** the offers, counts, nearest-fit, keyboard focus and announcements in automated
  tests; real browser by touch at phone width and by keyboard on desktop, light and dark. An
  accessibility check (axe) found nothing. 8,526 tests passed.
- **Rounds:** one review and one usability check, both passed. One suggested test tightening was
  not applied.
- **Gaps:** 515, 516, 517; idea 160.

### 455: filter chips on the map ([#280](https://github.com/dpatl/NYC-Cafe-Finder/pull/280)), idea 126

- **What:** Wi-Fi, Outlets, Quiet and Open now chips, plus chips for what you typed. Pins and list
  always match, without reloading, and the web address keeps your choice.
- **Why:** this is how you narrow the map by what you care about.
- **Tested:** automated tests; real browser at both widths. 8,447 tests passed.
- **Rounds:** the **review asked for a change**: a tap on a chip cut off by the screen edge did
  nothing. Fixed and passed. The **usability check then asked for a change**: a pin could hide
  behind the chips. Fixed: 40 of 40 taps reached the map.
- **Left open on purpose:** the re-check found that on test data the only opening pin moved behind
  the map credit. The coordinating step made it a follow-up (**508**), not a blocker, because no
  stated pass condition failed and live data has at least 12 cafes clear of it.
- **Gaps:** 508, 509, 510; idea 159.

### 453: the list follows the map ([#278](https://github.com/dpatl/NYC-Cafe-Finder/pull/278)), idea 126

- **What:** the list shows the cafes in view and updates as you pan and zoom, 30 rows at a time.
- **Why:** before, the list stayed on the opening area while the map moved.
- **Tested:** automated tests; real browser at both widths, light and dark, with no
  accessibility violations found.
- **Rounds:** one review and one usability check, both passed; one document layout nit.
- **Gaps:** 505, 506, 507; idea 158.

**Not verified:** Safari and a real phone.

## 4. Up next

All approved, with what they depend on already merged:

| Order | Task | Why it matters | How it will be judged |
| --- | --- | --- | --- |
| 1 | 458: Near me | Start where you are | Asks for location only when pressed; refusal or a spot outside New York shows one line; your location is never stored or sent to our server |
| 2 | 438, 437, 439: sheet polish | 438 is needed before the cafe view | A tall header stays visible; grab bar and dark edge easy to see |
| 3 | 386: a test fix | A test fails on an out-of-date local copy | The test compares with the shared version first |

Then **459**, the final browser check of the home screen (after 437, 439 and 458): both widths,
keyboard and touch, accessibility, and speed with about 4,500 cafes. The cafe view starts with
**461** (a cafe opens over the map), after 438.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This run (UTC 2026-12-30, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 453 | about 50 min | 735,897 | $3.50 |
| Task 455 (two rounds of fixes) | about 1 h 40 min | 1,212,297 | $6.20 |
| Task 457 | about 1 h | 729,686 | $3.63 |
| **Run in total** | about 3 h 30 min | **2,677,880** | **$13.33** |

The idea evaluation before it (156, 157) used 313,746 tokens, $1.76.

**Idea 126** so far: 6,370,555 tokens, **$31.37 of its $50 cap**.
**Idea 127** so far: 808,008 tokens, **$4.05 of its $40 cap**.

**All recorded front end work:** 57,128,892 tokens, **$321.91**. The total is incomplete: the
coordinating steps record no tokens, and 37 other finished steps recorded none.
