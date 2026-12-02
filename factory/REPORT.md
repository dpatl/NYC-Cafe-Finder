# Factory report: NYC Cafe Finder

Dated 2026-12-02. Covers everything merged since the last report (PR #60):
4 tasks, PRs #61 to #64, ending with task 71. Task 67 (PR #58) was covered in
that report. Numbers were read live from Supabase at about 03:50 UTC.

## 1. Where the product stands

**There is still no user-facing app.** Nobody can search for a cafe yet. The
front end (opportunity 8) and the review screen (opportunity 9) are accepted
but not planned. Since the last report the factory applied four owner
decisions from 2026-12-02: names stay visible in social posts, restaurants
mostly do not count, any matching cafe handle can name a venue, and non-cafe
rows in the cafes list are flagged so the matcher skips them.

| What | Last report (11-29) | Now |
| --- | --- | --- |
| Cafes | 4,648 (0 with opening hours) | 4,648 (0 with opening hours) |
| - flagged "not a cafe" (kept, skipped by matching) | not measured | 65 |
| - flagged "generic name" (never auto-matched) | not measured | 68 |
| Documents (posts, threads, articles) | 168 | 168 |
| Active cafe mentions | 518 | 508 |
| - with at least one attribute | 353 | 350 |
| - venue-only (names a cafe, no claim) | 165 | 158 |
| - linked to a cafe (confirmed + suggested) | 254 | 253 |
| - confirmed match (no review needed) | 123 | 122 |
| - flagged for review | 395 | 386 |
| - from Reddit / blogs / reviews | not split | 292 / 153 / 3 |
| - from Instagram / TikTok | 8 / not split | 12 / 48 |
| Cafes with at least one confirmed mention | 101 | 100 |
| Cafes with any linked mention | 176 | 174 |
| Superseded mentions (kept, not deleted) | 50 | 69 |

A "mention" is one post saying something about one cafe, such as "wifi good",
with the exact quote kept as evidence. "Linked" counts suggestions that still
wait for a person. "Superseded" means a rule change retired the row; it is kept
for history. **Active mentions fell by 10 on purpose:** 20 were retired by the
new restaurant, outside-NYC and bar checks, and 10 were added or restored.

### Data quality status

- **Every load in this period checked its quotes:** 0 quotes missing from
  their post, 0 attribute words outside the vocabulary, 0 rows deleted, and
  each committed load updates 0 rows when re-run.
- **Matching gate unchanged:** task 65's suggestion precision stays 124/124
  with the new cafe flags applied. This is still in-sample; a held-out set
  (opportunity 15) is not planned.
- **Honest caveats:**
  - 386 mentions wait for a human review that has no screen yet.
  - Opening hours are still 0; the OpenStreetMap source has not run for real.
  - 4 of the 20 retired mentions were close calls; questions 1 and 2 below.
  - Chains such as Starbucks and Dunkin are not flagged (question 3).

### Owner decisions recorded on 2026-12-02

1. **Restaurants are not cafes** unless they have cafe-style drinks AND ample
   space where working or coworking is encouraged. Applied in task 69.
2. **Review text matters** for the qualitative information people care about
   (wifi, outlets, noise, space). Reviews are not scrubbed further for staff
   descriptions. This closes last report's question 3.
3. **Names and handles need not be hidden.** In your words: "i do not care
   about hiding peoples names". Tagged accounts, other handles and the
   creator's own display name now stay visible on Instagram and TikTok
   (task 68). Emails are still removed, and stored metadata still holds no
   person's name. This replaced last report's questions 1 and 4.
4. **Firecrawl usage noted: about 270 credits so far.** That is 249 credits
   logged in the run log plus up to 20 uncertain from one task 66 batch.
   Last report's question 5 is not pursued further.

## 2. Needs the owner

**No task is blocked.** Three questions are open.

1. **Do Queensboro (mention 661), Café Maud (120) and Citizens of Soho (582)
   count as cafes?** Each welcomes laptop work, but the text states nothing
   about space, so task 69 retired them. Reply "keep 661, 120, 582" (any
   subset) to restore them, or "retired is right".
2. **Can a reply that rebuts a comment cancel the comment's work claim?** This
   decides Burp Castle (644). Its own comment says "you'll see people coworking
   quietly"; the top reply disputes it. Task 71 kept it because the bar rule as
   written passes it. Reply "rebuttal cancels" to retire it (and make that a
   guide rule), or "keep" to leave it.
3. **Chains were not flagged, unlike the task 71 spec.** The spec said to flag
   Starbucks and Dunkin; the implementer kept chains (also Panera, Tim Hortons,
   Paris Baguette) as real cafes that the matcher can still use. Reply "keep
   chains" to accept this, or "flag chains" for a follow-up task.

Draft tasks waiting for approval (reply "approve" with the ids, or run
`/factory-approve`): 7, 8, 9, 10, 14, 15, 18, 19, 22 (small tooling and
message fixes) and 48 (TikTok transcripts from subtitle and text-to-speech
fields).

Proposed opportunities not yet evaluated (run `/factory-evaluate`): 11 secret
redaction, 12 run log and health trend, 15 labelled match set, 16 reject
generic names and fill coordinates, 17 held-out privacy test set, 18 keep raw
TikTok captions privately, 19 separate weak-evidence flag. Decision 3 may make
17 and 18 unnecessary.

## 3. Recent changes (newest first)

### Task 71, clean-ups: Chicago cafes, bars, public spaces, non-cafe flags ([PR #64](https://github.com/dpatl/NYC-Cafe-Finder/pull/64))

- **What changed.** Retired 5 Chicago cafes from a Williamsburg Reddit thread
  and 1 bar, added a public-space rule to the extraction guide, and added a
  flag to the cafes list so non-cafes and generic names are skipped.
- **Why.** Follow-ups from the task 69 and 70 reviews: a reply listing Chicago
  cafes was stored as NYC, bars needed a re-check, and the cafes list holds
  rows like ARITZIA, MASTERCARD and "Coffee Shop" that a hashtag could match.
- **How it was tested.** 9 bars re-checked one by one: 7 kept with their own
  quote (for example "I often see people on computers at Sharlenes"), Evil
  Twin retired, Burp Castle kept (question 2). Pier 57 and The Cloisters pass
  the new public-space rule. 2,795 tests. Review round 1 caught that Burp
  Castle passes the rule as written, and that 10 hotels, bars, a food court,
  an atrium and a museum cafe were flagged although the guide can admit them;
  both fixed. Round 2 confirmed the fixes live but caught a test that no
  longer required Burp Castle to be checked; the test was restored and the
  orchestrator verified it before merging.
- **Effect on data.** 6 mentions retired (514 to 508 active; linked 254 to
  253). 133 cafes rows flagged (65 not a cafe, 68 generic name); none deleted.
  New columns `match_exclude` and `match_exclude_reason` on cafes.
- **Known gaps.** Task 73 (in progress): a rematch so old suggestion lists
  drop flagged rows, and a re-check of borderline flags such as SPYSCAPE.
  Question 3 (chains).

### Task 70, any matching cafe handle names the venue ([PR #63](https://github.com/dpatl/NYC-Cafe-Finder/pull/63))

- **What changed.** A post that names its cafe only by a handle such as
  `@hungryllamacafe` or `@simpl_coffee` now produces a mention when the handle
  matches a cafe in the list, allowing a trailing "cafe", "coffee" or "nyc".
- **Why.** After task 68 handles are no longer hidden, and the old two-word
  rule blocked real venues (SIMPL, Hungry Llama, Ten Thousand).
- **How it was tested.** Tests accept the three examples and La Colombe and
  reject unrelated handles; 2,770 tests. All 603 handles and hashtags in the
  125 social posts were re-scanned. Two review rounds. Round 1 caught that the
  one-word rule accepted about 355 ordinary words, names and brands, and that
  "The West" would match `#west`. Now one-word cafes match only by `@handle`,
  and a leading "The" stays part of the name. Round 2 approved; all 10 handle-
  named rows still qualify.
- **Effect on data.** 3 Instagram mentions added (511 to 514 active;
  Instagram 9 to 12). La Colombe's row improved. Nothing retired.
- **Known gaps.** Generic hashtags such as `#coffeeshop` matching generic
  names; handled in task 71 by the generic-name flag.

### Task 69, restaurant rule ([PR #62](https://github.com/dpatl/NYC-Cafe-Finder/pull/62))

- **What changed.** The extraction guide now says a restaurant counts only
  with cafe-style drinks and ample space for work, with an example each side.
  Every active mention was re-checked against it.
- **Why.** Owner decision 1, which answers last report's question 2.
- **How it was tested.** A guide and data task, so no new tests; all checks
  passed (2,669 tests). 33 candidate mentions judged one by one, each with a
  reason in a committed manifest. Two review rounds. Round 1 agreed with every
  decision, including the three close calls, but caught guide sentences that
  contradicted each other and two inaccurate recorded reasons (Cafe Cluny,
  Citizens of Soho). It also found "daily provisions" was never checked. All
  fixed; round 2 approved.
- **Effect on data.** 14 mentions retired (525 to 511 active), among them
  Kiko, Norte, Jongro BBQ, Majorelle and Cafe Cluny. 2 kept: Blank Slate
  Coffee ("large communal tables" with people working) and K'Far ("an upgraded
  WeWork").
- **Known gaps.** Question 1 (three close calls).

### Task 68, names stay visible on Instagram and TikTok ([PR #61](https://github.com/dpatl/NYC-Cafe-Finder/pull/61))

- **What changed.** Tagged accounts, other handles and the creator's display
  name now stay as written in social posts. About 630 lines of name-hiding
  code were removed. Emails are still removed.
- **Why.** Owner decision 3. Hiding tags had cost real venue words ("salt
  bread", "BBQ") and the Salt Bread Ko mention (task 66).
- **How it was tested.** 35 new tests, and the older privacy tests flipped to
  the new decision; 2,669 tests. Reddit, blog and review output is byte-for-
  byte unchanged. 0 placeholders left in the 125 social posts. Two review
  rounds. Round 1 caught that the creator-name pass could cut into handles
  ("@[name].nyc"); fixed by keeping the creator's name visible too, which the
  reviewer approved once your decision was written into the task.
- **Effect on data.** 28 posts re-prepared; 7 mentions added or restored,
  including Salt Bread Ko (518 to 525 active; Instagram 8 to 9, TikTok 51 to
  57). 13 Firecrawl credits (cap 30). Only the 34 posts whose stored text
  showed hiding were re-fetched; the reviewer confirmed the rest could not
  change.
- **Known gaps.** None open; the follow-ups became tasks 69 and 70.

## 4. Up next

**Task 73 is in progress** (started 03:46). It is the only approved task.

- **Rematch after the flags, and re-check borderline flags.** Why: suggestions
  should never point at a flagged non-cafe, and a few flags may be wrong (for
  example SPYSCAPE, a museum with a coffee licence, like one unflagged in task
  71). Tested by: no active mention links or suggests a "not a cafe" row;
  rows confirmed by a person or from a review page untouched; each borderline
  and possibly-missed row decided with a written reason (delis, lounges,
  generic names such as "Office Hours"); a test that every "not a cafe" reason
  comes from an allowed list.

After that, nothing runs until you approve drafts or answer the questions.
Not yet planned: the first real OpenStreetMap run (fills opening hours), the
front end (opportunity 8) and the review screen (opportunity 9), which would
clear the 386 flagged mentions.

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_runs`.

| Run (date) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Earlier runs (first report) | 3 h 5 min | 13,034,520 | $78.50 |
| /factory-report 1 (11-29) | 8 min | 150,543 | $0.84 |
| /factory-run, continuous, part 1 (11-29, 03:25 to 16:19) | 12 h 54 min | 18,311,206 | $102.44 |
| Same run, part 2 (12-02, 01:25 to 03:46, tasks 68 to 71) | 2 h 20 min | 2,333,855 | $12.35 |
| **Total** | **18 h 27 min** | **33,830,124** | **$194.14** |

Part 1 includes the last report (161,355 tokens, $0.90). Part 2 is logged
under the same trace as part 1. By task (wall time, cost): 68 59 min $5.03;
71 36 min $2.85; 70 31 min $2.76; 69 14 min $1.71.

Firecrawl credits: 13 in this period (task 68), 249 in the continuous run in
all, plus up to 20 uncertain (decision 4). 78 of the run's 229 spans report no
tokens, so the figures are a floor.
