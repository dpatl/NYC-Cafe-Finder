# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-28. Covers the second build run for the search home, which
finished part 2 of the overhaul. Numbers were read live from Supabase.

## 1. Where the product stands

**You can now search in plain words, on your own computer only.** The home page
(`/`) is the search. Run `npm --prefix web run viewer`. There is **no public
app**: nothing is hosted.

Type "quiet cafe with outlets in Williamsburg" and you get three removable
filters and a ranked list. On the sample data that is 6 cafes, and the page says
none is confirmed as quiet. See the
[phone](../../web/design/home/screenshots/search-390.png) and
[desktop](../../web/design/home/screenshots/search-1440.png) screenshots.

You also still have the cafe map (`/map`), the cafe list, a page per cafe,
Conflicts and Explore.

**The home page is not ready for the public yet.** It still shows the owner
links (Cafes, Conflicts, Explore, Map) and the "read-only viewer" footer. Parts
3 and 5 (opportunities 87 and 89) change that.

**Not built yet:** the public cafe page, "near me" and "open now", and the owner
area under `/admin`. On a phone the owner pages' list table, chart and map panel
are hard to use; later parts fix this.

**Part 2 (opportunity 86, search-first home) is closed as done.** All its finish
lines hold: filters appear for each word, confirmed and work-friendly cafes come
first, the word reader has tests, and a real browser check passed at phone and
desktop width.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 38 | 35 |
| Tasks approved and waiting | 0 | 3 |
| Draft tasks waiting for you | 51 | 42 |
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

**Blocked tasks:** none. No task is approved, so nothing waits to be built.
The next pass plans new work by itself (section 4).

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
the map for one cafe should show its pin, not hide it in a group of dots.

Reply **"close 62"** or **"re-plan 62"**.

### 6. Draft follow-ups to sort (48 more drafts)

Small items noticed during reviews and browser checks. None blocks the overhaul.

| Idea | Drafts | What they are about |
| --- | --- | --- |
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

### 7. How the search behaves (decided in planning, change if you like)

No reply needed.

- **Cafes with evidence come first:** a confirmed mention or a work-friendly
  mark (621 cafes), then only unconfirmed mentions (172), then the rest. An
  unconfirmed mention never counts as proof of anything.
- **A neighborhood is an approximate circle**, not an exact border. ZIP codes
  are not understood. "Chinatown" means the Manhattan one.
- **"Near me" and "open now"** show as filters that change nothing yet, with a
  line saying so. Part 4 makes them work.
- **"no laptops" or "not quiet"** is meant to be ignored, with a line saying so.
  "not loud" is not yet recognised this way (idea 99).

To change one, reply **"search: <what you want instead>"**.

### 8. Small items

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
answers "where should I go?". Each passed review in one round and passed the
automatic check on its pull request before merging. "Smoke run" means starting
the built app and loading its main pages.

### 2026-12-28: the search home page (task 284)

[PR #183](https://github.com/dpatl/NYC-Cafe-Finder/pull/183)

- **What changed:** `/` is now a search box with three example searches,
  removable filters, ranked results and page links. It used to send you to the
  cafe table.
- **Why:** this is the page that makes the search usable.
- **How it was tested:**
  - Required: the example search returns six sample cafes in a set order;
    removing a filter works; odd input is safe; no quotes or source names appear;
    the page works without scripts.
  - 155 tests failed first. Lint, type check, 4,155 tests and a 10-page smoke
    run passed.
  - Review passed (one small wording note, fixed). The browser check passed at
    390px and 1440px wide: no sideways scroll, Enter and Back work.
- **Effect on data:** none.
- **Known gaps:** drafts 304, 305, 306; ideas 101 and 102. Owner links and the
  footer remain (opportunities 87 and 89). The screenshots and smoke run use
  the sample data, not live data.

### 2026-12-28: filters and result cards (task 282)

[PR #182](https://github.com/dpatl/NYC-Cafe-Finder/pull/182)

- **What changed:** the removable filters, the large card for a cafe with
  evidence, and the short row for the others.
- **Why:** they show what is known about each result, and what is not.
- **How it was tested:**
  - Required: each filter removes only itself; "unknown" is never shown as "no";
    no quotes or source names; tap targets at least 44px high.
  - 132 tests failed first. Lint, type check, 4,007 tests and smoke run passed.
  - Review passed (one note in the design guide, fixed). Six deliberate
    breakages were all caught by the tests. Browser check passed at both widths
    over 15 searches.
- **Effect on data:** none.
- **Known gaps:** drafts 301, 302, 303; ideas 99 and 100.

### 2026-12-28: picking and ranking results (task 281)

[PR #181](https://github.com/dpatl/NYC-Cafe-Finder/pull/181)

- **What changed:** code that picks cafes by place and name, orders them, and
  says for each wish: yes, partly, no or unknown. It uses no AI.
- **Why:** the finish line asks for ranked results with evidence first.
- **How it was tested:**
  - Required: every cafe in the named place appears, even if none is quiet;
    evidence first; only confirmed mentions count; all 4,648 cafes are searched
    in under 1 second.
  - 198 tests failed first. Lint, type check, 3,875 tests and smoke run passed.
  - Review passed (one comment note, fixed). 13 deliberate breakages were all
    caught by the tests. No screen to check.
- **Effect on data:** none.
- **Known gaps:** drafts 298, 299, 300.

Also this pass: idea 97 (tell same-name branches apart) was rejected as a
duplicate of work already built or drafted.

## 4. Up next

**Nothing is approved.** The next pass will score four new ideas and then plan
the public cafe page. Its tasks and tests do not exist yet.

New ideas, not yet scored:

| Id | Idea |
| --- | --- |
| 99 | Make "no laptops" and "not loud" work as real filters |
| 100 | Show cafe names and addresses in a consistent case |
| 101 | When a place has no cafe, suggest places nearby |
| 102 | Suggest a spelling for near misses ("qiuet") |

Already scored and accepted, in this order:

- **87** public cafe page: verdict only, no quotes or conflicts. **Next to plan.**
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
| Everything in the previous report's table | about 19 h | 24,418,073 | $166.78 |
| 12-28 previous report | not measured here | 134,443 | $0.38 |
| 12-28 12:52 score ideas | about 3 min | 97,960 | $0.55 |
| 12-28 12:52 build 281, 282, 284 | about 70 min so far | 1,549,936 | $7.30 |
| **Total** | about 20 h | 26,200,412 | **$175.01** |

This report's stage is still open, so it is not counted.

- **Part 2 cost $16.83** of its $40 limit, scoring included: 6 tasks, 6 reviews,
  none sent back.
- **Overhaul so far: $32.53** across parts 1 and 2 and the scoring of parts 3
  to 5. Limits for the five parts total $175.
- **Model prices are missing** for `claude-sonnet-5-6` and `claude-opus-5-6`;
  their work was priced with the 5-5 prices. Add them under `cost` in
  `factory/nyc-cafe-web/config.json` for exact figures.
