# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-18, about 04:00 UTC. It covers everything since the last report
(2026-12-08): eight merged tasks, one abandoned run on 12-17 that was closed and
resumed, and this morning's pass. Numbers were read live from Supabase. The
front end is a separate factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`. What the data holds today: a
list of 4,648 NYC cafes and, new since 12-08, about three times as much
evidence about them. A user of the viewer could now find quotes for 496 cafes
(up from 184), mostly from Reddit threads and neighbourhood guides.

| What | 12-08 | Now |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 (no cafe rows added or changed) |
| - independent and eligible (not a chain, not flagged, not airport) | 3,836 | 3,836 |
| Documents (posts, threads, articles, videos) | 168 | 333 |
| - Reddit / blogs / reviews / video | not reported | 94 / 43 / 3 / 193 |
| Active cafe mentions | 541 | 1,743 |
| - with at least one attribute | 372 | 1,039 |
| - linked to a cafe (confirmed + suggested) | 266 | 923 |
| - confirmed match (no review needed) | 126 | 463 |
| - flagged for review | 415 (77%) | 1,280 (73%) |
| - from Reddit / blogs / reviews / video | 294 / 155 / 3 / 89 | 991 / 564 / 3 / 185 |
| Cafes with any linked mention | 184 | 496 |
| Cafes with at least one confirmed mention | 104 | 315 |
| Superseded mentions (kept, not deleted) | 64 | 64 |
| Cafes with opening hours | 0 | 0 |

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence.

### Progress on the main goal (opportunity 21, evidence for most independent cafes)

| Goal | Target | 12-08 | Now |
| --- | --- | --- | --- |
| Independent cafes with a linked mention | 1,500 | 156 | 434 |
| Cafes with mentions from two or more source types | 600 | 27 | 108 |
| Cafes with a laptop or wifi fact and its quote | 1,000 | 99 | 199 |
| Share of active mentions waiting for review | 25% or less | 77% | 73% |

By borough, independent cafes with a mention: Manhattan 189 of 1,663,
Brooklyn 163 of 1,131, Queens 54 of 721, Staten Island 17 of 100, the Bronx 11
of 217. Opportunity 21 has used 394 of its 1,500 Firecrawl credits.

### Data quality status

- **Review share is still the weak goal.** More harvesting adds mentions
  faster than the matcher can confirm them: 1,280 wait for a human review that
  has no screen in this project. Task 130 found that 74 of its 172 mentions name
  cafes missing from the `cafes` list.
- **Unchanged since 12-08:** the two wrong live links (task 119), chain
  branches counted as independent (task 135), one broken cafe name (task 136),
  0 opening hours (opportunity 13).
- **Bookkeeping gap found in task 133:** 13 Firecrawl fetches were lost when a
  session ended and paid twice; 26 fetch records have no document. Proposed as
  opportunity 70.

## 2. Needs the owner

**One task is blocked.** Ten draft tasks and two opportunities wait for you.

1. **Task 131 (blocked): outer-borough guides.** Attempt 1 spent 54 credits and
   found only 5 clean guides for Queens, the Bronx and Staten Island; the task
   needs 10. Reply "131: target 5", "131: wait for 60" (the byline fix may
   recover rejected pages), or "drop 131".
2. **Spot-check 20 match labels (opportunity 15).** Still unanswered. Open
   `docs/quality/2026-12-08_match_labels_spotcheck.md`, write `y` or `n` in the
   last column. Reply "spot-check: all agree" or "spot-check: disagree on <ids>".
3. **Opportunity 15 is over its cap:** $20.21 against $15 (list price, not a
   bill). Drafts 118, 120, 121 wait. Reply "raise 15 to $30 and approve 118,
   120, 121" (any subset), or "close 15 after the spot-check".
4. **Draft 119 changes live rows:** unlink mention 58 and un-merge the wrong
   Starbucks place. Reply "approve 119" or "leave 119".
5. **Draft 135 writes `cafes.chain`** on chain branches still counted as
   independent (for example a Dunkin', cafe 4113). Reply "approve 135" or "drop 135".
6. **Draft 136 fixes one broken cafe name** (cafe 3474). Reply "approve 136" or "drop 136".
7. **Draft 186 (new): teach the matcher Yorkville, Lincoln Square, Lenox Hill
   and Sutton Place**, then re-match task 132's mentions. Reply "approve 186" or "drop 186".
8. **Draft 199 (new): matcher misses names with a decimal or close spelling**
   ("18.5 gram coffee", "Mo Cafe" for MOKAFE). Reply "approve 199" or "drop 199".
9. **Draft 200 (new): Monid "pick" mode** to fetch transcripts only for chosen
   videos, and record task ids automatically. Reply "approve 200" or "drop 200".
10. **Draft 82: harden the secret scrubber** against rare encodings. Reply
    "approve 82" or "drop 82".
11. **Opportunity 13 needs one real OpenStreetMap run** from GitHub Actions
    (workflow "pipeline", step `osm_refresh`); agent sessions cannot reach the
    server. Its criteria are unmet and no task covers it. Reply "I ran
    osm_refresh" or "plan 13".

Coming, no reply needed yet: opportunity 60 (blog converter drops bylines and
photo credits) is accepted and waits to be planned; opportunity 70 (keep raw
responses durably, mark lost fetches) waits for evaluation. Merged task
branches stay on the remote because the GitHub proxy refuses branch deletion.

## 3. Recent changes (newest first)

### Task 184, Monid TikTok pilot: 68 NYC cafe videos ([PR #139](https://github.com/dpatl/NYC-Cafe-Finder/pull/139))

- **What changed.** Loaded 68 TikTok videos about NYC cafes through Monid's free
  API, 52 with both a transcript and top comments. Data and manifest only.
- **Why.** Opportunity 59: you asked on 12-10 to use Monid for TikTok. Comments
  are a new kind of evidence, and the calls cost $0.
- **How it was tested.** 156 free calls over two days, under the 200-a-day
  limit. The reviewer read all 52 captions, matched all 68 content hashes, and
  found all 206 attribute quotes verbatim in the right section (20 in comments).
  Per 100 calls: 61.5 mentions and 73.7 work facts (wifi, outlets, noise,
  laptops), against 44.9 mentions and 0 work facts per 100 paid credits on the
  older TikTok source (task 76). Two attempts; one review round, PASS.
- **Effect on data.** 68 documents and 96 mentions added. Opportunity 59 closed as done.
- **Known gaps.** Drafts 199 (matcher misses) and 200 (pick mode; the pilot
  needed a scratch script and a hand-written update).

### Task 130, 15 Brooklyn cafe and work guides ([PR #138](https://github.com/dpatl/NYC-Cafe-Finder/pull/138))

- **What changed.** Loaded 15 Brooklyn guide articles, 7 of them work or study guides.
- **Why.** Opportunity 21: guides link many cafes per article.
- **How it was tested.** 8 criteria checked on the live database: no duplicate
  links, every article has 5 to 18 mentions, all 172 quotes verbatim, earlier
  rows unchanged by checksum, a second load added nothing. One review round, PASS.
- **Effect on data.** 15 documents, 172 mentions, 83 cafes linked; goal gain
  c1 +40, c2 +21, c3 +17 (expected +80 on c1).
- **Known gaps.** **Over its credit cap:** 112 credits across both attempts
  against 100 (attempt 1 spent 50 and loaded nothing). 74 mentions name cafes
  missing from `cafes` (opportunity 5).

### Task 133, 33 outer-borough Reddit threads ([PR #137](https://github.com/dpatl/NYC-Cafe-Finder/pull/137))

- **What changed.** Loaded 33 Reddit threads for Brooklyn, Queens, the Bronx
  and Staten Island.
- **Why.** Opportunity 21: the outer boroughs had the least evidence.
- **How it was tested.** 8 criteria checked live: 0 Reddit usernames stored, no
  duplicate threads, every thread has a mention, quotes verbatim, earlier rows
  unchanged, a second load added nothing. One review round, PASS.
- **Effect on data.** 33 documents, 364 mentions; c1 +91, c2 +20, c3 +26 (154
  newly covered cafes per 100 credits; expected +50). 59 of 75 credits.
- **Known gaps.** Attempt 1's raw responses were lost, so 13 credits were paid
  twice (opportunity 70).

### Task 129, 17 Manhattan guides ([PR #129](https://github.com/dpatl/NYC-Cafe-Finder/pull/129))

- **What changed.** Loaded 17 Manhattan guide articles, 6 of them work or study guides.
- **Why.** Opportunity 21, first guide run.
- **How it was tested.** Provenance traced for every mention, quotes verbatim,
  no bylines left in bodies, earlier rows unchanged. Review PASS.
- **Effect on data.** 235 mentions, 120 cafes linked (73 new); c1 +64, c2 +23,
  c3 +25. 88 of 100 credits.
- **Known gaps.** 30 of 47 scraped pages were rejected, mostly for bylines:
  about 30 credits bought nothing. That led to opportunity 60.

### Task 132, 31 Manhattan Reddit threads ([PR #128](https://github.com/dpatl/NYC-Cafe-Finder/pull/128))

- **What changed.** Loaded 31 Reddit threads, mostly r/Upperwestside and r/uppereastside.
- **Why.** Opportunity 21: Reddit yields about 3 cafes per thread.
- **How it was tested.** Quotes verbatim, no duplicates, earlier rows unchanged,
  re-run added nothing, 4,241 tests pass. Review PASS.
- **Effect on data.** 333 mentions (58 linked, 115 waiting for review, 160
  unmatched), 85 cafes linked, 40 newly covered. 46 of 75 credits.
- **Known gaps.** Draft 186 (matcher lacks four Upper East and West Side areas).

### Task 134, cafe-first pilot: recommendation drop ([PR #127](https://github.com/dpatl/NYC-Cafe-Finder/pull/127))

- **What changed.** Searched for 25 uncovered cafes by name. Also recorded your
  12-17 approval of a 1,500-credit budget for opportunity 21 in the config.
- **Why.** To learn if searching cafe by cafe is worth the credits.
- **How it was tested.** 3 of 25 searches found an article; 1 page loaded; 1
  cafe linked. 35 credits per new cafe, against 0.6 to 1.6 for guides and
  threads. Earlier rows unchanged. Review PASS.
- **Effect on data.** 1 document, 1 mention.
- **Known gaps.** None open; the approach is dropped.

### Task 183, Monid harvest made safe for the pilot ([PR #126](https://github.com/dpatl/NYC-Cafe-Finder/pull/126))

- **What changed.** One failing video no longer stops a harvest; network drops
  are retried, never stored as failures; a caption cannot pose as a transcript
  or comments block; output can no longer be written inside the repo.
- **Why.** Findings of the task 182 review, needed before the pilot.
- **How it was tested.** 95 new tests (7 failure modes, header variants, path
  cases); 4,241 tests pass. Two review rounds: round 1 caught that a network
  drop was saved as a permanent failure; fixed, round 2 PASS.
- **Effect on data.** None.

### Task 182, Monid TikTok harvest path ([PR #125](https://github.com/dpatl/NYC-Cafe-Finder/pull/125))

- **What changed.** A client for Monid's free TikTok API (search, transcript,
  top 20 comments) that resumes after a rate limit, and a loader that adds a
  "Comments" section to each video document.
- **Why.** Opportunity 59, your 12-10 direction; you supplied the key on 12-17.
- **How it was tested.** 136 new tests on recorded live answers with signed
  links removed; 4,148 tests pass. The reviewer probed for key, link and email
  leaks and for limit and resume behaviour. One implementation pass stopped on
  5 wrong tests, which were corrected. Review PASS.
- **Effect on data.** None; one schema change adds `monid` as a fetch provider.

## 4. Up next

**No task is approved**, so nothing builds until you answer section 2. Task
131 is blocked; every other open task is a draft. If approved:

- **186:** add four Manhattan neighbourhoods to the matcher and re-match task
  132's mentions. Tested by new matcher tests and a count of mentions that
  move from review to linked.
- **199:** fix the decimal-number name match. Tested by "18.5 gram coffee" in
  Flushing matching cafe 4, with no regression on the labelled match set.
- **200:** Monid pick mode. Tested with a fake client, and by fetch records
  carrying the task and run ids.

After that, by rank: planning opportunity 60 (byline fix, before more guide
runs), then 6 (cafe profiles), 52 (read-only database access for the viewer),
50 (CI for `web/`) and 5 (matching and new cafes, which the review-share goal
needs).

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_run_facts`.

| Run (date, UTC) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| All runs before 12-08 19:00 | | 43,809,116 | $252.43 |
| Evaluate, opportunities 29 to 32 (12-08 22:18) | 5 min | 396,624 | $4.44 |
| Evaluate, opportunities 50 and 52 (12-09 06:18) | 2 min | 137,627 | $0.77 |
| Run, tasks 182, 183, 134, 132, 129 (12-17 17:57, abandoned 12-18 02:22) | 8 h 25 min | 2,995,622 | $6.97 recorded |
| Evaluate, opportunities 60 and 61 (12-18 02:22) | 2 min | 149,090 | $0.83 |
| Run, tasks 133, 130, 184 (12-18 02:27 to 03:51) | 84 min | 1,566,079 | $8.77 |
| **Total** | | **49,054,158** | **$274.21** |

Between 12-09 and 12-17, 48 loop passes found nothing to build and used
0 subagent tokens. In the abandoned run, 10 spans (tasks 129, 132, 134 and
parts of 182 and 183) have 1,751,125 tokens but no cost recorded; at this
model's list price that is about $9.81 more. The abandoned attempts of 130,
131, 133 and 184 recorded no tokens at all. This report's own cost is not yet
recorded.

By task this pass: 133 $4.23, 184 $3.06, 130 $1.48. Spent against caps:
opportunity 13 $37.80 of $50; 15 $20.21 of $15 (over); 21 $12.66 recorded of
$40, 6 of 10 tasks done; 59 $10.03 recorded, closed.

Firecrawl: batch 129 to 134 used 394 of its 510 credits (129: 88, 130: 112,
131: 54, 132: 46, 133: 59, 134: 35). Monid: 156 calls, $0.
