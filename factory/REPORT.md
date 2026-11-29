# Factory report: NYC Cafe Finder

Dated 2026-11-29. First report; it covers everything since the factory was
installed (pull requests #1 to #26). Numbers were read live from Supabase today.

## 1. Where the product stands

**There is no user-facing app yet.** Nobody can search for a cafe today. The
front end (opportunity 8) is accepted but has no tasks planned. What exists is
the data pipeline behind it and the data it has loaded.

What the data holds today:

| What | Count |
| --- | --- |
| Cafes | 4,648 (2,209 from NYC health inspections, 2,439 new from Overture open map data) |
| By borough | Manhattan 2,117, Brooklyn 1,282, Queens 863, Bronx 255, Staten Island 126, unknown 5 |
| Cafes with a website | 2,921 |
| Cafes with opening hours | 0 |
| Cafes flagged laptop friendly | 272 (from before the factory) |
| Source records (`cafe_sources`) | 10,316: 2,209 inspection, 8,107 Overture (3,494 of those linked to a cafe) |
| Possible matches waiting for review | 4,868, all `pending` (1,339 of them have a suggested cafe) |
| Creator videos and posts (`documents`) | 14, all legacy TikTok |
| Cafe mentions | 23, covering 7 cafes |
| Tracked creators | 20 |

In short: coverage roughly doubled (2,209 to 4,648 cafes), but the qualitative
side (what people say about wifi, outlets, noise and so on) has not grown yet.
The tools for it are half built and two of them are blocked (see below).

The pipeline runs in GitHub Actions: a daily scheduled job and a manual
"run a step" button, using the one Supabase secret the owner added (task 6).

## 2. Needs the owner

Blocked at the two-attempt limit (reply on the task, or tell the orchestrator):

- **Task 32, document converters** (turn Reddit, TikTok, Instagram, blog and
  review pages into `documents` rows, with usernames scrubbed). Three privacy
  review rounds; three narrow leaks remain, fixes known. Reply **"continue"**
  for one more targeted round plus a shared privacy test set, or **"pause"** to
  review branch `factory/task-32-document-converters` (PR #23) yourself.
- **Task 33, mention load-prep** (match what a post says to the right cafe).
  Last review found two wrong-branch auto-matches (an address hint that
  contradicts the chosen cafe is ignored; street names like "Flatbush Ave"
  resolve to a neighbourhood), about 0.4% wrong in a 2,167-cafe sweep. Reply
  **"continue"** for one more fix round, or **"pause"** to review branch
  `factory/task-33-mention-load-prep` (PR #25) yourself.

These two hold up tasks 34 to 38 (the pilot harvest and everything after it).

Draft tasks waiting for approval (small clean-ups from earlier reviews; reply
"approve" with the ids, or run `/factory-approve`):

- 7 Decide whether `pipeline` is an installed package
- 8 Add version bounds to dev tools
- 9 Exclude `.claude/` from ruff
- 10 Loosen config cost/tags guard tests
- 14 Healthcheck reports which key role is in use
- 15 Assert RuntimeError in the missing-count test
- 18 Clearer CLI and step-summary messages
- 19 Discover pipeline steps automatically
- 22 Validate StepResult fields at runtime

Also open: opportunities 11 (shared secret redaction), 12 (pipeline run log
and health trend) and 15 (labelled match set and measured thresholds) are
`proposed` and not yet evaluated. PR #26 (installs this reporter) is merged.

## 3. Recent changes (newest first)

### Live coverage load: 2,209 to 4,648 cafes (task 27, no PR)

- **What changed.** The `overture_refresh` step (task 28) was run twice from
  GitHub Actions against the live database. No code change.
- **Why.** Opportunity 13: list every NYC cafe from open place data, not only
  the ones with health inspections. A first attempt from inside an agent session
  was blocked: an agent cannot move thousands of records through its context
  (5 Firecrawl credits used, nothing written). The Actions path replaced it.
- **How it was tested.** Before/after snapshots; 0 source records left unlinked
  without a review; a hand audit of 25 rows found 25 correct; all 2,209
  inspection cafes untouched.
- **Effect on data.** +2,439 cafes, +8,107 Overture source records (3,494
  linked), +4,868 pending match reviews. The second run added 0 cafes but 54
  reviews for closed places (fix planned as task 43).
- **Known gaps.** Task 43 (second run should add nothing); no opening hours.

### Repeatable Overture refresh step (task 28, [PR #24](https://github.com/dpatl/NYC-Cafe-Finder/pull/24))

- **What changed.** A pipeline step that reads the free public Overture places
  release (pinned 2026-11-18.0) with DuckDB, runs it through the normalizer,
  matcher and load plan, and writes it with the Supabase client.
- **Why.** Opportunity 13: a free, keyless, repeatable way to refresh coverage.
- **How it was tested.** 34 new tests using a small parquet file in both
  Overture formats and a fake database that enforces the real unique keys and
  foreign keys; running twice must add nothing. A live read of the real release
  found 11,291 places in the NYC box, 8,674 inside the five boroughs. Three
  review rounds: the first two caught that a re-run could clear or move an
  existing cafe link, and that one failed batch could lose match candidates for
  good. The final review replayed 346 real records with a failure at every
  write stage: no duplicates, no lost links. 889 tests passed.
- **Effect on data.** None by itself (see the load above).
- **Known gaps.** Task 43: failed website fills are not retried, a long review
  outage loses candidates, closed places take two runs to settle.

### Harden load-prep before the first live load (task 41, [PR #22](https://github.com/dpatl/NYC-Cafe-Finder/pull/22))

- **What changed.** Safer SQL text for names with backslashes or broken
  characters, closed unmatched places skipped, bars linked only when they have a
  coffee role, bad records skipped and counted.
- **Why.** Follow-ups from the task 26 review, needed before writing live data.
- **How it was tested.** 32 tests; the review round-tripped 20 hostile values
  under both Postgres string settings and in live read-only selects. One round.
- **Effect on data.** None.

### Offline load-prep tool (task 26, [PR #21](https://github.com/dpatl/NYC-Cafe-Finder/pull/21))

- **What changed.** Turns place candidates plus existing cafes into a load plan
  (new cafe, link, or review) and into numbered, re-runnable SQL files.
- **Why.** Opportunity 13: one shared, tested path for every coverage load.
- **How it was tested.** 49 tests (decisions, escaping, batching, same output
  every time). Review confirmed hostile names are safe, re-planning after a
  load does nothing, and inspection names and phones are never overwritten.
  One round. A live rollback probe could not run (tool timeout; nothing
  written).
- **Effect on data.** None.

### Cafe matcher (task 25, [PR #14](https://github.com/dpatl/NYC-Cafe-Finder/pull/14))

- **What changed.** Decides whether a place is an existing cafe (accept), maybe
  one (review), or new, from name similarity, distance, phone and address.
- **Why.** Opportunity 13: avoid duplicates when two sources list one cafe.
- **How it was tested.** 47 tests. Took both attempts and three reviews. They
  caught different businesses auto-matching because one name contains the
  other (Joe & The Juice vs JOE COFFEE; Le Pain Quotidien vs LE CAFE COFFEE),
  including in shared buildings like 1 Penn Plaza. Final check on 307 real
  cafes plus 60 tricky variants: 0 wrong matches, 307 of 307 found themselves,
  7.5% sent to review.
- **Effect on data.** None by itself.
- **Known gaps.** Thresholds are hand-set; opportunity 15 would measure them.

### Overture normalizer and NYC filters (tasks 23 and 39, [PR #11](https://github.com/dpatl/NYC-Cafe-Finder/pull/11), [PR #16](https://github.com/dpatl/NYC-Cafe-Finder/pull/16))

- **What changed.** Converts Overture places into one candidate format, keeps
  only the five boroughs (by ZIP), and decides what counts as a cafe. Task 39
  kept Overture's category tree separate from its alternate categories and
  cleaned phone labels like "Fax".
- **Why.** Opportunity 13. Task 39 was a follow-up from the task 23 review.
- **How it was tested.** 62 tests (task 23) and 48 (task 39). The task 23
  review caught that bakery-cafes could never be linked; fixed in round two.
  Task 39 passed in one round.
- **Effect on data.** None.

### Migrations for the data tables (tasks 24 and 30, [PR #12](https://github.com/dpatl/NYC-Cafe-Finder/pull/12), [PR #15](https://github.com/dpatl/NYC-Cafe-Finder/pull/15))

- **What changed.** Committed the existing table definitions, added
  `cafe_sources` (which source lists which cafe), `cafe_match_reviews` (the
  review queue) and cafe website and hours columns (task 24). Task 30 added
  fields to `documents` and `cafe_mentions` for versioning and matching.
- **Why.** Opportunities 13 and 14: somewhere to record sources and matches.
- **How it was tested.** 107 and 44 tests; reviews checked the live schema
  matches the committed SQL exactly. One round each.
- **Effect on data.** 2,209 inspection source records created by task 24.
- **Known gaps.** Task 42: backfill a content fingerprint on the 14 old documents.

### Attribute vocabulary and mention validator (task 31, [PR #13](https://github.com/dpatl/NYC-Cafe-Finder/pull/13))

- **What changed.** A fixed list of cafe attributes (wifi, outlets, noise,
  open late and so on) and a checker that rejects any extracted claim whose
  quoted evidence is not really in the source text. Adds a Firecrawl credit
  budget to the config.
- **Why.** Opportunity 14: keep extracted claims honest and comparable.
- **How it was tested.** 111 tests. Four reviews over both attempts caught
  evidence matched on word fragments or negated words ("no wifi"), loose time
  formats and a crash on odd input. Final review fuzzed 340,000 inputs with 0
  crashes.
- **Effect on data.** None.

### Pipeline foundations (tasks 1 to 5, 12, 13, 17, 20, 21, 40; PRs #1 to #10, #17 to #20)

Factory install and tracing (#1, #2, #9); the Python project and its checks
(#3); Supabase settings, client and a healthcheck (#4, #5); the step runner
`python -m pipeline`, which always prints one JSON line and never prints the
key (#6, #8, #17); tooling fixes (#7, #18); CI checks on every pull request
(#10, one review round caught an ignored setting); the scheduled Actions job
(#19) with the secret limited to the one step that needs it (#20). All reviews
passed; no product data changed.

## 4. Up next

Approved tasks whose dependencies are done:

- **Task 43, Overture refresh converges after partial failure.** Makes a
  second run add nothing and lets failed fills and reviews heal. Tested by a
  failure injected at every write stage, then compared to a clean run.
- **Task 42, backfill content fingerprints on the 14 old documents.** Stops
  the first re-harvest from re-processing unchanged videos. Tested by checking
  every row's fingerprint and that no other column changed.
- **Task 29, OpenStreetMap as a second source.** Adds cafes and tags such as
  wifi, outdoor seating, hours and website (OSM is the likely first source of
  opening hours). Runs from Actions only. Tested offline with sample elements,
  rate-limit retries, and a second run that creates nothing.

Waiting on tasks 32 and 33: 34 (pilot harvest of 10 Reddit threads and 10
TikTok creators), 35 (re-process old TikTok data), 36 (quality spot-check),
37 (scale-up harvest), 38 (selective map reviews).

Not planned yet: the front end (opportunity 8) and the review queue
(opportunity 9) for the 4,868 pending matches.

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. Figures from `factory_run_facts`.

| Run (date) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| /factory-evaluate (11-28) | 1 min | 795,449 | $8.91 |
| /factory-plan 1 (11-28) | 5 min | 188,226 | $2.11 |
| /factory-run, tasks 1, 2, 12 (11-28) | 16 min | 923,375 | $5.17 |
| /factory-run, tasks 3, 13, 17 (11-28) | 17 min | 1,041,891 | $5.83 |
| /factory-plan 13 and 14 (11-29) | 14 min | 400,360 | $2.24 |
| /factory-run, continuous (11-29) | 132 min | 9,685,219 | $54.24 |
| **Total** | **3 h 5 min** | **13,034,520** | **$78.50** |

The long run covered 16 tasks and the live load; it accounts for 74% of the
tokens. Firecrawl: 5 credits used so far. Some spans (orchestrator checks and
merges) report no usage, so tokens are a floor.
