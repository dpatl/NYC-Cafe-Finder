# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2027-01-02 (about 03:00 UTC). Task, cafe and mention numbers were read live from Supabase.

## 1. Where the product stands

**The redesigned home screen and cafe panel are finished.** The app opens on a map with a list.
Press a row or a pin and a panel opens with what we know about the cafe. It runs on your
computer: `npm --prefix web run viewer`. We know of **no public app**.

**What you can do today:**

- Open on a full-screen map (East Village / Union Square); the list shows the cafes in view.
- Press **Near me**, tap **Wi-Fi**, **Outlets**, **Quiet** or **Open now**, or search in plain words.
- When few or no cafes are in view, jump to the nearest ones, drop a filter or clear all.
- Open a cafe, read about it, get directions, follow a nearby suggestion, then close it.

**Finished:** idea 125 (the design system, meaning the shared look), idea 126 (the home screen)
and idea 127 (the cafe panel). New in this pass is one small fix to the panel: the keyboard
outline on **Directions** and **Website** now shows whole.

**Not there yet:**

- **No real cafe has opening hours and no photos are stored**, so live cafes show neither.
- A cafe with too little information says "Not enough info yet for a summary."
- No score. "Open now" filters nothing and says so.
- A pin cannot be opened by keyboard; the list rows open the same cafes (draft 548).
- On a sideways phone the list covers the whole screen and reads empty (draft 500).
- With 4,500 cafes the desktop list can take 300 to 400 ms to follow a map drag (draft 550).
- A filter shows only cafes where the fact is **confirmed**, so it often leaves very few.

The browser checks used test data in headless Chrome. No real phone, Safari or screen reader.

| Front end work | Now | Previous report |
| --- | --- | --- |
| Tasks merged | 97 | 96 |
| Tasks approved and waiting | 0 | 1 |
| Draft tasks | 140 | 139 |
| Tasks blocked | 0 | 0 |

Live data (kept by the pipeline project, `nyc-cafe-finder`), same counts as the previous report:

| Data | Now |
| --- | --- |
| Cafes / eligible to show | 4,648 / 4,500 |
| Cafes with a map position / with a website | 4,606 / 2,921 |
| Cafes with opening hours / marked work-friendly | 0 / 366 |
| Creators / documents | 150 / 435 |
| Mentions (current): linked to a cafe / not linked | 1,930: 1,054 / 876 |
| Mentions flagged for review / cafe match reviews pending | 1,390 / 4,868 |
| Eligible cafes with a confirmed mention | 369 |

"Confirmed" means matched to the cafe with no review flag.

## 2. Needs the owner

No task is blocked, and **no approved task is left**, so the factory has nothing to build until you
answer something here. This pass approved no planner draft by itself.

**From recent passes, still unanswered**

- **555: may the map credit start folded on phones?** It now starts as a small "i" button. The
  OpenStreetMap Foundation's guidelines say a credit should be visible first, and may fold after a
  tap, a map move or five seconds. We are outside that. We suggest **"555: a"** (start open, then
  fold). Other answers: **"555: b"** (short credit always shown) or **"555: c"** (keep as is).
- **556, 557:** bigger tap area, plain name and correct state for that "i" button. **558 to 560:**
  Near me tests, chip behaviour and wording. Reply **"approve 556 557 560"**; 558, 559 optional.

**Questions that shape the screens**

- **Cafe score (task 358).** Read [web/docs/cafe-score.md](../../web/docs/cafe-score.md)
  (three questions in section 8). Tasks 359, 360 and 385 wait on it. Reply **"358: approve as
  written, floor A, means good place to work"**, or give your changes.
- **Search while a cafe is open, on desktop (idea 140).** Keep it visible? **"140: yes"** or **"140: no"**.
- **Close after a page reload (task 537).** It drops your search; Back keeps it. We suggest
  keeping it. Reply **"537: keep"** or **"537: as is"**.
- **Rows with no facts (idea 136).** **"/factory-plan nyc-cafe-web 136"** shows 2 or 3 versions.

**Keys and blocked chains**

- **361, 365, 384** need `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `web/.env.local` (the anon key
  can only read). Add them, then reply **"approve 361 365 384"**.
- **371** depends on task 370, which you dropped. We suggest **"reject 371"**, and re-checking 385.
- **416** deletes unused old font files, so it was not auto-approved. Reply **"approve 416"**.

**New from this pass**

- **Prices for two models.** `claude-opus-5-6` and `claude-sonnet-5-6` ran but have no price in the
  cost table, so they were priced like the 5-5 models. Reply with their prices, or
  **"price them as 5-5"**, and have them added to `factory/nyc-cafe-web/config.json`.
- **561** (optional): on a phone, the bottom 4px of the panel header no longer starts a drag. Very
  low effect; we suggest leaving it.

**Still waiting from before**

- **"approve 500 550"** (sideways and short phones; faster desktop list).
- **"approve 548 549"** (open a cafe from its pin by keyboard; pin under the search bar). 547 optional.
- **"approve 538 540 542"**. 539, 541, 543 to 546 are optional.
- **"approve 532 535 536"** (cafe panel: slow-feeling tap, Escape, highlighted row out of sight).
  534: short phones.
- **"approve 506 509 510 520"** (home screen faults).
- **526 to 528** (list at large text), **495, 496** (desktop map credit), **507, 515 to 518,
  521 to 523** (optional), **497 to 503** (chips, wording, short phones, focus), **493, 494**
  (capitals in names).
- **446, 447:** "Show on map" links and voice control; desktop rows 2px taller than your mockup.
- **Small look fixes:** "approve 419 420 421 425 426 427 429 430 431 433", or name some.
- **Small text and privacy fixes:** "approve 394 395 396 387 388 397" (includes never showing or
  linking a Reddit person's page).
- The other draft tasks are not listed one by one here.

**Other open items**

- **Ideas in progress with drafts only:** 44, 62, 119, 120, 121, 122. Say which to close, such as
  **"close 44 62"**.
- **Old branches to delete** (the factory may not): merged `factory/task-*` and `factory/report-*`
  branches, now including those of 505, 508, 519 and 533.
- [PR #207](https://github.com/dpatl/NYC-Cafe-Finder/pull/207) is still open (**"merge 207"**).
- **Recorded at earlier reports, not rechecked now:** a "cf" commit (`web/cloudflare.config.ts`)
  was only on your computer (push or drop it?); nobody is recorded as checking who can open the
  Cloudflare previews.

## 3. Recent changes

One task was merged since the previous report. All checks passed before the merge.

### 533: whole keyboard outline on Directions and Website ([#311](https://github.com/dpatl/NYC-Cafe-Finder/pull/311))

- **What:** the scrolling part of the cafe panel starts 4px higher, with 4px of space inside, so
  the outline around a button at its top is no longer cut off. Nothing else moves.
- **Why:** the usability check of task 461 found the top edge of the outline cut off. This task
  belongs to idea 127, which was already finished and stays finished.
- **Tested:** 21 new tests; 12 failed before the fix. 9,415 tests passed, and the 15-page basic
  check. In headless Chrome on test data, both buttons were reached with the Tab key on cafes
  739, 2210 and 163, at phone and desktop width, light and dark: the outline is whole.
- **Note:** cafe 739 (Felix Roasting Co.), named in the task, no longer showed the fault, because
  a summary now sits above its buttons. Cafes without a summary (such as 2210, Puerh Brooklyn
  teashop) did, so both were checked.
- **Review:** passed on the first round with no findings. The usability check passed too.
- **Effect on data:** none.
- **Gaps:** 561 (the 4px drag strip). Not tried on a real phone.

Also decided this pass: ideas 171 (mark the old location dot as "last known") and 172 (make
"search a neighborhood" a button) were scored and **rejected**. Both are small cues shown only
after **Near me** fails, and for 172 the search box is already one tap away.

Earlier, on 2027-01-02: 505 ([#305](https://github.com/dpatl/NYC-Cafe-Finder/pull/305), home map
no longer turns or tilts), 508 ([#308](https://github.com/dpatl/NYC-Cafe-Finder/pull/308), map
credit no longer hides pins on phones) and 519
([#309](https://github.com/dpatl/NYC-Cafe-Finder/pull/309), Near me stays off after a failed
request).

## 4. Up next

**Nothing is approved, and no idea waits to be scored.** If you approve drafts, these matter most:

- **555** (map credit on phones): your decision on the guideline question.
- **548** (open a cafe from its pin by keyboard): today only the list rows can.
- **500** (sideways phones): the list covers the whole screen and reads empty.

## 5. Cost and effort

Costs are list prices worked out from token counts, to compare features. **They are not a bill**:
the factory runs on a subscription, and the figure ignores caching discounts, so it reads high.

| This pass (this report not included) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| Scoring ideas 171 and 172 | about 2 min | 205,970 | $1.15 |
| Task 533 (tests, code, review, usability check, merge) | about 60 min | 448,319 | $2.27 |
| **Pass in total** | about 61 min | **654,289** | **$3.42** |

The coordinating step's own tokens are not recorded.

- **Idea 125:** 7,540,441 tokens, $37.26 of its $40 cap.
- **Idea 126 (finished):** 9,222,031 tokens, **$45.13 of its $50 cap**, 13 of 15 tasks.
- **Idea 127:** 6,625,319 tokens, $32.28 of its $40 cap.

**All recorded front end work:** 69,622,249 tokens, **$382.74**. The total is incomplete: 289
steps, the coordinating ones among them, recorded no tokens.
