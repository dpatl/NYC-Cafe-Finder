# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29 (about 21:00 UTC). Task, cafe and mention numbers were read live from Supabase.

## Waiting on you (most important first)

### 1. Pick a look for the new app (task 403)

**Open the [mockups page](../../web/design/v2-mockups/README.md). Which one: A, B or C?**
One letter is enough, and a mix is fine ("A with the green of B").

| Letter | Name | Accent | In short |
| --- | --- | --- | --- |
| **A** (recommended) | Quiet list | blue | compact rows, no cafe pictures, complete without them |
| B | Floating cards | green | rounded panels over the map, small pictures where there are any |
| C | Big map | raspberry | the map gets the most room, pins carry cafe names |

The planner recommends A: it is the quietest and looks finished without photos, which is how
nearly every cafe is today.

**Second question (can wait):** should the public side also show the 1-10 score, the one-line
summary and the mentions, as in the extra pictures? Yes, no, or only some. The redesign brief
says to show only the short facts; your later requests ask for more. Recommended: yes. Your
answer also settles the main question behind drafts 366, 367, 370 and 383. Each of those still
needs its own yes (section 2).

The redesign stops here until you answer: nothing else in it gets planned.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The app's screens have not changed.** This run made pictures of the new design, not the design
itself. Every cafe in the pictures is made up, and the photos are drawings.

**Not built:** the map-first redesign ([brief](../../docs/frontend_redesign_v2_brief.md)), the
score, the timeline and longer summary on screen, "near me", "open now". **No real cafe has
opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 63 | 61 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks | 82 | 81 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`; unchanged since the previous report):

| Data | Now |
| --- | --- |
| Cafes / eligible to show / with a map position / with a website | 4,648 / 4,500 / 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 |
| Creators / documents | 55 / 338 |
| Mentions (current): linked to a cafe / not linked | 1,851: 1,016 / 835 |
| Mentions flagged for review / cafe match reviews pending | 1,328 / 4,868 |

**Keep this in mind when judging the pictures.** Only 358 of the eligible cafes have a confirmed
mention ("confirmed" means matched to the cafe with no review flag). Only 120 cafes have a
confirmed Wi-Fi, outlets or noise fact. Real screens will have far fewer icons than the mockups.

## 2. Other things that need you

No task is blocked. These were listed before and are still unanswered.

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (questions in section 8). No score code is built until you do. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Keys for live checks (tasks 361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **Ideas 44** (browser tests) and **62** ("Show on map") are in progress with no task that can
  be built. Reply **"close 44 62"** or say what to do.
- **Public cafe page (tasks 370, 383):** may it show quotes, sources and creators (370), and
  praise, complaints and counts (383)? Reply **"370: yes to quotes"** or **"383: yes, in the
  summary section"**. Question 2 above covers the same ground.
- **Today's pages or the redesign? (tasks 366, 370, 383).** Recommended: wait for the redesign,
  to avoid building twice. Reply **"366, 370, 383: wait"** or **"build on today's pages"**.
- **Display choices.** **367:** a cafe without a score shows nothing (**"367: option 1"**,
  recommended) or "Not enough info yet" (**"367: option 2"**). **366:** **"drop the repeat"** or
  **"keep both"** when the summary and food line name the same item.
- **Small fixes to approve:** 395 (never show or link a Reddit person's page), 396 (search and
  curly apostrophes), 394 (keep the database address out of errors), 387, 388 (summary wording),
  397 (name the cafe in one summary mismatch). Reply **"approve 394 395 396 387 388 397"**.
- **New ideas from the mockup checks (136 to 141)** need scoring: reply
  **"/factory-evaluate nyc-cafe-web"**. They cover rows with no facts (136), "Open now" with no
  hours (137), linked row and pin (138), one-line summary apart from the score (139), search
  staying visible on desktop (140) and crowded map labels (141).
- **Older items:** [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) (run the checks
  on GitHub) is still open: **"merge 207"**. The app has **no login** and nobody has checked who
  can open the Cloudflare preview copies: **"check who can open the previews"**. A commit on your
  own computer (`76557d6`) was never pushed (not re-checked): **"push 76557d6"** or
  **"drop 76557d6"**; **"approve 386"** stops the test that trips on it. Some runs use 5.6
  models, which have no price in the config: **"add 5-6 prices"**.

## 3. Recent changes

Two tasks merged since the previous report, both for idea 124 (mockups for you to pick from).
Neither changed the app's screens or any product data. The only change to app code is one line
that keeps mockup styling out of the app.

### 402: options B and C, and the question to you ([#233](https://github.com/dpatl/NYC-Cafe-Finder/pull/233))

- **What:** two more looks, 40 pictures in all, and a page that asks you for one letter.
- **Why:** you called today's look "horrible"; steps 2 to 5 of the redesign wait on your pick.
- **Tested:** automated checks that all three looks hold the same cafes and facts, have different
  accents, readable contrast and the right 40 pictures. A real browser showed no sideways scroll,
  failed loading or cut-off text on the six new screens, and redrawing gave identical pictures.
  7,111 tests passed (8 skipped); the 12-page basic check passed.
- **Review:** the code review passed first time. The usability check sent it back once: on a
  phone, the three side-by-side pictures stacked with no labels. Fixed, then passed.
- **Gaps** (wait for your pick): B's dark phone panel needs a clearer edge; C's cafe names on the
  map need a rule for crowded areas; the "quiet" icon can read as "sound off".

### 401: shared base, option A and the extras screens ([#232](https://github.com/dpatl/NYC-Cafe-Finder/pull/232))

- **What:** the quiet list look (16 pictures), including how a score, summary and mention
  timeline would look.
- **Why:** first of the three options.
- **Tested:** automated checks of screens, sample cafes, contrast in light and dark and picture
  sizes; a real browser at phone and desktop width. 6,921 tests passed (8 skipped).
- **Review:** one round of changes, because three map labels were partly cut off. Fixed, then the
  review and usability check passed.
- **Gaps:** on a very narrow (320 px) phone the "Near me" chip is cut and the map credit overlaps
  a label. To fix when the real page is built (idea 126).

Before planning, the factory also refreshed its map of the code and set the front end's three
checks in its config ([#229](https://github.com/dpatl/NYC-Cafe-Finder/pull/229)).

## 4. Up next

**No task is approved, so nothing will be built until you reply.**

| Order | Step | Why it matters | How it will be tested |
| --- | --- | --- | --- |
| 1 | 403: record your pick (needs your letter) | Unlocks the redesign | The mockups page and design doc name your choice and colors; only those and one test file change |
| 2 | Plan idea 125: design system v2 | Turns your pick into the app's colors and parts, light and dark | Set when planned |

Accepted and not yet planned: 125 to 128 (redesign), 28, 88 (near me, open now), 89 (owner
area), 93, 99, 100, 102, 112. Ideas 119 to 122 (score, summary, timeline) stay in progress: you
cannot see them on a page yet.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| Work (UTC, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Plan idea 124 and refresh the code map (18:56 to 19:05) | about 10 min | 266,315 | $1.12 |
| 401 shared base and option A | about 48 min | 865,065 | $4.38 |
| 402 options B and C | about 1 hour | 943,026 | $4.51 |
| **Build run total (19:06 to 20:54)** | about 1 hour 50 min | 1,808,091 | **$8.89** |

**Idea 124 so far:** 2,156,282 tokens, $10.47 of its $20 cap; 3 of its 6 task slots used.

**All recorded front end work:** 40,775,090 tokens, **$243.42**. The total is incomplete: the
coordinating steps record no tokens, and 35 of 419 other finished steps recorded none.
