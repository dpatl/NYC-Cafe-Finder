# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2027-01-01, about 23:40 UTC. Since the last report (2026-12-31, about
02:00 UTC): **the places rebuild (152) is finished and closed**. The comparison
(474) and the switch (476) are merged, and the switch changed no live row. No
task is blocked. The front end is a separate factory project, `nyc-cafe-web`,
with its own report in `factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

| What | Now |
| --- | --- |
| Cafes | 4,648 |
| Content creators tracked | 150 |
| Documents | 435 |
| Mentions (one post about one cafe, with the quote), all rows | 1,994 (1,067 linked) |
| Cafe source links (health department 2,209; Overture, an open map dataset, 8,107) | 10,316 rows (5,703 linked); 4,868 match reviews pending |
| Cafes excluded from matching / marked as a chain | 148 / 1,338 |
| Source notes (which download each cafe value came from) | 30,508 |
| Landing tables: health department / Overture / OpenStreetMap | 2,209 / 8,107 / 0 rows |
| Held records (waiting for review, fed to the build) / reviews they hold | 4,613 / 4,868 |

Carried from earlier reports, not re-counted: 72.0% of mentions in use wait for
review (goal 25%); independent cafes with a linked mention 485 of 3,156 (goal
1,500); two or more source types 141 (goal 600); laptop or wifi fact 213 (goal
1,000).

**How places data now flows.** Each source saves what it downloads into its own
holding ("landing") table. `places_build` turns those into comparison
("shadow") tables. `places_publish` is now the only step that writes cafes,
source links, source notes and match reviews, and it does not delete. You run
these by hand from `pipeline.yml`, in that order, each with a dry run (shows
the counts, writes nothing) first. Nothing runs them on a schedule yet. A match
review is resolved by adding a `match_decisions` row, not by editing the review.

**Public database keys** were refused on the holds table and on the new
snapshot tables (checked in review). Older tables were not re-tested; two
smaller gaps remain (items 12 and 14).

## 2. Needs the owner

**No task is blocked.**

- **Triage the 17 drafts left on 152** (listed below). The opportunity is closed,
  so approve only what you still want. Suggested first: 554 and 529.
- **Plan the schedule (10).** Nothing stands in its way now. Reply "plan 10".
- **Drop the switch snapshot?** Five `places_cutover_*` tables keep the state
  from just before the switch. Reply "drop the cut-over tables when <date>" or
  "keep them".
- **Lineage tool (151, project `dev-tools`).** Tasks 477 to 486 are approved, but
  they cannot merge until GitHub Actions billing is fixed for `dpatl/dev-tools`.
  Fix it in GitHub billing settings, then say "billing fixed".

Budget: 152 ended at $37.81 of $40 (list price, not a bill).

### Decisions

1. **What should happen to a value's source note after the switch? (529)**
   Publishing changes a website or phone but never its source note, so the note
   would explain an old value. Reply "529: A" (add a new note, keep the old as
   history), "529: B" (overwrite the note) or "529: C" (accept and document).
   The switch is done, so decide before you publish the first new refresh. Until
   then the health department source notes also keep the older request (13,165
   notes).
2. **Which `@handles` may stay readable in blog text? (441)** Today all are
   replaced, and some are cut in half. Recommended: keep a handle only when it
   names a known cafe of two or more words ("@x_coffee" for "X Coffee"). Reply
   "441: option A and approve" (or B: also one-word cafe names, where a person's
   username could slip through).
3. **One goal of opportunity 60 cannot be met as written (442).** It asks a
   harvest that has already finished to count skipped pages. Recommended: count
   from the saved records. Reply "442: count from the records, approve 442" or
   "keep 60 open until another harvest". 442 also needs 441.
4. **Opportunity 15 (match measurement) is over budget:** $20.21 of $15 (list
   price, not a bill), 2 of 6 tasks done. Reply "raise 15 to $30 and approve
   118, 120, 121", "close 15" or "re-plan 15".
5. **Load OpenStreetMap (13).** The switch is done. In `pipeline.yml` run
   `osm_refresh`, then `places_build`, then `places_publish` (dry run first for
   the last two), or reply "close 13".
6. **The 95 new creators are permanent** (creators are never deleted) and you
   have not read their captions. Reply "spot-check creators: fine" or name any
   that do not belong.
7. **Rejected ideas that asked you something** (reply only if you disagree):
   143, 147 (approve 428 before another creator search?), 153.
8. **Rebuild the cafe profiles** (28 cafes lack one): run `pipeline.yml` with
   step `profiles_refresh`, reply "I ran profiles_refresh".
9. **Do chain brand images count as a location's photo** (90)? Reply "chain
   images count" or "they don't".
10. **Run profile rebuilds daily?** Reply "add profiles_refresh to the daily run"
   or "keep it manual".
11. **Approve or drop task 428** (keep business and media accounts out of creator
    lists). Reply "approve 428" or "drop 428".
12. **Task 331: stop new database functions being callable with the public
    keys.** You need to watch the database change prompt. Reply "approve 331, I
    am here".
13. **Should pages that are only a table of hours count** toward goal 21? Reply
    "count them" or "don't count hours tables".
14. **Supabase's default permissions** still give both public roles full rights
    on things its admin role creates. The factory cannot change this. Ask
    Supabase support, or reply "accept the risk".
15. **Add two model prices** to `factory/config.json`: `claude-opus-5-6` and
    `claude-sonnet-5-6` ran and have no price row, so they are priced as 5-5.
    Reply "price them the same" or give the rates.
16. **More data per cafe (123)** needs a Firecrawl credit budget and a review
    source with no paid key. Reply with both, or leave it.
17. **20 match labels are still blank.** Fill the last column of
    `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`. Reply
    "spot-check: all agree" or "disagree on <ids>".
18. Optional: task 131's 108 mentions have the wrong model label ("relabel").
19. **Should source records keep updating after the switch? (514)** Since 475 a
   refresh no longer updates the name, confidence and raw record on each source
   link, and publishing would not either. Reply "514: update on publish" or "514:
   keep as first loaded".
20. **Delete merged branches on GitHub** (the factory is not permitted to). This
    includes `factory/task-` 372 to 379, 398, 399, 440, 449, 467 to 476, 490
    (with its `-v1`) and 511, including all the 474 branches.

### Draft tasks waiting for approval or triage (56, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>".

- **152 places rebuild (17, opportunity closed):**
  - New: 551 the comparison should also check review scores and reasons; 552 run
    the comparison as a workflow step; 553 make the score correction safe to run
    again after reviews are re-scored; 554 refuse to publish a build older than
    the newest download.
  - Older: 487 the cycle test can miss some table names; 488 refuse a mistyped
    source name; 489 make duplicates fail at build time; 491 one contradictory
    pair of decisions depends on an unrelated record; 492 a hand-merged second
    health permit could rename a cafe; 512 publish could give a cafe a permit
    number linked to another cafe (no such case today); 513 stop a half-finished
    build from publishing; 514 (question 19); 524 and 525 tighter tests and
    checks on held reviews; 529 (question 1); 530 remove the old unused write
    code; 531 test that a missing phone stays empty.
- **60 blog cleanup:** 441, 442 (above; not auto-approved because each has an
  unanswered question), 443, 444, 445.
- **129 creator discovery (closed; optional):** 390, 391, 393, 400, 417, 418
  (your call on three near matches), 428, 434, 435, 436. 404 and 405 improve the
  YouTube search you stopped. Suggested: "drop 404, 405".
- **15 (over budget):** 118, 119 (**changes live rows**), 120, 121.
- **21:** 244 (changes live rows), 245, 246, 247, 269, 270.
- **59:** 248, 249, 250, 251 (may change 186 live rows).
- **52:** 273, 274. Suggested: "drop 273, approve 274".
- **95:** 331 (above). **6 and 20:** 82, 228, 232, 233, 235.

### Ideas

- **Accepted, not planned:** 162, make the test database use the live server's
  settings (the difference that let the score rounding through). Reply "plan 162".
- **Already scored:** 154 accepted, rank 8 (one shared test for database change
  order). 155 rejected; reopen when 27 or 9 is planned. No reply needed.
- **Accepted with no full plan:** 95, 134, 154, 162, 90, 50, 91, 131, 79, 10, 19,
  5, 29, 123, 9, 32, 70, 26, 27, 4, 7, 2, 3. Reply "plan <number>".

### Waiting in your other projects

- **Front end (`nyc-cafe-web`):** 133 draft, 2 approved, 1 in progress, 49 marked
  failed.
- **Lineage explorer (`dev-tools`):** 33 draft, 17 approved, 1 blocked, 2 marked
  failed.

## 3. Recent changes (newest first)

All of the places work serves your 2026-12-30 direction: every source feeds one
cafes build, and no step reads and rewrites the cafes table.

### Task 476, the switch ([PR #306](https://github.com/dpatl/NYC-Cafe-Finder/pull/306))

- **What changed.** Cafes are now written only by `places_publish`. The workflow
  has a new "dry run" tick box for build and publish.
- **Why.** The last step of 152: move the live tables onto the one build.
- **How it was tested.** A snapshot was taken first. From GitHub Actions: build
  dry run, build, publish dry run, publish, second publish. Both publishes
  changed 0 rows. Against the snapshot, all 4,648 cafes, 5,703 links, 4,868
  reviews, 30,508 source notes and 1,067 linked mentions are present and
  unchanged, as are names, chain, exclusion and work-friendly marks. 0
  differences. 8,069 tests passed with a local database, none skipped. One review
  round, passed; three small nits fixed.
- **Effect on data.** No live cafe row changed. Five snapshot tables added (4,648
  cafes, 10,316 links, 4,868 reviews, 30,508 source notes, 1,994 mentions).
- **Known gaps.** 554 (an old build can still be published), 529. The build has
  3 fewer source notes than live (hand-pinned values); publishing keeps them.

### Task 474, comparison with live ([PR #304](https://github.com/dpatl/NYC-Cafe-Finder/pull/304))

- **What changed.** A tool compares the build with the live tables. You chose
  "update in place", so the rounded held match scores were corrected without
  deleting rows.
- **Why.** The switch had to be proved safe first.
- **How it was tested.** All 4,868 held reviews now equal the live ones, scores
  included. The latest build has every cafe, link, review and linked mention,
  with nothing extra. One accepted difference: 13,165 health department source
  notes carry a newer download request in the build, and live keeps the old one.
  7,060 tests passed without a local database (850 skipped). Two review rounds:
  the first found the rounded scores, the second passed.
- **Effect on data.** 3,059 held scores corrected in `cafe_match_holds` (4,613
  rows). Earlier in this task: the hold rows were created, 8,107 Overture records
  were linked to their download, and two websites (cafes 267 and 642) were
  pinned. Live cafes, links, mentions and reviews unchanged.
- **Known gaps.** 551, 552, 553. Nobody has checked whether cafes 267 and 642,
  marked permanently closed by Overture, are still open.

### Opportunity 152, closed as done

Each source writes only its own landing table, the build reads those, and
publish is the only writer of the four cafe tables. A test for loops passes (46
tests). A second publish changes nothing. One part, updating the lineage tool's
description of the flow, belongs to `dev-tools` task 480 and is not done.

Earlier: 475, refreshes only store records
([PR #291](https://github.com/dpatl/NYC-Cafe-Finder/pull/291)); 511, waiting
reviews stay waiting
([PR #289](https://github.com/dpatl/NYC-Cafe-Finder/pull/289)); 473, publish
without deleting ([PR #281](https://github.com/dpatl/NYC-Cafe-Finder/pull/281));
471, state copied into the new tables
([PR #279](https://github.com/dpatl/NYC-Cafe-Finder/pull/279)); 490
([#276](https://github.com/dpatl/NYC-Cafe-Finder/pull/276)); 469, the build step
([#274](https://github.com/dpatl/NYC-Cafe-Finder/pull/274)); 470
([#271](https://github.com/dpatl/NYC-Cafe-Finder/pull/271)); 472, 467, 468
([#262](https://github.com/dpatl/NYC-Cafe-Finder/pull/262),
[#263](https://github.com/dpatl/NYC-Cafe-Finder/pull/263),
[#264](https://github.com/dpatl/NYC-Cafe-Finder/pull/264)); 449, which stopped
YouTube search ([#260](https://github.com/dpatl/NYC-Cafe-Finder/pull/260)).

The code map `factory/CODEBASE.md` is 1,698 lines against a limit of 200 and
needs condensing; no task exists for that yet.

## 4. Up next

**No task in this project is approved**, so nothing will be built until you
approve some or plan an opportunity. Most useful next:

1. **554, refuse a stale build.** Stops an old build overwriting newer data.
   Tests: a build older than the newest download is refused, even in dry run; a
   newer one publishes; an override says so.
2. **529, source notes after a change** (your A, B or C above). Test: a record
   changes a website between two builds, and existing notes are still kept.
3. **Plan 10, scheduled refreshes.** Acceptance criteria come from planning.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured. This report is not included.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Finish 474 and 476 | about 1.6 hours | 630,189 | $3.12 |

The token and cost figures leave out the 476 implementer, whose usage was not
recorded. No Firecrawl credits are recorded for this run.

All runs of this project to date, this report not included: **72,374,549 tokens,
$391.19**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 152 Places rebuild (closed) | $37.81 | $40 | 12 of 29 (17 draft) |
| 60 Blog cleanup | $3.20 | $25 | 1 of 6 |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
