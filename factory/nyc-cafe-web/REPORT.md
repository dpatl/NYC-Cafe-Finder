# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29 (third report of the day, about 06:35 UTC). Numbers were read live from Supabase.
Some factory work was still running, so idea states may have moved since.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The look you have now is going to be replaced.** On 2026-12-29 you called it "horrible" and set a
new direction: a map-first app, "Apple Maps clean"
([brief](../../docs/frontend_redesign_v2_brief.md)). **None of it is built yet**, and you approve
static mockups (pictures) before any page is rebuilt.

Since the previous report:

- **No front end task was merged.** The app behaves as it did.
- Your new requests became ideas 119 to 122 (glance rows, mentions timeline, summary, 1-10 score).
  All four are now planned, as 21 draft tasks. None is approved.
- Work polishing the old look was set aside, including nearby suggestions and one-tap need buttons.

**Not built:** the map-first home, one-tap need buttons, "near me", "open now", the score, the
summary line, the mentions timeline. **No real cafe has opening hours or a photo.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 52 | 52 |
| Tasks approved and waiting | 0 | 3 |
| Draft tasks | 83 | 70 |
| Tasks blocked | 0 | 2 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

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
- 92 cafes have any confirmed Wi-Fi report, 61 outlets, 19 noise.
- About 54 cafes have enough for the suggested 1-10 score.

## 2. Needs the owner

### 1. The redesign has not started (ideas 124 to 128)

Mockups, design system, map-first home, cafe sheet and owner pages are **proposed and not yet
scored**. A run started at 06:00 UTC was left to do that and was still open. If it has stopped,
reply **"/factory-evaluate nyc-cafe-web"**.

### 2. Approve the data work that does not depend on the new look

Reply **"approve 357 362 363 364 368 369"** (the score proposal, the summary line and the mentions
timeline logic). Nothing on screen changes from these.

### 3. New draft tasks and their questions (21 drafts)

| Task | What it is | Reply that unblocks it |
| --- | --- | --- |
| 357 | Written score proposal for you to read | "approve 357" |
| 358 | Your yes to the score rule, floor and meaning (after 357) | "358: approve as written" or your changes |
| 359, 360 | Score code and a command that lists scores (after 358) | "approve 359 360" |
| 361 | Score run on live data | "approve 361", and put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `web/.env.local` |
| 362 | One-line cafe summary built by rule | "approve 362" |
| 363 | What a result row says, as data. Counts confirmed mentions only by default | "approve 363" or "363: count all linked" |
| 364, 365 | Summary coverage command and live check | "approve 364 365" (365 needs the same two keys) |
| 366 | New result row. Build now, or wait for the new list (idea 126)? | "366: wait" (recommended) or "366: build on today's cards" |
| 367 | Score on the row. What shows when there is no score? | "367: option 1" (show nothing, recommended) or "367: option 2" |
| 368 | Mentions list as data. Leaves out unconfirmed matches by default | "approve 368" or "368: show them, labelled" |
| 369 | Filter and search for that list | "approve 369" |
| 370 | (a) May the public page show quotes and creators? (b) Build now or wait for idea 127? | "370: yes to quotes, wait for 127" (recommended) |
| 371 | Filter and search controls on screen (after 370) | "approve 371" |
| 380, 381 | Longer cafe summary: facts and rule-built sentences. Default: 2 facts from 2 sources needed | "approve 380 381" |
| 382, 384 | Its coverage command and live check | "approve 382 384" (384 needs the same two keys) |
| 383 | May the public page show praise, complaints, counts and source links? | "383: yes, in the summary section" (recommended) |
| 385 | Score with what raised and lowered it | "approve 385" |

Questions 370 (a) and 383 each reverse part of your earlier "verdict only on the public side" rule.

### 4. A safety gate is waiting to be merged ([PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207))

It makes lint, type check and tests run on front end changes. Today the factory merges them with no
automatic check. Both code checks on the PR pass. Reply **"merge 207"**.

### 5. Cloudflare builds are failing

PRs show "Workers Builds" checks from Cloudflare that fail (both on #207; one on #199 and #205).
The reason has not been checked. The app has **no login**, so a working deployment would also expose
your owner pages. Reply **"disconnect Cloudflare builds"** (you do that in Cloudflare) or
**"look into the Cloudflare build"**.

### 6. Two old ideas: close or re-plan?

- **44, browser tests:** there is no browser test suite and no task left to build one.
  Reply **"close 44"** or **"re-plan 44"**.
- **62, "Show on map":** the links work; opening one cafe can still leave its pin hidden in a group
  of dots. Reply **"close 62"** or **"re-plan 62"**.

### 7. Older drafts (62 more)

None blocks anything. Several polish pages the redesign will replace. This is a judgment, not a
check: reply **"reject 266 301 303 304 305 306 314 315 318 319 320 325 326"** to clear them.

| From idea | Drafts | About |
| --- | --- | --- |
| 85 new look | 243, 266, 267, 268, 276, 277, 278, 323, 324 | Text size, tap size, photo credit, shared images on a public site |
| 86 search | 285 to 287, 292 to 306 | Words and places not understood, old result cards |
| 87 cafe page | 314 to 320, 325 to 327 | Old cafe page, photo and map display |
| 24 data viewer | 113, 114, 123 to 127, 140, 141, 151 to 154 | Test cleanup, clearer errors |
| 8, 37, 39, 43, 44, 62 | 159, 167, 168, 177 to 181, 197, 198, 203, 211 | Small fixes and guard tests |

Before the site goes public, decide **324** (stop linked photos showing) and **323** (their credit).

### 8. Small items

- **Two model prices are missing** from `factory/nyc-cafe-web/config.json`: `claude-opus-5-6` and
  `claude-sonnet-5-6`. Reply **"add the 5-6 prices: <input>/<output> per million tokens"** for
  each, or **"use the 5-5 prices"**.
- **First live run of the viewer** (only you can). Copy `web/.env.example` to `web/.env.local`,
  fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run
  `npm --prefix web run viewer`.

## 3. Recent changes

**Nothing was merged for the front end since the previous report.** The last three tasks, all on
2026-12-29 and all on the old look:

| Task | What changed | How it was checked | Left open |
| --- | --- | --- | --- |
| 337 [#205](https://github.com/dpatl/NYC-Cafe-Finder/pull/205) | The whole result card opens the cafe; neighborhood shown; unknowns in one line | 5,368 tests; 54 of 54 taps opened the right cafe; review passed | Follow-ups set aside |
| 336 [#204](https://github.com/dpatl/NYC-Cafe-Finder/pull/204) | Visitor pages have no owner labels; plain error message | 5,324 tests; browser check with broken data; review passed | Follow-ups set aside |
| 335 [#203](https://github.com/dpatl/NYC-Cafe-Finder/pull/203) | Results beside a map; one tap to the map on phones | 5,191 tests; browser check; review passed | Follow-ups set aside |

None of them changed product data. All were checked on sample data.

**Decisions and documents since then** (no app behavior changed):

- The redesign brief replaces the warm "Morning paper" look and the search-first home.
- Set aside as overtaken: ideas 104, 106, 109, 111, 114, 115, 118 and their open tasks.
- The factory's map of the code was refreshed
  ([#209](https://github.com/dpatl/NYC-Cafe-Finder/pull/209)).
- New: a short written report on each idea, shown in your control room.

## 4. Up next

**No task is approved, so the factory has nothing to build.** These are the first ones once you
approve them (items 2 and 3):

| Draft | Why it matters | How it will be tested |
| --- | --- | --- |
| 357 score proposal | Your answer is the slow step for the score | 10 real examples whose parts add up; at least 4 different scores; unknown adds nothing |
| 362 summary line | Judge a cafe without opening it | No line without a confirmed fact; at most 70 characters; disagreements never stated as fact |
| 368 mentions list | Shows who said what | Every confirmed mention once, newest first; undated ones kept apart; no invented dates |
| 363, 364, 369 | Row data, coverage command, filter logic | Built on the two above |

Accepted and not yet planned: 88 near me and open now, 89 owner area, 99, 100,
102, 112 (walk the journeys), 93, 28. Proposed and not scored: 117, 124 to 128.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

**The total is incomplete.** 166 of 492 work steps recorded no token use.

| Run (UTC) | Time | Tokens recorded | Cost (list price) |
| --- | --- | --- | --- |
| Everything up to 12-28 | about 24 h | 30,805,099 | $197.15 |
| 12-28 report | about 7 min | 108,265 | $0.30 |
| 12-29 00:22 score, map the code, plan 106, tests for 329 | about 14 min | 548,446 | $2.76 |
| 12-29 01:38 score and plan 111 and 112 | about 98 min | 180,320 (planning missing) | $1.01 |
| 12-29 01:46 build 332, 333, 334 and report | about 89 min | not reported | unknown |
| 12-29 04:22 score 114, 115, 116 | about 3 min | 105,568 (one of three) | not priced |
| 12-29 04:25 build 335, 336, 337 and report | about 84 min | not recorded | unknown |
| 12-29 06:01 record your requests | about 3 min | no subagents | $0 |
| 12-29 06:15 score 119 to 122 | about 6 min | 492,914 | $2.76 |
| 12-29 06:21 map the code, plan 119 to 122 (121 cost not yet recorded) | over 12 min | 709,761 | $3.49 |
| **Total recorded** | | 32,950,373 | **$207.48** |

This report's own step is still open, so it is not counted.
