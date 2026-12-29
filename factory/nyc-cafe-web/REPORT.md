# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-29 (about 22:50 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The app's screens have not changed.** You picked the new look,
[option B "Floating cards"](../../web/design/v2-mockups/README.md) with its green accent, and
the pick is now written down. The app still wears the old look until idea 125 is built.

**Not built:** the map-first redesign ([brief](../../docs/frontend_redesign_v2_brief.md)), the
score, the summary line on result rows, "near me", "open now". **No real cafe has opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 64 | 63 |
| Tasks approved and waiting | 0 | 0 |
| Draft tasks | 81 | 82 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`; unchanged since the previous report):

| Data | Now |
| --- | --- |
| Cafes / eligible to show / with a map position / with a website | 4,648 / 4,500 / 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 |
| Creators / documents | 55 / 338 |
| Mentions (current): linked to a cafe / not linked | 1,851: 1,016 / 835 |
| Mentions flagged for review / cafe match reviews pending | 1,328 / 4,868 |
| Eligible cafes with a confirmed mention | 358 |

"Confirmed" means matched to the cafe with no review flag.

## 2. Needs the owner

No task is blocked. No task is approved.

- **Start the design system (idea 125).** Reply **"/factory-plan nyc-cafe-web 125"**.
- **Search while a cafe is open, on desktop (idea 140).** Your picked picture hides the search
  bar and chips. Keep them visible? Reply **"140: yes"** or **"140: no"**, before the cafe sheet
  (idea 127) is planned.
- **Rows with no facts (idea 136).** Most cafes will have no Wi-Fi, outlets or quiet icon. The
  factory would draw 2 or 3 versions of such a row for you to choose from, before the new list is
  built. Reply **"/factory-plan nyc-cafe-web 136"**.
- **Your "Show score and summary" answer changes older drafts.** It rules out counts, quotes,
  sources and the timeline on the public side. So **370** (public timeline) should not be built
  as written, and **366**, **383** and **385** need trimming. Reply
  **"replan 366 370 383 385 for score and summary only"**.
- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (questions in section 8). No score code is built until you do. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Keys for live checks (tasks 361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **Summary line and score (366, 367).** Wait for the new list rows (recommended), or
  **"build on today's pages"**. For a cafe without a score, reply **"367: option 1"** (show
  nothing, recommended) or **"367: option 2"** ("Not enough info yet"). **366:** **"drop the
  repeat"** or **"keep both"** when the summary and food line name the same item.
- **Small fixes to approve:** 395 (never show or link a Reddit person's page), 396 (search and
  curly apostrophes), 394 (keep the database address out of errors), 387, 388 (summary wording),
  397 (name the cafe in one summary mismatch). Reply **"approve 394 395 396 387 388 397"**.
- **Ideas 44** (browser tests) and **62** ("Show on map") are in progress with no task that can
  be built. Reply **"close 44 62"** or say what to do.
- **Older items:** [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) (run the checks
  on GitHub) is still open: **"merge 207"**. The app has **no login** and nobody has checked who
  can open the Cloudflare preview copies: **"check who can open the previews"**. A commit on your
  own computer (`76557d6`) was never pushed (not re-checked): **"push 76557d6"** or
  **"drop 76557d6"**; **"approve 386"** stops the test that trips on it. The 5.6 models have no
  price in the config: **"add 5-6 prices"**.

The other draft tasks are not listed one by one here.

## 3. Recent changes

### 403: your pick is recorded ([#235](https://github.com/dpatl/NYC-Cafe-Finder/pull/235))

- **What:** the mockups page and the design document now name option B "Floating cards", its own
  green accent, no mix, dated 2026-12-29.
- **Why:** the redesign (ideas 125 to 128) was waiting on your choice. This finishes idea 124.
- **Tested:** automated checks of the date, option, the two green colour values, that all three
  options and 40 pictures are still there, and that only three files changed. 7,157 tests passed
  (9 skipped); the 12-page basic check passed.
- **Review:** passed first time. The reviewer made seven wrong versions on purpose and the tests
  caught each.
- **Effect on data:** none.
- **Gaps:** the mockups page and the test still say your second question is **not answered**.
  Your answer "Show score and summary" is written on the draft tasks and in the
  [brief](../../docs/frontend_redesign_v2_brief.md), but not yet on that page. Idea 125's first
  design task should fix the page and its test. The top of the page also still asks for a letter.

**Also since the previous report** (no code): six ideas from the mockup checks were scored.
136 (rows with no facts), 138 (row and pin light up together), 140 (search stays visible) and
141 (crowded map labels) were accepted. 137 ("Open now" with no hours) and 139 (summary apart
from score) were rejected as duplicates.

## 4. Up next

**Nothing is approved, so nothing will be built until you reply.**

| Order | Step | Why it matters | How it will be tested |
| --- | --- | --- | --- |
| 1 | Plan idea 125: design system v2 | Turns your pick into the app's colors and parts | Matches option B in light and dark, readable contrast, no old styling left, real browser at 390 and 1440 px |
| 2 | Idea 136: rows with no facts | Decides how most rows will look | Real-share pictures and your one-letter answer |
| 3 | Idea 126: map-first home, then 141 (map labels) | What visitors will notice most | Map and list filter together; no overlapping names |

Also accepted and not planned: 127, 128, 138, 140, 28, 88, 89, 93, 99, 100, 102, 112. Ideas 119
to 122 (score, summary, timeline) stay in progress: their drafts wait on your answers.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| Work (UTC, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Score ideas 136 to 141 (22:18 to 22:24) | about 6 min | 639,045 | $3.58 |
| 403: tests, build and review (22:24 to 22:46) | about 22 min | 299,306 | $1.43 |

**Idea 124 finished:** 2,455,588 tokens, $11.89 of its $20 cap; 3 of its 6 task slots used.

**All recorded front end work:** 41,819,389 tokens, **$248.72**. The total is incomplete: the
coordinating steps record no tokens, and 35 of 429 other finished steps recorded none.
