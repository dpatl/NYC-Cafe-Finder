# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-08. Covers everything merged since the last report (PR #65):
20 tasks, PRs #66 to #89, ending with task 117. Numbers were read live from
Supabase at about 11:50 UTC. The front end is now a separate factory project,
`nyc-cafe-web`, with its own report in `factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**There is still no user-facing app.** Nobody can search for a cafe yet. This
project is the data pipeline only. What exists today: a list of 4,648 NYC
cafes, 541 sourced claims about them, a way to trace any claim back to the post
and the fetch it came from, and, new today, a measured error rate for the
matcher (the code that decides which cafe a post is talking about).

| What | Last report (12-02) | Now |
| --- | --- | --- |
| Cafes | 4,648 (0 with opening hours) | 4,648 (0 with opening hours) |
| - flagged "not a cafe" / "generic name" | 65 / 68 | 71 / 77 |
| Documents (posts, threads, articles) | 168 | 168 (62 videos now have a transcript) |
| Active cafe mentions | 508 | 541 |
| - with at least one attribute | 350 | 372 |
| - venue-only (names a cafe, no claim) | 158 | 169 |
| - linked to a cafe (confirmed + suggested) | 253 | 266 |
| - confirmed match (no review needed) | 122 | 126 |
| - flagged for review | 386 | 415 (77%) |
| - from Reddit / blogs / reviews | 292 / 153 / 3 | 294 / 155 / 3 |
| - from Instagram / TikTok | 12 / 48 | 12 / 77 |
| Cafes with at least one confirmed mention | 100 | 104 |
| Cafes with any linked mention | 174 | 184 |
| Superseded mentions (kept, not deleted) | 69 | 64 |
| Evidence quotes traceable to their fetch | not built | 969 of 969 |
| Overture place pairs waiting for review | not reported | 4,868 (1,339 have a candidate cafe) |

A "mention" is one post saying something about one cafe, with the exact quote
kept as evidence. "Superseded" means a rule change retired the row; it fell by
5 because an owner decision restored 5 rows. No mention or document has
changed since 2026-12-02; today's work measured the data and wrote no row.

### Data quality status

- **Matcher accuracy is now measured, not assumed.** On 209 hand-judged
  mention pairs, the links the matcher makes without review were right 107
  times out of 108 (99.1%). On the half held back from tuning: 54 of 55
  (98.2%). The target was 95%.
- **The sample is small.** With 95% confidence the true rate is only known to
  be at least 94.9% (all pairs) and 90.4% (held-back half). An agent made the
  labels; your spot-check (section 2) is the independent check.
- **Two wrong links are live** and untouched: mention 58 points at the wrong
  branch of a two-branch brand, and one Starbucks place is merged onto a
  different Starbucks 95 m away. Fixing them is draft task 119.
- **Coverage is thin.** 184 of 4,648 cafes have any linked mention. Counted on
  12-06: 156 of 3,836 independent cafes have evidence, and 99 cafes have a
  laptop or wifi fact.
- **Still open:** 415 mentions wait for a human review that has no screen.
  Opening hours are 0; the OpenStreetMap source has never run for real.

## 2. Needs the owner

**No task is blocked.** Four things wait for you.

1. **Spot-check 20 match labels.** Open
   `docs/quality/2026-12-08_match_labels_spotcheck.md` and write `y` or `n` in
   the last column of each row. It passes with 2 or fewer `n`. This is the last
   unmet criterion of opportunity 15. Reply "spot-check: all agree" or
   "spot-check: disagree on <pair ids>".
2. **Opportunity 15 is over its budget cap:** about $20 spent against $15
   (list price, not a bill), 2 of 4 tasks done. Its follow-ups 118, 120 and 121
   stay draft. Reply "raise 15 to $30 and approve 118, 120, 121" (any subset),
   or "close 15 after the spot-check".
   - 118: measure merged place pairs against the cafe as it was before the merge.
   - 120: send a mention to review when its numbered street is far from the cafe.
   - 121: label 15 more one-token place pairs so the rate has headroom.
3. **Draft task 119 would change live rows:** unlink mention 58 and un-merge
   the wrong Starbucks place. Reply "approve 119" to fix them, or "leave 119"
   to keep them for the review queue.
4. **Draft task 82** (opportunity 20): harden the secret scrubber against rare
   encodings; none is likely in today's inputs. Reply "approve 82" or "drop 82".

For information, no reply needed: the merged branches for tasks 116 and 117
could not be deleted from the session (permission denied) and remain on the
remote. Opportunities 26 (missing-branch detection) and 27 (clear pending
Overture reviews with measured rules) are proposed and will be evaluated on
the next pass.

## 3. Recent changes (newest first)

### Task 117, labelled match set and measured thresholds ([PR #89](https://github.com/dpatl/NYC-Cafe-Finder/pull/89))

- **What changed.** 223 mention-to-cafe pairs (209 decided, 14 "unsure") and
  140 Overture place pairs (136 decided) were labelled and committed, with a
  doc of the measured numbers and the spot-check sheet. No code changed.
- **Why.** Opportunity 15: later work (creating cafes from mentions, loosening
  auto-accept) is unsafe without a measured error rate.
- **How it was tested.** 54 tests: files well formed, precision at least 0.95
  on all pairs and on the held-back half, doc numbers equal the report command.
  Result 0.991 and 0.982. One-token names (such as "Joe"): 1 wrong merge in 30
  (3.3%; could be as high as 16.7%). All eight matcher constants kept. A test
  now fails CI if a matcher change drops below the floor. 3,883 tests pass.
  One review round, PASS: the reviewer re-judged every pair and flipped none.
- **Effect on data.** None; row counts were identical before and after.
  16 Firecrawl credits.
- **Known gaps.** Drafts 119, 120, 121; proposed opportunities 26 and 27. The
  95% floor holds on the point estimate, not with 95% confidence.

### Task 116, match evaluation tooling ([PR #88](https://github.com/dpatl/NYC-Cafe-Finder/pull/88))

- **What changed.** A new command, `python -m pipeline.matching.evaluate`,
  samples pairs for labelling, checks label files, and reports precision and
  recall (how often right, how many found) per matcher rule. It reads files
  only: no network, no database.
- **Why.** Opportunity 15 needs one repeatable command behind every number.
- **How it was tested.** 117 tests across 11 criteria: the same seed gives a
  byte-identical sample, rows a person confirmed are never sampled, and known
  inputs give known precision. 3,805 tests pass. One review round, PASS. One
  older privacy test (task 45) was narrowed for the two new files only, and a
  new test bars them from the harvest code and Google review fields; the
  reviewer judged the rule not weakened.
- **Effect on data.** None.
- **Known gaps.** Draft 118. A first run of this task was abandoned after 3.9
  hours with its branch never pushed; the work was redone in this pass.

### Task 83, trace uses the right fetch per section ([PR #84](https://github.com/dpatl/NYC-Cafe-Finder/pull/84))

- **What changed.** The database trace now shows the fetch that produced the
  quoted section (caption or transcript), not just the document's latest fetch.
- **Why.** Defect from the task 79 review. Finishes opportunity 20.
- **How it was tested.** Live: 969 attribute rows, 84 traced by section and
  885 by document, each matching its recorded request. 112 database tests.
  One review round, approved.
- **Effect on data.** One migration (a view and a function); no product row.
- **Known gaps.** None open.

### Task 80, one shared secret scrubber and trace search fixes ([PR #83](https://github.com/dpatl/NYC-Cafe-Finder/pull/83))

- **What changed.** One scrubber removes secrets, signed links and emails from
  stored request details and trace output. Name search in `trace` was fixed.
- **Why.** Defects from the task 78 review.
- **How it was tested.** 279 new tests on real cafe names and samples. Two
  review rounds; round 1 caught that a harmless prefix could hide a secret.
- **Effect on data.** None.
- **Known gaps.** Draft 82 (rare encodings).

### Task 79, per-section provenance for stored TikTok posts ([PR #82](https://github.com/dpatl/NYC-Cafe-Finder/pull/82))

- **What changed.** All 108 stored TikTok documents and their 84 active
  attributes now record which fetch produced the caption and the transcript.
- **Why.** Follow-up from task 78: one document can come from two fetches.
- **How it was tested.** The reviewer re-derived all 108 documents' keys from
  the run records: 0 mismatches. A re-run changes 0 rows. One review round.
- **Effect on data.** Two bookkeeping fields updated; nothing added or deleted.
- **Known gaps.** The database view lagged the Python command; fixed in task 83.

### Task 78, record provenance going forward, and a `trace` command ([PR #81](https://github.com/dpatl/NYC-Cafe-Finder/pull/81))

- **What changed.** Every fetch now writes a record before its documents load,
  and the loader refuses a document without one.
  `python -m pipeline trace --cafe <name> --attr wifi` prints the chain: value,
  quote, link, account, fetch.
- **Why.** Opportunity 20, your request to trace "wifi" back to its source.
- **How it was tested.** Full checks and database tests. Three review rounds;
  round 1 caught secret leaks through a blog URL and a places loader with no
  provenance. All fixed.
- **Effect on data.** None.
- **Known gaps.** Became tasks 79 and 80.

### Task 77, provenance schema and backfill ([PR #79](https://github.com/dpatl/NYC-Cafe-Finder/pull/79))

- **What changed.** New tables record each fetch and the source of each cafe
  field. Every stored quote got a locator (which section, and for Reddit the
  exact comment link).
- **Why.** Opportunity 20.
- **How it was tested.** 168 of 168 documents linked to a real recorded fetch;
  969 of 969 quotes located; 290 of 294 Reddit quotes have a comment link (the
  other 4 are in the post text). 3,194 tests. One review round, after the
  reviewer replayed the loads and checked all 290 links.
- **Effect on data.** 114 fetch records and 30,508 field-source rows added;
  three bookkeeping columns on documents. No secrets, emails or signed links.
- **Known gaps.** Became task 78.

### Task 76, TikTok transcripts and new mentions ([PR #78](https://github.com/dpatl/NYC-Cafe-Finder/pull/78))

- **What changed.** All 69 stored TikTok videos were re-fetched for captions
  as text. 62 gained a transcript; 7 have none. No video was downloaded.
- **Why.** You approved the backfill on 12-02. Spoken text holds claims the
  caption does not.
- **How it was tested.** Every quote appears word for word in its post. Two
  review rounds; round 1 found three real cafes wrongly skipped as "garbled"
  (park at Kim's, verse, the Mandarin), all added. 3,083 tests.
- **Effect on data.** 28 mentions added and 3 updated (513 to 541 active;
  linked 254 to 266; TikTok 49 to 77). 69 Firecrawl credits (cap 160). No
  transcript stated wifi, outlets or noise.
- **Known gaps.** 18 of the new rows still need a rematch or a human look, and
  an automatic check of transcript names is wanted. Neither has a task yet.

### Task 75, owner decisions of 12-02, round 2 ([PR #69](https://github.com/dpatl/NYC-Cafe-Finder/pull/69))

- **What changed.** Applied your answers: food-first venues stay "not a cafe",
  close calls are allowed, Burp Castle is kept for now, chains stay unflagged.
- **Why.** These answered all three questions in the last report.
- **How it was tested.** 26 tests. Two review rounds; round 1 found the
  food-first rule contradicted the Café Maud exception; fixed.
- **Effect on data.** 5 mentions restored (508 to 513 active), among them
  Queensboro, Café Maud and Citizens of Soho. 71 cafes flagged "not a cafe".
- **Known gaps.** None open.

### Task 73, rematch after the flags ([PR #66](https://github.com/dpatl/NYC-Cafe-Finder/pull/66))

- **What changed.** Old suggestion lists drop flagged non-cafes, and 22
  borderline flags were revised (4 removed, 18 added).
- **Why.** Follow-up from task 71: suggestions must never point at a non-cafe.
- **How it was tested.** 24 tests. The rematch changed 0 of 508 active
  mentions; the reviewer reproduced that and matched all 147 flag rows. One
  review round.
- **Effect on data.** 22 cafes rows re-flagged; none deleted.
- **Known gaps.** Its owner question was answered in task 75.

### Task 48, TikTok transcript support ([PR #67](https://github.com/dpatl/NYC-Cafe-Finder/pull/67))

- **What changed.** The TikTok converter can read auto-captions and
  text-to-speech text as a transcript. It refuses to fetch video files.
- **Why.** Opportunity 14: get spoken text without downloading video.
- **How it was tested.** 84 offline tests; a 2-credit live probe on two
  videos. One review round, approved.
- **Effect on data.** None; task 76 ran the backfill.
- **Known gaps.** None open.

### Nine small tooling tasks (all merged 12-02)

Each fixed a point raised in an early review. None changed product data.

| Task | What changed and how it was tested | PR |
| --- | --- | --- |
| 19 | Pipeline steps are found automatically, so a forgotten import cannot hide one. 6 tests on a copy of the package. | [#77](https://github.com/dpatl/NYC-Cafe-Finder/pull/77) |
| 18 | Clearer command-line errors and help. 27 tests. Two review rounds; round 1 caught a way the database key could leak, now fixed. | [#76](https://github.com/dpatl/NYC-Cafe-Finder/pull/76) |
| 7 | Decision recorded: the pipeline runs from the repo, not as an installed package. 8 tests. | [#75](https://github.com/dpatl/NYC-Cafe-Finder/pull/75) |
| 8 | Lower and upper version limits on every development tool. 16 tests. | [#74](https://github.com/dpatl/NYC-Cafe-Finder/pull/74) |
| 14 | The health check says which kind of key is in use, never the key. 37 tests. Two review rounds; round 1 caught a crash on odd input. | [#73](https://github.com/dpatl/NYC-Cafe-Finder/pull/73) |
| 22 | A step that returns a malformed result fails with one clear line. 25 tests. One review round. | [#72](https://github.com/dpatl/NYC-Cafe-Finder/pull/72) |
| 10 | Config guard tests accept ordinary edits and still reject 15 malformed configs. Test-only. | [#71](https://github.com/dpatl/NYC-Cafe-Finder/pull/71) |
| 9 | The linter skips the factory's own files in `.claude/`. 7 tests. | [#70](https://github.com/dpatl/NYC-Cafe-Finder/pull/70) |
| 15 | One test now expects the exact error. Test-only, one line. | [#68](https://github.com/dpatl/NYC-Cafe-Finder/pull/68) |

Known gaps from task 18, with no task yet: a key split across two lines, or
passed through `sys.exit`, is not redacted.

## 4. Up next

**No task is approved**, so nothing builds until the next pass plans one.
These two opportunities are accepted, have no tasks, and are planned next.

- **Opportunity 13, coverage from OpenStreetMap (rank 1, in progress).** Why:
  opening hours are 0 and users ask for them. Done when: at least 1,000
  OpenStreetMap source rows (0 today), at least 800 cafes with opening hours,
  a 50-cafe spot-check finds at most 5% duplicates or non-cafes, and a re-run
  changes 0 rows. $37.80 of its $50 cap is spent.
- **Opportunity 25, drop the test that forbids a `web/` folder (rank 3).**
  Why: that one old test fails CI on the front end's first pull request (#86),
  so the front end project cannot start. Done when: the assertion is gone, the
  scaffold tests pass with and without `web/`, and only the test file and the
  code map change.

Opportunity 15 (rank 2) waits on section 2. After these, by rank:
21 (harvest at scale; the evaluator suggests a 1,500 Firecrawl credit budget
for its first checkpoint), 19 (separate weak-evidence flag), 5 (matching and
new cafes), 6 (cafe profiles), 10 (freshness), 9 (review queue).

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_run_facts`.

| Run (date, UTC) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| All runs in earlier reports (through 12-02 03:46) | 18 h 27 min | 33,830,124 | $194.14 |
| /factory-run, continuous, part 3 (12-02 03:46 to 12-03 05:12) | about 6 h active | 6,308,715 | $18.69 |
| /factory-evaluate (12-06) | 9 min | 271,997 | $1.53 |
| /factory-plan, opportunity 15 (12-08) | 4 min | 127,921 | $1.43 |
| /factory-run, abandoned (12-08 06:23 to 10:17) | 3 h 55 min | 237,904 | $2.66 |
| /factory-evaluate, opportunity 25 (12-08) | 1 min | 64,657 | $0.72 |
| This pass, tasks 116 and 117 (12-08 10:18 to 11:44) | 1 h 25 min | 1,438,407 | $16.11 |
| **Total** | | **42,279,725** | **$235.30** |

This pass by task: 116 $7.38 (plus $2.66 lost in the abandoned run), 117
$8.73. This report's own cost is not yet recorded.

The figures are a floor. In part 3, 57 of 89 spans report no tokens, and
2,973,631 tokens (tasks 14, 22, 79, 80, 83) have no cost recorded. By task
where recorded: 77 $5.04, 78 $4.33, 73 $2.72, 76 $2.39, 75 $1.77, 48 $1.57.

Firecrawl credits: 87 in this period (task 76: 69, task 117: 16, task 48: 2).
346 logged in all, plus up to 20 uncertain from one task 66 batch.
