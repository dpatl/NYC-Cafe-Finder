# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29 (second report of the day). Covers three more tasks of the first-visit fixes.
Numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

- **New:** on a wide screen the results sit beside a map. On a phone the map is one tap away.
- **New:** visitor pages no longer show your internal links or the "read-only viewer" line. One
  quiet "Owner" link in the footer leads to them.
- **New:** a result card opens the cafe wherever you tap it. It shows the neighborhood and address,
  and lists what is unknown in one line.
- The home page offers eight "Good places to start". "Show more" adds results 20 at a time.
- A cafe page shows the name, place, what is known about working there, website, a small map,
  and hours and photo when they exist. **No real cafe has hours or a photo.**
- **Most pages are sparse.** At the last count, 4,062 of 4,500 eligible cafes (90%) had no
  confirmed work facts. Only 83 are confirmed for Wi-Fi, 42 for outlets and 14 for quiet.

**Not built yet:** one-tap need buttons, next steps when nothing matches, "back to my list",
"near me", "open now", nearby suggestions. All of this was checked on sample data, not live data.

**Warning about hosting.** A commit of yours on 2026-12-28 ("cloudflare") added a way to deploy
the app to Cloudflare. The factory has not tested it, and the app has **no login**. Your owner
pages are now less visible, but anyone who types their address can still open them.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 52 | 49 |
| Tasks approved and waiting | 3 | 6 |
| Draft tasks | 70 | 63 |
| Tasks blocked | 2 | 2 |

Live data (kept by the pipeline project, `nyc-cafe-finder`). Unchanged since the previous report:

| Data | Now |
| --- | --- |
| Cafes / with a map position / with a website | 4,648 / 4,606 / 2,921 |
| Cafes with opening hours / with a photo | 0 / 0 (no place for photos yet) |
| Cafes marked work-friendly / mentioned by a post or video | 366 / 541 |
| Creators / documents | 20 / 338 |
| Mentions (current): linked to a cafe / not linked | 1,851: 1,016 / 835 |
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
opening hours. The recommendation is to check only the part that exists today (open the app, one
tap, good options listed) and let idea 88 cover distance and opening times.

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

Reply **"reject 301 303 304 305 306 320"**. Tasks 332, 336 and 337 (merged) and 340
(approved) cover them.

### 9. Draft follow-ups to sort (60 more drafts)

Small items noticed during reviews and browser checks. None blocks anything now. Draft 324 matters
before the site goes public.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| First-visit fixes (111), new | 350 to 356 | Phone map preview hidden on short screens, two links both named "Map", a "Try again" link, small map credit links, wording, a tight phone list |
| Linked photos (85) | 324 | Nothing yet stops linked share images from showing on a public site |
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
- **First live run of the viewer** (only you can). Copy `web/.env.example` to `web/.env.local`,
  fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run `npm
  --prefix web run viewer`. You should see "live" at the bottom and 4,648 cafes.

## 3. Recent changes

Merged since the previous report, newest first. "Smoke run" means starting the built app and
loading its main pages. A "browser check" is a real browser on a phone and a desktop width,
using sample data.

### 2026-12-29: clearer result cards (task 337)

[PR #205](https://github.com/dpatl/NYC-Cafe-Finder/pull/205)

- **What changed:** the whole card is one link. It reads "neighborhood · address" and puts all
  unknowns in one "No info on ..." line. Unknown is never worded as "no".
- **Why:** idea 111. About three cafes fitted on a phone screen.
- **How it was tested:**
  - Required: one link per result, the new lines, at least five results on a phone screen.
  - 69 tests failed first. Lint, type check, 5,368 tests (4 skipped) and smoke run 12/12 passed.
  - Browser check: 7 results fit on the home page, 6 on the example search. All 54 taps on empty
    parts of cards opened the right cafe.
  - One review round and one browser check, both passed. The one wording-layout nit was fixed.
- **Effect on data:** none.
- **Known gaps:** a search with three needs fits exactly five results, with no room to spare
  (356); the map preview still reads "address, neighborhood" (355); one note above the list could
  replace the repeated lines (new idea 118).

### 2026-12-29: visitor header, footer and error messages (task 336)

[PR #204](https://github.com/dpatl/NYC-Cafe-Finder/pull/204)

- **What changed:** visitor pages have a plain header and a footer with one "Owner" link. If data
  cannot load, visitors get a plain message and the technical detail stays on the server.
- **Why:** idea 111. Visitors saw your internal pages and labels.
- **How it was tested:**
  - Required: no owner words on visitor pages; owner pages unchanged; tap targets at least 44px.
  - 128 tests failed first. Lint, type check, 5,324 tests (4 skipped) and smoke run 12/12 passed.
  - Checked with a deliberately broken data source. The separate unexpected-error page was tested
    in code only, not in a browser.
  - One review round and one browser check, both passed, with wording fixes.
- **Effect on data:** none.
- **Known gaps:** the message says "try again" but has no button, and reports success to
  monitoring tools (353); map credit links are small (354); tab titles are all alike (new idea
  117). The reviewer also noted that the owner data-source label still travels hidden inside
  visitor pages; idea 89 should remove it.

### 2026-12-29: results beside a map (task 335)

[PR #203](https://github.com/dpatl/NYC-Cafe-Finder/pull/203)

- **What changed:** desktop shows the list and a map side by side. Phones switch between "Map" and
  "List".
- **Why:** idea 111. Most of a wide screen was empty, and the map built in task 333 had no page.
- **How it was tested:**
  - Required: the map shows exactly the listed cafes; phones load no map until asked; Back
    returns to the list.
  - 141 tests failed first. Lint, type check, 5,191 tests (4 skipped) and smoke run 12/12 passed.
  - One review round and one browser check, both passed.
- **Effect on data:** none.
- **Known gaps:** on short or sideways phone screens a tapped pin's preview can be hidden behind
  the footer or map credit (350); with scripts off the "map needs scripts" note is too low (351);
  two links are named "Map" (352).

## 4. Up next

**Three tasks are approved**, all for idea 111. Their earlier prerequisites are merged.

| Task | Why it matters | How it will be tested |
| --- | --- | --- |
| 338 one-tap need buttons | Today you must type to ask for anything | Wi-Fi, outlets, quiet, laptop friendly turn on and off in one tap; works without scripts; at most two rows on a phone |
| 339 no dead ends | "Nothing confirmed" offers no next step | Offers nearby neighborhoods, the borough, or dropping one need; every offer leads to at least one cafe |
| 340 back to my list | Returning should keep your search | Back link and Back button restore the search, count, scroll position and map view |

Then 341 (the walkthrough, item 2 above).

| Accepted idea | State |
| --- | --- |
| **111** fix what a first-time visitor runs into (limit 15 tasks, $45) | 6 of 10 tasks done |
| 44 browser tests, 62 "Show on map" | waiting on you (items 6 and 7) |
| 106 nearby cafes with details | blocked on item 1 |
| 88 near me and open now; 89 owner area | accepted, not yet planned |
| **114** new: mark cafes not confirmed for your need | accepted, not yet planned |
| **115** new: show Wi-Fi, outlets and quiet in the map preview | accepted, not yet planned |
| 28, 93, 99, 100, 102, 104, 109 | accepted, not yet planned |
| 112 keep walking the journeys and fix the worst (limit 40 tasks, $100) | accepted; after 111 |

Idea 116 (tap through cafes stacked at one address) was rejected: it is rare (3% of cafes) and the
list still reaches them. Ideas 117 and 118 above are proposed and not yet scored.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

**The latest figures are very incomplete.** No token use was recorded for any of the build work
on tasks 335 to 337, or for planning idea 111. So idea 111's $45 limit cannot be checked from
these numbers.

| Run (UTC) | Time | Tokens recorded | Cost (list price) |
| --- | --- | --- | --- |
| Everything up to 12-28 | about 24 h | 30,805,099 | $197.15 |
| 12-28 report | about 7 min | 108,265 | $0.30 |
| 12-29 00:22 score, map the code, plan 106, tests for 329 | about 14 min | 548,446 | $2.77 |
| 12-29 01:38 score and plan 111 and 112 | about 8 min | 180,320 (planning missing) | $1.01 |
| 12-29 01:46 build 332, 333, 334 and report | about 89 min | not reported | unknown |
| 12-29 04:22 score 114, 115, 116 | about 3 min | 105,568 (one of three) | not priced |
| 12-29 04:25 build 335, 336, 337 | about 82 min | not recorded | unknown |
| **Total recorded** | | 31,747,698 | **$201.23** |

This report's stage is still open, so it is not counted.
