# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29 (about 14:00 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The screens have not changed since the previous report.** Three more pieces were built behind them:

- **A command that counts one-line summaries** (`npm --prefix web run summaries`).
- **The data for a mentions timeline**: who said what about a cafe, newest first.
- **The filter and search rules for that timeline.** No page shows either one yet.

**Not built:** the map-first redesign you asked for
([brief](../../docs/frontend_redesign_v2_brief.md)), the score, the timeline on screen, the longer
summary, "near me", "open now". **No real cafe has opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 58 | 55 |
| Tasks approved and waiting | 3 | 6 |
| Draft tasks | 80 | 77 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

| Data | Now |
| --- | --- |
| Cafes / eligible to show / with a map position / with a website | 4,648 / 4,500 / 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 |
| Creators / documents | 55 / 338 (creators were 20) |
| Mentions (current): linked to a cafe / not linked | 1,851: 1,016 / 835 |
| Mentions flagged for review / cafe match reviews pending | 1,328 / 4,868 |

**Most cafes have nothing confirmed about them.** ("Confirmed" means a mention matched to the cafe
with no review flag.)

- 358 eligible cafes have a confirmed mention (523 mentions). The other 4,142 (92%) have none.
- 257 of those 358 have exactly one. 30 have three or more. 8 have five or more.
- 253 cafes have a fact that a summary line can use (a database count made for task 364).
- 54 cafes have enough for the suggested 1-10 score (the proposal's count).

## 2. Needs the owner

No task is blocked. These are waiting on you.

### 1. Read the score proposal and answer (task 358)

No score code is built until you do. Open [web/docs/cafe-score.md](../../web/docs/cafe-score.md);
your questions are in section 8. In short: a cafe starts at 5, and known facts about laptops,
Wi-Fi, outlets, seating and noise move it up or down. Unknown facts change nothing.

| Question | Suggested |
| --- | --- |
| What does the number mean? | "How good a place to work" (we store nothing about coffee or food quality) |
| Which cafes get a number? | Option A: 54 cafes (B: 38, C: 42) |
| Weights | Laptops 1.5, Wi-Fi and outlets 1, seating and noise 0.75 |

Reply **"358: approve as written, floor A, means good place to work"**, or give your changes.

### 2. May the public cafe page show who said what? (tasks 370, 383)

Your earlier rule was "verdict only on the public side". Each of these reverses part of it. The
timeline data and search are now built and wait on this.

- **370:** quotes, sources and creators in a timeline. Reply **"370: yes to quotes"**.
- **383:** praise, complaints, counts of positive mentions and source links.
  Reply **"383: yes, in the summary section"**.

### 3. Build on today's pages, or wait for the redesign? (tasks 366, 370, 383)

Redesign ideas 126 (new list) and 127 (new cafe panel) replace these pages. Waiting avoids building
twice, but you see nothing new until then. Recommended: wait.
Reply **"366, 370, 383: wait"** or **"build on today's pages"**.

### 4. The redesign is accepted but not planned

Ideas 124 to 128 are accepted and keep your ranks 1 to 5. Idea 124 (mockups for you to pick from)
comes first. It is not planned yet because approved tasks 380 to 382 are still open. To plan it now,
reply **"/factory-plan nyc-cafe-web 124"**.

### 5. Two display choices

- **367:** what does a cafe without a score show in the list? Reply **"367: option 1"** (nothing,
  recommended) or **"367: option 2"** ("Not enough info yet").
- **366:** the row's summary and its food line can name the same item. Reply
  **"366: drop the repeat"** or **"366: keep both"**.

### 6. Keys for the live checks (tasks 361, 365, 384)

Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `web/.env.local`, then reply
**"approve 361 365 384"**. Task 365 could start at once; 361 and 384 wait for other tasks.

### 7. New small fixes to approve

- **395:** the timeline must never show or link a Reddit person's page. No stored row does today.
  It should land before task 370.
- **396:** typing "it's" in the timeline search should find "it’s".
- **394:** keep the database address out of error messages.
- **387, 388:** two summary line wording fixes.

Reply **"approve 394 395 396 387 388"**.

### 8. Other items

- **Safety gate not merged** ([PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207), still
  open). It runs lint, type check and tests on GitHub. Reply **"merge 207"**.
- **Ideas 44** (browser tests) and **62** ("Show on map") were checked again and stay in progress:
  their finish lines are not all met. Reply **"close 44 62"** or **"re-plan 44 62"**.
- **Cloudflare preview copies:** the builds for PRs #219 to #221 passed. The app has **no login**,
  and who can open the previews has not been checked. Reply **"check who can open the previews"**.
- **Your local `main`** had a commit (`76557d6`) that GitHub does not, reported earlier today and
  not re-checked (it is not on this run's computer). Reply **"push 76557d6"** or **"drop 76557d6"**.
  Draft 386 stops the test that trips on it: **"approve 386"**.
- **Model prices:** this run used `claude-opus-5-6` and `claude-sonnet-5-6`, which have no price in
  the config. Costs below use the 5-5 prices. Reply **"add 5-6 prices"**.
- **Pipeline project:** idea 134 (store the real Google Maps address for reviews) and idea 131
  (better "what to order" items) are proposed. Reply **"/factory-evaluate nyc-cafe-finder"**.

### 9. Older drafts

62 older drafts block nothing. Several polish pages the redesign will replace. To clear some,
reply **"reject 266 301 303 304 305 306 314 315 318 319 320 325 326"**.

| From idea | Older drafts | About |
| --- | --- | --- |
| 85 new look | 243, 266, 267, 268, 276, 277, 278, 323, 324 | Text size, tap size, photo credit, shared images |
| 86 search | 285 to 287, 292 to 306 | Words and places not understood, old result cards |
| 87 cafe page | 314 to 320, 325 to 327 | Old cafe page, photo and map display |
| 24 data viewer | 113, 114, 123 to 127, 140, 141, 151 to 154 | Test cleanup, clearer errors |
| 8, 37, 39, 43, 44, 62 | 159, 167, 168, 177 to 181, 197, 198, 203, 211 | Small fixes and guard tests |

Before the site goes public, decide **324** (stop linked photos showing) and **323** (their credit).
**Other drafts waiting on the answers above:** 359 and 360 (score code and ranked list), 371
(filter and search on screen), 385 (score with its reasons on the cafe page).

**Only you can do:** the first live run of the viewer. Fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY` in `web/.env.local`, set `CAFE_DATA_SOURCE=supabase`, run the viewer.

## 3. Recent changes

Three tasks merged since the previous report, newest first. None changed a screen or wrote to the
product data. All three finished with lint, type check and tests passing, and a basic page check
passing 12 of 12.

### 369: filter and search the timeline ([#221](https://github.com/dpatl/NYC-Cafe-Finder/pull/221))

- **What:** pick a source or account and search the quotes. Accents and capitals are ignored. The
  choices are kept in the web address, so a shared link works. Controls appear from 3 mentions.
- **Why:** you asked to filter and search who said what (idea 120).
- **Tested:** 131 new tests against a second, separate matching rule; 6,154 tests passed in all
  (7 skipped). The reviewer broke the code on purpose 9 ways; tests caught 8, and the ninth was
  harmless. One real cafe with 7 mentions gave the right results. Passed review first time.
- **Gaps:** curly apostrophes are not matched (396). The search box must cut at 200 characters (371).

### 368: mentions timeline data ([#220](https://github.com/dpatl/NYC-Cafe-Finder/pull/220))

- **What:** every confirmed mention of a cafe, newest first, with source, who said it, date, quote
  and link. Undated ones are grouped apart. Unconfirmed matches are left out, as you chose. The
  public data now also carries each document's account name and account link.
- **Why:** idea 120. It is the base for the visible timeline.
- **Tested:** checked against an independent count for every sample cafe; 6,023 passed
  (7 skipped). The reviewer confirmed 523 live mentions match the expected shape. It was not run
  on live rows. Passed review first time.
- **Gaps:** two forms of Reddit address could name a person; no stored row has them (395).

### 364: summary line count ([#219](https://github.com/dpatl/NYC-Cafe-Finder/pull/219))

- **What:** a command that prints how many cafes get a one-line summary, and which do not.
- **Why:** idea 119 asks for a line on at least 90% of cafes that have a fact.
- **Tested:** 5,863 passed (6 skipped). On the sample data, 12 of 12 cafes with a fact get a line.
  The command has **not** been run on live data (task 365).
- **Review:** 2 rounds. The first caught that the database address was printed when it was typed
  with a quote mark. Fixed, with a test.
- **History:** an earlier attempt was abandoned and its tests were lost, so it was rebuilt.
- **Gaps:** error messages still contain the address before it is masked (394).

Tasks 357, 362 and 363 were covered in the previous report: score proposal, summary line, result
row data ([#213](https://github.com/dpatl/NYC-Cafe-Finder/pull/213),
[#214](https://github.com/dpatl/NYC-Cafe-Finder/pull/214),
[#215](https://github.com/dpatl/NYC-Cafe-Finder/pull/215)).

**Also in this pass:** two stuck earlier runs were closed. Six ideas were scored: 124 to 128
accepted, 117 (different tab titles) rejected. No new draft could be approved automatically: each
needs your answer or your key, or depends on one that does.

## 4. Up next

**3 tasks are approved**, all for the longer cafe summary (idea 121). 380 can start now. None needs
a new answer from you.

| Task | Why it matters | How it will be tested |
| --- | --- | --- |
| 380 summary facts | Good and bad points for a cafe | At least 2 facts from 2 documents; every point names its mention |
| 381 summary sentences (after 380) | 1 to 3 plain sentences, built by rules | No "best" or "popular"; disagreements never stated as fact |
| 382 summary count (after 381) | Shows how many cafes get the longer summary | 5 of 5 on the sample cafes; two separate counts must match |

Accepted and not yet planned: 124 to 128 (redesign), 28, 88 (near me, open now), 89 (owner area),
93, 99, 100, 102, 112.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

**This pass** (12:22 to 13:54 UTC; this report not included):

| Step | Time to merge | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Scoring 6 ideas | about 5 min | 565,883 | $3.17 |
| 364 summary count | about 38 min | 518,987 | $2.58 |
| 368 timeline data | about 26 min | 386,305 | $1.87 |
| 369 timeline filter | about 21 min | 304,760 | $1.46 |
| **Total** | about 1.5 hours | 1,775,935 | **$9.08** |

**Earlier today** (UTC, as reported before):

| Run | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 06:15 score ideas 119 to 122 | about 6 min | 492,914 | $2.76 |
| 06:21 plan ideas 119 to 122 | about 16 min | 900,536 | $4.56 |
| 06:33 and 06:46 reports | about 18 min | 421,553 | $1.18 |
| 07:09 build 357, 362, 363 | about 50 min | 1,590,691 | $7.27 |

The abandoned attempt at 364 recorded no tokens.

**All recorded front end work:** 37,096,229 tokens, **$226.55**. The total is incomplete: the
coordinating steps record no tokens, and 35 of 392 other finished steps recorded none.
