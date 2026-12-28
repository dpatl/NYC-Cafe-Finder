# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the pass that finished part 1 of the overhaul (the new
look), and the scoring run just before it. Numbers were read live from Supabase.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is **no public app**: nothing is
hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all), with
  a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore;
- a "Show on map" link on list rows and cafe pages.

**New:** every page now has the "Morning paper" look you chose (paper cream and
terracotta, serif headlines, thin rules). **Part 1 of the overhaul is done.**
See the [page screenshots](../../web/design/pages/README.md).

**Not built yet:** the search-first home, the public cafe page, "near me" and
"open now", and the owner area under `/admin`.

**On a phone the owner pages load but are hard to use in places:**

- the cafe list table is more than twice as wide as the screen, with nothing to
  say it scrolls sideways;
- the Explore chart bars are thin slivers, and its table hides the quote column;
- on the map, the cafe panel opens below the bottom of the screen.

These are noted on the parts that redesign those pages (86, 87, 89).

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 32 | 31 |
| Tasks approved and waiting | 0 | 1 |
| Draft tasks waiting for you | 33 | 30 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`). Unchanged since the
previous report:

| Data | Now |
| --- | --- |
| Cafes | 4,648 |
| Cafes with a map position | 4,606 |
| Cafes with a website | 2,921 |
| Cafes with opening hours | 0 |
| Cafes with a photo | 0 (no place to store one yet) |
| Cafes marked work-friendly | 366 |
| Cafes that a post or video mentions | 541 |
| Creators / documents | 20 / 338 |
| Mentions (current) | 1,851 |
| Mentions linked to a cafe / not linked | 1,016 / 835 |
| Linked mentions that are only suggestions | 493 |
| Mentions flagged for review | 1,328 |
| Cafe match reviews pending | 4,868 |

## 2. Needs the owner

**Blocked tasks:** none. **Nothing approved is waiting to be built.** The next
step is planning part 2 (section 4).

### 1. Desktop header (draft task 266)

On a wide screen the header is one row: name on the left, links on the right.
The mood board you chose showed a large centred name with the links beneath.
Phones already match the board. Compare
[as built](../../web/design/shell/screenshots/cafes-1440.png) with
[the board](../../web/design/mood-board/screenshots/a-1440.png).

Reply **"266: one row"** (keep as built, more room for content) or
**"266: centred"** (follow the board, taller header).

### 2. Cafe photos (draft task 252)

May the site show a cafe's own website share image (the preview picture a link
shows) by linking to it, without storing it? Such images are normally not
free to reuse. The other choice is free-licensed photos and your own only.
This is needed before any photo is built (parts 86 and 87).

Reply **"252: link share images"** or **"252: free and own photos only"**.

### 3. Browser tests (opportunity 44): close or re-plan?

It is still marked in progress, has no open tasks and its finish lines are not
met: there is no browser test suite. You rejected its tasks, saying browser
tests come with the new pages. (One small follow-up, 211, is in item 5.)

Reply **"close 44"** or **"re-plan 44"**.

### 4. "Show on map" (opportunity 62): close or re-plan?

The links are built. Three of four finish lines are met. The unmet one: opening
the map for one cafe should show its pin, not hide it in a group of dots. The
task for it (188) was rejected as overtaken by the overhaul.

Reply **"close 62"** or **"re-plan 62"**.

### 5. Draft follow-ups to sort (31 more drafts)

Small fixes noticed during reviews. None blocks the overhaul.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| New look (85), new | 276 | Make links and tabs big enough to tap on a phone |
| New look (85), new | 277 | Some text is still set heavier than the design says |
| New look (85), new | 278 | A few pale decorative lines are barely visible |
| New look (85) | 267, 268 | Header links cut off with enlarged text; blank unknown-cafe page with scripts off |
| Mood board (85) | 243 | Say the photo is a drawing; American spelling |
| Data viewer (24), tests and setup | 113, 114, 124, 127, 151, 152, 153 | Test cleanup, sample-data script, faster checks |
| Data viewer (24), errors | 125, 126, 154 | "Try again" button, clearer failures |
| Data viewer (24), choices for you | 123, 140, 141 | See below; 141 compares lists in any order |
| Cafe map (8) | 177, 178, 179, 180, 181 | Sample numbers, loud failure, cleaner quotes |
| By-source view (37) | 159 | A test that fails at random |
| Unmatched filters (39) | 167, 168 | Tidier page addresses |
| Rule names (43) | 197, 198 | Labels and mentions with no recorded rule |
| Browser tests (44) | 211 | Very large page numbers |
| "Show on map" (62) | 203 | Guard test; needs the new page addresses |

Reply **"approve <ids>"** or **"reject <ids>"**. Leaving them is also fine.

- **123**, Reddit comment links in the sample data: **"123: keep the links"** or
  **"123: strip the links"**.
- **140**, two posts tied for newest date: **"140: option b"** (show the tie) or
  **"140: keep as is"**.
- **276** may be covered if the cafe list is rebuilt as cards in part 86 or 89.

### 6. Small items

- **Automatic checks** are still not set in the config, so the factory runs them
  by hand. Reply **"set the checks as proposed"** (lint, typecheck, test).
- **Model prices are missing** for `claude-opus-5-6` and `claude-sonnet-5-6` in
  `factory/nyc-cafe-web/config.json`. Costs used the 5-5 prices. Add them under
  `cost` if you want exact figures.
- **Merged task branches remain on GitHub.** The session is not allowed to
  delete them. Delete them there if you like.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to
  `web/.env.local`, fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set
  `CAFE_DATA_SOURCE=supabase`, run `npm --prefix web run viewer`. You should
  see "live" at the bottom of the page and 4,648 cafes.

## 3. Recent changes

"Smoke run" below means starting the built app and loading nine pages.

### 2026-12-28: older pages in the new look (task 241)

[PR #174](https://github.com/dpatl/NYC-Cafe-Finder/pull/174)

- **What changed:** the heavy boxes and extra-bold headings are gone from the
  older pages. The Explore chart has stronger outlines. On phones, the "No cafes
  match" message and map distances no longer break or run off.
- **Why:** opportunity 85 asks that existing pages work inside the new shell.
  This was not a redesign; wording and behaviour stay the same.
- **How it was tested:**
  - Required: no leftover old styling; old page tests still pass; each page at
    phone (390 px) and desktop (1440 px) width with no sideways page scroll and
    no errors; search, tabs, filters and map panel still work; chart bars
    readable without colour; screenshots.
  - 8 new tests failed first. At merge, 3,146 tests, lint, type check and the
    smoke run passed (9 of 9).
  - Review passed on the first round, with two comment notes, fixed.
  - Real browser: all 8 pages passed at both widths.
  - Two tests for a removed old style were dropped or narrowed, and one small
    wrapper was added around the "No cafes match" text. Both are stated in the
    pull request.
- **Effect on data:** none.
- **Known gaps:** drafts 276, 277, 278. The phone problems in section 1 are
  noted on parts 86, 87 and 89. The factory's code map still describes the old
  style and will be refreshed at its next update.

### 2026-12-28: part 1 of the overhaul closed (opportunity 85)

All four finish lines hold: you approved a mood board (direction A); the design
notes and colour settings describe it (task 238); the header and footer work on
phone and desktop (task 240); the existing pages work inside them (task 241).

### 2026-12-28: scoring of one idea

- **94, keep test builds from overwriting a running app: rejected.** The fault
  is real, but it happened once and no user sees it. It can be reopened if it
  happens again.

Earlier the same day: the design tokens, restyled building blocks and new header
and footer (tasks 238 to 240,
[#166](https://github.com/dpatl/NYC-Cafe-Finder/pull/166),
[#167](https://github.com/dpatl/NYC-Cafe-Finder/pull/167),
[#168](https://github.com/dpatl/NYC-Cafe-Finder/pull/168)) were reported in the
previous report.

## 4. Up next

No task is approved yet. The next step is to plan **part 2, the search-first
home (opportunity 86)**, the top-ranked accepted idea.

- **Why:** it answers "where should I go?". Today the home page only sends you
  to the cafe table.
- **Finish line:** typing "quiet cafe with outlets in Williamsburg" gives
  removable word filters and ranked results; cafes with evidence and
  work-friendly cafes come first; the word reader is tested; it works on phone
  and desktop in a real browser.
- **Your earlier decision:** search filters by place and ranks by the other
  words, and says what is unconfirmed. This matters because at scoring time no
  Williamsburg cafe was marked quiet.
- **Limits:** up to 15 tasks and $40.

Then, already scored and accepted:

- **87** public cafe page at `/cafes/<id>`: verdict only, no quotes or conflicts.
- **88** near me and open now: your location is never stored or sent. "Open
  now" has no hours to work with yet.
- **89** owner pages under `/admin`, old links redirect.
- **93** label mentions that are only suggestions.
- **28** show match reviews that have no suggested cafe.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features.
**They are not a bill**: the factory runs on a subscription, and the figure
ignores caching discounts, so it reads high. The orchestrator's own tokens are
not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Everything in the previous report's table | about 17 h | 21,488,238 | $153.64 |
| 12-28 09:07 previous report | about 6 min | 122,888 | $0.34 |
| 12-28 09:52 score idea 94 | about 3 min | 107,867 | $0.60 |
| 12-28 09:52 build and merge 241 | about 25 min | 529,298 | $2.46 |
| **Total** | about 18 h | 22,248,291 | **$157.04** |

This report is not yet counted.

- **Part 1 cost $14.19** of its $35 cap. With scoring parts 86 to 89 ($2.04),
  the overhaul so far is **$16.23**. Caps for the five parts total $175.
- **Earlier features:** data viewer $66.80, cafe map $16.89, unmatched filters
  $7.03, rule names $5.97, by-source view $5.79, "Show on map" $4.63 of $15,
  browser tests $2.79 of $40.
