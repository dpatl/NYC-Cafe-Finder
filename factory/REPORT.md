# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-30, about 20:15 UTC. Since the last report (about 16:05 UTC): two
more pieces of the places rebuild (152) merged: **today's Overture records and
cafe ids are now copied into the new tables**, and the publish step exists. The
first live "build" did not reproduce today's review list, so it must not be
published; the fix is planned as a new task. **4 approved tasks remain.** Cafes,
mentions and links did not change. The front end is a separate factory project,
`nyc-cafe-web`, with its own report in `factory/nyc-cafe-web/REPORT.md`.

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
| Comparison ("shadow") build: cafes / match reviews (not publishable) | 4,655 / 4,920 |

Carried from earlier reports, not re-counted (no mentions were loaded since):
mentions in use 1,930, of which 1,390 (72.0%) wait for review (goal: 25% or
less); cafes with a linked mention 559 (369 confirmed), with a creator's linked
mention 103; cafe profiles 531 (28 cafes with a mention have none); independent
cafes with a linked mention 485 of 3,156 (goal of 21: 1,500); cafes with two or
more source types 141 (goal 600); with a laptop or wifi fact 213 (goal 1,000);
with opening hours or from OpenStreetMap 0. 108 of 109 automatic links on the
hand-labelled set are right.

**Places rebuild (152).** The pieces exist to land records, "build" cafes into
four comparison tables (called shadow tables) and publish that build without
deleting anything. The build ran on live data for the first time. It kept all
4,648 cafes, 5,703 links and 1,067 linked mentions, but only 4,496 of the 4,868
pending match reviews: 372 missing, 424 new, plus 7 cafes and 12 links that do
not exist today. **The publish step has never been called**, so your live cafes
are untouched. The old refresh steps still read and rewrite the cafes table.

**Public database keys** could not read the ten new tables when they were
created. Older tables were not re-tested; two smaller gaps remain (items 11
and 13).

## 2. Needs the owner

No task is blocked and no cap is newly reached. The next pass has work without
any answer from you. Please do **not** run `overture_refresh`, `osm_refresh` or
`dohmh_land` until the switch to the new flow (task 476) is done: new records
would mix with the differences being checked.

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
4. **Load OpenStreetMap (13).** Wait until task 476 is done, then run workflow
   `pipeline.yml` with step `osm_refresh`, or reply "close 13".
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
14. **Add two model prices** to `factory/config.json`: `claude-opus-5-6` and
    `claude-sonnet-5-6` ran and have no price row, so they are priced as 5-5.
    Reply "price them the same" or give the rates.
15. **More data per cafe (123)** needs a Firecrawl credit budget and a review
    source with no paid key. Reply with both, or leave it.
16. **20 match labels are still blank.** Fill the last column of
    `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`. Reply
    "spot-check: all agree" or "disagree on <ids>".
17. Optional: task 131's 108 mentions carry the wrong model label. Reply
    "relabel" or ignore.
18. **Should source records keep updating after the switch? (514)** Today the
   old refresh steps update the name, confidence and raw record on each source
   link; after the switch nothing would. Reply "514: update on publish" or "514:
   keep as first loaded".
19. **Delete merged branches on GitHub** (the factory is not permitted to). This
    includes `factory/task-` 372 to 379, 398, 399, 440, 449, 467 to 473 and 490 (with
    its kept first attempt, `-v1`). Keep `factory/task-474-places-compare-v1`:
    task 474 reuses it. The same commit without `-v1` can go.

### Draft tasks waiting for approval or triage (47, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>".

- **152 places rebuild:** 487 the cycle test can miss some table names; 488
  refuse a mistyped source name in match decisions; 489 make duplicates fail at
  build time; 491 one contradictory pair of decisions depends on an unrelated
  record; 492 a hand-merged second health permit could rename a cafe; 512 publish
  could give a cafe a permit number linked to another cafe (no such case today);
  513 stop a half-finished build from publishing; 514 (question 18). 152 allows
  15 worked tasks; 12 are done or approved, so only 3 of these 8 fit.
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

- **Already scored:** 154 accepted, rank 8 (one shared test for database change
  order). 155 rejected; reopen when 27 or 9 is planned. No reply needed.
- **Accepted with no full plan:** 95, 134, 154, 90, 50, 91, 131, 79, 10, 19, 5,
  29, 123, 9, 32, 70, 26, 27, 4, 7, 2, 3. Reply "plan <number>".

### Waiting in your other projects

- **Front end (`nyc-cafe-web`):** 107 draft, 12 approved, 48 marked failed.
- **Lineage explorer (`dev-tools`):** 33 draft, 17 approved, 1 blocked, 2 marked
  failed.

## 3. Recent changes (newest first)

All of the places work serves your 2026-12-30 direction: every source feeds one
cafes build, and no step reads and rewrites the cafes table.

### Task 473, publish without deleting ([PR #281](https://github.com/dpatl/NYC-Cafe-Finder/pull/281))

- **What changed.** A database function and a step, `places_publish`, copy the
  build into the live tables. It never deletes, never moves an existing link, and
  leaves chain, exclusion and work-friendly marks alone. It has a dry run.
- **Why.** It is the only way the new build reaches the live cafes safely.
- **How it was tested.** Tests on a local database: publishing twice changes 0
  rows the second time; a link that would move is refused and reported; a dry run
  changes nothing; public keys cannot call it. 7,564 tests pass. Two review
  rounds: the first found that a cafe could lose its health permit number while
  its link stayed. Fixed; the second passed, with no problem in 1,500 random
  builds.
- **Effect on data.** None. The function exists live and has not been called.
- **Known gaps.** 512, 513, 514.

### Task 471, copy today's state ([PR #279](https://github.com/dpatl/NYC-Cafe-Finder/pull/279))

- **What changed.** Overture records, the cafe behind each linked record and the
  one hand-repaired cafe name are copied into the new tables.
- **Why.** So the new build keeps today's cafe ids and hand edits.
- **How it was tested.** Checked live: 8,107 records, 5,703 pinned links with 0
  differences, all 4,648 cafes covered; a second run added 0 rows and the four
  old tables did not change. 7,454 tests pass. One review, passed.
- **Effect on data.** 8,107 rows in `overture_places`, 5,703 in `cafe_identity`,
  1 in `cafe_overrides`.
- **Known gaps.** None open.

### Task 474, first live comparison: not finished, nothing merged

- **What happened.** A compare tool was written and the build was run live. It
  matched the 4,613 records that are waiting for review against every cafe, while
  the original load had seen only the 2,209 health department ones. That gave the
  372 missing and 424 new reviews.
- **What happens now.** New task 511 (approved automatically: no open question,
  deletes nothing) stores those waiting reviews as something the build reads.
  Then 474 runs again. The first attempt is kept on
  `factory/task-474-places-compare-v1`. It had no review round.
- **Effect on data.** `overture_places`: the request number was filled in on all
  8,107 rows. `cafe_overrides`: 2 rows keep the websites of cafes 267 and 642,
  whose Overture record says permanently closed. The shadow tables were written
  twice. Live cafes, links, mentions and reviews: unchanged.
- **Known gaps.** Nobody has checked whether cafes 267 and 642 are still open.

Earlier today: 490, chains of manual merges
([PR #276](https://github.com/dpatl/NYC-Cafe-Finder/pull/276), two review
rounds); 469, the build step
([PR #274](https://github.com/dpatl/NYC-Cafe-Finder/pull/274)); 470, 2,209
health department records landed
([PR #271](https://github.com/dpatl/NYC-Cafe-Finder/pull/271)); 472, 467, 468
([#262](https://github.com/dpatl/NYC-Cafe-Finder/pull/262),
[#263](https://github.com/dpatl/NYC-Cafe-Finder/pull/263),
[#264](https://github.com/dpatl/NYC-Cafe-Finder/pull/264)); and 449, which
stopped YouTube search ([#260](https://github.com/dpatl/NYC-Cafe-Finder/pull/260)).

The code map `factory/CODEBASE.md` is 1,660 lines against a limit of 200 and
needs condensing; no task exists for that yet.

## 4. Up next

All belong to 152. The first two can start now.

1. **511, keep waiting reviews as waiting** (needed before 474). Tests: a held
   record stays unlinked with the same reviews; a new decision or a changed
   record releases it; the public keys cannot read the new table.
2. **475, make the refresh steps only land records** (473 is now done). Tests:
   the no-cycle test passes; neither step touches the cafe tables; running twice
   changes nothing; a failed fetch writes nothing.

Then 474 (compare again: all 4,648 cafes, 5,703 links, 4,868 reviews, 1,067
mentions and nothing extra) and 476 (the switch, with a before/after comparison
and a dry run first).

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Build 471, 473; redesign 474 | 106 min | 1,813,633 | $8.58 |

No Firecrawl credits or Monid calls (a paid TikTok data service) recorded for
this run.

All runs of this project to date, this report not included: **69,403,902 tokens,
$377.28**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 152 Places rebuild | $25.65 | $40 | 8 of 20 (4 approved, 8 draft) |
| 60 Blog cleanup | $3.20 | $25 | 1 of 6 |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
