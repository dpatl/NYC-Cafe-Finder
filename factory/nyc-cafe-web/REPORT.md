# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-08, third report of the day. It covers the pass that ran from
20:17 to 21:38 UTC: one opportunity was scored and three tasks were built and
merged. Numbers were read live from Supabase at about 21:40 UTC.

## 1. Where the product stands

**There is now a first usable page, for you only, on sample data.** Start the
app with `npm --prefix web run viewer` and you can:

- **Browse the cafe list.** Each row shows the cafe's three marks (category,
  work friendly, skip-in-matching). You can search by name or address, filter
  by borough, category, work friendly, skip mark and "has evidence", sort, and
  page 50 at a time. The address bar holds the whole view, so a link reopens it.
- **Open a cafe.** The detail page shows the marks, every quote behind them
  with a link to the source post, and how each mention was matched to the cafe
  (score out of 100 and the candidate cafes considered).

What is not built yet:

- **Live data.** The app shows the committed sample ("fixture") of 43 cafes
  and 65 mentions, not your 4,648 cafes. Task 112 fixes this and waits on you.
- **Conflict flags.** The rules that find conflicts are built and tested, but
  no page shows them yet (task 109). The Conflicts page is a placeholder.
- **The Explore chart.** Still a placeholder (tasks 108 and 110).
- **Anything public.** This is a read-only viewer for the owner. The public
  map (opportunity 8) comes after it.

| What | Now | Previous report (17:15 UTC) |
| --- | --- | --- |
| Front end tasks merged | 6 of 27 | 3 of 19 |
| Tasks approved and waiting their turn | 4 (108 to 111) | 7 |
| Tasks waiting for your approval | 17 | 9 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` | 811 | 388 |
| Tasks worked on the data viewer | 6 of a 20 task cap | 3 |
| Cost tagged to the data viewer (list price, not a bill) | about $36.43 of a $60 cap | about $21.87 |

The live data (maintained by the pipeline project, `nyc-cafe-finder`) has not
changed since the previous report:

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
| Cafe identity checks waiting for a person | 4,868 |
| - of which name no candidate cafe | 3,529 |

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence. "Retired" means a newer extraction replaced the row.

Still true: **a public key reads nothing.** Every product table is locked, so
the app sees zero rows without a private server-side key. That is why
everything runs on the fixture.

## 2. Needs the owner

**Blocked:** nothing.

**Drafts waiting for approval: 17.** None of them stops the next four tasks.
The unattended pass approved nothing: its rule is to approve only tasks with
no open question, and the one planned draft (112) has one.

Three need a decision, not just a yes:

- **Task 112, live data for the viewer.** Until this is done the viewer shows
  only the 43-cafe sample. Choose how the local app reads live data: (a) a
  private key you put in `web/.env.local`, never committed, or (b) a read-only
  database role built by the pipeline project first. The plan recommends (a)
  now and (b) before anything is public, and no dedicated database views for
  now. Option (a) needs you to supply the key yourself. Reply **"approve 112
  as recommended"**, or say which option you want.
- **Task 123, Reddit comment links in the fixture.** The sample file holds 10
  links to individual Reddit comments. No username is in the file, but each
  link is one click from a named author. Reply **"123: keep the links"** or
  **"123: strip the links"**.
- **Task 140, two posts tied for the newest date (new).** When two values
  share the latest date and a third is older, the rules today say nothing
  about newer or older. Options: (a) keep that; (b) show the tie and still
  mark the third as older. The plan recommends (b). Reply **"140: option b"**
  or **"140: keep as is"**.

Plain approvals, new this pass. Reply **"approve 137, 138, 139, 141, 142,
143, 144"** to take them all:

- **137, search ignores accents.** Today "cafe" does not find "Café".
- **138, better paging.** The full list is 93 pages with only Previous and
  Next, below the table. Adds first, last and a pager above the table.
- **139, skip reason without hovering.** On the list the reason is a hover
  tooltip, so keyboard and touch users cannot read it.
- **141, list values in any order.** "a, b" and "b, a" count as a
  disagreement today.
- **142, tell candidate cafes apart.** One cafe's candidates table lists the
  same name four times. Adds the cafe id, a link, and a "this cafe" tag.
- **143, name the source links.** Every link reads "Open source"; one page
  has 11 of them pointing to 2 documents. Shows the document title.
- **144, neutral heading.** "Why work friendly" appears above quotes even
  when the mark is not set.

Plain approvals carried over. Reply **"approve 113, 114, 115, 124, 125, 126,
127"**:

- **125 (fix)** "Try again" on the error page does not re-request the page.
- **126 (fix)** a broken fixture shows a generic error, not the bad field.
- **127** the type check fails on leftover generated files.
- **124** a script to rebuild the fixture (it is a manual copy today).
- **113** remove two one-off checks from the permanent tests.
- **114** secret sweeps must never skip silently.
- **115** current page shown in the menu and a styled "not found" page. It
  now also carries notes for per-page titles and a "No cafe with that id" page.

**The 20 task cap will not fit everything.** It counts tasks the factory has
worked on: 6 so far, 4 more approved, so 10. All 17 drafts would make 27.
Reply **"raise the task cap on opportunity 24 to 30"**, or approve only the
drafts you care about. The $60 budget has about $23.57 left.

**A setting only you change.** `checks` in `factory/nyc-cafe-web/config.json`
is still empty, so the factory runs lint, type check and tests by hand each
time. Proposed: `npm --prefix web run lint`, `npm --prefix web run typecheck`,
`npm --prefix web test`. Reply **"set the checks as proposed"**, best after
task 113.

**Inputs still missing from the front end brief** (not blocking): 3 to 5
websites whose look you like and 1 or 2 you dislike; the first five questions
the viewer must answer for you.

**For information, no reply needed.**

- **Opportunity 28 was accepted, rank 3** (after the data viewer and the
  public front end), capped at 10 tasks and $25. It shows the 3,529 identity
  checks that name no candidate cafe as "no candidate found" instead of hiding
  them. It is not planned yet and depends on tasks 105 and 109.
- **Six new ideas were logged as proposed opportunities** (33 to 38) from the
  usability checks: clickable mark badges, telling same-name cafes apart in
  the list, counts in the filter menus, sortable column headers, a by-source
  view of a cafe's evidence, and previous/next between cafes. The factory will
  score them on a later pass.
- **Merged task branches are still on GitHub.** The session could not delete
  them (the proxy refuses branch deletes). They are harmless; delete the
  `factory/task-*` branches by hand if you want a tidy list.

## 3. Recent changes

Newest first. All three merged on 2026-12-08 between 20:56 and 21:38 UTC.
Tasks 102, 103 and 104 (app frame, fixture, data layer) merged earlier the
same day and are described in the previous report (PR #95).

### Task 107: cafe detail page

- **What changed.** A page at `/cafes/<id>` showing the three marks with the
  reason behind each, every evidence quote with a link to its source (opens in
  a new tab), and each mention's match score and candidate cafes.
  [PR #100](https://github.com/dpatl/NYC-Cafe-Finder/pull/100), 11 files.
- **Why.** Opportunity 24 (data viewer): you asked to see the evidence behind
  each mark. Until now quotes were visible only through SQL.
- **How it was tested.** 8 acceptance criteria, in brief: every evidence row
  shows its quote and a working link; the skip reason shows under its mark;
  values display by type ("yes", "cozy, dim", "24:00"); a score shows as
  "94.12 / 100"; a cafe with no evidence says so; an unknown id gives "not
  found".
  - 811 automated tests pass (127 new). The 91 acceptance tests were proven
    passable against a throwaway version, and each of five deliberately broken
    versions was caught.
  - Code review: 1 round, PASS, no must-fix. The reviewer served all 43 sample
    cafes from a production build; bad ids returned 404. One documentation
    nit, fixed.
  - Usability check: 1 round, PASS, in a real browser at desktop and phone
    width (375px): links, empty state, 404s, and Back returning to the
    filtered list.
- **Effect on data.** None. Only read-only counts were run on product tables.
- **Known gaps.**
  - Same-name candidates cannot be told apart: task 142 (draft).
  - All links read "Open source": task 143 (draft).
  - Misleading heading when the mark is unset: task 144 (draft).
  - The "not found" page is the unstyled default: noted on task 115 (draft).
  - Not given a task (three-per-task limit): at phone width the candidates
    table clips its Distance column; a very long unbroken word in a quote
    would make the page scroll sideways (no live quote has a word over 18
    characters today).

### Task 105: conflict rules

- **What changed.** The logic that finds three kinds of conflict per cafe:
  posts that disagree on an attribute, a newer post contradicting an older
  one, and doubt about which cafe a post means (low score, near-equal
  candidates, or a pending identity check). No page shows it yet.
  [PR #99](https://github.com/dpatl/NYC-Cafe-Finder/pull/99), 7 files.
- **Why.** Opportunity 24: the viewer must flag conflicts. Task 109 puts
  these results on screen.
- **How it was tested.** 8 acceptance criteria, in brief: exactly the 7 known
  cafe and attribute pairs are flagged on the fixture; "Good" and "good", or
  "yes" and true, are not a disagreement; the later-dated value is labelled
  newer; scores below 80 of 100 count as low; 5,000 cafes finish in under a
  second.
  - 684 automated tests passed at merge (98 new: 89 acceptance plus 9 that
    pin choices the spec left open).
  - Real data: the reviewer recomputed the 7 pairs independently on the
    fixture and with a query over all 541 live mentions. Same 7 both times.
  - Code review: 1 round, PASS, no must-fix, no nits.
  - No usability check: nothing a user sees changed.
- **Effect on data.** None.
- **Known gaps.**
  - Three readings the spec left open were chosen by the builder and written
    down: one dated and one undated value gives no newer/older; a tie for the
    latest date gives no newer/older; an unreadable date counts as missing.
    The tie is yours to confirm: task 140 (draft).
  - List values compare in order: task 141 (draft).
  - One date format from the database may read as "missing": noted on task
    112, to be handled when live data is connected.

### Task 106: cafe list page

- **What changed.** The `/cafes` placeholder became the real list: mark
  badges, search, five filters, sort and pages of 50, all held in the address
  bar. A wrong data source setting now shows a readable message on the page.
  [PR #98](https://github.com/dpatl/NYC-Cafe-Finder/pull/98), 15 files.
- **Why.** Opportunity 24: the first page you can use, and the way into every
  other page.
- **How it was tested.** 8 acceptance criteria, in brief: each filter narrows
  correctly and filters combine; search ignores case; 5,000 cafes page without
  error and a bad page number falls back; missing marks show as "not set"; a
  filtered view reopens from its link; an unknown filter is ignored.
  - 586 automated tests passed at merge (198 new), including over 500 filter
    combinations checked against an independent rule and 23 real cafe rows
    with awkward names.
  - Code review: 1 round, PASS, no must-fix. The reviewer hit a production
    server with 12 malformed addresses; all answered correctly. One README
    nit, fixed.
  - Usability check: 1 round, PASS, in a real browser. Paging cannot be seen
    on 43 cafes, so it was checked on a 4,648-cafe copy kept outside the
    repo: 93 pages, filters kept across pages.
- **Effect on data.** None. The live `cafes` table was sampled read-only to
  build test rows.
- **Known gaps.**
  - Search does not ignore accents: task 137 (draft).
  - Paging is Previous and Next only: task 138 (draft).
  - Skip reason is hover-only: task 139 (draft).
  - Not given a task: there is no filter for "work friendly = no". Four more
    ideas became proposed opportunities 33 to 36.

## 4. Up next

Two approved tasks are ready now. The other two wait on them.

1. **Task 108, breakdown engine** (ready). Counts cafes and mentions by
   borough, category, source, sentiment, attribute and match status. It
   matters because the Explore chart is drawn from it. Tested by: counts add
   up to the total; a mention with two attributes counts in both groups; the
   rows behind each bar equal the bar's count for every field; a link
   reproduces the same view.
2. **Task 109, conflict flags in the viewer** (ready: 105, 106 and 107 are
   merged). Badges on the list, a conflict filter, a panel on the detail page
   and the Conflicts page. Tested by: the filter returns exactly the 7 known
   cafes; the detail panel shows both values with quotes, links and "Newer" /
   "Older" labels; the page explains the thresholds (80 and 10) in words.
3. **Task 110, Explore page** (needs 108). A bar chart you can regroup and
   click through to the rows. Tested by: bars equal the engine's counts;
   clicking a bar shows exactly its rows; filters apply to both.
4. **Task 111, full run and guards** (needs 109 and 110). One command that
   opens every page on the fixture, plus checks that the app never writes to
   the database and holds no secrets.

After these four, the data viewer is complete on sample data. Live data
(task 112) is the remaining step and waits on your reply in section 2.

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
| 08:18 and 12:18 Nothing to build (102 blocked) | under 1 min each | 0 | $0.00 |
| 16:18 Merge 102, build 103 and 104, report | 62 min 46 s | 1,154,958 | $12.94 |
| 20:17 Evaluate opportunity 28 | 1 min 26 s | 79,760 | $0.89 |
| 20:19 Build 106, 105 and 107 | about 79 min | 1,415,818 | $15.86 |
| **Total** | about 3 h 1 min | 3,574,700 | **$40.04** |

The 16:18 figure now includes its report ($1.42), which the previous report
could not count. The 20:19 figure excludes this report for the same reason.

Inside the 20:19 run:

| Task | Time | Tokens | Cost (list price) | Largest steps |
| --- | --- | --- | --- | --- |
| 106 cafe list page | 36 min 51 s | 561,308 | $6.29 | writing tests $2.04, build $1.50, usability check $1.22 |
| 105 conflict rules | 14 min 29 s | 288,122 | $3.23 | writing tests $1.23, build $1.06, review $0.93 |
| 107 cafe detail page | 26 min 11 s | 566,388 | $6.34 | writing tests $1.91, build $1.45, usability check $1.23 |

All three passed code review on the first round. Writing the tests cost more
than writing the code in every task.

Per opportunity so far: the data viewer (24) has $36.43 tagged to it, of which
$33.55 is its six tasks (between $3.23 and $6.34 each) and $2.88 is evaluating
and planning. Opportunity 28 has $0.89 (its evaluation). The remaining $2.71
is reports and other work not tagged to an opportunity.
