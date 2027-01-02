# NYC Cafe Finder: data viewer

The front end of NYC Cafe Finder (factory project `nyc-cafe-web`). The first
build is a data viewer for the owner. It is **read-only** (it never writes to
the database) and **local only** (it runs on your machine; it is not deployed
and has no login).

Stack: Next.js (App Router), TypeScript (strict), Tailwind CSS, shadcn/ui,
Recharts.
Built and checked with Node 22 and npm 10.

The [cafe score proposal](docs/cafe-score.md) is waiting for the owner; no code computes a score yet.

## Run the viewer

One command, from the repository root:

```sh
npm --prefix web run viewer
```

It installs the dependencies and starts the app at http://localhost:3000.
No key or environment variable is needed (see [Live mode](#live-mode) to read
the live database).

## What each page answers

| Page                | The question it answers                                        |
| ------------------- | -------------------------------------------------------------- |
| `/`                 | Which cafes can I work from, given what I need and where?      |
| `/cafes`            | What is each cafe marked as, and which cafes match a filter?   |
| `/cafes/<id>`       | Can I work at this cafe, and how do I get there?               |
| `/admin/cafes/<id>` | Why is this cafe marked the way it is: which quotes, which     |
|                     | sources, which mentions?                                       |
| `/conflicts`        | Where does the evidence disagree, doubt a match, or contradict |
|                     | older evidence?                                                |
| `/explore`          | How do cafes or mentions break down by a field, and which      |
|                     | rows sit behind a bar?                                         |
| `/map`              | Where are the work-friendly cafes (or all cafes), and what do  |
|                     | the quotes say about one of them?                              |
| `/admin/design`     | What do the colours and shared parts look like? (not linked)   |

Each page is described in detail further down.

## The app never writes

The viewer is read-only: no code under `src/` or `scripts/` inserts, updates,
upserts, deletes or calls a database function, and none hard-codes the
service role. A guard in `npm test` (`src/guards.test.ts`) fails if such a
call appears, and a second guard fails if a tracked file under `web/` holds
something shaped like a key, a token or a Supabase project host, or if any
`.env*` file other than `.env.example` is tracked.

## Checks

Set up once, from the repository root:

```sh
npm --prefix web ci
```

Then the three checks:

```sh
npm --prefix web run lint
npm --prefix web run typecheck
npm --prefix web test
```

- `lint`: ESLint with zero warnings allowed, then `prettier --check .`.
- `typecheck`: `tsc --noEmit`.
- `test`: Vitest with React Testing Library (jsdom), run once, then the smoke
  run below.

`npm --prefix web run build` makes a production build; it also needs no
environment variables. `npm --prefix web run format` applies Prettier.

These checks run only in factory runs for now: there is no CI job for `web/`
yet (CI under `.github/` belongs to the pipeline project). Until one exists,
run them yourself before relying on a change.

## Smoke run

```sh
npm --prefix web run smoke
```

`scripts/smoke.mjs` runs `next build`, starts `next start` on a free port with
`CAFE_DATA_SOURCE=fixture` and with `SUPABASE_URL` and `SUPABASE_SERVER_KEY`
removed from its environment, then fetches each page and checks its status
and one expected text:

| Page                                                  | Must                                          |
| ----------------------------------------------------- | --------------------------------------------- |
| `/`                                                   | stay at `/`, be 200, contain its heading      |
| `/?q=quiet+cafe+with+outlets+in+Williamsburg`         | be 200 and contain "No cafes match"           |
| `/?with=wifi`                                         | be 200 and contain "Devocion"                 |
| `/?view=map&page=2`                                   | be 200 and contain the home heading           |
| `/cafes`                                              | be 200 and contain "cafes"                    |
| `/cafes/739`                                          | be 200 and contain the cafe's name,           |
|                                                       | "Directions" and "Reports vary on outlets"    |
| `/cafes/999999`                                       | be 404 and contain the not-found heading      |
| `/admin/cafes/739`                                    | be 200 and contain the cafe's name, "outlets" |
| `/admin/cafes/999999`                                 | be 404 and contain the not-found heading      |
| `/conflicts`                                          | be 200 and contain the three tab labels       |
| `/explore`                                            | be 200                                        |
| `/explore?rowSet=mentions&groupBy=attribute&bar=wifi` | be 200 and contain "wifi:"                    |
| `/map`                                                | be 200, contain "work-friendly cafes" and     |
|                                                       | "show all"                                    |
| `/map?show=all&cafe=739`                              | be 200, contain the cafe's name and "close"   |
| `/admin/design`                                       | be 200 and contain "Design samples"           |

It prints the address it used, stops the server whether the pages pass or
not, and exits non-zero if any page fails. No browser is needed. The UX check
starts from this run. A `.env.local` is still read by Next.js, but the forced
`CAFE_DATA_SOURCE=fixture` wins over it.

## Settings

`.env.example` names every variable, with no values. To change one, copy the
file to `.env.local` (ignored by git) and fill it in there. Never commit a real
value.

| Variable              | Meaning                                                     |
| --------------------- | ----------------------------------------------------------- |
| `CAFE_DATA_SOURCE`    | `fixture` (the default) or `supabase`                       |
| `SUPABASE_URL`        | Project URL; only for the `supabase` source                 |
| `SUPABASE_SERVER_KEY` | Server-side key; only for the `supabase` source, never sent |
|                       | to the browser                                              |

`CAFE_DATA_SOURCE` is read by the data layer (`src/lib/data/`) and chooses the
mode.

### Fixture mode

The default: `CAFE_DATA_SOURCE` unset, empty or `fixture`. The viewer reads
the committed snapshot `fixtures/dataset.json`, so no key is needed; the
checks, the smoke run and the UX check all use it. How the snapshot was taken,
and how to regenerate it, is in [fixtures/README.md](fixtures/README.md).

### Live mode

Reads the live database instead of the snapshot, still read-only:

1. Copy `web/.env.example` to `web/.env.local` (ignored by git).
2. In `.env.local`, fill in `SUPABASE_URL` and `SUPABASE_SERVER_KEY`. The key
   must be a server-side key that may read the tables: every table has
   row-level security with no policies, so a publishable (anon) key reads no
   rows, and the viewer then stops with a message saying so.
3. In the same file, set `CAFE_DATA_SOURCE=supabase`.
4. Run the same one command: `npm --prefix web run viewer`.

The footer of the owner's pages then says "live" with the load time (it says
"fixture" in fixture mode). The data is loaded once per server process; restart the viewer to see
newer rows. A missing variable, a rejected key or a row that does not match the
schema is shown on the owner's pages (for example `/cafes`), naming the variable
or table, never the key. On `/` the visitor sees the plain message and the
detail goes to the server log.

How it reads: `src/lib/data/supabase-source.ts` loads `cafes`, live
`cafe_mentions` (`superseded_at is null`), `documents`, `content_creators` and
pending `cafe_match_reviews` that have a `candidate_cafe_id`, with explicit
column lists (never `documents.body`, `raw_meta` or `cafes.phone`), 1,000 rows
at a time ordered by `id`. `src/lib/data/readonly-client.ts` is the only file
that imports `@supabase/supabase-js`, and its one function, `selectAll`, can
only issue SELECTs.

## How pages read data

`/cafes` is the first page that calls `getDataset()`. Two choices were made on
purpose, and later data pages should follow them (`/admin/cafes/<id>` does):

- **Rendered on each request, not at build time.** The page sets
  `export const dynamic = "force-dynamic"`. The build never reads the data, so
  `npm run build` passes whatever `CAFE_DATA_SOURCE` holds, including a wrong
  value, and the dataset is not frozen into the build. The running server loads
  the dataset on the first request and keeps it until it stops; restart the
  viewer to pick up a new fixture or setting.
- **A data source problem is shown by the page itself.** The page catches
  `DataSourceError`. An owner page renders its message (`DataSourceProblem`), so
  the owner reads the real message under `next dev` and under `next build` +
  `next start` alike. A visitor's page (`/`, `/cafes/<id>`) shows a plain
  message (`PublicDataProblem`) and the detail goes to the server log (in a
  production build it is never sent to the browser; `next dev` replays server
  logs to the browser console). A
  production server hides the message of any error that reaches
  `src/app/error.tsx`, so that page is only the fallback for unexpected
  failures, which the cafe page does not catch. It too words itself by the path.

## Home search (`/`)

A map that fills the window, a search bar floating on it and a list of cafes in
a sheet (below 900px) or a side panel (from 900px). There is no site header or
footer; a quiet "Owner" link ends the list. It reads `getDataset()` and keeps
only the public columns (`toPublicDataset`); it shows confirmed facts, never
quotes, sources or conflicts. The search is in the address, `/?q=<search>`
(only the first 200 characters of `q` are read), and the search form and the
list work without scripts. Old links with `view` or `page=` still open the
home; both are ignored. No AI reads the search: it looks for these words.

**Near me.** The last chip of the row asks the browser for your location, only
when you press it or send a search that says "near me" (an address with "near
me" in it asks nothing on load). The map moves there at zoom 15 and draws a "you
are here" dot; the list follows as with any move. The chip is on while the map is
centered there, and a press after you have moved centers it again. After a
request that fails, the chip stays off until one succeeds. It waits at
most 10 seconds. When the location is refused, not found, too slow, not available
(a page that is not https or localhost) or outside New York, the map stays and one
line says so and that you can search a neighborhood instead. The location is kept
in the tab's memory only: it never goes into the address, storage, cookies, logs
or a request to our server. Moving the map there loads the map tiles of that area
from OpenFreeMap, as any pan does. No distances or walking times are shown.

**Filter chips.** Wi-Fi, Outlets, Quiet and Open now stand under the search bar
(right of it from 900px). What the typed search says beyond them (a place, a
name, "Laptop friendly", "Seating") is a chip that stands first; pressing it
removes its words. The words of a search light the fixed chips too. A chip turns
on only cafes where its subject is confirmed; others may have it too, and the
list says so. No cafe has opening hours yet, so "Open now" filters nothing and
the list says that. Filtering happens in the browser, with no page load: the
pins and the list are always the same cafes. The address keeps the state,
`/?q=<search>&with=wifi,outlets,quiet,open`. A new search adds a history entry
and keeps the tapped chips; a chip replaces the entry. Back, Forward, a reload
and a shared link give the same state, also in the server's HTML. Only a search
that names a place or a cafe moves the map; a chip never does. Without scripts
the chips are hidden and the form still works.

The map (`src/components/home/home-view.tsx`) opens around Union Square and the
East Village (`OPENING` in `src/lib/home/opening.ts`, zoom 15) and does not ask
for the location on load. Every matching cafe with coordinates is a pin, and a pin tap
opens `/cafes/<id>`. A search that names a place or a cafe moves the map to fit
its matches; any other leaves the map where it is. Without WebGL the map says so
and the list still works. The map needs scripts. It pans and zooms but cannot be
turned or tilted by hand (touch, mouse or keys), so that the list holds no cafe
that is off screen.

**The list follows the map.** Every matching cafe with coordinates is in the
list while it is in the uncovered part of the map, best first (not by distance),
and the list changes when a pan or zoom ends. The search bar, the side panel and
the sheet cover the map, and on a phone the chip row does too (where the half
sheet leaves less than 24px under the chips, their share gives way, down to the
search bar); a sheet opened to full keeps the list it had. Below
900px the map credit is folded into an "i" button at the bottom right of the
uncovered map; a pin under that button is not in view. The
header says how many cafes are in view ("N in view"), also those inside a
cluster; with a filter or a search on it says "N matches" (those in view) and
what is on. "Open now" alone filters nothing, so the header stays "Cafes nearby"
and "N in view". 30 rows are shown, and "Show 30 more" adds the next ones. When
the cafes in the list change, it goes back to its top. A cafe without
coordinates is never in view: when a search matches some, a line says how many
are not on the map and a button shows them.

**Few or none in view.** With a filter on (Wi-Fi, Outlets, Quiet, or a place,
name or other chip of the search) and 0, 1 or 2 cafes in view, the list offers
ways to more, under the rows:

- "Show the nearest N": fits the map to the matches nearest its middle (at most
  5, those in view included). It is offered when some are elsewhere, and the
  chips stay on. With none in view the list says "No matches here."
- "Drop Wi-Fi (12)", one for each filter that would add cafes, at most 3, most
  first: turns that filter off, also a word of the search, without moving the
  map. The number is what will then be in view. "Open now" is never offered.
- When nothing matches anywhere the list says "No cafes match this search." and
  offers the drops and "Clear all": every filter off and the box empty; the map
  stays. It is a link to `/`, so it works without scripts.

With no filter on and no cafe in view it says "No cafes here." and "Back to New
York cafes" returns the map to the opening area. "Show the nearest", the drops,
"Back to New York cafes" and the two "here" messages need the map. After a
button the focus is on the list's heading.

Until the map has said what it shows (no scripts, no WebGL, still loading) the
list is all matches of the search, or with no search the cafes of the opening
area (within 0.007 degrees of latitude and 0.011 of longitude). "Show 30 more"
needs scripts.

A cafe opens over the same map (see below), so Close and Back return to the
list as it was left: the search, the chips, the sheet position, the rows and
their scroll, and the map where it stood, also after panning at the cafe. All
of that is kept in the tab's memory, never in the address or any storage, so
a reload opens the default area.

| You type                                                  | It means                      |
| --------------------------------------------------------- | ----------------------------- |
| a neighborhood or borough, such as "Williamsburg" or "bk" | only cafes there              |
| quiet, quieter, silent, peaceful, calm                    | wish: quiet                   |
| outlet(s), plug(s), power, socket(s), charging            | wish: outlets                 |
| wifi, wi-fi, internet, wireless                           | wish: Wi-Fi                   |
| laptop(s), work, working, study, studying, remote work    | wish: laptop friendly         |
| seating, seat(s), spacious, roomy                         | wish: seating                 |
| near me, nearby, close to me, around me                   | the Near me chip              |
| open now                                                  | the Open now chip (no hours)  |
| "no", "not" or "without" before a wish                    | ignored, and the page says so |
| any other word                                            | part of a name or address     |

Each row is one link to the cafe's sheet, with its name, neighborhood (else
borough), a summary line when there is one and an icon for each of Wi-Fi,
outlets and quiet that is confirmed. What is not known is left out. A word such
as "cafe", "with" or "good" says nothing. Name words that match no cafe are left
out, and a line at the top of the list says so. A line there also says when no
matching cafe is confirmed for a wish.

**Matching and order.** The place and every wish filter: a cafe matches when
each wish that is on is confirmed "yes" for it. Name words narrow the matches
when a cafe there has them all. Cafes with confirmed evidence or marked work
friendly come first, then cafes with only unconfirmed mentions, then the rest;
within each group ties go to work friendly, then more things confirmed, more
confirmed mentions, then the name.

## The public cafe sheet (`/cafes/<id>`)

What a visitor sees for one cafe (task 461): a sheet over the map that `/`
shows, never a quote, source, count or conflict. `/` and `/cafes/<id>` share the
layout `src/app/(map)/layout.tsx`, so a row or a pin opens the cafe without
loading the map again, and the address also works when opened directly, with no
site header or footer. `cafeSheet` (see "Cafe sheet" below) decides what is said.

The sheet takes the list's place: below 900px at half, only as high as its
content needs (at most 602px), and from 900px the 408px side panel. The search
bar and chips are hidden while a cafe is open. The map moves so that the cafe is
in the middle of the part the sheet leaves uncovered, at its present zoom but at
least 15, and marks its pin, also when a filter leaves the cafe out. A cafe
without coordinates has no pin and the map does not move.

Top to bottom (task 463), a part with nothing to show being left out with its
heading:

- A photo, when there is one, with its credit, and Close on top of it.
- The name (the page's one `h1`) and area. No score is shown: none is approved.
- The summary, one to three sentences in one paragraph.
- "Directions" (Google Maps) and "Website", or Directions alone at full width.
- "What people like" and "What people complain about", one row per point. A like
  about Wi-Fi, outlets or quiet has its icon, any other a check; a complaint has
  a dash.
- "Good to know", what is left, so nothing is said twice.
- One quiet line: "Not enough info yet for a summary." when there are facts but
  too little for a summary (see "Cafe summary"), or "Not enough info yet to say
  what it is like to work here." when nothing is known.
- "Hours", when opening hours are stored: one line per stored part, worded as
  stored.
- "Work-friendly cafes nearby", only for a cafe with no work facts: up to three
  rows, each with name, area, distance and the confirmed Wi-Fi, outlets and quiet
  icons. A row opens that cafe in the same sheet, replacing the history entry
  (which cafes: "Cafe sheet", below).
- "Address", with an "Open in Apple Maps" link.

At peek only the name and area show. Links to other sites open in a new tab.
Close is a link to the list with its search, so it works without scripts; the map
itself needs them.

A cafe with a row in the dataset's `photos` section (two absolute `http` or
`https` addresses and a credit) has that photo at the top of the sheet, 150px
high on a phone and 212px in the side panel, filled and cropped around its
middle, with the credit under it linking to its source. The browser loads it
straight from its address, without a referrer; the app never downloads or stores
it. A photo that fails to load is removed with its credit (this needs scripts).
No real cafe has hours or a photo yet.

**History.** Opening a cafe from the list adds a history entry. Going from one
open cafe to another (by a pin) replaces it, so one Back from any cafe leads to
the list; Back does not step through cafes. Close goes back in history when the
entry before is the list, so Forward opens the cafe again. Otherwise (an address
opened directly, a reload, a link from an owner page) Close replaces the address
with `/`: the map stays around the cafe and the list shows the cafes in view
there, without leaving the site or loading the page again. After a direct link,
Back leaves the site. Back and Close restore the list, its scroll, the sheet
position and the map as they were before the cafe was opened.

**Keyboard and focus.** Escape closes the cafe when the focus is in the sheet or
on the map, not while a menu or a text field uses Escape. Opening a cafe moves
the focus to its name, the `h1`; a direct link does not move it. After Close or
Back the focus is on the cafe's row, or on the list's heading when that row is
not drawn (or the sheet is at peek). The list takes no focus and is not read
while a cafe is open. From one cafe to another the sheet keeps its height (peek
becomes half) and starts at the top.

An unknown, match-excluded or badly written id is "not found". Query parameters
are ignored. The title is "<name> | NYC Cafe Finder", and the description is
made of the name, the address and the facts.

## The cafe list (`/cafes`)

Everything the list shows is decided by the URL, so any view can be linked or
bookmarked. Unknown parameters and values are ignored.

| Parameter       | Values                                                    |
| --------------- | --------------------------------------------------------- |
| `q`             | Text found in the name or address, ignoring case          |
| `borough`       | An exact borough, or `(none)` for cafes without one       |
| `category`      | An exact category, or `(none)` for cafes without one      |
| `work_friendly` | `yes` or `unset`                                          |
| `match_exclude` | `generic_name`, `not_a_cafe` or `none`                    |
| `evidence`      | `with` or `without` (at least one matched live mention)   |
| `conflict`      | `any` (has a conflict), `attribute_disagreement`,         |
|                 | `identity_doubt`, `newer_contradicts_older` or `none`     |
| `sort`          | `mentions` (the default: most first, then name) or `name` |
| `page`          | 1-based, 50 cafes a page; a bad value shows a valid page  |

Each name links to `/admin/cafes/<id>`, the cafe's detail page. Under the
name, a cafe the map shows (`match_exclude` empty and both coordinates set) has a
"Show on map" link to `/map?cafe=<id>`; excluded cafes and cafes without
coordinates have none, so the link never lands on "Cafe not found".

## The cafe detail page (`/admin/cafes/<id>`)

One cafe: its three marks and what stands behind each, then every quote
collected about it with a link to the source. It follows the two rules of
"How pages read data". `cafeDetail(dataset, id)` in `src/lib/cafes/detail.ts`
is the pure function behind it.

| Part              | What it shows                                              |
| ----------------- | ---------------------------------------------------------- |
| Marks             | Category, work friendly and match exclude; a null mark     |
|                   | reads "not set". The exclusion reason sits under its mark. |
|                   | Beside the category: "no recorded evidence; from place     |
|                   | data (`<source>`)", because the data holds no per-field    |
|                   | provenance for it                                          |
| Why work friendly | The quotes for the work attributes (`WORK_ATTRIBUTES`:     |
|                   | laptop friendly, wifi, outlets, seating, noise, laptop     |
|                   | policy, time limit)                                        |
| Other attributes  | Every other attribute, one card per attribute key          |
| Mentions          | Each matched mention: the name as written, match status,   |
|                   | score as "NN / 100" (as stored, never rescaled), the rule  |
|                   | in plain words (its raw name small beside it), and a table |
|                   | of candidates (name, name score, distance)                 |

Beside the address, a "Show on map" link (the list rows' `ShowOnMapLink`)
opens `/map?cafe=<id>`. A cafe the map does not show (match excluded, or
without both coordinates) has no link.

Each quote shows the attribute, its value (`true` as "yes", a list as
"cozy, dim"), the source type, the creator (else the account), the published
date in UTC, the sentiment and an "Open source" link that opens in a new tab.
Only an `http` or `https` address becomes a link; anything else reads "no
usable source link". A missing date, creator or sentiment is said in words
rather than left blank.

Above the evidence, two links choose its layout, and the choice lives in the
URL (`view`):

| Link         | Address                         | What the evidence shows              |
| ------------ | ------------------------------- | ------------------------------------ |
| By attribute | `/admin/cafes/<id>` (no `view`) | "Why work friendly" and "Other       |
|              |                                 | attributes", as described above      |
| By source    | `/admin/cafes/<id>?view=source` | One card per source document, newest |
|              |                                 | first, undated last                  |

Only `view=source` (the first value, exactly) picks "By source"; any other
value or none is "By attribute". The current link carries
`aria-current="page"`. Each "By source" card is headed by the document title
("Open source" when it has none), then the source type, the creator (else the
account), the date and exactly one "Open source" link (or "no usable source
link"). Under it each distinct quote appears once (whitespace aside, compared
exactly), with every attribute and value it supports and its sentiments. The
marks, the conflicts panel and the Mentions section are the same in both
layouts; the empty states show no links.

Choices made where the task left room:

- **A cafe with no mentions** shows its marks and "No evidence collected for
  this cafe yet", with no Mentions section.
- **A cafe whose mentions carry no attributes** is not that empty state: the
  cafe was mentioned, there is just nothing to quote. It shows "No quotes to
  show" and the Mentions section.
- **A null category** has no mark to explain, so the note reads "no category
  in place data (`<source>`)" instead of the "no recorded evidence" wording.
- **Only the canonical id is an address.** `/admin/cafes/739` opens the
  cafe; `/admin/cafes/0739`, `/admin/cafes/739.0`, `/admin/cafes/+739` and
  anything else that is not plain digits without a leading zero show "not found", as an unknown id does.
  `/cafes/<id>` follows the same rule.

## Conflicts (`src/lib/conflicts/`)

`computeConflicts(dataset)` is a pure function that finds three kinds of
conflict. The lists and thresholds it uses are in `config.ts`. Where the
viewer shows them is under "Where conflicts are shown" below.

| Kind                      | Meaning                                                 |
| ------------------------- | ------------------------------------------------------- |
| `attribute_disagreement`  | The matched mentions of one cafe give two or more       |
|                           | values for a comparable attribute                       |
| `newer_contradicts_older` | In such a disagreement, one value has the most recent   |
|                           | source                                                  |
| `identity_doubt`          | A mention's match is doubtful (`low_score`,             |
|                           | `close_candidates`, `sources_disagree`), or the cafe is |
|                           | the candidate of a pending match review                 |

Values are compared literally after trimming and lower-casing (booleans as
"yes"/"no", numbers as text), so near synonyms such as "available" and "good"
are reported for the owner to judge. A blank value is ignored. Attributes
outside `COMPARABLE_ATTRIBUTES` are never compared.

Each value is dated by the latest `published_at` among the sources that say
it. Three cases the rule had to settle:

- **One value dated, the other undated: no newer/older result.** An undated
  source could be from any time. When two dated values do differ, a further
  undated value is still listed as older, with no date.
- **Two values tied for the latest date beside an older third: no newer/older
  result.** No single value is the newest. The disagreement is still reported.
- **Dates are compared as exact instants.** The same moment written with two
  UTC offsets is an equal date; two different times on the same day are not,
  and the later one is newer. A timestamp with no offset is read as UTC, and a
  date that cannot be read counts as missing.

## Where conflicts are shown

The rules above are only read here, never restated; the wording lives in
`src/components/conflicts/wording.ts`.

- **`/cafes`** has a "Conflicts" column with one badge per kind (a cafe with
  none reads "none") and the `conflict` filter. In its menu "All cafes" clears
  the filter and "Any conflict" keeps the cafes that have one.
- **`/admin/cafes/<id>`** shows a "Conflicts" panel above the evidence when the cafe
  has a conflict, and nothing otherwise. Each attribute in dispute lists its
  values side by side with their quotes, dates and source links. With a
  newer/older result the sides are labelled "Newer" and "Older" with the date
  of their latest source, newer first. Identity doubt is worded per mention
  ("Low match score 54.55 / 100", "2 candidates within 10 name-score points")
  and per cafe ("3 pending source match reviews").
- **`/conflicts`** has a tab per kind with the number of cafes, the cafes of
  the open tab with a one-line summary, on the identity-doubt tab the mentions
  matched to no cafe (50 a page), and "How conflicts are decided", which is
  rendered from `config.ts`.

| `/conflicts` parameter | Values                                         |
| ---------------------- | ---------------------------------------------- |
| `tab`                  | `attribute_disagreement` (the default),        |
|                        | `identity_doubt` or `newer_contradicts_older`  |
| `page`                 | Page of the unmatched mentions, 1-based; a bad |
|                        | value shows a valid page                       |
| `rule`                 | Keep unmatched mentions with this match rule   |
|                        | (`match_reasons.rule`); one not in the list is |
|                        | ignored                                        |
| `source`               | Keep unmatched mentions from this source type  |
|                        | (`video`, `reddit`, `blog`); one not in the    |
|                        | list is ignored                                |
| `hide`                 | `no_candidates` hides mentions whose rule is   |
|                        | `review_no_candidates`; other values are       |
|                        | ignored                                        |
| `sort`                 | `as_listed` (the default) or `score` (match    |
|                        | score, highest first, unscored last)           |

`rule`, `source`, `hide` and `sort` apply only to the unmatched mentions of the
identity-doubt tab. The form above that list sets them and returns to page 1;
Previous and Next keep them. The menus count over the whole list, so a count
never changes with the filters chosen.

Choices made where the task left room:

- **Many pending reviews.** One live cafe has 3,529. The panel always shows
  the full count and lists the first 20, with a line saying so.
- **An undated value beside a newer one** is shown and marked "Undated", not
  "Older": its source could be from any time.
- **Sources that disagree on the place** are described by what they disagree
  on ("Sources give different addresses for this place"), not by a rule name.
- **A cafe that mentions or reviews point at but that is not in the loaded
  data** is counted on its `/conflicts` tab and listed there by id, without a
  link, so a tab's count always equals the length of its list. `/cafes` lists
  only cafes in the data, so its filter can show fewer.
- **The Conflicts column** sits after the two mark columns (Work friendly, Match
  exclude), before the mention count.

## Explore (`/explore`)

A chart of counts over the cafes or the mentions, and the rows behind a bar.
The numbers come from the breakdown engine (`src/lib/breakdown/`); the page
adds nothing to its rules. All state is in the URL, so an address can be
reloaded or shared:

| `/explore` parameter | Values                                                    |
| -------------------- | --------------------------------------------------------- |
| `rowSet`             | `cafes` (default) or `mentions`                           |
| `groupBy`            | A field of the row set; default `borough`                 |
| a field's key        | A filter value, repeated once per value (`source=reddit`) |
| `bar`                | The bucket whose rows are listed under the chart          |
| `page`               | Page of those rows, 50 a page; default 1                  |

The server reads `EXPLORE_ROWS_PAGE_SIZE` on each request: a whole number
from 1 to 50 lowers the rows page size, anything else keeps 50. It is for
tests only, set only by the browser tests so a fixture bucket spans pages;
never set it for the viewer, and it is in no `.env` file.

- **Controls.** "Rows" switches between cafes and mentions, "Group by" picks
  the field (borough, category, work friendly, match exclusion for cafes;
  borough, category, source, sentiment, attribute, match status for mentions),
  and each field has a row of checkboxes. Values ticked in one field are
  alternatives; fields combine with AND. A filter offers every value of its
  field, whatever the other filters are. A tick or a new grouping shows at
  once, and the page neither scrolls nor moves the focus off the control.
- **Chart.** A Recharts horizontal bar chart, one bar per bucket with its
  count, 32px a row so it grows with the number of bars. Real values come
  first, largest first; `(none)` and `(unmatched)` are listed last and drawn
  dashed and muted, so the first bar is never "nothing". Each row is covered
  by a link named "<value>: <count>": a click anywhere on the row (the bar
  included) or Enter on the focused row goes to the same address.
- **Rows.** Choosing a bar adds `bar=<value>` and lists the rows under the
  chart under the heading "<value>: N rows". The bar's link ends in `#rows`,
  so the page scrolls to that heading; the focus moves to it only when it is
  on a bar link (a newly chosen bar). Beside the chart title a link
  "<value>: N rows below" goes to the same place. Cafes use the cafe list's
  table and its default order (most mentions first). Mentions show raw name,
  matched cafe or "unmatched", source type, sentiment, match status, score as
  stored ("47.06 / 100"), a quote (the attribute's own quote behind an
  attribute bar) and the source link.
- **What changes keep.** A filter change keeps the chosen bar and returns to
  page 1. A new grouping drops the bar. A new row set drops the bar and the
  filters, and keeps the grouping only if both row sets have it.
- **A `bar` that is not in the chart** (a typo, or a bucket the filters
  emptied) lists no rows and says so. Filters that match nothing show "No
  rows match these filters" and no chart.

## Map (`/map`)

A map of the cafes (task 174), local only like the other pages: it reads
`getDataset()` (the fixture by default) and keeps only the public columns
(`toPublicDataset`, `src/lib/public/data.ts`). The map itself is `PublicMap`
(`src/components/map/public-map.tsx`, MapLibre on OpenFreeMap tiles, no key),
loaded in the browser only by `src/components/map/map-view.tsx`.

| `/map` parameter | Values                                                          |
| ---------------- | --------------------------------------------------------------- |
| `show`           | `show=all`: every eligible cafe with coordinates; anything else |
|                  | (or none): only work-friendly cafes                             |
| `cafe`           | `cafe=<id>`: select that cafe and show its detail panel         |

- **Who is on the map.** Eligible means not excluded from matching
  (`match_exclude` empty); a cafe also needs both coordinates. The line above
  the map gives the count ("Showing 5 work-friendly cafes", "Showing all 42 cafes"),
  computed from the data, and the toggle link says what it switches to.
- **Detail panel.** The cafe's name, address and borough, its website when it
  is an http(s) address (a bare domain is not linked), and each attribute
  that has a quote from a confirmed mention: up to 3 quotes, newest first,
  with source, creator, date and a link to the source. It sits under the map
  on a phone and beside it on a wide screen. "Close" keeps the current view.
- **A cafe not on the work-friendly map.** `cafe=<id>` of an eligible cafe
  that is not work-friendly switches to the show-all view, so its marker and
  panel show. "Show work-friendly only" then drops `cafe`. An unknown or
  match-excluded id shows "Cafe not found" and selects nothing.
- **No owner-only content.** The page shows no match scores, conflicts or
  links to the other pages (the header nav is the layout's).

## Layout

| Path                        | What                                                     |
| --------------------------- | -------------------------------------------------------- |
| `src/app/layout.tsx`        | App shell: header, page frame and footer                 |
| `src/app/(map)/`            | `/` and the public cafe, `/cafes/<id>`, and the layout   |
|                             | with the map that they share                             |
| `src/app/*/page.tsx`        | One page per route: `/cafes`, `/conflicts`, `/explore`,  |
|                             | `/map`                                                   |
| `src/app/admin/cafes/[id]/` | The cafe detail page, `/admin/cafes/<id>`                |
| `src/app/globals.css`       | Design tokens (CSS variables) wired into Tailwind        |
| `src/app/error.tsx`         | Shown when a page fails, such as a data source problem   |
| `src/app/not-found.tsx`     | Shown for an unknown address or cafe                     |
| `src/lib/data/`             | Data layer: `getDataset()`, sources, derived rows        |
| `src/lib/cafes/`            | Cafe list query (`query.ts`: URL parsing, filtering,     |
|                             | paging) and cafe detail (`detail.ts`: `cafeDetail()`)    |
| `src/lib/conflicts/`        | Conflict rules: `computeConflicts()`, lists, thresholds  |
| `src/lib/breakdown/`        | Breakdown engine: `breakdown()`, `rowsBehind()`, URL     |
| `src/lib/search/`           | Home search: keyword parser, places and ranking          |
| `src/components/`           | `cafes/` (table, badges, filters, paging, and the        |
|                             | detail page's `EvidenceList` and `MentionMatchInfo`),    |
|                             | `conflicts/` (badges, the detail panel, the parts of     |
|                             | `/conflicts`), `explore/` (controls, chart, rows table   |
|                             | and URL helpers of `/explore`) and shared pieces such as |
|                             | `DataSourceProblem`                                      |
|                             | `shell/` holds the header, its nav links and the footer  |
|                             | `search/` holds the search form, chips, notes, results   |
|                             | (card, row, list) and page links of `/`                  |
| `fixtures/`                 | Committed snapshot the viewer reads by default           |
| `src/components/ui/`        | shadcn/ui primitives, restyled to use the tokens         |
| `DESIGN.md`                 | What the tokens mean and the rules for using them        |
| `design/mood-board/`        | Three candidate looks for the owner to compare (static)  |
| `design/v2-mockups/`        | Map-first v2 mockups for the owner to choose (static)    |
| [`design/v2/`](design/v2/)  | What a real browser showed of design system v2           |
| `tests/`                    | Vitest tests                                             |

Colours come from tokens only. A test fails on a hex literal, a literal
`rgb()`/`hsl()`/`oklch()` or a Tailwind palette class in `src/components` or
`src/app/**/*.tsx`.

## Cafe summary line

`src/lib/public/cafe-summary.ts` (task 362) is pure and client safe.
`cafeFacts(cafe, confirmedMentions)` lists what is known, one entry per subject,
with its values, label, tone, whether sources disagree and the mention and
document ids behind it. `summaryLine(cafe, facts)` words it, or returns null
when nothing can be said. No page shows it yet.

**Noun**, from the category: Coffee shop, Bubble tea shop, Tea shop, Bakery,
Bagel and donut shop, Matcha cafe, Juice bar. Anything else is Cafe.

**At most three facts and 70 characters**, in this order: vibe, laptops, seats
and kinds of seating, crowding, late opening, price. Noise, Wi-Fi, outlets and
food are added only when none of those is known, because a result row shows
them. Then items to order, time limit, bathroom, when to go and Wi-Fi password.

**Words.** Laptops, seats, noise, Wi-Fi and outlets use the labels of
`src/lib/search/wording.ts`. The rest:

| Fact                | Words                                                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Vibe (two at most)  | cozy, minimal, bright, dim, aesthetic, social, historic (before the noun); with plants, with music; good for studying |
| Seating kinds (two) | counter stools, a communal table, small tables, couches, outdoor tables, booths                                       |
| Crowding            | rarely crowded, moderately crowded, often busy, often packed                                                          |
| Late, price         | open late, not open late; low, mid-range or high prices                                                               |
| Food, bathroom      | no food, has pastries, light menu, full menu; has a bathroom, no bathroom, bathroom for customers only                |
| Tips                | try the (item), when to go: (text), (number)-minute time limit                                                        |
| Password            | Wi-Fi needs a password, no Wi-Fi password needed                                                                      |

**Choices.** A subject that sources disagree on is left out, and is said as
"reports vary on ..." only when there is nothing else. Busy and packed agree
(both crowded), as do all menus. Different times to go or items to order do not
disagree: one is used, the shortest. Bright with dim drops both, and a cafe
known only that way gets "reports vary on lighting". Items to order rank with
the minor facts, not as food. A text too long to fit is not cut: the line says
"has tips on what to order" or "has tips on when to go". `work_friendly` is not
used.

### How many cafes get a line

```sh
npm --prefix web run summaries
```

Prints the source read and the time, then how many cafes are eligible, have a
descriptive fact (any confirmed attribute except `opens` and `closes`) and have
a line, with the share. It lists every cafe with a fact but no line, with its
attribute keys, then every line, to read for sense. It exits 1 when under 90%
of the cafes with a fact have a line, when the longer summaries have a gap (see
"Longer summaries" below), or when the data cannot be read. It only reads, and
prints no key or project URL.

- **Fixture** (the default, no key): leave `CAFE_DATA_SOURCE` empty or set it
  to `fixture`.
- **Live:** set `CAFE_DATA_SOURCE` to `supabase`, with `SUPABASE_URL` and
  `SUPABASE_ANON_KEY`, in the environment or in `web/.env.local`. The
  environment wins over the file. The server key is not used.

## Cafe summary

`src/lib/public/cafe-overview.ts` (tasks 380 and 381) is pure and client safe.
No page shows it yet. `cafeOverview(data, cafeId)` is null for an unknown or
match-excluded cafe, `{ kind: "not-enough", known }` below the floor, and else
`{ kind: "summary", sentences, good, bad, liking }`. Each sentence is
`{ text, mentionIds }`, naming the confirmed mentions behind its facts.
`overviewFacts(cafe, confirmedMentions)` gives the points and liking alone, and
`summarySentences(cafe, facts)` the sentences from the facts of `cafeFacts`.

**Floor:** at least 2 different facts (`opens`, `closes` and `open_late` not
counted) from at least 2 documents.

**Good and bad values.** Every item to order is also good, as a suggestion.

| Attribute       | Good                                                                     | Bad                                         |
| --------------- | ------------------------------------------------------------------------ | ------------------------------------------- |
| wifi            | good, available                                                          | none, unreliable, weekdays_only             |
| outlets         | many, some                                                               | few, none                                   |
| noise           | quiet                                                                    | loud                                        |
| crowding        | usually_empty                                                            | packed                                      |
| seating         | ample                                                                    | limited, very_limited                       |
| laptop_friendly | yes                                                                      | limited, no                                 |
| laptop_policy   | allowed                                                                  | time_limit, weekends_no_laptops, no_laptops |
| bathroom        | yes                                                                      | no, customers_only                          |
| open_late       | true                                                                     |                                             |
| food            | pastries, light_menu, full_menu                                          | none                                        |
| vibe            | cozy, minimal, bright, aesthetic, study, social, plants, music, historic |                                             |

The other values are neither.

**Sentences,** one to three, with the noun and words of the summary line:

1. The place: noun, vibe (two at most) and kinds of seating (two at most).
   Quiet goes here when the cafe is not said to be good for working.
2. Good for working, only when laptops are welcome and not disputed, with
   quiet, Wi-Fi, outlets and seats when known; and an item to try.
3. At most two things to know, in this order: bad points, disagreements, busy
   times, when to go. A time limit counts here.

**Rules.**

- At most 160 characters a sentence, one full stop, no word cut. What does not
  fit is left out.
- No fact is said twice, and the noun is never a sentence alone.
- A disputed subject is only ever "reports vary on ...". Disputed laptops also
  drop the time limit; a Wi-Fi password is not said beside no Wi-Fi or disputed
  Wi-Fi. Disputed lighting is said only when no other vibe is known.
- No praise and no percentage. A time to go with such words is not repeated;
  item names are repeated as stored.
- When sentences 1 and 2 have nothing, one sentence words the other facts
  (crowding, late opening, noise, Wi-Fi, outlets, seats, food, prices, bathroom,
  password).
- When only a time to go is left and it cannot be repeated, the one sentence is
  "A coffee shop with tips on when to go." (with the cafe's noun).
- A cafe above the floor whose values all have no words is still `"summary"`,
  with `sentences: []`, so callers must handle an empty list.

### Longer summaries

```sh
npm --prefix web run summaries
```

After the report on summary lines, the same command prints a "Longer summaries"
section, with the same settings (fixture by default, or live). Match-excluded
cafes and mentions that need review are not counted.

| Count                   | Cafes                                                |
| ----------------------- | ---------------------------------------------------- |
| Above the floor         | that pass the floor, read straight from the mentions |
| With a summary          | that `cafeOverview` gives a non-blank sentence       |
| With a bad point        | of those with a summary, that have a bad point       |
| With a stored bad value | of those with a summary, holding a bad value (table) |

It then lists each cafe above the floor without a summary (with its attribute
keys), each cafe with a stored bad value but no bad point, and every summary
with its sentences, good points, bad points and liking line, to read for sense.
No quote is printed.

The command exits 1 when either part fails. This section fails for one of two
errors: a cafe above the floor has no summary (or the first two counts differ),
or a stored bad value has no bad point (or the last two counts differ). There is
no share that is good enough, as there is for the lines.

## Cafe sheet

`src/lib/public/cafe-sheet.ts` (task 460) is pure and client safe; the sheet at
`/cafes/<id>` shows it. `cafeSheet(data, id)` puts what the public cafe facts and the cafe summary
say about one cafe into one model, and is null in the same cases as the page.

- `name` is the display name, `area` the neighborhood, else the borough.
- `address` is one line, in title case when stored in capitals
  (`display-address.ts`). "NY" is added only with a borough.
- `directions` holds a Google Maps and an Apple Maps link to the name and
  address, or to the coordinates without an address.
- `summary` holds the sentences, `likes` and `complaints` the good and bad
  points. All three are empty below the summary's floor.
- `goodToKnow` holds what sources disagree on and the facts not already in
  `likes` or `complaints`. "Work friendly" is left out only when laptops are
  liked. An `icon` is set only for a "yes" about Wi-Fi, outlets or quiet.
- A `goodToKnow` fact's `tone` is "varies" for a disagreement and "neutral" for a
  fact the public page has no subject for. Neutral facts can be plainly bad, such
  as "Often packed", so "neutral" must not be styled as positive.

No quote, source, count or mention id is in the result.

`nearbyWorkCafes(data, id)` (`src/lib/public/nearby.ts`, task 464, pure and
client safe) gives the suggestions of the sheet. It is empty unless the viewed
cafe is eligible, has coordinates and has no work facts (`publicCafePage`'s
`facts`). Candidates are the other eligible cafes with `work_friendly` true and
coordinates, at most 1,600 m away in a straight line (`distanceMeters`,
`src/lib/geo.ts`); the nearest three, ties by id. Each has the sheet's name and
area, the icons of a confirmed "yes" and a distance rounded to 0.1 mile ("about
0.3 miles away"). No walking time is given: the line can cross water.

## At a glance

`src/lib/public/glance.ts` (task 363) is pure and client safe.
`cafeGlances(data, cafeIds, askedPlaces)` gives what a result row says about
each cafe, in the order of the ids. No page shows it yet.

- **Area:** the neighborhood (one named in the search first), else the borough,
  else nothing. Never the street address.
- **Facts,** in this order: Wi-Fi, outlets, noise, food. Only from confirmed
  mentions, in the words of the summary line; unknown ones are left out.
- **Food:** how much there is when a mention says so, else "To order:" and at
  most two items, shortest first.
- **Mentions:** confirmed mention rows; none gives no count. The rule is the
  one line `counted`.
- **Photo:** the cafe page's photo (`src/lib/public/links.ts`).

## Mentions timeline

`src/lib/public/timeline.ts` (task 368) is pure and client safe. No page shows
it yet. `cafeTimeline(data, cafeId)` returns `{ dated, undated, total }`, or null
for an unknown or match-excluded cafe.

- **Entries:** one per confirmed mention row, by the same rule as the mention
  count of "At a glance" (`counted`). Unconfirmed matches are left out.
- **Order:** `dated` newest first by `published_at`, ties by mention id;
  `undated` (no readable date) by mention id.
- **Anchor:** `mention-<mention id>`, from `mentionAnchor`. Other features link
  to it, so its form must not change.
- **Source:** TikTok, Instagram, Reddit, Blog, Review, Video or Other.
- **Who:** for Reddit always the subreddit, never another handle. Otherwise the
  linked creator, the account handle, a blog's site, "Google Maps" or the source
  label. `who.key` groups one account or creator, for filtering.
- **Quotes:** the mention's own first, then attribute quotes not already
  contained in an earlier one.
- **Original:** the document address when it is a safe http(s) link, else null;
  also null for `maps.firecrawl.dev`, which is not the original.

The public dataset includes the documents' `account_handle` and `account_url`
for this.

`src/lib/public/timeline-filter.ts` (task 369) filters that result; also pure,
client safe and not yet shown. The state is in the page address:

- `source`: one source key, such as `reddit`.
- `who`: one account key (`who.key`).
- `find`: search text, cut at 200 characters. Every word must be found in the
  mention's quotes, ignoring case and accents.

The first value of a repeated parameter counts, and other parameters are kept. A
key the cafe does not have is ignored. With fewer than 3 mentions there are no
controls and the whole state is ignored.
