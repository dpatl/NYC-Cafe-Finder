# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-31, about 02:00 UTC. Since the last report (2026-12-30, about
20:15 UTC): two more pieces of the places rebuild (152) merged: **waiting match
reviews are now an input of the build**, and **the two refresh steps only store
new records**. The comparison build now matches your live cafes, but the task
that proves it (474) is **blocked and needs your confirmation of one database
delete**. Cafes, mentions and links did not change. The front end is a separate
factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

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
| New landing tables: health department / Overture / OpenStreetMap | 2,209 / 8,107 / 0 rows |
| Pinned source-to-cafe links / hand-edit overrides | 5,703 / 3 |
| Held records (waiting for review, fed to the build) / reviews they hold | 4,613 / 4,868 |
| Comparison ("shadow") build: cafes / match reviews (not published) | 4,648 / 4,868 |

Carried, not re-counted: 72.0% of mentions in use wait for review (goal 25%);
independent cafes with a linked mention 485 of 3,156 (goal 1,500); two or more
source types 141 (goal 600); laptop or wifi fact 213 (goal 1,000).

**Places rebuild (152).** The pieces exist to land records, "build" cafes into
four comparison tables (called shadow tables) and publish that build without
deleting anything. The latest build has all 4,648 cafes, 5,703 links, 4,868
pending reviews and 1,067 linked mentions, and nothing extra. One difference
group is accepted: on 13,165 health department source notes the build carries a
newer download request, and publishing would keep the old one. That comparison
did not check review scores, and 3,059 of the 4,868 held scores are stored
rounded to 6 digits (checked today). **The publish step has never been
called**, so your live cafes are untouched. The refresh steps no longer read or
rewrite cafes.

**Public database keys** were refused on the holds table (checked in review) and
on the ten tables before it when created. Older tables were not re-tested; two
smaller gaps remain (items 12 and 14).

## 2. Needs the owner

**One task is blocked: 474.** The one-time copy of waiting reviews saved 3,059
of 4,868 match scores with fewer digits than live has. The code is fixed on
branch `factory/task-474-places-compare-v2`. Correcting the live rows means
deleting the 4,613 copied rows of the holds table and writing them again in one
transaction, and the database asks a person to confirm a delete. No cafe,
mention or review row is touched. **Reply "resume task 474" in a session where
you are present**, or say that updating the scores in place is acceptable. The
switch (476) waits on this.

Please do **not** run `overture_refresh`, `osm_refresh` or `dohmh_land` until
the switch is done: new records would mix into the comparison.

Budget: 152 has spent $34.69 of $40 (list price, not a bill), so $5.31 is left
for 474 and 476. The cap is not reached.

### Decisions

1. **What should happen to a value's source note after the switch? (529)**
   Publishing changes a website or phone but never its source note, so the note
   would explain an old value. Reply "529: A" (add a new note, keep the old as
   history), "529: B" (overwrite the note) or "529: C" (accept and document).
   Needed before the first refresh after the switch is published.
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
5. **Load OpenStreetMap (13).** Wait until task 476 is done, then run workflow
   `pipeline.yml` with step `osm_refresh`, or reply "close 13".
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
    includes `factory/task-` 372 to 379, 398, 399, 440, 449, 467 to 473, 475, 490
    (with its `-v1`) and 511. Keep both `factory/task-474-places-compare-v1` and
    `-v2` until 474 merges; the one with no suffix can go.

### Draft tasks waiting for approval or triage (52, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>".

- **152 places rebuild (13):** 487 the cycle test can miss some table names; 488
  refuse a mistyped source name in match decisions; 489 make duplicates fail at
  build time; 491 one contradictory pair of decisions depends on an unrelated
  record; 492 a hand-merged second health permit could rename a cafe; 512 publish
  could give a cafe a permit number linked to another cafe (no such case today);
  513 stop a half-finished build from publishing; 514 (question 19); 524 and 525
  tighter tests and checks on held reviews; 529 (question 1); 530 remove the old
  unused write code; 531 test that a missing phone stays empty. 152 allows 15
  worked tasks; 11 are worked and 476 makes 12, so only 3 of these 13 fit.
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

- **New, not scored:** 162, make the test database use the live server's
  settings (the difference that let the score rounding through). No reply needed.
- **Already scored:** 154 accepted, rank 8 (one shared test for database change
  order). 155 rejected; reopen when 27 or 9 is planned. No reply needed.
- **Accepted with no full plan:** 95, 134, 154, 90, 50, 91, 131, 79, 10, 19, 5,
  29, 123, 9, 32, 70, 26, 27, 4, 7, 2, 3. Reply "plan <number>".

### Waiting in your other projects

- **Front end (`nyc-cafe-web`):** 119 draft, 7 approved, 48 marked failed.
- **Lineage explorer (`dev-tools`):** 33 draft, 17 approved, 1 blocked, 2 marked
  failed.

## 3. Recent changes (newest first)

All of the places work serves your 2026-12-30 direction: every source feeds one
cafes build, and no step reads and rewrites the cafes table.

### Task 475, refreshes only store records ([PR #291](https://github.com/dpatl/NYC-Cafe-Finder/pull/291))

- **What changed.** `overture_refresh` and `osm_refresh` now only save what they
  download into their own holding ("landing") tables. They no longer read or
  change cafes.
- **Why.** Your direction: no step reads and rewrites the cafes table.
- **How it was tested.** Tests: neither step touches cafe tables; running twice
  changes nothing; a failed fetch writes nothing; the no-loop test now passes.
  6,912 tests pass offline and the 818 database tests pass locally. One review,
  passed; it also broke the code five ways on purpose and the tests caught all
  five.
- **Effect on data.** None. No live write.
- **Known gaps.** 529, 530, 531. Until the switch, a refresh changes no cafe.

### Task 511, waiting reviews stay waiting ([PR #289](https://github.com/dpatl/NYC-Cafe-Finder/pull/289))

- **What changed.** A new table, `cafe_match_holds`, lists records waiting for
  review. The build keeps them unlinked with their reviews until you decide or
  the record changes in a way that matters.
- **Why.** The first comparison (474) lost 372 reviews and invented 424.
- **How it was tested.** 140 new tests, including a sample of 251 real held
  records; 6,898 tests pass. One review, passed: the live table was created
  empty, public keys are refused and live counts did not change.
- **Effect on data.** The new table only.
- **Known gaps.** 524, 525.

### Task 474, comparison: blocked, nothing merged

- **What happened.** On the second attempt the holds table was filled (4,613
  records, 4,868 reviews) and the build run again. Cafes, links, reviews and
  mentions all match. The review then found the rounded scores (one round, sent
  back). The fix is written and tested; applying it needs you (section 2).
- **Effect on data.** `cafe_match_holds`: 4,613 rows added. Shadow tables
  rewritten. Live cafes, links, mentions and reviews: unchanged.
- **Known gaps.** The comparison report is on the task branch only. Nobody has
  checked whether cafes 267 and 642, marked permanently closed by Overture, are
  still open.

Earlier (2026-12-30): 473, publish without deleting
([PR #281](https://github.com/dpatl/NYC-Cafe-Finder/pull/281)); 471, today's
state copied into the new tables
([PR #279](https://github.com/dpatl/NYC-Cafe-Finder/pull/279)); 490, chains of
manual merges ([PR #276](https://github.com/dpatl/NYC-Cafe-Finder/pull/276));
469, the build step
([PR #274](https://github.com/dpatl/NYC-Cafe-Finder/pull/274)); 470, health
department records landed
([PR #271](https://github.com/dpatl/NYC-Cafe-Finder/pull/271)); 472, 467, 468
([#262](https://github.com/dpatl/NYC-Cafe-Finder/pull/262),
[#263](https://github.com/dpatl/NYC-Cafe-Finder/pull/263),
[#264](https://github.com/dpatl/NYC-Cafe-Finder/pull/264)); and 449, which
stopped YouTube search ([#260](https://github.com/dpatl/NYC-Cafe-Finder/pull/260)).

The code map `factory/CODEBASE.md` is 1,652 lines against a limit of 200 and
needs condensing; no task exists for that yet.

## 4. Up next

Nothing approved can start until 474 is unblocked.

1. **474, finish the comparison.** Replace the held rows, compare scores
   exactly, run the build once, refresh the report, review again.
2. **476, the switch** (approved, waits on 474). Tests: every one of the 4,648
   cafes, 5,703 links, 4,868 reviews, 30,508 source notes and 1,067 mention
   links survives; chain and exclusion marks are unchanged; a second publish
   changes 0 rows; the build has a dry run from GitHub Actions. The Actions
   workflow cannot yet pass the dry-run setting, so that has to be wired.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured. This report is not included.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Build 511, 475; 474 attempt 2 | about 3.5 hours | 1,909,494 | $9.04 |

No Firecrawl credits are recorded for this run.

All runs of this project to date, this report not included: **71,422,230 tokens,
$386.63**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 152 Places rebuild | $34.69 | $40 | 10 of 25 (1 blocked, 1 approved, 13 draft) |
| 60 Blog cleanup | $3.20 | $25 | 1 of 6 |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
