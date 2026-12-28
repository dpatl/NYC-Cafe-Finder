# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the pass that planned the first part of your front end
overhaul and built the mood board. Numbers were read live from Supabase.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is **no public app**: nothing is
hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all), with
  a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore;
- a "Show on map" link on list rows and cafe pages.

**New:** a mood board with three looks for the new app, to choose from. It is a
design sample, not part of the app. The app itself still looks as before. **The
overhaul waits on your choice** (section 2, item 1).

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 28 | 27 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks waiting for you | 30 (4 overhaul, 26 follow-ups) | 54 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

| Data | Now | Previous report |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Cafes with a map position | 4,606 | 4,606 |
| Cafes with a website | 2,921 | 2,921 |
| Cafes with opening hours | 0 | 0 |
| Cafes with a photo | 0 (no place to store one yet) | 0 |
| Cafes marked work-friendly | 366 | 272 |
| Cafes that a post or video mentions | 531 | 531 |
| Creators / documents | 20 / 338 | 20 / 338 |
| Mentions (current) | 1,851 | 1,851 |
| Mentions linked to a cafe / not linked | 981 / 870 | 981 / 870 |
| Mentions flagged for review | 1,337 | 1,337 |
| Cafe match reviews pending | 4,868 | 4,868 |

## 2. Needs the owner

**Blocked tasks:** none.

### 1. Choose a look (task 238). The whole overhaul waits on this.

Look at the [mood board](../../web/design/mood-board/README.md). Screenshots
are on that page; no download is needed.

- **A "Morning paper"**: magazine-like, paper cream and terracotta, thin rules.
- **B "Corner coffeehouse"**: cosy, oat and roast brown, round cards.
- **C "Tiled counter"**: graphic, cream and olive green, hard shadows.

The planner recommends **B**: no cafe has a photo yet, so colour, type and soft
cards have to carry the warmth. It made that recommendation before the board
was drawn, so judge by the pictures.

Reply **"238: A"**, **"238: B"**, **"238: C"**, or a mix such as **"238: B with
the colours of A"**.

The board has **no real photos**: the free photo sources refused downloads, so
the photo block is a drawing. Tasks 239, 240 and 241 depend on your answer.

### 2. Browser tests (opportunity 44): close or re-plan?

It is still marked in progress but has no open tasks to finish it. You rejected
its tasks, saying browser tests come with the new pages. Its finish lines are
unmet: there is no browser test suite. (One small follow-up, 211, is in item 4.)

Reply **"close 44"** or **"re-plan 44"**.

### 3. "Show on map" (opportunity 62): close or re-plan?

The links are built. Three of four finish lines are met. The unmet one: opening
the map for one cafe should show its pin, not hide it in a group of dots. The
task for it (188) was rejected as overtaken by the overhaul.

Reply **"close 62"** or **"re-plan 62"**.

### 4. Old follow-ups to sort (26 drafts)

These are small fixes noticed during reviews. None blocks the overhaul.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| Data viewer (24), tests and setup | 113, 114, 124, 127, 151, 152, 153 | Test cleanup, sample-data script, faster checks |
| Data viewer (24), errors | 125, 126, 154 | "Try again" button, clearer failures |
| Data viewer (24), choices for you | 123, 140, 141 | See below; 141 compares lists in any order |
| Cafe map (8) | 177, 178, 179, 180, 181 | Sample numbers, loud failure, cleaner quotes |
| By-source view (37) | 159 | A test that fails at random |
| Unmatched filters (39) | 167, 168 | Tidier page addresses |
| Rule names (43) | 197, 198 | Labels and mentions with no recorded rule |
| Browser tests (44) | 211 | Very large page numbers |
| "Show on map" (62) | 203 | Guard test; needs the new page addresses |
| Mood board (85) | 243 | Say on the page that the photo is a drawing; American spelling |

Reply **"approve <ids>"** or **"reject <ids>"**. Leaving them is also fine.

- **123**, Reddit comment links in the sample data: **"123: keep the links"** or
  **"123: strip the links"**.
- **140**, two posts tied for newest date: **"140: option b"** (show the tie) or
  **"140: keep as is"**.

### 5. For your information and small items

- **Proposed idea 92, a private preview link** so you can open design pages on
  your phone. It gets scored next pass. Reply **"reject 92"** only if you do not
  want it.
- **Model prices are missing.** Today's build ran on `claude-opus-5-6` and
  `claude-sonnet-5-6`, which have no price in
  `factory/nyc-cafe-web/config.json`. Costs used the 5-5 prices. Add the 5-6
  prices under `cost` if you want exact figures.
- **Two old branches remain on GitHub** (`factory/task-237-mood-board` and
  `factory/codebase-map-nyc-cafe-web-2026-12-28`). The session is not allowed
  to delete them. Delete them there if you like.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to
  `web/.env.local`, fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set
  `CAFE_DATA_SOURCE=supabase`, run `npm --prefix web run viewer`. You should
  see "live" and 4,648 cafes.
- **Automatic checks** are still not set in the config, so the factory runs them
  by hand. Reply **"set the checks as proposed"** (lint, typecheck, test).

## 3. Recent changes

### 2026-12-28: mood board with three looks (task 237)

[PR #159](https://github.com/dpatl/NYC-Cafe-Finder/pull/159)

- **What changed:** a mood board with three directions, each shown at phone and
  desktop width, with fonts and four design references. The cafes shown are
  made-up samples. The app's code did not change.
- **Why:** opportunity 85 (warm design system) requires your approval of a look
  before anything is built on it.
- **How it was tested:**
  - Required: three complete looks, readable colour contrast, nothing loaded
    from other websites, licences for fonts, screenshots that match, no sideways
    scrolling, under 3 MB (it is 2.3 MB).
  - 51 new tests were written first. Lint, type check and all tests passed
    (2,862 tests; 9 of 9 start-up checks).
  - Review passed on the first round, with one small note (fixed) and one
    follow-up. The reviewer broke the board five ways on purpose and each
    matching test failed.
  - A real browser at phone and desktop widths: no sideways scroll, fonts
    loaded, nothing failed to load. It passed. Its two wording notes were fixed
    before merging.
- **Effect on data:** none.
- **Known gaps:** no real photos; task 243; idea 92.

### 2026-12-28: plan and project map

- Opportunity 85 was split into tasks 237 to 241. The factory approved 237 on
  its own, as it needed no decision.
- The factory's map of the front end code was refreshed
  ([PR #157](https://github.com/dpatl/NYC-Cafe-Finder/pull/157)).

### 2026-12-28: your decisions were recorded

- Drafts 207, 209 and 210 (browser tests of the old viewer) rejected.
- 26 old follow-up drafts that the overhaul makes pointless were rejected.
- Search filters by place and ranks by the other words, saying what is not
  confirmed (for example "no info on noise").
- The public cafe page is `/cafes/<id>`; your owner page moves to
  `/admin/cafes/<id>`.
- Holiday rules in opening hours are ignored for now.

## 4. Up next

Nothing is approved yet. After you answer task 238, the next pass builds it,
then 239 and 240, then 241. After that it plans idea 86, the search-first home.

| Task | What and why | Tested by |
| --- | --- | --- |
| 238 | Colours, fonts and design notes in your chosen look; everything else builds on them | Your choice is recorded; text is readable against its background; fonts are stored in the project; real browser check at both widths |
| 239 | Restyle buttons, cards, inputs and tables | All button and label types still work; keyboard focus still visible; old tests pass unchanged |
| 240 | New header, footer, page frame and "not found" page, fitting phones | One row of links on a phone, easy to tap; current section marked; no sideways scroll |
| 241 | Bring every existing page into the new look | Every page at both widths, with search, filters and map panel still working |

Then, from your overhaul brief (already scored and accepted):

- **86** search-first home: your example search gives removable word filters and
  ranked results.
- **87** public cafe page: verdict only, no quotes or conflicts.
- **88** near me and open now: your location is never stored or sent. "Open
  now" has no hours to work with yet.
- **89** owner pages under `/admin`, old links redirect.

Idea 28 (match reviews with no suggested cafe) is also accepted and not planned.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features.
**They are not a bill**: the factory runs on a subscription, and the figure
ignores caching discounts, so it reads high. The orchestrator's own tokens are
not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 12-08 to 12-28 01:55, everything up to the last report | about 15 h | 18,561,933 | $140.29 |
| 12-28 02:00 last report | about 2 min | 115,236 | $0.32 |
| 12-28 04:22 idle pass | none | 0 | $0 |
| 12-28 04:38 code map and plan | about 7 min | 263,546 | $1.12 |
| 12-28 04:45 build, review, check and merge 237 | about 28 min | 595,134 | $2.60 |
| **Total** | about 16 h | 19,535,849 | **$144.34** |

This report is not yet counted.

- **Overhaul so far: $5.90** ($3.86 for part 85, of its $35 cap; $2.04 to score
  86 to 89). Caps for the five parts total $175.
- **Earlier features:** data viewer $66.80, cafe map $16.89, unmatched filters
  $7.03, rule names $5.97, by-source view $5.79, "Show on map" $4.63 of $15,
  browser tests $2.79 of $40.
