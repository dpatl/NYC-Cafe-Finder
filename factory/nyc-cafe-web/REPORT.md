# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-08, second report of the day. It covers the pass that ran from
16:18 to 17:14 UTC: the app frame finally merged, and two more tasks were built
and merged. Numbers were read live from Supabase at about 17:15 UTC.

## 1. Where the product stands

**There is still no user-facing app.** You can now start the app with one
command (`npm --prefix web run viewer`) and see a header with three links
(Cafes, Conflicts, Explore), but all three pages are placeholders. No page
reads any data yet.

What exists underneath, as of today:

- **The app frame** (`web/`): Next.js app, placeholder colours and type, lint,
  type check and test commands.
- **A committed sample of real data** (the "fixture"): 43 cafes, 65 mentions,
  35 documents, 5 creators and 9 cafe identity checks, in one 137 KB file. It
  lets the app and its tests run without your database key.
- **The data layer**: one place that loads the data, turns mentions into
  evidence rows (quote plus source link), and shows a plain-words error page
  when the data source is set wrong.

What is not built: the cafe list, the cafe detail page, conflict flags, the
Explore chart, and reading live data. The product being built first is a
read-only **data viewer for you, the owner**; the public map (opportunity 8)
comes after it.

| What | Now | Morning report |
| --- | --- | --- |
| Front end tasks merged | 3 of 19 | 0 of 14 |
| Tasks approved and waiting their turn | 7 (105 to 111) | 9 |
| Tasks waiting for your approval | 9 | 4 |
| Tasks blocked | 0 | 1 |
| Automated tests in `web/` | 388 | 106 (unmerged) |
| Spent on the data viewer (list price, not a bill) | about $21.87 of a $60 cap | $9.06 |
| Tasks worked on the data viewer | 3 of a 20 task cap (19 tasks exist) | 1 |

**The task cap is not close.** The cap counts tasks the factory has worked on
(3 of 20), not tasks that exist. But 19 tasks exist: 11 planned and 8
follow-ups. If every draft is approved, the cap is reached before the last one.

The live data the viewer will show (maintained by the pipeline project,
`nyc-cafe-finder`) has not changed since this morning:

| Data | Count |
| --- | --- |
| Cafes | 4,648 |
| - marked work friendly | 272 |
| - flagged to skip in matching | 148 |
| - with at least one linked mention | 184 |
| Creators | 20 |
| Documents (posts, threads, articles) | 168 |
| Live cafe mentions | 541 (605 including 64 retired rows) |
| - linked to a cafe | 266 |
| - not linked to any cafe | 275 |
| - flagged for review | 415 |
| Evidence rows (one per mention per attribute) | 969 |
| Cafe identity checks waiting for a person | 4,868 |

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence. "Retired" means a newer extraction replaced the row.

Still true and still shaping the work: **a public key reads nothing.** Every
product table is locked, so the app sees zero rows without a private
server-side key. That is why everything so far runs on the fixture, and why
task 112 (live data) needs a decision from you.

## 2. Needs the owner

**Blocked:** nothing. The morning's blocker is gone: the pipeline project
removed the old test that forbade a `web/` folder (its task 122, PR #91), and
PR #86 merged.

**Drafts waiting for approval** (9). None of them stops the next pages from
being built. To take all the simple ones at once, reply **"approve 113, 114,
115, 124, 125, 126, 127"**.

Two need a decision, not just a yes:

- **Task 112, live data for the viewer.** Until this is done the viewer shows
  only the 43-cafe sample.
  1. How the local app reads live data: (a) a private key you put in
     `web/.env.local`, never committed, or (b) a read-only database role built
     by the pipeline project first. The plan recommends (a) now and (b) before
     anything is public. Option (a) needs you to supply the key yourself.
  2. Whether the viewer reads through dedicated database views. The plan
     recommends not now.
  Reply **"approve 112 as recommended"**, or say which option you want.
- **Task 123, Reddit comment links in the fixture.** The sample file holds 10
  links to individual Reddit comments. No username is in the file, but each
  link is one click from a named author. Reply **"123: keep the links"** (they
  are the evidence link the viewer shows) or **"123: strip the links"**.

The rest are plain approvals:

- **Task 125 (fix), "Try again" on the error page.** The button re-draws the
  page without asking the server again, so it can look dead. Found by the
  usability check of task 104. Reply **"approve 125"**.
- **Task 126 (fix), clearer error for a broken fixture.** A malformed sample
  file shows "Something went wrong" instead of naming the file and the bad
  field. Reply **"approve 126"**.
- **Task 127, type check fails on leftover files.** Seen twice while building
  task 104: stale generated files from an earlier run make the type check fail
  on a clean branch. Reply **"approve 127"**.
- **Task 124, a script to rebuild the fixture.** Rebuilding it is a manual
  copy today; one date was copied wrong during task 103 and caught only by a
  checksum. Reply **"approve 124"**.
- **Task 113, remove two one-off checks from the permanent tests.** They will
  fail the day you fill in `checks` (below). Reply **"approve 113"**.
- **Task 114, secret sweeps must never skip silently.** Thirteen tests skip
  without notice in a shallow checkout. Reply **"approve 114"**.
- **Task 115, show the current page in the menu, and a styled "not found"
  page.** Reply **"approve 115"**.

**The 20 task cap.** It counts tasks worked: 3 so far, 7 more approved. All 9
drafts would bring the total to 19, so one more follow-up after that would not
fit. Nothing to do now; if you want room for more follow-ups, reply
**"raise the task cap on opportunity 24 to 30"** (or another number).

**A setting only you change**

- `checks` in `factory/nyc-cafe-web/config.json` is still empty, so the
  factory runs the three commands by hand each time. Proposed: lint
  `npm --prefix web run lint`, typecheck `npm --prefix web run typecheck`, test
  `npm --prefix web test`. Reply **"set the checks as proposed"**. Best done
  after task 113.

**Inputs still missing from the front end brief** (not blocking)

- 3 to 5 websites whose look you like and 1 or 2 you dislike. Until then the
  app uses placeholder colours and type.
- The first five questions the viewer must answer for you.

**For information, no reply needed.** Opportunity 28, "show match reviews that
have no candidate cafe", was proposed by the factory. Of the 4,868 identity
checks, 3,529 name no candidate cafe, and the current data shape cannot hold
them. The factory will score it on a later pass.

## 3. Recent changes

Newest first. All three merged on 2026-12-08.

### Task 104: the data layer

- **What changed.** One loader, `getDataset()`, that reads the fixture by
  default and picks its source from the `CAFE_DATA_SOURCE` setting. Helpers
  that turn each mention into evidence rows (quote, source link, date) and
  format values for display. An error page that explains a data source problem
  in plain words. [PR #94](https://github.com/dpatl/NYC-Cafe-Finder/pull/94),
  18 files.
- **Why.** Opportunity 24 (data viewer), done criterion 5: the app must run on
  the fixture with no key. Every page task builds on this.
- **How it was tested.** 7 acceptance criteria, in brief: the loader returns
  the fixture's counts and the same object on a second call; a wrong setting
  gives an error naming the allowed values; evidence rows carry the right
  quote, link and date; an empty read names the locked-table cause; browser
  code cannot import the loader.
  - 388 automated tests pass (125 new). Before the code existed the tests were
    proven passable against a throwaway version, then that was discarded.
  - Real data: on the fixture the helpers give 85 evidence rows from 65
    mentions, matching an independent count.
  - Code review: 1 round, PASS, no must-fix. The reviewer ran a real build and
    confirmed that browser code importing the loader is rejected. One README
    wording nit, fixed.
  - Usability check: 1 round, PASS. The error page was read in a real browser
    at desktop and phone width; it shows no internals.
- **Effect on data.** None. No product table read or written.
- **Known gaps.**
  - No page calls the loader yet, so the error page cannot be reached until
    task 106.
  - "Try again" does not re-request the page: task 125 (draft).
  - A broken fixture shows the generic error: task 126 (draft).
  - Type check trips on stale generated files: task 127 (draft).
  - Under a production-style start the detailed error text is hidden; the
    documented run command is not affected. A note was added to task 106.
  - Three smaller notes were dropped by the three-per-task limit: no feedback
    when a retry fails again; the product name wraps at phone width; one file
    is server-only by convention only.

### Task 103: the fixture snapshot

- **What changed.** A committed sample of real rows (43 cafes, 65 live
  mentions, 35 documents, 5 creators, 9 pending identity checks; 137 KB), a
  strict description of the data's shape that rejects malformed rows, and a
  README with the exact read-only queries used.
  [PR #93](https://github.com/dpatl/NYC-Cafe-Finder/pull/93), 8 files.
- **Why.** Opportunity 24, done criterion 5. Cloud agents have no database
  key, so tests and the usability check need real-looking data in the repo.
- **How it was tested.** 7 acceptance criteria, in brief: the file passes the
  shape check; every link between rows resolves; the 7 known cafe and
  attribute pairs where posts disagree are present; every borough, category,
  source and sentiment appears; size limits hold; a privacy test finds no post
  text, phone numbers, account handles for Reddit and review posts, or keys.
  - 263 automated tests pass (157 new).
  - Real data: every one of the 157 fixture rows was matched against the live
    database by checksum, first by the builder and again by the reviewer. All
    23 live mentions of the 8 conflict cafes are in.
  - Code review: 1 round, PASS, no must-fix. One README nit, fixed.
  - No usability check: nothing a user sees changed.
- **Effect on data.** None. Only read-only queries were run.
- **Known gaps.**
  - Reddit comment links are kept: task 123 (draft, your decision).
  - Rebuilding the fixture is manual: task 124 (draft).
  - Identity checks with no candidate cafe do not fit the shape: opportunity
    28 (proposed), and a note on task 112.
  - Real rows had shapes the plan did not expect (4 mentions with older
    candidate records, 67 fractional scores); the shape check accepts them.

### Task 102: the app frame (merged after a 10 hour wait)

- **What changed.** The Next.js app in `web/`: header with three links, three
  placeholder pages, placeholder design tokens, basic interface parts, README,
  and lint, type check and test commands.
  [PR #86](https://github.com/dpatl/NYC-Cafe-Finder/pull/86).
- **Why.** Opportunity 24, done criteria 4 and 5. Every other task depends on
  it. It was built at 06:14 UTC but could not merge: an old pipeline test
  insisted no `web/` folder exist. The pipeline project replaced that test
  ([PR #91](https://github.com/dpatl/NYC-Cafe-Finder/pull/91)) and this merged
  at 16:24 UTC.
- **How it was tested.** 7 acceptance criteria (clean install, checks and
  build pass with no settings; menu links; documented run command; no
  committed settings file; no hard-coded colours; only `web/` changed). 106
  tests. Code review: 1 round, PASS. Usability check: 1 round of changes
  (starting the app wrote a stray file; fixed with a new test). Before
  merging, the branch was updated and re-checked: 106 web tests and 3,971
  pipeline tests pass.
- **Effect on data.** None.
- **Known gaps.** Tasks 113, 114, 115 (drafts). Nine smaller notes have no
  task; they are listed in the morning report (PR #87).

## 4. Up next

Four approved tasks are ready now. The factory builds at most 3 per pass.

1. **Task 106, cafe list page.** The first page you can actually use: each
   cafe's marks, with search, filters and pages of 50. Tested by: each filter
   narrows correctly and filters combine; 5,000 cafes page without error;
   missing marks show as "not set"; a filtered view reopens from its link; an
   unknown filter is ignored, not an error.
2. **Task 105, conflict rules.** Finds the three kinds of conflict. Tested by:
   exactly the 7 known pairs are flagged on the fixture; "Good" and "good" do
   not count as a disagreement; the later-dated value is labelled newer;
   scores below 80 of 100 count as low; 5,000 cafes finish in under a second.
3. **Task 107, cafe detail page.** The quotes and source links behind each
   mark. Tested by: every evidence row shows its quote and a working link;
   scores show as "94.12 / 100"; a cafe with no evidence says so; an unknown
   cafe gives "not found".
4. **Task 108, breakdown engine.** Counts by borough, category, source and so
   on. Tested by: counts add up; the rows behind each bar equal the bar's
   count for every field.

After those: task 109 (conflict badges, filter and Conflicts page; needs 105,
106, 107), task 110 (Explore page with a clickable bar chart; needs 106, 108),
task 111 (a full run of every page on the fixture, plus guards that the app
never writes and holds no secrets).

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for comparing
features. **They are not a bill**: the factory runs on a subscription, and the
figure ignores caching discounts, so it reads high. The orchestrator's own
tokens are not captured.

| Run (2026-12-08, UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 05:43 Evaluate opportunity 24 | 1 min 53 s | 70,901 | $0.79 |
| 05:45 Map and plan (brief plus 11 tasks) | 9 min 2 s | 186,389 | $2.09 |
| 05:54 Build task 102, first report | 27 min 18 s | 666,874 | $7.47 |
| 08:18 Nothing to build (102 blocked) | under 1 min | 0 | $0.00 |
| 12:18 Nothing to build (102 blocked) | under 1 min | 0 | $0.00 |
| 16:18 Merge 102, build 103 and 104 | about 56 min | 1,028,130 | $11.52 |
| **Total** | about 1 h 35 min | 1,952,294 | **$21.87** |

Inside the 16:18 run:

| Step | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Task 102: re-check and merge | 3 min 38 s | not captured | - |
| Task 103: write tests | 7 min 1 s | 125,798 | $1.41 |
| Task 103: build | 15 min 2 s | 250,634 | $2.81 |
| Task 103: code review | 3 min 14 s | 112,011 | $1.25 |
| Task 103: fix review nit | 1 min 9 s | 60,095 | $0.67 |
| Task 104: write tests | 6 min 47 s | 129,120 | $1.45 |
| Task 104: build | 3 min 54 s | 121,051 | $1.36 |
| Task 104: code review | 2 min 22 s | 88,410 | $0.99 |
| Task 104: fix review nit | 1 min 11 s | 60,303 | $0.68 |
| Task 104: usability check | 4 min 55 s | 80,708 | $0.90 |

Per task: 103 cost $6.14 (29 minutes), 104 cost $5.37 (21 minutes), 102 cost
$6.18 this morning. The 16:18 run's figures exclude this report's own cost,
which is recorded after the report is written. All $21.87 counts against
opportunity 24's $60 cap.
