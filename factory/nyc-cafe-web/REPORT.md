# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-18. It covers the unattended pass from 04:22 to about 05:00
UTC: 2 ideas scored (both rejected), the factory's code map refreshed,
opportunity 62 ("Show on map" links) planned, and both its tasks (201 and
202) built and merged. Numbers were read live from Supabase at about 05:00
UTC.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is still **no public app**: you
chose "local only" on 2026-12-17, so nothing is hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all),
  with a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore, with plain-words
  names for match rules (last pass);
- **new this pass:** a "Show on map" link on each row of the cafe list and
  on each cafe's own page. It opens `/map` with that cafe chosen and its
  panel open. The link appears only for cafes the map can draw (live:
  4,458 of 4,648), so it never leads to "Cafe not found".

**Not quite finished:** when the map opens on a chosen cafe, that cafe is
often hidden inside a numbered group of dots, so you see the panel but not
the pin. Draft task 188 fixes this and needs your approval (section 2).

Not built yet: a list beside the map, filters by wifi or outlets, hover
names, directions links, and a view of match reviews with no candidate
cafe (all scored and waiting; see section 4).

| What | Now | Previous report (12-18, 01:10) |
| --- | --- | --- |
| Front end tasks merged | 26 | 24 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks waiting for you | 50 | 49 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the smoke run) | 2,653 (9 pages) | 2,549 (9 pages) |
| Accepted ideas waiting to be planned | 6 | 7 |
| New ideas waiting to be scored | 2 | 2 |
| Cost of opportunity 62 so far (list price, not a bill) | $4.63 of $15 cap | - |

Live data (kept by the pipeline project, `nyc-cafe-finder`, which added
sources since the last report): 4,648 cafes (4,458 on the map); 20
creators; 333 documents (was 275); 1,743 live mentions (was 1,168), of
which 923 are linked to a cafe (463 confirmed, 460 still marked for
review) and 820 are unlinked. 4,868 cafe match reviews are pending, 3,529
of them with no candidate cafe.

Two older tasks (175, 176, public site mode) are closed as dropped, after
your "local only" decision.

## 2. Needs the owner

**Blocked tasks:** none. **Planner drafts to approve:** none (autopilot
approved 201 and 202 because their plan was clear).

**1. Approve task 188 to finish opportunity 62.** Reply **"approve 188"**.
It makes the map pan and zoom to the chosen cafe so its pin shows (for
example Felix Roasting at `/map?cafe=739`). It is the last unmet done
criterion of opportunity 62. Autopilot may not approve follow-ups raised
by checkers, so only you can.

**2. Triage the other follow-up drafts** with `/factory-approve`. 50
drafts wait in total. Reply **"approve <ids>"** or **"reject <ids>"**.

New this pass:
- **203** a guard test that every "Show on map" link really opens a map
  showing that cafe's pin. Today this relies on the map switching to "all
  cafes" when the chosen cafe is not work-friendly; nothing tests that the
  two stay in step.

From last pass (opportunity 43, closed): **196** (3 rule names still raw
in the "How conflicts are decided" box), **197** (labels for 4 rules not
yet in live data, plus a drift test), **198** (mentions with no rule are
dropped; 23 rows, all replaced ones, so **"reject 198"** is reasonable).

From the map work (opportunity 8): **188** (above), **189** (message when
map tiles fail), **190** (credit line on phones), **191** (cafe with no
map position), **192** (panel cue on phones; this pass's checks added a
note that on a phone the panel sits below the full-height map, so a
"Show on map" jump looks like nothing happened), **193** (websites
written without `https://`), and **177, 178, 180, 181** (**"reject 178"**
is reasonable: it is about a public key that "local only" makes moot).
**179** is a choice: **"approve 179"** to require a quote for each
attribute, or **"reject 179"** to keep the post's general quote.

Carried over from older work: **"approve 166, 167, 168"** (unlinked
mentions filters), **"approve 159, 160, 161, 162"** (by-source view), and
the data viewer groups **151 to 156**, **145 to 150**, **137, 138, 139, 141
to 144**, **113, 114, 115, 124 to 127**. Only 9 more fit under opportunity
24's 20-task cap; to approve more, also reply **"raise the task cap on
opportunity 24 to 40"**.

**3. Two older drafts need a decision** (carried over):
- **Task 123**, Reddit comment links in the sample data. Reply **"123: keep
  the links"** or **"123: strip the links"**.
- **Task 140**, two posts tied for the newest date. Reply **"140: option
  b"** (show the tie) or **"140: keep as is"**.

**4. Do the first live run of the viewer** (carried over; only you can).
Copy `web/.env.example` to `web/.env.local`, fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run
`npm --prefix web run viewer`. You should see "live" and 4,648 cafes, and
4,458 "Show on map" links across the cafe list. If it fails, reply with
the one-line message on screen (it never shows the key).

**5. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs the
checks by hand. Proposed: `npm --prefix web run lint`, `npm --prefix web
run typecheck`, `npm --prefix web test`. Reply **"set the checks as
proposed"**.

**Housekeeping, no reply needed:** the merged branches of tasks 201 and
202 are still on GitHub; this session's connection refuses branch
deletes. You can delete them from the pull request pages.

## 3. Recent changes

Newest first. Tasks 194 and 195 and earlier are in the previous report
(PRs up to #135). PR #141 refreshed the factory's map of the code
(`CODEBASE.md`) and changed no app code.

### Task 202: "Show on map" on the cafe page

- **What changed.** Each cafe page (`/cafes/<id>`) shows a "Show on map"
  link next to the address, using the same rule and the same link piece
  as task 201. On a phone it wraps under the address. Merged 2026-12-18
  04:58 UTC. [PR #143](https://github.com/dpatl/NYC-Cafe-Finder/pull/143).
- **Why.** Opportunity 62, done criteria 2 and 4: before this, no page
  under `/cafes` linked to the map.
- **How it was tested.** 6 acceptance criteria, in brief: `/cafes/739`
  links to exactly `/map?cafe=739` with Felix Roasting's name in the
  link's spoken label; the 5 sample cafes the map cannot draw (4 excluded
  from matching, 1 with no position) get no link; across all 43 sample
  cafes, the link appears exactly for the 38 on the map; it shows in both
  evidence views; an unknown cafe id still gives "not found"; checks pass.
  - 48 tests written first; 21 failed before the build, which proves they
    test the new behaviour. 2,653 tests in total and 9 smoke pages, all
    passing.
  - Code review: PASS in round 1, no findings to fix. The reviewer
    confirmed 4,458 of 4,648 live cafes qualify, so the rule is not empty
    or all-inclusive on real data.
  - Usability check in a real browser: PASS first time, at 375 px and
    1,280 px wide. The link lands on the map with Felix Roasting chosen;
    no sideways scroll even with a very long address; keyboard focus ring
    visible.
- **Effect on data.** None. The app only reads.
- **Known gaps.** On a phone the cafe panel sits below the map, and the
  pin may be hidden in a group, so the jump can look like nothing
  happened (notes added to drafts 188 and 192). A "Back to cafe" link
  was folded into new idea 71.

### Task 201: "Show on map" on the cafe list

- **What changed.** Each row of the cafe list shows "Show on map" under
  the cafe's name, for cafes the map can draw. The rule for "on the map"
  (has a position and is not excluded from matching) now lives in one
  place, used by both the map and the link, so the two cannot drift.
  Merged 2026-12-18 04:44 UTC.
  [PR #142](https://github.com/dpatl/NYC-Cafe-Finder/pull/142).
- **Why.** Opportunity 62, done criteria 1 and 4. 4,458 cafes were on the
  map but nothing led there from the list you use.
- **How it was tested.** 6 acceptance criteria, in brief: cafe 739 gets
  `/map?cafe=739`; the 5 cafes the map cannot draw get nothing; broken
  positions (one coordinate missing, "not a number", infinity) get
  nothing; the link set matches the map's own set exactly (38 of 43
  sample cafes); the list shows exactly 38 links, each in its own cafe's
  row, with the table columns unchanged; checks pass.
  - 45 new tests failed before the build; one older test was narrowed to
    count only cafe-page links in the name cell. A read-only sample of
    live cafes (for example 119 names with accented letters) shaped the
    edge cases. 2,605 tests in total at merge, all passing.
  - Code review: PASS in round 1 with one tidy-up (a duplicate import,
    fixed), and a suggested guard test (now draft 203).
  - Usability check in a real browser: PASS first time. Clicking the link
    for 739 opens the map in "all cafes" view with the panel open; Back
    returns to the list; no sideways scroll at 375 px.
- **Effect on data.** None.
- **Known gaps.** The chosen cafe's pin can sit inside a group (draft
  188). Draft 203 (guard test). New ideas 71 (a "Back to list" link that
  keeps your filters) and 72 (dark theme; the app has none today).

### Opportunity 62 stays open

Criteria 1, 2 and 4 hold. Criterion 3 (Felix Roasting's pin visible at
`/map?cafe=739`) is not met; it is draft task 188 (section 2). 2 tasks
built for $4.63 of the $15 cap, including scoring and planning.

### Ideas scored this pass

Both rejected, on low value: **68** a "What the rules mean" list (plain
labels already show beside every rule, and draft 196 covers the last
raw ones) and **69** sample rows for the longest and unknown rules (both
cases are already covered by tests, and no live rule lacks a label).

## 4. Up next

No task is approved, so the next pass builds nothing until you approve
drafts. If you **approve 188**, it is built first: it closes opportunity
62. Tested by: with the map simulated, choosing a cafe moves the view to
it at a zoom where it leaves its group; no choice, or an unknown id,
does not move the view or crash; the map is not rebuilt; in a real
browser, a grouped sample cafe opened by link shows its highlight.

The next accepted ideas to plan, in rank order:

1. **44, browser test suite** (cap 15 tasks, $40). Real-browser tests on
   `/explore` that must catch task 110's two old bugs, pass 3 runs in a
   row, and need no paid service.
2. **65, cafe list beside the map** (cap 15, $40). The only way to reach
   a map cafe by keyboard or screen reader. Tested by: the list follows
   the visible area and states its count; tab plus Enter opens a cafe's
   panel; a fixed cap on items shown at once for 4,458 cafes; screenshots
   at desktop and phone width.
3. **66, filter chips** for wifi, outlets, open late (cap 10, $25). Data
   is thin (last count: about 94, 38 and 23 cafes). Tested by exact counts
   on the sample data and a plain message when nothing matches.
4. **63** hover names (cap 6, $15), **67** maps and directions links (cap
   6, $15), and **28** match reviews with no candidate cafe (cap 10, $25;
   3,529 of 4,868 pending reviews).

Two new ideas wait to be scored: **71** a "Back to list" link on the map
that keeps the cafe list's filters, and **72** a dark theme.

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
| 12-09 16:17 to 20:33, 4 runs: evaluate 56 to 58, plan 8, build 169 to 172, reports | about 1 h 13 min | 2,028,420 | $11.36 |
| 12-10 to 12-17, 47 idle passes (waiting on your decisions) | seconds each | 0 | $0 |
| 12-17 20:22 Build 173 and 174, report | about 3 h 14 min, of which about 1 h 45 min paused on the usage limit | 1,396,541 | $7.82 |
| 12-18 00:21 Evaluate 62 to 67 and break a tie | 6 min 13 s | 525,878 | $2.94 |
| 12-18 00:28 Refresh code map, plan 43 | 5 min 9 s | 173,301 | $0.97 |
| 12-18 00:33 Build 194 and 195, report | about 36 min | 1,018,007 | $5.70 |
| 12-18 04:22 Evaluate 68 and 69 | 1 min 54 s | 142,097 | $0.80 |
| 12-18 04:24 Refresh code map, plan 62 | 4 min 54 s | 163,005 | $0.91 |
| 12-18 04:28 Build 201 and 202 | about 30 min | 661,056 | $3.70 |
| **Total** | about 14 h 10 min | 17,198,231 | **$132.65** |

The 04:28 build figure excludes this report, which is still being
written.

Inside the 04:28 build:

- **Task 201** (343,257 tokens, $1.92; about 16 min): writing tests
  $0.59, build $0.49, review $0.44, usability check $0.41.
- **Task 202** (317,799 tokens, $1.78; about 13 min): writing tests
  $0.60, build $0.42, review $0.36, usability check $0.40.
- Checks and merges are run by the orchestrator and not counted.

Per opportunity so far:

- **"Show on map" links (62), open: $4.63** of its $15 cap, including its
  scoring and planning; 2 tasks built, 1 criterion left (task 188).
- **Plain-words rule names (43), closed: $5.97** of its $15 cap.
- **Cafe map (8), closed: $16.89** of its $80 cap; 6 tasks built.
- **Data viewer (24), closed: $66.80** of its $100 cap.
- **By-source view (37), closed: $5.79** of its $25 cap.
- **Unlinked mention filters (39), closed: $7.03** of its $25 cap.
- **Scoring ideas 68 and 69: $0.80** ($0.41 and $0.39).
- **Reports, code maps and earlier scoring:** the rest of the total.
