# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29 (about 17:50 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The screens have not changed since the previous report.** The longer cafe summary was built
behind them, and no page shows it yet:

- **The facts:** which cafes have enough evidence, their good and bad points, and how many mentions
  are positive.
- **The sentences:** one to three per cafe, written by fixed rules with no AI model.
- **A printout:** `npm --prefix web run summaries` now lists every longer summary.

**Not built:** the map-first redesign you asked for
([brief](../../docs/frontend_redesign_v2_brief.md)), the score, the timeline and summary on screen,
"near me", "open now". **No real cafe has opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 61 | 58 |
| Tasks approved and waiting | 0 | 3 |
| Draft tasks | 81 | 80 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

| Data | Now |
| --- | --- |
| Cafes / eligible to show / with a map position / with a website | 4,648 / 4,500 / 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 |
| Creators / documents | 55 / 338 |
| Mentions (current): linked to a cafe / not linked | 1,851: 1,016 / 835 |
| Mentions flagged for review / cafe match reviews pending | 1,328 / 4,868 |

**Most cafes have nothing confirmed about them.** ("Confirmed" means a mention matched to the cafe
with no review flag.)

- 358 eligible cafes have a confirmed mention (523 mentions). The other 4,142 (92%) have none.
- 257 of those 358 have exactly one. 30 have three or more. 8 have five or more.
- **About 75 cafes can have a longer summary** (2 facts from 2 sources); 30 of them have a bad
  point. The reviewers counted 76 the same day; a count run for this report gave 75. The
  difference is not explained.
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
timeline and summary data are now built and wait on this.

- **370:** quotes, sources and creators in a timeline. Reply **"370: yes to quotes"**.
- **383:** praise, complaints, counts of positive mentions and source links.
  Reply **"383: yes, in the summary section"**.

### 3. Build on today's pages, or wait for the redesign? (tasks 366, 370, 383)

Redesign ideas 126 (new list) and 127 (new cafe panel) replace these pages. Waiting avoids building
twice, but you see nothing new until then. Recommended: wait.
Reply **"366, 370, 383: wait"** or **"build on today's pages"**.

### 4. The redesign is accepted but not planned

Ideas 124 to 128 are accepted and keep your ranks 1 to 5. Idea 124 (mockups for you to pick from)
comes first. No approved task is in its way now. To plan it, reply
**"/factory-plan nyc-cafe-web 124"**.

### 5. Two display choices

- **367:** what does a cafe without a score show in the list? Reply **"367: option 1"** (nothing,
  recommended) or **"367: option 2"** ("Not enough info yet").
- **366:** the row's summary and its food line can name the same item. Reply
  **"366: drop the repeat"** or **"366: keep both"**.

### 6. Keys for the live checks (tasks 361, 365, 384)

Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `web/.env.local`, then reply
**"approve 361 365 384"**. Tasks 365 and 384 could start at once; 361 waits for the score.
384 is where you judge whether the rule-built summaries read well enough.

### 7. New small fixes to approve

- **395:** the timeline must never show or link a Reddit person's page. No stored row does today.
  It should land before task 370.
- **396:** typing "it's" in the timeline search should find "it’s".
- **394:** keep the database address out of error messages.
- **387, 388:** two summary line wording fixes.
- **397 (new):** the summaries command should name a cafe whose bad point does not match its
  stored facts. No live cafe is like this today.

Reply **"approve 394 395 396 387 388 397"**.

### 8. Other items

- **Safety gate not merged** ([PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207), still
  open). It runs lint, type check and tests on GitHub. Reply **"merge 207"**.
- **Ideas 44** (browser tests) and **62** ("Show on map") stay in progress: their finish lines are
  not all met. Reply **"close 44 62"** or **"re-plan 44 62"**.
- **Cloudflare preview copies:** the app has **no login**, and who can open the previews has not
  been checked. Reply **"check who can open the previews"**.
- **Your local `main`** had a commit (`76557d6`) that GitHub does not, reported earlier and not
  re-checked (it is not on this run's computer). Reply **"push 76557d6"** or **"drop 76557d6"**.
  Draft 386 stops the test that trips on it: **"approve 386"**.
- **Model prices:** this run's commit messages name 5.6 models, its log records the 5-5 ones, and
  only 5-5 has a price in the config. Reply **"add 5-6 prices"**.
- **Pipeline project:** idea 134 (store the real Google Maps address for reviews) and idea 131
  (better "what to order" items) were proposed at the previous report. Reply
  **"/factory-evaluate nyc-cafe-finder"**.

## 3. Recent changes

Three tasks merged since the previous report, newest first, all for the longer cafe summary (idea
121: you asked for a summary of what a cafe is and how much people like it). None changed a screen
or wrote to the product data. Each passed review in one round, with lint and type check passing
and a basic page check passing 12 of 12.

### 382: summary printout ([#225](https://github.com/dpatl/NYC-Cafe-Finder/pull/225))

- **What:** the summaries command also prints how many cafes are above the evidence floor, how many
  got a summary, and every summary in full. It fails if the numbers do not match.
- **Why:** idea 121 asks for one command that shows the two numbers match.
- **Tested:** 50 new tests, including two errors that cancel each other out and a key hidden inside
  a cafe name; 6,709 tests passed (7 skipped). On the sample data: 5 of 5. The reviewer ran the
  same logic on live rows: 76 of 76, 30 with a bad point, matching a separate database count.
- **Review:** passed first time, with one wording fix in the instructions file.
- **Gaps:** the command itself has **not** been run on live data (task 384). One kind of mismatch
  fails the command without naming the cafe (397).

### 381: summary sentences ([#224](https://github.com/dpatl/NYC-Cafe-Finder/pull/224))

- **What:** one to three plain sentences for each cafe above the floor. Disagreements read
  "Reports vary on ...". Example from the sample data: "An aesthetic coffee shop. Reports vary on
  outlets."
- **Why:** you chose rule-built sentences for now and will judge the real ones later.
- **Tested:** 235 new tests that read sentences back into facts; 6,659 passed (7 skipped). The
  reviewer read every live sentence: nothing untrue, and no stored complaint was lost.
- **Review:** passed first time, with a note added to the instructions file.
- **Gaps** (all for task 384): 11 live cafes leave out known Wi-Fi, outlets or seats; the suggested
  item is the shortest one ("try the Coffee"); "good for studying" could sit beside "No laptops".

### 380: summary facts ([#223](https://github.com/dpatl/NYC-Cafe-Finder/pull/223))

- **What:** the evidence floor (your answer: 2 facts from 2 sources), good and bad points from
  stored values, counts such as "4 of 5 mentions are positive", and known facts for other cafes.
- **Why:** it is the base for the sentences and for the section at the top of the cafe page.
- **Tested:** 265 new tests; 6,419 passed (7 skipped). The reviewer ran it on all 1,915 live
  mentions: no complaint lost and none invented.
- **Review:** passed first time.
- **Gaps:** an item name containing "%" would show as written. No live item has one.

Tasks 364, 368 and 369 were covered in the previous report: summary line count, timeline data,
timeline filter ([#219](https://github.com/dpatl/NYC-Cafe-Finder/pull/219),
[#220](https://github.com/dpatl/NYC-Cafe-Finder/pull/220),
[#221](https://github.com/dpatl/NYC-Cafe-Finder/pull/221)).

## 4. Up next

**No task is approved, so nothing will be built until you reply to section 2.** Idea 121 stays
open: you cannot see any of it until the cafe page shows it (383) and the live check runs (384).

| Ready once you approve | Why it matters | How it will be tested |
| --- | --- | --- |
| 384 live summary check (needs keys) | First real test of the wording | Numbers match a separate count; all read; 10 shown to you |
| 365 live summary line check (needs keys) | Same, for the one-line version | On live data |
| 395 Reddit person pages | Privacy, before the timeline shows | Never shown or linked |

Accepted and not yet planned: 124 to 128 (redesign), 28, 88 (near me, open now), 89 (owner area),
93, 99, 100, 102, 112.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

**This run** (16:22 to 17:42 UTC; this report not included):

| Task | Time to merge | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 380 summary facts | about 22 min | 398,656 | $1.91 |
| 381 summary sentences | about 32 min | 522,378 | $2.35 |
| 382 summary printout | about 25 min | 410,157 | $1.84 |
| **Total** | about 1 hour 20 min | 1,331,191 | **$6.09** |

**Idea 121 so far:** 1,639,405 tokens, $7.82 of its $25 cap.

**Earlier today** (UTC):

| Run | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 06:15 score ideas 119 to 122 | about 6 min | 492,914 | $2.76 |
| 06:21 plan ideas 119 to 122 | about 16 min | 900,536 | $4.56 |
| 06:33 and 06:46 reports | about 18 min | 421,553 | $1.18 |
| 07:09 build 357, 362, 363 | about 50 min | 1,590,691 | $7.27 |
| 12:22 score 6 ideas, build 364, 368, 369, report | about 1 hour 40 min | 1,923,752 | $9.50 |

**All recorded front end work:** 38,575,237 tokens, **$233.06**. The total is incomplete: the
coordinating steps record no tokens, and 35 of 404 other finished steps recorded none.
