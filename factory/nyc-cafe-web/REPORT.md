# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-09. It covers the unattended pass that ran from 00:18 to 02:13
UTC: six ideas were scored and three tasks were built and merged. Numbers were
read live from Supabase at about 02:20 UTC.

## 1. Where the product stands

**The data viewer now has all four of its pages, for you only, on sample
data.** Start it with `npm --prefix web run viewer`. You can:

- **Browse the cafe list.** Marks, search, filters, sort, pages of 50. New: a
  Conflicts column with a badge per kind of conflict, and a conflict filter.
- **Open a cafe.** Marks, quotes, source links, match details. New: a
  Conflicts panel that puts the disagreeing values side by side, each with its
  quote, date and link, labelled "Newer" and "Older".
- **Open the Conflicts page (new).** Three tabs with counts: posts that
  disagree, doubt about which cafe is meant, newer contradicts older. It also
  lists the mentions not linked to any cafe and explains the rules in words.
- **Open the Explore page (new).** A bar chart of counts. Group cafes by
  borough, category, work friendly or skip mark; group mentions by borough,
  category, source, sentiment, attribute or match status. Tick filters, click
  a bar, and the rows behind it appear. The address bar holds the whole view.

What is not built yet:

- **Live data.** The app still shows the committed sample ("fixture") of 43
  cafes and 65 mentions, not your 4,648 cafes. Task 112 fixes this and waits
  on your decision.
- **The final safety run.** One command that opens every page and proves the
  app never writes and holds no secrets (task 111). It is approved but
  stopped by the budget cap; see section 2.
- **Phone layout.** The viewer is built for desktop. Below about 414px wide
  the Explore chart shows names but no bars (task 148, draft).
- **Anything public.** The public map (opportunity 8) comes after the viewer.

Of the viewer's five "done" conditions, 1 (list and evidence), 2 (conflicts)
and 3 (breakdowns and chart) are now on screen. Conditions 4 (one command, no
writes, no secrets) and 5 (everything runs on the sample) are finished by
task 111.

| What | Now | Previous report (2026-12-08 21:40 UTC) |
| --- | --- | --- |
| Front end tasks merged | 9 of 33 | 6 of 27 |
| Tasks approved and waiting | 1 (task 111, held by the cap) | 4 |
| Tasks waiting for your approval | 23 | 17 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` | 1,383 | 811 |
| Tasks worked on the data viewer | 9 of a 20 task cap | 6 |
| Cost tagged to the data viewer (list price, not a bill) | $60.93 of a $60 cap | $36.43 |

The live data (maintained by the pipeline project, `nyc-cafe-finder`) has not
changed since the previous report:

- **Cafes:** 4,648. 272 marked work friendly, 148 flagged to skip in
  matching, 184 with at least one linked mention.
- **Sources:** 20 creators, 168 documents (posts, threads, articles).
- **Mentions:** 541 live (plus 64 retired rows). 266 linked to a cafe, 275
  not linked, 415 flagged for review.
- **Cafe identity checks waiting for a person:** 4,868, of which 3,529 name
  no candidate cafe.

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence. "Retired" means a newer extraction replaced the row.

Still true: **a public key reads nothing.** Every product table is locked, so
the app sees zero rows without a private server-side key. That is why
everything runs on the fixture.

## 2. Needs the owner

**Blocked tasks:** none. But the factory has stopped work on the data viewer
until you answer the first item.

**1. The data viewer hit its budget cap.** Opportunity 24 has $60.93 tagged
to it against a $60.00 cap (list price, not a bill). Task 111, the last
planned task on sample data, is approved and ready but cannot start. Your
options:

- **Raise the cap.** The nine tasks so far cost between $3.23 and $11.32
  each. Reply **"raise the budget on opportunity 24 to $80"** to cover tasks
  111 and 112, or a higher figure if you also approve follow-ups below.
- **Close it as it stands.** Reply **"close opportunity 24"**. Conditions 4
  and 5 would stay unproven and live data would not be connected.
- **Re-plan.** Reply **"re-plan opportunity 24"** to have the remaining work
  cut down.

**2. Task 112, live data for the viewer (draft, needs a decision).** Until
this is done the viewer shows only the 43-cafe sample. Choose how the local
app reads live data: (a) a private key you put in `web/.env.local`, never
committed, or (b) a read-only database role built by the pipeline project
first. The plan recommends (a) now and (b) before anything is public, and no
dedicated database views for now. Option (a) needs you to supply the key
yourself. Reply **"approve 112 as recommended"**, or say which option.

**3. Two more drafts need a decision** (carried over):

- **Task 123, Reddit comment links in the fixture.** The sample holds 10
  links to individual Reddit comments. No username is in the file, but each
  link is one click from a named author. Reply **"123: keep the links"** or
  **"123: strip the links"**.
- **Task 140, two posts tied for the newest date.** Today a tie gives no
  newer or older label, even against a third, older value. The plan
  recommends showing the tie and still marking the third as older. Reply
  **"140: option b"** or **"140: keep as is"**.

**4. Twenty plain approvals wait** (23 drafts in all). None was approved by
the unattended pass. New this pass; reply **"approve 145, 146, 147, 148, 149,
150"** to take them:

- **145** page and sort the Conflicts lists (live data would put about 900
  cafes in one unpaged tab).
- **146** conflict badges become links to the cafe's Conflicts panel.
- **147 (fix)** a long name with no spaces makes the Conflicts page scroll
  sideways; 40 candidates print as one 17-line paragraph.
- **148 (fix)** Explore draws no bars below about 414px wide.
- **149 (fix)** only the bar is clickable, not its row; a chosen bar cannot
  be un-chosen.
- **150 (fix)** long quotes stretch the Explore table; pager only at the
  bottom; "Clear filters" jumps to the top.

Carried over, described in earlier reports. Reply **"approve 137, 138, 139,
141, 142, 143, 144"** (search ignores accents; better paging; skip reason
without hovering; list values in any order; tell candidate cafes apart; name
the source links; neutral heading) and **"approve 113, 114, 115, 124, 125,
126, 127"** (two fixes to the error page, the type check, a fixture rebuild
script, test clean-ups, menu and "not found" polish).

**The 20 task cap will not fit everything either.** 9 tasks are worked and 1
is approved; all 23 drafts would make 33. Raise it (**"raise the task cap on
opportunity 24 to 35"**) or approve only the drafts you care about.

**5. A setting only you change.** `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs lint,
type check and tests by hand each time. Proposed: `npm --prefix web run lint`,
`npm --prefix web run typecheck`, `npm --prefix web test`. Reply **"set the
checks as proposed"**.

**Still missing from the front end brief** (not blocking): websites whose
look you like or dislike; the first five questions the viewer must answer.

**For information, no reply needed.**

- **Opportunity 37 was accepted, rank 3:** a by-source view of a cafe's
  evidence, capped at 10 tasks and $25. Reason: 308 of the 529 evidence rows
  linked to a cafe (58%) are one quote repeated under another attribute, so
  today's view makes the evidence look thicker than it is. Not planned yet.
- **Opportunity 28** (identity checks with no candidate cafe) is now rank 4.
- **Five ideas were rejected** as shortcuts to things the list already does:
  33 to 36 and 38 (clickable badges, same-name hints, counts in menus,
  sortable headers, previous/next cafe).
- **Eleven new ideas were logged** as proposed opportunities 39 to 49, from
  the reviews and usability checks. They will be scored on a later pass.

## 3. Recent changes

Newest first. All three merged on 2026-12-09 between 00:42 and 02:13 UTC.
Tasks 102 to 107 merged on 2026-12-08 and are described in the earlier
reports (PRs #87, #95 and #101).

### Task 110: Explore page

- **What changed.** The `/explore` placeholder became a real page: a toggle
  between cafes and mentions, a "group by" menu, tick-box filters, a
  horizontal bar chart with counts, and a table of the rows behind the chosen
  bar, 50 per page. It adds one charting library (Recharts, free).
  [PR #104](https://github.com/dpatl/NYC-Cafe-Finder/pull/104), 17 files.
- **Why.** Opportunity 24, condition 3: see a chart of counts and click a bar
  to see the rows behind it.
- **How it was tested.** 8 acceptance criteria, in brief: bars equal the
  engine's counts for all ten groupings; choosing a bar by click or keyboard
  shows exactly its rows under a heading "X: N rows"; filters apply to both
  bars and rows; filters that match nothing say so; a link reopens the same
  view; bar colours come from the design tokens.
  - 1,383 automated tests pass (144 new).
  - Code review: PASS on the first round, no must-fix. Bar counts on the
    built app matched an independent count.
  - Usability check, round 1: **changes asked.** Everything worked, but (1)
    ticking a filter jumped the page to the top and lost keyboard focus, and
    (2) after choosing a bar the rows appeared below the visible screen with
    nothing saying so. The automated tests could not see either problem.
  - Fix: filters now keep scroll and focus; choosing a bar jumps to the rows
    heading, and a "rows below" link sits by the chart title. New tests
    reproduce the two problems (6 of 8 failed before the fix). Re-review:
    PASS.
  - Usability check, round 2, in a real browser: both problems confirmed
    fixed. **Its formal verdict was still "changes"**, for a different issue:
    no bars below about 414px wide. That issue predates the fix and no
    criterion covers phones (the viewer is for desktop), so the factory
    merged and recorded it as task 148. Say so if you want it treated as a
    defect.
- **Effect on data.** None.
- **Known gaps.**
  - No bars at phone width: task 148 (draft).
  - Small click target; no way to un-choose a bar: task 149 (draft).
  - Long quotes stretch the table; pager only below; "Clear filters" still
    jumps to the top: task 150 (draft).
  - Row paging could not be clicked through in round 2: no sample group has
    more than 50 rows. It was checked on an enlarged copy in round 1.
  - Not given a task (three-per-task limit): four small wording and focus
    points. Larger ideas became proposed opportunities 44 to 49.

### Task 109: conflict flags in the viewer

- **What changed.** The conflict rules from task 105 are now on screen: a
  Conflicts column and filter on the cafe list, a Conflicts panel on the cafe
  page, and a real `/conflicts` page with three tabs, an unmatched-mentions
  list and a "How conflicts are decided" note.
  [PR #103](https://github.com/dpatl/NYC-Cafe-Finder/pull/103), 24 files.
- **Why.** Opportunity 24, condition 2: conflicts flagged and filterable for
  all three kinds, showing which evidence is newer.
- **How it was tested.** 8 acceptance criteria, in brief: the "posts
  disagree" filter returns exactly the 7 known sample cafes; one known cafe
  shows "outlets" with both values ("few" and "none"), quotes, links and
  dates, newer first; same-date values get no newer/older label; a low score
  reads "Low match score 54.55 / 100"; tab counts equal the rules' counts;
  the note shows the thresholds (80 and 10) read from the settings.
  - 1,239 automated tests passed at merge (221 new). Two older tests were
    adjusted; the reviewer confirmed they were not weakened.
  - Code review: 1 round, PASS, no must-fix. On the built app: 7 cafes behind
    the filter, tabs showing 7 / 11 / 7, 28 unmatched mentions. Two wording
    nits, fixed.
  - Usability check: 1 round, PASS, in a real browser at desktop and phone
    width. Paging was checked on a scratch copy with 141 unmatched mentions.
- **Effect on data.** None.
- **Known gaps.**
  - Conflicts lists are unpaged and in id order: task 145 (draft).
  - Badges are not links: task 146 (draft).
  - Long unbroken names overflow; long candidate lists: task 147 (draft).
  - One cafe has 3,529 pending identity checks in live data, so the panel
    caps what it lists. This is one of seven points the spec left open; the
    builder's choices are written in the code and README.
  - Larger ideas became proposed opportunities 39 to 43.

### Task 108: breakdown engine

- **What changed.** The counting logic behind the Explore page: filter and
  group cafes or mentions by any listed field, return the rows behind a
  group, and store the view in the address. No page of its own.
  [PR #102](https://github.com/dpatl/NYC-Cafe-Finder/pull/102), 7 files.
- **Why.** Opportunity 24, condition 3. Task 110 draws its chart from it.
- **How it was tested.** 8 acceptance criteria, in brief: counts add up to
  the total; a mention with two attributes counts in both groups; the rows
  behind every group equal its count, for every field; filters combine (AND
  across fields, OR within one); a link reproduces the same view; a bad
  grouping falls back to cafes by borough.
  - 1,018 automated tests passed at merge (207 new).
  - Code review: 1 round, PASS, no must-fix. The reviewer re-counted all 10
    groupings independently on the sample (43 cafes, 65 mentions). One
    comment nit, fixed.
  - No usability check: nothing a user sees changed.
- **Effect on data.** None.
- **Known gaps.** Six points the spec left open were chosen by the builder
  and pinned by tests. No follow-up tasks; five notes were passed to task
  110.

## 4. Up next

Nothing can start until the budget question in section 2 is answered.

1. **Task 111, full run and guards** (approved, all dependencies merged, held
   by the cap). It matters because it finishes conditions 4 and 5. Tested by:
   one command builds the app, opens every page on the sample with no
   database settings present and checks each for the expected text; a bad id
   gives "not found"; no server is left running; a guard fails if any write
   call or anything shaped like a key appears under `web/`.
2. **Task 112, live data** (draft, waits on your decision). It matters
   because it turns the 43-cafe sample into your 4,648 cafes. Tested with a
   fake database client; you check the live run yourself, since the factory
   never holds your key.
3. **Opportunity 37, by-source evidence view** (accepted, not planned). It
   will get its own task plan for your approval.
4. **Opportunity 28, identity checks with no candidate** (accepted, not
   planned).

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
| 12-09 00:23 Build 108, 109 and 110 | about 110 min | 2,187,487 | $24.50 |
| **Total** | about 5 h 3 min | 6,333,498 | **$70.94** |

The 12-08 20:19 figure now includes its report ($1.35). The 12-09 00:23
figure excludes this report, which is still being written.

Inside the 12-09 00:23 run:

| Task | Time | Tokens | Cost (list price) | Largest steps |
| --- | --- | --- | --- | --- |
| 108 breakdown engine | 18 min 30 s | 400,897 | $4.49 | build $1.94, writing tests $1.57, review $0.97 |
| 109 conflict flags | 37 min 53 s | 776,110 | $8.69 | build $3.18, writing tests $3.01, usability check $1.25 |
| 110 Explore page | 52 min 47 s | 1,010,480 | $11.32 | build $4.89, usability checks $2.28, writing tests $2.27 |

Task 110 is the most expensive task so far. Its round of usability changes
(fix, re-review and re-check) cost about $3.88 of the $11.32.

Per opportunity so far:

- **Data viewer (24): $60.93.** $58.05 is its nine tasks (between $3.23 and
  $11.32 each); $2.88 is evaluating and planning.
- **Scoring ideas 28 and 33 to 38: $5.95**, between $0.74 and $0.93 each.
- **Reports: $4.06**, not tagged to an opportunity.
