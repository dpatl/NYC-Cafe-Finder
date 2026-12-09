# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-09 (fifth report today). It covers the unattended pass from
16:18 to 17:14 UTC: three ideas were scored and turned down, the public map
(opportunity 8) was planned into 8 tasks, and the first three were built and
merged. Numbers were read live from Supabase at about 17:20 UTC.

## 1. Where the product stands

**There is still no public app.** What exists is the data viewer, for you
only, on your own computer (`npm --prefix web run viewer`): a cafe list, a
cafe page with quotes and sources, a Conflicts page and an Explore chart. It
has not changed this pass.

**New this pass: the groundwork for the public map (tasks 169 to 171).**
Nothing new is visible yet. Behind the scenes the app now:

- reads each cafe's map position (latitude and longitude);
- can build a "public" copy of the data that holds only what a public page
  may show (no phone numbers, no full post text, no match scores);
- can read the live database with the public key only (the "anon" key, the
  one a website may show) and never with your private server key;
- knows which cafes go on the map: by default the work-friendly ones, with a
  "show all" switch, and has a short address for it (`/map`,
  `/map?show=all&cafe=<id>`).

The map page itself (tasks 173 and 174) waits on your choice of map library
(section 2). The public page cannot show live data until the pipeline
project (`nyc-cafe-finder`) lets the public key read rows (its opportunity
52, accepted but not built): today the public key reads zero rows.

| What | Now | Previous report (13:15 UTC) |
| --- | --- | --- |
| Front end tasks merged | 19 | 16 |
| Tasks approved and waiting | 1 (172) | 0 |
| Tasks waiting for your approval or decision | 41 | 35 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the 7-page smoke run) | 2,117 | 1,924 |
| Cost of opportunity 8 so far (list price, not a bill) | $6.99 of $40 cap | $0 |

What the map would show on today's live data: 4,500 eligible cafes (not
excluded as a non-cafe or duplicate), 4,458 of them with a position; 269 of
those are work-friendly, which is the default view.

The live data (kept by `nyc-cafe-finder`) has not changed since the previous
report; the last mention update was 2026-12-02.

- **Cafes:** 4,648. Sources: 20 creators, 168 documents (posts, threads,
  articles).
- **Mentions:** 541 live, 266 linked to a cafe, 275 not linked. A "mention"
  is one post saying something about one cafe, with its quote.

## 2. Needs the owner

**Blocked tasks:** none.

**1. Choose the map library (task 173; it also holds 174 and 175).**
Recommended: MapLibre GL JS with OpenFreeMap map tiles: free, no account, no
key, no request limit. Alternative: Leaflet with OpenStreetMap tiles:
simpler, but OpenStreetMap's own tile server discourages heavy public use.
Reply **"173: MapLibre + OpenFreeMap"** (then **"approve 173, 174, 175"**)
or **"173: Leaflet + OSM"**.

**2. Two decisions for the live check (task 176).** It also needs
`nyc-cafe-finder` opportunity 52 done first.
- **Hosting.** Recommended: Vercel Hobby (free, no card; for non-commercial
  use). Alternatives: Cloudflare Pages or Netlify free tiers. You would set
  the keys in the host's dashboard; the factory never handles them. Reply
  **"176: Vercel"** (or the alternative).
- **What the public key may read.** Opportunity 52 as written opens whole
  tables, and the public key is visible to anyone, so anyone could read
  cafe phone numbers, full post text and all identity checks. Recommended:
  limit it to the columns the public page uses (column grants or a public
  view). Reply **"52: public columns only"** or **"52: whole tables are
  fine"**.

**3. Do the first live run of the viewer** (carried over; only you can).
Copy `web/.env.example` to `web/.env.local`, fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run
`npm --prefix web run viewer`. You should see "live" and 4,648 cafes. If it
fails, reply with the one-line message on screen (it never shows the key).

**4. Two older drafts need a decision** (carried over):
- **Task 123**, Reddit comment links in the sample data (each one click from
  a named author). Reply **"123: keep the links"** or **"123: strip the
  links"**.
- **Task 140**, two posts tied for the newest date. Reply **"140: option
  b"** (show the tie) or **"140: keep as is"**.

**5. Plain approvals.** New this pass, from the reviews of tasks 169 and
170 (opportunity 8 has room: 10 of 12 tasks). Reply **"approve 177, 178"**:
- **177** re-check the sample data for other decimal numbers that were
  copied rounded (the same issue was fixed for 5 cafe positions in task
  169).
- **178 (fix)** if the public key can read cafes but not quotes or sources,
  stop with a clear message instead of showing cafes with no quotes.

Carried over (described in earlier reports): **"approve 166, 167, 168"**
(unlinked mentions filters), **"approve 159, 160, 161, 162"** (by-source
view), and four groups from the data viewer: **"approve 151 to 156"**,
**"approve 145 to 150"**, **"approve 137, 138, 139, 141 to 144"**,
**"approve 113, 114, 115, 124 to 127"**. Only 9 more fit under opportunity
24's 20-task cap; to approve more, also reply **"raise the task cap on
opportunity 24 to 40"**.

**6. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is empty, so the factory runs the checks
by hand. Proposed: `npm --prefix web run lint`, `npm --prefix web run
typecheck`, `npm --prefix web test`. Reply **"set the checks as
proposed"**.

**For information, no reply needed.** Scored this pass and rejected (small
gain for one user): 56 apply filters as soon as a control changes (saves one
click); 57 active filters as removable chips (the controls already show
them); 58 counts and "Clear filters" on other lists (half already exists,
half repeats rejected idea 35). Ranking now: 8 (public map, in progress),
43 (plain words for match rules), 28 (identity checks with no candidate),
44 (a real-browser test suite).

## 3. Recent changes

Newest first. All three merged on 2026-12-09, each passing code review on
the first round. None changes a screen, so no usability check was needed.
Tasks 163 to 165 are described in the previous report (PRs #114 to #116).

### Task 171: which cafes go on the map, and the map address

- **What changed.** A building block that turns the public data into map
  points: eligible cafes with both coordinates, work-friendly only by
  default, all with "show all"; plus counts (eligible, mapped, missing a
  position, shown) and the `/map?show=all&cafe=<id>` address, where bad
  values fall back to the default and never cause an error.
  [PR #121](https://github.com/dpatl/NYC-Cafe-Finder/pull/121), 2 files.
- **Why.** Opportunity 8, done criteria 1 and 2: a map of every eligible
  cafe with a position, work-friendly by default with a show-all toggle.
- **How it was tested.** 7 acceptance criteria, in brief: a 5-cafe example
  gives 2 points by default and 3 with show-all; a cafe with one coordinate
  or a broken number is counted as missing; on the sample data the default
  shows cafes 20, 22 and 24 and show-all 38; positions are written
  longitude first (the map format); odd addresses (`ALL`, `-3`, `4x`) read
  as the default; the input is never changed.
  - 83 new tests; 2,117 in total plus the smoke run, all passing.
  - A made-up set of 4,648 cafes reproduces the live split (4,458 mapped of
    4,500), and the reviewer confirmed those counts on the live table.
  - Code review: PASS on the first round, no fixes asked.
- **Effect on data.** None. The app only reads.
- **Known gaps.** The address accepts any cafe id, even one not on the
  current map; task 174 handles it ("Cafe not found"). 42 eligible cafes
  have no position and will not appear; that is pipeline data.

### Task 170: the public data and the public-key reader

- **What changed.** A new module builds the public copy of the data from a
  fixed list of allowed columns, and reads the live database with the public
  key only, even when your private key is also set. If the public key gets
  zero cafes back, it stops with a message that points to row-level security
  (the database's per-row lock) and to `nyc-cafe-finder` opportunity 52.
  `web/.env.example` gains an empty `SUPABASE_ANON_KEY` line.
  [PR #120](https://github.com/dpatl/NYC-Cafe-Finder/pull/120), 3 files.
- **Why.** Opportunity 8, done criteria 1, 3 and 4: the page must run on the
  public key with nothing private exposed.
- **How it was tested.** 8 acceptance criteria, in brief: a scan finds no
  phone, post text, raw data, score or match field anywhere in the output;
  unlinked mentions are dropped (33 kept, 32 dropped on the sample) and all
  43 cafes kept; a fake database client proves only the public key is used
  and that identity checks are never read; a missing public key gives a
  clear error with no key in it; the no-write and no-secret guards pass.
  - 60 new tests; 2,034 in total plus the smoke run.
  - Real data: the reviewer confirmed all 30 chosen columns exist live and
    no private field hides inside the live quote data. A real read with the
    public key waits on opportunity 52 (task 176).
  - Code review: PASS on the first round with 3 small notes (a stricter
    test, a clearer comment, a clearer error), all fixed before merge.
- **Effect on data.** None.
- **Known gaps.** Task 178 (draft): fail loudly if only some tables are
  readable. Task 176: the live check with the public key.

### Task 169: cafe positions in the app

- **What changed.** Latitude and longitude are now part of each cafe in the
  app, read from the live database and present in the sample data for all
  43 sample cafes, copied from the live database with read-only queries.
  [PR #119](https://github.com/dpatl/NYC-Cafe-Finder/pull/119), 8 files.
- **Why.** Opportunity 8, done criterion 1: the map needs positions, and
  the app did not read them before.
- **How it was tested.** 7 acceptance criteria, in brief: the sample data
  passes the format check; every position is inside a box around NYC; the
  sample has an eligible cafe with no position (cafe 163) and 3
  work-friendly cafes with one; text in place of a number is refused; the
  live query asks for both columns and still not phone.
  - 40 new tests; 1,974 in total plus the smoke run. All 43 positions
    checked equal to the live values.
  - Code review: PASS on the first round with 2 notes: 5 positions had been
    copied rounded to 15 digits. They were recopied exactly before merge,
    and the sample data notes now say how to copy without rounding.
- **Effect on data.** None in the database; only the sample file changed.
- **Known gaps.** Task 177 (draft): check other decimal fields in the
  sample for the same rounding.

## 4. Up next

1. **Task 172, the public cafe profile** (approved, ready; its dependency,
   170, is done). Why: done criterion 3, a cafe's panel must show each
   attribute with at least one quote and source link, and never an unbacked
   claim. Tested by, in brief: a "fast wifi" quote with its link shows under
   wifi; an attribute with an empty quote or an unsafe link is left out;
   quotes from matches still under review are never used; an excluded or
   unknown cafe gives nothing; at most 3 quotes per attribute, newest first;
   every attribute of every sample cafe has a quote with a link; no score,
   phone or conflict field in the output.
2. **Tasks 173, 174, 175** after your map library choice: the map itself
   (clusters, click a cafe; tested with the library faked, no key in the
   tile address, "OpenStreetMap" credit shown), the `/map` page with the
   toggle and detail panel (no owner-only words or links on it), and a
   public-only site mode that hides your owner pages and refuses the private
   key.
3. **Task 176** after your hosting and access answers and opportunity 52:
   the live check with the public key.

## 5. Cost and effort

Costs are hypothetical list prices worked out from token counts, for
comparing features. **They are not a bill**: the factory runs on a
subscription, and the figure ignores caching discounts, so it reads high.
The orchestrator's own tokens are not captured.

| Run (UTC) | Time | Tokens | Cost (list price) |
| --- | --- | --- | --- |
| 12-08, 7 runs: evaluate 24 and 28, plan, build 102 to 107, reports | about 3 h 10 min | 3,694,815 | $41.38 |
| 12-09 00:18 to 08:24, 7 runs: evaluate, plan, build 108 to 112, 157, 158, reports | about 4 h 15 min | 5,897,169 | $48.68 |
| 12-09 12:18 Evaluate opportunities 53 to 55 | 2 min 36 s | 202,400 | $1.13 |
| 12-09 12:20 Map and plan opportunity 39 | 6 min 52 s | 205,354 | $1.15 |
| 12-09 12:27 Build 163, 164 and 165, report | 44 min 52 s | 1,090,188 | $6.11 |
| 12-09 16:17 Evaluate opportunities 56 to 58 | 1 min 52 s | 201,662 | $1.13 |
| 12-09 16:20 Map and plan opportunity 8 | 7 min 53 s | 193,548 | $1.08 |
| 12-09 16:28 Build 169, 170 and 171 | 45 min 15 s | 1,055,364 | $5.91 |
| **Total** | about 9 h 15 min | 12,540,500 | **$106.57** |

The 12-09 12:27 figure now includes its report ($0.64). The 16:28 figure
excludes this report, which is still being written.

Inside the 12-09 16:28 run:

| Task | Time | Tokens | Cost (list price) | Largest steps |
| --- | --- | --- | --- | --- |
| 169 cafe positions | 14 min 24 s | 410,279 | $2.30 | fixing review notes $0.65, writing tests $0.63, build $0.59, review $0.43 |
| 170 public data and reader | 21 min 40 s | 395,978 | $2.22 | writing tests $0.76, fixing review notes $0.53, build $0.51, review $0.41 |
| 171 map model | 8 min 53 s | 249,107 | $1.40 | writing tests $0.56, build $0.48, review $0.35 |

Per opportunity so far:

- **Public map (8), in progress: $6.99** of its $40 cap (mapping $0.54,
  planning $0.54, 3 tasks $5.91); 10 of 12 tasks used.
- **Data viewer (24), closed: $66.80** of its $100 cap.
- **By-source view (37), closed: $5.79** of its $25 cap.
- **Unlinked mention filters (39), closed: $7.03** of its $25 cap.
- **Scoring other ideas (28, 33 to 36, 38, 40 to 49, 51, 53 to 58):
  $11.95**, between $0.36 and $0.93 each.
- **Reports and tie-breaks: $7.99**, not tagged to an opportunity.
