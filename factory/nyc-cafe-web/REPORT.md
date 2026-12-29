# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29 (fifth report of the day, about 08:00 UTC). Numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The screens have not changed since the previous report.** Three pieces were built behind them:

- **A proposal for a 1-10 score** ([read it](../../web/docs/cafe-score.md)). It waits for your answer.
- **A one-line summary of a cafe**, made by fixed rules from confirmed facts.
- **The data for one result row**: area, Wi-Fi, outlets, noise, food, summary, mention count, photo.

**Not built:** the map-first redesign you asked for
([brief](../../docs/frontend_redesign_v2_brief.md)), the score itself, the mentions timeline, the
longer summary, "near me", "open now". **No real cafe has opening hours or a photo.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 55 | 52 |
| Tasks approved and waiting | 6 | 9 |
| Draft tasks | 77 | 74 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`; unchanged since the previous report):

| Data | Now |
| --- | --- |
| Cafes / eligible to show / with a map position / with a website | 4,648 / 4,500 / 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 |
| Creators / documents | 20 / 338 |
| Mentions (current): linked to a cafe / not linked | 1,851: 1,016 / 835 |
| Mentions flagged for review / cafe match reviews pending | 1,328 / 4,868 |

**Most cafes have nothing confirmed about them.** ("Confirmed" means a mention matched to the cafe
with no review flag.)

- 358 eligible cafes have a confirmed mention (523 mentions). The other 4,142 (92%) have none.
- 257 of those 358 have exactly one. 30 have three or more.
- 253 cafes would get a summary line (the reviewer's run on live data).
- 54 cafes have enough for the suggested 1-10 score.

## 2. Needs the owner

No task is blocked. These are waiting on you.

### 1. Read the score proposal and answer (task 358)

No score code is built until you do. Open [web/docs/cafe-score.md](../../web/docs/cafe-score.md);
your questions are in section 8.

**In short:** a cafe starts at 5. Known facts about laptops, Wi-Fi, outlets, seating and noise move
it up or down. A fact from only one document counts less. Unknown facts change nothing.

| Question | Suggested | Worth knowing |
| --- | --- | --- |
| What does the number mean? | "How good a place to work" | We store nothing about how good the coffee or food is |
| Which cafes get a number? | Option A: 54 cafes (B: 38, C: 42) | In 16 of the 54, one document supplies every fact |
| Weights | Laptops 1.5, Wi-Fi and outlets 1, seating and noise 0.75 | Noise is known for only 8 of the 54 |
| Two documents from one website | Proposal counts them as two | You can ask for one |
| Little-known cafes | Stay near the middle | 47 of the 54 score 6, 7 or 8 |

Reply **"358: approve as written, floor A, means good place to work"**, or give your changes.

### 2. May the public cafe page show who said what? (tasks 370, 383)

Your earlier rule was "verdict only on the public side". Each of these reverses part of it.

- **370:** quotes, sources and creators in a timeline. Reply **"370: yes to quotes"**.
- **383:** praise, complaints, counts of positive mentions and source links.
  Reply **"383: yes, in the summary section"**.

### 3. Build on today's pages, or wait for the redesign? (tasks 366, 370, 383)

Redesign steps 126 (new list) and 127 (new cafe panel) replace these pages. Neither is scored yet.
Waiting avoids building twice, but you see nothing new until then. Recommended: wait.
Reply **"366, 370, 383: wait"** or **"build on today's pages"**.

### 4. Two display choices

- **367:** what does a cafe without a score show in the list? Reply **"367: option 1"** (nothing,
  recommended) or **"367: option 2"** ("Not enough info yet").
- **366:** the row's summary and its food line can name the same item. Reply
  **"366: drop the repeat"** or **"366: keep both"**.

### 5. Keys for the live checks (tasks 361, 365, 384)

Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `web/.env.local`, then reply
**"approve 361 365 384"**.

### 6. Your local `main` has a commit that GitHub does not

It is `76557d6` ("cf", 2 lines in `web/cloudflare.config.ts`). Your local `main` is also behind
GitHub. Because of this one test fails on every branch on this computer. Reply **"push 76557d6"**
(as a pull request) or **"drop 76557d6"**. Draft task 386 also stops the test tripping on it:
**"approve 386"**.

### 7. A safety gate is still waiting to be merged ([PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207))

It makes lint, type check and tests run on GitHub for front end changes. Both code checks on it
pass. Reply **"merge 207"**.

### 8. Cloudflare is building preview copies of the app

The preview builds for PRs #214 and #215 passed; the one for #213 failed. A second Cloudflare check,
for the pipeline, fails on #207. The app has **no login**. What the preview copies show, and who can
open them, was not checked. Reply **"check who can open the Cloudflare previews"**, or disconnect
the builds in Cloudflare.

### 9. Redesign, old ideas and old drafts

- **Redesign ideas 124 to 128** are proposed and not scored. Reply
  **"/factory-evaluate nyc-cafe-web"**. A run started at 06:00 UTC still shows as open, and its log
  holds only the start.
- **Ideas 123 and 131** (more data; better "what to order" items) belong to the pipeline. Reply
  **"/factory-evaluate nyc-cafe-finder"**.
- **Ideas 44** (browser tests) and **62** ("Show on map") are still marked in progress. Each has
  only one draft task left (211 and 203). Their finish conditions were not re-checked today.
  Reply **"close 44 62"** or **"re-check 44 62"**.
- **Summary line fixes:** drafts 387 and 388. Reply **"approve 387 388"**.
- **62 older drafts** block nothing. Several polish pages the redesign will replace. To clear some,
  reply **"reject 266 301 303 304 305 306 314 315 318 319 320 325 326"**.

| From idea | Older drafts | About |
| --- | --- | --- |
| 85 new look | 243, 266, 267, 268, 276, 277, 278, 323, 324 | Text size, tap size, photo credit, shared images |
| 86 search | 285 to 287, 292 to 306 | Words and places not understood, old result cards |
| 87 cafe page | 314 to 320, 325 to 327 | Old cafe page, photo and map display |
| 24 data viewer | 113, 114, 123 to 127, 140, 141, 151 to 154 | Test cleanup, clearer errors |
| 8, 37, 39, 43, 44, 62 | 159, 167, 168, 177 to 181, 197, 198, 203, 211 | Small fixes and guard tests |

Before the site goes public, decide **324** (stop linked photos showing) and **323** (their credit).

**Other drafts from today's plans:** 359 and 360 (score code and a ranked list, after 358), 371
(filter and search on screen, after 370), 385 (score with its reasons on the cafe page).

**Only you can do:** the first live run of the viewer. Fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY` in `web/.env.local`, set `CAFE_DATA_SOURCE=supabase`, run
`npm --prefix web run viewer`.

## 3. Recent changes

You approved nine tasks. Three are now built. Each **passed review on the first round**. None
changed a screen or wrote to the product data.

In all three, lint and type check passed and a basic page check passed 12 of 12. One older test
failed each time, for the reason in item 6 above.

### 363: data for a result row ([#215](https://github.com/dpatl/NYC-Cafe-Finder/pull/215))

- **What:** for each cafe, its name, area, confirmed facts, summary line, mention count and photo.
- **Why:** so you can judge a cafe from the list (idea 119). The count shows **confirmed mentions
  only**, as you chose.
- **Tested:** 164 new tests; 5,803 tests passed in all. The reviewer ran 17 live cafes; every count
  matched a separate database count. Cafes with only unconfirmed mentions showed nothing.
  Disagreeing sources read "Reports vary on ...". No address or quote can leak through it.
- **Gaps:** the food line can repeat the summary's item (item 4 above) and often names a generic
  item (387).

### 362: one-line summary ([#214](https://github.com/dpatl/NYC-Cafe-Finder/pull/214))

- **What:** one line of up to 70 characters. No confirmed fact means no line.
- **Why:** idea 119. The longer summary (idea 121) is built on the same facts.
- **Tested:** 192 tests (182 written first, 10 on exact wording); 5,639 passed in all. The reviewer
  ran it on 365 live cafes: 253 got a line, 112 none, and none was false or one-sided.
- **Gaps:** about 22 lines say things like "try the coffee", and an item can read "the a ..." (387).
  A laptop time limit can be worded while sources disagree (388). Some stored "what to order" items
  are not useful (pipeline idea 131).

### 357: score proposal ([#213](https://github.com/dpatl/NYC-Cafe-Finder/pull/213))

- **What:** the written rule, trial scores for all 54 cafes and 10 worked examples.
- **Why:** you asked for a proposal before any score is built (idea 122).
- **Tested:** 82 checks on the document; 5,449 passed in all. The reviewer recounted all 54 scores,
  the three cafe counts and the examples from the database. All matched. Three wording points fixed.
- **Gaps:** your answer (358). The score ignores how positive reviews are: 461 of 523 confirmed
  mentions are positive and none is negative, so it cannot tell cafes apart.

### Earlier today (old look)

| Task | What changed |
| --- | --- |
| 337 [#205](https://github.com/dpatl/NYC-Cafe-Finder/pull/205) | The whole result card opens the cafe; neighborhood shown |
| 336 [#204](https://github.com/dpatl/NYC-Cafe-Finder/pull/204) | No owner labels on visitor pages; plain error message |
| 335 [#203](https://github.com/dpatl/NYC-Cafe-Finder/pull/203) | Results beside a map; one tap to the map on phones |

## 4. Up next

**6 tasks are approved.** 364, 368 and 380 can start now. The rest follow. None needs a new answer
from you.

| Task | Why it matters | How it will be tested |
| --- | --- | --- |
| 364 summary coverage command | Shows how many cafes get a line, and which do not | Counts match a separate count; fails under 90%; no key printed |
| 368 mentions timeline data | Shows who said what | Every confirmed mention once, newest first; undated ones kept apart; unconfirmed left out |
| 380 summary facts | Good and bad points for a cafe | At least 2 facts from 2 documents; every point names its mention |
| 369 filter and search (after 368) | Narrow the timeline | Each filter matches an independent check; accents and case ignored |
| 381 summary sentences (after 380) | 1 to 3 plain sentences, built by rules | No "best" or "popular"; disagreements never stated as fact |
| 382 summary count (after 364, 381) | Shows how many cafes get the longer summary | 5 of 5 on the sample cafes; two separate counts must match |

Accepted and not yet planned: 28, 88 (near me, open now), 89 (owner area), 93, 99, 100, 102, 112.
Proposed and not scored: 117, 124 to 128.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

**This run so far** (07:09 to 07:59 UTC, about 50 minutes; this report not included):

| Task | Time to merge | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 357 score proposal | about 15 min | 583,437 | $2.47 |
| 362 summary line | about 19 min | 517,376 | $2.47 |
| 363 result row data | about 15 min | 489,878 | $2.33 |
| **Total** | | 1,590,691 | **$7.27** |

**Earlier today** (UTC):

| Run | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 06:15 score ideas 119 to 122 | about 6 min | 492,914 | $2.76 |
| 06:21 plan ideas 119 to 122 | about 16 min | 900,536 | $4.56 |
| 06:33 report and 12 idea reports | about 9 min | 245,858 | $0.69 |
| 06:46 second report pass | about 9 min | 175,695 | $0.49 |

**All recorded front end work:** 35,153,392 tokens, **$217.00**. The total is incomplete: the
coordinating steps record no tokens, and 51 of 406 other finished steps recorded none.
