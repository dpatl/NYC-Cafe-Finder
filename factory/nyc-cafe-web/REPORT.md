# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the pass that accepted one idea, merged two more tasks and finished the
public cafe page. Numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words and open a public page for each cafe, on your own computer only.**
Run `npm --prefix web run viewer`. There is **no public app**: nothing is hosted.

- The home page (`/`) is the search. "Quiet cafe with outlets in Williamsburg" gives three
  removable filters and a ranked list.
- A result opens `/cafes/<id>`, with the name, the place, what is known about working there, the
  website and a small map. No quotes, sources or conflicts.
- **New:** the page also shows opening hours and a credited photo when the data has them. **No
  real cafe has either yet**, so your pages look as before. See an example with
  [made-up hours and photo](../../web/design/cafe/screenshots/cafe-417-hours-photo-tall-390.png).
- **The public cafe page (idea 87) is closed as done.** Small fixes are listed as drafts below.
- Your evidence page is at `/admin/cafes/<id>`. You also have the cafe map (`/map`), the cafe
  list, Conflicts and Explore.

**Most pages are sparse.** 4,062 of 4,500 eligible cafes (90%) have no confirmed work facts.
The next idea in line (106) gives many of those pages somewhere to go.

**Not ready for the public:** the home page and the cafe page still show your links (Cafes,
Conflicts, Explore, Map) and the "read-only viewer" footer. **Not built yet:** nearby
suggestions, "near me", "open now", and the rest of the owner area under `/admin`.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 46 | 44 |
| Tasks approved and waiting | 0 | 1 |
| Draft tasks waiting for you | 62 | 58 |
| Tasks blocked | 0 | 0 |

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

**Blocked tasks:** none. Item 2 is new. Your photo question (252) is answered and built.
No task is approved now.

### 1. Desktop header (draft task 266)

On a wide screen the header is one row: name on the left, links on the right. The mood board you
chose showed a large centred name with the links beneath. Phones already match the board. Compare
[as built](../../web/design/shell/screenshots/cafes-1440.png) with
[the board](../../web/design/mood-board/screenshots/a-1440.png).

Reply **"266: one row"** (keep as built) or **"266: centred"** (follow the board, taller header).

### 2. Credit under a linked cafe photo (draft task 323)

You allowed the site to show a cafe's own share image (the preview picture a link shows) by
linking to it. The design notes still ask every caption to name the photographer and the licence.
A share image usually has neither.

Reply **"323: credit the cafe and link its website"** (the reviewer's suggestion) or
**"323: <the caption you want>"**.

### 3. One badge or two on a result card? (draft task 302)

A work-friendly cafe with no laptop report shows two green badges, "Work friendly" and "Laptop
friendly", for one fact. The two could also disagree (2 of 366 work-friendly cafes have a "no" or
"limited" laptop reading; not checked whether confirmed).

Reply **"302: keep Work friendly"** or **"302: keep Laptop friendly"** for the repeat, and add
**"report wins"** or **"mark wins"** for a disagreement.

### 4. Browser tests (opportunity 44): close or re-plan?

It has no open tasks and its finish lines are not met: there is no browser test suite. You
rejected its tasks, saying browser tests come with the new pages. (One small follow-up, 211, is in
item 6.)

Reply **"close 44"** or **"re-plan 44"**.

### 5. "Show on map" (opportunity 62): close or re-plan?

The links are built. Three of four finish lines are met. The unmet one: opening the map for one
cafe should show its pin, not hide it in a group of dots. That line relies on task 188, which you
rejected as covered by the overhaul. Only one guard-test draft (203) is left.

Reply **"close 62"** or **"re-plan 62"**.

### 6. Draft follow-ups to sort (59 more drafts)

Small items noticed during reviews and browser checks. None blocks anything now. Draft 324 matters
before the site goes public.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| Linked photos (85), new | 324 | Nothing yet stops linked share images from showing on a public site |
| Public cafe page (87), new: photos | 325, 326, 327 | Small map drawn too narrow in two screenshots; a failed photo looks broken without scripts; some photo addresses are silently not shown |
| Public cafe page (87): wording | 318, 319 | "No info yet on working here" reads as a contradiction under shown facts; address shown twice when there is no borough (5 live cafes) |
| Public cafe page (87): back link | 320 | "Back to the search" opens an empty search (the browser's Back keeps it) |
| Public cafe page (87): website link | 317 | A valid accented web address could now and then get no link (none stored today) |
| Public cafe page (87): map | 314, 315 | No message when the map cannot load; credit line covers a quarter of the map on phones |
| Public cafe page (87): test | 316 | A test that fails at random and can fail any task's checks |
| Search (86): results | 298, 299, 300 | A word like "cozy" can cut the list to 2 cafes; "St" and "Street" do not match each other; names with no Latin letters cannot be found |
| Search (86): cards | 301, 303 | Cafe names do not look like links; "no info" items run together |
| Search (86): home page | 304, 305, 306 | Search box can disagree with results after Back; technical error text; keyboard focus after paging |
| Search (86): places | 285, 286, 287 | A place typed before "Bay Ridge" is lost; "Williamsburg's" and "parkslope" are not understood |
| Search (86): word reader | 295, 296 | "no power outlets" is read as wanting outlets; punctuation left after removing a filter |
| Search (86): from the data check | 292, 293, 294 | Wrong "which cafe is this?" flag; same-name cafes look alike; map panel needs a link to the cafe page |
| Search (86): test | 297 | Keep two copies of one text rule in step |
| New look (85) | 267, 268, 276, 277, 278 | Enlarged text, tap size, heavy text, pale lines |
| Mood board (85) | 243 | Say the photo is a drawing; American spelling |
| Data viewer (24), tests and setup | 113, 114, 124, 127, 151, 152, 153 | Test cleanup, sample-data script, faster checks |
| Data viewer (24), errors | 125, 126, 154 | "Try again" button, clearer failures |
| Data viewer (24), choices for you | 123, 140, 141 | See below; 141 compares lists in any order |
| Cafe map (8) | 177, 178, 179, 180, 181 | Sample numbers, loud failure, cleaner quotes |
| By-source view (37) | 159 | A test that fails at random |
| Unmatched filters (39) | 167, 168 | Tidier page addresses |
| Rule names (43) | 197, 198 | Labels and mentions with no recorded rule |
| Browser tests (44) | 211 | Very large page numbers |
| "Show on map" (62) | 203 | Guard test |

Reply **"approve <ids>"** or **"reject <ids>"**. Leaving them is also fine.

- **123**, Reddit comment links in the sample data: **"123: keep the links"** or
  **"123: strip the links"**.
- **140**, two posts tied for newest date: **"140: option b"** (show the tie) or
  **"140: keep as is"**.

### 7. How the search behaves (change if you like)

No reply needed. Cafes with a confirmed mention or work-friendly mark come first. A neighborhood
is an approximate circle. "Near me", "open now" and "no laptops" do nothing yet, and the page says
so or ignores them. To change something, reply **"search: <what you want instead>"**.

### 8. Small items

- **Please add two model prices** to the cost table in `factory/nyc-cafe-web/config.json`:
  `claude-opus-5-6` and `claude-sonnet-5-6`. Both ran and were priced with the 5-5 rows. Reply
  **"add the 5-6 prices: <input>/<output> per million tokens"** for each, or
  **"use the 5-5 prices"**.
- **Automatic checks** are still not set in the config, so the factory runs them by hand. Reply
  **"set the checks as proposed"** (lint, typecheck, test).
- **Merged task branches remain on GitHub.** Delete them there if you like.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to `web/.env.local`,
  fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run `npm
  --prefix web run viewer`. You should see "live" at the bottom of the page and 4,648 cafes.

## 3. Recent changes

Merged since the previous report, newest first. Each passed review in one round, and the check on
its pull request passed before merging. "Smoke run" means starting the built app and loading its
main pages.

### 2026-12-28: hours and photo on the cafe page (task 312)

[PR #195](https://github.com/dpatl/NYC-Cafe-Finder/pull/195)

- **What changed:** the public page lists opening hours, as stored, and shows a photo with a
  "Photo: ..." credit link. With neither, the page is as before. The photo is loaded straight
  from its own site and never saved by the app.
- **Why:** idea 87, so pages with and without hours and photos both look right.
- **How it was tested:**
  - Required: hours text unchanged; unsafe photo addresses or a blank credit show nothing; a
    broken image disappears cleanly; all four combinations look right at phone and desktop widths.
  - 106 tests failed first. Lint, type check, 4,851 tests and smoke run passed.
  - Review passed; four kinds of broken image all vanished in a real browser. The browser check
    passed. One wording note was fixed: the screenshot notes now say the data is made up.
  - Only made-up hours and photos were used, because no real ones exist.
- **Effect on data:** none.
- **Known gaps:** drafts 325, 326, 327. New ideas 108 (long hours lists push the address and map
  far down) and 109 (the photo pushes the name low), not yet scored.

### 2026-12-28: rule for cafe share images (task 252)

[PR #194](https://github.com/dpatl/NYC-Cafe-Finder/pull/194)

- **What changed:** the design notes now say a cafe's own share image may be shown by link, only
  while the app runs on your computer. It is never downloaded or saved. No screen changed.
- **Why:** your answer to the question in the previous report (idea 85, the design system).
- **How it was tested:**
  - Required: your answer recorded; the rule written down; checks pass.
  - 6 new tests failed first. Lint, type check, 4,727 tests and smoke run passed.
  - Review passed; it noted the open credit question (323) and that nothing enforces "local
    only" (324).
- **Effect on data:** none.
- **Known gaps:** drafts 323, 324.

## 4. Up next

**No task is approved.** The next pass will score ideas 108 and 109, then plan the top-ranked
accepted idea that has not started. That is **106**.

| Idea | Why it matters | How it will be tested |
| --- | --- | --- |
| **106** nearby cafes with details, on a page that has none | 4,062 pages say only that there are no details; 3,748 of them have a work-friendly cafe within 1,600 m | Up to 3 work-friendly cafes within 1,600 m, nearest first, with distance and facts; none shown when there are none; your location is never asked; checked on phone and desktop |

**Accepted this pass:** idea 106, limited to 6 tasks and $15. Distance is a straight line, so it
is shown as approximate.

| Rank | Accepted idea |
| --- | --- |
| 1, 2 | 44 browser tests and 62 "Show on map" (waiting on you, section 2) |
| 3 | **106** nearby cafes with details |
| 4 | **102** suggest a spelling for near misses ("qiuet") |
| 5 | **104** "Open in Maps" or directions link |
| 6 | **88** near me and open now |
| 7, 8 | **100** tidy names shown in all capitals; **99** "no laptops", "not loud" |
| 9 to 11 | **89** owner area; **93** label suggested mentions; **28** match reviews with no cafe |

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.
The orchestrator's own tokens are not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Everything before 12-28 12:52 | about 19 h | 24,552,517 | $167.16 |
| 12-28 12:52 score ideas | about 3 min | 97,960 | $0.55 |
| 12-28 12:52 build 281, 282, 284 | about 76 min | 1,644,393 | $7.56 |
| 12-28 14:52 score ideas | about 6 min | 486,513 | $2.72 |
| 12-28 14:58 map the code and plan 87 | about 11 min | 280,575 | $1.29 |
| 12-28 15:09 build 307, 308, 309 | about 85 min | 1,400,424 | $6.66 |
| 12-28 16:52 score 103 to 105 | about 2 min | 281,616 | $1.58 |
| 12-28 16:54 build 313, 311, 310 | about 74 min | 1,221,501 | $5.57 |
| 12-28 20:22 score 106 | about 1 min | 95,033 | $0.53 |
| 12-28 20:23 build 252, 312 | about 47 min | 744,567 | $3.53 |
| **Total** | about 24 h | 30,805,099 | **$197.15** |

This report's stage is still open, so it is not counted.

- **Public cafe page, finished: $15.66** of its $30 limit, scoring included.
- **Overhaul so far: $48.65** across parts 1 to 5. Limits for the five parts total $175.
