# CODEBASE: nyc-cafe-web
Map of `web/` at df914d4 (2026-12-28, after tasks 279-284); counts queried the same day. Rules:
`CLAUDE.md`, `factory/PROJECTS.md`. Owner decisions: `docs/frontend_overhaul_brief.md` (current)
over `docs/frontend_brief.md`. URL parameters and wording are in `web/README.md`.
## 1. What it is, and where it is going

**Today:** a read-only, local-only app: no login, no writes, nothing hosted. A search-first home
for visitors, plus the owner's viewer: cafe list, cafe page with evidence, conflicts, group-by
chart, map; warm look.

**Direction:** a public cafe finder plus an owner-only area in one app, hosted later. Search-first
home, smart keywords (no AI, no paid key), phone and desktop equally. Public cafe page is verdict
only: no quotes, sources or conflicts. Unknown is never shown as "no".

| Opp. (slice) | What | Status |
| --- | --- | --- |
| 85 (1) | Mood board, design system, responsive shell | **done** (follow-up tasks are drafts) |
| 86 (2) | Search-first home, keyword parser, chips, ranked result cards | **done** (tasks 279-284) |
| 87 (3) / 88 (4) / 89 (5) | Public `/cafes/<id>` / near me, open now / `/admin/...` | accepted |

This project owns `web/` and `factory/nyc-cafe-web/`. CI, migrations, views, RLS, hours, photos
and `pipeline/` belong to `nyc-cafe-finder` (raise an opportunity, never edit).

## 2. Stack and commands

Next.js 16.5 (App Router, server components), React 19, TypeScript 6 strict, Tailwind 4 (CSS
config, no `tailwind.config`), shadcn/ui on Radix, lucide, Recharts 3, MapLibre GL 6.22.0 (exact
pin, OpenFreeMap tiles, no key), zod 4, `@supabase/supabase-js` 2 (server only). ESLint 9,
Prettier 3, Vitest 5 + jsdom + Testing Library. Node 22, npm 10. Alias `@/` = `web/src/`.

| What (from the repo root) | Command |
| --- | --- |
| Install | `npm --prefix web ci` |
| Run (owner's one command) | `npm --prefix web run viewer` (installs, then `next dev` on :3000) |
| Lint | `npm --prefix web run lint` (ESLint `--max-warnings 0`, then `prettier --check .`) |
| Type-check | `npm --prefix web run typecheck` |
| Test | `npm --prefix web test` (`vitest run`, then `node scripts/smoke.mjs`) |
| Smoke / build / format | `npm --prefix web run smoke` / `run build` / `run format` |

At df914d4: lint and typecheck clean; 86 test files, 4,155 pass and 1 skipped (~1 min); smoke
10/10. `checks` in `config.json` are deliberately **null** (the owner's call), and tests fail on a
branch whose `config.json` differs from `main`. Run the three by hand. No CI for `web/`.

### Real-browser check

No committed browser test, and Playwright must **not** be a `web/` dependency
(`scaffold.test.ts`). The sandbox has global Playwright with Chromium: after `run build`, in
`web/`, run `CAFE_DATA_SOURCE=fixture node node_modules/next/dist/bin/next start --port <p>`, then
`NODE_PATH=$(npm root -g) node <script outside the repo>.cjs`; stop the server by its PID.
Screenshots: `web/design/{home,pages,shell}/` (home at 390 and 1440px).

## 3. Home search (`/`) and shell

**Flow** (`src/app/page.tsx`, server component, no client JS of its own):
`readHomeParams` (`/?q=&page=`, `q` cut at 200) -> `getDataset()` -> `toPublicDataset()` ->
`searchCafes()` -> `SearchForm` (plain GET), three example links when `q` is empty,
`SearchChips`, `SearchNotes`, count heading, unconfirmed-wish lines, `ResultList`,
`SearchPages`. A `DataSourceError` renders `DataSourceProblem`.

`src/lib/search/` (pure, client safe, no model):
- `parse.ts`: `parseSearch(q)` -> places, wishes (`quiet outlets wifi laptop seating`), `nearMe`,
  `openNow`, leftover name words, negated pairs, chips; `withoutChip`, `homeHref`. Keywords are
  the `WISHES`, `FLAGS`, `NEGATIONS` and `FILLERS` constants (table in `web/README.md`).
- `places.ts`: `NEIGHBORHOODS` (centre + radius) and borough aliases, a **hand copy** of
  `pipeline/matching/neighborhoods.py`; `findPlaces` (ignores an alias followed by a street
  word), `cafeInPlaces` (same borough, within radius), `normalizeWords`.
- `search.ts`: `searchCafes(data, q, page)`, 20 a page. Drops `match_exclude`; the place
  filters; name words filter only if some cafe matches (else ignored, with a note); wishes only
  rank. Verdicts (yes/partly/no/unknown, "varies") come from **confirmed** mentions only; laptop
  falls back to `work_friendly`. Order: tier (1 confirmed or work friendly, 2 unconfirmed
  mentions, 3 none), score (+2/+1/0/-1), work friendly, yes count, confirmed count, name, id.
- "Near me" and "Open now" are parsed and shown but change nothing yet (opp. 88).

`src/components/search/` (server components): tier 1 is a `ResultCard`, others a `ResultRow`;
`verdicts.tsx` holds the verdict wording; `cafe-name-link.tsx` goes to `/cafes/<id>`, which is
still the **owner** page with evidence (until opp. 87).

**Shell:** `src/app/layout.tsx` (`force-dynamic`) has `SiteHeader`, `<main>` (`max-w-7xl px-4
sm:px-6 py-8`), `SiteFooter`, and calls `getDataset()` on every route for the footer. One layout:
no route groups, dark theme or mobile menu. `components/shell/`: header (name links `/`),
`nav-links.tsx` (client; Cafes, Conflicts, Explore, Map, all owner pages; no link is current on
`/`), footer ("read-only viewer"). `not-found.tsx` links `/` as "Back to the search".

## 4. Design tokens and primitives

- **`src/app/globals.css`**, the only style file: hex tokens in one `:root` ("Morning paper":
  background, card, popover, primary (terracotta), secondary, accent, muted, destructive,
  warning, success with `-foreground`; border, input, ring), `--radius` 2px, fonts.
  `@theme inline` wipes Tailwind's palette and sets type scale, spacing and a no-op
  `shadow-soft`. Fonts are self-hosted in `src/app/fonts/`: Newsreader 500 (`font-heading`,
  automatic on h1/h2) and Source Sans 3 400/600. No `web/public/`, images or `next/image`.
- **`web/DESIGN.md`:** tokens, type, spacing, component rules (square flat cards, one primary
  action, null shown as "not set", focus ring), **photography** (3:2, credit, finished without a
  photo), widths 390/1440, page layouts, charts, and search chips, result card and row.
- **Primitives** (`src/components/ui/`): `button`, `badge` (default, secondary, accent,
  destructive, warning, success, outline), `card` (+Header/Title/Description/Content/Footer; 2px
  ink top rule), `input`, `native-select` (use for filter menus), `select`, `table`, `tabs`.
  Class join: `cn()` in `src/lib/utils.ts`. A chip is an outline `Button` (`search-chips.tsx`).
- **Mood board** (`web/design/mood-board/index.html`, direction A) has a search box sample.
- **Enforced** by `design-tokens.test.ts`, `contrast.test.ts`, `ui-primitives.test.tsx`: no hex,
  literal colour or palette class in components or `app/**/*.tsx`; no `border-2`, `shadow-pop`,
  `font-extrabold` (except Card); token names fixed. Some older code still uses `font-bold`.

## 5. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | `/`, `/cafes`, `/cafes/[id]`, `/conflicts`, `/explore`, `/map`; layout, error, not-found |
| `src/components/` | `shell/`, `search/`, `cafes/`, `conflicts/`, `explore/`, `map/`, `ui/` |
| `src/lib/` | `data/`, `public/`, `search/`, `cafes/`, `conflicts/`, `breakdown/`, `map/` (pure logic) |
| `tests/`, `scripts/`, `fixtures/`, `design/` | Page tests with `helpers/`; smoke; snapshot; screenshots |

Unit tests sit beside lib code (`src/**/*.test.ts`), page tests in `tests/`. DOM tests opt in
with `// @vitest-environment jsdom`, mock `server-only` and `next/navigation`, no network.
`src/guards.test.ts` holds the no-write and no-secret guards.

## 6. Data layer

- **Owner:** `getDataset()` (`lib/data/index.ts`, `server-only`). `CAFE_DATA_SOURCE`
  empty/`fixture` reads the zod-checked JSON, `supabase` reads live, else `DataSourceError`.
  Loaded once per process.
- **`Dataset`** (`lib/data/schema.ts`): `meta`, `cafes` (id, name, chain, category,
  work_friendly, match_exclude(+reason), address, borough, zipcode, source, website,
  is_airport, latitude, longitude), live `mentions` (cafe_id nullable, `attributes` =
  key -> {value, evidence, locator}, sentiment, needs_review, match fields), `documents`,
  `creators`, `matchReviews`. **No neighbourhood, hours or photo.**
- **Public:** `lib/public/data.ts`: `toPublicDataset()` strips to allowlisted columns (cafes,
  linked mentions, documents, creators); `getPublicDataset()` reads the fixture or live with
  `SUPABASE_ANON_KEY`. **No page calls it** (`/` and `/map` use `toPublicDataset` on the owner
  dataset). Its live read
  returns nothing until anon SELECT policies exist (finder opp. 52, in progress).
  `lib/public/profile.ts` `publicCafeProfile(data, id)`: attributes backed by confirmed quotes.
- **Fixture:** 47 cafes (22 with mentions, 5 work-friendly), 72 mentions, 39 documents, 5
  creators (task 283 added four Williamsburg cafes). Small: add ranking cases in `tests/helpers/`
  (`search-cafes.ts`, `places.ts`); `fixtures/README.md` records how rows are copied.
- **Values seen there:** wifi available/good/weekdays_only/none; outlets many/few/none; noise
  quiet; laptop_friendly yes/limited; laptop_policy no_laptops/time_limit/weekends_no_laptops;
  seating ample/limited. Work keys in order: `WORK_ATTRIBUTES` in `lib/cafes/detail.ts`.

Live reads use `selectAll` (`lib/data/readonly-client.ts`, the only `supabase-js` importer):
SELECT only, explicit columns, pages of 1,000 by `id`.

| Table | Rows | Owner reader (`supabase-source.ts`) | Public reader |
| --- | --- | --- | --- |
| `cafes` | 4,648 (4,606 coords, 2,921 website) | all rows; no `phone`, `opening_hours`, `neighborhood_code` | subset |
| `cafe_mentions` | 1,915 (1,851 live) | live only | live with a `cafe_id` |
| `documents` | 338 | all; no `body`, `raw_meta` | subset |
| `content_creators` | 20 | all | subset |
| `cafe_match_reviews` | 4,868 (1,339 pending with candidate) | pending with a candidate | not read |
| `cafe_profiles` | 531 | **not read** | **not read**; the only anon SELECT policy |

`cafe_profiles` (per-cafe attributes, counts, `work_friendly`; pipeline-refreshed) could feed
verdicts and ranking, but is in neither schema; search computes verdicts from mentions.

## 7. Cafe list search and filters (`/cafes`)

- `lib/cafes/query.ts` (pure, client safe): `parseCafeQuery(searchParams)` (bad values ignored),
  `cafeQueryParams`, `cafeListHref`, `filterCafes(dataset, query)`, `cafeListRows`,
  `cafeFilterOptions`. 50 rows a page.
- `q` is one case-insensitive **substring** of name or address: no words, keywords or
  attributes (unlike the home search, whose code it does not share). Other params: borough, category (`(none)` allowed), work_friendly, match_exclude,
  evidence, conflict, sort (`mentions` default, or name), page. It does not hide excluded cafes
  by default and runs `computeConflicts` over the whole dataset on each call.
- UI: `components/cafes/cafe-filters.tsx` (client; search form and `NativeSelect` menus push
  URLs), `cafe-table.tsx`, `pagination.tsx`, `mark-badges.tsx`, `show-on-map-link.tsx`.

## 8. Rules the code follows

- **Eligible** = `match_exclude` null; a map point also needs coordinates. Only a null
  `cafe_id` is unmatched; scores are 0-100. `formatValue` (`lib/data/derive.ts`) renders values.
- State lives in the URL; pages are `force-dynamic` and render `DataSourceProblem`.
- `lib/data`, `lib/public/data.ts`: `server-only` (test follows type imports; clients restate types).
- Kebab-case files (older `EvidenceList.tsx`, `MentionMatchInfo.tsx`); named exports except
  pages/layout; header comment saying what and which task; logic pure in `src/lib`.

## 9. Gaps and fragile spots

- **Place list is a copy:** `lib/search/places.ts` can drift from the pipeline's list; circles are
  approximate and overlap. `parse.ts` repeats the word folding of `normalizeWords` (draft 297).
- **Search follow-ups** (drafts 285-287, 295-306): aliases, possessives and unspaced place names;
  some two-word wishes misread; "cozy"-like words can narrow to one name; "St" vs "Street";
  non-Latin names; name links do not look like links; box out of step after Back; visitor wording
  on data errors; focus after paging.
- **Sparse evidence:** 541 cafes have live mentions, 366 are work-friendly (361 mappable), of
  4,648. No cafe has opening hours or a photo.
- **Guards:** `.insert( .update( .upsert( .delete( .rpc(` are rejected anywhere in `src` and
  `scripts` (including `URLSearchParams.delete`), as are secret shapes and `service_role`.
- **Branch-diff tests** (against local `main`; keep it current): `scaffold.test.ts` fails on any
  change outside `web/` (so also on a docs-only factory branch like this map's);
  `explore-rows-page-size-guards.test.ts` freezes `.env.example`.
- **Owner phone use** (REPORT.md): list table twice screen width, thin Explore bars, map panel
  opens below the fold. 3 match rules have no label in `conflicts/wording.ts`
  (`review_address_other_borough`, `review_borough_mismatch`, `review_flagged_generic`). Stale
  "3,529 pending reviews" text in README and conflicts files.
- Live mode is untested against the real database (`/` would load the whole dataset); no page
  is checked in a committed browser test; `/map?show=all` sends ~4,458 features as page props.
- **Large files:** `lib/search/places.ts` (400), `app/cafes/[id]/page.tsx` and `map/public-map.tsx` (~340 lines); several
  test files exceed 800.
