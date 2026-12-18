# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-18. It covers the unattended pass from 00:21 to about 01:07
UTC: 6 ideas scored, opportunity 43 (plain-words names for match rules)
planned, both its tasks (194 and 195) built and merged, and the opportunity
closed as done. Numbers were read live from Supabase at about 01:10 UTC.

## 1. Where the product stands

**You have a working owner viewer and cafe map, on your own computer only.**
Run `npm --prefix web run viewer`. There is still **no public app**: you
chose "local only" on 2026-12-17, so nothing is hosted.

What you can do today:

- `/map`: a map of NYC cafes (work-friendly by default, a switch for all),
  with a panel of each cafe's attributes, quotes and source links;
- the cafe list, a page per cafe, Conflicts and Explore, as before;
- **new this pass:** every place that showed a raw match rule name (for
  example `review_no_hint`) now shows plain words first ("No usable location
  given"), with the raw name small and grey beside it. A "match rule" is the
  reason the pipeline gave for linking, or not linking, a post to a cafe.
  This applies to unmatched mentions and the rule filter on Conflicts, the
  match info on a cafe page, and review rows in the Conflicts panel.

Not built yet: a list beside the map, filters by wifi or outlets, "show on
map" links, hover names, directions links, and a view of match reviews that
have no candidate cafe (all scored and waiting; see section 4).

| What | Now | Previous report (12-17) |
| --- | --- | --- |
| Front end tasks merged | 24 | 22 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks waiting for you | 49 | 46 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the smoke run) | 2,549 (9 pages) | 2,354 (9 pages) |
| Accepted ideas waiting to be planned | 7 | 3 |
| Cost of opportunity 43 (list price, not a bill) | $5.97 of $15 cap | - |

Live data (kept by the pipeline project, `nyc-cafe-finder`), unchanged
since the last report: 4,648 cafes; 20 creators; 275 documents; 1,168 live
mentions, of which 606 are linked to a cafe (300 confirmed, 306 still
marked for review) and 562 are unlinked. 4,868 cafe match reviews are
pending, 3,529 of them with no candidate cafe.

## 2. Needs the owner

**Blocked tasks:** none. **Planner drafts to approve:** none (autopilot
approved 194 and 195 because their plan was clear).

**1. Triage the follow-up drafts** with `/factory-approve`. 49 drafts are
waiting; each is a small fix or idea raised by a reviewer or usability
check. Reply **"approve <ids>"** or **"reject <ids>"**.

New this pass (opportunity 43, now closed):
- **196** the "How conflicts are decided" box still shows 3 rule names raw;
  give them the plain labels too.
- **197** add labels for 4 rules the pipeline can produce but live data
  does not use yet, plus a test that fails if the pipeline and the viewer's
  rule lists drift apart.
- **198** mentions whose match details have no rule are dropped by the
  viewer. A read today found 23 such rows, all of them replaced (superseded)
  older rows, so no live mention is affected yet; **"reject 198"** is
  reasonable if you prefer to wait.

From the map work (opportunity 8): **188** (zoom to a chosen cafe inside a
group; opportunity 62 needs it, see section 4), **189** (message when map
tiles fail), **190** (credit line on phones), **191** (cafe with no map
position), **192** (panel cue on phones and tablets), **193** (websites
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

**2. Two older drafts need a decision** (carried over):
- **Task 123**, Reddit comment links in the sample data. Reply **"123: keep
  the links"** or **"123: strip the links"**.
- **Task 140**, two posts tied for the newest date. Reply **"140: option
  b"** (show the tie) or **"140: keep as is"**.

**3. Do the first live run of the viewer** (carried over; only you can).
Copy `web/.env.example` to `web/.env.local`, fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run
`npm --prefix web run viewer`. You should see "live" and 4,648 cafes, and
`/map` should show 269 work-friendly cafes. If it fails, reply with the
one-line message on screen (it never shows the key).

**4. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is still empty, so the factory runs the
checks by hand. Proposed: `npm --prefix web run lint`, `npm --prefix web
run typecheck`, `npm --prefix web test`. Reply **"set the checks as
proposed"**.

## 3. Recent changes

Newest first. Tasks 173, 174 and earlier are in the previous report (PRs
#119 to #131). PR #133 refreshed the factory's map of the code
(`CODEBASE.md`) and changed no app code.

### Task 195: plain rule labels on every page that shows a rule

- **What changed.** A small shared piece (`RuleName`) now shows the plain
  label first and the raw rule name in small grey type, in brackets and as
  a hover title. It is used on unmatched mentions (Conflicts), the match
  info on a cafe page, and review rows in the Conflicts panel. Long labels
  wrap to fit a phone. Merged 2026-12-18 01:06 UTC.
  [PR #135](https://github.com/dpatl/NYC-Cafe-Finder/pull/135).
- **Why.** Opportunity 43, done criterion 3: raw codes like
  `review_no_hint` meant nothing to a reader.
- **How it was tested.** 7 acceptance criteria, in brief: each of the 3
  pages shows the label as main text and the raw name only as secondary
  text; an unknown rule shows "Other match rule (some_new_rule)" with the
  raw name once; a test scans all page code for a raw rule shown as main
  text; no hard-coded colours; checks pass.
  - 26 tests written first, covering all 22 rules at all 3 pages, plus
    odd names; 2,549 tests in total and 9 smoke pages, all passing.
  - Code review: PASS in round 1, with 2 comment-only notes (fixed).
  - Usability check in a real browser: PASS first time. Labels read first;
    no sideways scroll at phone width (375 px) even with the longest label.
- **Effect on data.** None. The app only reads.
- **Known gaps.** Draft 198 (mentions with no rule). New idea 69 (sample
  rows for the longest and unknown rules, so checks see them on real
  pages) is waiting to be scored.

### Task 194: plain-words labels for all 22 match rules

- **What changed.** One list in the Conflicts wording file gives a plain
  label for each of the 22 rule names found in live data (14 on mentions,
  8 on match reviews); before, only 3 had words. Each label carries a note
  naming the pipeline file its meaning was read from. The rule filter on
  Conflicts uses the labels. Merged 2026-12-18 00:54 UTC.
  [PR #134](https://github.com/dpatl/NYC-Cafe-Finder/pull/134).
- **Why.** Opportunity 43, done criteria 1, 2 and 4.
- **How it was tested.** 8 acceptance criteria, in brief: every one of the
  22 rules gets a label that differs from the raw name and has no
  underscore; no two rules share a label; the 3 rules that already had
  words keep them; unknown or blank rules fall back to "Other match rule
  (...)", including tricky names like `toString`; the filter option shows
  the label but still filters by the raw name; checks pass.
  - 137 tests written first (all failing before the build), using a sample
    of live rule names; 2,523 tests in total at merge.
  - Code review: PASS in round 1, with 2 wording notes: two labels were
    misleading ("low confidence" and a 2 km phone match). Both reworded.
  - Usability check: CHANGES. On a 375 px phone the longer labels made the
    Rule dropdown push the page about 165 px sideways. Fixed (filter fields
    go full width on phones; a test locks this in) and re-checked: PASS,
    the dropdown fits at 327 px.
- **Effect on data.** None.
- **Known gaps.** Drafts 196 (the "How conflicts are decided" box) and 197
  (4 rules not yet in live data, and a drift test). New idea 68 (a "What
  the rules mean" list on Conflicts) is waiting to be scored.

### Opportunity 43 closed

All 5 done criteria hold: one list of 22 labels, tests for each, plain
labels on all 3 pages, the same labels in the rule filter, checks passing.
2 tasks built for $5.97 of its $15 cap. Drafts 196 to 198 stay as backlog.

### Ideas scored this pass

Accepted: **62** "show on map" links, **63** cafe name on hover, **65**
cafe list beside the map, **66** wifi/outlets/open-late filter chips, **67**
Google Maps and directions links. Rejected: **64** "near me", because the
map runs only on your computer, so it would locate your desk, and phones
block location over a home-network address. A tie in the ranking was
re-scored (66, 44, 28 and 67).

## 4. Up next

No task is approved. On the next pass the factory will plan the
top-ranked accepted idea and, if its plan is clear, approve and build it
on autopilot. In rank order:

1. **62, "Show on map" from the cafe list and cafe page** (cap 6 tasks,
   $15). 4,458 of 4,648 cafes are on the map, but no page links to it.
   Tested by: a link on the 38 of 43 sample cafes that are on the map and
   none on the other 5; `/cafes/739` links to `/map?cafe=739`; that cafe's
   marker is visible, not hidden in a group (this needs draft 188, which
   will be built with it), shown by screenshot.
2. **44, browser test suite** (cap 15, $40). Real-browser tests on
   `/explore` that must catch task 110's two old bugs, run 3 times in a row
   without failing, with no paid service; also load `/map`.
3. **65, cafe list beside the map** (cap 15, $40). The only way to reach a
   map cafe by keyboard or screen reader. Tested by: the list follows the
   visible area and states its count; tab plus Enter opens a cafe's panel;
   at most a fixed number of items at once on 4,458 cafes; screenshots at
   desktop and phone width.
4. **66, filter chips** (cap 10, $25). Data is thin: today about 94 cafes
   have wifi evidence, 38 outlets and 23 open late. Tested by exact counts
   on the sample data and a plain message when nothing matches.
5. **63** hover names (cap 6, $15), **67** maps and directions links (cap
   6, $15), and **28** match reviews with no candidate cafe (cap 10, $25;
   3,529 of 4,868 pending reviews).

Two new ideas wait to be scored: **68** a "What the rules mean" list and
**69** sample rows for the longest and unknown rules.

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
| 12-18 00:33 Build 194 and 195 | about 33 min | 912,354 | $5.11 |
| **Total** | about 13 h 30 min | 16,126,420 | **$126.65** |

The 12-18 build figure excludes this report, which is still being written.

Inside the 12-18 build:

- **Task 194** (553,085 tokens, $3.10; about 21 min): writing tests $0.58,
  build $0.49, review $0.48, review fixes $0.31, usability check $0.51,
  phone fix $0.36, re-check $0.37.
- **Task 195** (359,269 tokens, $2.01; about 12 min): writing tests $0.69,
  build $0.48, review $0.38, usability check $0.45.
- Checks and merges are run by the orchestrator and not counted.

Per opportunity so far:

- **Plain-words rule names (43), closed: $5.97** of its $15 cap,
  including its scoring and planning; 2 tasks built.
- **Cafe map (8), closed: $16.89** of its $80 cap; 6 tasks built.
- **Data viewer (24), closed: $66.80** of its $100 cap.
- **By-source view (37), closed: $5.79** of its $25 cap.
- **Unlinked mention filters (39), closed: $7.03** of its $25 cap.
- **Scoring ideas 62 to 67: $2.58**, between $0.41 and $0.46 each, plus
  $0.37 for the tie-break.
- **Reports, code maps and earlier scoring:** the rest of the total.
