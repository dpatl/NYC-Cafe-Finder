# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the pass that scored new ideas, planned the public cafe
page and built its first three tasks. Numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, on your own computer only.** The home page
(`/`) is the search. Run `npm --prefix web run viewer`. There is **no public
app**: nothing is hosted.

Type "quiet cafe with outlets in Williamsburg" and you get three removable
filters and a ranked list. See the
[phone](../../web/design/home/screenshots/search-390.png) and
[desktop](../../web/design/home/screenshots/search-1440.png) screenshots. You
also have the cafe map (`/map`), the cafe list, a page per cafe, Conflicts and
Explore.

**The public cafe page is not there yet.** Opening a search result still shows
your own evidence page, with quotes. That page now lives at `/admin/cafes/<id>`,
and `/cafes/<id>` forwards to it for the time being. The verdict logic and the
small map for the public page are built but not yet on any page.

**Not ready for the public:** the home page still shows the owner links and the
"read-only viewer" footer. **Not built yet:** the public cafe page, "near me"
and "open now", and the rest of the owner area under `/admin`.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 41 | 38 |
| Tasks approved and waiting | 4 | 0 |
| Draft tasks waiting for you | 54 | 51 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`). Unchanged since the
previous report:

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

**Nothing new from this pass.** The items below are from before and are still
open. **Blocked tasks:** none.

### 1. Desktop header (draft task 266)

On a wide screen the header is one row: name on the left, links on the right.
The mood board you chose showed a large centred name with the links beneath.
Phones already match the board. Compare
[as built](../../web/design/shell/screenshots/cafes-1440.png) with
[the board](../../web/design/mood-board/screenshots/a-1440.png).

Reply **"266: one row"** (keep as built) or **"266: centred"** (follow the
board, taller header).

### 2. Cafe photos (draft task 252)

May the site show a cafe's own website share image (the preview picture a link
shows) by linking to it, without storing it? Such images are normally not free
to reuse. This is needed before any photo is built.

Reply **"252: link share images"** or **"252: free and own photos only"**.

### 3. One badge or two on a result card? (draft task 302)

A work-friendly cafe with no laptop report shows two green badges, "Work
friendly" and "Laptop friendly", for one fact. The two could also disagree (2 of
366 work-friendly cafes have a "no" or "limited" laptop reading; not checked
whether confirmed).

Reply **"302: keep Work friendly"** or **"302: keep Laptop friendly"** for the
repeat, and add **"report wins"** or **"mark wins"** for a disagreement.

### 4. Browser tests (opportunity 44): close or re-plan?

It has no open tasks and its finish lines are not met: there is no browser test
suite. You rejected its tasks, saying browser tests come with the new pages.
(One small follow-up, 211, is in item 6.)

Reply **"close 44"** or **"re-plan 44"**.

### 5. "Show on map" (opportunity 62): close or re-plan?

The links are built. Three of four finish lines are met. The unmet one: opening
the map for one cafe should show its pin, not hide it in a group of dots. That
line relies on task 188, which you rejected as covered by the overhaul. Only
one guard-test draft (203) is left.

Reply **"close 62"** or **"re-plan 62"**.

### 6. Draft follow-ups to sort (51 more drafts)

Small items noticed during reviews and browser checks. None blocks the overhaul.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| Public cafe page (87), new: map | 314, 315 | No message when the map cannot load; credit line covers a quarter of the map on phones |
| Public cafe page (87), new: test | 316 | A test that fails at random and can fail any task's checks |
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

No reply needed. Cafes with a confirmed mention or work-friendly mark come first.
A neighborhood is an approximate circle. "Near me", "open now" and "no laptops"
do nothing yet, and the page says so or ignores them. To change something, reply
**"search: <what you want instead>"**.

### 8. Small items

- **Model prices are missing.** Some agents report running on
  `claude-opus-5-6` and `claude-sonnet-5-6`. The config has no price for them,
  so their work is priced as 5-5. Reply **"add the 5-6 prices"** if you want
  them added.
- **Automatic checks** are still not set in the config, so the factory runs them
  by hand. Reply **"set the checks as proposed"** (lint, typecheck, test).
- **Merged task branches remain on GitHub.** Delete them there if you like.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to
  `web/.env.local`, fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set
  `CAFE_DATA_SOURCE=supabase`, run `npm --prefix web run viewer`. You should
  see "live" at the bottom of the page and 4,648 cafes.

## 3. Recent changes

Newest first. All three serve opportunity 87, the public cafe page: a verdict
with no quotes or conflicts, so a visitor can decide quickly. Each passed review
in one round, and the check on its pull request passed before merging. "Smoke
run" means starting the built app and loading its main pages.

### 2026-12-28: small one-cafe map (task 309)

[PR #188](https://github.com/dpatl/NYC-Cafe-Finder/pull/188)

- **What changed:** a small map showing one cafe. It is not on a page yet.
- **Why:** the public page needs "where is it" that works on a phone.
- **How it was tested:**
  - Required: centred on the cafe; scrolling the page does not move the map; a
    tap goes nowhere; `/map` behaves as before; your location is never asked for.
  - 53 new tests failed first. Lint, type check, 4,535 tests and smoke run
    passed.
  - Review passed; six deliberate breakages were all caught. Browser check
    passed from 320px to 1440px wide with real map tiles.
- **Effect on data:** none.
- **Known gaps:** drafts 314, 315, 316; idea 105.

### 2026-12-28: what the public page will say (task 308)

[PR #187](https://github.com/dpatl/NYC-Cafe-Finder/pull/187)

- **What changed:** logic that gives one verdict per subject (working, Wi-Fi,
  outlets, noise, seating), lists what is unknown, and makes a safe website
  link. Nothing looks different yet.
- **Why:** the page and the search cards must never disagree.
- **How it was tested:**
  - Required: set verdicts for sample cafes; unknown is never shown as "no"; no
    quote or source name gets through; unsafe web addresses give no link.
  - 215 tests failed first. Lint, type check, 4,481 tests and smoke run passed.
  - Review passed. All 2,921 live websites were run through it; only one invalid
    value gives no link. No screen to check.
- **Effect on data:** none (live data was only read).
- **Known gaps:** review found a safety hole. An address with extra slashes can
  hide a user name or port. No live website has that shape. Fix is task 313,
  approved as a defect.

### 2026-12-28: your evidence page moved (task 307)

[PR #186](https://github.com/dpatl/NYC-Cafe-Finder/pull/186)

- **What changed:** your cafe page moved to `/admin/cafes/<id>`. The old address
  forwards there for now. Your cafe links point at the new address.
- **Why:** you decided the public page takes `/cafes/<id>`.
- **How it was tested:**
  - Required: same content at the new address; bad ids give "not found"; the
    forward is temporary; no existing test loosened.
  - 401 tests failed first. Lint, type check, tests and smoke run passed.
  - Review passed (one wrapping note in the guide, left for later). Browser
    check: the page is pixel-identical to before at both widths.
- **Effect on data:** none.
- **Known gaps:** idea 103 (a link to your evidence from the public page).

## 4. Up next

Four tasks of the public cafe page are approved. 313 and 310 can start now.

| Order | Task | Why it matters | How it will be tested |
| --- | --- | --- | --- |
| 1 | **313** close the website link hole | Safety defect | The three bad addresses give no link; good ones are unchanged |
| 2 | **311** the public page at `/cafes/<id>` (after 313) | Every search result gets a real public page | No quotes, conflicts or owner links in the page; sparse cafes look right; browser check at 390px and 1440px |
| 3 | **310** carry opening hours and photos | Lets the app use them once the pipeline has them | Sample data file unchanged; private columns still never reach the public side |
| 4 | **312** show hours and photo (after 311 and 310) | The other half of the page | Test rows only; a broken image disappears cleanly |

**Expect mostly sparse pages.** Of 4,500 eligible cafes, the scoring found 436
with any verdict. About 4,060 pages will be mostly name, address, map and
perhaps a website. No real cafe has hours or a photo yet.

**Scored this pass:** ideas 99, 100 and 102 accepted. 101 (suggest nearby places)
rejected, because no neighborhood is empty on live data. Three ideas were
re-scored to break ties.

| Rank | Accepted idea |
| --- | --- |
| 1, 2 | 44 browser tests and 62 "Show on map" (waiting on you, section 2) |
| 3 | **87** public cafe page (being built) |
| 4 | **102** suggest a spelling for near misses ("qiuet") |
| 5 | **88** near me and open now |
| 6, 7 | **100** tidy names shown in all capitals; **99** "no laptops", "not loud" |
| 8 to 10 | **89** owner area; **93** label suggested mentions; **28** match reviews with no cafe |

New and not yet scored: 103 (owner link to evidence), 104 ("Open in Maps"
link), 105 (re-centre button on the small map).

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features.
**They are not a bill**: the factory runs on a subscription, and the figure
ignores caching discounts, so it reads high. The orchestrator's own tokens are
not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Everything before 12-28 12:52 | about 19 h | 24,552,516 | $167.16 |
| 12-28 12:52 score ideas | about 3 min | 97,960 | $0.55 |
| 12-28 12:52 build 281, 282, 284 | about 76 min | 1,644,393 | $7.56 |
| 12-28 14:52 score ideas | about 6 min | 486,513 | $2.72 |
| 12-28 14:58 map the code and plan 87 | about 11 min | 280,575 | $1.29 |
| 12-28 15:09 build 307, 308, 309 | about 80 min so far | 1,283,694 | $6.33 |
| **Total** | about 22 h | 28,345,651 | **$185.62** |

This report's stage is still open, so it is not counted.

- **Public cafe page so far: $7.84** of its $30 limit, scoring included.
- **Overhaul so far: $39.87** across parts 1 to 5. Limits for the five parts
  total $175.
