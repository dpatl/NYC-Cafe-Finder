# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the pass that built the new look you chose (direction A,
"Morning paper"), and the scoring run just before it. Numbers were read live from
Supabase.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is **no public app**: nothing is
hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all), with
  a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore;
- a "Show on map" link on list rows and cafe pages.

**New:** the app now has the "Morning paper" look: paper cream and terracotta,
serif headlines, thin rules, square corners. It has a new header, footer and
"page not found" page that fit a phone. See the
[shell screenshots](../../web/design/shell/README.md).

**Not finished:** some older pages still have heavy boxes and bold headings.
The next task (241) cleans them up. The new search-first home and public cafe
page are not built.

**One older fault to know:** on a phone narrower than about 414 px the Explore
chart draws no bars or counts.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 31 | 28 |
| Tasks approved and waiting | 1 (241) | 0 |
| Draft tasks waiting for you | 30 | 30 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

| Data | Now | Previous report |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Cafes with a map position | 4,606 | 4,606 |
| Cafes with a website | 2,921 | 2,921 |
| Cafes with opening hours | 0 | 0 |
| Cafes with a photo | 0 (no place to store one yet) | 0 |
| Cafes marked work-friendly | 366 | 366 |
| Cafes that a post or video mentions | 541 | 531 |
| Creators / documents | 20 / 338 | 20 / 338 |
| Mentions (current) | 1,851 | 1,851 |
| Mentions linked to a cafe / not linked | 1,016 / 835 | 981 / 870 |
| Linked mentions that are only suggestions | 493 | not reported |
| Mentions flagged for review | 1,328 | 1,337 |
| Cafe match reviews pending | 4,868 | 4,868 |

## 2. Needs the owner

**Blocked tasks:** none. Nothing stops task 241 from being built.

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
This is needed before any photo is built (ideas 86 and 87).

Reply **"252: link share images"** or **"252: free and own photos only"**.

### 3. Browser tests (opportunity 44): close or re-plan?

It is still marked in progress but has no open tasks to finish it. You rejected
its tasks, saying browser tests come with the new pages. There is no browser test
suite yet. (One small follow-up, 211, is in item 5.)

Reply **"close 44"** or **"re-plan 44"**.

### 4. "Show on map" (opportunity 62): close or re-plan?

The links are built. Three of four finish lines are met. The unmet one: opening
the map for one cafe should show its pin, not hide it in a group of dots. The
task for it (188) was rejected as overtaken by the overhaul.

Reply **"close 62"** or **"re-plan 62"**.

### 5. Draft follow-ups to sort (28 more drafts)

Small fixes noticed during reviews. None blocks the overhaul.

| Idea | Drafts | What they are about |
| --- | --- | --- |
| New look (85), new | 267 | Header links get cut off on a phone with enlarged text |
| New look (85), new | 268 | Unknown cafe page is blank with scripts off |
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

### 6. For your information and small items

- **New proposed idea 94:** running the tests can overwrite an app build that is
  in use in the same folder. It happened once in this pass and the check was
  redone. It gets scored next pass. Reply **"reject 94"** only if you do not
  want it.
- **Model prices are missing** for `claude-opus-5-6` and `claude-sonnet-5-6` in
  `factory/nyc-cafe-web/config.json`. Costs used the 5-5 prices. Add them under
  `cost` if you want exact figures.
- **Merged task branches remain on GitHub.** The session is not allowed to
  delete them. Delete them there if you like.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to
  `web/.env.local`, fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set
  `CAFE_DATA_SOURCE=supabase`, run `npm --prefix web run viewer`. You should
  see "live" (now at the bottom of the page) and 4,648 cafes.
- **Automatic checks** are still not set in the config, so the factory runs them
  by hand. Reply **"set the checks as proposed"** (lint, typecheck, test).

## 3. Recent changes

"Smoke run" below means starting the built app and loading nine pages.

### 2026-12-28: new header, footer and "not found" page (task 240)

[PR #168](https://github.com/dpatl/NYC-Cafe-Finder/pull/168)

- **What changed:** a new header that marks the current section, a footer that
  now carries the "sample or live data" label, one page frame, and a styled
  "page not found".
- **Why:** opportunity 85 asks for a shell that works on phone and desktop.
- **How it was tested:**
  - Required: one header, content and footer; four links once each; current
    section marked; no sideways scroll; links easy to tap on a phone.
  - 60 new or changed tests failed first. At merge, 3,123 tests, lint, type
    check and the smoke run passed (9 of 9).
  - Review passed on the first round with one small note, fixed.
  - Real browser at 390 px and 1440 px: passed, including keyboard focus on all
    header links.
- **Effect on data:** none.
- **Known gaps:** tasks 266, 267, 268 (section 2).

### 2026-12-28: buttons, cards, inputs and tables restyled (task 239)

[PR #167](https://github.com/dpatl/NYC-Cafe-Finder/pull/167)

- **What changed:** the eight shared building blocks now follow the new look.
- **Why:** so real pages change, not only the colour settings.
- **How it was tested:**
  - Required: every button and label type still works; keyboard focus and
    disabled states still visible; old tests pass unchanged.
  - 106 new tests, then 3 more. 3,052 tests and the smoke run passed.
  - **Two review rounds.** The first found that coloured cards lose their dark
    top line, although the design notes said they keep it. The notes were
    corrected to match the screen and tests added. The second round passed.
  - The browser check raised the same point and passed everything else. It was
    not repeated, because the fix changed no screen output.
- **Effect on data:** none.
- **Known gaps:** leftovers on individual pages are written into task 241.

### 2026-12-28: colours, fonts and design notes (task 238)

[PR #166](https://github.com/dpatl/NYC-Cafe-Finder/pull/166)

- **What changed:** the direction A colours and two fonts, stored inside the
  project, and rewritten design notes. Your approval is recorded.
- **Why:** you chose "A" on 2026-12-28; everything else builds on it.
- **How it was tested:**
  - Required: readable contrast, fonts stored locally, nothing loaded from
    other websites.
  - 45 new tests failed first. 2,943 tests and the smoke run passed.
  - Review passed on the first round; four wording notes were fixed.
  - Real browser at both widths: right fonts and background, no sideways scroll.
- **Effect on data:** none.
- **Known gaps:** task 252; faint outlines and chart bars are in task 241.

### 2026-12-28: scoring of two ideas

- **92, private preview link: rejected.** You had already chosen from
  screenshots, and a real preview needs hosting, which you put off. It can be
  reopened when you decide to go online.
- **93, label suggested mentions: accepted, rank 8.** 493 linked mentions are
  only suggestions, and the quotes on your cafe page do not say so. Best built
  with the owner-area redesign (89).
- The factory approved tasks 239, 240 and 241 on its own, as none needed a
  decision from you.

Earlier the same day: the mood board
([PR #159](https://github.com/dpatl/NYC-Cafe-Finder/pull/159), task 237) and
the plan for the new look were reported in the previous report.

## 4. Up next

**Task 241: the older pages in the new look.** Approved and ready. It was left
for the next pass because a pass builds at most three tasks.

- Why: it removes the heavy leftover styling. After it, the finish lines of
  opportunity 85 can be checked.
- Tested by: no heavy styling left in the code; old page tests still pass; each
  page at both widths with no sideways scroll and no errors; search, tabs,
  filters and map panel still work; chart bars readable without colour;
  screenshots of every page.

Then, from your overhaul brief (already scored and accepted):

- **86** search-first home: your example search gives removable word filters and
  ranked results.
- **87** public cafe page: verdict only, no quotes or conflicts.
- **88** near me and open now: your location is never stored or sent. "Open
  now" has no hours to work with yet.
- **89** owner pages under `/admin`, old links redirect.

Also accepted, not planned: 93 (above) and 28 (match reviews with no suggested
cafe).

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features.
**They are not a bill**: the factory runs on a subscription, and the figure
ignores caching discounts, so it reads high. The orchestrator's own tokens are
not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Everything up to the previous report's table | about 16 h | 19,535,849 | $144.34 |
| 12-28 05:13 previous report | about 2 min | 102,100 | $0.29 |
| 12-28 07:40 score ideas 92 and 93 | about 2 min | 204,150 | $1.14 |
| 12-28 07:43 build and merge 238, 239, 240 | about 1 h 25 min | 1,646,139 | $7.87 |
| **Total** | about 17 h | 21,488,238 | **$153.64** |

This report is not yet counted.

- **This build by task:** 238 $2.46, 239 $2.96, 240 $2.45.
- **Overhaul so far: $13.77** ($11.73 for part 85, of its $35 cap; $2.04 to
  score 86 to 89). Caps for the five parts total $175.
- **Earlier features:** data viewer $66.80, cafe map $16.89, unmatched filters
  $7.03, rule names $5.97, by-source view $5.79, "Show on map" $4.63 of $15,
  browser tests $2.79 of $40.
