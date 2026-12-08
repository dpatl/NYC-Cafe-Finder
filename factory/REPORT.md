# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-08, second report of the day. It covers one unattended pass
(14:18 to 14:45 UTC) that merged one task, 122 (PR #91), and accepted two new
opportunities. Numbers were read live from Supabase at about 14:50 UTC. The
front end is a separate factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**There is still no user-facing app.** Nobody can search for a cafe yet. This
project is the data pipeline only. What exists today: a list of 4,648 NYC
cafes, 541 sourced claims about them, a way to trace any claim back to the post
and the fetch it came from, and a measured error rate for the matcher (the code
that decides which cafe a post is talking about).

**What changed since this morning:** no data. The one merged task removed a
test that stopped the front end project from starting. Every number in the
table is the same as in this morning's report.

| What | 12-02 | Now |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 (0 with opening hours) |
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
| Overture place pairs waiting for review | not reported | 4,868 (1,339 have a candidate cafe) |

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence. "Superseded" means a rule change retired the row without
deleting it. The last change to any mention was on 2026-12-02; the last new
document was collected on 2026-11-29.

### Data quality status

- **Matcher accuracy is measured.** On 209 hand-judged mention pairs, links
  made without review were right 107 times out of 108 (99.1%); on the half
  held back from tuning, 54 of 55 (98.2%). The target was 95%.
- **The sample is small and agent-labelled.** With 95% confidence the true
  rate is only known to be at least 94.9% (all pairs) and 90.4% (held-back
  half). Your spot-check (section 2) is the independent check.
- **Two wrong links are still live:** mention 58 points at the wrong branch of
  a two-branch brand, and one Starbucks place is merged onto a different
  Starbucks 95 m away. The fix is draft task 119.
- **Coverage is thin.** 184 of 4,648 cafes have any linked mention. Counted on
  12-06: 156 of 3,836 independent cafes have evidence; 99 have a laptop or
  wifi fact.
- **Still open:** 415 mentions wait for a human review that has no screen.
  Opening hours are 0 because the OpenStreetMap source has never run for real.
  Nothing new has been harvested since 12-02.

## 2. Needs the owner

**No task is blocked.** Five draft tasks and one opportunity wait for you.
Items 1 to 4 are unchanged from this morning.

1. **Spot-check 20 match labels.** Open
   `docs/quality/2026-12-08_match_labels_spotcheck.md` and write `y` or `n` in
   the last column of each row (it is still empty). It passes with 2 or fewer
   `n`. This is the last unmet criterion of opportunity 15. Reply "spot-check:
   all agree" or "spot-check: disagree on <pair ids>".
2. **Opportunity 15 is over its budget cap:** $20.21 spent against $15 (list
   price, not a bill), 2 of 6 tasks done. Its follow-ups 118, 120 and 121 stay
   draft. Reply "raise 15 to $30 and approve 118, 120, 121" (any subset), or
   "close 15 after the spot-check".
   - 118: measure merged place pairs against the cafe as it was before the merge.
   - 120: send a mention to review when its numbered street is far from the cafe.
   - 121: label 15 more one-token place pairs so the rate has headroom.
3. **Draft task 119 would change live rows:** unlink mention 58 and un-merge
   the wrong Starbucks place. Reply "approve 119" to fix them, or "leave 119"
   to keep them for the review queue.
4. **Draft task 82** (opportunity 20): harden the secret scrubber against rare
   encodings; none is likely in today's inputs. Reply "approve 82" or "drop 82".
5. **Opportunity 13 needs one real OpenStreetMap run.** The step `osm_refresh`
   is built and tested but has never run: 0 OpenStreetMap rows, 0 cafes with
   opening hours. Agent sessions cannot reach the OpenStreetMap server, so the
   run has to start from GitHub Actions (the "pipeline" workflow, run by hand
   with step `osm_refresh`). It writes to `cafes`. No task covers it, and this
   pass did not plan one. Reply "I ran osm_refresh" after starting it, or
   "plan 13" to have the factory write a task for the run and its checks.

Decisions that are coming, no reply needed yet:

- **Opportunity 27 (accepted today)** will ask for a go-ahead before it merges
  about 270 Overture places onto existing cafe rows. That write is hard to
  undo. Its labelling, rules and dry run need no decision and can be planned.
- **Opportunity 21 (harvest at scale)** is next in rank. The evaluator
  suggests 1,500 Firecrawl credits for its first checkpoint; today's limit is
  300 per run.
- The merged branches for tasks 116, 117 and 122 could not be deleted from the
  session and remain on the remote.

## 3. Recent changes (newest first)

### Task 122, the pipeline tests no longer forbid a `web/` folder ([PR #91](https://github.com/dpatl/NYC-Cafe-Finder/pull/91))

- **What changed.** One old test said the repo must not contain a `web/`
  folder. It is deleted. In its place, a new test checks that no file in
  `pipeline/` imports code from `web`, so the two projects stay separate. Two
  lines of the code map were corrected. No pipeline code changed.
- **Why.** Opportunity 25. The old rule dates from task 1, before the front
  end project existed. It failed the automatic checks on the front end's first
  pull request (#86), so the front end could not start.
- **How it was tested.** 9 criteria. 89 new tests: 29 import lines that must
  be caught, 42 lookalikes that must not (for example `webbrowser`), and runs
  of the test file with and without a `web/` folder. The scaffold test file
  went from 40 to 128 tests; the full suite is 3,971 passed (3,883 before).
  One review round, PASS, nothing to fix: the reviewer re-ran criteria 1 to 8,
  and added a bad file to `pipeline/` to see the test fail and name it. Only
  two files changed, as the task required.
- **Effect on data.** None. No table was read or written.
- **Known gaps.** The last criterion of opportunity 25 (the checks pass on a
  branch that contains `web/`) was verified by merging pull request 86's
  branch with main locally: 3,971 passed, 0 failed. It has not yet run in
  GitHub's checks; that happens when `nyc-cafe-web` updates pull request 86,
  which is still open on its old commit. Four small ideas were logged and not
  made into tasks (for example extending the import check to `tests/` and
  `scripts/`); none is a defect.

### Also in this pass (no code)

- **Opportunity 26 accepted, rank 10:** find missing branches of multi-branch
  brands. About 9% of one kind of automatic link in the labelled set is
  doubtful because the brand has a branch the cafe list lacks. Cap: 15 tasks,
  $40. To be planned after draft task 120.
- **Opportunity 27 accepted, rank 11:** clear pending Overture reviews with
  the measured rules. Three rules would settle 907 of the 1,339 pending pairs
  that have a candidate, adding roughly 650 missing cafes and enriching about
  270. Cap: 15 tasks, $40.
- **Opportunity 25 closed as done** with task 122. It cost $5.17 of its $15
  cap (list price).

### Earlier, merged 12-02 to 12-08 (full entries in this morning's report, PR #90)

| Task | What changed | Effect on data | PR |
| --- | --- | --- | --- |
| 117 | 209 mention pairs and 136 place pairs labelled; matcher measured at 99.1%; CI now fails if a change drops below 95% | None | [#89](https://github.com/dpatl/NYC-Cafe-Finder/pull/89) |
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

**No task is approved**, so nothing builds until the next pass plans one. The
planner takes the best-ranked accepted opportunity that has no tasks.

- **Opportunity 21, evidence for most independent cafes (rank 4, next to be
  planned).** Why: it is the only route to the product goal; 156 of 3,836
  independent cafes have any evidence. Done when: at least 1,500 independent
  cafes have a linked mention, 600 have mentions from two or more source
  types (27 today), 1,000 have a laptop or wifi fact with a word-for-word
  quote (99 today), and at most 25% of mentions wait for review (77% today).
  Cap: 15 tasks, $40 for the first checkpoint. Plan is to lead with blogs,
  neighbourhood guides and Reddit, because video cost 151 credits for 26
  cafes.
- **Opportunity 19, separate "weak evidence" from "uncertain match"
  (rank 5).** Why: 146 of the 415 flagged mentions only name a cafe and say
  nothing about it, which swells the review queue. Done when: those rows
  carry their own marker, no confidently matched mention is still flagged
  (12 today), and a rematch changes 0 rows a person confirmed.
- **Opportunity 5, matching and new cafes (rank 6).** Done when: at most 40%
  of mentions are flagged (77% today), unlinked mentions with no candidate
  fall from 134 to 40 or fewer by creating cafe rows, and precision stays at
  95% or more on the labelled set.

Then by rank: 6 (cafe profiles), 10 (freshness), 9 (review queue), 26 and 27
(accepted today). Opportunities 13 (rank 1) and 15 (rank 2) are in progress
and wait on section 2. Opportunities 4, 7, 2 and 3 (ranks 12 to 15) are judged
already met by earlier work and are candidates to close.

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_run_facts`.

| Run (date, UTC) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| All runs in earlier reports (through 12-08 11:44) | | 42,279,725 | $235.30 |
| This morning's report (12-08 11:44) | 8 min | 160,716 | $1.80 |
| /factory-evaluate, opportunities 26 and 27 (12-08 14:18) | 3 min | 172,640 | $1.93 |
| /factory-plan, opportunity 25 (12-08 14:21) | 1 min | 73,564 | $0.82 |
| /factory-run, task 122 (12-08 14:23 to 14:45) | 22 min | 323,758 | $3.63 |
| **Total** | | **43,010,403** | **$243.48** |

This pass in all: 27 minutes, 569,962 tokens, $6.38. Task 122 by stage: tests
$1.38, implementation $1.44 (two passes), review $0.81. This report's own cost
is not yet recorded.

The total is a floor: in the 12-02 to 12-03 run, 57 of 89 spans report no
tokens. Spent against caps on the open opportunities: 13 $37.80 of $50; 15
$20.21 of $15 (over). No Firecrawl credits were logged in this pass.
