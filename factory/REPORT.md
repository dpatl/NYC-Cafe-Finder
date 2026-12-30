# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-30, about 06:15 UTC. Since the last report (about 00:45 UTC):
three tasks merged and **creator discovery (opportunity 129) is closed with all
its done criteria met.** Tracked creators went from 55 to 150, and cafes with a
creator's linked mention from 75 to 103. Half of those cafes still rest only on
unconfirmed links. **No approved task is left to build.** The front end is a
separate factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**The public database keys could not write to the existing tables and views at
the last check** (not re-tested this run). Two smaller gaps remain (items 7 and
9 below).

| What | Now | Last report |
| --- | --- | --- |
| Content creators tracked (goal of 129: 60) | 150 | 55 |
| Creators added after the first 20, with 3+ documents (goal: 30) | 35 | 16 |
| Creator candidates stored (goal: 100) | 622 | 0 |
| Cafes with a creator's linked mention (goal: 100) | 103 | 75 |
| - of these, resting only on unconfirmed links | 51 | not measured |
| Documents | 435 | 366 |
| Documents linked to their creator | 277 | 206 |
| Independent cafes with a linked mention (goal of 21: 1,500 of 3,156) | 485 | 471 |
| Cafes with a linked mention | 559 | 542 |
| Cafes with two or more source types (goal: 600) | 141 | 134 |
| Cafes with a laptop or wifi fact (goal: 1,000) | 213 | not reported |
| Mentions waiting for review (goal: 25% or less) | 1,390 of 1,930 (72.0%) | 1,339 of 1,863 (71.9%) |

Also: 4,648 cafes; 1,054 linked mentions; 369 cafes with a confirmed mention;
no creator handle repeats. There are still 0 opening hours and 0 cafes from
OpenStreetMap. A mention is one post about one cafe, with the quote. Cafe
profiles (one summary per cafe): 531, **out of date**, as 28 cafes with a
mention have none (11 last report).

- "Linked" includes suggestions that nobody has confirmed. "Waiting for review"
  means the factory is not sure the mention points to the right cafe.
- Match accuracy on the hand-labelled set: 108 of 109 automatic links are right
  (measured earlier).

## 2. Needs the owner

No task in this project is blocked, and none is approved. Items are ordered
with the most urgent first. Numbers in brackets are task or opportunity ids.

### Next step

Run `/factory-evaluate nyc-cafe-finder` to score the four proposed
opportunities, then `/factory-plan nyc-cafe-finder 60`.

### Quick actions

1. **Decide whether YouTube search may be used.** YouTube's `robots.txt` (its
   rules for automated visitors) disallows `/results`, the search page the
   factory reads. The last report asked. Task 377 then ran 20 searches there,
   and I found no recorded answer from you. 10 of the 95 new creators have a
   YouTube handle. Reply "YouTube search is fine" or "stop using YouTube
   search".
2. **The 95 new creators are permanent** (creators are never deleted). The
   factory read the captions before adding them; you have not. Reply "spot-check
   creators: fine" or name any that do not belong.
3. **Approve or drop task 428** (keep business and media accounts out of
   creator lists; 11 of the 24 rejected by hand were these). Reply "approve 428"
   or "drop 428".
4. **Load OpenStreetMap (13).** 0 OSM rows, 0 opening hours. Run workflow
   `pipeline.yml` with step `osm_refresh`, reply "I ran osm_refresh" or "close 13".
5. **Rebuild the cafe profiles** (28 cafes lack one): run `pipeline.yml` with
   step `profiles_refresh`, reply "I ran profiles_refresh".
6. **Do chain brand images count as a location's photo** (90)? Reply "chain
   images count" or "they don't".
7. **Task 331: stop new database functions being callable with the public
   keys.** You need to watch the database change prompt. Reply "approve 331, I
   am here". The build must test that it also removes the built-in right for
   everyone.
8. **Run profile rebuilds daily?** Reply "add profiles_refresh to the daily run"
   or "keep it manual".
9. **Supabase's own default permissions** still give both public roles full
   rights on things its admin role creates. The factory cannot change this. Ask
   Supabase support, or reply "accept the risk".
10. **Should pages that are only a table of hours count** toward the main goal?
    Reply "count them" or "don't count hours tables".
11. **Prices for newer model versions** are missing from `factory/config.json`.
    Reply "price them the same" or give the rates.
12. **More data per cafe (123)** needs a Firecrawl credit budget and an
    acceptable review source (no paid keys). Reply with both, or leave it.
13. Optional: task 131's 108 mentions carry the wrong model label. Reply
    "relabel" or ignore.
14. **Delete ten merged branches on GitHub** (the factory is not permitted to):
    `factory/task-` branches for tasks 372 to 379, 398 and 399.

### Money and review

15. **Opportunity 15 (match measurement) is over budget:** $20.21 of $15 (list
    price, not a bill), 2 of 6 tasks done. Reply "raise 15 to $30 and approve
    118, 120, 121", "close 15" or "re-plan 15".
16. **Spot-check 20 match labels** (all 20 are still blank). Fill the last column
    of `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`.
    Reply "spot-check: all agree" or "disagree on <ids>".

### Draft tasks waiting for approval or triage (34, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>". Task 428 is item 3 and 331 is item 7.

**129 Creator discovery (closed; these are optional follow-ups)**
- New from the harvest: 434 make the saved load files replayable on an empty
  database (today 53 of 67 mentions would land on the wrong document; live data
  is correct). 435 record every Monid request (records prove only 61 of the
  140 calls). 436 skip off-topic videos before paying a call for the transcript
  (about 9 of 69 were off-topic). Monid is a free TikTok data service.
- 417: pick only videos whose caption points to a cafe or place. It looks to
  overlap 436, so approve one and drop the other.
- 418: **your call on three near matches** from harvest run 1. Is "Spongy's
  Cafe" SPONGIES CAFE, 121 Baxter St? Is "Zoe's Cafe" Zoie's Cafe? Is Buunni at
  Haven Plaza a new branch? Reply "approve 418" with your answers.
- 390: database rule so creator handles are stored in one form (needs you to
  watch the database change).
- 391: tighten a safety test on linking documents to creators.
- 393: keep a candidate's name and score across repeat runs.
- 400: treat other spellings of a chain name as the same chain.
- 404: do not save an empty YouTube results page as a finished search.
- 405: find the channel for YouTube Shorts results.

**Older follow-ups**
- 52: 273 (fail tests if `cafe_sources` is opened up), 274 (show the health
  check's key test when it fails). Suggested: "drop 273, approve 274".
- 15 (over budget): 118 measure merged pairs; 119 **changes live rows** (fix two
  wrong links); 120 review far cross streets; 121 label more pairs.
- 21 (cap 15 tasks, so not all six fit): 244 label chain branches (changes live
  rows); 245, 246 chain rules; 247 no garbled cafe names; 269 keep a borough
  branch as a suggestion; 270 hand-check two Brooklyn Roasting mentions.
- 59: 248 recover good suggestions; 249 list missing branches; 250 keep tracking
  tags; 251 stop double-stored requests (may change 186 live rows; do not
  re-load the pilot files until then).
- 6 and 20: 228 source counts per profile item; 232, 235 stronger checks; 233
  wifi values that do not conflict; 82 harden the secret scrubber.

### Proposed, not yet scored (for triage)

- **153** review queue for creator-linked mentions: 51 of the 103 cafes rest
  only on unconfirmed links.
- **147** a sturdier test for adding creators found by search. Three rounds of
  word lists still let generic names through, so captions must be read by hand.
- **152** your request: rebuild the places pipeline so every source feeds one
  cafes build, with no loops.
- **143** count creators by documents that mention a cafe, not by document
  count.

### Accepted ideas with no full plan yet

Reply "plan <number>". No reply means they wait.

- **Next in line:** 60 blog text cleanup (drop bylines, photo credits and author
  bios).
- **Most useful after that:** 90 hours and a photo per cafe; 79 load saved pages
  with a command; 91 catch "hard to get a seat"; 95 test that access rules stay
  in place (only task 331 exists so far).
- **Also waiting:** 2 video discovery, 3 video text extraction, 4 qualitative
  extraction, 5 matching and new cafes, 7 more sources, 9 review queue, 10
  freshness, 19 weak-evidence flag, 26 missing branches, 27 clear Overture
  reviews, 29 location data quality, 32 OSM wifi and seating facts, 50 web CI
  job, 70 keep raw responses, 131 useful "what to order" items, 134 real Google
  Maps address for reviews.
- **Accepted, waiting on your choices:** 123 (item 12).
- **Rejected, may now be reopened:** 135, load videos for creators found on
  YouTube. Its first condition is met (10 new YouTube creators, 5 needed). It
  still needs about 20 paid credits or a permitted free source. Reply "reopen
  135 with 20 credits" or leave it.

### Waiting in your other projects

Each is handled by its own commands, not this one.

- **Front end (`nyc-cafe-web`):** 88 draft tasks, 1 approved, 1 in review, 48
  marked failed, none blocked.
- **Lineage explorer (`dev-tools`):** 33 draft tasks, 7 approved, 1 blocked, 2
  marked failed.

## 3. Recent changes (newest first)

All three belong to opportunity 129: find more cafe video creators, so there is
more evidence per cafe and for more cafes. Earlier merges (tasks 372 to 376,
378 and 398) are covered in previous reports.

### Task 379, second harvest ([PR #251](https://github.com/dpatl/NYC-Cafe-Finder/pull/251))

- **What changed.** Text from 69 TikTok videos by new creators was loaded, read
  for cafe mentions and linked. No video was stored. It used 140 Monid calls.
- **Why.** After run 1, only 16 new creators had 3 or more documents (goal 30),
  and 75 cafes had a creator's mention (goal 100).
- **How it was tested.** Targets: at most 190 calls (150 that day); 30 creators
  with 3+ documents (got 35); 40% of their documents naming a cafe (got 48%);
  100 creator-linked cafes (got 103); the first 20 creators unchanged and no
  duplicates. 6,082 tests pass. One review round, passed: live rows match the
  saved files, and the 34 linked new mentions it checked are real NYC cafes (18
  still need review).
- **Effect on data.** 69 documents and 67 mentions added.
- **Known gaps.** 51 of the 103 cafes rest on unconfirmed links (153). About 9
  videos were off-topic and one was from Cardiff (436). The mentions file does
  not replay on an empty database (434). Call records are incomplete (435).

### Task 377, find and add creators ([PR #246](https://github.com/dpatl/NYC-Cafe-Finder/pull/246))

- **What changed.** 622 candidate accounts were scored and stored, and 95 were
  added as creators (55 to 150).
- **Why.** The goal was at least 60 creators and 100 stored candidates from two
  or more search routes.
- **How it was tested.** 3 routes: existing documents' authors (64), Monid
  search (456, 40 calls) and YouTube search (132, 20 searches). All 8 criteria
  hold: a second pass added nothing, no handle repeats, earlier rows unchanged.
  The factory read the captions of all 119 accounts the scorer would have added
  and rejected 24: 8 business or cafe accounts, 3 TV outlets, 1 Taipei place,
  and 12 tourists or one-off posts. So the scorer alone was right about 80% of
  the time. No separate review agent ran, as no code changed.
- **Effect on data.** 622 candidates and 95 creators added.
- **Known gaps.** The hand check stays necessary until 147 or 428 is built.

### Task 399, generic phrases must not count as cafe names ([PR #243](https://github.com/dpatl/NYC-Cafe-Finder/pull/243))

- **What changed.** 96 cafe names that read as ordinary phrases ("coffee shop",
  "so good") and 5 brand or street words no longer add a creator found by
  search. 7 place names such as Chinatown now need "NYC" or a borough nearby.
- **Why.** A review of task 375 found one such caption was enough to add the
  wrong creator for good.
- **How it was tested.** The example captions no longer count; two real cafe
  names in an NYC area still do; document scoring is unchanged. 6,011 tests
  pass, 590 database tests skipped locally. One review round, passed.
- **Effect on data.** None.
- **Known gaps.** Generic names still slip through; far-away places with NYC
  neighbourhood names and non-English spellings of New York are missed (147).

## 4. Up next

**There is no approved task to build.** To make some:

1. `/factory-evaluate nyc-cafe-finder` scores proposals 143, 147, 152 and 153.
2. `/factory-plan nyc-cafe-finder 60` drafts tasks for the blog cleanup. It
   matters because bylines and author bios forced 2 of 3 guide pages to be
   skipped before. Tests should use those two pages.

You can also approve any draft above. The main goal (opportunity 21) still needs
1,015 more independent cafes with a linked mention.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Task 399 | 37 min | 397,582 | $1.91 |
| Task 377 | 42 min | 476,942 | $1.34 |
| Task 379 | 3 h 32 min | 632,140 | $2.78 |
| Previous report | 8 min | 127,371 | $0.36 |

Monid calls: 40 (task 377) and 140 (task 379), 180 of that day's 200. No
Firecrawl credits.

All runs of this project to date, this report not included: **62,486,145 tokens,
$344.73**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
| 52 Read-only access (closed) | $7.75 | $15 | 3 of 5 |
| 59 TikTok via Monid (closed) | $20.84 | $25 | 5 of 9 |
| 129 Creator discovery (closed) | $20.53 | $40 | 10 of 22 (the rest are optional follow-ups) |
