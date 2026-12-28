# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. It covers the pass that scored the five parts of your front
end overhaul. Numbers were read live from Supabase at about 02:00 UTC.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is **no public app**: nothing is
hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all),
  with a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore;
- a "Show on map" link on list rows and cafe pages.

**The overhaul is planned as ideas, but none of it is built.** On 2026-12-28
you asked for a new front end: a search-first public cafe finder with a warm
cafe look, plus an owner area. Your decisions are in
`docs/frontend_overhaul_brief.md`. All five parts were scored and accepted
this pass. No task has been written for them yet, and **it is held up on one
answer from you** (section 2, item 1).

No code in the app has changed since 2026-12-18.

| What | Now | Previous report (12-18) |
| --- | --- | --- |
| Front end tasks merged | 27 | 27 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks waiting for you | 54 | 54 |
| Tasks blocked | 0 | 0 |
| Accepted ideas not yet planned | 6 (5 overhaul parts, plus 28) | 6 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

| Data | Now | Previous report |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Cafes with a map position | 4,606 | - |
| Cafes with a website | 2,921 | - |
| Cafes with opening hours | 0 | - |
| Cafes with a photo | 0 (no place to store one yet) | - |
| Cafes marked work-friendly | 272 | - |
| Cafes that a post or video mentions | 531 | - |
| Creators / documents | 20 / 338 | 20 / 333 |
| Mentions (current) | 1,851 | 1,743 |
| Mentions linked to a cafe / not linked | 981 / 870 | 923 / 820 |
| Mentions flagged for review | 1,337 | - |
| Cafe match reviews pending | 4,868 | - |

## 2. Needs the owner

**Blocked tasks:** none.

### 1. This unblocks the overhaul: decide tasks 207, 209 and 210

These three old drafts add browser tests to the current viewer. The factory
does not plan new work while a planned task waits for approval, so the
overhaul cannot start until they are decided. Passes have been idle on this
since 2026-12-18.

Task 207 sets up Playwright (a free tool that drives a real browser). It asks
whether those tests should later be a required check on every task.
Recommended: **no** for now. 209 and 210 test the Explore page and wait on
207.

Reply with one of:

- **"approve 207"** - accepts the recommendation. The browser tool also helps
  check the new screens at phone and desktop widths. 207, then 209 and 210,
  are built before the overhaul is planned.
- **"reject 207, 209, 210"** - the fastest way to the overhaul. Opportunity 44
  (browser tests) is then left with nothing to do until you close or re-plan
  it.
- **"approve 207, reject 209, 210"** - keeps the browser tool and skips the
  tests of the old Explore page.

### 2. Decisions the overhaul will need

- **Mood board (idea 85).** You must approve a mood board before the design
  system is built. There is nothing to approve yet. You will be asked once it
  exists.
- **Search with thin data (idea 86).** Your example, "quiet cafe with outlets
  in Williamsburg", would return nothing if every word had to match. Only 4
  cafes are both quiet and have outlets, and none of the 123 Williamsburg
  cafes is marked quiet. Suggested reply: **"86: filter by place, rank by
  attributes, say what is not confirmed"**.
- **Cafe page address (ideas 87 and 89).** `/cafes/<id>` cannot both be the
  new public page and redirect to the old owner page at its new address.
  Suggested reply: **"87: the public page takes /cafes/<id>, the owner page
  moves to /admin/cafes/<id>"**.
- **"Holiday-free cases" (idea 88).** Your finish line was read as "opening
  hours with no holiday rules". Reply **"88: yes"**, or say what you meant.

### 3. Old drafts: do not approve what the overhaul will replace

54 drafts wait, including 207, 209 and 210. The scoring of idea 89 sorted
them like this:

- **Could be folded into the owner redesign** (layout and wording): 138, 139,
  142 to 150, 155, 156, 160 to 162, 166, 188 to 192, 196.
- **Handled by earlier parts:** 115 (by 85), 137 (by 86), 193 (by 87).
- **Only matter if the owner map keeps its quotes:** 179, 180.
- **Still worth deciding** (logic, data or test fixes): 113, 114, 123 to 127,
  140, 141, 151 to 154, 159, 167, 168, 177, 178, 181, 197, 198, 211.
- **203** (a guard test for "Show on map" links) would need the new page
  addresses.

Reply **"reject <ids>"** to clear the first two groups, or leave them for the
planner to fold in.

**Task 188** is the last unmet finish line of opportunity 62: the chosen
cafe's pin should not hide inside a group of dots. It is in the "could be
folded in" group. Reply **"approve 188"** to fix it now, or leave it for the
redesign.

### 4. Carried over

- **Task 123**, Reddit comment links in the sample data: **"123: keep the
  links"** or **"123: strip the links"**.
- **Task 140**, two posts tied for the newest date: **"140: option b"** (show
  the tie) or **"140: keep as is"**.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to
  `web/.env.local`, fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set
  `CAFE_DATA_SOURCE=supabase`, run `npm --prefix web run viewer`. You should
  see "live" and 4,648 cafes.
- **Automatic checks** are still not set in
  `factory/nyc-cafe-web/config.json`, so the factory runs them by hand. Reply
  **"set the checks as proposed"** (lint, typecheck and test in `web/`).

## 3. Recent changes

**No front end task was merged since the previous report.** The last one was
task 208 on 2026-12-18
([PR #146](https://github.com/dpatl/NYC-Cafe-Finder/pull/146)), described in
that report. What did change:

### 2026-12-28: your overhaul brief, and five ideas accepted

The brief replaces the "viewer for the owner only" scope. Scores run from 1
to 5: return (higher is better), cost and risk (lower is better).

| Rank | Idea | Return / cost / risk | Cap | Main point from scoring |
| --- | --- | --- | --- | --- |
| 3 | **85** warm design system and page frame | 4 / 3 / 2 | 12 tasks, $35 | The other four build on it |
| 4 | **86** search-first home | 5 / 3 / 3 | 15 tasks, $40 | Answers "where should I go?"; keep this one if cutting short |
| 5 | **87** public cafe page, verdict only | 4 / 2 / 2 | 10 tasks, $30 | About 4,060 of 4,500 pages will have no verdict, so the sparse page comes first |
| 6 | **88** near me and open now | 3 / 2 / 3 | 10 tasks, $30 | "Near me" can work now; "open now" has no hours yet |
| 7 | **89** owner area under `/admin` | 3 / 3 / 2 | 15 tasks, $40 | The only part cafe visitors never see |

Other points worth knowing:

- Your location must never be put in a link or sent to the server. A phone
  opening the local viewer over your home network will probably get no
  location at all.
- Unknown must never be shown as "no" (wifi, outlets, noise, hours).
- Opening hours and photos come from the pipeline project. The front end is
  meant to work without them.

### Set aside

You set aside the old map ideas 63, 65, 66, 67, 71 and 73 as replaced by the
overhaul.

### Factory tools

PRs #148 and #149 updated the factory itself (task locking, choice of model
per agent, pause and resume, spend totals). They do not change the app.

**Effect on data:** none from the front end. The app only reads.

## 4. Up next

**Nothing is approved, so the next pass builds nothing until you answer
section 2, item 1.**

Open ideas in rank order: 62, 44, 85, 86, 87, 88, 89, 28. The first two are
already under way and wait on drafts 188 and 207.

**If you approve 207**, these are built first:

- **207**, browser test setup. Tested by: exact tool version pinned;
  `npm --prefix web run e2e` passes on the sample data with no database
  settings; the normal test run stays browser-free.
- **209**, ticking a filter on Explore keeps your place, and choosing a bar
  keeps the rows in view. Each test must fail when its fix is undone.
- **210**, Back and Forward restore the filters, and page 2 shows the right
  rows.

**Then the overhaul is planned, starting with idea 85.** Finish lines:

- **85:** you approved a mood board; the design notes describe the warm look;
  pages look right at phone and desktop widths in a real browser; old pages
  still work inside the new frame.
- **86:** your example search gives removable word filters ("chips") and
  ranked results, with cafes that have evidence or are work-friendly first;
  the word reading is covered by automated tests.
- **87:** every result opens a page with the verdict and no quotes or
  conflicts; it looks right with and without photo and hours.
- **88:** "near me" sorts by distance with walking times; "open now" uses New
  York time, tested past midnight; location is never stored; it works with no
  hours at all.
- **89:** owner pages live under `/admin` and answer the same questions; old
  links redirect; the public side does not link into them.

**28** (match reviews with no suggested cafe) is not covered by the overhaul.

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for
comparing features. **They are not a bill**: the factory runs on a
subscription, and the figure ignores caching discounts, so it reads high.
The orchestrator's own tokens are not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 12-08 to 12-09, 21 runs | about 9 h 30 min | 13,118,346 | $109.81 |
| 12-17 to 12-18, passes up to task 208 | about 5 h, part of it paused | 4,838,229 | $27.09 |
| 12-18 08:41 report | about 2 min | 86,947 | $0.49 |
| 12-18 12:22 score idea 73 | about 1 min | 67,978 | $0.38 |
| 12-18 to 12-28, idle passes waiting on 207 | short | 0 | $0 |
| 12-28 01:55 score ideas 85 to 89 | about 5 min | 450,433 | $2.52 |
| **Total** | about 15 h | 18,561,933 | **$140.29** |

This report is not yet counted.

Per feature so far:

- **Overhaul (85 to 89): $2.52**, scoring only, against caps totalling $175.
- **Data viewer (24): $66.80.** **Cafe map (8): $16.89.**
- **Unlinked mention filters (39): $7.03.** **Plain-words rule names (43):
  $5.97.** **By-source view (37): $5.79.**
- **"Show on map" links (62): $4.63** of $15.
- **Browser tests (44): $2.79** of $40.
