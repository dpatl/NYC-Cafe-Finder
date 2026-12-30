# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-30 (about 06:00 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**You can search in plain words, see the results beside a map, and open a page for each cafe. It
runs on your own computer.** Run `npm --prefix web run viewer`. We know of **no public app**.

**The colors and parts of your new look (option B "Floating cards") are in.** Every page uses
green colors, the Inter typeface, rounded buttons and cards, soft shadows and a dark mode that
follows your device. The header and footer now match, and **the map turns dark in dark mode**.

**The pages are not rearranged yet.** They still have their old layouts, so it does not look like
your mockups. The new chips, icons, score and cafe row are built, but only the sample page
`/admin/design` shows them. The layouts come with ideas 126 (map-first home) and 127 (cafe sheet),
which are accepted but not planned.

**Also not built:** the score itself, "near me" and "open now". **No real cafe has opening hours.**

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 70 | 67 |
| Tasks being built | 1 | 0 |
| Tasks approved and waiting | 1 | 5 |
| Draft tasks | 88 | 84 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`):

| Data | Now | Previous report |
| --- | --- | --- |
| Cafes / eligible to show | 4,648 / 4,500 | 4,648 / 4,500 |
| Cafes with a map position / with a website | 4,606 / 2,921 | 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 | 0 / 366 |
| Creators / documents | 150 / 435 | 55 / 366 |
| Mentions (current): linked to a cafe / not linked | 1,930: 1,054 / 876 | 1,863: 1,020 / 843 |
| Mentions flagged for review / cafe match reviews pending | 1,390 / 4,868 | 1,339 / 4,868 |
| Eligible cafes with a confirmed mention | 369 | 358 |

"Confirmed" means matched to the cafe with no review flag.

## 2. Needs the owner

No task is blocked. A second factory run, started at 05:45 UTC with your note that the look still
needs to be a lot better, is building task 414 now. The biggest visible change left is the new
layouts (ideas 126 and 127).

- **Delete the old font files (task 416).** Five files the app no longer loads. It waits because it
  removes source files. Reply **"approve 416"**.
- **Small look fixes (drafts).** Reply **"approve 419 420 421 425 426 427 429 430 431 433"**, or
  name the ones you want.
  - **419:** "No Wi-Fi" badges read as mildly positive and vanish when a row is hovered.
  - **420:** the amber warning outline on owner cards is too pale in light mode.
  - **421:** drop-down menus may make iPhones zoom in when tapped.
  - **425:** buttons give no feedback when pressed.
  - **426:** the focus ring on a cafe name link crosses its letters.
  - **427:** row hover is nearly invisible in one owner table.
  - **429 (new):** on a phone the chart bars on `/explore` are too short to compare.
  - **430 (new):** the selected option in two-way switches should be pill shaped.
  - **431 (new):** if the dark or light map style fails to load, the map loses its cafes.
  - **433 (new):** on the new cafe row, "selected" and keyboard focus look nearly the same.
- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (questions in section 8). No score code is built until you do, and the new list cards
  (idea 126) are meant to show the score. Reply
  **"358: approve as written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Your picked picture hides the search
  bar and chips. Keep them visible? Reply **"140: yes"** or **"140: no"**, before idea 127 is
  planned.
- **Rows with no facts (idea 136).** Most cafes will have no Wi-Fi, outlets or quiet icon. The
  factory would draw 2 or 3 versions of such a row. Reply **"/factory-plan nyc-cafe-web 136"**.
- **New ideas not yet scored:** 144 (an unknown place lists the whole city), 146 (owner tables on
  phones), 148 (a search with no understood word lists every cafe), 149 (dark map street names are
  hard to read), 150 (a shared map link hides the chosen cafe in a group of dots). Reply
  **"/factory-evaluate nyc-cafe-web"**.
- **Old-page drafts (tasks 371, 385).** 371 adds timeline controls to the public cafe page, but
  you moved the timeline to the owner area. 385 puts the score on today's cafe page, but you moved
  the score to the new cards and sheet. We suggest **"reject 371 385"**.
- **Keys for live checks (tasks 361, 365, 384).** Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in
  `web/.env.local`, then reply **"approve 361 365 384"**. 361 also waits for the score.
- **Older small fixes to approve:** 395 (never show or link a Reddit person's page), 396 (search
  and curly apostrophes), 394 (keep the database address out of errors), 387, 388 (summary
  wording), 397 (name the cafe in one summary mismatch). Reply
  **"approve 394 395 396 387 388 397"**.
- **Ideas 44** (browser tests) and **62** ("Show on map") are in progress with no approved task.
  Reply **"close 44 62"** or say what to do.
- **Older items:** [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) (run the checks
  on GitHub) is still open: **"merge 207"**. The app has **no login**, and we have no record that
  anyone checked who can open the Cloudflare preview copies: **"check who can open the
  previews"**. The 5.6 models have no price in the config: **"add 5-6 prices"**.

The other draft tasks are not listed one by one here.

## 3. Recent changes

### 413: chip, fact icons, score and cafe row ([#249](https://github.com/dpatl/NYC-Cafe-Finder/pull/249))

- **What:** four parts for the new list and cafe sheet. They are on `/admin/design` only.
- **Why:** idea 125, the pieces ideas 126 and 127 are built from.
- **Tested:** keyboard, taps and screen-reader names; long names do not widen a phone screen; 56
  real cafe names; contrast at least 5.67:1 (4.5:1 is the readability standard). 7,764 tests passed
  (12 skipped) and the 13-page basic check passed.
- **Review:** code review and usability check both passed first time. Other pages are unchanged to
  the pixel.
- **Effect on data:** none.
- **Gaps:** draft 433. Layout notes for the new list are saved in idea 126.

### 411: dark map ([#248](https://github.com/dpatl/NYC-Cafe-Finder/pull/248))

- **What:** the public map is light or dark to match your device and switches while open, keeping
  your place and selected cafe.
- **Why:** idea 125. A white map in dark mode was the most obvious mismatch.
- **Tested:** 7,583 tests passed (5 more failed only because of an outdated local copy of `main`).
  Real map tiles checked on phone and desktop width, light and dark; the map credit is readable.
- **Review:** passed first time, with two comment wording fixes afterwards. Usability check passed.
- **Effect on data:** none.
- **Gaps:** draft 431, ideas 149 and 150.

### 412: header, footer and last old styling ([#247](https://github.com/dpatl/NYC-Cafe-Finder/pull/247))

- **What:** the header, footer and owner menu use the new look, the current menu item is clearly
  marked, and no page uses the old styling. Wording and layouts are unchanged.
- **Why:** idea 125, so the app looks like one design.
- **Tested:** an automated search for old style names; 8 pages at 2 widths in 2 themes (32
  combinations) with no sideways page scroll. 7,509 tests passed.
- **Review:** code review and usability check both passed first time.
- **Effect on data:** none.
- **Gaps:** drafts 429, 430, and task 416 (old font files).

## 4. Up next

| Order | Task | Why it matters | How it will be tested |
| --- | --- | --- | --- |
| 1 | 414: floating sheet (being built) | The holder for list and cafe on phones | Drag, flick and keyboard move it between three heights; a panel on desktop |
| 2 | 415: real-browser check (after 414) | Confirms it matches your pick | 8 pages, 2 widths, 2 themes; sizes within 1px and same colors |

After that: ideas 126 (map-first home), 127 (cafe sheet) and 128 (owner pages). Also accepted and
not planned: 28, 88, 89, 93, 99, 100, 102, 112, 136, 138, 140, 141.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| Work (UTC 2026-12-30, this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| This run: 412 (04:15 to 04:50) | about 35 min | 810,746 | $3.89 |
| This run: 411 (04:51 to 05:26) | about 35 min | 753,373 | $3.63 |
| This run: 413 (05:26 to 05:59) | about 32 min | 749,755 | $3.63 |
| **This run in total** | about 1 h 44 min | **2,313,874** | **$11.15** |
| Earlier: 406, 409, 410 (00:01 to 01:54) | about 1 h 40 min | 1,654,535 | $8.35 |
| Earlier: code map and plan for idea 125 | about 13 min | 326,618 | $1.42 |

**Idea 125** (design system, in progress): 4,336,821 tokens, $21.30 of its $40 cap, including the
start of task 414.

**All recorded front end work:** 46,517,171 tokens, **$271.23**. The total is incomplete: the
coordinating steps record no tokens, and 37 of 461 other finished steps recorded none.
