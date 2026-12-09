# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-09 (fourth report today). It covers the unattended pass from
12:18 to 13:09 UTC: three ideas were scored and turned down, one feature
(filter and sort the unlinked mentions) was planned, built in three tasks
and merged. Numbers were read live from Supabase at about 13:15 UTC.

## 1. Where the product stands

**The data viewer is finished and can read your live database.** It is for
you only and runs on your own computer: `npm --prefix web run viewer`. It has
four pages:

- **Cafe list** (`/cafes`): marks, search, filters, sort, conflict badges,
  pages of 50.
- **Cafe page** (`/cafes/<id>`): marks, quotes, source links, match details,
  a Conflicts panel and a "By attribute" / "By source" switch.
- **Conflicts** (`/conflicts`): posts that disagree, doubt about which cafe
  is meant, newer contradicting older, and mentions not linked to a cafe.
  **New:** the unlinked list can now be filtered and sorted.
- **Explore** (`/explore`): a bar chart of counts by a chosen field; click a
  bar to see the rows behind it.

New this pass: **filters on the unlinked mentions (tasks 163 to 165).** On
the "not linked to a cafe" tab you can pick a match rule and a source type
(each option shows its count), hide the mentions with no candidate cafe, and
sort by match score, best first. The count line says how many are shown
("10 of 28 mentions"). Your choice is kept in the address, so paging, Back
and bookmarks keep it. On the live data, hiding "no candidate" leaves 148 of
the 275 unlinked mentions: the ones you can actually act on. Opportunity 39
is closed as done.

What is not built yet: anything public (the map, opportunity 8, waits on a
read-only database role from the pipeline project, its opportunity 52);
plain words for match rule codes such as `review_no_hint` (opportunity 43);
phone layout (drafts 148, 160, 162); and a live run against the real
database, which only you can do (section 2).

| What | Now | Previous report (08:55 UTC) |
| --- | --- | --- |
| Front end tasks merged | 16 | 13 |
| Tasks approved and waiting | 0 | 0 |
| Tasks waiting for your approval | 35 | 32 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the 7-page smoke run) | 1,924 | 1,655 |
| Cost tagged to opportunity 39 (list price, not a bill) | $7.03 of $25 cap | $0.41 (scoring only) |

The live data (kept by the pipeline project, `nyc-cafe-finder`) has not
changed since the previous report; the last mention update was 2026-12-02.

- **Cafes:** 4,648. Sources: 20 creators, 168 documents (posts, threads,
  articles).
- **Mentions:** 541 live (plus 64 retired rows). 266 linked to a cafe, 275
  not linked. Of the 275: 127 have no candidate cafe, 58 have a candidate
  but no location hint, 37 are chains, 28 are ambiguous, 21 give only a
  borough, 4 other.
- **Cafe identity checks waiting for a person:** 4,868, of which 3,529 name
  no candidate cafe.

A "mention" is one post saying something about one cafe, with its quote.
"Retired" means a newer extraction replaced the row.

## 2. Needs the owner

**Blocked tasks:** none.

**1. Do the first live run** (carried over; only you can do it).

1. Copy `web/.env.example` to `web/.env.local` (git ignores it).
2. Fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY` (a server-side key; a
   public key reads zero rows because every table is locked).
3. In the same file set `CAFE_DATA_SOURCE=supabase`.
4. Run `npm --prefix web run viewer` and open the cafe list.

You should see "live" in the header and 4,648 cafes. Also open
`/conflicts?tab=identity_doubt&hide=no_candidates&sort=score`: it should
say "148 of 275". If something fails, reply with the one-line message on
screen (it never shows the key).

**2. Two drafts need a decision** (carried over):

- **Task 123, Reddit comment links in the sample.** 10 links to individual
  Reddit comments; no username in the file, but each is one click from a
  named author. Reply **"123: keep the links"** or **"123: strip the
  links"**.
- **Task 140, two posts tied for the newest date.** The plan recommends
  showing the tie and still marking a third, older value as older. Reply
  **"140: option b"** or **"140: keep as is"**.

**3. Thirty-three plain approvals wait.** The unattended pass approves only
clear, planned work, so follow-ups stay drafts until you reply.

New this pass, from task 165 (they fit under opportunity 39's cap: 6 of 10
tasks). Reply **"approve 166, 167, 168"**:

- **166** when no mention matches, the "No mention matches these filters."
  line sits by the heading, away from the "Clear filters" link; put them
  together.
- **167** pressing Apply writes empty values into the address
  (`?rule=&source=&sort=as_listed`); make it the short, clean link.
- **168 (fix)** the menus offer any rule or source found in the data, but
  the address only accepts lower-case letters, digits and `_`; never offer a
  value that would then be silently ignored. Every live value fits today.

Carried over, from opportunity 37 (by-source view). Reply **"approve 159,
160, 161, 162"**: a test that failed once and passed on rerun; the switch
is hard to find and small to tap on phones; label the sentiment word; the
Mentions table is cut off on phones.

Carried over, from the closed data viewer (opportunity 24), each
described in earlier reports: **"approve 151, 152, 153, 154, 155, 156"**,
**"approve 145, 146, 147, 148, 149, 150"**, **"approve 137, 138, 139, 141,
142, 143, 144"** and **"approve 113, 114, 115, 124, 125, 126, 127"**. Only 9
more fit under its 20 task cap; to approve more, also reply **"raise the
task cap on opportunity 24 to 40"**.

**4. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs the
checks by hand each time. Proposed: `npm --prefix web run lint`,
`npm --prefix web run typecheck`, `npm --prefix web test`. Reply **"set the
checks as proposed"**.

**For information, no reply needed.**

- **Scored this pass, all rejected** (small gain for one user):
  53 keep the "By source" choice between cafes (saves one click);
  54 counts and sorting on source cards (73% of cafes have one card, and
  cards are already newest first); 55 full video captions (only 16 cafes
  affected).
- **Ranking now:** 8 (public map), 43 (plain words for match rules), 28
  (identity checks with no candidate), 44 (a real-browser test suite).
- **New proposals, to be scored on a later pass:** 56 apply the filters as
  soon as a control changes; 57 show active filters as removable chips; 58
  the same counts and "Clear filters" on the other lists.

## 3. Recent changes

Newest first. All three merged on 2026-12-09. Tasks 157 and 158 are
described in the previous report (PR #112), tasks 111 and 112 in PR #108,
tasks 108 to 110 in PR #105, tasks 102 to 107 in the reports of 2026-12-08.

### Task 165: filter and sort controls on the unlinked list

- **What changed.** A filter form on the "not linked" tab of `/conflicts`:
  rule, source type, "hide no candidate", and sort by score. The count line
  shows the filtered total; an empty result shows a message and a "Clear
  filters" link; Previous and Next keep the filters. The new address
  options are documented in `web/README.md`.
  [PR #116](https://github.com/dpatl/NYC-Cafe-Finder/pull/116), 10 files.
- **Why.** Opportunity 39: 127 of the 275 unlinked mentions (46%) have no
  candidate cafe, 125 of them at score 0, and they buried the 148 you can
  act on in an unsorted list of 50 per page.
- **How it was tested.** 9 acceptance criteria, in brief: rule plus source
  gives 10 rows and "10 of 28 mentions" on the sample; score sort puts #86
  first and never rises; hiding gives "15 of 28"; a filter that matches
  nothing shows the message and a working "Clear filters"; an unknown rule
  shows the full list; paging over 120 made-up mentions keeps the filters
  and covers every row once; every control has a label; other tabs are
  unchanged.
  - 87 new tests; 1,924 tests pass in total, plus the smoke run.
  - Code review: PASS on the first round. The reviewer checked the live
    data: every rule and source value fits the address format.
  - Usability check, round 1: CHANGES. After the browser's Back button the
    form kept the old choice while the list showed everything. Fixed by
    telling the browser not to restore the form; round 2 PASS, with Back
    and Forward, keyboard only, and no sideways scroll at phone width.
  - Paging was not seen in a real browser: the sample has only 28 rows.
- **Effect on data.** None. The viewer only reads.
- **Known gaps.** Tasks 166, 167 and 168 (drafts, section 2). Logged
  without a task (three-per-task limit): tab order puts sort before hide;
  the app has no dark theme (older than this task); a bigger sample to see
  paging in a browser; the "skip to list" link counts all doubts.

### Task 164: filter choices kept in the address

- **What changed.** The `/conflicts` address now carries `rule`, `source`,
  `hide=no_candidates` and `sort=score`, always written in the same order
  with defaults left out. Odd values (capitals, spaces, `<x>`, over 64
  characters) are ignored. No screen change on its own.
  [PR #115](https://github.com/dpatl/NYC-Cafe-Finder/pull/115), 2 files.
- **Why.** Opportunity 39, condition 1: the choice must survive paging,
  Back and a shared link.
- **How it was tested.** 6 acceptance criteria, in brief: a full address
  reads back exactly; bad values fall back to the defaults; old links are
  unchanged; all 32 combinations round-trip to the same values.
  - 131 new tests; 1,837 in total plus the smoke run, all passing. Code
    review: PASS on the first round, with two notes handed to task 165.
    No usability check (nothing visible).
- **Effect on data.** None.
- **Known gaps.** None open.

### Task 163: the filter, sort and count logic

- **What changed.** A new building block joins every unlinked mention to
  its post, counts them by rule and source, filters and sorts them (score
  best first, empty scores last, ties by id), never changing its input. No
  screen change on its own.
  [PR #114](https://github.com/dpatl/NYC-Cafe-Finder/pull/114), 4 files.
- **Why.** Opportunity 39, conditions 2, 3 and 5: score sort and hiding the
  "no candidate" rows, tested on the sample data.
- **How it was tested.** 7 acceptance criteria, in brief: 28 sample rows in
  order; exact counts per rule (13, 13, 1, 1) and source (11 video, 10
  Reddit, 7 blog); filters give 13, 11, 10 and 15 rows; the first eight by
  score are all 100 and the ninth is 91.
  - 51 new tests; 1,706 in total plus the smoke run. Code review: PASS on
    the first round. No usability check (nothing visible).
- **Effect on data.** None.
- **Known gaps.** None open.

## 4. Up next

No approved task is waiting, so the next pass plans before it builds.

1. **Opportunity 8, the public map** (rank 1; cap 12 tasks, $40). Why: no
   one but you can use the product yet, and 4,458 cafes have coordinates.
   It needs a read-only database role from the pipeline project before
   anything goes public. Acceptance criteria are set at planning.
2. **Opportunity 43, plain words for match rule names** (rank 2; cap 6
   tasks, $15). 19 of 22 rule codes show raw, now also in the new filter
   menu. Tested by one label per code, all 22 covered.
3. **Opportunity 28, identity checks with no candidate** (rank 3). 3,529 of
   4,868 waiting checks name no cafe; the plan is to show them as "no
   candidate found".

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for
comparing features. **They are not a bill**: the factory runs on a
subscription, and the figure ignores caching discounts, so it reads high.
The orchestrator's own tokens are not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 12-08, 7 runs: evaluate 24 and 28, plan, build 102 to 107, reports | about 3 h 10 min | 3,694,815 | $41.38 |
| 12-09 00:18 Evaluate opportunities 33 to 38 | 5 min 41 s | 451,196 | $5.05 |
| 12-09 00:23 Build 108, 109 and 110, report | 117 min | 2,343,702 | $26.25 |
| 12-09 04:18 Evaluate opportunities 39 to 49 | 13 min 46 s | 871,481 | $4.88 |
| 12-09 04:32 Build 111 and 112, report | 82 min | 1,164,945 | $6.53 |
| 12-09 08:18 Evaluate opportunity 51 | 58 s | 81,059 | $0.45 |
| 12-09 08:19 Map and plan opportunity 37 | 5 min 34 s | 193,056 | $1.08 |
| 12-09 08:24 Build 157 and 158, report | 30 min | 791,730 | $4.44 |
| 12-09 12:18 Evaluate opportunities 53 to 55 | 2 min 36 s | 202,400 | $1.13 |
| 12-09 12:20 Map and plan opportunity 39 | 6 min 52 s | 205,354 | $1.15 |
| 12-09 12:27 Build 163, 164 and 165 | 41 min 16 s | 976,602 | $5.47 |
| **Total** | about 8 h 15 min | 10,976,340 | **$97.81** |

The 12-09 08:24 figure now includes its report ($0.55). The 12-09 12:27
figure excludes this report, which is still being written.

Inside the 12-09 12:27 run:

| Task | Time | Tokens | Cost (list price) | Largest steps |
| --- | --- | --- | --- | --- |
| 163 filter, sort and count logic | 10 min 38 s | 231,931 | $1.30 | writing tests $0.52, review $0.41, build $0.37 |
| 164 filter choices in the address | 10 min 2 s | 222,339 | $1.25 | writing tests $0.45, build $0.42, review $0.37 |
| 165 filter form on the page | 20 min 17 s | 522,332 | $2.93 | writing tests $0.79, build $0.62 plus $0.32 for the Back fix, usability $0.43 plus $0.35 re-check, review $0.41 |

The one usability round on task 165 added $0.67 (fix and re-check).

Per opportunity so far:

- **Data viewer (24), closed: $66.80** of its $100 cap, for 11 tasks plus
  evaluating and planning.
- **By-source view (37), closed: $5.79** of its $25 cap, for 2 tasks.
- **Unlinked mention filters (39), closed: $7.03** of its $25 cap, for 3
  tasks ($5.47) plus scoring ($0.41), mapping ($0.58) and planning ($0.57).
- **Scoring other ideas (28, 33 to 36, 38, 40 to 49, 51, 53 to 55):
  $10.83**, between $0.36 and $0.93 each.
- **Reports and tie-breaks: $7.36**, not tagged to an opportunity.
