# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-28, about 03:30 UTC. It covers the build run since the last report
(2026-12-27): tasks 204, 205 and 206, which finished "Cafe profiles". Counts
were read live from Supabase. The front end is a separate factory project,
`nyc-cafe-web`, with its own report in `factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**New: every cafe with linked evidence now has a profile.** A profile is one
row per cafe that sums up what sources say (wifi, outlets, seating, hours and
so on), with how many sources agree and disagree. The web app may read them
(public read of the 531 rows).

| What | 12-27 | Now |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Cafe profiles | 0 | 531 (358 hold at least one fact) |
| Work-friendly: yes | 272 (all from the original seed) | 366 |
| Work-friendly: no | 0 | 9 |
| Work-friendly: unknown | 4,376 | 4,273 |
| Documents (posts, threads, articles, videos) | 338 | 338 |
| Active mentions (one post about one cafe, with the quote) | 1,851 | 1,851 |
| Cafes with a linked mention | 531 | 531 |
| Cafes with at least one confirmed mention (no review needed) | 354 | 354 |
| Mentions waiting for review | 1,337 (72%) | 1,337 (72%) |
| Cafes with opening hours in the cafe record | 0 | 0 |

- "Work-friendly" is now set from confirmed laptop statements, under your
  option A: it is yes only when "yes" sources outnumber "limited" plus "no".
- 107 cafes have such statements. The 272 seed values were not changed.
- Profiles do not update on their own yet (see section 2).
- Weak spot: a profile can report a wifi disagreement where none exists
  (task 233).

The main harvest goal (opportunity 21) did not move in this run: 466 of 1,500
independent cafes have a linked mention.

## 2. Needs the owner

**No task is blocked.** Nine draft tasks and some questions wait for you.

Draft tasks from this run:

1. **233: "wifi available" and "wifi good" are counted as disagreeing.** 9 of 13
   profiles with a wifi conflict have both. Reply "approve 233" or "drop 233".
2. **232: close a hole in a safety test** that guards product rows. A disguised
   write could pass it; the shipped code is clean. Reply "approve 232" or "drop 232".
3. **235: make the live-check queries prove they catch bad data.** Reply
   "approve 235" or "drop 235".
4. **228: show how many sources say each item** in lists such as seating types.
   Needed only if the front end wants it. Reply "approve 228" or "drop 228".

Older draft tasks:

5. **119 changes live rows:** unlink mention 58 and un-merge a wrong Starbucks
   place. Reply "approve 119" or "leave 119".
6. **118, 120, 121: matcher measurement (opportunity 15).** It is **over
   budget**: $20.21 against $15 (list price, not a bill). Reply "raise 15 to $30
   and approve 118, 120, 121" (any subset), or "close 15 after the spot-check".
7. **82: harden the secret scrubber** against rare encodings. Reply "approve 82"
   or "drop 82".

Other items:

8. **The new `profiles_refresh` step has never been run from GitHub.** Sessions
   cannot start it. Run workflow "pipeline" (`pipeline.yml`) with step
   `profiles_refresh`; it should report 0 changes if no mentions changed.
   Reply "I ran profiles_refresh".
9. **Idea: add `profiles_refresh` to the daily schedule,** so profiles follow new
   mentions. Reply "add profiles_refresh to the daily run" or "keep it manual".
10. **Add a price for model `claude-sonnet-5-6`** to `factory/config.json`. The
    builder ran on it and was priced as Sonnet 5.5. Reply "price 5.6 as 5.5" or
    give the rates.
11. **Opportunity 13 (coverage) needs a source for the Bronx and Staten Island.**
    No guide page found there passed the page rules (task 131). Its own goals
    also still need one real OpenStreetMap run (step `osm_refresh`). Reply "find
    another source for Bronx and Staten Island" or "leave them"; and "I ran
    osm_refresh" or "plan 13".
12. **Should pages that are only a table of hours count** toward the main goal?
    20 of task 131's 32 new cafes came only from one. Reply "count them" or
    "don't count hours tables".
13. **Spot-check 20 match labels (opportunity 15), no answer recorded.** Open
    `docs/quality/2026-12-08_match_labels_spotcheck.md` and write `y` or `n` in
    the last column. Reply "spot-check: all agree" or "disagree on <ids>".
14. Optional: task 131's 108 mentions carry a Sonnet 5.5 label but Sonnet 5.6
    extracted them. Reply "relabel" or ignore.

Proposed opportunities waiting for evaluation: **91** (new: capture "hard to get
a seat" style statements, so seating does not look better than it is), 90
(opening hours and a photo per cafe from free sources) and 79 (load harvested
pages with a command instead of pasted SQL).

## 3. Recent changes (newest first)

All three belong to opportunity 6 (Cafe profiles), now **closed**. Older entries
are in earlier versions of this file.

### Task 206, proof on live data ([PR #155](https://github.com/dpatl/NYC-Cafe-Finder/pull/155))

- **What changed.** Added read-only check queries, a written spot check of 15
  profiles and current counts in the codebase notes.
- **Why.** To show on real data that the four "done" conditions hold.
- **How it was tested.** All four hold:
  - 531 cafes with a linked mention have 531 profiles.
  - All 107 cafes with a confirmed laptop statement are set, with 0 violators.
  - Unknown values fell from 4,376 to 4,273, and "no" rose from 0 to 9.
  - Public read sees the 531 rows, and a second refresh wrote nothing.
- **Spot check.** 15 profiles (5 with conflicts, 5 set from mentions, 5 random):
  79 facts matched and 5 did not. All 5 are the wifi case, now draft task 233.
- **Review.** One round, passed. It re-ran the queries and re-checked some spot
  rows; two wording nits were fixed. 4,646 tests pass.
- **Effect on data.** None.
- **Known gaps.** 233, 235, and the GitHub run in section 2.

### Task 205, work-friendly from evidence ([PR #154](https://github.com/dpatl/NYC-Cafe-Finder/pull/154))

- **What changed.** The profile refresh now sets the work-friendly value from
  confirmed laptop statements and records where each value came from.
- **Why.** It was unknown for 4,376 of 4,648 cafes. Suggested (unreviewed) links
  never set it.
- **How it was tested.** Tests on a real Postgres database cover the rule, ties,
  seed values, suggested links, repeat runs and a failure mid-way. The reviewer
  made 8 deliberate breakages and the tests caught each. Live: the first refresh
  set 94 yes and 9 no, as estimated; the second wrote nothing.
- **Review.** One round, passed. Before it, the tests went back once to narrow an
  exception in the safety test that forbids changes to product rows.
- **Effect on data.** 103 cafe rows changed (94 yes, 9 no). Seed values untouched.
  Database change 20261228025243 was applied with you watching.
- **Known gaps.** 232.

### Task 204, cafe profiles ([PR #152](https://github.com/dpatl/NYC-Cafe-Finder/pull/152))

- **What changed.** A new `cafe_profiles` table, a function that rebuilds it and
  a pipeline step, `profiles_refresh`, that calls it.
- **Why.** The front end needs one summary per cafe.
- **How it was tested.** Tests on Postgres and on a sample of real mention values.
  Live: 531 rows created, then 0 changes on the second run; public read sees
  linked rows only. 4,441 tests pass.
- **Review.** One round, passed. The tests went back once because an old safety
  test did not allow the new table.
- **Effect on data.** 531 profile rows. No existing rows changed. Database change
  20261228015520 was applied with you watching, after two apply attempts timed
  out waiting for your confirmation.
- **Known gaps.** 228.

### Who did what

| Task | Tests written by | Built by | Reviewed by | Applied and merged by |
| --- | --- | --- | --- | --- |
| 204 | Opus 5.5 | Sonnet 5.6 | Opus 5.5 | coordinator (Opus 5.5) |
| 205 | Opus 5.5 | Sonnet 5.6 | Opus 5.5 | coordinator (Opus 5.5) |
| 206 | Opus 5.5 | Sonnet 5.6 | Opus 5.5 | coordinator (Opus 5.5) |

Tests were written first and failed before the code existed. The coordinator
also ran the full checks on 205 and 206.

## 4. Up next

Five tasks are approved and **all are ready** (none waits on another task). One
run takes up to 3. Listed by priority:

| Task | Why | How it will be tested |
| --- | --- | --- |
| 135: mark chain branches still counted as independent (e.g. a Dunkin') | They inflate the independent count and the harvest worklist | A dry-run list first; no matching name left unmarked; cafe count unchanged; repeat changes 0 rows |
| 136: fix one garbled cafe name (cafe 3474) | The stored name is wrong | Name reads "Caonabo Café"; no other garbled names; export tests pass |
| 199: matcher misses names with a decimal or close spelling | "18.5 gram coffee" finds no cafe | A test matches it to cafe 4; no loss on the labelled match set |
| 200: TikTok fetch for chosen videos only (free Monid service) | The pilot fetched everything and needed a hand fix | Tests with a fake client; records carry task and run ids |
| 186: teach the matcher more neighbourhood names | Mentions fall to review for lack of a place | No formal criteria recorded; spec asks for tests and a count of mentions that become linked |

135 and 136 change live cafe rows.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

This run (about 4 hours from 12-27 23:24 to 12-28 03:27 UTC, including waits
for your approval):

| Task | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| 204 | 2 h 35 min | 522,230 | $2.41 |
| 205 | 57 min | 520,682 | $2.50 |
| 206 | 29 min | 444,252 | $1.99 |
| **Run so far** (this report not included) | | **1,487,164** | **$6.90** |

The previous report cost 187,452 tokens ($0.52). No outside credits were spent.

All runs to date: **51,339,204 tokens, $294.41**.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 6 Cafe profiles (closed) | $8.51 | $20 | 3 of 7 (4 are optional drafts) |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $18.55 | $40 | 7 of 10 |
