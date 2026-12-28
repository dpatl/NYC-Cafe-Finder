# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-28, about 09:15 UTC. It covers the build run since the last
report: tasks 200 and 186. Counts were read live from Supabase. The front end is
a separate factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**New: the matcher knows 13 more neighbourhoods, and stored mentions were
re-matched.** 66 mentions were updated. 35 more mentions now have a cafe.

| What | Last report | Now |
| --- | --- | --- |
| Cafes | 4,648 | 4,648 |
| Cafes labelled as a chain branch (35 chains) | 1,338 | 1,338 |
| Independent cafes (not a chain, not airport, not excluded) | 3,156 | 3,156 |
| Independent cafes with a linked mention (goal: 1,500) | 460 | 470 |
| Active mentions (one post about one cafe, with the quote) | 1,851 | 1,851 |
| Mentions linked to a cafe | 981 | 1,016 |
| Mentions waiting for review | 1,337 (72.2%) | 1,328 (71.7%) |
| Cafes with a linked mention | 531 | 541 |
| Cafes with at least one confirmed mention (no review needed) | 354 | 358 |
| Cafes with two or more source types (goal: 600) | not reported | 133 |
| Cafe profiles (one summary per cafe with evidence) | 531 | 531 (**out of date**) |
| Work-friendly: yes / no / unknown | 366 / 9 / 4,273 | 366 / 9 / 4,273 |
| Documents (posts, threads, articles, videos) | 338 | 338 |
| Cafes with opening hours in the cafe record | 0 | 0 |

- "Linked" includes suggestions that nobody has confirmed. 523 mentions are
  linked without needing review.
- No new evidence was collected in this run.
- **Profiles were not rebuilt after the re-match** (see section 2).
- Match accuracy on the hand-labelled set: 108 of 109 automatic links are right
  (was 107 of 108).
- Weak spot: a profile can report a wifi disagreement where none exists
  (task 233).

## 2. Needs the owner

**No task is blocked and none is approved, so the build queue is empty.**
19 draft tasks wait for you.

Please know:

- **Task 186 was approved without acceptance criteria** (the pass/fail list for a
  task). The orchestrator wrote five from the task's description, built against
  them, and changed live rows. If they are not what you meant, say so. An undo
  file exists.

Draft triage, opportunity 21 (evidence coverage). It has 10 tasks done and 6
drafts, and its cap is 15 tasks, so approving all six would pass the cap.

1. **244: label chain branches with extra words in the name.** Changes live
   rows. Reply "approve 244" or "drop 244".
2. **245: tighten the chain rule for one-word chain names** ("Coco Cafe" is not
   CoCo). Reply "approve 245" or "drop 245".
3. **246: run the chain rule automatically** for new cafes. Reply "approve 246"
   or "drop 246".
4. **247: never create a cafe with a garbled name** on a new Overture load
   (Overture is the open place list we load). Reply "approve 247" or "drop 247".
5. **269 (new): keep a chain's only branch in the borough as a suggestion** when
   a small neighbourhood has none. Reply "approve 269" or "drop 269".
6. **270 (new): a person checks which Brooklyn Roasting branch** two Navy Yard
   posts mean (mentions 2280, 2974). Reply "approve 270" or "drop 270".

Draft triage, opportunity 59 (TikTok via Monid, a free service; the opportunity
is closed):

7. **250 (new): keep the run's tracking tags** when a saved TikTok file is
   rewritten. Reply "approve 250" or "drop 250".
8. **251 (new): one rule for the ID that stops a request being stored twice.**
   Until then, do not re-load the pilot files. May change 186 live rows. Reply
   "approve 251" or "drop 251".
9. **248: recover good suggestions the matcher skips** when the address agrees.
   Reply "approve 248" or "drop 248".
10. **249: list cafe branches that posts mention but our list lacks** (read
    only). Reply "approve 249" or "drop 249".

Draft triage, opportunity 15 (matcher measurement). It is **over budget**:
$20.21 against $15 (list price, not a bill), with 2 of 6 tasks done.

11. **118, 120, 121: more measurement and one matching rule.** Reply "raise 15
    to $30 and approve 118, 120, 121" (any subset), "close 15", or "re-plan 15".
12. **119 changes live rows:** unlink mention 58 and un-merge a wrong Starbucks
    place. Reply "approve 119" or "leave 119".
13. **Spot-check 20 match labels.** Open
    `docs/quality/2026-12-08_match_labels_spotcheck.md` and write `y` or `n` in
    the last column. Reply "spot-check: all agree" or "disagree on <ids>".

Other drafts:

14. **233: "wifi available" and "wifi good" are counted as disagreeing.** Reply
    "approve 233" or "drop 233".
15. **232: close a hole in a safety test** that guards product rows. Reply
    "approve 232" or "drop 232".
16. **235: make the profile check queries prove they catch bad data.** Reply
    "approve 235" or "drop 235".
17. **228: show how many sources say each item** in lists such as seating types.
    Reply "approve 228" or "drop 228".
18. **82: harden the secret scrubber** against rare encodings. Reply "approve 82"
    or "drop 82".

Decisions and chores:

19. **Rebuild the cafe profiles.** Run workflow "pipeline" (`pipeline.yml`) with
    step `profiles_refresh`. Reply "I ran profiles_refresh".
20. **Add `profiles_refresh` to the daily schedule?** Reply "add
    profiles_refresh to the daily run" or "keep it manual".
21. **Opportunity 21 is far from its targets** (no checkpoint is due yet). 470
    of 1,500 independent cafes with a mention; 133 of 600 cafes with two or more
    source types; 71.7% of mentions need review (target 25% or less). 10 tasks,
    $26.73 of $40. No reply needed unless you want to change course.
22. **Opportunity 13 (coverage) needs direction.** It has 0 OpenStreetMap rows,
    0 cafes with opening hours and no tasks left. The Bronx and Staten Island
    also need a source. Reply "plan 13" (after you run step `osm_refresh` and
    say "I ran osm_refresh"), "find another source" or "close 13".
23. **Add a price for Sonnet 5.6** to `factory/config.json`. The builder and
    reporter ran on it and were priced as Sonnet 5.5. Reply "price 5.6 as 5.5"
    or give the rates.
24. **Should pages that are only a table of hours count** toward the main goal?
    Reply "count them" or "don't count hours tables".
25. Optional: task 131's 108 mentions are labelled Sonnet 5.5 but Sonnet 5.6
    extracted them. Reply "relabel" or ignore.

Proposed opportunities waiting for evaluation (reply "/factory-evaluate"):

- **91**: capture "hard to get a seat" statements.
- **90**: opening hours and a photo per cafe from free sources.
- **79**: load harvested pages with a command instead of pasted SQL.

Opportunity 93 (label suggested matches on the cafe page) is already accepted in
`nyc-cafe-web`. Task 186's idea to show far-away suggestions only within a
distance limit was folded into it, but its current finish line does not mention
a distance limit.

## 3. Recent changes (newest first)

Older entries are in earlier versions of this file.

### Task 186, more neighbourhoods and a re-match ([PR #169](https://github.com/dpatl/NYC-Cafe-Finder/pull/169))

- **What changed.** The matcher knows 13 more areas, among them Yorkville, Lenox
  Hill, South Slope and Hunts Point. A tool re-matched stored mentions, with an
  undo file. Each Reddit search call is now recorded, so credit use can be added
  up later.
- **Why.** Posts naming these areas were placed only in "Manhattan" or a whole
  borough and fell to review (opportunity 21).
- **How it was tested.** Criteria, written by the orchestrator: the areas and
  their spellings resolve; the labelled set does not get worse; a trial re-match
  is checked before anything is written and a re-run changes 0; search calls are
  recorded; checks pass. A sweep of all 137 location texts showed only the new
  names resolve differently. The undo was tried on a local copy and restored
  every row. 5,216 tests pass.
- **Review.** One round, passed. The reviewer told us to leave out 2 rows:
  mention 473 (wrong Verve location) and 2955 (would lose a likely suggestion).
  A test that was itself wrong was fixed before review.
- **Effect on data.** 66 mention rows updated live. All 66 match the expected
  values, and a re-run changed 0. This includes changes that were waiting since
  task 199 (the rule that suggests a cafe outside the named area). Linked
  mentions went from 981 to 1,016 and review from 1,337 to 1,328. There are 9
  new automatic links, all checked by hand.
- **Known gaps.** 269, 270, opportunity 93. Profiles not rebuilt.

### Task 200, fetch only chosen TikTok videos ([PR #165](https://github.com/dpatl/NYC-Cafe-Finder/pull/165))

- **What changed.** You can now list video ids, and only their transcripts and
  comments are fetched, with no search. Saved records also note which task and
  run collected them.
- **Why.** The pilot fetched everything for all 20 results of each search, which
  uses up the free 200 calls a day, and needed a hand-written database fix
  (opportunity 59).
- **How it was tested.** With a fake client, no real calls: only chosen videos
  are fetched, at most 3 calls each; hitting the limit stops cleanly and a
  resume repeats nothing; bad links are rejected; the tags do not change the
  duplicate check. 4,963 tests pass.
- **Review.** One round, passed. Two note fixes followed.
- **Effect on data.** None.
- **Known gaps.** 250, 251. It is not yet confirmed with a live call that the
  service accepts a bare video id.

### Who did what

| Task | Tests written by | Built by | Reviewed by | Applied and merged by |
| --- | --- | --- | --- | --- |
| 200, 186 | Opus 5.5 | Sonnet 5.6 | Opus 5.5 | coordinator (Opus 5.5) |

Tests were written first. The coordinator also ran the full checks on both.

## 4. Up next

**Nothing is approved.** The next run has no work until you approve drafts
(section 2) or evaluate and plan new opportunities.

If you want a starting point:

| Draft | Why | How it would be tested |
| --- | --- | --- |
| 233 | Profiles can show a false wifi disagreement | "available" plus "good" reads "good" with no conflict; real disagreements still show; a second refresh writes 0 rows |
| 251 | Prevents duplicate TikTok records on a re-load | Re-preparing pilot files adds 0 rows (or a guard blocks it); links still work; checks pass |
| 269 | Keeps a likely suggestion the re-match would drop | Mention 2955 keeps cafe 29 as a suggestion; no new automatic link; labelled set not worse |

None of these collects much new evidence. The main goal needs 1,030 more
independent cafes with a mention.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

This run (about 2 h, 07:14 to 09:10 UTC on 12-28):

| Task | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| 200 | 37 min | 494,951 | $2.34 |
| 186 | 78 min | 763,069 | $3.65 |
| **Run so far** (this report not included) | | **1,258,020** | **$5.99** |

The previous report cost 140,203 tokens ($0.39). No outside credits were
recorded.

All runs of this project to date, this report not included: **54,530,541 tokens,
$309.16**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
| 59 TikTok via Monid (closed) | $20.84 | $25 | 5 of 9 |
