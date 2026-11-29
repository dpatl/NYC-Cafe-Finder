# Factory report: NYC Cafe Finder

Dated 2026-11-29 (second report of the day). Covers everything merged since the
first report (PR #27): 18 tasks, PRs #23, #25 and #28 to #43, ending with task 53.
Numbers were read live from Supabase at 09:30 UTC.

## 1. Where the product stands

**There is still no user-facing app.** Nobody can search for a cafe yet. The
front end (opportunity 8) is accepted but not planned. What changed since the
first report is the qualitative side: the factory now collects Reddit threads
and TikTok posts, pulls out what they say about each cafe, and has measured
that this is accurate enough to scale up (task 53 said **Go**).

| What | Count |
| --- | --- |
| Cafes | 4,648 (unchanged; 2,921 with a website, 0 with opening hours) |
| Documents (posts and threads) | 118: 108 TikTok, 10 Reddit (was 14, all TikTok); 0 unprocessed |
| Active cafe mentions | 149 (94 from Reddit, 55 from TikTok) |
| - with at least one attribute | 77 (53 Reddit, 24 TikTok) |
| - venue-only (names a cafe, no claim yet) | 72 (41 Reddit, 31 TikTok) |
| - linked to a cafe | 50 (21 auto-matched, 29 suggested and waiting for review) |
| - flagged for review | 128 |
| Cafes with at least one active mention | 40 (was 7) |
| Superseded mentions (kept, not deleted) | 34: the 23 legacy rows plus 11 replaced in task 53 |
| Possible cafe duplicates waiting for review | 4,868 (unchanged) |

A "mention" is one post saying something about one cafe, such as "wifi good",
with the exact quote kept as evidence. "Superseded" means a newer extraction
replaced it; the old row is kept for history.

Measured quality (task 53, sample of 60 attributes and every linked mention):
attributes 59/60 = 98.3% correct (an independent reviewer put it at 55 to 59 of
60), automatic cafe links 21/21 = 100%, suggested links 27/29 = 93.1%, and
recall (share of real claims captured) 50/65 = 76.9%. The gate was 90% and 95%.

## 2. Needs the owner

**No task is blocked.** Tasks 32 and 33, blocked in the first report, were
continued on your "go for it" and merged (PRs #23, #25).

Draft tasks waiting for approval (reply "approve" with the ids, or run
`/factory-approve`):

- 7 Decide whether `pipeline` is an installed package
- 8 Add version bounds to dev tools
- 9 Exclude `.claude/` from ruff
- 10 Loosen config cost/tags guard tests
- 14 Healthcheck reports which key role is in use
- 15 Assert RuntimeError in the missing-count test
- 18 Clearer CLI and step-summary messages
- 19 Discover pipeline steps automatically
- 22 Validate StepResult fields at runtime
- 48 TikTok transcripts from subtitle and text-to-speech fields (new since the last report)

Proposed opportunities not yet evaluated (run `/factory-evaluate`, or say which
to drop):

- 11 Shared secret redaction for all pipeline output
- 12 Pipeline run log and health trend
- 15 Labelled match set and measured matcher thresholds
- 16 Reject generic cafe names ("Coffee") at extraction; fill missing coordinates (new)
- 17 Held-out test set for the privacy scrubber (new; task 45 took 7 review rounds)
- 18 Keep raw TikTok captions privately so scrubbing can be re-checked (new)
- 19 Separate "weak evidence" from "match doubt" in the review flag (new; bare
  TikTok pin lines would otherwise fill the review queue)

## 3. Recent changes (newest first)

### The No-go to Go story (tasks 36, 52, 51, 55, 57, 53)

The pilot (task 34) and the legacy re-run (task 35) loaded the first real data.
**Task 36** ([PR #35](https://github.com/dpatl/NYC-Cafe-Finder/pull/35)) then
hand-checked a random sample and said **No-go**: attributes 45/60 = 75.0%
correct (Reddit 29/30, TikTok only 16/30), below the 90% gate. Auto-links were
19/19. The cause: TikTok headline hooks ("cafes in nyc where you can work") were
stored as a claim about every cafe in the post. One review round corrected two
judgements; the No-go stood. No rows were changed. Four fixes followed:

- **Task 52, vocabulary v2 and extraction guide** ([PR #38](https://github.com/dpatl/NYC-Cafe-Finder/pull/38)).
  New values (outlets "some", wifi "weekdays only", booths), old files still
  valid, and `docs/extraction_guide.md` telling the extracting agent how to treat
  hooks, hedged claims, whole-list claims and street hints. 93 tests. One review
  round caught guide wording that contradicted the whole-list rule.
- **Task 51, validator rules** ([PR #39](https://github.com/dpatl/NYC-Cafe-Finder/pull/39)).
  A quote shared by several cafes is rejected unless it names the cafe or is a
  true list claim ("all of these"); a quote must sit nearest its own cafe's name.
  36 tests. Review re-ran it on the live pilot: it rejected all 30 sampled hooks.
  Accepted trade-off: one Reddit list claim (2 attributes) is also rejected.
- **Task 55, venue-only mentions** ([PR #40](https://github.com/dpatl/NYC-Cafe-Finder/pull/40)).
  A cafe named in a post but with nothing quotable is kept with no attributes,
  so dropping a hook does not lose the cafe. 27 tests; one review round.
- **Task 57, harden venue-only rows** ([PR #42](https://github.com/dpatl/NYC-Cafe-Finder/pull/42)).
  The venue line must name the cafe as written (so "my kettle broke" is not
  Kettle Coffee); weak or negated lines go to review. 24 tests. Two rounds: the
  first rule dropped real lines such as "Partners coffee".

**Task 53, re-extract and re-measure** ([PR #43](https://github.com/dpatl/NYC-Cafe-Finder/pull/43))
re-extracted 11 documents (7 TikTok list posts, 4 Reddit threads) under the
guide: 106 valid mentions, 72 of them venue-only, 0 invalid. It superseded the 11
replaced rows (none deleted) and re-ran task 36's method on a new sample:
**Go**, as in section 1. An independent reviewer agreed. Caveats from the
review: most of the gain came from removing hooks, the 72 venue-only rows are
not measured, and the sample is small. Re-measure after the first scaled run.

### Privacy and document safety (tasks 32, 45, 47, 49, 50, 56)

- **Task 32, document converters** ([PR #23](https://github.com/dpatl/NYC-Cafe-Finder/pull/23)).
  Turns Reddit, TikTok, Instagram, blog and review pages into `documents` rows
  with usernames and personal names scrubbed. Third attempt; three more privacy
  rounds (profile links, one-word names like "Will", names with emoji), then
  approved with a golden privacy test set. 1,073 tests in the suite.
- **Task 45, username variants and hashed review ids** ([PR #32](https://github.com/dpatl/NYC-Cafe-Finder/pull/32)).
  Catches more ways people are tagged ("@ name", accounts named without @) and
  hashes Google review ids. Seven review rounds: each attempt to guess "person
  or cafe" from a tagged name either leaked a person or erased a cafe name. Final
  rule: people are always scrubbed; known cafe names are protected only with the
  cafe list. Probes show nothing scrubbed before is now kept. Led to opportunity 17.
- **Task 49, TikTok tag positions** ([PR #37](https://github.com/dpatl/NYC-Cafe-Finder/pull/37))
  and **task 56** ([PR #41](https://github.com/dpatl/NYC-Cafe-Finder/pull/41)).
  TikTok gives tag positions in an unusual unit, so names were cut in the wrong
  place. Both readings are now tried, misaligned tags found by nearby text.
  Task 56 took three rounds (over-scrubbing cafe words; surnames ending in emoji
  leaking). Live: docs 84 and 111 cleaned, docs 36, 39, 77, 83 re-rendered with
  no leftovers; one held-back post loaded. 8 Firecrawl credits. Follow-up: task 58.
- **Task 47, Reddit replies** ([PR #34](https://github.com/dpatl/NYC-Cafe-Finder/pull/34)).
  Keeps nested comment replies. Two rounds caught that an empty fetch would have
  wiped a stored thread; empty fetches are now refused.
- **Task 50, never downgrade a document** ([PR #36](https://github.com/dpatl/NYC-Cafe-Finder/pull/36)).
  A re-fetch with less text (no transcript, fewer comments) no longer overwrites
  the stored copy. 15 tests; review ran a 20-case truth table. One round.
  Follow-up: task 54 (allow deliberate downgrades).

### Pilot data loads (tasks 34, 35, 42)

- **Task 34, pilot harvest** ([PR #30](https://github.com/dpatl/NYC-Cafe-Finder/pull/30)).
  Why: opportunity 14, first real qualitative data. Loaded 10 Reddit threads
  and 87 TikTok posts from the 10 tracked creators: 73 mentions, 34% linked to a
  cafe. 13 posts held back (7 for username leaks). 27 credits. Live checks: 0
  unprocessed documents, 0 unscrubbed handles. Review found one account named
  without "@" in doc 18; fixed before merge.
- **Task 35, legacy re-process** ([PR #33](https://github.com/dpatl/NYC-Cafe-Finder/pull/33)).
  Re-fetched and re-extracted the 14 original TikTok documents (25 new
  mentions), superseded the 23 legacy mentions with their old cafe links kept as
  suggestions, and reloaded 6 held-back and 12 venue-tag posts. 20 credits. Documents 117,
  mentions 119 after it. One round.
- **Task 42, content fingerprints** ([PR #28](https://github.com/dpatl/NYC-Cafe-Finder/pull/28)).
  Filled the fingerprint on the 14 old documents so unchanged posts are not
  re-processed; other columns verified unchanged. 19 tests. One round.

### Matching and coverage (tasks 33, 43, 46)

- **Task 33, mention load-prep** ([PR #25](https://github.com/dpatl/NYC-Cafe-Finder/pull/25)).
  Matches what a post says to the right cafe by name and neighbourhood. Third
  attempt; three more rounds caught a same-address cafe in another borough,
  generic names like "Coffee" auto-matching, and unknown-borough branches.
  Approved at 0 wrong auto-matches on 13,000 real-name probes. Follow-up: task 44.
- **Task 43, Overture refresh converges** ([PR #29](https://github.com/dpatl/NYC-Cafe-Finder/pull/29)).
  A second run after any partial failure now adds nothing and heals failed
  fills. 33 tests with a failure injected at every write stage. Two rounds: the
  first caught closed places matched to the wrong cafe, so run 2 added rows.
- **Task 46, refresh stats** ([PR #31](https://github.com/dpatl/NYC-Cafe-Finder/pull/31)).
  Counts twin reviews and relinks in the step's output. 4 tests; one round.

None of these three changed product rows.

## 4. Up next

In progress now: **task 58** (keep the right TikTok tag reading so one surname
case is scrubbed) and **task 59** (re-extract docs 4-14, 19 and 57 under the
guide, with a new extractor version so v2 rows can be told apart; adds a policy
for hotels, libraries and bars).

Approved, dependencies done:

- **Task 37, scale-up harvest.** Unblocked by the Go. 30 more Reddit threads,
  the creators' Instagram reels and blog listicles, cap 300 credits. Tested by:
  Reddit +20, Instagram +10, blogs +10 documents, no duplicates, 0 vocabulary or
  evidence violations, 0 author names, a second run changes nothing.
- **Task 44, matching regression in CI.** Removes each cafe in turn and checks
  a mention of it never auto-matches a sibling branch. Tested by 0 wrong
  auto-matches in the sweep (or each one listed and approved by you).
- **Task 54, deliberate document downgrades.** Lets a listed url be replaced
  with less text (deleted comments, wrong transcript). Tested by a unit test and
  the guard truth table run on a real Postgres in CI.
- **Task 29, OpenStreetMap source.** Likely first source of opening hours (0
  today). Runs from Actions. Tested offline: fixtures, rate-limit retry, a
  second run creates nothing.

Then **task 38** (Google reviews for cafes with 2+ laptop-friendly mentions,
cap 25 cafes) after task 37. Still not planned: the front end (opportunity 8)
and the review queue (opportunity 9) for 128 mentions and 4,868 matches.

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_run_facts`.

| Run (date) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Earlier runs (first report) | 3 h 5 min | 13,034,520 | $78.50 |
| /factory-report 1 (11-29) | 8 min | 150,543 | $0.84 |
| /factory-run, continuous (11-29, still open) | 6 h 7 min so far | 9,874,499 | $55.30 |
| **Total** | **9 h 20 min** | **23,059,562** | **$134.64** |

The open run by task (largest first): task 45 $6.83 (24 spans), 32 $4.56,
33 $4.20, 34 $4.09, 56 $3.75, 43 $3.49, 53 $3.25, 51 $3.23; the other ten
tasks $1.86 to $2.98 each. Firecrawl credits in this run: 55 of 300 (task 34:
27, 35: 20, 49: 5, 56: 3). 52 of its 133 spans report no usage (orchestrator
checks and merges), so tokens are a floor.
