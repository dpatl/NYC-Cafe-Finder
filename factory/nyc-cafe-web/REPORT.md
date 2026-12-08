# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-08. First report for this project. It covers the first unattended
pass: one opportunity evaluated, a plan of 11 tasks, and the first task built.
Numbers were read live from Supabase at about 06:20 UTC.

## 1. Where the product stands

**There is no user-facing app yet, and no front end code on the main branch.**
The first piece (the empty app frame in `web/`) is built and reviewed, but its
pull request is open and cannot merge until you answer one question (section 2).

What is being built first is a **data viewer for you, the owner**: a read-only
local web page to see what each cafe is marked as, the quotes and links behind
each mark, where the evidence conflicts, and counts by borough, category,
source and so on. The public map (opportunity 8) comes after it and reuses the
same app frame.

| What | Now |
| --- | --- |
| Front end tasks merged | 0 of 14 |
| Tasks built and waiting to merge | 1 (task 102, PR #86) |
| Tasks approved and waiting their turn | 9 (103 to 111) |
| Tasks waiting for your approval | 4 (112 to 115) |
| Spent so far on the data viewer (list price, not a bill) | about $9.06 of a $60 cap |
| Tasks created for the data viewer | 14 of a 20 task cap |

The data the viewer will show already exists (maintained by the pipeline
project, `nyc-cafe-finder`):

| Data | Count |
| --- | --- |
| Cafes | 4,648 |
| - marked work friendly | 272 |
| - flagged to skip in matching (generic name or not a cafe) | 148 |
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
kept as evidence. "Retired" means a newer extraction replaced the row; it is
kept for history.

Two facts found while planning that shape the work:

- **A public key reads nothing.** Every product table is locked (row-level
  security with no read rules), so the app sees zero rows without a private
  server-side key or a new read-only role. That is why the viewer is first
  built against a small committed snapshot of real rows (the "fixture").
- **Conflicts are uneven.** Doubt about which cafe a post means is common (415
  mentions flagged). Posts disagreeing about a cafe are rare: 7 cafe and
  attribute pairs that can be compared, on 7 cafes (for example two posts
  giving different answers on outlets).

## 2. Needs the owner

**Blocked**

- **Task 102 (app frame), PR #86.** The work passed review and the usability
  check, but the repo's automatic check fails on one old pipeline test,
  `tests/test_scaffold.py::test_criterion_8_no_web_folder`, which insists that
  no `web/` folder exists. That test belongs to the pipeline project, so this
  project may not change it. Nothing else can start until this merges: every
  other task depends on 102.
  Reply either **"remove the no-web test in nyc-cafe-finder"** (then PR #86
  merges on a green check) or **"merge PR #86 as it is"**. No task exists on
  `nyc-cafe-finder` for the removal yet.

**Drafts waiting for approval**

- **Task 112, live data for the viewer.** Two decisions:
  1. How the local app reads live data: (a) a private key you put in
     `web/.env.local`, which is never committed, or (b) a read-only database
     role built by the pipeline project first. The plan recommends (a) now and
     (b) before anything is public.
  2. Whether the viewer reads through dedicated database views. The plan
     recommends not now; read the five tables directly.
  Reply **"approve 112 as recommended"**, or say which option you want instead.
- **Task 113, remove two one-off checks from the permanent tests.** They assert
  that the project settings file is unchanged and that only `web/` changed.
  They will fail the day you fill in `checks` (below). Reply **"approve 113"**.
- **Task 114, secret sweeps must never skip silently.** Thirteen tests skip
  without notice in a shallow checkout, including the ones that look for
  committed secrets. Reply **"approve 114"**.
- **Task 115, show the current page in the menu, and a styled "not found"
  page.** From the usability check. Reply **"approve 115"**.

**A setting only you change**

- `checks` in `factory/nyc-cafe-web/config.json` is still empty. Until it is
  filled the factory runs the three commands by hand each time. Proposed
  values: lint `npm --prefix web run lint`, typecheck
  `npm --prefix web run typecheck`, test `npm --prefix web test`. Reply
  **"set the checks as proposed"**. Best done after task 113, or one of the
  one-off checks will fail.

**Inputs still missing from the front end brief** (not blocking)

- 3 to 5 websites whose look you like and 1 or 2 you dislike. Until then the
  app uses placeholder colours and type, and `web/DESIGN.md` says so.
- The first five questions the viewer must answer for you.

## 3. Recent changes

No task has merged yet. Two things happened in this pass.

### Task 102: the app frame (built, not merged)

- **What changed.** A new Next.js app in `web/`: a header with links to Cafes,
  Conflicts and Explore, three placeholder pages, placeholder design tokens
  (named colours and sizes), basic interface parts (button, badge, table and
  so on), a README, and commands for lint, type checks and tests. No data is
  read yet. [PR #86](https://github.com/dpatl/NYC-Cafe-Finder/pull/86), open.
- **Why.** Opportunity 24 (data viewer). Its done criteria ask for one
  documented command to run the app and checks that run without your key.
  Every later task builds on this frame.
- **How it was tested.** 7 acceptance criteria, in brief: a clean install, then
  lint, type check, tests and a build all succeed with no settings; the three
  menu links exist and the home page redirects to Cafes; the run command
  `npm --prefix web run viewer` is in the README; the example settings file
  has empty values and no real settings file is committed; no hard-coded
  colours; only `web/` changed.
  - 106 automated tests pass. Before the code existed, the tests were proven
    against planted faults (a hard-coded colour, a filled-in key, a committed
    settings file); each one failed as it should.
  - Code review: 1 round, PASS. No must-fix. One wording nit in the README,
    fixed. The reviewer re-ran everything in a clean copy and planted a colour
    to confirm the sweep catches it.
  - Usability check: 1 round, changes requested. Starting the app wrote a
    stray file (`web/AGENTS.md`) and left the repo dirty. Fixed by turning
    that feature off, with a new test; re-checked by starting the app again.
    The check also used a real browser: the menu, back button and keyboard
    focus work.
- **Effect on data.** None. The task reads and writes no product tables.
- **Known gaps.**
  - Not merged: see section 2.
  - Follow-ups kept as drafts: tasks 113, 114, 115.
  - Nine smaller notes were dropped by the three-per-task limit and have no
    task: the run command can rewrite the lockfile; same browser tab title on
    every page; header wraps badly on very narrow screens; no focus ring on
    the product-name link; no favicon; no empty-state line on placeholder
    pages; no "fixture or live" label in the header; no placeholder-theme note
    in the footer; no automatic check job for `web/` (pipeline project's
    area).

### Project brief and plan

- **What changed.** A starting brief for the project,
  `factory/nyc-cafe-web/CODEBASE.md`, merged as
  [PR #85](https://github.com/dpatl/NYC-Cafe-Finder/pull/85). It lists the
  tables, the proposed tools, and the data traps below.
- **Why.** `web/` did not exist, so the planner needed a map of what the app
  will read before writing tasks.
- **What it found.**
  - Match scores run 0 to 100, not 0 to 1. Of the live mentions, 134 score
    exactly 0 and 174 score under 80.
  - Attribute values come as text, yes/no, numbers or lists. The app must not
    assume one kind.
  - Category and work-friendly marks carry no record of where they came from,
    so the viewer will explain work-friendly from the mentions and say
    plainly that category has no recorded evidence.
- **Decisions the factory made.**
  - Opportunity 24 accepted: return 4, cost 4, risk 3 (each out of 5), capped
    at 20 tasks and $60. Ranked first; the public map (opportunity 8) second.
  - 11 tasks planned (102 to 112) with 14 dependencies. Tasks 102 to 111 were
    approved automatically because nothing in them needs a decision. Task 112
    was left as a draft because it does.
  - Tasks 102 and 111 were edited so they do not change the `checks` setting;
    that is left for you.
- **Effect on data.** None.

## 4. Up next

**Nothing can start today.** No approved task has all its dependencies done,
because all of them trace back to task 102. Once PR #86 merges, the order is:

1. **Task 103, the fixture snapshot.** A small file of real rows (at most 80
   cafes and 160 mentions) so the app and its tests run without your key.
   Tested by: the file passes a strict shape check; every link between rows
   resolves; the 7 known disagreeing cafe and attribute pairs are present;
   every borough, category, source and sentiment appears; a privacy test
   finds no post text, phone numbers, personal handles or keys.
2. **Task 104, the data layer.** One place that loads the data, from the
   fixture by default. Tested by: counts equal the fixture; a wrong setting
   gives a plain error naming the allowed values; an empty result explains
   the locked-table cause; the loader cannot be pulled into browser code.

Then, in parallel once 104 is done:

3. **Task 106, cafe list.** Each cafe's marks, with search, filters and pages
   of 50. Tested by: each filter narrows correctly; 5,000 cafes page without
   error; missing marks show as "not set"; a filtered view can be reopened
   from its link.
4. **Task 105, conflict rules.** Finds the three kinds of conflict. Tested by:
   exactly the 7 known pairs are flagged on the fixture; "Good" and "good" do
   not count as a disagreement; the later-dated value is labelled newer;
   scores below 80 of 100 count as low; 5,000 cafes finish in under a second.
5. **Task 107, cafe detail page.** The quotes and source links behind each
   mark. Tested by: every evidence row shows its quote and a working link;
   scores show as "94.12 / 100"; a cafe with no evidence says so; an unknown
   cafe gives "not found".
6. **Task 108, breakdown engine.** Counts by any listed field. Tested by:
   counts add up; the rows behind each bar equal the bar's count for every
   field.

After those: task 109 (conflict badges, filter and page), task 110 (Explore
page with a clickable bar chart), task 111 (a full run of every page on the
fixture, plus guards that the app never writes and holds no secrets).

The factory builds at most 3 tasks per pass.

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for comparing
features. **They are not a bill**: the factory runs on a subscription, and the
figure ignores caching discounts, so it reads high. The orchestrator's own
tokens are not captured.

| Run (2026-12-08) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Evaluate opportunity 24 | 1 min 53 s | 70,901 | $0.79 |
| Map and plan (brief plus 11 tasks) | 9 min 2 s | 186,389 | $2.09 |
| Build task 102 (still open at report time) | about 20 min so far | 551,432 | $6.18 |
| **Total** | about 31 min | 808,722 | **$9.06** |

Inside the build of task 102:

| Step | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Write tests | 4 min 39 s | 91,588 | $1.03 |
| Build | 4 min 56 s | 96,229 | $1.08 |
| Code review | 1 min 35 s | 82,762 | $0.93 |
| Fix review nit | 29 s | 97,916 | $1.10 |
| Usability check | 2 min 8 s | 78,637 | $0.88 |
| Fix usability finding | 6 min 34 s | 104,300 | $1.17 |

The two fix steps resumed the build agent, so their token counts probably
include the build step's context and the build total reads high. The build run
excludes this report's own cost, which is recorded after the report is
written. All $9.06 counts against opportunity 24's $60 cap.
