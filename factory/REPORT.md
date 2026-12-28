# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-28, about 06:50 UTC. It covers the build run since the last
report: tasks 135, 136 and 199. Counts were read live from Supabase. The front
end is a separate factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**New: chain branches are now labelled far more completely.** 680 cafes that
were still counted as independent are marked as a chain (for example Dunkin').
No cafe was removed: chains stay in the list, as you want.

| What | Last report | Now |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Cafes labelled as a chain branch (35 chains) | 658 | 1,338 |
| Independent cafes (not a chain, not airport, not excluded) | 3,836 | 3,156 |
| Independent cafes with a linked mention (goal: 1,500) | 466 | 460 |
| Cafe profiles (one summary per cafe with evidence) | 531 | 531 |
| Work-friendly: yes / no / unknown | 366 / 9 / 4,273 | 366 / 9 / 4,273 |
| Documents (posts, threads, articles, videos) | 338 | 338 |
| Active mentions (one post about one cafe, with the quote) | 1,851 | 1,851 |
| Cafes with a linked mention | 531 | 531 |
| Cafes with at least one confirmed mention (no review needed) | 354 | 354 |
| Mentions waiting for review | 1,337 (72%) | 1,337 (72%) |
| Cafes with opening hours in the cafe record | 0 | 0 |

- The goal count fell from 466 to 460 because 6 of those cafes are chain
  branches. No evidence was lost.
- No new evidence was collected in this run.
- Profiles do not update on their own yet (see section 2).
- Weak spot: a profile can report a wifi disagreement where none exists
  (task 233).

## 2. Needs the owner

**No task is blocked.** Fifteen draft tasks and some questions wait for you.

New draft tasks from this run:

1. **244: label chain branches with extra words in the name** (e.g. Bluestone
   Lane rows), using a shared website or business phone. Changes live rows.
   Reply "approve 244" or "drop 244".
2. **245: tighten the chain rule for one-word chain names** ("Coco Cafe" is not
   CoCo). Reply "approve 245" or "drop 245".
3. **246: run the chain rule automatically,** so new cafes are not counted as
   independent. Reply "approve 246" or "drop 246".
4. **247: never create a cafe with a garbled name** on a new Overture load.
   Reply "approve 247" or "drop 247".
5. **248: recover good suggestions the new matcher rule skips** when the address
   agrees. Reply "approve 248" or "drop 248".
6. **249: list cafe branches that posts mention but our cafe list lacks** (read
   only). Reply "approve 249" or "drop 249".

Draft tasks from earlier runs:

7. **233: "wifi available" and "wifi good" are counted as disagreeing.** Reply
   "approve 233" or "drop 233".
8. **232: close a hole in a safety test** that guards product rows. Reply
   "approve 232" or "drop 232".
9. **235: make the profile check queries prove they catch bad data.** Reply
   "approve 235" or "drop 235".
10. **228: show how many sources say each item** in lists such as seating types.
    Reply "approve 228" or "drop 228".
11. **119 changes live rows:** unlink mention 58 and un-merge a wrong Starbucks
    place. Reply "approve 119" or "leave 119".
12. **118, 120, 121: matcher measurement (opportunity 15).** It is **over
    budget**: $20.21 against $15 (list price, not a bill). Reply "raise 15 to
    $30 and approve 118, 120, 121" (any subset), or "close 15 after the
    spot-check".
13. **82: harden the secret scrubber** against rare encodings. Reply "approve 82"
    or "drop 82".

Other items:

14. **The `profiles_refresh` step has no recorded run from GitHub.** Run workflow
    "pipeline" (`pipeline.yml`) with step `profiles_refresh`; it should report 0
    changes. Reply "I ran profiles_refresh".
15. **Add `profiles_refresh` to the daily schedule?** Reply "add profiles_refresh
    to the daily run" or "keep it manual".
16. **Add a price for model `claude-sonnet-5-6`** to `factory/config.json`. The
    builder ran on it and was priced as Sonnet 5.5. Reply "price 5.6 as 5.5" or
    give the rates.
17. **Opportunity 13 (coverage) needs a source for the Bronx and Staten Island,**
    and one real OpenStreetMap run (step `osm_refresh`). Reply "find another
    source" or "leave them"; and "I ran osm_refresh" or "plan 13".
18. **Should pages that are only a table of hours count** toward the main goal?
    Reply "count them" or "don't count hours tables".
19. **Spot-check 20 match labels (opportunity 15).** Open
    `docs/quality/2026-12-08_match_labels_spotcheck.md` and write `y` or `n` in
    the last column. Reply "spot-check: all agree" or "disagree on <ids>".
20. Optional: task 131's 108 mentions carry a Sonnet 5.5 label but Sonnet 5.6
    extracted them. Reply "relabel" or ignore.

Proposed opportunities waiting for evaluation:

- **93** (new, for `nyc-cafe-web`): the cafe page shows unconfirmed suggestions
  as if they were matches, and has no wording for the new matcher rule.
- **91**: capture "hard to get a seat" statements.
- **90**: opening hours and a photo per cafe from free sources.
- **79**: load harvested pages with a command instead of pasted SQL.

## 3. Recent changes (newest first)

Older entries are in earlier versions of this file.

### Task 199, decimals and cafes outside the named area ([PR #162](https://github.com/dpatl/NYC-Cafe-Finder/pull/162))

- **What changed.** The matcher now reads a number like "18.5" as one number. It
  has a new rule, `review_outside_area`: if the named neighbourhood has no such
  cafe but the borough has exactly one, it **suggests** that cafe for review. It
  never links it as confirmed.
- **Why.** "18.5 gram coffee" in Flushing found nothing (opportunity 59). The
  main cause was distance: cafe 4 is 2.2 km from the Flushing centre, past the
  1.8 km reach. A real decimal-order bug was fixed too.
- **How it was tested.** A test shows the 18.5 mention now finds cafe 4 as a
  suggestion. The hand-labelled match set gives the same result as before.
  4,883 tests pass.
- **Review.** Two rounds. Round 1 asked for changes: the rule could suggest the
  wrong cafe (longer name, or different cross street), and its safeguards had no
  tests. 29 tests were added and the rule tightened. Round 2 passed. A trial on
  live data gives 29 suggestions (41 before the fix): 27 look right, 2 are
  doubtful.
- **Effect on data.** None. Stored mentions are not re-matched automatically.
- **Known gaps.** 248, 249, opportunity 93.

### Task 136, one garbled cafe name ([PR #161](https://github.com/dpatl/NYC-Cafe-Finder/pull/161))

- **What changed.** Cafe 3474 now reads "Caonabo Café". A check for garbled
  accents was added and a workaround in the export was removed.
- **Why.** The stored name was wrong. The cause is in Overture's own data (the
  open place list we load), not in our loading code.
- **How it was tested.** The check was run over 350 live names with accents: no
  false alarms and no misses. After the fix no cafe name is garbled. 4,770
  tests pass.
- **Review.** One round, passed. Two small test and note fixes followed.
- **Effect on data.** 1 cafe row; a re-run changes 0. The old value is recorded.
- **Known gaps.** Three more garbled names sit in the raw source data, not
  linked to any cafe (task 247).

### Task 135, chain branches ([PR #158](https://github.com/dpatl/NYC-Cafe-Finder/pull/158))

- **What changed.** 680 cafes got their chain name.
- **Why.** They inflated the independent count and the list of cafes to collect
  evidence for (opportunity 21).
- **How it was tested.** The rule matches exact names only. A full list was
  produced before writing. Tests run against a copy of all 4,648 cafes. Live:
  680 labelled, other columns unchanged, cafe count unchanged, a re-run changes
  0. The only exact matches left are 2 skipped on review (cafes 347 and 3000).
  4,709 tests pass.
- **Review.** One round, passed. The reviewer hand-checked 118 labels: 117 were
  right and 1 was likely wrong, so it was skipped. The tool's safety check also
  flagged a remark in the reviewer's report about who owns a listed phone
  number; that detail was not used.
- **Effect on data.** `cafes.chain` set on 680 rows. Nothing deleted.
- **Known gaps.** 244, 245, 246.

### Who did what

| Task | Tests written by | Built by | Reviewed by | Applied and merged by |
| --- | --- | --- | --- | --- |
| 135, 136, 199 | Opus 5.5 | Sonnet 5.6 | Opus 5.5 | coordinator (Opus 5.5) |

Tests were written first. The coordinator also ran the full checks on all three.

## 4. Up next

Two tasks are approved and **both are ready**.

| Task | Why | How it will be tested |
| --- | --- | --- |
| 200: TikTok fetch for chosen videos only (free Monid service) | The pilot fetched everything and needed a hand fix | Fetches only the listed videos (fake client); records which task and run collected them; checks pass |
| 186: teach the matcher more neighbourhood names | Mentions fall to review for lack of a place | No formal criteria recorded; the spec asks for tests and a count of mentions that move from review to linked |

186 may change live mention links, because its spec re-runs matching.

The main goal (opportunity 21) needs 1,040 more independent cafes with
evidence. Neither task collects much new evidence.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

This run (about 2 h 30 min, 04:21 to 06:50 UTC on 12-28):

| Task | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| 135 | 52 min | 495,714 | $2.40 |
| 136 | 31 min | 436,507 | $2.14 |
| 199 | 62 min | 711,612 | $3.41 |
| **Run so far** (this report not included) | | **1,643,833** | **$7.95** |

The previous report cost 149,281 tokens ($0.42). No outside credits were
recorded.

All runs of this project to date: **53,132,318 tokens, $302.77**.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $23.08 | $40 | 9 of 14 |
| 59 TikTok via Monid (closed) | $18.50 | $25 | 4 of 7 |
