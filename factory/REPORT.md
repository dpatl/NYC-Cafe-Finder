# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-27, about 23:00 UTC. It covers everything since the last report
(2026-12-18): one merged data task (131) and two factory improvements. Numbers
were read live from Supabase. The front end is a separate factory project,
`nyc-cafe-web`, with its own report in `factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`. The data holds 4,648 NYC cafes
and quotes about 531 of them, up from 496.

| What | 12-18 | Now |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 (no cafe rows added or changed) |
| - independent and eligible (not a chain, not flagged, not airport) | 3,836 | 3,836 |
| Documents (posts, threads, articles, videos) | 333 | 338 |
| - Reddit / blogs / reviews / video | 94 / 43 / 3 / 193 | 94 / 48 / 3 / 193 |
| Active cafe mentions | 1,743 | 1,851 |
| - with at least one attribute | 1,039 | 1,063 |
| - linked to a cafe (confirmed + suggested) | 923 | 981 |
| - confirmed match (no review needed) | 463 | 514 |
| - flagged for review | 1,280 (73%) | 1,337 (72%) |
| - from Reddit / blogs / reviews / video | 991 / 564 / 3 / 185 | 991 / 672 / 3 / 185 |
| Cafes with any linked mention | 496 | 531 |
| Cafes with at least one confirmed mention | 315 | 354 |
| Superseded mentions (kept, not deleted) | 64 | 64 |
| Cafes with opening hours | 0 | 0 |

A "mention" is one post saying something about one cafe, kept with the exact
quote as evidence. Some are "venue-only": the page names the cafe but says
nothing about it.

### Progress on the main goal (opportunity 21, evidence for most independent cafes)

| Goal | Target | 12-18 | Now |
| --- | --- | --- | --- |
| Independent cafes with a linked mention (called "c1") | 1,500 | 434 | 466 |
| Cafes with mentions from two or more source types | 600 | 108 | 122 |
| Cafes with a laptop or wifi fact and its quote | 1,000 | 199 | 206 |
| Share of active mentions waiting for review | 25% or less | 73% | 72% |

By borough, independent cafes with a mention: Manhattan 189 of 1,663, Brooklyn
163 of 1,131, Queens 86 of 721 (was 54), Staten Island 17 of 100, the Bronx 11
of 217.

**Harvest batch 129 to 134 is complete.** Opportunity 21 has used 394 of its
1,500 Firecrawl credits (Firecrawl is the metered web search and page fetch
service). Per task, from the `factory_external_spend` view: 129: 88, 130: 112,
131: 54, 132: 46, 133: 59, 134: 35.

## 2. Needs the owner

**No task is blocked.** Thirteen draft tasks and some questions wait for you.

Questions from task 131:

1. **Bronx and Staten Island need another kind of source.** No guide page found
   there passes the page rules; search mostly returns directories, blocked sites,
   and bylined or undated pages.
   Reply "find another source for Bronx and Staten Island" or "leave them".
2. **Should pages that are only a table of hours count?** They raise the main
   goal number without adding facts. 20 of task 131's 32 new cafes come only
   from one such page (studynearby, "open until 8pm"). Reply "count them" or
   "don't count hours tables".
3. **Optional: relabel task 131's 108 mentions.** They are tagged
   `agent-claude-sonnet-5-5-v1`, but Claude Sonnet 5.6 extracted them. Reply
   "relabel to agent-claude-sonnet-5-6-v1" or ignore.

Draft tasks:

4. **204, 205, 206: cafe profiles (opportunity 6).** One decision first: how a
   "limited laptop use" fact sets `work_friendly`. A (recommended): it counts
   against (91 true, 9 false on 12-18). B: it counts as yes (98 true, 2 false).
   Reply "approve 204-206, A" (or B). 206 writes live `cafes` values.
5. **186: teach the matcher Yorkville, Lincoln Square, Lenox Hill and Sutton
   Place.** Reply "approve 186" or "drop 186".
6. **199: matcher misses names with a decimal or close spelling.** Reply
   "approve 199" or "drop 199".
7. **200: Monid (free TikTok service) "pick" mode**, to fetch transcripts only
   for chosen videos. Reply "approve 200" or "drop 200".
8. **135 writes `cafes.chain`** on chain branches counted as independent (for
   example a Dunkin', cafe 4113). Reply "approve 135" or "drop 135".
9. **136 fixes one broken cafe name** (cafe 3474). Reply "approve 136" or "drop 136".
10. **119 changes live rows:** unlink mention 58 and un-merge a wrong Starbucks
    place. Reply "approve 119" or "leave 119".
11. **118, 120, 121: matcher measurement (opportunity 15).** It is over its cap:
    $20.21 against $15 (list price, not a bill). Reply "raise 15 to $30 and
    approve 118, 120, 121" (any subset), or "close 15 after the spot-check".
12. **82: harden the secret scrubber** against rare encodings. Reply "approve 82"
    or "drop 82".

Other items:

13. **Spot-check 20 match labels (opportunity 15), still unanswered.** Open
    `docs/quality/2026-12-08_match_labels_spotcheck.md`, write `y` or `n` in the
    last column. Reply "spot-check: all agree" or "spot-check: disagree on <ids>".
14. **Opportunity 13 needs one real OpenStreetMap run** from GitHub Actions
    (workflow "pipeline", step `osm_refresh`); agent sessions cannot reach the
    server. Reply "I ran osm_refresh" or "plan 13".

No reply needed yet: opportunities 60 (blog converter drops bylines and photo
credits) and 70 (keep raw responses, mark lost fetches) are accepted and not yet
planned. Opportunity 79 (new) is proposed and waits for evaluation. 61
(pre-filter guide pages) was rejected on 12-18.

## 3. Recent changes (newest first)

Older entries are in earlier versions of this file.

### Task 131, Queens coffee and work-cafe guides ([PR #150](https://github.com/dpatl/NYC-Cafe-Finder/pull/150))

- **What changed.** Loaded 5 Queens guide pages, 3 of them work or study guides.
- **Why.** Opportunity 21: the outer boroughs have the least evidence, and one
  guide names many cafes.
- **How it was tested.** 8 criteria recomputed by the reviewer on the live
  database: no duplicate links, every page has mentions, quotes verbatim,
  earlier rows unchanged by checksum, only the manifest (load record) and
  codebase notes changed. 4,241 tests pass. The repeat-load check re-inserted
  the stored rows, because the load files had already been deleted; counts did
  not change.
- **Review.** One round. It found 5 pages against a target of 6 and two wording
  and number slips in the manifest. The slips were fixed, and you accepted 5.
- **History.** The target was 10, then lowered to 6, then 5. The sixth page
  (Parker Towers) was dropped for its byline. The task was paused by you on
  12-27 at 07:46 UTC and resumed the same day.
- **Effect on data.** 5 documents and 108 mentions added (58 linked to 52 cafes,
  35 of them new; 84 venue-only). Main goal +32 (45 expected). 0 new credits;
  54 in total, all from the first attempt.
- **Known gaps.** No Bronx or Staten Island page. Loading by pasting page text
  into SQL dropped characters from document 537 and gave document 538 a wrong
  content fingerprint; both were repaired by hand (opportunity 79).

### Factory: task ownership and per-agent models ([factory PR #5](https://github.com/dpatl/Software-Factory/pull/5), installed by [PR #148](https://github.com/dpatl/NYC-Cafe-Finder/pull/148))

- **What changed.** A task now belongs to the run that claimed it, so another
  session cannot overwrite it. The config picks each agent's model: planning,
  test design and review on Opus; building and reporting on Sonnet.
- **Why.** A resumed session had restarted agents for tasks already finished.
- **How it was tested.** Claim, takeover and refused writes checked on a scratch
  database. An independent review asked for 9 fixes, which were made.
- **Effect on data.** No product rows.
- **Known gaps.** Task 131's builder ran on Sonnet 5.6, which has no price in
  the config; it was priced as Sonnet 5.5.

### Factory: pause, usage limits, spend counting ([factory PR #6](https://github.com/dpatl/Software-Factory/pull/6), installed by [PR #149](https://github.com/dpatl/NYC-Cafe-Finder/pull/149))

- **What changed.** "pause task <id>" and "resume task <id>" now work. A run
  that hits a usage limit releases its tasks and stops, without counting a
  failed attempt. At most 2 build runs at once. Credits are counted once, in the
  `factory_external_spend` view, with a warning when recorded wrongly.
- **Why.** There was no clean way to pause or resume, and one run's credit
  figure had been copied onto another.
- **How it was tested.** On a scratch database. An independent review asked for
  8 fixes, which were made.
- **Effect on data.** Factory log only: one copied 5-credit figure (run 173) was
  zeroed.

## 4. Up next

**No task is approved**, so nothing builds until you answer section 2. If approved:

- **204 to 206:** one profile per cafe, then `work_friendly` set from evidence.
  Tested by: a second refresh changes 0 rows, and 15 profiles spot-checked.
- **186:** tested by new matcher tests and a count of task 132 mentions that
  move from review to linked.
- **199:** tested by "18.5 gram coffee" in Flushing matching cafe 4, with no
  regression on the labelled match set.
- **200:** tested with a fake client, and by fetch records carrying task and run ids.

Then: plan opportunity 60 before more guide runs (it should recover bylined
pages), and evaluate 79 (less hand repair and fewer tokens per harvest).

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_runs`, agent and step
rows only.

| Run (date, UTC) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| All runs before 12-08 19:00 | | 43,809,116 | $252.42 |
| Evaluations (12-08, 12-09) | 7 min | 534,251 | $5.21 |
| Run, tasks 182, 183, 134, 132, 129, abandoned (12-17) | 8 h 25 min | 2,995,622 | $16.78 |
| Evaluate 60, 61 (12-18) | 2 min | 149,090 | $0.83 |
| Run, tasks 133, 130, 184, and report (12-18) | 92 min | 1,696,366 | $9.50 |
| Evaluate 70, plan 6 (12-18) | 6 min | 197,446 | $1.11 |
| Run, task 131 (12-27 21:17 to 22:56) | 99 min | 282,697 | $1.13 |
| **Total** | | **49,664,588** | **$286.99** |

- The 12-17 run's cost was $6.97 in the last report; missing figures were filled
  in since.
- Today's run: builder 161,152 tokens ($0.45), reviewer 121,545 ($0.68). Its 99
  minutes include the wait for your answer on 5 documents. This report's own
  cost is not yet recorded.
- The build loop passes from 12-18 to 12-27 found nothing to build and recorded
  no subagent tokens. Task 131's two earlier attempts (12-20, 12-27 morning)
  recorded none either.
- By opportunity, all time: 13 $37.80 of $50; 15 $20.21 of $15 (over); 21
  $18.55 of $40, 7 of 10 tasks done; 59 $15.09, closed.
