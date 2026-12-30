# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-30, about 11:30 UTC. Since the last report (about 07:10 UTC): the
first three pieces of the places rebuild (152) merged, YouTube search was stopped
on your word, and **8 approved tasks are ready or queued.** The product data did
not change. The front end is a separate factory project, `nyc-cafe-web`, with its
own report in `factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

| What | Now |
| --- | --- |
| Cafes | 4,648 |
| Content creators tracked | 150 |
| Documents | 435 |
| Mentions (one post about one cafe, with the quote), all rows | 1,994 (1,067 linked) |
| Mentions in use | 1,930 |
| Mentions in use waiting for review (goal: 25% or less) | 1,390 (72.0%) |
| Cafe source links (health department and Overture, an open map dataset) | 10,316 rows; 4,868 match reviews pending |
| Cafes excluded from matching / marked as a chain | 148 / 1,338 |

Carried from earlier reports, not re-counted (nothing was loaded since): cafes
with a linked mention 559 (369 confirmed), cafes with a creator's linked mention
103, cafe profiles 531 (28 cafes with a mention have none), independent cafes
with a linked mention 485 of 3,156 (goal of 21: 1,500), cafes with two or more
source types 141 (goal 600), cafes with a laptop or wifi fact 213 (goal 1,000),
cafes with opening hours or from OpenStreetMap 0. 108 of 109 automatic links on
the hand-labelled set are right.

**Places rebuild (152).** Ten new empty tables and the core "build" logic exist,
but nothing runs them yet. The old refresh steps still read and rewrite the cafes
table.

**Public database keys** cannot read the ten new tables (checked live today).
Older tables were not re-tested; two smaller gaps remain (items 11 and 13).

## 2. Needs the owner

No task is blocked. The next pass has work without any answer from you.

### Decisions

1. **Which `@handles` may stay readable in blog text? (441)** Today all are
   replaced, and some are cut in half. Recommended: keep a handle only when it
   names a known cafe of two or more words ("@x_coffee" for "X Coffee"). Reply
   "441: option A and approve" (or B: also one-word cafe names, where a person's
   username could slip through).
2. **One goal of opportunity 60 cannot be met as written (442).** It asks a
   harvest that has already finished to count skipped pages. Recommended: count
   from the saved records. Reply "442: count from the records, approve 442" or
   "keep 60 open until another harvest". 442 also needs 441.
3. **Opportunity 15 (match measurement) is over budget:** $20.21 of $15 (list
   price, not a bill), 2 of 6 tasks done. Reply "raise 15 to $30 and approve
   118, 120, 121", "close 15" or "re-plan 15".
4. **Load OpenStreetMap (13).** Run workflow `pipeline.yml` with step
   `osm_refresh`, reply "I ran osm_refresh" or "close 13".
5. **The 95 new creators are permanent** (creators are never deleted) and you
   have not read their captions. Reply "spot-check creators: fine" or name any
   that do not belong.
6. **Rejected ideas that asked you something** (reply only if you disagree):
   143 (should drafts 417 and 436 land before the next creator harvest?), 147
   (if another creator search is planned, approve 428 first?), 153 (may an agent
   confirm a mention link from evidence, or should it wait for 9?).
7. **Rebuild the cafe profiles** (28 cafes lack one): run `pipeline.yml` with
   step `profiles_refresh`, reply "I ran profiles_refresh".
8. **Do chain brand images count as a location's photo** (90)? Reply "chain
   images count" or "they don't".
9. **Run profile rebuilds daily?** Reply "add profiles_refresh to the daily run"
   or "keep it manual".
10. **Approve or drop task 428** (keep business and media accounts out of creator
    lists). Reply "approve 428" or "drop 428".
11. **Task 331: stop new database functions being callable with the public
    keys.** You need to watch the database change prompt. Reply "approve 331, I
    am here".
12. **Should pages that are only a table of hours count** toward goal 21? Reply
    "count them" or "don't count hours tables".
13. **Supabase's default permissions** still give both public roles full rights
    on things its admin role creates. The factory cannot change this. Ask
    Supabase support, or reply "accept the risk".
14. **Prices for newer model versions** are missing from `factory/config.json`
    (they are priced as 5-5). Reply "price them the same" or give the rates.
15. **More data per cafe (123)** needs a Firecrawl credit budget and a review
    source with no paid key. Reply with both, or leave it.
16. **20 match labels are still blank.** Fill the last column of
    `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`. Reply
    "spot-check: all agree" or "disagree on <ids>".
17. Optional: task 131's 108 mentions carry the wrong model label. Reply
    "relabel" or ignore.
18. **Delete merged branches on GitHub** (the factory is not permitted to). This
    includes `factory/task-` 372 to 379, 398, 399, 440, 449, 467, 468 and 472;
    many older ones also remain.

### Draft tasks waiting for approval or triage (44, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>".

- **152 places rebuild (new):** 487 the cycle test can miss some table names;
  488 refuse a mistyped source name in match decisions; 489 make duplicates fail
  at build time, not at publish; 491 one contradictory pair of decisions is
  handled differently depending on an unrelated record; 492 merging a second
  health permit into a cafe by hand could rename it. 152 allows 15 worked tasks
  and already has 16 on file, so approving all five leaves one over.
- **60 blog cleanup:** 441, 442 (above), 443, 444, 445.
- **129 creator discovery (closed; optional):** 390, 391, 393, 400, 417, 418
  (your call on three near matches), 428, 434, 435, 436. 404 and 405 improve the
  YouTube search you stopped. Suggested: "drop 404, 405".
- **15 (over budget):** 118, 119 (**changes live rows**), 120, 121.
- **21:** 244 (changes live rows), 245, 246, 247, 269, 270.
- **59:** 248, 249, 250, 251 (may change 186 live rows).
- **52:** 273, 274. Suggested: "drop 273, approve 274".
- **95:** 331 (above). **6 and 20:** 82, 228, 232, 233, 235.

### Ideas

- **New proposals, not yet scored:** 154 (one shared test for database change
  order, instead of ten hand-kept lists) and 155 (catch contradictory match
  decisions when they are recorded). No reply needed; the next evaluation scores
  them.
- **Accepted with no full plan:** 95, 134, 90, 50, 91, 131, 123, 5, 79, 19, 29,
  9, 32, 70, 26, 10, 27, 4, 7, 2, 3. Reply "plan <number>".

### Waiting in your other projects

- **Front end (`nyc-cafe-web`):** 89 draft, 19 approved, 2 in progress, 48
  marked failed.
- **Lineage explorer (`dev-tools`):** 33 draft, 17 approved, 1 blocked, 2 marked
  failed.

## 3. Recent changes (newest first)

All of the places work serves your 2026-12-30 direction: every source feeds one
cafes build, and no step reads and rewrites the cafes table.

### Task 468, the core cafes build ([PR #264](https://github.com/dpatl/NYC-Cafe-Finder/pull/264))

- **What changed.** A function that turns landed source records, pinned cafe ids,
  match decisions and hand edits into cafes, links and reviews. It touches no
  database.
- **Why.** It replaces matching that reads the tables it then writes.
- **How it was tested.** Same result for 20 shuffled input orders; pinned ids
  keep all their keys; hand edits and rejections hold. 6,270 tests pass (590
  database tests skipped). Two review rounds: round 1 found a rejected link could
  come back for a newly created cafe; fixed, then passed (12,000 random cases, no
  violation).
- **Effect on data.** None.
- **Known gaps.** 490 (approved), 491, 492.

### Task 467, ten new tables ([PR #263](https://github.com/dpatl/NYC-Cafe-Finder/pull/263))

- **What changed.** Added empty tables: one landing table per source (health
  department, Overture, OpenStreetMap), three for pinned ids, decisions and hand
  edits, and four "shadow" tables where a build is written for comparison before
  it goes live.
- **Why.** The sources and the build each need somewhere of their own to write.
- **How it was tested.** 132 new tests; 6,915 pass with a local database. One
  review round, passed. Applied to the live database and checked: the public keys
  are refused and the cafe tables are identical before and after.
- **Effect on data.** No rows added or changed.
- **Known gaps.** 488, 489.

### Task 472, no-loop test ([PR #262](https://github.com/dpatl/NYC-Cafe-Finder/pull/262))

- **What changed.** A list of what every places step reads and writes, and a test
  that fails if they form a loop.
- **Why.** It is how you can tell the rebuild really is one-way.
- **How it was tested.** It finds the loop in today's refresh code and none in
  the planned design; 300 random graphs agree with a standard library check.
  6,235 tests pass. One review round, passed.
- **Effect on data.** None.
- **Known gaps.** Checks of the real code against the plan are marked "expected
  to fail" until tasks 469, 470, 473 and 475. 487.

### Task 449, YouTube search stopped ([PR #260](https://github.com/dpatl/NYC-Cafe-Finder/pull/260))

- **What changed.** The YouTube search step now refuses to make any request.
- **Why.** You said "Stop YouTube search"; YouTube's rules for automated visitors
  disallow the search page.
- **How it was tested.** New tests with the network blocked; 6,193 pass. Built
  and checked by the coordinator, with no separate reviewer.
- **Effect on data.** None. Earlier YouTube creators and candidates stay.

Earlier today: task 440, cleaner blog text
([PR #255](https://github.com/dpatl/NYC-Cafe-Finder/pull/255)).

The code map `factory/CODEBASE.md` is 1,591 lines against a limit of 200 and
needs condensing; no task exists for that yet.

## 4. Up next

All belong to 152. The first four can start now.

1. **470, land the health department records.** The build needs them in their own
   table. Tests: 2,209 rows; a second run keeps the count and first-seen dates.
2. **471, copy today's Overture records, cafe ids and hand edits** into the new
   tables, so nothing is lost. Tests: 8,107 Overture rows, 5,703 pinned links, all
   4,648 cafes covered, existing tables unchanged.
3. **469, the build step** that writes the shadow tables. Tests: reads only its
   six inputs; dry run writes nothing; two runs give the same rows.
4. **490, fix a merge-of-a-merge that is held for review** instead of linked.
   Tests: chains link to the final cafe; loops are held for review.

Then 473 (publish without ever deleting), 474 (compare with live), 475 (refresh
steps only land data) and 476 (the switch, with a before/after comparison).

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Re-score 152 | 3 min | 109,675 | $0.61 |
| Stop YouTube search (449) | 12 min | none recorded | none recorded |
| Plan 152 | 7 min | 152,698 | $0.86 |
| Build 472, 467, 468 (side by side) | 65 min | 1,442,148 | $6.84 |

No Firecrawl credits or Monid calls (a paid TikTok data service) recorded for
152.

All runs of this project to date, this report not included: **65,482,324 tokens,
$358.91**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 152 Places rebuild | $8.94 | $40 | 3 of 16 (8 approved, 5 draft) |
| 60 Blog cleanup | $3.20 | $25 | 1 of 6 |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
