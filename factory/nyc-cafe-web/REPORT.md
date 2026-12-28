# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the pass that scored three ideas and built three more tasks, including
the public cafe page. Numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words and open a public page for each cafe, on your own computer only.**
Run `npm --prefix web run viewer`. There is **no public app**: nothing is hosted.

- The home page (`/`) is the search. "Quiet cafe with outlets in Williamsburg" gives three
  removable filters and a ranked list.
- **New:** a result opens `/cafes/<id>`, with the name, the place, what is known about working
  there, the website and a small map. No quotes, sources or conflicts. See a page with several
  facts on a [phone](../../web/design/cafe/screenshots/cafe-417-390.png) and on a
  [desktop](../../web/design/cafe/screenshots/cafe-417-1440.png), and one with
  [no facts](../../web/design/cafe/screenshots/cafe-2210-390.png).
- Your evidence page is at `/admin/cafes/<id>`. You also have the cafe map (`/map`), the cafe
  list, Conflicts and Explore.

**Most pages will be sparse.** The scoring found some working-here verdict for only 436 of 4,500
eligible cafes. The other 4,060 or so show mainly name, address, map and perhaps a website.

**Not ready for the public:** the home page and the cafe page still show your links (Cafes,
Conflicts, Explore, Map) and the "read-only viewer" footer. **Not built yet:** hours and photos on
the page, "near me", "open now", and the rest of the owner area under `/admin`.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 44 | 41 |
| Tasks approved and waiting | 1 | 4 |
| Draft tasks waiting for you | 58 | 54 |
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

**Blocked tasks:** none. Items 1 to 5 are from before and still open. New this pass: four
follow-up drafts (317 to 320) and the price request in item 8.

### 1. Desktop header (draft task 266)

On a wide screen the header is one row: name on the left, links on the right. The mood board you
chose showed a large centred name with the links beneath. Phones already match the board. Compare
[as built](../../web/design/shell/screenshots/cafes-1440.png) with
[the board](../../web/design/mood-board/screenshots/a-1440.png).

Reply **"266: one row"** (keep as built) or **"266: centred"** (follow the board, taller header).

### 2. Cafe photos (draft task 252)

May the site show a cafe's own website share image (the preview picture a link shows) by linking
to it, without storing it? Such images are normally not free to reuse. This is needed before any
photo is built.

Reply **"252: link share images"** or **"252: free and own photos only"**.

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

### 6. Draft follow-ups to sort (55 more drafts)

Small items noticed during reviews and browser checks. None blocks the overhaul.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| Public cafe page (87), new: wording | 318, 319 | "No info yet on working here" reads as a contradiction under shown facts; address shown twice when there is no borough (5 live cafes) |
| Public cafe page (87), new: back link | 320 | "Back to the search" opens an empty search (the browser's Back keeps it) |
| Public cafe page (87), new: website link | 317 | A valid accented web address could now and then get no link (none stored today) |
| Public cafe page (87): map | 314, 315 | No message when the map cannot load; credit line covers a quarter of the map on phones |
| Public cafe page (87): test | 316 | A test that fails at random and can fail any task's checks |
| Search (86), new: results | 298, 299, 300 | A word like "cozy" can cut the list to 2 cafes; "St" and "Street" do not match each other; names with no Latin letters cannot be found |
| Search (86), new: cards | 301, 303 | Cafe names do not look like links; "no info" items run together |
| Search (86), new: home page | 304, 305, 306 | Search box can disagree with results after Back; technical error text; keyboard focus after paging |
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

Merged since the previous report, newest first. All three serve opportunity 87, the public cafe
page: a verdict with no quotes or conflicts, so a visitor can decide quickly. Each passed review
in one round, and the check on its pull request passed before merging. "Smoke run" means starting
the built app and loading its main pages.

### 2026-12-28: room for hours and photos (task 310)

[PR #192](https://github.com/dpatl/NYC-Cafe-Finder/pull/192)

- **What changed:** the app can now carry a cafe's opening hours and photo. Nothing looks
  different yet.
- **Why:** task 312 will show them once the pipeline project collects them.
- **How it was tested:**
  - Required: sample data file unchanged; hours text passes through as written; extra fields on a
    photo are dropped; private columns stay private.
  - 45 tests failed first. Lint, type check, 4,720 tests and smoke run passed.
  - Review passed; six deliberate breakages were all caught. No screen to check.
- **Effect on data:** none. Hours are empty on all 4,648 cafes.
- **Known gaps:** photo addresses are not yet checked for safety; task 312 must do that before
  showing one.

### 2026-12-28: the public cafe page (task 311)

[PR #191](https://github.com/dpatl/NYC-Cafe-Finder/pull/191)

- **What changed:** `/cafes/<id>` is now the public page. It replaces the temporary forward to
  your evidence page.
- **Why:** every search result needed a page a visitor can read.
- **How it was tested:**
  - Required: right verdicts for sample cafes; sparse pages look finished; excluded or unknown
    cafes give "not found"; no quote, source or `/admin` link in the page body or its hidden data;
    your evidence page still works.
  - 65 tests failed first. Lint, type check, 4,674 tests and smoke run passed.
  - Review passed; a separate probe of all 47 sample cafes found no quote or creator. One wording
    note in the guide was fixed.
  - Browser check passed at phone and desktop widths, including 40 clicks from search results.
- **Effect on data:** none.
- **Known gaps:** drafts 318, 319, 320. The header links noted in section 1 still show on the
  page.

### 2026-12-28: website link safety hole closed (task 313)

[PR #190](https://github.com/dpatl/NYC-Cafe-Finder/pull/190)

- **What changed:** a web address with extra slashes can no longer hide a user name, password or
  port in the website link.
- **Why:** a defect in task 308, found by its reviewer.
- **How it was tested:**
  - Required: the three bad addresses give no link; all good ones are unchanged.
  - 70 new tests failed first. Lint, type check, 4,629 tests and smoke run passed.
  - Review passed; 3 million made-up addresses produced no unsafe link.
- **Effect on data:** none. No stored website has this shape.
- **Known gaps:** draft 317.

## 4. Up next

One task is approved, and both tasks it waited for are merged.

| Task | Why it matters | How it will be tested |
| --- | --- | --- |
| **312** show hours and photo on the cafe page | The other half of the page; finishes its "with and without photo and hours" line | Made-up rows only; hours shown as stored; unsafe photo addresses show nothing; a broken image disappears cleanly; a cafe with neither shows no empty heading |

No real cafe has hours or a photo yet, so live pages will look the same after it.

**Scored this pass:** idea 104 ("Open in Maps" link) accepted. 103 (your link to evidence from the
public page) rejected: typing `/admin` does the same. 105 (re-centre button on the small map)
rejected: a small convenience.

| Rank | Accepted idea |
| --- | --- |
| 1, 2 | 44 browser tests and 62 "Show on map" (waiting on you, section 2) |
| 3 | **87** public cafe page (being built) |
| 4 | **102** suggest a spelling for near misses ("qiuet") |
| 5 | **104** "Open in Maps" or directions link |
| 6 | **88** near me and open now |
| 7, 8 | **100** tidy names shown in all capitals; **99** "no laptops", "not loud" |
| 9 to 11 | **89** owner area; **93** label suggested mentions; **28** match reviews with no cafe |

New and not yet scored: **106**, suggest nearby cafes that have details when this one has none.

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
| 12-28 16:54 build 313, 311, 310 | about 67 min so far | 1,106,827 | $5.25 |
| **Total** | about 23 h | 29,850,825 | **$192.78** |

This report's stage is still open, so it is not counted.

- **Public cafe page so far: $13.09** of its $30 limit, scoring included.
- **Overhaul so far: $45.13** across parts 1 to 5. Limits for the five parts total $175.
