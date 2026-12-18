# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-18. It covers the third unattended pass of the day, from
08:22 to about 08:45 UTC: 2 ideas scored (71 accepted, 72 rejected), the
factory's code map refreshed, opportunity 44 (browser tests) planned into
tasks 207 to 210, and task 208 built and merged. Numbers were read live
from Supabase at about 08:45 UTC.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is still **no public app**: you
chose "local only" on 2026-12-17, so nothing is hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all),
  with a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore, with plain-words
  names for match rules;
- a "Show on map" link on each cafe list row and each cafe page, for the
  4,458 cafes the map can draw (last pass).

**Nothing you can see changed this pass.** Task 208 is groundwork for
browser tests: a setting, used only by tests, that shrinks the number of
rows per page on Explore. It also fixed one edge case: a huge page number
in an Explore link now shows the last page instead of page 1.

**Still not quite finished:** when the map opens on a chosen cafe, its pin
is often hidden inside a numbered group of dots. Draft task 188 fixes this
and needs your approval (section 2).

Not built yet: browser tests (the rest of opportunity 44), a list beside
the map, filters by wifi or outlets, hover names, directions links, a
"Back to list" link on the map, and a view of match reviews with no
candidate cafe (all accepted and waiting; see section 4).

| What | Now | Previous report (12-18, 05:00) |
| --- | --- | --- |
| Front end tasks merged | 27 | 26 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks waiting for you | 54 | 50 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` | 2,760 (71 files) | 2,653 |
| Accepted ideas waiting to be planned | 6 | 6 |
| New ideas waiting to be scored | 1 | 2 |
| Cost of opportunity 44 so far (list price, not a bill) | $2.79 of $40 cap | - |

Live data (kept by the pipeline project, `nyc-cafe-finder`; unchanged
since the last report): 4,648 cafes (4,458 on the map); 20 creators; 333
documents; 1,743 live mentions, of which 923 are linked to a cafe and 820
are not.

## 2. Needs the owner

**Blocked tasks:** none.

**1. Decide on task 207 to start the browser tests.** Reply **"approve
207"** to accept the recommendation, or **"approve 207, and add e2e to
checks"**. Task 207 sets up Playwright (a free tool that drives a real
browser) with one launch test. It asks whether the browser tests should
later become a required check on every task. Recommended: **no** for now;
revisit after a few weeks of green runs. Tasks 209 and 210 (the four
Explore browser tests) wait on 207, so nothing more of opportunity 44 can
be built until you reply.

**2. Approve task 188 to finish opportunity 62.** Reply **"approve 188"**.
It makes the map pan and zoom to the chosen cafe so its pin shows (for
example Felix Roasting at `/map?cafe=739`). It is the last unmet done
criterion (3) of opportunity 62. Autopilot may not approve follow-ups
raised by checkers, so only you can.

**3. Triage the follow-up drafts** with `/factory-approve`. 54 drafts wait
in total. Reply **"approve <ids>"** or **"reject <ids>"**.

New this pass:
- **211** make the cafe list and Conflicts send a huge page number to the
  last page, the same way Explore now does (raised by task 208's review).
  Small and low risk.

From last pass: **203** a guard test that every "Show on map" link opens a
map showing that cafe's pin.

Older: **196, 197, 198** (rule names; **"reject 198"** is reasonable),
**188 to 193** and **177 to 181** from the map work (**"reject 178"** is
reasonable; **179** is a choice: "approve 179" to require a quote for
each attribute, "reject 179" to keep the post's general quote),
**"approve 166, 167, 168"** (unlinked mentions filters), **"approve 159,
160, 161, 162"** (by-source view), and the data viewer groups **151 to
156**, **145 to 150**, **137, 138, 139, 141 to 144**, **113, 114, 115, 124
to 127**. Only 9 more fit under opportunity 24's 20-task cap; to approve
more, also reply **"raise the task cap on opportunity 24 to 40"**.

**4. Two older drafts need a decision** (carried over):
- **Task 123**, Reddit comment links in the sample data. Reply **"123: keep
  the links"** or **"123: strip the links"**.
- **Task 140**, two posts tied for the newest date. Reply **"140: option
  b"** (show the tie) or **"140: keep as is"**.

**5. Do the first live run of the viewer** (carried over; only you can).
Copy `web/.env.example` to `web/.env.local`, fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run
`npm --prefix web run viewer`. You should see "live" and 4,648 cafes. If it
fails, reply with the one-line message on screen (it never shows the key).

**6. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs the
checks by hand. Proposed: `npm --prefix web run lint`, `npm --prefix web
run typecheck`, `npm --prefix web test`. Reply **"set the checks as
proposed"**.

**Housekeeping, no reply needed:** the merged branches of tasks 201, 202
and 208 are still on GitHub; this session's connection refuses branch
deletes. You can delete them from the pull request pages.

## 3. Recent changes

Newest first. Tasks 201 and 202 and earlier are in the previous report
(PRs up to #144). PR #145 refreshed the factory's map of the code
(`CODEBASE.md`) and changed no app code.

### Task 208: test-only page size for Explore rows

- **What changed.** A new setting, `EXPLORE_ROWS_PAGE_SIZE`, lets tests
  show fewer than 50 rows per page on `/explore`. Any value that is not a
  whole number from 1 to 50 is ignored, so the page stays at 50. The
  README says it is for tests only. Also, a page number too large to hold
  exactly (for example 9007199254740993) now shows the last page instead
  of page 1. Merged 2026-12-18 08:40 UTC.
  [PR #146](https://github.com/dpatl/NYC-Cafe-Finder/pull/146).
- **Why.** Opportunity 44, done criterion 2: a browser test must page to
  page 2, but the largest Explore group in the sample data has only 32
  rows. Lowering the page size under test is allowed by the criterion and
  avoids changing the sample data.
- **How it was tested.** 6 acceptance criteria, in brief: bad values
  (empty, 0, -5, 51, "abc", 20.5, " 20 ") give 50 and good ones (1, 20,
  50) are used; with no setting, the positive-sentiment group shows all
  32 rows on one page; with 20, page 2 shows exactly 12 rows starting at
  row 21 and page 3 falls back to page 2; no browser-side file reads the
  setting; README updated, `.env.example` unchanged; checks pass.
  - Tests written first and failed before the build. 2,760 tests in 71
    files at merge, all passing, run by the factory and again by the
    reviewer. No existing test changed.
  - Code review: PASS in round 1 with one wording fix to a code comment,
    made before merge. The reviewer checked and accepted the page-number
    change.
  - No usability check: nothing a user sees changes.
- **Effect on data.** None. The app only reads.
- **Known gaps.** The cafe list and Conflicts still send a huge page
  number to page 1 (draft 211). The browser tests that use the setting
  are tasks 209 and 210, waiting on 207.

### Ideas scored this pass

- **71 accepted**: a "Back to list" link on the map that keeps the cafe
  list's filters (and a "Back to <cafe>" link when you came from a cafe
  page). It completes the list-to-map round trip from opportunity 62.
  Cap 10 tasks, $25.
- **72 rejected**: a dark theme. The viewer is for you only, its colours
  are placeholders, and a dark map background needs extra work.

### New idea, waiting to be scored

- **73, browser smoke test for `/map`**, raised by the planner: a test
  that loads the map and fails on map errors or a missing map drawing.
  About 11 queued map tasks change the same map file, and today's tests
  cannot see the map draw.

## 4. Up next

No task is approved with its dependencies done, so the next pass builds
nothing until you reply to section 2.

- **If you approve 207**, it is built first: the Playwright setup. Tested
  by: the exact tool version is pinned; `npm --prefix web run e2e` passes
  with no database settings and shows the "fixture" sample data; one
  browser at a time, no retries; the normal test run does not load the
  browser tool.
- **Then 209**, two Explore browser tests that must catch the two bugs
  fixed in task 110: ticking a filter keeps your scroll position (within
  50 px) and focus; choosing a bar keeps the rows in view. Each test is
  shown to fail when its fix is undone locally, and the suite passes 3
  runs in a row.
- **Then 210**, Back and Forward restore the filters in both the link and
  the ticked boxes, and paging (with the page size set to 20) shows 12
  rows from row 21 on page 2. Also 3 green runs in a row.
- **If you approve 188**, it closes opportunity 62: choosing a cafe moves
  the map to it at a zoom where it leaves its group.

The next accepted ideas to plan, in rank order: **65** a cafe list beside
the map (cap 15, $40), **66** filter chips for wifi, outlets, open late
(cap 10, $25), **63** hover names (cap 6, $15), **71** "Back to list"
link (cap 10, $25), **67** maps and directions links (cap 6, $15), and
**28** match reviews with no candidate cafe (cap 10, $25).

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for
comparing features. **They are not a bill**: the factory runs on a
subscription, and the figure ignores caching discounts, so it reads high.
The orchestrator's own tokens and checks are not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 12-08 to 12-09, 21 runs: opportunities 24, 28, 37, 39, 8 | about 9 h 30 min | 13,118,346 | $109.81 |
| 12-10 to 12-17, 47 idle passes (waiting on your decisions) | seconds each | 0 | $0 |
| 12-17 20:22 Build 173 and 174, report | about 3 h 14 min, of which about 1 h 45 min paused | 1,396,541 | $7.82 |
| 12-18 00:21 to 01:10, pass 1: evaluate 62 to 67, plan 43, build 194 and 195, report | about 47 min | 1,717,186 | $9.61 |
| 12-18 04:22 to 05:01, pass 2: evaluate 68 and 69, plan 62, build 201 and 202, report | about 39 min | 1,070,602 | $5.99 |
| 12-18 08:22 Evaluate 71 and 72 | 1 min 37 s | 150,249 | $0.84 |
| 12-18 08:23 Refresh code map, plan 44 | 6 min 29 s | 183,898 | $1.03 |
| 12-18 08:30 Build 208 | about 11 min | 319,753 | $1.79 |
| **Total** | about 14 h 30 min | 17,956,575 | **$136.90** |

The 08:30 build figure excludes this report, which is still being
written.

Inside task 208 (about 10 min): writing tests $0.64, build $0.46,
review $0.40, comment fix $0.29.

Per opportunity so far:

- **Browser tests (44), open: $2.79** of its $40 cap, including its
  scoring and planning; 1 of 4 tasks built.
- **"Show on map" links (62), open: $4.63** of its $15 cap; 1 criterion
  left (task 188).
- **Plain-words rule names (43), closed: $5.97** of its $15 cap.
- **Cafe map (8), closed: $16.89** of its $80 cap.
- **Data viewer (24), closed: $66.80** of its $100 cap.
- **By-source view (37), closed: $5.79**; **unlinked mention filters
  (39), closed: $7.03**.
- **Scoring ideas 71 and 72: $0.84** ($0.37 and $0.47).
- **Reports, code maps and earlier scoring:** the rest of the total.
