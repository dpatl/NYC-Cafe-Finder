# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-30, about 00:45 UTC. Since the last report (2026-12-29, 19:45
UTC): two tasks of creator discovery (opportunity 129) merged, including the
first harvest of videos from new creators. It added 28 documents and 12
mentions. Creator-linked cafes rose only from 72 to 75, because most of the new
videos were not about cafes. **Nothing more can be built for this plan until
you decide on task 399.** Each plan also has a short written report in the
control room. The front end is a separate factory project, `nyc-cafe-web`,
with its own report in `factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**The public database keys cannot write to the existing tables and views**, and
the list of creator candidates is closed to them too (as of the last report).
Two smaller gaps remain (items 7 and 9 below).

| What | Now | Last report |
| --- | --- | --- |
| Content creators tracked (goal of opportunity 129: 60) | 55 | 55 |
| New creators with 3+ documents (goal of 129: 30) | 16 | 4 |
| Documents | 366 | 338 |
| Documents linked to their creator | 206 | 178 |
| Cafes with a creator's linked mention (goal of 129: 100) | 75 | 72 |
| Creator candidates stored (goal of 129: 100) | 0 | 0 |
| Independent cafes with a linked mention (goal: 1,500) | 471 | 470 |
| Cafes with a linked mention | 542 | 541 |
| Mentions waiting for review | 1,339 of 1,863 (71.9%; goal 25% or less) | 1,328 of 1,851 |
| Cafes with two or more source types (goal: 600) | 134 | 133 |

Also: 4,648 cafes; 1,020 linked mentions; 358 cafes with a confirmed mention;
no creator handle repeats. Opening hours and work-friendly facts were not
touched since the last report. A mention is one post about one cafe, with the
quote. Cafe profiles (one summary per cafe): 531, **out of date**, as 11 cafes
with a mention have none.

- "Linked" includes suggestions that nobody has confirmed.
- Match accuracy on the hand-labelled set: 108 of 109 automatic links are right
  (measured earlier).

## 2. Needs the owner

No task in this project is blocked, but creator discovery has stopped on item 1.
Items are ordered with the most urgent first.

### Quick actions

1. **Approve or drop task 399.** A common phrase such as "coffee shop" or a
   brand name such as "mastercard" can count as naming a cafe, so a wrong
   creator could be added for good. The run that stores and adds candidates
   (377) waits for it, and harvest run 2 (379) waits for 377. Reply
   "approve 399" or "drop 399".
2. **Decide whether YouTube search may be used.** YouTube's `robots.txt` (its
   rules for automated visitors) disallows `/results`, the search page that the
   merged task 376 reads and that task 377 plans to use. The plan can still meet
   its "two routes" rule with TikTok search plus existing documents' authors.
   Reply "377 without YouTube" or "377 may use YouTube".
3. **Approve or drop task 417** (pick only videos whose caption points to a cafe
   or place). Without it, harvest run 2 may again spend calls on off-topic
   videos. Reply "approve 417" or "drop 417".
4. **Load OpenStreetMap (opportunity 13).** It has never run: 0 OSM rows, 0
   opening hours. Run workflow `pipeline.yml` with step `osm_refresh`, then
   reply "I ran osm_refresh" (or "close 13").
5. **Rebuild the cafe profiles.** 11 cafes with a mention have no profile, and 2
   cafes with a confirmed laptop fact are not marked. Run `pipeline.yml` with
   step `profiles_refresh`, then reply "I ran profiles_refresh".
6. **Do chain brand images count as a location's photo** (opportunity 90)? Reply
   "chain images count" or "they don't".
7. **Task 331: stop new database functions being callable with the public
   keys.** You need to watch the database change (`apply_migration`) prompt.
   Reply "approve 331, I am here". Note: its current spec may not remove
   Postgres's built-in right for everyone (PUBLIC) to run new functions; the
   build must test that.
8. **Run profile rebuilds daily?** Reply "add profiles_refresh to the daily run"
   or "keep it manual".
9. **Supabase's own default permissions.** For things created by the Supabase
   admin role, both public roles still get full rights on new tables, sequences
   and functions. The factory cannot change this. Ask Supabase support (or find
   a platform setting), or reply "accept the risk".
10. **Should pages that are only a table of hours count** toward the main goal?
    Reply "count them" or "don't count hours tables".
11. **Add prices for the newer model versions** that ran to
    `factory/config.json`. They are priced like the configured versions for now.
    Reply "price them the same" or give the rates.
12. **More data per cafe (opportunity 123, accepted)** needs two choices before
    it starts: its own Firecrawl credit budget, and which review source is
    acceptable (no paid keys). Reply with both, or leave it until after the
    first evidence checkpoint (opportunity 21).
13. Optional: the model label on task 131's 108 mentions is wrong. Reply
    "relabel" or ignore.
14. **Delete seven merged branches on GitHub** (the factory is not permitted
    to): `factory/task-372-creator-handles-unique`,
    `factory/task-373-add-untracked-tiktok-creators`,
    `factory/task-374-creator-candidates`,
    `factory/task-375-monid-creator-route`,
    `factory/task-376-youtube-search-route`,
    `factory/task-378-harvest-run-1` and
    `factory/task-398-ordinary-single-word-names`.

### Money and review

15. **Opportunity 15 (match measurement) is over budget:** $20.21 of $15 (list
    price, not a bill), 2 of 6 tasks done. Reply "raise 15 to $30 and approve
    118, 120, 121", "close 15" or "re-plan 15".
16. **Spot-check 20 match labels** (all 20 are still blank). Fill the last column
    of `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`.
    Reply "spot-check: all agree" or "disagree on <ids>".

### Draft tasks waiting for approval or triage (31, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>". Task 399 is item 1, 417 is item 3 and
331 is item 7.

**129 Creator discovery** (399 and 417 are items 1 and 3)
- 418: **your call on three near matches** from harvest run 1. 8 of its 12
  mentions have no cafe. Is "Spongy's Cafe" the cafe SPONGIES CAFE, 121 Baxter
  St? Is "Zoe's Cafe" Zoie's Cafe? Is Buunni at Haven Plaza a new branch? Some
  other cafes are missing from our list. Reply "approve 418" with your answers.
- 390: database rule so creator handles are stored in one form (needs you to
  watch the database change).
- 391: tighten a safety test about which changes may link documents to creators.
- 393: keep a candidate's name and score across repeat runs of different routes.
- 400: treat other spellings of a chain name as the same chain.
- 404: do not save an empty YouTube results page as a finished search.
- 405: find the channel for YouTube Shorts results (one extra request each).

**52 Read-only access (closed)** - reply "drop 273, approve 274" (273 is better
folded into opportunity 95).
- 273: fail the tests if a change opens up the private table `cafe_sources`.
- 274: show the health check's key test in the summary even when it fails.

**15 Match measurement** (over budget, item 15)
- 118: measure merged pairs properly. 119: **changes live rows** (unlink mention
  58, un-merge a wrong Starbucks). 120: review a mention when the cross street
  is far from the address. 121: label more pairs for error-rate headroom.

**21 Evidence coverage** (10 done, cap 15 tasks, so not all six fit)
- 244: label chain branches with extra words in the name (changes live rows).
  245: tighten the one-word chain rule. 246: run the chain rule for new cafes.
- 247: never create a cafe with a garbled name from the open place list. 269:
  keep a chain's only borough branch as a suggestion. 270: hand-check mentions
  2280 and 2974 (Brooklyn Roasting).

**59 TikTok via Monid (closed; Monid is a free TikTok data service)**
- 248: recover good suggestions when the address agrees. 249: list cafe branches
  our list lacks. 250: keep tracking tags on rewritten TikTok files.
- 251: stop storing a request twice (may change 186 live rows; do not re-load
  the pilot files until then).

**6 Cafe profiles and 20 Provenance (closed)**
- 228: show how many sources say each item. 232: close a hole in a safety test.
  233: "wifi available" and "wifi good" are not a disagreement. 235: prove the
  profile checks catch bad data. 82: harden the secret scrubber.

### Accepted ideas with no full plan yet

Reply "plan <number>". No reply means they wait.

- **Most useful next:** 90 hours and a photo per cafe; 79 load saved pages with
  a command; 91 catch "hard to get a seat"; 95 test that access rules stay in
  place (only task 331 exists so far).
- **Also waiting:** 2 video discovery, 3 video text extraction, 4 qualitative
  extraction, 5 matching and new cafes, 7 more sources, 9 review queue, 10
  freshness, 19 weak-evidence flag, 26 missing branches, 27 clear Overture
  reviews, 29 location data quality, 32 OSM wifi and seating facts, 50 web CI
  job, 60 blog text cleanup, 70 keep raw responses, 131 useful "what to order"
  items, 134 real Google Maps address for reviews.
- **Accepted, waiting on your choices:** 123 (item 12).
- **Proposed, not yet scored:** 143 count creators by documents that mention a
  cafe, not by document count (from harvest run 1).
- **Rejected:** 135, load videos for creators found on YouTube. No creator has a
  YouTube handle yet, and no working free source for the video text was found.
  It can reopen if task 377 adds at least 5 YouTube creators and you either
  approve about 20 paid credits or a permitted free source is found.

### Waiting in your other projects

Each is handled by its own commands, not this one.

- **Front end (`nyc-cafe-web`):** 78 draft tasks, 6 approved, 1 in progress, 48
  marked failed, none blocked. Its questions are in its own report.
- **Lineage explorer (`dev-tools`):** 29 draft tasks, 9 approved, 1 in progress,
  2 marked failed, none blocked.

## 3. Recent changes (newest first)

Both belong to opportunity 129: find more cafe video creators, so there is more
evidence per cafe and for more cafes. Earlier merges (tasks 372 to 376) are
covered in previous reports.

### Task 378, first harvest from new creators ([PR #240](https://github.com/dpatl/NYC-Cafe-Finder/pull/240))

- **What changed.** Text (caption, transcript, comments) of 28 TikTok videos
  from new creators was loaded, read for cafe mentions and linked. No video was
  stored. It used 79 calls to Monid, a free TikTok data service.
- **Why.** Only 4 new creators had 3 or more documents, against a goal of 30.
- **How it was tested.** A 3-creator trial first passed (19, 9 and 20 of their
  own videos returned). All 6 acceptance criteria hold on live data: no repeated
  web address, the first 20 creators unchanged, calls under the cap of 190. The
  live rows match the committed load files. 5,722 tests pass, 590 database tests
  skipped locally. One review round, passed with two small notes (not fixed).
  Monid's hourly limit stopped the run once; it waited and resumed.
- **Effect on data.** 28 documents and 12 mentions added. 4 mentions link to a
  cafe (3 of the 4 still need review). New creators with 3+ documents: 4 to 16.
  Creator-linked cafes: 72 to 75.
- **Known gaps.** 16 of the 28 documents mention no cafe (for example a park or
  a supplement ad), so the share of new creators' documents with a linked cafe
  fell from 82% to 58% (417). 8 mentions have no cafe (418).

### Task 398, ordinary words must not count as cafe names ([PR #236](https://github.com/dpatl/NYC-Cafe-Finder/pull/236))

- **What changed.** Five words that are also cafe names (kilogram, milkcrate,
  mille-feuille, oatmeals, palates) no longer count when judging search results.
- **Why.** A review of task 375 found they could add the wrong creator, and
  creators can never be deleted.
- **How it was tested.** The three example captions no longer count. All 315
  one-word cafe names are listed by hand as counted or not. 5,700 tests pass,
  590 database tests skipped locally. One review round, passed.
- **Effect on data.** None.
- **Known gaps.** Brand, street and cooking words (aritzia, mastercard, sunoco,
  norman, maillard) still count; noted on task 399.

## 4. Up next

**Nothing in this project is ready to build.** These are approved but waiting.

| Task | Waits for | Why it matters | How it will be tested |
| --- | --- | --- | --- |
| 377, store and add candidates | your decision on 399 | Takes creators from 55 to 60 | 100+ candidates from 2+ routes; a second run adds 0; each search-only addition is read by hand first |
| 379, second harvest | 377 | More evidence; run 1 left both targets short | 30 new creators with 3+ documents, 40% naming a cafe; 100 creator-linked cafes; at most 190 calls |

The main goal (opportunity 21) still needs 1,029 more independent cafes with a
linked mention.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Score opportunity 135 | 1.5 min | 96,067 | $0.54 |
| Task 398 | 24 min | 243,969 | $1.18 |
| Task 378 (mostly the harvest) | 1 h 54 min | 579,346 | $2.40 |

The harvest used 79 Monid calls (reported cost 0). No Firecrawl credits.

All runs of this project to date, this report not included: **60,852,110 tokens,
$338.34**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
| 52 Read-only access (closed) | $7.75 | $15 | 3 of 5 |
| 59 TikTok via Monid (closed) | $20.84 | $25 | 5 of 9 |
| 129 Creator discovery | $14.50 | $40 | 7 of 18 (8 planned, 10 follow-ups) |
