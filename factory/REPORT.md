# Factory report: NYC Cafe Finder

Dated 2026-11-29 (fourth report of the day). Covers everything merged since the
third report (PR #52): 7 tasks, PRs #53 to #59, ending with task 66.
Numbers were read live from Supabase at about 16:20 UTC.

## 1. Where the product stands

**There is still no user-facing app.** Nobody can search for a cafe yet. The
front end (opportunity 8) and the review screen (opportunity 9) are accepted
but not planned. Since the last report the factory finished the scale-up
harvest, added the first Google reviews, re-matched every stored mention, and
tightened privacy scrubbing for Instagram and TikTok.

| What | After task 62 | Now |
| --- | --- | --- |
| Cafes | 4,648 (0 with opening hours) | 4,648 (0 with opening hours) |
| Documents (posts, threads, articles) | 118 | 168 |
| - TikTok | 108 | 108 |
| - Reddit threads | 10 | 30 |
| - Instagram posts | 0 | 17 |
| - Blog articles | 0 | 10 (8 sites) |
| - Google review pages | 0 | 3 (125 reviews) |
| Active cafe mentions | 151 | 518 |
| - with at least one attribute | 82 | 353 |
| - venue-only (names a cafe, no claim) | 69 | 165 |
| - linked to a cafe (confirmed + suggested) | 53 | 254 |
| - confirmed match (no review needed) | 23 | 123 |
| - flagged for review | 128 | 395 |
| - from Instagram | 0 | 8 |
| - from Google review pages | 0 | 3 |
| Cafes with at least one confirmed mention | not measured | 101 |
| Cafes with any linked mention | 43 | 176 |
| Superseded mentions (kept, not deleted) | 48 | 50 |

A "mention" is one post saying something about one cafe, such as "wifi good",
with the exact quote kept as evidence. **"Linked" counts suggestions too:** a
suggested cafe still waits for a person to confirm it. Confirmed matches are
the 123 rows with no review flag. "Superseded" means a newer extraction
replaced the row; the old row is kept for history.

### Data quality status

- **Task 37 harvest gate (independent reviewer sample):** attributes 26/26,
  confirmed matches 22/22. The implementer's own count was 38/40 attributes.
  Venue-only rows quote their own line 65/66; non-cafe policy 14/14.
- **Task 65 suggestion precision: 124/124** on a 230-entry labelled set
  (baseline 104/107). **This is in-sample:** the rules were built on the same
  set. With the true cafe removed, wrong suggestions rose from 113 to 125 in a
  probe. A held-out set is still needed.
- **Honest caveats:**
  - 395 mentions wait for a human review that has no screen yet.
  - Samples are small (22 to 40 cases per check).
  - Opening hours are still 0; the OpenStreetMap source has not run for real.
  - Task 66 scrubbed some venue words as if they were people (section 3).

## 2. Needs the owner

**No task is blocked.** Five questions are open. One line each, with what each
answer would do.

1. **Approve task 68, the 📍 venue exception?** Reply "approve 68". It keeps a
   TikTok tag whole only when its words appear on the post's 📍 location line,
   which restores venue words in docs 54, 83, 84 and 89 and the lost Salt Bread
   Ko mention. Reply "drop 68" to keep scrubbing all unknown tags as people.
2. **Do restaurants and steakhouses count as non-cafes?** "Restaurants: skip
   unless presented for coffee or work" treats them like bars and supersedes
   such pins. "Restaurants: keep" leaves them as cafe pins.
3. **Scrub Google reviews that describe staff without naming them** (for
   example appearance or shift times)? "Yes" adds a scrubbing rule and
   re-prepares the 3 review pages. "No" keeps them; names are already removed.
4. **Scrub stopword first names in tagged TikTok names** (June, May, April,
   King)? "Yes" scrubs them, and also hides that word in ordinary text of a
   post with such a tag. "No" keeps today's behaviour, where they survive.
5. **Check one Firecrawl batch.** A TikTok batch in task 66 returned an
   uncertain result three times; up to 20 extra credits may have been billed.
   Request id `1839b833-583e-4a4b-bcb7-ed170fdfafb8` on the Firecrawl dashboard.

**Decisions I made under your delegation in this period** (say "change N" to
reverse one):

1. **Unkept TikTok tags are people (task 66).** A tag that is neither a known
   cafe nor a business account is scrubbed by name parts. This is the rule
   that cost venue words; question 1 is the proposed fix.
2. **A matched account keeps only what matched (task 64, rule a).** If a
   handle matches a cafe, only the handle is kept; if the display name
   matches, only the name is kept. The rest is still scrubbed.
3. **ZIP codes starting with 0 are outside NYC (task 62).** They are New
   Jersey or Connecticut; no NYC ZIP starts with 0.
4. **Six same-name twin cafes are exempt in matching (tasks 44 and 65).** They
   cannot be told apart by name and neighbourhood; the test caps them at 6.
5. **One list of protected rematch rules (task 38).** Rows confirmed by a
   person or taken from a cafe's own review page are never re-matched.

Draft tasks waiting for approval (reply "approve" with the ids, or run
`/factory-approve`): 68 (above), 7, 8, 9, 10, 14, 15, 18, 19, 22 (small
tooling and message fixes) and 48 (TikTok transcripts from subtitle and
text-to-speech fields).

Proposed opportunities not yet evaluated (run `/factory-evaluate`): 11 secret
redaction, 12 run log and health trend, 15 labelled match set, 16 reject
generic names and fill coordinates, 17 held-out privacy test set, 18 keep raw
TikTok captions privately, 19 separate weak-evidence flag.

## 3. Recent changes (newest first)

### Task 66, TikTok tagged names scrubbed by parts ([PR #59](https://github.com/dpatl/NYC-Cafe-Finder/pull/59))

- **What changed.** A tagged TikTok account that is not a known cafe is now
  treated as a person: every word of its display name is scrubbed in the
  caption, transcript and photo text.
- **Why.** Task 64's review found a tagged person's display name could survive
  in a transcript.
- **How it was tested.** Tests for scrubbing by parts, kept venue tags and the
  creator's own handle; 2,626 in the suite. All 108 TikTok bodies re-checked:
  no unkept tag's name remains. Two review rounds. Round 1 caught short first
  names (such as "Per") slipping through, and the creator's own handle being
  corrupted. Round 2 approved.
- **Effect on data.** 10 TikTok bodies changed. **The conservative rule cost
  real data:** all 18 unkept tags that changed a body were venues or topics,
  not people. Food words became "[name]" ("salt bread", "BBQ"), and mention
  100 (Salt Bread Ko) was lost. Mention 95 (Altbau) was dropped under the
  bakery rule. Both were superseded, not deleted. 12 Firecrawl credits, up to
  32 in the worst case (question 5).
- **Known gaps.** Task 68 (question 1). Name forms not yet scrubbed:
  possessives without an apostrophe, joined forms, stopword first names
  (question 4); no task ids yet.

### Task 67, a kept cafe handle may name the venue ([PR #58](https://github.com/dpatl/NYC-Cafe-Finder/pull/58))

- **What changed.** An Instagram line that names its cafe only as
  `@partnerscoffee` or `#hashtag` can now produce a mention, if that handle
  spells a cafe name of two or more words in the cafes list.
- **Why.** Task 64: six Instagram posts named their venue only by handle.
- **How it was tested.** Tests accept the right handle and reject unrelated
  handles, person hashtags, one-word cafes and URLs; 2,584 in the suite.
  0 quote or vocabulary violations. Two rounds. Round 1 caught that the
  cafes-list check was missing, so a person hashtag would have been accepted.
  The reviewer re-checked all 165 venue-only lines: only the 5 intended rows
  changed.
- **Effect on data.** Instagram mentions 2 to 8 (6 rows added). Culture
  Espresso is confirmed; the others wait for review.

### Task 65, better match suggestions ([PR #57](https://github.com/dpatl/NYC-Cafe-Finder/pull/57))

- **What changed.** Suggestions now prefer a cafe on the street the post
  names, need a matching distinctive word for weak name scores, and can offer
  "ANEW CAFE & GOODS" for "anew cafe". No confirmed-match rule changed.
- **Why.** Task 63's review: 4 of 19 changed suggestions got worse.
- **How it was tested.** All 4 rows fixed. Precision 124/124 on a 230-entry
  labelled set, in-sample (section 1). 2,730 synthetic mentions: 0 confirmed
  matches changed. 2,521 tests. Two rounds; round 1 caught long names losing
  their correct suggestion.
- **Effect on data.** 27 rows re-matched; linked rows 235 to 252, confirmed
  stayed 122. Task 38's review rows were protected.
- **Known gaps.** A held-out labelled set (opportunity 15, not planned).

### Task 38, Google reviews for proven laptop spots ([PR #56](https://github.com/dpatl/NYC-Cafe-Finder/pull/56))

- **What changed.** Reviews were fetched for cafes that two or more separate
  posts confirm as laptop friendly. 4 cafes qualified; Amano Cafe was skipped
  because Maps lists it as permanently closed.
- **Why.** Reviews confirm or contradict wifi, outlets, noise and time limits
  where it pays off, within a 300-credit cap.
- **How it was tested.** 0 cafes outside the rule, 0 reviewer names stored,
  a second run changed nothing. 2,290 tests. Two rounds. Round 1 caught that
  a later re-match would have unlinked these rows (now protected, decision 5),
  and test names that looked modelled on real staff (replaced).
- **Effect on data.** 3 review pages (125 reviews), 3 mentions with 18
  attributes. 70 credits.
- **Known gaps.** Question 3; Amano Cafe not yet marked closed (no task id).

### Task 64, keep cafe handles in social scrubbing ([PR #55](https://github.com/dpatl/NYC-Cafe-Finder/pull/55))

- **What changed.** Tagged cafe accounts (for example Caffe Paradiso, Partners)
  now survive Instagram and TikTok scrubbing; people are still scrubbed.
- **Why.** Task 37: 16 of 17 Instagram reels gave no mention because cafe
  handles were scrubbed as people.
- **How it was tested.** 2,473 tests. 39 unkept tagged accounts checked against
  the new bodies: 0 people found. Three rounds. Round 1 found five ways a
  person's name could leak (for example a matched handle keeping the whole
  account); fixed. Rounds 2 and 3 approved.
- **Effect on data.** 8 of 17 Instagram bodies changed; 1 mention added. 4
  credits.
- **Known gaps.** Tasks 66 and 67 (done); invisible-character cleanup for
  Reddit, blog and review text (no task id).

### Task 63, re-match stored mentions ([PR #54](https://github.com/dpatl/NYC-Cafe-Finder/pull/54))

- **What changed.** Every active mention was re-matched under task 44's
  stricter rules, against the whole cafes table.
- **Why.** Stored rows were matched with the old matcher.
- **How it was tested.** An independent recompute found 0 differences; no rows
  deleted. 2,281 tests. Two rounds; round 1 caught that 51 change events lacked
  old values (recovered and logged).
- **Effect on data.** 85 rows changed. Confirmed 116 to 119, linked 216 to
  232. No confirmed match moved cafe.
- **Known gaps.** 4 worse suggestions, fixed in task 65.

### Task 37, scale-up harvest ([PR #53](https://github.com/dpatl/NYC-Cafe-Finder/pull/53))

- **What changed.** Harvested 20 Reddit threads, 17 Instagram posts and 10 blog
  articles, and fixed the blog and social-link scrubbers.
- **Why.** Opportunity 14, broader coverage after the pilot's Go.
- **How it was tested.** **The first hand-back wrongly claimed every target was
  met.** Reddit had grown by 11, not the required 20. The reviewer sent it
  back, and it finished at +20. Also: 0 duplicates, 0 author names, a second
  run changed nothing, 2,267 tests. Three rounds: the shortfall and blog cuts
  that could truncate whole articles; a TikTok link that could identify a
  poster; then approved.
- **Effect on data.** Documents 118 to 165; mentions 151 to 510. No cafes
  created, none deleted. 95 credits.
- **Known gaps.** Some cafes missed by the name filter; two blogs name business
  owners (not in any mention). No task ids.

## 4. Up next

**No task is approved, so nothing runs until you reply.** The most useful next
step is question 1:

- **Task 68, the 📍 venue exception** (draft). Why: it recovers venue words and
  the Salt Bread Ko mention that task 66 lost. Tested by: a pin-named venue is
  kept; "📍 Jane Roe's studio", "📍 Soho w/ Jane Roe", reply headers and
  one-word tags are still scrubbed; docs 54, 83, 84 and 89 re-prepared with
  0 person leaks.

Not yet planned: the first real OSM run (manual Actions run, fills opening
hours), the front end (opportunity 8) and the review screen (opportunity 9),
which would clear the 395 flagged mentions.

## 5. Cost and effort

Hypothetical list-price API cost, not a bill: the factory runs on a
subscription, prompt-cache discounts are ignored (so it reads high), and the
orchestrator's own tokens are not captured. From `factory_runs`.

| Run (date) | Wall time | Subagent tokens | Hypothetical cost |
| --- | --- | --- | --- |
| Earlier runs (first report) | 3 h 5 min | 13,034,520 | $78.50 |
| /factory-report 1 (11-29) | 8 min | 150,543 | $0.84 |
| /factory-run, continuous (11-29, 03:25 to 16:13, still open) | 12 h 48 min | 18,149,851 | $101.06 |
| **Total** | **16 h 1 min** | **31,334,914** | **$180.41** |

Since the last report the continuous run grew by 4,789,763 tokens and $26.24.
By task (wall time, cost): 37 2 h 22 min $5.77; 64 1 h 48 min $4.07; 66 59 min
$3.79; 65 1 h 32 min $3.26; 67 45 min $3.18; 63 33 min $2.69; 38 1 h 23 min
$2.61. Tasks overlapped, so times do not add up.

Firecrawl credits in the continuous run: 236 (task 37 95, task 38 70, task 66
12, task 64 4, earlier 55), plus up to 20 uncertain (question 5). Every task
stayed under its cap. 68 of the run's 204 spans report no tokens, and 3 more
report tokens without a cost, so the figures are a floor.
