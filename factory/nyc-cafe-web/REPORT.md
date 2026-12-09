# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-09 (second report today). It covers the unattended pass from
04:18 to 05:47 UTC: 11 ideas were scored, and the last two tasks of the data
viewer were built and merged. Numbers were read live from Supabase at about
05:50 UTC.

## 1. Where the product stands

**The data viewer is finished, and it can now read your live database.** It
is for you only and runs on your own computer. Start it with
`npm --prefix web run viewer`. It has four pages:

- **Cafe list** (`/cafes`): marks, search, filters, sort, conflict badges,
  pages of 50.
- **Cafe page** (`/cafes/<id>`): marks, quotes, source links, match details
  and a Conflicts panel.
- **Conflicts** (`/conflicts`): three tabs (posts disagree, doubt about which
  cafe is meant, newer contradicts older) and the mentions not linked to any
  cafe.
- **Explore** (`/explore`): a bar chart of counts by a chosen field; click a
  bar to see the rows behind it.

New this pass:

- **Live mode (task 112).** With a private key in `web/.env.local` the app
  reads your 4,648 cafes instead of the 43-cafe sample. Without it, the app
  still uses the sample. The header now says "fixture" or "live" with a time.
  **Nobody has run live mode against the real database yet**: the factory
  never holds your key. See section 2.
- **Safety run (task 111).** `npm --prefix web test` now also starts the app
  on the sample, opens 7 pages and checks each one. Two guards fail the tests
  if any code could write to the database or if anything shaped like a key is
  committed.

All five "done" conditions of the data viewer (opportunity 24) were checked
on the main branch and hold, so the opportunity was closed as done.

What is not built yet:

- **Anything public.** The public map (opportunity 8, rank 2) comes after the
  viewer improvements. Before anything is public, the pipeline project needs
  a read-only database role (proposed there as opportunity 52).
- **Phone layout.** The viewer is built for desktop. Explore draws no bars
  below about 414px wide (task 148, draft).
- **A loading message and a fast failure on a bad connection.** A live load
  takes a few seconds with no feedback (task 156), and an unreachable
  database makes each page wait about 7.6 seconds (task 154). Both are drafts.

| What | Now | Previous report (2026-12-09 02:20 UTC) |
| --- | --- | --- |
| Front end tasks merged | 11 | 9 |
| Tasks approved and waiting | 0 | 1 |
| Tasks waiting for your approval | 28 | 23 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the 7-page smoke run) | 1,547 | 1,383 |
| Data viewer tasks worked, of a 20 task cap | 11 | 9 |
| Cost tagged to the data viewer (list price, not a bill) | $66.80 of a $100 cap | $60.93 of $60 |

The live data (maintained by the pipeline project, `nyc-cafe-finder`) has not
changed since the previous report:

- **Cafes:** 4,648. 272 marked work friendly, 184 with at least one linked
  mention.
- **Sources:** 20 creators, 168 documents (posts, threads, articles).
- **Mentions:** 541 live (plus 64 retired rows). 266 linked to a cafe, 275
  not linked.
- **Cafe identity checks waiting for a person:** 4,868, of which 3,529 name
  no candidate cafe. Live mode leaves those 3,529 out by design.

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence. "Retired" means a newer extraction replaced the row.

## 2. Needs the owner

**Blocked tasks:** none.

**1. Do the first live run.** This is the one step only you can take.

1. Copy `web/.env.example` to `web/.env.local` (git ignores it).
2. Fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY` (a server-side key; a
   public key reads zero rows because every table is locked).
3. In the same file set `CAFE_DATA_SOURCE=supabase`.
4. Run `npm --prefix web run viewer` and open the cafe list.

You should see "live" in the header and 4,648 cafes. If something fails,
reply with the one-line message on screen (it never shows the key).

**2. Two drafts need a decision** (carried over):

- **Task 123, Reddit comment links in the sample.** 10 links to individual
  Reddit comments; no username in the file, but each is one click from a
  named author. Reply **"123: keep the links"** or **"123: strip the
  links"**.
- **Task 140, two posts tied for the newest date.** The plan recommends
  showing the tie and still marking a third, older value as older. Reply
  **"140: option b"** or **"140: keep as is"**.

**3. Twenty-six plain approvals wait.** The unattended pass approved none.
All belong to opportunity 24, which is now closed, so they are a backlog of
polish and fixes. Only 9 more fit under its 20 task cap; to approve more,
also reply **"raise the task cap on opportunity 24 to 40"**.

New this pass, from the two tasks just merged. Reply **"approve 151, 152,
153, 154, 155, 156"**:

- **151 (fix)** a stalled page can hang the smoke run forever; add a 30 s
  limit per page.
- **152** on a fresh checkout the smoke run fails with a raw error; print
  "run npm --prefix web ci" instead, and add a quick start to the README.
- **153** `npm test` builds the app twice; about 30 s wasted per check run.
- **154 (fix)** an unreachable database makes each page wait about 7.6 s,
  and the error page answers "OK" (HTTP 200) instead of an error code.
- **155** the header says "loaded" for the sample, which was really a
  snapshot; show New York time.
- **156** show "Loading cafe data..." during the few-second live load.

Carried over, described in earlier reports: **"approve 145, 146, 147, 148,
149, 150"** (page the Conflicts lists; badges link to the panel; long names
overflow; Explore at phone width; bigger bar targets; long quotes in the
Explore table), **"approve 137, 138, 139, 141, 142, 143, 144"** (accents in
search; better paging; skip reason without hovering; list values in any
order; tell candidate cafes apart; name the source links; neutral heading)
and **"approve 113, 114, 115, 124, 125, 126, 127"** (test clean-ups, a guard
that must not skip, menu and "not found" polish, a fixture rebuild script,
two error page fixes, the type check).

**4. A setting only you change.** `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs the
checks by hand each time. Proposed: `npm --prefix web run lint`,
`npm --prefix web run typecheck`, `npm --prefix web test`. Reply **"set the
checks as proposed"**.

**For information, no reply needed.**

- **Scored this pass:** 39 (filter and sort the unmatched mentions), 43
  (plain words for match rule names) and 44 (a real-browser test suite) were
  accepted. Eight were rejected (40 to 42, 45 to 49) as shortcuts to things
  the viewer already does, or as premature. A tie-break raised 37 and 39.
- **Ranking now:** 37, 8, 43, 39, 28, 44.
- **New proposals:** 51 here (live data status: reload, row counts, a
  connection check). On the pipeline project: 50 (a CI job for `web/`) and
  52 (a read-only database role for the viewer). They will be scored on a
  later pass.
- **Still missing from the front end brief** (not blocking): websites whose
  look you like or dislike; the first five questions the viewer must answer.

## 3. Recent changes

Newest first. Both merged on 2026-12-09. Tasks 108 to 110 are described in
the earlier report of today (PR #105), tasks 102 to 107 in the reports of
2026-12-08.

### Task 112: live data for the viewer

- **What changed.** A new data source reads the five tables the viewer needs
  (cafes, live mentions, documents, creators, identity checks that name a
  candidate) 1,000 rows at a time, using a key in `web/.env.local`. One small
  module is the only code that talks to the database, and it can only read.
  The header shows "fixture" or "live" with a time; the README explains live
  mode. [PR #107](https://github.com/dpatl/NYC-Cafe-Finder/pull/107), 18
  files.
- **Why.** Opportunity 24, condition 4: you run the viewer on live data with
  one command, with no writes and no secret in the repo. You chose the
  approach on 2026-12-09: a local private key now, no database views.
- **How it was tested.** 8 acceptance criteria, in brief: 2,500 fake cafes
  load in three pages of 1,000 and stop at the short page; only named columns
  are read (never post bodies or phone numbers); an empty result says the key
  is likely wrong; a missing key names the variable and file; an error never
  shows the key; the database library is used in one place only; no key in
  the change.
  - 1,547 automated tests pass, plus the 7-page smoke run. Tests use a fake
    database, never the network.
  - Code review: PASS on the first round. The reviewer checked the real
    request shape and that every column read exists in the live tables.
  - Usability check, round 1: **changes asked.** At phone width the new
    header label pushed the page to 430-507px and cut off the menu; a bad
    database address showed a doubled message with program internals.
  - Fix: the header wraps; each bad address shows one plain line.
    Re-check: PASS at 320, 375 and 768px wide; no key and no internals shown.
  - **Not verified against the real database**, by design: that is your
    first live run (section 2).
- **Effect on data.** None. The viewer only reads.
- **Known gaps.**
  - Slow failure on an unreachable database: task 154 (draft).
  - "Loaded" wording for the sample; time zone: task 155 (draft).
  - No loading message: task 156 (draft).
  - Logged but not given a task (three-per-task limit): reading in pages
    without a fixed snapshot can miss or repeat a row if data changes during
    a load (matters before anything is public); header fit at 768px; a real
    phone-width check (covered by opportunity 44).

### Task 111: safety run and guards

- **What changed.** A smoke run builds the app, starts it on the sample with
  no database settings, opens 7 pages, checks each one, and always stops the
  server. A no-write guard and a no-secret guard run in the tests. The web
  README was finished.
  [PR #106](https://github.com/dpatl/NYC-Cafe-Finder/pull/106), 10 files.
- **Why.** Opportunity 24, conditions 4 and 5: one documented command, no
  writes, no secrets, and the whole app works on the sample.
- **How it was tested.** 7 acceptance criteria, in brief: the run passes with
  no key present and fails if a page errors; each page shows its expected
  text (a known cafe shows "outlets", a bad id gives "not found"); no server
  is left running; each guard passes on the repo and fails on a planted
  example; the factory settings file is unchanged.
  - Checks from a clean build: tests, then 7 of 7 pages OK.
  - Code review: PASS on the first round. The reviewer forced a page error on
    the real app: the run failed and the server stopped.
  - Usability check: PASS on the first round, following the README from a
    fresh copy of the repo.
- **Effect on data.** None.
- **Known gaps.**
  - No time limit per page: task 151 (draft).
  - Raw error on a fresh checkout before install: task 152 (draft).
  - App built twice per test run: task 153 (draft).
  - The secret guard can skip when no base branch is found: noted on task
    114 (draft).
  - Logged but not given a task: the smoke run should ignore values in
    `.env.local`; the no-write guard could be narrower.

## 4. Up next

No approved task is waiting, so the next pass plans before it builds.

1. **Opportunity 37, by-source view of a cafe's evidence** (rank 1, next to
   plan; cap 10 tasks, $25). Why: 308 of the 529 evidence rows linked to a
   cafe (58%) are one quote repeated under another attribute, so today's page
   makes the evidence look thicker than it is. It will be tested by: a
   switch between "By attribute" and "By source" kept in the address; on
   sample cafe 739 exactly 2 source cards, each with title, type, creator,
   date and one link (today 11 links to the same 2 posts); each quote shown
   once with all the attributes it supports. The plan comes to you as drafts.
2. **Opportunity 8, the public map** (rank 2). Waits on a read-only database
   role from the pipeline project.
3. **Opportunity 43, plain words for match rule names** (rank 3). 19 of 22
   rule codes show raw today. Tested by one label per code, all 22 covered.
4. **Opportunity 39, filter and sort the unmatched mentions** (rank 4). 148
   of the 275 unmatched mentions have a candidate cafe but are mixed in with
   127 that do not. Tested by filters kept in the address and a score sort
   whose first page has no zero-score row on live data.

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for comparing
features. **They are not a bill**: the factory runs on a subscription, and the
figure ignores caching discounts, so it reads high. The orchestrator's own
tokens are not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 12-08 05:43 Evaluate opportunity 24 | 1 min 53 s | 70,901 | $0.79 |
| 12-08 05:45 Map and plan (brief plus 11 tasks) | 9 min 2 s | 186,389 | $2.09 |
| 12-08 05:54 Build task 102, first report | 27 min 18 s | 666,874 | $7.47 |
| 12-08 08:18 and 12:18 Nothing to build | under 1 min each | 0 | $0.00 |
| 12-08 16:18 Merge 102, build 103 and 104, report | 62 min 46 s | 1,154,958 | $12.94 |
| 12-08 20:17 Evaluate opportunity 28 | 1 min 26 s | 79,760 | $0.89 |
| 12-08 20:19 Build 106, 105 and 107, report | 85 min 19 s | 1,535,933 | $17.20 |
| 12-09 00:18 Evaluate opportunities 33 to 38 | 5 min 41 s | 451,196 | $5.05 |
| 12-09 00:23 Build 108, 109 and 110, report | 117 min | 2,343,702 | $26.25 |
| 12-09 04:18 Evaluate opportunities 39 to 49 | 13 min 46 s | 871,481 | $4.88 |
| 12-09 04:32 Build 111 and 112 | 75 min | 1,049,135 | $5.88 |
| **Total** | about 6 h 40 min | 8,410,329 | **$83.44** |

The 12-09 00:23 figure now includes its report ($1.75). The 12-09 04:32
figure excludes this report, which is still being written.

Inside the 12-09 04:32 run:

| Task | Time | Tokens | Cost (list price) | Largest steps |
| --- | --- | --- | --- | --- |
| 111 safety run and guards | 29 min 50 s | 375,174 | $2.10 | writing tests $0.69, build $0.54, review $0.46 |
| 112 live data | 43 min 56 s | 673,961 | $3.77 | build and fix $1.17, writing tests $1.04, two usability checks $1.00 |

Why this pass looks cheap: from this pass on, the work was done by a model
whose list price is half the earlier one ($4 in / $20 out per million tokens,
against $8 / $40). Token use per task was also at the low end (375,174 and
673,961, against 400,897 to 1,010,480 for tasks 108 to 110). Task 112's
usability round (fix and re-check) cost about $0.99 of its $3.77.

Per opportunity so far:

- **Data viewer (24), closed: $66.80** of its $100 cap, for 11 tasks plus
  evaluating and planning.
- **Scoring ideas 28 and 33 to 49: $10.48**, between $0.38 and $0.93 each.
- **Reports and tie-breaks: $6.16**, not tagged to an opportunity.
