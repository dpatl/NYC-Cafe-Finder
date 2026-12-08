# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-08, third report of the day. It covers one unattended pass
(18:18 to 18:54 UTC) that planned the first harvest batch for opportunity 21
and merged one task, 128 (PR #96). Numbers were read live from Supabase at
about 19:00 UTC. The front end is a separate factory project, `nyc-cafe-web`,
with its own report in `factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**There is still no user-facing app.** Nobody can search for a cafe yet. This
project is the data pipeline only. What exists today: a list of 4,648 NYC
cafes, 541 sourced claims about them, a way to trace any claim back to the post
and the fetch it came from, a measured error rate for the matcher (the code
that decides which cafe a post is talking about), and, new today, a list of
which cafes still have no evidence, area by area.

**What changed since the last report:** no data. Task 128 only read the
database. Every number in the table is the same as this afternoon.

| What | 12-02 | Now |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 (0 with opening hours) |
| - independent and eligible (not a chain, not flagged, not airport) | 3,836 | 3,836 |
| - flagged "not a cafe" / "generic name" | 65 / 68 | 71 / 77 |
| Documents (posts, threads, articles) | 168 | 168 |
| Active cafe mentions | 508 | 541 |
| - with at least one attribute | 350 | 372 |
| - linked to a cafe (confirmed + suggested) | 253 | 266 |
| - confirmed match (no review needed) | 122 | 126 |
| - flagged for review | 386 | 415 (77%) |
| - from Reddit / blogs / reviews / video | 292 / 153 / 3 / 60 | 294 / 155 / 3 / 89 |
| Cafes with at least one confirmed mention | 100 | 104 |
| Cafes with any linked mention | 174 | 184 |
| Superseded mentions (kept, not deleted) | 69 | 64 |
| Place records by source | not reported | Overture 8,107, health dept 2,209, OpenStreetMap 0 |
| Overture place pairs waiting for review | not reported | 4,868 |

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence. "Superseded" means a rule change retired the row without
deleting it. The last change to any mention was on 2026-12-02; the last new
document was collected on 2026-11-29.

### Progress on the main goal (opportunity 21, evidence for most independent cafes)

Baseline read on 2026-12-08, before any harvest of this opportunity:

| Goal | Target | Today |
| --- | --- | --- |
| Independent cafes with a linked mention | 1,500 | 156 of 3,836 |
| Cafes with mentions from two or more source types | 600 | 27 |
| Cafes with a laptop or wifi fact and its quote | 1,000 | 99 |
| Share of active mentions still waiting for review | 25% or less | 77% (415 of 541) |

Where the gaps are: 3,680 independent cafes have no mention. Manhattan 1,575,
Brooklyn 1,084, Queens 701, the Bronx 216, Staten Island 100. The Bronx has 1
covered cafe of 217 and Staten Island 0 of 100. Flushing (ZIP 11354, 63 cafes)
and Midtown East (ZIP 10022, 60 cafes) have none.

### Data quality status

- **Matcher accuracy is measured.** On 209 hand-judged mention pairs, links
  made without review were right 107 times out of 108 (99.1%); on the half
  held back from tuning, 54 of 55 (98.2%). The target was 95%. The sample is
  small and agent-labelled; your spot-check (section 2) is the independent check.
- **Two wrong links are still live:** mention 58 points at the wrong branch of
  a two-branch brand, and one Starbucks place is merged onto a different
  Starbucks 95 m away. The fix is draft task 119.
- **New findings from task 128:** some chain branches are still counted as
  independent (for example a Dunkin', cafe 4113), 793 cafes store a nine-digit
  ZIP, 8 have no ZIP, 4 have no borough, and one cafe name (id 3474) is stored
  with a broken accent. None of this was changed.
- **Still open:** 415 mentions wait for a human review that has no screen.
  Opening hours are 0 because the OpenStreetMap source has never run for real.

## 2. Needs the owner

**No task is blocked.** Thirteen draft tasks and one opportunity wait for you.
Item 1 is new and holds up all harvesting.

1. **Firecrawl credit budget for opportunity 21 (holds tasks 129 to 134).**
   The config has a 300-credits-per-run limit and no budget for this
   opportunity. The six harvest runs of batch 1 use at most 510 credits in all
   (caps: 100, 100, 80, 75, 75, 80). The planner recommends 1,500 for the
   first checkpoint, released in steps, with yield per 100 credits reported
   before more is planned. Reply "opportunity 21: 1,500 credits" or
   "opportunity 21: 510 credits" (the smallest answer that unblocks this
   batch). The 300-per-run limit stays either way.
2. **Spot-check 20 match labels.** Open
   `docs/quality/2026-12-08_match_labels_spotcheck.md` and write `y` or `n` in
   the last column of each row. It passes with 2 or fewer `n`. This is the
   last unmet criterion of opportunity 15. Reply "spot-check: all agree" or
   "spot-check: disagree on <pair ids>".
3. **Opportunity 15 is over its budget cap:** $20.21 spent against $15 (list
   price, not a bill). Its follow-ups 118, 120 and 121 stay draft. Reply
   "raise 15 to $30 and approve 118, 120, 121" (any subset), or "close 15
   after the spot-check".
   - 118: measure merged place pairs against the cafe as it was before the merge.
   - 120: send a mention to review when its numbered street is far from the cafe.
   - 121: label 15 more one-token place pairs so the rate has headroom.
4. **Draft task 119 would change live rows:** unlink mention 58 and un-merge
   the wrong Starbucks place. Reply "approve 119" or "leave 119".
5. **Draft task 135 (new) would write to `cafes.chain`:** mark chain branches
   that are still counted as independent, after a committed dry-run list. It
   makes the 3,836 denominator and the worklist more honest. No row is
   deleted. Reply "approve 135" or "drop 135".
6. **Draft task 136 (new) would change one cafe name:** correct the broken
   accent in cafe 3474 ("Caonabo Café") and remove the workaround from the
   export query. Reply "approve 136" or "drop 136".
7. **Draft task 82** (opportunity 20): harden the secret scrubber against rare
   encodings; none is likely in today's inputs. Reply "approve 82" or "drop 82".
8. **Opportunity 13 needs one real OpenStreetMap run.** The step `osm_refresh`
   is built and tested but has never run: 0 OpenStreetMap rows, 0 cafes with
   opening hours. Agent sessions cannot reach the OpenStreetMap server, so the
   run has to start from GitHub Actions (the "pipeline" workflow, run by hand
   with step `osm_refresh`). It writes to `cafes`. No task covers it. Reply
   "I ran osm_refresh" after starting it, or "plan 13" to have the factory
   write a task for the run and its checks.

Coming, no reply needed yet:

- **Four new proposed opportunities (29 to 32)** wait for the next evaluation:
  location data quality in `cafes` (ZIP, borough, airport flag); a command
  that rebuilds the worklist; fetching public guide pages without Firecrawl
  credits; OpenStreetMap tags as wifi and seating facts. The last one will ask
  whether a map tag counts as evidence.
- **Opportunity 27** will ask for a go-ahead before it merges about 270
  Overture places onto existing cafe rows. Merged branches for tasks 116,
  117, 122 and 128 remain on the remote (the session may not delete them).

## 3. Recent changes (newest first)

### Task 128, a worklist of cafes that still have no evidence ([PR #96](https://github.com/dpatl/NYC-Cafe-Finder/pull/96))

- **What changed.** Three new files in `docs/harvest/`. One holds two saved
  queries: the four goal numbers of opportunity 21, and the export of every
  independent cafe with whether it has a mention. The other two are the
  worklist itself: 207 areas (borough plus five-digit ZIP), 3,680 cafes
  without a mention listed by name and address, a table of the 98 areas with
  10 or more cafes, and three target lists (Manhattan 37 areas, Brooklyn 32,
  Queens with the Bronx and Staten Island 29). No pipeline code changed.
- **Why.** Opportunity 21 asks to go cafe-first: search for the areas and
  cafes that are missing instead of reading whatever turns up. This list is
  what the six harvest tasks search from, and the saved query is how each of
  them measures its gain.
- **How it was tested.** 6 criteria. 27 new tests check the files: the JSON
  parses, each area's list matches its counts, no cafe appears twice, the
  table is sorted and complete, and the three lists hold each of the 98 areas
  exactly once. The full suite is 3,998 passed (3,971 before). Live checks:
  the goal query returned 156, 27, 99, 415 and 541, the area sums equal the
  database (3,836 cafes, 156 covered), and 5 sampled cafes had no mention.
  One review round, PASS, nothing to fix. The reviewer re-ran the export and
  matched all 207 areas to the committed file by hash, and sampled 12 more
  cafes. Two wording nits were applied.
- **Effect on data.** None. Row counts were the same before and after: 4,648
  cafes, 168 documents, 605 mentions (active and superseded), 20 creators.
  0 Firecrawl credits.
- **Known gaps.** The list is a snapshot of 12-08, built by a one-off script;
  rebuilding it after each batch is proposed opportunity 30. It includes some
  chain branches (draft task 135). The export repairs one broken name on the
  way out and would fail on a rarer kind of broken name (draft task 136).
  ZIP, borough and airport-flag problems are proposed opportunity 29.

### Also in this pass (no code)

- **Opportunity 21 planned, batch 1: tasks 128 to 134.** Autopilot approved
  only 128 (no decision, read-only, no credits). Tasks 129 to 134 stay draft
  on the credit question in section 2. The planner chose sources by yield:
  guides first (about 8 linked cafes per article), then Reddit (about 3.4 per
  thread), then a small cafe-by-name pilot. Video, Instagram and map reviews
  are left out of this batch.
- **What batch 1 is expected to add** (planner's estimate, not a result):
  about 325 independent cafes with a mention, 89 with two source types, 159
  with a laptop or wifi fact. Nothing in the batch lowers the review share;
  that waits on opportunities 5, 19 and 15.

### Earlier, merged 12-02 to 12-08 (full entries in reports PR #90 and PR #92)

| Task | What changed | Effect on data | PR |
| --- | --- | --- | --- |
| 122 | Pipeline tests no longer forbid a `web/` folder; they check `pipeline/` does not import from `web` | None | [#91](https://github.com/dpatl/NYC-Cafe-Finder/pull/91) |
| 117 | 209 mention pairs and 136 place pairs labelled; matcher measured at 99.1%; CI fails if a change drops below 95% | None | [#89](https://github.com/dpatl/NYC-Cafe-Finder/pull/89) |
| 116 | One command that samples pairs and reports precision and recall per matcher rule | None | [#88](https://github.com/dpatl/NYC-Cafe-Finder/pull/88) |
| 83 | The trace shows the fetch behind the quoted section, not just the latest fetch | One view and one function | [#84](https://github.com/dpatl/NYC-Cafe-Finder/pull/84) |
| 80 | One shared scrubber removes secrets, signed links and emails from stored details | None | [#83](https://github.com/dpatl/NYC-Cafe-Finder/pull/83) |
| 79 | 108 TikTok documents record which fetch produced caption and transcript | Bookkeeping fields only | [#82](https://github.com/dpatl/NYC-Cafe-Finder/pull/82) |
| 78 | Every fetch is recorded before its documents load; new `trace` command | None | [#81](https://github.com/dpatl/NYC-Cafe-Finder/pull/81) |
| 77 | Tables for fetch records and field sources; every quote got a locator | 114 fetch records, 30,508 field-source rows | [#79](https://github.com/dpatl/NYC-Cafe-Finder/pull/79) |
| 76 | 69 TikTok videos re-fetched for captions as text; 62 gained a transcript | 28 mentions added, 3 updated | [#78](https://github.com/dpatl/NYC-Cafe-Finder/pull/78) |
| 75 | Your 12-02 answers applied (food-first venues, close calls, chains) | 5 mentions restored | [#69](https://github.com/dpatl/NYC-Cafe-Finder/pull/69) |
| 73 | Suggestion lists drop flagged non-cafes; 22 borderline flags revised | 22 cafes re-flagged | [#66](https://github.com/dpatl/NYC-Cafe-Finder/pull/66) |
| 48 | TikTok converter reads auto-captions; refuses to fetch video files | None | [#67](https://github.com/dpatl/NYC-Cafe-Finder/pull/67) |
| 7, 8, 9, 10, 14, 15, 18, 19, 22 | Nine small tooling fixes from early reviews | None | #68, #70 to #77 |

Gaps from those entries that still have no task: 18 mentions from task 76 need
a rematch or a human look; a key split across two lines, or passed through
`sys.exit`, is not redacted (task 18).

## 4. Up next

**No task is approved**, so nothing builds until you answer item 1 of
section 2. The six harvest tasks depend only on task 128, which is done.

- **Tasks 129, 130, 131: neighbourhood and work-cafe guides** for Manhattan
  (about 20 articles), Brooklyn (about 20), and Queens with the Bronx and
  Staten Island (about 15). Why: guides are the best-yielding source. Tested
  by: at least 15, 15 and 10 new blog documents, each with a mention or a
  stated reason for none; a fingerprint of every earlier document and mention
  that must be identical before and after; a second load that adds 0 rows;
  credits within the task's cap; the goal numbers before and after.
- **Tasks 132, 133: Reddit recommendation threads**, about 30 for Manhattan
  and 30 for the other boroughs. Tested the same way, with at least 25 new
  threads each, no thread loaded twice, and 0 Reddit usernames in stored text.
- **Task 134: cafe-by-name pilot.** Search 25 cafes from the worklist by name
  and report credits per newly linked cafe, with one recommendation: scale,
  top-up or drop. A low hit rate is a valid result; the task passes on the
  numbers being measured.

After that, by rank, the planner takes opportunity 19 (separate "weak
evidence" from "uncertain match"; 146 of the 415 flagged mentions only name a
cafe) and opportunity 5 (matching and new cafes; target 40% or fewer mentions
flagged). Both are needed for the review-share goal. Then 6 (cafe profiles),
10 (freshness), 9 (review queue), 26 and 27. Opportunities 4, 7, 2 and 3 are
judged already met by earlier work and are candidates to close.

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_run_facts`.

| Run (date, UTC) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| All runs in earlier reports (through 12-08 14:45) | | 43,010,403 | $243.48 |
| Previous report (12-08 14:45) | 6 min | 118,532 | $1.33 |
| /factory-plan, opportunity 21 batch 1 (12-08 18:18) | 5 min | 163,026 | $1.83 |
| /factory-run, task 128 (12-08 18:24 to 18:53) | 29 min | 392,685 | $4.40 |
| **Total** | | **43,684,646** | **$251.03** |

This pass in all: 35 minutes, 555,711 tokens, $6.22. Task 128 by stage: tests
$1.01, implementation $2.25 (two passes), review $1.14. This report's own cost
is not yet recorded.

The total is a floor: in the 12-02 to 12-03 run, 57 of 89 spans report no
tokens. Spent against caps on the open opportunities: 13 $37.80 of $50; 15
$20.21 of $15 (over); 21 $6.95 of $40, with 9 of its 15 tasks used (1 done, 8
draft).

Firecrawl: 0 credits in this pass. Run records for the whole project sum to
346 credits; the planner's task text says 320. The difference is not explained
in the sources.
