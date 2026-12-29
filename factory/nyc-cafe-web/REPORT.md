# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29. Covers two new ideas about first-visit quality and the first three tasks built
for them. Numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words and open a page for each cafe. It runs on your own computer.**
Run `npm --prefix web run viewer`. We know of **no public app**.

- **New:** the home page offers eight "Good places to start", with no chain repeated, spread
  across neighborhoods. It no longer lists every cafe. Checked on sample data only.
- **New:** search results have a "Show more" button that adds the next 20 in place, up to 200.
- **Built but not on any page yet:** a map of search results. Task 335 puts it there.
- A cafe page shows the name, place, what is known about working there, website, a small map,
  and hours and photo when they exist. **No real cafe has hours or a photo.**
- **Most pages are sparse.** At the last count, 4,062 of 4,500 eligible cafes (90%) had no
  confirmed work facts.

**Not ready for the public:** pages still show your own links (Cafes, Conflicts, Explore, Map)
and the "read-only viewer" footer. Task 336 fixes this and is approved. **Not built yet:**
one-tap filters, cards that are easy to scan, "near me", "open now", nearby suggestions.

**Warning about hosting.** A commit of yours on 2026-12-28 ("cloudflare") added a way to deploy
the app to Cloudflare. The factory has not tested it, and the app has **no login**. Deploying it
now would show your owner pages to anyone.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 49 | 46 |
| Tasks approved and waiting | 6 | 0 |
| Draft tasks | 63 | 62 |
| Tasks blocked | 2 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`). Unchanged since the previous report:

| Data | Now |
| --- | --- |
| Cafes / with a map position / with a website | 4,648 / 4,606 / 2,921 |
| Cafes with opening hours / with a photo | 0 / 0 (no place for photos yet) |
| Cafes marked work-friendly / mentioned by a post or video | 366 / 541 |
| Creators / documents | 20 / 338 |
| Mentions (current): linked to a cafe / not linked | 1,851: 1,016 / 835 |
| Linked mentions that are only suggestions | 493 |
| Mentions flagged for review | 1,328 |
| Cafe match reviews pending | 4,868 |

## 2. Needs the owner

### 1. A test rule blocks nearby suggestions (tasks 329 and 330, blocked)

Task 329 must share one distance calculation between two files. An older test forbids that file
from borrowing any code. Task 330 (showing the suggestions) waits on 329.

Reply **"329: a"** (change that one test to allow it; the test writer recommends this) or
**"329: b"** (keep two copies of the calculation).

### 2. How to finish the first-visit walkthrough (draft task 341)

Task 341 is an automatic walk through the main visitor journeys. The first journey, "somewhere to
work near me, now", needs "near me" and "open now". Those belong to idea 88, and no cafe has
opening hours.

Reply **"341: check what exists"** (recommended) or **"341: keep 111 open until 88"**.

### 3. Desktop header (draft task 266)

On a wide screen the header is one row: name on the left, links on the right. The mood board you
chose showed a large centred name with the links beneath. Phones already match the board. Compare
[as built](../../web/design/shell/screenshots/cafes-1440.png) with
[the board](../../web/design/mood-board/screenshots/a-1440.png).

Reply **"266: one row"** (keep as built) or **"266: centred"** (follow the board, taller header).

### 4. Credit under a linked cafe photo (draft task 323)

You allowed the site to show a cafe's own share image (the preview picture a link shows) by
linking to it. The design notes still ask every caption to name the photographer and the licence.
A share image usually has neither.

Reply **"323: credit the cafe and link its website"** (the reviewer's suggestion) or
**"323: <the caption you want>"**.

### 5. One badge or two on a result card? (draft task 302)

A work-friendly cafe with no laptop report shows two green badges, "Work friendly" and "Laptop
friendly", for one fact. The two could also disagree (2 of 366 work-friendly cafes have a "no" or
"limited" laptop reading; not checked whether confirmed).

Reply **"302: keep Work friendly"** or **"302: keep Laptop friendly"** for the repeat, and add
**"report wins"** or **"mark wins"** for a disagreement.

### 6. Browser tests (opportunity 44): close or re-plan?

It has no open tasks and its finish lines are not met: there is no browser test suite. You
rejected its tasks, saying browser tests come with the new pages. (One small follow-up, 211, is in
item 9.)

Reply **"close 44"** or **"re-plan 44"**.

### 7. "Show on map" (opportunity 62): close or re-plan?

The links are built. Three of four finish lines are met. The unmet one: opening the map for one
cafe should show its pin, not hide it in a group of dots. That line relies on task 188, which you
rejected as covered by the overhaul. Only one guard-test draft (203) is left.

Reply **"close 62"** or **"re-plan 62"**.

### 8. Six old drafts are now covered by new tasks

Reply **"reject 301 303 304 305 306 320"**. They are replaced by tasks 332, 336, 337 and 340.

### 9. Draft follow-ups to sort (53 more drafts)

Small items noticed during reviews and browser checks. None blocks anything now. Draft 324 matters
before the site goes public.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| Linked photos (85), new | 324 | Nothing yet stops linked share images from showing on a public site |
| Public cafe page (87) | 314 to 319, 325 to 327 | Photo and map display, wording, one accented web address, a randomly failing test |
| Search (86) | 285 to 287, 292 to 300 | Words and places not understood, same-name cafes, one wrong flag, a test |
| New look (85) | 267, 268, 276, 277, 278 | Enlarged text, tap size, heavy text, pale lines |
| Mood board (85) | 243 | Say the photo is a drawing; American spelling |
| Data viewer (24) | 113, 114, 123 to 127, 140, 141, 151 to 154 | Test cleanup, clearer errors, two choices below |
| Older pages (8, 37, 39, 43, 44, 62) | 159, 167, 168, 177 to 181, 197, 198, 203, 211 | Small fixes and guard tests |

Reply **"approve <ids>"** or **"reject <ids>"**. Leaving them is also fine.

- **123**, Reddit comment links in the sample data: **"123: keep the links"** or
  **"123: strip the links"**.
- **140**, two posts tied for newest date: **"140: option b"** (show the tie) or
  **"140: keep as is"**.

### 10. Small items

- **Please add two model prices** to `factory/nyc-cafe-web/config.json`: `claude-opus-5-6` and
  `claude-sonnet-5-6`. Reply **"add the 5-6 prices: <input>/<output> per million tokens"** for
  each, or **"use the 5-5 prices"**.
- **Search behavior:** "near me", "open now" and "no laptops" do nothing yet. To change how
  search works, reply **"search: <what you want>"**.
- **Automatic checks** are still not set in the config, so the factory runs them by hand. Reply
  **"set the checks as proposed"** (lint, typecheck, test).
- **Your local copy of the main branch is out of date.** This makes 4 tests fail there only.
  Updating it (`git pull` on main) fixes it.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to `web/.env.local`,
  fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run `npm
  --prefix web run viewer`. You should see "live" at the bottom and 4,648 cafes.

## 3. Recent changes

Merged since the previous report, newest first. "Smoke run" means starting the built app and
loading its main pages. A "browser check" is a real browser on a phone and a desktop width,
using sample data.

### 2026-12-29: "Good places to start" (task 334)

[PR #201](https://github.com/dpatl/NYC-Cafe-Finder/pull/201)

- **What changed:** the home page shows eight starter cafes with their neighborhood, instead of
  a long list of every cafe.
- **Why:** idea 111. A first visitor saw one chain three times and only borough names.
- **How it was tested:**
  - Required: eight cafes, no chain twice, a spread of neighborhoods.
  - 99 tests failed first. Lint, type check, 5,068 tests (4 skipped) and smoke run 12/12 passed.
  - One review round and one browser check, both passed.
- **Effect on data:** none.
- **Known gaps:** removing every filter from a typed sentence leaves stray words and 43 cafes,
  not the starters. This happened before too; draft 296 is related.

### 2026-12-29: results map, not yet placed (task 333)

[PR #200](https://github.com/dpatl/NYC-Cafe-Finder/pull/200)

- **What changed:** a map with one pin per result, zoomed to fit, with a small preview on tap.
  No page shows it yet.
- **Why:** idea 111. On a wide screen most of the page was empty.
- **How it was tested:**
  - Required: pins fit the view; a tap opens the preview; existing maps behave as before.
  - 54 tests failed first. Lint, type check, tests and smoke run 12/12 passed.
  - Review passed. **The browser check failed once:** on narrow screens the map's credit line
    covered the lowest pin. The credit now sits under the map, and the second check passed.
- **Effect on data:** none.
- **Known gaps:** cafes at the same address stack (new idea 116); the preview shows only name and
  place (new idea 115).

### 2026-12-29: "Show more" on the search (task 332)

[PR #199](https://github.com/dpatl/NYC-Cafe-Finder/pull/199)

- **What changed:** "Show more" replaces "Previous / Next". The page does not jump, and it works
  without scripts.
- **Why:** idea 111, so reading more results does not lose your place.
- **How it was tested:**
  - Required: 20 at a time, at most 200; focus moves to the first new cafe and the count is
    announced to screen readers.
  - 106 tests failed first. Lint, type check, 4,910 tests (4 skipped) and smoke run 12/12 passed.
  - One review round and one browser check, both passed. The 200 limit was seen with 250
    made-up matches.
- **Effect on data:** none.
- **Known gaps:** most rows added by "Show more" say "No info on Wi-Fi" (new idea 114).

## 4. Up next

**Six tasks are approved**, all for idea 111. All can start now except 340, which waits for 335.

| Task | Why it matters | How it will be tested |
| --- | --- | --- |
| 335 results beside a map | Uses the wide screen; map one tap away on phones | Side by side at desktop width; phone loads no map until asked; Back returns to the list |
| 336 visitor header and footer | Visitors see your internal pages today | No owner words on public pages; one quiet "Owner" link; 44px tap targets |
| 337 clearer result cards | About 3 cafes fit on a phone screen | Whole card is a link; at least 5 fit; unknowns in one line |
| 338 one-tap filters | Typing is needed to do anything | Wi-Fi, outlets, quiet, laptop friendly chips turn on and off |
| 339 no dead ends | "Nothing confirmed" offers no next step | Offers nearby neighborhoods, the borough, or dropping one wish |
| 340 back to my list | Returning should keep your search | Back link and Back button restore search, count and position |

Then 341 (the walkthrough, item 2 above).

| Rank | Accepted idea | State |
| --- | --- | --- |
| 1, 2 | 44 browser tests, 62 "Show on map" | waiting on you |
| 3 | **111** fix what a first-time visitor runs into (limit 15 tasks, $45) | 3 of 10 tasks done |
| 4 to 6 | 100 tidy names; 88 near me and open now; 106 nearby cafes | 106 blocked on item 1 |
| 7 to 9 | 102 spelling help; 104 "Open in Maps"; **109** new: use the space beside a desktop photo | not planned |
| 12 to 14 | 99 "no laptops"; 89 owner area; 93 label suggested mentions | not planned |
| 20 | **112** new: keep walking the journeys and fix the worst (limit 40 tasks, $100) | after 111 |

Idea 112 aims for a score of 4 out of 5 on every journey and 90+ on standard speed and
accessibility audits. **No starting scores exist yet**; its first task records them.
Idea 108 (collapse long hours lists) was rejected as covered by 88. Ideas 114, 115 and 116 are
proposed and not yet scored.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

**The latest figures are very incomplete.** No token use was reported for planning idea 111 or
for any of the build work on tasks 332 to 334. So idea 111's $45 limit cannot be checked from
these numbers: only $0.52 is recorded against it.

| Run (UTC) | Time | Tokens recorded | Cost (list price) |
| --- | --- | --- | --- |
| Everything up to the previous report | about 24 h | 30,805,099 | $197.15 |
| Previous report | about 7 min | 108,265 | $0.30 |
| 12-29 00:22 score, map the code, plan 106, tests for 329 | about 14 min | 548,446 | $2.77 |
| 12-29 01:38 score and plan 111 and 112 | about 8 min | 180,320 (planning missing) | $1.01 |
| 12-29 01:46 build 332, 333, 334 | about 87 min | not reported | unknown |
| **Total recorded** | | 31,642,130 | **$201.23** |

This report's stage is still open, so it is not counted.
