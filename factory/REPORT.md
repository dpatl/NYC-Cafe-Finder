# Factory report: NYC Cafe Finder (project `nyc-cafe-finder`)

Dated 2026-12-29, about 06:30 UTC. Since the last report: the two access-rule
tasks (272, 275) were applied live and merged, and opportunity 52 is closed.
Counts and statuses were read live from Supabase. The front end is a separate
factory project, `nyc-cafe-web`, with its own report in
`factory/nyc-cafe-web/REPORT.md`.

## 1. Where the product stands

**This project is the data pipeline; it has no user-facing app of its own.**
The viewer and map are built by `nyc-cafe-web`.

**The public database keys can no longer write to the existing tables and
views.** Two smaller gaps remain (items 5 and 8 below).

**No cafe or mention data changed.** Only database permissions changed.

| What | Now (same as last report) |
| --- | --- |
| Cafes | 4,648 |
| Cafes labelled as a chain branch (35 chains) | 1,338 |
| Independent cafes (not a chain, not airport, not excluded) | 3,156 |
| Independent cafes with a linked mention (goal: 1,500) | 470 |
| Active mentions (one post about one cafe, with the quote) | 1,851 |
| Mentions linked to a cafe | 1,016 |
| Mentions waiting for review | 1,328 (71.7%; goal 25% or less) |
| Cafes with a linked mention | 541 |
| Cafes with at least one confirmed mention (no review needed) | 358 |
| Cafes with two or more source types (goal: 600) | 133 |
| Cafe profiles (one summary per cafe with evidence) | 531 (**out of date**) |
| Work-friendly: yes / no / unknown | 366 / 9 / 4,273 |
| Documents (posts, threads, articles, videos) | 338 |
| Cafes with opening hours | 0 |

- "Linked" includes suggestions that nobody has confirmed.
- Match accuracy on the hand-labelled set: 108 of 109 automatic links are right.

## 2. Needs the owner

Nothing in this project is blocked and nothing is approved, so the build queue
is empty. Items are ordered with the quickest first.

### Quick actions

1. **Cloudflare build: owner is fixing.** The Workers build `nyc-cafe-finder`
   has failed on `main` since commit `de9bb41`, and a second build,
   `nyc-cafe-web`, also fails on the latest commit. Likely dashboard settings:
   Worker name `nyc-cafe-web`, root directory `web/`, commands `build:vinext`
   and `deploy:vinext`. A local build from `web/` is reported to work. Reply
   "Cloudflare fixed".
2. **Load OpenStreetMap (opportunity 13).** It has never run: 0 OSM rows, 0
   opening hours. Run workflow `pipeline.yml` with step `osm_refresh`, then
   reply "I ran osm_refresh" (or "close 13").
3. **Rebuild the cafe profiles** (older than the last re-match). Run
   `pipeline.yml` with step `profiles_refresh`, then reply "I ran
   profiles_refresh".
4. **Do chain brand images count as a location's photo** (opportunity 90)? Reply
   "chain images count" or "they don't". The other photo question is answered:
   show the cafe's share image by link only, local use for now.
5. **Task 331: stop new database functions being callable with the public
   keys.** You need to watch the database change (`apply_migration`) prompt.
   Reply "approve 331, I am here". Note: its current spec may not remove
   Postgres's built-in right for everyone (PUBLIC) to run new functions; the
   build must test that.
6. **Run profile rebuilds daily?** Reply "add profiles_refresh to the daily run"
   or "keep it manual".
7. **Should pages that are only a table of hours count** toward the main goal?
   Reply "count them" or "don't count hours tables".
8. **Supabase's own default permissions.** For things created by the Supabase
   admin role, both public roles still get full rights on new tables, sequences
   and functions. The factory cannot change this. Ask Supabase support (or find
   a platform setting), or reply "accept the risk".
9. **Add a price for the newer model version** to `factory/config.json`. Reply
   "price it the same as the configured one" or give the rates.
10. Optional: the model label on task 131's 108 mentions is wrong. Reply
    "relabel" or ignore.

### Money and review

11. **Opportunity 15 (match measurement) is over budget:** $20.21 of $15 (list
    price, not a bill), 2 of 6 tasks done. Reply "raise 15 to $30 and approve
    118, 120, 121", "close 15" or "re-plan 15".
12. **Spot-check 20 match labels** (all 20 are still blank). Fill the last column
    of `docs/quality/2026-12-08_match_labels_spotcheck.md` with `y` or `n`.
    Reply "spot-check: all agree" or "disagree on <ids>".

### Draft tasks waiting for approval (22, grouped by opportunity)

Reply "approve <ids>" or "drop <ids>". Task 331 is item 5.

**52 Read-only access (closed)** - reply "drop 273, approve 274" (273 is better
folded into opportunity 95).
- 273: fail the tests if a change opens up the private table `cafe_sources`.
- 274: show the health check's key test in the summary even when it fails.

**15 Match measurement** (over budget, item 11)
- 118: measure merged pairs properly and spread the sample.
- 119: **changes live rows.** Unlink mention 58, un-merge a wrong Starbucks.
- 120: send a mention to review when the cross street is far from the address.
- 121: label more pairs so the error rate has headroom.

**21 Evidence coverage** (10 done, cap 15 tasks, so not all six fit)
- 244: label chain branches with extra words in the name (changes live rows).
- 245: tighten the chain rule for one-word chain names.
- 246: run the chain rule automatically for new cafes.
- 247: never create a cafe with a garbled name on an Overture load (Overture is
  the open place list we load).
- 269: keep a chain's only branch in the borough as a suggestion.
- 270: hand-check two Brooklyn Roasting posts (mentions 2280, 2974).

**59 TikTok via Monid (closed; Monid is a free TikTok data service)**
- 248: recover good suggestions when the address agrees.
- 249: list cafe branches that posts mention but our list lacks.
- 250: keep a run's tracking tags when a saved TikTok file is rewritten.
- 251: one rule to stop storing a request twice (may change 186 live rows).
  Do not re-load the pilot files until then.

**6 Cafe profiles (closed)**
- 228: show how many sources say each item in lists.
- 232: close a hole in a safety test that guards product rows.
- 233: stop counting "wifi available" and "wifi good" as disagreeing.
- 235: prove the profile check queries catch bad data.

**20 Provenance (closed)**
- 82: harden the secret scrubber against rare encodings.

### Accepted ideas with no full plan yet

Reply "plan <number>". No reply means they wait.

- **Most useful next:** 90 hours and a photo per cafe; 79 load saved pages with
  a command; 91 catch "hard to get a seat"; 95 test that access rules stay in
  place (only task 331 exists so far).
- **Also waiting:** 2 video discovery, 3 video text extraction, 4 qualitative
  extraction, 5 matching and new cafes, 7 more sources, 9 review queue, 10
  freshness, 19 weak-evidence flag, 26 missing branches, 27 clear Overture
  reviews, 29 location data quality, 32 OSM wifi and seating facts, 50 web CI
  job, 60 blog text cleanup, 70 keep raw responses.
- **Not yet scored:** 123 much more data per cafe. Reply "/factory-evaluate".

### Waiting in your other projects

Each is handled by its own commands, not this one.

- **Front end (`nyc-cafe-web`):** 62 draft tasks, none blocked. Questions still
  open include "266: one row / centred" (desktop header), "323: <caption>"
  (credit under a photo), "302: <which badge>" and "close 44 / re-plan 44"
  (browser tests). Proposed redesign steps 124 to 128 and idea 117 await
  scoring. Idea 122 (cafe score) will need your approval of its formula. Its own
  report is older than the redesign: ignore its questions on 329 and 341, those
  tasks were set aside.
- **Lineage explorer (`dev-tools`):** 25 draft tasks, none blocked. Ideas 96, 98,
  107 and 110 are proposed and not yet scored.

## 3. Recent changes (newest first)

Older entries are in earlier versions of this file.

### Task 275, new database objects are closed by default ([PR #198](https://github.com/dpatl/NYC-Cafe-Finder/pull/198))

- **What changed.** New tables, views and number counters ("sequences") give the
  public keys nothing. The 10 views are read-only. The public keys lost all
  rights on the 13 counters. The `trace_cafe` function is now private.
- **Why.** Follow-up to task 272: anything new would have been writable again.
  This closes opportunity 52.
- **How it was tested.** New objects get no public rights, views have 0 write
  rights, the function and counters are private, and row counts are unchanged.
  5,597 tests pass. After applying it on 2026-12-29 with you present, live
  checks passed. One check that would have created objects live was not run.
  One review round, passed; it led to the stricter "no default read" rule.
- **Effect on data.** No rows changed.
- **Known gaps.** New functions (task 331) and Supabase's own defaults (item 8).

### Task 272, the public keys can only read ([PR #197](https://github.com/dpatl/NYC-Cafe-Finder/pull/197))

- **What changed.** The public keys can read what the viewer needs and write
  nothing. Full post text and scraper details stay private.
- **Why.** They held write and "empty the table" rights on 15 of 16 tables
  (opportunity 52).
- **How it was tested.** Public reads match private counts, writes and private
  columns are refused, row counts are identical. 5,463 tests pass. Applied live
  on 2026-12-28 with you present, on the third try (two prompts timed out and
  applied nothing). One review round, passed; small documentation fixes.
- **Effect on data.** No rows changed.
- **Known gaps.** The daily health check with the private key had not yet run
  since this change at merge time. The front end can now move to the public key.

## 4. Up next

**Nothing is approved.** Approve drafts or plan an idea (section 2).

| Suggested | Why | How it would be tested |
| --- | --- | --- |
| 331 | Closes the last default-permission gap the factory can fix | A new function cannot be run with a public key; checks pass |
| Plan 95 | Stops a later change from reopening access | Offline test fails if a database change drops a table's access rules |
| Plan 90 | The front end has no cafe photos | At least 1,400 photo links from cafes' own sites, no image files stored, a re-run changes 0 rows |

The main goal still needs 1,030 more independent cafes with a mention. None of
the above adds evidence.

## 5. Cost and effort

Hypothetical list-price API cost, **not a bill**: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
coordinator's own tokens are not captured.

| Run | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Build task 272 (mostly waiting for the confirmation) | 3 h 38 min | 469,388 | $2.24 |
| Apply 272 on retry | not recorded | 0 | $0 |
| Build task 275 | 56 min | 525,217 | $2.55 |
| **Since the last report** (this report not included) | | **994,605** | **$4.79** |

The last report's own run used 142,654 tokens ($0.40), and one evaluation just
after it used 103,988 ($0.58). No outside credits were recorded for the runs
above.

All runs of this project to date, this report not included: **56,807,912 tokens,
$319.91**. One early run also recorded 18,311,206 tokens ($102.44) on its
top-level entry; that is not in the total.

| Opportunity | Spent | Budget | Tasks done |
| --- | --- | --- | --- |
| 13 Coverage | $37.80 | $50 | 12 of 12 |
| 15 Match measurement | $20.21 | $15 (**over**) | 2 of 6 |
| 21 Evidence coverage | $26.73 | $40 | 10 of 16 |
| 52 Read-only access (closed) | $7.75 | $15 | 3 of 5 |
| 59 TikTok via Monid (closed) | $20.84 | $25 | 5 of 9 |
