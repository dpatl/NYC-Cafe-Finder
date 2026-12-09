# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-09 (third report today). It covers the unattended pass from
08:18 to 08:52 UTC: one idea was scored, one feature (the by-source view of a
cafe's evidence) was planned, built in two tasks and merged. Numbers were read
live from Supabase at about 08:55 UTC.

## 1. Where the product stands

**The data viewer is finished and can read your live database.** It is for
you only and runs on your own computer: `npm --prefix web run viewer`. It has
four pages:

- **Cafe list** (`/cafes`): marks, search, filters, sort, conflict badges,
  pages of 50.
- **Cafe page** (`/cafes/<id>`): marks, quotes, source links, match details
  and a Conflicts panel. **New:** a "By attribute" / "By source" switch.
- **Conflicts** (`/conflicts`): posts that disagree, doubt about which cafe
  is meant, newer contradicting older, and mentions not linked to a cafe.
- **Explore** (`/explore`): a bar chart of counts by a chosen field; click a
  bar to see the rows behind it.

New this pass: **the by-source view (tasks 157 and 158).** On a cafe page,
"By source" shows one card per post or article, with its title, type,
author, date and one link, and each quote only once with every attribute it
backs. Before, one sentence was repeated under each attribute. Example:
sample cafe 739 now shows 2 source cards and 2 links instead of 11 links to
the same 2 articles. The choice is kept in the address (`?view=source`), so
it survives Back and can be bookmarked. The old view is unchanged and is
still the default. Opportunity 37 is closed as done.

What is not built yet:

- **Anything public.** The public map (opportunity 8, now rank 1) needs a
  read-only database role from the pipeline project first (opportunity 52
  there).
- **Phone layout** (drafts 148, 160, 162), a loading message (156) and a
  fast failure on a bad connection (154).
- **A live run against the real database**: only you can do it (section 2).

| What | Now | Previous report (05:50 UTC) |
| --- | --- | --- |
| Front end tasks merged | 13 | 11 |
| Tasks approved and waiting | 0 | 0 |
| Tasks waiting for your approval | 32 | 28 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the 7-page smoke run) | 1,655 | 1,547 |
| Cost tagged to opportunity 37 (list price, not a bill) | $5.79 of $25 cap | $0.83 (scoring only) |

The live data (kept by the pipeline project, `nyc-cafe-finder`) has not
changed since the previous report:

- **Cafes:** 4,648 (272 work friendly, 184 with a linked mention). Sources:
  20 creators, 168 documents (posts, threads, articles).
- **Mentions:** 541 live (plus 64 retired rows). 266 linked to a cafe, 275
  not linked.
- **Cafe identity checks waiting for a person:** 4,868, of which 3,529 name
  no candidate cafe (live mode leaves those out by design).

A "mention" is one post saying something about one cafe, with the exact
quote kept as evidence. "Retired" means a newer extraction replaced the row.

## 2. Needs the owner

**Blocked tasks:** none.

**1. Do the first live run** (carried over; only you can do it).

1. Copy `web/.env.example` to `web/.env.local` (git ignores it).
2. Fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY` (a server-side key; a
   public key reads zero rows because every table is locked).
3. In the same file set `CAFE_DATA_SOURCE=supabase`.
4. Run `npm --prefix web run viewer` and open the cafe list.

You should see "live" in the header and 4,648 cafes. Also open any cafe and
try "By source". If something fails, reply with the one-line message on
screen (it never shows the key).

**2. Two drafts need a decision** (carried over):

- **Task 123, Reddit comment links in the sample.** 10 links to individual
  Reddit comments; no username in the file, but each is one click from a
  named author. Reply **"123: keep the links"** or **"123: strip the
  links"**.
- **Task 140, two posts tied for the newest date.** The plan recommends
  showing the tie and still marking a third, older value as older. Reply
  **"140: option b"** or **"140: keep as is"**.

**3. Thirty plain approvals wait.** The unattended pass approves only
clear, planned work, so follow-ups stay drafts until you reply.

New this pass, from tasks 157 and 158 (all fit under opportunity 37's cap of
10 tasks). Reply **"approve 159, 160, 161, 162"**:

- **159 (fix)** one test that checks no file talks to the database failed
  once and passed on rerun; find the cause and make it reliable.
- **160** on a phone the new switch sits about 1,580px down the page and its
  links are 25px tall; make it easy to find and at least 44px to tap.
- **161** each quote in the by-source view shows a bare word such as
  "positive"; label it "Sentiment".
- **162** on a phone the Distance column of the Mentions table is cut off.

Carried over, from the closed data viewer (opportunity 24). Only 9 more fit
under its 20 task cap; to approve more, also reply **"raise the task cap on
opportunity 24 to 40"**. Described in earlier reports:
**"approve 151, 152, 153, 154, 155, 156"** (page time limit in the smoke
run; clear message on a fresh checkout; build once per test run; fast
failure on an unreachable database; time zone in the header; loading
message), **"approve 145, 146, 147, 148, 149, 150"** (page the Conflicts
lists; badges link to the panel; long names; Explore on phones; bigger bar
targets; long quotes in Explore), **"approve 137, 138, 139, 141, 142, 143,
144"** (accents in search; better paging; skip reason without hovering; list
values in any order; tell candidate cafes apart; name the source links;
neutral heading) and **"approve 113, 114, 115, 124, 125, 126, 127"** (test
clean-ups, a guard that must not skip, menu and "not found" polish, a sample
rebuild script, two error page fixes, the type check).

**4. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs the
checks by hand each time. Proposed: `npm --prefix web run lint`,
`npm --prefix web run typecheck`, `npm --prefix web test`. Reply **"set the
checks as proposed"**.

**For information, no reply needed.**

- **Scored this pass:** 51 (live data status: reload, row counts, a
  connection check) was rejected. The header already shows live or sample
  with a time, missing or wrong keys already get a clear message, and drafts
  154 to 156 cover the rest. The data has not changed in a week.
- **Ranking now:** 8 (public map), 43 (plain words for match rules), 39
  (filter the unmatched mentions), 28 (identity checks with no candidate),
  44 (a real-browser test suite).
- **New proposals, to be scored on a later pass:** 53 keep the "By source"
  choice when moving between cafes; 54 counts and sorting on source cards;
  55 full video captions behind a "more" control (many titles stop at 200
  characters).

## 3. Recent changes

Newest first. Both merged on 2026-12-09. Tasks 111 and 112 are described in
the previous report (PR #108), tasks 108 to 110 in the first report of today
(PR #105), tasks 102 to 107 in the reports of 2026-12-08.

### Task 158: "By attribute" / "By source" switch on the cafe page

- **What changed.** The cafe page gets a two-link switch. "By source" shows
  one card per document (title or "Open source", type, author, date,
  exactly one link) and each distinct quote once, with every attribute and
  value it supports. The choice is kept in the address. The old view's code
  is untouched. [PR #111](https://github.com/dpatl/NYC-Cafe-Finder/pull/111),
  4 files.
- **Why.** Opportunity 37: 308 of the 529 evidence rows linked to a cafe
  (58%) are one quote repeated under another attribute, so the page made the
  evidence look thicker than it is.
- **How it was tested.** 9 acceptance criteria, in brief: the switch marks
  the current view and an unknown value falls back to "By attribute"; cafe
  739 shows exactly 2 cards with their exact titles, and 2 links against 11;
  the "since Felix Roasting closes at 5 pm" sentence appears once, carrying
  Opens, Closes and Open late; a missing title or unsafe link shows a safe
  fallback; marks, conflicts and mentions are identical in both views.
  - 45 new page tests; 1,655 tests pass in total, plus the 7-page smoke run.
  - One test had wrong sample data (a blank quote falls back to the
    mention's own quote). The test writer fixed the data without changing
    any check.
  - Code review: PASS on the first round. The reviewer also checked the live
    data: 66 documents have linked mentions, none with a blank title or a
    non-web link.
  - Usability check: PASS on the first round, in a real browser at 1280 and
    375px, on 4 cafes, with keyboard and Back. No errors and no sideways
    scroll. A cafe with no evidence hides the switch.
- **Effect on data.** None. The viewer only reads.
- **Known gaps.**
  - Switch hard to find and small to tap on phones: task 160 (draft).
  - Sentiment word has no label: task 161 (draft).
  - Mentions table cut off on phones: task 162 (draft).
  - Logged but not given a task (three-per-task limit): reuse already
    computed rows instead of working them out twice; add a sample quote with
    a line break (the browser check could not test one).

### Task 157: grouping a cafe's evidence by source

- **What changed.** A new building block regroups a cafe's evidence rows by
  document, then by distinct quote, and reads the `view` value from the
  address. No screen change on its own.
  [PR #110](https://github.com/dpatl/NYC-Cafe-Finder/pull/110), 2 files.
- **Why.** Opportunity 37, conditions 3 and 4: each quote once with all its
  attributes, and no evidence row lost or doubled.
- **How it was tested.** 9 acceptance criteria, in brief: cafe 739 gives
  exactly 2 cards with 4 and 2 quote groups; for every sample cafe the
  number of cards equals the number of documents and every (mention,
  attribute) pair survives exactly once; extra spaces do not split a quote
  but different capitals do; newest first, undated last; the input is never
  changed.
  - 53 new tests; 1,600 in total plus the smoke run, all passing. Code
    review: PASS on the first round. No usability check (nothing visible).
- **Effect on data.** None.
- **Known gaps.**
  - A test that failed once and passed on rerun: task 159 (draft).
  - Logged only: a date that cannot be read sorts as "undated" without a
    sign (no such rows in live data); if two rows of one document disagree,
    the card takes the first one's details.

## 4. Up next

No approved task is waiting, so the next pass plans before it builds.

1. **Opportunity 8, the public map** (rank 1; cap 12 tasks, $40). Why: no
   one but you can use the product yet, and 4,458 cafes have coordinates.
   It needs a read-only database role from the pipeline project before
   anything goes public. Acceptance criteria are set at planning.
2. **Opportunity 43, plain words for match rule names** (rank 2). 19 of 22
   rule codes show raw today, including on all 275 unlinked mentions.
   Tested by one label per code, all 22 covered.
3. **Opportunity 39, filter and sort the unlinked mentions** (rank 3). 148
   of the 275 have a candidate cafe but are mixed in with 127 that do not.
   Tested by filters kept in the address and a score sort whose first page
   has no zero-score row on live data.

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
| 12-09 08:24 Build 157 and 158 | 27 min 10 s | 693,450 | $3.89 |
| **Total** | about 7 h 20 min | 9,493,704 | **$89.51** |

The 12-09 04:32 figure now includes its report ($0.65). The 12-09 08:24
figure excludes this report, which is still being written.

Inside the 12-09 08:24 run:

| Task | Time | Tokens | Cost (list price) | Largest steps |
| --- | --- | --- | --- | --- |
| 157 grouping by source | 11 min 2 s | 242,245 | $1.36 | writing tests $0.52, build $0.44, review $0.40 |
| 158 switch on the cafe page | 15 min 56 s | 451,205 | $2.53 | writing tests $0.73 plus $0.33 to fix one, build $0.59, usability $0.45, review $0.42 |

Both passed review on the first round, so they cost less than tasks 111
and 112 ($2.10 and $3.77).

Per opportunity so far:

- **Data viewer (24), closed: $66.80** of its $100 cap, for 11 tasks plus
  evaluating and planning.
- **By-source view (37), closed: $5.79** of its $25 cap, for 2 tasks plus
  scoring ($0.83), mapping ($0.57) and planning ($0.51).
- **Scoring other ideas (28, 33 to 36, 38 to 49, 51): $10.10**, between $0.38
  and $0.93 each.
- **Reports and tie-breaks: $6.81**, not tagged to an opportunity.
