# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-30 (about 02:00 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The app has started to take your new look** (option B "Floating cards"). It now has the green
colors, the Inter typeface, rounded buttons and cards, soft shadows, and a dark mode that follows
your device. There is also a sample page of the parts at `/admin/design`.

**It is not finished:** page layouts are unchanged, the header and footer still wear some of the
old style, and the map stays light in dark mode. Those are the five approved tasks in section 4.

**Not built:** the map-first redesign ([brief](../../docs/frontend_redesign_v2_brief.md)), the
score, the summary line on result rows, "near me", "open now". **No real cafe has opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 67 | 64 |
| Tasks approved and waiting | 5 | 0 |
| Draft tasks | 84 | 81 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

| Data | Now | Previous report |
| --- | --- | --- |
| Cafes / eligible to show | 4,648 / 4,500 | 4,648 / 4,500 |
| Cafes with a map position / with a website | 4,606 / 2,921 | 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 | 0 / 366 |
| Creators / documents | 55 / 366 | 55 / 338 |
| Mentions (current): linked to a cafe / not linked | 1,863: 1,020 / 843 | 1,851: 1,016 / 835 |
| Mentions flagged for review / cafe match reviews pending | 1,339 / 4,868 | 1,328 / 4,868 |
| Eligible cafes with a confirmed mention | 358 | 358 |

"Confirmed" means matched to the cafe with no review flag.

## 2. Needs the owner

No task is blocked. Nothing here stops the five approved tasks.

- **Delete the old font files (task 416).** Five files the app no longer loads. It waits because it
  removes source files. Reply **"approve 416"**.
- **Small look fixes found while checking the new design (drafts).** Reply
  **"approve 419 420 421 425 426 427"**, or name the ones you want.
  - **419:** "No Wi-Fi" badges read as mildly positive and vanish when a row is hovered.
  - **420:** the amber warning outline on owner cards is too pale in light mode.
  - **421:** drop-down menus may make iPhones zoom in when tapped.
  - **425:** buttons give no feedback when pressed.
  - **426:** the focus ring on a cafe name link crosses its letters.
  - **427:** row hover is nearly invisible in one owner table.
- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (questions in section 8). No score code is built until you do, and the new list cards
  (idea 126) are meant to show the score. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Your picked picture hides the search
  bar and chips. Keep them visible? Reply **"140: yes"** or **"140: no"**, before the cafe sheet
  (idea 127) is planned.
- **Rows with no facts (idea 136).** Most cafes will have no Wi-Fi, outlets or quiet icon. The
  factory would draw 2 or 3 versions of such a row for you to choose from. Reply
  **"/factory-plan nyc-cafe-web 136"**.
- **An old-page draft (task 385).** It puts the score on today's cafe page. You moved score and
  summary into the new cards and sheet, so we suggest **"reject 385"**.
- **Keys for live checks (tasks 361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **Older small fixes to approve:** 395 (never show or link a Reddit person's page), 396 (search
  and curly apostrophes), 394 (keep the database address out of errors), 387, 388 (summary
  wording), 397 (name the cafe in one summary mismatch). Reply
  **"approve 394 395 396 387 388 397"**.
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

### 410: rounded parts, soft shadows and a sample page ([#244](https://github.com/dpatl/NYC-Cafe-Finder/pull/244))

- **What:** buttons, inputs, tabs and badges are pill shaped, cards are rounded with no heavy
  edges, and motion switches off if your device asks for less motion. `/admin/design` shows the
  parts.
- **Why:** idea 125, turning your pick into the app's parts.
- **Tested:** automated checks of corner sizes, shadows, contrast and focus rings; 7,367 tests
  passed (12 skipped); the 13-page basic check passed. Real browser at phone and desktop width,
  light and dark: no sideways page scroll, no clipped control.
- **Review:** code review and usability check both passed first time.
- **Effect on data:** none.
- **Gaps:** drafts 421, 425, 426, 427.

### 409: new colors, typeface and dark mode ([#242](https://github.com/dpatl/NYC-Cafe-Finder/pull/242))

- **What:** the app uses option B's colors in light and dark, the Inter typeface and a new type
  scale. `web/DESIGN.md` describes the new look.
- **Why:** idea 125, the base every later redesign step builds on.
- **Tested:** colors compared with your picked mockup, contrast at least 4.5:1 for text (a
  standard readability level). 7,272 tests passed (11 skipped); the 12-page basic check passed.
- **Review:** two rounds. Round 1 caught that the map's credit line was unreadable in dark mode
  (1.06:1). After the fix it measures 8.41:1 dark and 5.89:1 light. The usability check of nine
  pages passed.
- **Effect on data:** none.
- **Gaps:** drafts 419, 420. Task 416 removes the unused old fonts.

### 406: your second answer is recorded ([#238](https://github.com/dpatl/NYC-Cafe-Finder/pull/238))

- **What:** the mockups page now quotes "Show score and summary": score and summary yes; mention
  counts, quotes, sources and timeline no.
- **Why:** the page and its test still treated your question 2 as open.
- **Tested:** the test tries 32 wrong versions of the answer; the reviewer tried 14 altered pages.
  Lint, type check, tests and the 12-page basic check passed. Review passed first time.
- **Effect on data:** none.
- **Gaps:** a separate vague sentence elsewhere on that page would not be caught. The top of the
  page still asks for a letter.

**Also since the previous report** (no app change): the code map was refreshed
([#239](https://github.com/dpatl/NYC-Cafe-Finder/pull/239)) and idea 125 was planned as tasks
409 to 416; 409 to 415 were approved automatically. You folded tasks 366, 367 and 383 (score and
summary on today's pages) into ideas 126 and 127, and moved the timeline (370) to the owner area.

## 4. Up next

The first four can start now. A factory run builds up to 3 tasks.

| Order | Task | Why it matters | How it will be tested |
| --- | --- | --- | --- |
| 1 | 411: dark map | No white map in dark mode | Map switches with the device theme; cafes, selection and view are kept |
| 2 | 412: header, footer and last old styling | The app looks like one design | A sweep finds no old style classes; current menu item is clearly marked |
| 3 | 413: chip, fact icons, score, cafe row | The pieces of the new list | Keyboard and screen-reader names; a row with few facts shows no blanks |
| 4 | 414: floating sheet | The holder for list and cafe on phones | Drag, flick and keyboard move it between three heights |
| 5 | 415: real-browser check (after 411 to 414) | Confirms it matches your pick | 8 pages, 2 widths, 2 themes; sizes within 1px and same colors |

After that: ideas 126 (map-first home), 127 (cafe sheet) and 128 (owner pages). Also accepted and
not planned: 28, 88, 89, 93, 99, 100, 102, 112, 136, 138, 140, 141. Ideas 144 (an unknown place
lists the whole city) and 146 (owner tables on phones) are proposed, not yet scored.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| Work (UTC 2026-12-30, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 406: tests, build, review (00:01 to 00:18) | about 17 min | 214,349 | $1.05 |
| Code map and plan for idea 125 (00:19 to 00:32) | about 13 min | 326,618 | $1.42 |
| 409: tests, build, two reviews, usability (00:32 to 01:21) | about 49 min | 768,384 | $3.98 |
| 410: tests, build, review, usability (01:21 to 01:54) | about 34 min | 671,802 | $3.32 |

**Idea 124** (mockups, finished): 2,669,937 tokens, $12.94 of its $20 cap.
**Idea 125** (design system, in progress): 1,855,047 tokens, $9.22 of its $40 cap.

**All recorded front end work:** 43,924,485 tokens, **$258.83**. The total is incomplete: the
coordinating steps record no tokens, and 36 of 446 other finished steps recorded none.
