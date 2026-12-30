# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-30, about 16:05 UTC. Since the last report (about 11:30 UTC): three
more pieces of the places rebuild (152) merged, **the 2,209 health department
records are now in their own table**, and two new ideas were scored. **5 approved
tasks remain.** Cafes, mentions and links did not change. The front end is a
separate factory project, `nyc-cafe-web`, with its own report in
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
| New landing tables: health department / Overture / OpenStreetMap | 2,209 / 0 / 0 rows |

Carried from earlier reports, not re-counted (no mentions were loaded since):
mentions in use 1,930, of which 1,390 (72.0%) wait for review (goal: 25% or
less); cafes with a linked mention 559 (369 confirmed), with a creator's linked
mention 103; cafe profiles 531 (28 cafes with a mention have none); independent
cafes with a linked mention 485 of 3,156 (goal of 21: 1,500); cafes with two or
more source types 141 (goal 600); with a laptop or wifi fact 213 (goal 1,000);
with opening hours or from OpenStreetMap 0. 108 of 109 automatic links on the
hand-labelled set are right.

**Places rebuild (152).** The pieces now exist to land health department records
and to "build" cafes into four comparison tables (called shadow tables). The
build has not been run on live data, so those four tables are empty. The old
refresh steps still read and rewrite the cafes table.

**Public database keys** could not read the ten new tables when they were
created. Older tables were not re-tested; two smaller gaps remain (items 11
and 13).

## 2. Needs the owner

No task is blocked and no cap is newly reached. The next pass has work without
any answer from you.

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
18. **Delete merged branches on GitHub** (the factory is not permitted to). This
    includes `factory/task-` 372 to 379, 398, 399, 440, 449, 467 to 470, 472 and
    490 (with its kept first attempt, `-v1`); many older ones also remain.

### Draft tasks waiting for approval or triage (44, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>".

- **152 places rebuild:** 487 the cycle test can miss some table names; 488
  refuse a mistyped source name in match decisions; 489 make duplicates fail at
  build time, not at publish; 491 one contradictory pair of decisions is handled
  differently depending on an unrelated record; 492 merging a second health
  permit into a cafe by hand could rename it. 152 allows 15 worked tasks and has
  16 on file, so approving all five leaves one over.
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

- **Scored since the last report:** 154 accepted, rank 8 (one shared test for
  database change order, instead of ten hand-kept lists). 155 rejected (catch
  contradictory match decisions when recorded): nothing writes such decisions
  yet; reopen when 27 or 9 is planned. No reply needed.
- **Accepted with no full plan:** 95, 134, 154, 90, 50, 91, 131, 79, 10, 19, 5,
  29, 123, 9, 32, 70, 26, 27, 4, 7, 2, 3. Reply "plan <number>".

### Waiting in your other projects

- **Front end (`nyc-cafe-web`):** 101 draft, 15 approved, 48 marked failed.
- **Lineage explorer (`dev-tools`):** 33 draft, 17 approved, 1 blocked, 2 marked
  failed.

## 3. Recent changes (newest first)

All of the places work serves your 2026-12-30 direction: every source feeds one
cafes build, and no step reads and rewrites the cafes table.

### Task 490, chains of manual merges ([PR #276](https://github.com/dpatl/NYC-Cafe-Finder/pull/276))

- **What changed.** When a record is merged into another that was itself merged,
  the build now links it to the final cafe instead of holding it for review.
  Merges that go round in a circle are held for review.
- **Why.** A defect found while building task 468.
- **How it was tested.** New tests for chains (up to 1,200 long), circles and
  rejections, plus 2,000 random cases; 7,334 tests pass. Two reviews: the first
  found the fix broke links that already worked (66 over 60,000 random cases).
  The task was redesigned and rebuilt; the second review passed, with no link
  lost or moved over 40,000 cases. The first attempt is kept on
  `factory/task-490-merged-chain-link-v1`.
- **Effect on data.** None. No merge decisions exist in the live database yet.
- **Known gaps.** 491, 492. One rare rejection case is not fixed by any test.

### Task 469, the build step ([PR #274](https://github.com/dpatl/NYC-Cafe-Finder/pull/274))

- **What changed.** A step, `places_build`, reads the landed records and saved
  decisions and writes the four shadow tables. A dry run writes nothing.
- **Why.** It is the one place where all sources meet, without touching the live
  cafe tables.
- **How it was tested.** It reads only its six inputs and writes only the shadow
  tables; two runs on a local database give identical rows; a failed read writes
  nothing. Its handling of health department records matches the live cafes on
  all 2,209 rows (read-only check). 7,358 tests pass. One review, passed.
- **Effect on data.** None. **Not run live yet** (task 474 does the first run).
- **Known gaps.** A failed or doubled run can leave a partial build, and cafes
  with no name are left out; both are noted on tasks 473 and 474. 489.

### Task 470, health department records landed ([PR #271](https://github.com/dpatl/NYC-Cafe-Finder/pull/271))

- **What changed.** A step, `dohmh_land`, copies the health department extract
  into its own table.
- **Why.** The build reads each source from that source's own table.
- **How it was tested.** 7,271 tests pass; one review, passed. Then run live
  twice on GitHub Actions: 2,209 rows, every one matching a cafe; the second run
  kept the count and every first-seen date.
- **Effect on data.** 2,209 rows added to `dohmh_places` and 1 request record.
  Cafes unchanged.
- **Known gaps.** None open.

Earlier today: tasks 472, 467, 468
([#262](https://github.com/dpatl/NYC-Cafe-Finder/pull/262),
[#263](https://github.com/dpatl/NYC-Cafe-Finder/pull/263),
[#264](https://github.com/dpatl/NYC-Cafe-Finder/pull/264)) and 449, which
stopped YouTube search ([#260](https://github.com/dpatl/NYC-Cafe-Finder/pull/260)).

The code map `factory/CODEBASE.md` is 1,616 lines against a limit of 200 and
needs condensing; no task exists for that yet.

## 4. Up next

All belong to 152. The first two can start now.

1. **471, copy today's Overture records, cafe ids and hand edits** into the new
   tables, so nothing is lost. Tests: 8,107 Overture rows, 5,703 pinned links,
   all 4,648 cafes covered, existing tables unchanged.
2. **473, publish the build without ever deleting.** Tests: publishing twice
   changes 0 rows the second time; a link that would move is refused and
   reported; chain, exclusion and work-friendly marks survive; a dry run changes
   nothing.

Then 474 (first live build, compared with today's cafes; needs 471), 475
(refresh steps only land data; needs 473) and 476 (the switch, with a
before/after comparison).

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Score 154 and 155 | 11 min | 182,753 | $1.02 |
| Build 470, 469, 490 | 90 min | 1,699,570 | $8.13 |

No Firecrawl credits or Monid calls (a paid TikTok data service) recorded for
these three tasks.

All runs of this project to date, this report not included: **67,483,621 tokens,
$368.40**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 152 Places rebuild | $17.07 | $40 | 6 of 16 (5 approved, 5 draft) |
| 60 Blog cleanup | $3.20 | $25 | 1 of 6 |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
