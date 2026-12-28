# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the planning of part 2 of the overhaul (the search
home) and the first build run for it. Numbers were read live from Supabase.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is **no public app**: nothing is
hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all), with
  a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore;
- a "Show on map" link on list rows and cafe pages.

**You cannot search in plain words yet.** Half of the search home (part 2) is
built: 3 of its 6 tasks. It can now recognise a place name and read a typed
search, but no page uses this yet. The home page still sends you to the cafe
table.

**New in the viewer:** the sample data has four more Williamsburg cafes (43
became 47).

**Not built yet:** the search-first home page, the public cafe page, "near me"
and "open now", and the owner area under `/admin`.

**On a phone the owner pages load but are hard to use in places:**

- the cafe list table is more than twice as wide as the screen, with nothing to
  say it scrolls sideways;
- the Explore chart bars are thin slivers, and its table hides the quote column;
- on the map, the cafe panel opens below the bottom of the screen.

These are noted on the later parts that redesign those pages.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 35 | 32 |
| Tasks approved and waiting | 3 | 0 |
| Draft tasks waiting for you | 42 | 33 |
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

**Blocked tasks:** none. **Nothing below stops the next build** (section 4).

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

### 3. Browser tests (opportunity 44): close or re-plan?

It has no open tasks and its finish lines are not met: there is no browser test
suite. You rejected its tasks, saying browser tests come with the new pages.
(One small follow-up, 211, is in item 5.)

Reply **"close 44"** or **"re-plan 44"**.

### 4. "Show on map" (opportunity 62): close or re-plan?

The links are built. Three of four finish lines are met. The unmet one: opening
the map for one cafe should show its pin, not hide it in a group of dots. This
run's browser check saw it again (with all cafes switched on).

Reply **"close 62"** or **"re-plan 62"**.

### 5. Draft follow-ups to sort (40 more drafts)

Small items noticed during reviews. None blocks the overhaul.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| Search home (86), new: places | 285, 286, 287 | A place typed before "Bay Ridge" is lost; "Williamsburg's" and "parkslope" are not understood |
| Search home (86), new: word reader | 295, 296 | "no power outlets" is read as wanting outlets; punctuation left behind after removing a filter |
| Search home (86), new: found by the data check | 292, 293, 294 | Wrong "which cafe is this?" doubt flag; same-name cafes look alike; map panel needs a link to the cafe page |
| Search home (86), new: test | 297 | Keep two copies of one text rule in step |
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
| "Show on map" (62) | 203 | Guard test; needs the new page addresses |

Reply **"approve <ids>"** or **"reject <ids>"**. Leaving them is also fine.

- **123**, Reddit comment links in the sample data: **"123: keep the links"** or
  **"123: strip the links"**.
- **140**, two posts tied for newest date: **"140: option b"** (show the tie) or
  **"140: keep as is"**.

### 6. How the search will behave (decided in planning, change if you like)

No reply needed. These are written into tasks 279 to 284.

- **"Evidence first"** means: cafes with a confirmed mention or a work-friendly
  mark come first (621 cafes), then cafes with only unconfirmed mentions (172),
  then the rest. An unconfirmed mention never counts as proof of anything.
- **A neighborhood is an approximate circle** on the map, not an exact border.
  ZIP codes are not understood. "Chinatown" means the Manhattan one.
- **"Near me" and "open now"** will appear as filters that change nothing yet,
  with a line saying so. Part 4 makes them work.
- **"no laptops" or "not quiet"** will be ignored, with a line saying so.

To change one, reply **"search: <what you want instead>"**.

### 7. Small items

- **Automatic checks** are still not set in the config, so the factory runs them
  by hand. Reply **"set the checks as proposed"** (lint, typecheck, test).
- **Merged task branches remain on GitHub.** The session is not allowed to
  delete them. Delete them there if you like.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to
  `web/.env.local`, fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set
  `CAFE_DATA_SOURCE=supabase`, run `npm --prefix web run viewer`. You should
  see "live" at the bottom of the page and 4,648 cafes.

## 3. Recent changes

Newest first. All three serve opportunity 86, the search-first home, which
answers "where should I go?". "Smoke run" means starting the built app and
loading nine pages.

### 2026-12-28: reading a typed search (task 280)

[PR #179](https://github.com/dpatl/NYC-Cafe-Finder/pull/179)

- **What changed:** code that turns "quiet cafe with outlets in Williamsburg"
  into three removable filters: Quiet, Outlets, Williamsburg. It uses word
  lists, not AI. No page uses it yet.
- **Why:** the finish line asks for a filter for each word, with tests for the
  word reader.
- **How it was tested:**
  - Required: each listed word gives its filter; removing a filter removes only
    that one; odd or very long input never crashes; the search survives being
    put in the page address.
  - 273 tests failed first. Real cafe names that clash with search words were
    included.
  - Review passed on the first round, with two comment notes, fixed. The
    reviewer tried 150,000 random searches.
  - Lint, type check, tests and smoke run passed. No screen to check.
- **Effect on data:** none.
- **Known gaps:** drafts 295, 296, 297. A cafe named like a search word
  ("Quiet Cafe") is read as the wish. Misspellings are not corrected.

### 2026-12-28: sample data for the example search (task 283)

[PR #178](https://github.com/dpatl/NYC-Cafe-Finder/pull/178)

- **What changed:** four real Williamsburg cafes (BRIGHT SIDE, DEVOCION, LOAF ON
  PAPER, Café Miguel) with 7 mentions and 4 documents were copied into the
  sample data. One match rule got a plain-words label.
- **Why:** the sample had only two Williamsburg cafes, neither with a mention,
  so the example search could not show ranking.
- **How it was tested:**
  - Required: the copied rows equal the live rows; no old row changed; no Reddit
    account details added; checks pass with no test removed.
  - All 15 added rows match live, checked twice. All 157 old rows are identical.
  - Before the code was written, the test writer found that the task as planned
    would break two tests. The planner corrected it to allow the one label.
  - Review passed on the first round (two nits, fixed). Lint, type check, 3,403
    tests and smoke run passed. Browser check passed at phone and desktop width.
- **Effect on data:** product tables unchanged. The sample data grew.
- **Known gaps:** drafts 292, 293, 294. DEVOCION now shows a "which cafe is
  this?" flag because three branches score the same; this was expected.

### 2026-12-28: place names for search (task 279)

[PR #177](https://github.com/dpatl/NYC-Cafe-Finder/pull/177)

- **What changed:** the front end now knows 111 neighborhoods and the five
  boroughs, with short names such as "wburg" and "LES", and which cafes are in
  each. No page uses it yet.
- **Why:** the search filters by place first.
- **How it was tested:**
  - Required: short names resolve; "Flatbush Ave" and "Williamsburg Bridge" are
    not places; distance rules hold at the circle edges.
  - 179 tests failed first. The reviewer found no differences from the
    pipeline's place list and rules.
  - Review passed on the first round. Lint, type check, tests and smoke run
    passed. No screen to check.
- **Effect on data:** none.
- **Known gaps:** drafts 285, 286, 287. The list is a hand copy of the
  pipeline's, so later changes there do not carry over by themselves.

Earlier work (part 1, the new look) was in the previous report.

## 4. Up next

Three tasks are approved. They run in this order; only 281 can start now.

| Task | Why it matters | How it will be tested |
| --- | --- | --- |
| 281 ranked results | Picks and orders cafes for a search, and says what is unknown | Every cafe in the named place appears, even if none is quiet; evidence first; "unknown" never shown as "no"; 4,648 cafes searched in under 1 second |
| 282 result cards and filters | What you see for each result (after 281) | Filters can be removed; cards say "No info on noise" rather than guess; no quotes or source names; tap targets at least 44px |
| 284 search home page | The search you can actually use at `/` (after 282) | Example search returns six sample cafes in a set order; works without scripts; real browser at phone and desktop width, with screenshots |

With the sample data, no Williamsburg cafe is confirmed as quiet, so the page
will say so.

After that, already scored and accepted:

- **87** public cafe page: verdict only, no quotes or conflicts.
- **88** near me and open now: your location is never stored or sent. "Open
  now" has no hours to work with yet.
- **89** owner pages under `/admin`, old links redirect.
- **93** label mentions that are only suggestions.
- **28** show match reviews that have no suggested cafe.

One new idea (97, tell same-name cafe branches apart) is proposed and not yet
scored.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features.
**They are not a bill**: the factory runs on a subscription, and the figure
ignores caching discounts, so it reads high. The orchestrator's own tokens are
not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Everything in the previous report's table | about 18 h | 22,248,291 | $157.04 |
| 12-28 10:17 previous report | about 6 min | 115,833 | $0.32 |
| 12-28 10:52 plan part 2 | about 10 min | 331,317 | $1.45 |
| 12-28 11:02 build 279, 283, 280 | about 49 min so far | 1,722,632 | $7.97 |
| **Total** | about 19 h | 24,418,073 | **$166.78** |

This report's stage is still open, so it is not counted.

- **Part 2 so far: $9.53** of its $40 limit, scoring included.
- **Overhaul so far: $25.23** across parts 1 and 2 and the scoring of parts 3
  to 5. Limits for the five parts total $175.
- **Model prices are missing** for `claude-sonnet-5-6` and `claude-opus-5-6`;
  their work was priced with the 5-5 prices. Add them under `cost` in
  `factory/nyc-cafe-web/config.json` for exact figures.
