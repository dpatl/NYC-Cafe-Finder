# Factory report: NYC Cafe Finder

Dated 2026-11-29 (third report of the day). Covers everything merged since the
second report (PR #44): 7 tasks, PRs #45 to #51, ending with task 62.
Numbers were read live from Supabase at 12:04 UTC.

## 1. Where the product stands

**There is still no user-facing app.** Nobody can search for a cafe yet. The
front end (opportunity 8) is accepted but not planned. Since the last report
the factory cleaned up the extracted data, made cafe matching stricter, and
added OpenStreetMap as a second open source of cafes (not run for real yet).

**Task 37, the scale-up harvest, is running now** and has already loaded rows
that have not been checked. So the table shows two columns: the state after
the last merged task (before task 37 loaded anything), and the live totals.

| What | After task 62 | Live, task 37 mid-run |
| --- | --- | --- |
| Cafes | 4,648 (2,921 with a website, 0 with opening hours) | 4,648 |
| Documents (posts and threads) | 118 (108 TikTok, 10 Reddit) | 151 (+33, unchecked) |
| Active cafe mentions | 151 (was 149) | 381 (+230, unchecked) |
| - with at least one attribute | 82 | 246 |
| - venue-only (names a cafe, no claim) | 69 | 135 |
| - linked to a cafe | 53 (23 auto, 30 suggested) | 154 (86 auto, 68 suggested) |
| - flagged for review | 128 | 295 |
| Cafes with at least one active mention | 43 (was 40) | 121 |
| Superseded mentions (kept, not deleted) | 48 (was 34) | 48 |
| Possible cafe duplicates waiting for review | 4,868 (unchanged) | 4,868 |
| Cafe source links (`cafe_sources`) | 2,209 health dept, 8,107 Overture, 0 OSM | same |

A "mention" is one post saying something about one cafe, such as "wifi good",
with the exact quote kept as evidence. "Superseded" means a newer extraction
replaced it; the old row is kept for history. 312 of the 381 live mentions now
carry the v2 extractor label, so v1 and v2 rows can be told apart.

### Data quality status

- **Last full measurement (task 53, Go):** attributes 59/60 correct (reviewer:
  55 to 59), auto-links 21/21, suggested links 27/29, recall 50/65.
- **Task 59 re-check on docs 4-14 and 57:** recall 47/47 (was 30/40),
  precision 63/63 (61/63 counting two judgement calls against).
- **Honest caveats:**
  - The task 37 rows (230 mentions so far) are not measured. Task 37 has its
    own re-gate; do not read the live column as quality-checked.
  - Stored mentions were matched with the old matcher. Task 44's stricter
    rules apply only to new matches until task 63 re-matches them.
  - The 69 venue-only rows have never been sampled for accuracy.
  - Samples are small (60 attributes, 21 to 47 cases per check).
  - Opening hours are still 0. The OpenStreetMap source that should fill them
    has not run yet.
  - 128 mentions and 4,868 cafe matches wait for a human review that has no
    screen yet (opportunity 9, not planned).

## 2. Needs the owner

**No task is blocked.**

**Decisions I made under your delegation** (say "change N" to reverse one):

1. **Twin cafes in matching (task 44).** 6 same-name twin cafes in the same
   neighbourhood cannot be told apart by name and neighbourhood alone. The
   test lists them and caps them at 6; they are *not* written into the
   approved-exceptions file, which stays empty. Any new case fails CI.
2. **"Widely known bar" is one-way (task 60).** The extracting agent may use
   outside knowledge only to say a venue *is* a bar (and skip it). It may never
   use it to say a venue is a cafe, or that a hotel, library or bookstore is a
   work spot; only the post's text can do that.
3. **ZIP codes starting with 0 are outside NYC (task 62).** They are New
   Jersey or Connecticut; no NYC ZIP starts with 0. Such places get no borough.
4. **Restaurants are still outside the non-cafe policy. Open for you.** The
   policy covers hotels, libraries, bars, bookstores and bakeries. A bare
   restaurant-sounding name still counts as a cafe pin (for example two in
   doc 18). Reply "restaurants: skip unless presented for coffee or work" to
   treat them like bars, or "restaurants: keep" to leave it.

Draft tasks waiting for approval (reply "approve" with the ids, or run
`/factory-approve`): 7, 8, 9, 10, 14, 15, 18, 19, 22 (small tooling and message
fixes) and 48 (TikTok transcripts from subtitle and text-to-speech fields).

Proposed opportunities not yet evaluated (run `/factory-evaluate`, or say which
to drop): 11 secret redaction, 12 run log and health trend, 15 labelled match
set, 16 reject generic names and fill coordinates, 17 held-out privacy test set,
18 keep raw TikTok captions privately, 19 separate weak-evidence flag.

## 3. Recent changes (newest first)

### Task 62, borough from coordinates and OSM fixes ([PR #51](https://github.com/dpatl/NYC-Cafe-Finder/pull/51))

- **What changed.** A place with no usable ZIP now gets its borough from its
  map position, using NYC's official borough boundaries (a 76 KB file from NYC
  Open Data, rebuildable by a script). Also: closed OSM places are not added,
  the OSM query times out before the client does, and "NY 10009" parses.
- **Why.** Task 29's review: OSM places without a postcode were dropped as
  "outside NYC", even when they sat on a known cafe.
- **How it was tested.** 148 new tests (105 plus 43 in round 2); 2,216 in the
  suite. Two review rounds. Round 1 caught a closed-hours rule leaking into
  Overture's rule, and server timeouts returning partial data as if complete.
  Round 2 approved: the boundary file rebuilt byte-identical, and on 768 real
  cafes the map lookup disagreed once (Marble Hill, legally Manhattan).
- **Effect on data.** None; code only.
- **Known gaps.** None listed.

### Task 29, OpenStreetMap as a cafe source ([PR #50](https://github.com/dpatl/NYC-Cafe-Finder/pull/50))

- **What changed.** A new `osm_refresh` step reads NYC cafes from OpenStreetMap
  (with wifi, outdoor seating, hours and website tags) and links them to
  existing cafes through the same path as Overture.
- **Why.** Opportunity 13, coverage. OSM is the likely first source of opening
  hours (0 today).
- **How it was tested.** 64 tests, all offline with network blocked; 2,068 in
  the suite. One review round, approved with follow-ups (done in task 62).
- **Effect on data.** None yet. The agent cannot reach OSM, so the first real
  run is a manual GitHub Actions run (`step=osm_refresh`). No schedule added.

### Task 54, deliberate document downgrades ([PR #49](https://github.com/dpatl/NYC-Cafe-Finder/pull/49))

- **What changed.** A listed url may now be replaced with less text (deleted
  comments, a wrong transcript). All other urls keep the never-downgrade guard.
  CI now runs a real Postgres database for the database tests.
- **Why.** Task 50's review: the guard would otherwise keep deleted comments
  forever.
- **How it was tested.** 2,004 tests plus 32 on Postgres (a 21-case truth
  table, and the mentions load SQL); CI ran all 2,036 with none skipped. Two
  rounds: round 1 caught that pasted browser urls silently failed to match.
- **Effect on data.** None.
- **Known gaps.** Three latent edge cases (no live rows affected): a
  "Transcript:" section read differently by code and SQL, comment counts not
  compared, and an undercount for review urls differing only by query string.

### Task 44, stricter cafe matching ([PR #48](https://github.com/dpatl/NYC-Cafe-Finder/pull/48))

- **What changed.** The matcher no longer auto-links one-word names ("Roast"),
  near-names ("Twelve Chairs" vs "Two Chairs"), or another branch. It now uses
  street hints ("125th St", "Bedford Ave") and more neighbourhood nicknames.
  CI removes each of 212 snapshot cafes in turn and checks a mention of it
  never auto-links to a different cafe.
- **Why.** Task 33's review found 29 wrong auto-links when a branch was
  missing from the cafe list.
- **How it was tested.** 150 new tests over three rounds; 1,975 in the suite.
  0 avoidable wrong auto-links (the 6 twins: decision 1). Round 1 caught the
  near-name bug and a street match in the wrong neighbourhood. Round 2 caught a
  one-way street rule that lost 14 of 27 correct links. Round 3 approved.
- **Effect on data.** None; stored mentions are re-matched in task 63.
- **Known gaps.** Crossing named streets ("Grand St" for a Bedford Ave cafe)
  go to review with the right suggestion; fixing needs street maps. No
  labelled set to measure recall (opportunity 15).

### Task 60, non-cafe policy applied ([PR #47](https://github.com/dpatl/NYC-Cafe-Finder/pull/47))

- **What changed.** Re-extracted docs 1, 3, 18 and 29: hotels, bars and a
  bookstore named only under a post's headline were superseded; two libraries
  whose own comment says "I also really enjoy working at" were added. Frame
  Cafe moved from Soho to Nolita (the post's own words).
- **Why.** Task 59 added the policy but had not applied it to these docs.
- **How it was tested.** 1,821 tests; supersede SQL committed and re-run with 0
  changes. Two rounds: round 1 caught 2 venues (a library centre and a hotel)
  passed only on a list-wide "I work remote" line; both superseded.
- **Effect on data.** Active mentions 157 to 151: 6 added, 12 superseded, each
  with a reason event. Nothing deleted.
- **Known gaps.** Restaurants (decision 4); Frame Cafe in Nolita has no
  confident cafe match.

### Task 59, re-extract remaining docs under the v2 guide ([PR #46](https://github.com/dpatl/NYC-Cafe-Finder/pull/46))

- **What changed.** Docs 4-14, 19 and 57 re-extracted under the guide, with a
  new v2 extractor label. The guide gained the non-cafe policy.
- **Why.** Task 53's review listed misses on these docs (a wifi value, hours,
  5 missing venues on doc 57).
- **How it was tested.** 1,821 tests. One round, approved: recall 47/47,
  precision 63/63 (section 1); 3 new links checked correct.
- **Effect on data.** 10 mentions added, 23 updated, 2 superseded; none deleted.

### Task 58, TikTok tag fix ([PR #45](https://github.com/dpatl/NYC-Cafe-Finder/pull/45))

- **What changed.** One rare TikTok tag layout no longer leaks a surname.
- **How it was tested.** 5 tests; 1,814 in the suite. Round 1 found the first
  fix leaked in 168 of 9,600 sweep cases. The fix took the reviewer's design:
  0 leaks and 0 lost cafe words on 28,812 cases.
- **Effect on data.** None.

### Earlier today (second report, tasks 32 to 57)

Converters with privacy scrubbing, the pilot harvest (10 Reddit threads, 87
TikTok posts), the No-go then Go quality story, matcher load-prep, and the
Overture refresh. See PRs #23 to #43.

## 4. Up next

**In progress: task 37, scale-up harvest** (span 336 open). Target: Reddit +20,
Instagram +10, blogs +10 documents, cap 300 credits. Tested by: no duplicates,
0 vocabulary or evidence violations, 0 author names, a second run changes
nothing. Results are not in yet.

Queued after task 37:

- **Task 63, re-match stored mentions.** Applies task 44's stricter rules to
  every active mention not yet reviewed by a person. Tested by a check query
  finding 0 differences, a committed change list with counts, no deletes, and
  human-reviewed rows untouched.
- **Task 38, Google reviews for proven laptop spots.** Only cafes with 2+
  laptop-friendly mentions from separate posts, at most 25, cap 300 credits.
  Tested by 0 cafes outside the rule, 0 reviewer names, and a second run
  changing nothing.

Not yet planned: the first real OSM run (manual Actions run), the front end
(opportunity 8) and the review screen (opportunity 9).

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_run_facts`.

| Run (date) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Earlier runs (first report) | 3 h 5 min | 13,034,520 | $78.50 |
| /factory-report 1 (11-29) | 8 min | 150,543 | $0.84 |
| /factory-run, continuous (11-29, still open) | 8 h 40 min so far | 13,360,088 | $74.82 |
| **Total** | **11 h 53 min** | **26,545,151** | **$154.16** |

The open run includes report 2 ($0.90). Since the last report, by task: 44
$3.89 (9 spans), 62 $3.04, 29 $2.59, 59 $2.57, 54 $2.50, 60 $2.17, 58 $1.86;
task 37 has reported no usage yet. Firecrawl credits in this run: 95 of 300 (40
so far in task 37). 61 of the run's 171 spans report no usage (orchestrator
checks and merges), so tokens are a floor.
