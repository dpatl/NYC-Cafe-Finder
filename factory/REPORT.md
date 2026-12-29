# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-29, about 19:45 UTC. Since the last report (07:20 UTC): five
tasks of creator discovery (opportunity 129) merged. Tracked creators went from
20 to 55, and cafes with a creator's mention from 26 to 72. The tools that find
new creators are built but have not been run on live data. Each plan also has a
short written report in the control room. The front end is a separate factory
project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**The public database keys cannot write to the existing tables and views.** The
new list of creator candidates is closed to them too. Two smaller gaps remain
(items 6 and 8 below).

**No cafe, mention or document was added today.** Today's data change is 35
creators added and 51 existing documents linked to their creator.

| What | Now | Last report |
| --- | --- | --- |
| Content creators tracked (goal of opportunity 129: 60) | 55 | 20 |
| Documents linked to their creator | 178 | 127 |
| Cafes with a creator's linked mention (goal of 129: 100) | 72 | 26 |
| Creator candidates stored (goal of 129: 100) | 0 | none |
| Independent cafes with a linked mention (goal: 1,500) | 470 | same |
| Cafes with a linked mention | 541 | same |
| Mentions waiting for review | 1,328 of 1,851 (71.7%; goal 25% or less) | same |
| Cafes with two or more source types (goal: 600) | 133 | same |

Also unchanged: 4,648 cafes (1,338 labelled as branches of 35 chains; 3,156
independent, not airport, not excluded); 1,016 linked mentions; 358 cafes with
a confirmed mention; 338 documents; 0 cafes with opening hours; work-friendly
366 yes, 9 no, 4,273 unknown. A mention is one post about one cafe, with the
quote. Cafe profiles (one summary per cafe): 531, **out of date**, as 10 cafes
with a mention have none.

- "Linked" includes suggestions that nobody has confirmed.
- Match accuracy on the hand-labelled set: 108 of 109 automatic links are right.

## 2. Needs the owner

Nothing in this project is blocked. One decision (item 1) holds back the next
data run. Items are ordered with the quickest first.

### Quick actions

1. **Approve or drop task 399.** A common phrase such as "coffee shop" or "so
   good" can count as naming a cafe, so a wrong creator could be added for good.
   The run that stores and adds candidates (377), and then harvest run 2 (379),
   wait for it. Reply "approve 399" or "drop 399".
2. **Load OpenStreetMap (opportunity 13).** It has never run: 0 OSM rows, 0
   opening hours. Run workflow `pipeline.yml` with step `osm_refresh`, then
   reply "I ran osm_refresh" (or "close 13").
3. **Rebuild the cafe profiles.** 10 cafes with a mention have no profile, and 2
   cafes with a confirmed laptop fact are not marked. Run `pipeline.yml` with
   step `profiles_refresh`, then reply "I ran profiles_refresh".
4. **Delete five merged branches on GitHub** (the factory is not permitted to):
   `factory/task-372-creator-handles-unique`,
   `factory/task-373-add-untracked-tiktok-creators`,
   `factory/task-374-creator-candidates`,
   `factory/task-375-monid-creator-route` and
   `factory/task-376-youtube-search-route`. All are merged and safe to delete.
5. **Do chain brand images count as a location's photo** (opportunity 90)? Reply
   "chain images count" or "they don't".
6. **Task 331: stop new database functions being callable with the public
   keys.** You need to watch the database change (`apply_migration`) prompt.
   Reply "approve 331, I am here". Note: its current spec may not remove
   Postgres's built-in right for everyone (PUBLIC) to run new functions; the
   build must test that.
7. **Run profile rebuilds daily?** Reply "add profiles_refresh to the daily run"
   or "keep it manual".
8. **Supabase's own default permissions.** For things created by the Supabase
   admin role, both public roles still get full rights on new tables, sequences
   and functions. The factory cannot change this. Ask Supabase support (or find
   a platform setting), or reply "accept the risk".
9. **Should pages that are only a table of hours count** toward the main goal?
   Reply "count them" or "don't count hours tables".
10. **Add prices for the two newer model versions** that ran today to
    `factory/config.json`. They are priced like the configured versions for now.
    Reply "price them the same" or give the rates.
11. **More data per cafe (opportunity 123, accepted)** needs two choices before
    it starts: its own Firecrawl credit budget, and which review source is
    acceptable (no paid keys). Reply with both, or leave it until after the
    first evidence checkpoint (opportunity 21).
12. Optional: the model label on task 131's 108 mentions is wrong. Reply
    "relabel" or ignore.

### Money and review

13. **Opportunity 15 (match measurement) is over budget:** $20.21 of $15 (list
    price, not a bill), 2 of 6 tasks done. Reply "raise 15 to $30 and approve
    118, 120, 121", "close 15" or "re-plan 15".
14. **Spot-check 20 match labels** (all 20 are still blank). Fill the last column
    of `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`.
    Reply "spot-check: all agree" or "disagree on <ids>".

### Draft tasks waiting for approval or triage (29, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>". Task 399 is item 1 and task 331 is item 6.

**129 Creator discovery** (new today, none blocks the current run except 399)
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

**15 Match measurement** (over budget, item 13)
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
- **Accepted, waiting on your choices:** 123 (item 11).
- **Proposed, not yet scored:** 135 harvest YouTube videos for new creators
  (without it, a creator found on YouTube brings no evidence).

### Waiting in your other projects

Each is handled by its own commands, not this one.

- **Front end (`nyc-cafe-web`):** 82 draft tasks, 1 approved, 1 in progress, 44
  marked failed, none blocked. Its questions are in its own report.
- **Lineage explorer (`dev-tools`):** 27 draft tasks, 11 approved, 2 marked
  failed, none blocked.

## 3. Recent changes (newest first)

All five belong to opportunity 129: find more cafe video creators, so there is
more evidence per cafe and for more cafes.

### Task 376, find creators through YouTube search ([PR #230](https://github.com/dpatl/NYC-Cafe-Finder/pull/230))

- **What changed.** A command reads YouTube's public search page (no paid key)
  and lists which channels name NYC cafes.
- **Why.** The plan wants a second search route besides TikTok.
- **How it was tested.** Recorded page: ads and playlists skipped, dates read,
  a repeat run makes no request. 5,654 tests pass, 590 database tests skipped
  locally. One review round, passed. **Not yet run against a live page** beyond
  the three requests made once to record the test page.
- **Effect on data.** None.
- **Known gaps.** Shorts results carry no channel and are skipped (405); an
  empty page is saved and never retried (404); found creators have no videos
  loaded (opportunity 135).

### Task 375, find creators through TikTok search ([PR #228](https://github.com/dpatl/NYC-Cafe-Finder/pull/228))

- **What changed.** A command turns stored TikTok searches into candidates, and
  lists a creator's own videos. Naming and NYC rules are now stricter for them.
- **Why.** The review of 374 showed search captions about Paris or London could
  add the wrong person, and creators can never be deleted.
- **How it was tested.** The five wrong-add example captions no longer count;
  repeat runs make no new calls; a daily limit stops cleanly. 5,518 tests pass,
  590 database tests skipped locally. One review round, passed with two nits.
- **Effect on data.** None. No Monid calls were made.
- **Known gaps.** Ordinary-word cafe names (398, approved), generic phrases
  (399), chain spellings (400). Whether searching a bare handle returns that
  creator's videos is not yet proven; 378 measures it.

### Task 374, store and score new creator candidates ([PR #227](https://github.com/dpatl/NYC-Cafe-Finder/pull/227))

- **What changed.** A new table of candidates with a score, a scorer, and a step
  that adds those above the bar. A creator who never named a cafe is not added.
- **Why.** The owner asked for more creators; candidates must stay reviewable.
- **How it was tested.** Score arithmetic, running twice adds nothing, existing
  creators are not changed. 6,024 tests passed with a database. One review
  round, passed. It was finished after two interrupted runs; checks were re-run
  before merging.
- **Effect on data.** A new empty table. No creators added.
- **Known gaps.** Not all live checks ran when the database change was applied.
  A read-only check now confirms the public keys cannot read or write the
  table. Repeat runs can distort a score (393).

### Task 373, add creators who already named a cafe ([PR #218](https://github.com/dpatl/NYC-Cafe-Finder/pull/218))

- **What changed.** 35 TikTok creators added and their 51 documents linked.
- **Why.** Each had already named a real NYC cafe in a stored video.
- **How it was tested.** Its checks ran on live data: the first 20 rows are
  unchanged, no handle repeats, running it again adds 0. No code review, as it
  is a data run.
- **Effect on data.** Creators 20 to 55; linked documents 127 to 178; cafes with
  a creator's mention 26 to 72.
- **Known gaps.** Only 4 new creators have 3 or more documents (378, 379).

### Task 372, one creator per handle ([PR #217](https://github.com/dpatl/NYC-Cafe-Finder/pull/217))

- **What changed.** A handle cannot repeat on a platform, and a step links
  documents to their creator.
- **Why.** Needed before adding creators in bulk.
- **How it was tested.** Repeats are refused, linking twice changes nothing, the
  public keys cannot run it. 5,718 tests passed with a database. One review
  round, passed.
- **Effect on data.** No rows changed (the first 20 rows verified unchanged).
- **Known gaps.** Handle format rule (390); safety test (391).

## 4. Up next

| Task | Why | How it will be tested |
| --- | --- | --- |
| 398 (ready) | Words like "kilogram" or "mille-feuille" are also cafe names and could add a wrong creator | The three example captions no longer count; every one-word cafe name is listed as counted or not |
| 378 (ready) | Fetch videos for 15 new creators, so they bring real evidence | A 3-creator trial first; stops if fewer than 2 return 3 videos. At most 190 free calls; at least 12 creators reach 3 documents |
| 377 (waits for 398 and 399) | Store at least 100 candidates and reach 60 creators | 100+ candidates from 2+ routes; a second run adds 0; each search-only addition is read by hand first |
| 379 (waits for 377 and 378) | Second harvest, on a later day | 30 new creators with 3+ documents and 40% naming a cafe; 100 cafes |

The main goal still needs 1,030 more independent cafes with a linked mention.
Of this plan's remaining tasks, only the harvest runs add evidence.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run since the last report | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Morning report and plan reports | 8 min | 185,600 | $0.52 |
| Build of 372, 373, 374 (mostly waiting) | 7 h 45 min | 1,149,166 | $5.45 |
| Score opportunities 131 and 134 | 3 min | 250,628 | $1.40 |
| Interrupted run, closed later | 3 h 57 min | not recorded | not recorded |
| Finish 374, build 375 and 376 | 1 h 15 min | 838,466 | $3.90 |

No Firecrawl credits or Monid calls were recorded for creator discovery.

All runs of this project to date, this report not included: **59,796,303 tokens,
$333.85**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
| 52 Read-only access (closed) | $7.75 | $15 | 3 of 5 |
| 59 TikTok via Monid (closed) | $20.84 | $25 | 5 of 9 |
| 129 Creator discovery | $10.93 | $40 | 5 of 16 (8 planned, 8 follow-ups) |
