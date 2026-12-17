# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-17. It covers the unattended pass from 20:22 to about 23:31
UTC: two tasks built and merged (173, the map; 174, the `/map` page) and the
cafe map (opportunity 8) closed as done. The pass paused once on the 5-hour
usage limit and then resumed. Numbers were read live from Supabase at about
23:35 UTC.

## 1. Where the product stands

**You now have a working cafe map, on your own computer.** Run
`npm --prefix web run viewer` and open `/map` (or click "Map" in the top
menu). There is still **no public app**: you chose "local only" on
2026-12-17, so nothing is hosted and no public key is used.

What you can do on `/map` today:

- see a map of NYC cafes (MapLibre map library, free OpenFreeMap tiles, no
  key or account); nearby cafes are grouped into numbered circles that zoom
  in when clicked;
- by default see only work-friendly cafes; a switch shows all of them;
- click a cafe to open a panel with its name, address, borough, and each
  attribute (wifi, noise and so on) with up to 3 quotes, dates and source
  links; Close keeps your current view;
- share a link like `/map?show=all&cafe=<id>`; it opens the same view.

The rest of the viewer (cafe list, cafe page, Conflicts, Explore) is
unchanged. All four done criteria of opportunity 8 hold, so it is closed.

| What | Now | Previous report (12-09) |
| --- | --- | --- |
| Front end tasks merged | 22 | 20 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks waiting for you | 46 | 44 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the smoke run) | 2,354 (9 pages) | 2,182 (7 pages) |
| Cost of opportunity 8 (list price, not a bill) | $16.89 of $80 cap | $9.74 |

What the map shows on today's live data: 4,500 eligible cafes, 4,458 with a
position; 269 of those are work-friendly (the default view).

The live data (kept by the pipeline project, `nyc-cafe-finder`) grew today:

- **Cafes:** 4,648 (unchanged). Sources: 20 creators, 275 documents (was 168).
- **Mentions:** 1,168 live (was 541). A "mention" is one post saying
  something about one cafe, with its quote. 606 are linked to a cafe: 300
  confirmed and 306 still marked for review. The map panel shows confirmed
  quotes only; 211 cafes have at least one confirmed mention.

## 2. Needs the owner

**Blocked tasks:** none. **Planner drafts to approve:** none.

**1. Triage the follow-up drafts** with `/factory-approve`. 46 drafts are
waiting; each is a small fix or idea raised by a reviewer or usability
check. Reply **"approve <ids>"** or **"reject <ids>"**.

New this pass (opportunity 8, now closed; approving them keeps polishing the
map):
- **188** when the chosen cafe sits inside a grouped circle, zoom to it so it
  is visible.
- **189** say so on screen when the map tiles fail to load (today the map
  stays blank with no message).
- **190** on phones the map credit line wraps to 3 lines and covers about
  13% of the map; make it compact.
- **191** say in the panel when a cafe has no map position (so no marker).
- **192** on a phone, point to the panel when a shared link opens it below
  the map; also fix tablet widths.
- **193** show websites written without `https://` (2,921 live cafes); today
  the panel hides them.

Carried over from opportunity 8: **177, 178, 180, 181** (plain fixes; 178
is about the public key, which "local only" makes moot, so **"reject 178"**
is reasonable), and **179**, a choice: reply **"approve 179"** to require a
quote for each attribute, or **"reject 179"** to keep falling back to the
post's general quote.

Carried over from older work: **"approve 166, 167, 168"** (unlinked
mentions filters), **"approve 159, 160, 161, 162"** (by-source view), and
the data viewer groups **151 to 156**, **145 to 150**, **137, 138, 139, 141
to 144**, **113, 114, 115, 124 to 127**. Only 9 more fit under opportunity
24's 20-task cap; to approve more, also reply **"raise the task cap on
opportunity 24 to 40"**.

**2. Two older drafts need a decision** (carried over):
- **Task 123**, Reddit comment links in the sample data. Reply **"123: keep
  the links"** or **"123: strip the links"**.
- **Task 140**, two posts tied for the newest date. Reply **"140: option
  b"** (show the tie) or **"140: keep as is"**.

**3. For your information: two choices made inside task 174** (reviewed and
judged faithful to your "local only" decision; no action needed unless you
disagree):
- A link to a cafe that is not work-friendly switches the map to "show
  all", so the link always opens with its panel.
- Criteria 5 and 6 were written for a public site. They were adapted to
  "no owner-only words or links on `/map`" and "a data error shows the same
  message as the other owner pages".

**4. Do the first live run of the viewer** (carried over; only you can).
Copy `web/.env.example` to `web/.env.local`, fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run
`npm --prefix web run viewer`. You should see "live" and 4,648 cafes, and
`/map` should show 269 work-friendly cafes. If it fails, reply with the
one-line message on screen (it never shows the key).

**5. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs the
checks by hand. Proposed: `npm --prefix web run lint`, `npm --prefix web
run typecheck`, `npm --prefix web test`. Reply **"set the checks as
proposed"**.

## 3. Recent changes

Newest first. Task 172 and earlier are in the previous report (PRs #119 to
#123).

### Task 174: the local `/map` page

- **What changed.** A new `/map` page in the viewer, with a "Map" link in
  the top menu. It shows work-friendly cafes by default, a switch to show
  all, and a detail panel when a cafe is chosen. It reads data the same way
  as the other owner pages (sample data by default, your server key in live
  mode). Merged 2026-12-17 23:30 UTC.
  [PR #131](https://github.com/dpatl/NYC-Cafe-Finder/pull/131), 12 files.
- **Why.** Opportunity 8, done criteria 1 to 4: a local map page, the
  work-friendly default with a toggle, and a panel where every attribute has
  a quote and a source link.
- **How it was tested.** 7 acceptance criteria, in brief: the default view
  shows the work-friendly count and passes exactly those cafes to the map;
  "show all" passes every eligible cafe with a position; a chosen cafe's
  panel shows every attribute with a link to each quote's source; an
  unknown cafe shows "Cafe not found" and a bad `show=` value falls back to
  the default; no match scores, Conflicts or key names on the page; a data
  error shows the usual message; the smoke run opens 2 map addresses.
  - 101 tests written first, run on the sample data and on made-up data
    shaped like the live data (269 of 4,458); 7 more for the phone fix.
    2,354 tests in total plus 9 smoke pages, all passing.
  - Code review: PASS in round 1 (one note on the README wording). The
    reviewer checked the adapted criteria 5 and 6 and the show-all switch.
  - Usability check in a real browser: CHANGES. On a phone, tapping a cafe
    opened the panel off screen below the map with no cue. Fixed (the page
    now scrolls to the panel and focuses it, phones only) and re-checked:
    PASS in a production build, no console errors.
- **Effect on data.** None. The app only reads.
- **Known gaps.** Draft follow-ups 191 (cafe with no position), 192 (panel
  cue on shared links and tablets) and 193 (bare-domain websites). New
  ideas 65 to 67 (list beside the map, attribute filter chips, directions
  link) are waiting to be scored.

### Task 173: the map itself

- **What changed.** A map building block on MapLibre GL JS 6.22.0 (pinned
  exactly) with the free OpenFreeMap tiles: no key, no account, no paid
  service. Nearby cafes are grouped; clicking a group zooms in, clicking a
  cafe selects and highlights it. A count line under the map ("3 cafes on
  the map") serves screen readers. Merged 2026-12-17 22:46 UTC.
  [PR #130](https://github.com/dpatl/NYC-Cafe-Finder/pull/130), 7 files.
- **Why.** Opportunity 8, done criterion 1. You chose MapLibre with
  OpenFreeMap on 2026-12-17.
- **How it was tested.** 7 acceptance criteria, in brief: the tile address
  has no key or token; all cafes go in as one grouped layer (tested with 0,
  the sample, and 4,458 points); clicking cafe 417 selects it and clicking a
  group only zooms; changing the chosen cafe moves the highlight without
  rebuilding the map; the credit says "OpenStreetMap"; the count line is
  right for 0, 1 and thousands; checks pass and the library version is
  pinned.
  - 52 tests written first, with the map library faked; 10 more for the
    fixes below. 2,244 tests in total at merge.
  - Code review: PASS in round 1. It flagged a missing font and no message
    when tiles fail (now draft 189).
  - Usability check in a real browser: CHANGES. It found 4 bugs the faked
    tests could not see: the map stayed blank (a helper file's address was
    wrong), the browser returned colours in a format the map rejects, the
    group labels asked for a font the tile server does not have, and a
    computer without 3D graphics (WebGL) crashed the page. All 4 fixed and
    re-checked in Chromium in both development and production builds: PASS.
  - Lesson recorded on opportunity 44: the planned browser test suite
    should load `/map` and fail on map errors.
- **Effect on data.** None.
- **Known gaps.** Draft follow-ups 188 (selected cafe inside a group), 189
  (tile failure message) and 190 (credit line on phones). New ideas 62 to
  64 ("show on map" links, cafe name on hover, "near me" button) are
  waiting to be scored.

### Opportunity 8 closed

Your 2026-12-17 decisions: local only, MapLibre with OpenFreeMap, caps
raised to 20 tasks and $80. Tasks 175 (public-only site mode) and 176 (live
check with the public key) were dropped as a result. 6 tasks were built
(169 to 174) for $16.89. 11 drafts (177 to 181, 188 to 193) stay as backlog.

## 4. Up next

No task is approved, so the next pass builds nothing until you approve
drafts (section 2). The factory will do this on its own:

1. **Plan the 3 accepted opportunities** with `/factory-plan`, lowest rank
   first:
   - **43, plain-words names for match rules** (rank 2). Rule names like
     `review_no_hint` show raw on unmatched mentions; explain them in plain
     words.
   - **28, match reviews with no candidate cafe** (rank 3). 3,529 of 4,868
     pending reviews have no candidate cafe and the viewer cannot show them.
   - **44, browser test suite** (rank 4). A small Playwright suite (real
     browser tests) so bugs like task 173's four are caught before the
     usability check. Its done criteria: one command runs it 3 times in a
     row without failing, at least 4 browser tests on `/explore`, proof that
     it catches task 110's two old bugs, no paid service or secret. The new
     note asks it to also load `/map` and fail on map errors.
2. **Score the 6 new ideas** with `/factory-evaluate`: 62 "show on map"
   from the cafe list and page, 63 cafe name on hover, 64 "near me" button,
   65 cafe list beside the map (also makes markers reachable by keyboard),
   66 attribute filter chips, 67 directions link in the panel.

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for
comparing features. **They are not a bill**: the factory runs on a
subscription, and the figure ignores caching discounts, so it reads high.
The orchestrator's own tokens are not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 12-08, 7 runs: evaluate 24 and 28, plan, build 102 to 107, reports | about 3 h 10 min | 3,694,815 | $41.38 |
| 12-09 00:18 to 08:24, 7 runs: evaluate, plan, build 108 to 112, 157, 158, reports | about 4 h 15 min | 5,897,169 | $48.68 |
| 12-09 12:18 to 13:15, 3 runs: evaluate 53 to 55, plan 39, build 163 to 165, report | about 54 min | 1,497,942 | $8.39 |
| 12-09 16:17 Evaluate opportunities 56 to 58 | 1 min 52 s | 201,662 | $1.13 |
| 12-09 16:20 Map and plan opportunity 8 | 7 min 53 s | 193,548 | $1.08 |
| 12-09 16:28 Build 169, 170 and 171, report | 48 min 33 s | 1,179,517 | $6.61 |
| 12-09 20:18 Build 172, report | 14 min 42 s | 453,693 | $2.54 |
| 12-10 to 12-17, 47 idle passes (waiting on your decisions) | seconds each | 0 | $0 |
| 12-17 20:22 Build 173 and 174 | about 3 h 9 min, of which about 1 h 45 min paused on the usage limit | 1,276,677 | $7.15 |
| **Total** | about 12 h 45 min | 14,395,023 | **$116.95** |

The 12-17 figure excludes this report, which is still being written.

Inside the 12-17 run:

- **Task 173** (660,061 tokens, $3.70): writing tests $0.77, build $0.67,
  review $0.47, usability check $0.57, fixing the 4 browser bugs $0.71
  (this step spans the usage-limit pause), re-check $0.50.
- **Task 174** (616,616 tokens, $3.45; about 44 min): writing tests $0.90,
  build $0.67, review $0.48, usability check $0.56, phone fix $0.46,
  re-check $0.39.
- Checks and merges are run by the orchestrator and not counted.

Per opportunity so far:

- **Cafe map (8), closed: $16.89** of its $80 cap; 6 tasks built.
- **Data viewer (24), closed: $66.80** of its $100 cap.
- **By-source view (37), closed: $5.79** of its $25 cap.
- **Unlinked mention filters (39), closed: $7.03** of its $25 cap.
- **Scoring other ideas (28, 33 to 36, 38, 40 to 49, 51, 53 to 58):
  $11.95**, between $0.36 and $0.93 each.
- **Reports and tie-breaks: $8.48**, not tagged to an opportunity.
