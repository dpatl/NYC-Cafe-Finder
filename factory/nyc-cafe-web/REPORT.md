# Factory report: NYC Cafe Finder front end (`nyc-cafe-web`)

Dated 2026-12-09 (sixth report today). It covers the unattended pass from
20:18 to about 20:35 UTC: no new ideas scored or planned, nothing newly
approved, and one task built and merged (172, the public cafe profile).
Numbers were read live from Supabase at about 20:35 UTC.

## 1. Where the product stands

**There is still no public app.** What exists is the data viewer, for you
only, on your own computer (`npm --prefix web run viewer`): a cafe list, a
cafe page with quotes and sources, a Conflicts page and an Explore chart. It
has not changed this pass.

**The public map (opportunity 8) has its groundwork, but no page yet.**
Four building blocks are merged (tasks 169 to 172). The app now:

- reads each cafe's map position;
- builds a "public" copy of the data with no phone numbers, full post text
  or match scores, and reads it with the public ("anon") key only;
- knows which cafes go on the map (work-friendly by default, "show all"
  switch) and the page address (`/map?show=all&cafe=<id>`);
- **new this pass:** builds the text of a cafe's public detail panel: each
  attribute (wifi, noise and so on) shown only if at least one confirmed
  quote with a working source link backs it.

Progress on the four done criteria of opportunity 8: 1 (a public map page)
and 2 (work-friendly default with a toggle) need the map page; 3 (detail
panel with quotes) has its data part but no panel on screen; 4 (runs on the
public key only) needs the public-only site mode and a live check. The map
page waits on your choice of map library (section 2). Live data cannot show
on a public page until the pipeline project (`nyc-cafe-finder`) lets the
public key read rows (its opportunity 52): today the public key reads zero.

| What | Now | Previous report (17:20 UTC) |
| --- | --- | --- |
| Front end tasks merged | 20 | 19 |
| Tasks approved and waiting | 0 | 1 (172) |
| Tasks waiting for your approval or decision | 44 | 41 |
| Tasks blocked | 0 | 0 |
| Automated tests in `web/` (plus the 7-page smoke run) | 2,182 | 2,117 |
| Cost of opportunity 8 so far (list price, not a bill) | $9.74 of $40 cap | $6.99 |
| Opportunity 8 tasks worked (cap counts these) | 4 of 12 (13 planned incl. drafts) | 3 of 12 |

What the map would show on today's live data: 4,500 eligible cafes, 4,458
with a position; 269 of those are work-friendly (the default view).

The live data (kept by `nyc-cafe-finder`) has not changed since the previous
report; the last mention update was 2026-12-02.

- **Cafes:** 4,648. Sources: 20 creators, 168 documents.
- **Mentions:** 541 live (a "mention" is one post saying something about
  one cafe, with its quote). 266 are linked to a cafe: 126 confirmed and
  140 still marked for review. The public panel uses confirmed ones only,
  so at most 104 eligible cafes have a confirmed quote to show today.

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
- **Hosting.** Recommended: Vercel Hobby (free, no card; non-commercial
  use). Alternatives: Cloudflare Pages or Netlify free tiers. You would set
  the keys in the host's dashboard; the factory never handles them. Reply
  **"176: Vercel"** (or the alternative).
- **What the public key may read.** Opportunity 52 as written opens whole
  tables, and the public key is visible to anyone, so anyone could read
  cafe phone numbers, full post text and all identity checks. Recommended:
  limit it to the columns the public page uses. Reply **"52: public columns
  only"** or **"52: whole tables are fine"**.

**3. Heads-up on opportunity 8's task cap (no action needed yet).** 4 of
its 12-task cap are worked; it has 13 tasks in all, 9 of them drafts (173 to
181). If you approve every draft, the factory will stop at 12 and ask; to
avoid that, you can also reply **"raise the task cap on opportunity 8 to 16"**.

**4. One decision on the new follow-ups from task 172:**
- **179**: when a post has no quote for a specific attribute, the panel
  currently falls back to the post's general quote (as your owner page
  does). On a public page that can put a sentence about coffee under
  "noise". Reply **"approve 179"** to require a quote for each attribute,
  or **"reject 179"** to keep the fallback.

**5. Plain approvals.** New this pass: **"approve 180, 181"**:
- **180** drop duplicate quotes (same source and same text) so they do not
  fill 2 of the 3 places.
- **181** tidy-up: one shared "is this text empty" helper instead of two
  copies.

Carried over: **"approve 177, 178"** (re-check rounded numbers in the sample
data; stop with a clear message when the public key can read only some
tables), **"approve 166, 167, 168"** (unlinked mentions filters),
**"approve 159, 160, 161, 162"** (by-source view), and four groups from the
data viewer: **"approve 151 to 156"**, **"approve 145 to 150"**, **"approve
137, 138, 139, 141 to 144"**, **"approve 113, 114, 115, 124 to 127"**. Only
9 more fit under opportunity 24's 20-task cap; to approve more, also reply
**"raise the task cap on opportunity 24 to 40"**.

**6. Do the first live run of the viewer** (carried over; only you can).
Copy `web/.env.example` to `web/.env.local`, fill in `SUPABASE_URL` and
`SUPABASE_SERVER_KEY`, set `CAFE_DATA_SOURCE=supabase`, run
`npm --prefix web run viewer`. You should see "live" and 4,648 cafes. If it
fails, reply with the one-line message on screen (it never shows the key).

**7. Two older drafts need a decision** (carried over):
- **Task 123**, Reddit comment links in the sample data. Reply **"123: keep
  the links"** or **"123: strip the links"**.
- **Task 140**, two posts tied for the newest date. Reply **"140: option
  b"** (show the tie) or **"140: keep as is"**.

**8. A setting only you change** (carried over). `checks` in
`factory/nyc-cafe-web/config.json` is empty, so the factory runs the checks
by hand. Proposed: `npm --prefix web run lint`, `npm --prefix web run
typecheck`, `npm --prefix web test`. Reply **"set the checks as
proposed"**.

## 3. Recent changes

Newest first. Tasks 169 to 171 are described in the previous report (PRs
#119 to #121).

### Task 172: the public cafe profile

- **What changed.** A new building block,
  `web/src/lib/public/profile.ts`, turns the public data into what a cafe's
  detail panel will say: name, address, borough, category, website,
  whether it is work-friendly, and each attribute that has at least one
  quote, with up to 3 quotes each (newest first) and their source links.
  It shows nothing on screen yet; task 174 draws the panel. Your owner
  pages are unchanged. Merged 2026-12-09 20:30 UTC.
  [PR #123](https://github.com/dpatl/NYC-Cafe-Finder/pull/123), 2 files.
- **Why.** Opportunity 8, done criterion 3: the panel must show each
  attribute with at least one quote and source link, and never a claim
  without one.
- **How it was tested.** 7 acceptance criteria, in brief: a "fast wifi"
  quote with its link shows under wifi; an attribute whose only quote is
  empty or has an unsafe link (`javascript:`, `data:`, relative) is left
  out; quotes from matches still under review never appear; an unknown or
  excluded cafe gives nothing; 5 quotes give the newest 3, undated last;
  every attribute of every sample cafe has a quote with a link; no score,
  phone or conflict field anywhere in the output.
  - 65 new tests, plus a sweep over about 120 made-up cafes shaped like the
    live data; 2,182 tests in total plus the smoke run, all passing.
  - The test writer checked the tests against a throwaway version of the
    code and 8 deliberate bugs; all 8 were caught.
  - Real data: the live mentions were sampled read-only (266 linked, 140
    under review); no empty quotes or unsafe links exist live today, so
    those cases are tested with made-up data.
  - Code review: PASS on the first round. One small note (a comment did
    not say that attribute values cover only the shown quotes), fixed
    before merge. No screen changed, so no usability check.
- **Effect on data.** None. The app only reads.
- **Known gaps.** Draft follow-ups 179 (general-quote fallback), 180
  (duplicate quotes) and 181 (shared helper). In the sample data only 8 of
  39 cafes have quotes; more depends on pipeline work (`nyc-cafe-finder`
  opportunities 9 and 21).

## 4. Up next

No task is approved, so the next pass builds nothing until you reply.

1. **Tasks 173, 174, 175** after your map library choice: the map itself
   (clusters, click a cafe; tested with the library faked, no key in the
   tile address, "OpenStreetMap" credit shown), the `/map` page with the
   toggle and the detail panel from task 172 (no owner-only words or links
   on it), and a public-only site mode that hides your owner pages and
   refuses the private key.
2. **Tasks 177 to 181** if approved: small fixes, each with 2 or 3
   criteria (for example, two identical quotes give one; a third distinct
   quote still shows).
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
| 12-09 12:18 to 13:15, 3 runs: evaluate 53 to 55, plan 39, build 163 to 165, report | about 54 min | 1,497,942 | $8.39 |
| 12-09 16:17 Evaluate opportunities 56 to 58 | 1 min 52 s | 201,662 | $1.13 |
| 12-09 16:20 Map and plan opportunity 8 | 7 min 53 s | 193,548 | $1.08 |
| 12-09 16:28 Build 169, 170 and 171, report | 48 min 33 s | 1,179,517 | $6.61 |
| 12-09 20:18 Build 172 | 12 min 9 s | 366,327 | $2.05 |
| **Total** | about 9 h 30 min | 13,030,980 | **$109.32** |

The 16:28 figure now includes its report ($0.70). The 20:18 figure
excludes this report, which is still being written.

Inside the 12-09 20:18 run, task 172 (12 min 9 s, 366,327 tokens, $2.05):
writing tests $0.62, fixing the review note $0.52, build $0.51, review
$0.41. Checks and merge are run by the orchestrator and not counted.

Per opportunity so far:

- **Public map (8), in progress: $9.74** of its $40 cap (mapping and
  planning $1.08, 4 tasks $7.96, report $0.70); 4 of 12 tasks worked, 13 planned.
- **Data viewer (24), closed: $66.80** of its $100 cap.
- **By-source view (37), closed: $5.79** of its $25 cap.
- **Unlinked mention filters (39), closed: $7.03** of its $25 cap.
- **Scoring other ideas (28, 33 to 36, 38, 40 to 49, 51, 53 to 58):
  $11.95**, between $0.36 and $0.93 each.
- **Earlier reports and tie-breaks: $7.99**, not tagged to an opportunity.
