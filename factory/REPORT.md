# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-28, about 10:00 UTC. It covers one unattended pass since the last
report: three ideas scored, the read-only access work planned, and one task
built (271). Counts were read live from Supabase. The front end is a separate
factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**Security warning: the database's public roles have write permissions they
should not have.** A fix is written up as task 272 and waits for you (section 2).

**No product data changed in this pass.** The one merged change makes the daily
health check able to spot a wrong database key after task 272 lands.

| What | Now (same as last report) |
| --- | --- |
| Cafes | 4,648 |
| Cafes labelled as a chain branch (35 chains) | 1,338 |
| Independent cafes (not a chain, not airport, not excluded) | 3,156 |
| Independent cafes with a linked mention (goal: 1,500) | 470 |
| Active mentions (one post about one cafe, with the quote) | 1,851 |
| Mentions linked to a cafe | 1,016 |
| Mentions waiting for review | 1,328 (71.7%) |
| Cafes with a linked mention | 541 |
| Cafes with at least one confirmed mention (no review needed) | 358 |
| Cafes with two or more source types (goal: 600) | 133 |
| Cafe profiles (one summary per cafe with evidence) | 531 (**out of date**) |
| Work-friendly: yes / no / unknown | 366 / 9 / 4,273 |
| Documents (posts, threads, articles, videos) | 338 |
| Cafes with opening hours in the cafe record | 0 |

- "Linked" includes suggestions that nobody has confirmed.
- Profiles were not rebuilt after the last re-match (see section 2).
- Match accuracy on the hand-labelled set: 108 of 109 automatic links are right.
- Weak spot: a profile can report a wifi disagreement where none exists
  (task 233).

## 2. Needs the owner

**No task is blocked and none is approved, so the build queue is empty.**
22 draft tasks wait for you.

### First: close the write permissions (task 272)

- **The problem.** The two public database roles (`anon`, used by the public
  key, and `authenticated`, signed-in users) may insert, update, delete and
  empty (TRUNCATE) 15 of the 16 tables. The exception is `cafe_profiles`.
- **What protects the data today.** Row-level security (rules on which rows a
  role may touch) blocks insert, update and delete, because no rule allows them.
  **It does not apply to TRUNCATE**, which empties a whole table. Whether that
  can be reached from outside has not been tested.
- **The fix.** Task 272 removes every write permission from both roles and lets
  them only read the viewer's tables. It changes no rows. It also lets the web
  viewer use a key that cannot write.
- **Why it waits.** It changes the database structure and has two open
  decisions. Anything these roles can read is effectively public.

1. **D1, `documents` (the scraped posts).** Recommended: allow only the 11
   columns the viewer reads, so the full text and scraper details stay private.
   Other choices: all columns, or a separate view (a saved, narrower window on
   the table).
2. **D2, `cafe_match_reviews` (internal match decisions and scores).**
   Recommended: allow only the 7 columns the viewer uses. Other choices: all
   columns, or leave the table out, and then the live viewer keeps needing the
   all-powerful key for that data.
3. **Be present when it is applied.** The database change (`apply_migration`)
   needs you there.

Reply "approve 272, D1 column grant, D2 column grant, I am here to apply it".
Approving without answering D1 and D2 means the two recommendations are used.

### Photo decisions (opportunity 90, needed before the photo work)

4. **May the front end show a cafe's own share image** (the preview picture its
   website offers, `og:image`) with a link back, or only link to it? Reply "show
   with link" or "link only".
5. **Does a chain's brand image count as the photo of each location?** Reply
   "chain images count" or "chain images don't count".

### Other drafts

New from the review of task 271:

6. **273: fail the tests if a database change opens up `cafe_sources`** (the
  health check depends on it staying closed). Reply "approve 273" or "drop 273".
7. **274: show the new check in the health summary even when it fails.** Reply
  "approve 274" or "drop 274".

Draft triage, opportunity 21 (evidence coverage). It has 10 tasks done and 6
drafts, and its cap is 15 tasks, so approving all six would pass the cap.

8. **244: label chain branches with extra words in the name.** Changes live
   rows. Reply "approve 244" or "drop 244".
9. **245: tighten the chain rule for one-word chain names** ("Coco Cafe" is not
   CoCo). Reply "approve 245" or "drop 245".
10. **246: run the chain rule automatically** for new cafes. Reply "approve 246"
   or "drop 246".
11. **247: never create a cafe with a garbled name** on a new Overture load
   (Overture is the open place list we load). Reply "approve 247" or "drop 247".
12. **269 (new): keep a chain's only branch in the borough as a suggestion** when
   a small neighbourhood has none. Reply "approve 269" or "drop 269".
13. **270 (new): a person checks which Brooklyn Roasting branch** two Navy Yard
   posts mean (mentions 2280, 2974). Reply "approve 270" or "drop 270".

Draft triage, opportunity 59 (TikTok via Monid, a free service; the opportunity
is closed):

14. **250 (new): keep the run's tracking tags** when a saved TikTok file is
   rewritten. Reply "approve 250" or "drop 250".
15. **251 (new): one rule for the ID that stops a request being stored twice.**
   Until then, do not re-load the pilot files. May change 186 live rows. Reply
   "approve 251" or "drop 251".
16. **248: recover good suggestions the matcher skips** when the address agrees.
   Reply "approve 248" or "drop 248".
17. **249: list cafe branches that posts mention but our list lacks** (read
    only). Reply "approve 249" or "drop 249".

Draft triage, opportunity 15 (matcher measurement). It is **over budget**:
$20.21 against $15 (list price, not a bill), with 2 of 6 tasks done.

18. **118, 120, 121: more measurement and one matching rule.** Reply "raise 15
    to $30 and approve 118, 120, 121" (any subset), "close 15", or "re-plan 15".
19. **119 changes live rows:** unlink mention 58 and un-merge a wrong Starbucks
    place. Reply "approve 119" or "leave 119".
20. **Spot-check 20 match labels.** Open
    `docs/quality/2026-12-08_match_labels_spotcheck.md` and write `y` or `n` in
    the last column. Reply "spot-check: all agree" or "disagree on <ids>".

Other older drafts:

21. **233: "wifi available" and "wifi good" are counted as disagreeing.** Reply
    "approve 233" or "drop 233".
22. **232: close a hole in a safety test** that guards product rows. Reply
    "approve 232" or "drop 232".
23. **235: make the profile check queries prove they catch bad data.** Reply
    "approve 235" or "drop 235".
24. **228: show how many sources say each item** in lists such as seating types.
    Reply "approve 228" or "drop 228".
25. **82: harden the secret scrubber** against rare encodings. Reply "approve 82"
    or "drop 82".

Decisions and chores:

26. **Rebuild the cafe profiles.** Run workflow "pipeline" (`pipeline.yml`) with
    step `profiles_refresh`. Reply "I ran profiles_refresh".
27. **Add `profiles_refresh` to the daily schedule?** Reply "add
    profiles_refresh to the daily run" or "keep it manual".
28. **Opportunity 21 is far from its targets** (no checkpoint is due yet). 470
    of 1,500 independent cafes with a mention; 133 of 600 cafes with two or more
    source types; 71.7% of mentions need review (target 25% or less). 10 tasks,
    $26.73 of $40. No reply needed unless you want to change course.
29. **Opportunity 13 (coverage) needs direction.** It has 0 OpenStreetMap rows,
    0 cafes with opening hours and no tasks left. The Bronx and Staten Island
    also need a source. Reply "plan 13" (after you run step `osm_refresh` and
    say "I ran osm_refresh"), "find another source" or "close 13".
30. **Add a price for the newer model version** to `factory/config.json`. The
    builder and reporter run on a version with no price, so it is priced as the
    configured older one. Reply "price it the same" or give the rates.
31. **Should pages that are only a table of hours count** toward the main goal?
    Reply "count them" or "don't count hours tables".
32. Optional: the model label on task 131's 108 mentions is wrong. Reply
    "relabel" or ignore.

Scored in this pass and accepted, not yet planned (reply "plan 90", "plan 91" or
"plan 79"):

| Opportunity | Return / cost / risk (1 to 5) | What it gives | Note |
| --- | --- | --- | --- |
| 90 Hours and a photo per cafe | 4 / 2 / 3 | At least 1,400 cafes with a photo link | Hours need opportunity 13's OpenStreetMap load first |
| 79 Load saved pages with a command | 4 / 3 / 3 | No more page text retyped into the database | Task 131 lost characters this way |
| 91 "Hard to get a seat" | 3 / 1 / 2 | About 30% of such statements are missed today | Small fix |

New proposed idea **95**: a test that database changes keep every table's access
rules intact (reply "/factory-evaluate" to score it).

## 3. Recent changes (newest first)

Older entries are in earlier versions of this file.

### Task 271, the health check spots a wrong key another way ([PR #172](https://github.com/dpatl/NYC-Cafe-Finder/pull/172))

- **What changed.** The health check now also counts `cafe_sources`, a table only
  the private key can read. It also rejects a key that looks public.
- **Why.** Until now "0 cafes" meant a wrong key. Once task 272 lets the public
  key read cafes, that signal stops working (opportunity 52).
- **How it was tested.** Eight criteria: good counts pass; an empty or failing
  private count fails; 0 cafes still fails; public keys fail without printing any
  secret part of the key; private keys pass; only counts are read; checks pass.
  57 new tests; the full suite of 5,272 passed, as did the automated checks on
  the pull request.
- **Live check.** The reviewer ran it with both of the project's public keys.
  Both failed as intended. **It has not yet been run live with the private
  key**; the next daily run is the first such check.
- **Review.** One round, passed. One small formatting fix. One old test case that
  expected a public key to pass was removed, because the new rule reverses it.
- **Effect on data.** None.
- **Known gaps.** 272, 273, 274.

### Planning in this pass

- Opportunity 52 was split into task 271 (approved by autopilot, the factory's
  own approval of clear tasks) and task 272 (left as a draft for you).
- The planner found that access rules alone would let a forbidden update change
  0 rows without any error. So task 272 removes the permissions too.
- Tables created later will get full permissions again. Task 272 does not cover
  that, and no task exists for it yet. Idea 95 covers only part of it.

## 4. Up next

**Nothing is approved.** The next run has no build work until you approve drafts
(section 2) or plan an accepted opportunity.

| Suggested | Why | How it would be tested |
| --- | --- | --- |
| 272 | Removes public write and empty permissions; viewer no longer needs the private key | As the public role, reads match the private counts, writes are refused, private columns are refused; row counts unchanged |
| 273 | Keeps the health check's signal from being broken by a later change | A planted rule on `cafe_sources` fails the test; current database files pass |
| Plan 90 | The redesigned front end needs photos | At least 1,400 photo links from cafes' own sites, no image files stored, a re-run changes 0 rows |

The main goal still needs 1,030 more independent cafes with a mention. None of
the above adds evidence.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

This pass (about 40 min, 09:18 to 09:57 UTC on 12-28):

| Run | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Evaluate (79, 90, 91) | 7 min | 347,996 | $1.95 |
| Plan (opportunity 52) | 4 min | 132,971 | $0.74 |
| Build task 271 | 26 min | 392,490 | $1.84 |
| **Pass so far** (this report not included) | | **873,457** | **$4.53** |

The previous report cost 162,667 tokens ($0.46). No outside credits were
recorded.

All runs of this project to date, this report not included: **55,566,665 tokens,
$314.15**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
| 52 Read-only access | $2.96 | $15 | 1 of 4 |
| 59 TikTok via Monid (closed) | $20.84 | $25 | 5 of 9 |
