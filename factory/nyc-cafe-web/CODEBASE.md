# CODEBASE: nyc-cafe-web

Map of `web/` at c273b13 (2026-12-28, after tasks 238-241); counts queried the same day. Rules:
`CLAUDE.md`, `factory/PROJECTS.md`. Owner decisions: `docs/frontend_overhaul_brief.md` (current)
over `docs/frontend_brief.md`. URL parameters and wording are in `web/README.md`.

## 1. What it is, and where it is going

**Today:** a read-only, local-only data viewer for the owner: no login, no writes, nothing
hosted. Cafe list, cafe page with evidence, conflicts, group-by chart, map; warm look.

**Direction:** a public cafe finder plus an owner-only area in one app, hosted later. Search-first
home, smart keywords (no AI, no paid key), phone and desktop equally. Public cafe page is verdict
only: no quotes, sources or conflicts. Unknown is never shown as "no".

| Opp. (slice) | What | Status |
| --- | --- | --- |
| 85 (1) | Mood board, design system, responsive shell | **done** (follow-up tasks are drafts) |
| 86 (2) | Search-first home, keyword parser, chips, ranked result cards | accepted, **plan next** |
| 87 (3) / 88 (4) / 89 (5) | Public `/cafes/<id>` / near me, open now / `/admin/...` | accepted |

For 86 (REPORT.md): search filters by place, ranks by the other words and says what is
unconfirmed. This project owns `web/` and `factory/nyc-cafe-web/`. CI, migrations, views, RLS,
hours, photos and `pipeline/` belong to `nyc-cafe-finder` (raise an opportunity, never edit).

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

At c273b13: lint and typecheck clean; 76 test files, 3,146 pass and 1 skipped (~1 min); smoke
9/9. `checks` in `config.json` are deliberately **null** (the owner's call), and tests fail on a
branch whose `config.json` differs from `main`. Run the three by hand. No CI for `web/`.

### Real-browser check

No committed browser test, and Playwright must **not** be a `web/` dependency
(`scaffold.test.ts`); browser tests are to come with the new pages, amending that assertion.
This sandbox has global Playwright 1.63 with Chromium. After `run build`, in `web/`:
`CAFE_DATA_SOURCE=fixture node node_modules/next/dist/bin/next start --port <p>`, then
`NODE_PATH=$(npm root -g) node <script outside the repo>.cjs` (`require('playwright')`), and stop
the server by its PID. At c273b13, `/cafes`, `/conflicts`, `/explore`, `/map` and not-found have
no page-level horizontal scroll at 390 or 1440px (`/cafes`' table is 896px wide inside its box
at 390). Earlier screenshots: `web/design/{pages,shell}/`.

## 3. Home route and shell

- **`/`** is `src/app/page.tsx`: only `redirect("/cafes")`. There is no home page yet.
- **`src/app/layout.tsx`:** `force-dynamic`; `SiteHeader`, `<main>` (`max-w-7xl px-4 sm:px-6
  py-8`), `SiteFooter`. It calls the **owner** `getDataset()` on every route for the footer's
  "fixture"/"live" + load time. One layout: no route groups, no dark theme, no mobile menu.
- **`src/components/shell/`:** `site-header.tsx` (name links `/`), `nav-links.tsx` (client;
  Cafes, Conflicts, Explore, Map, all owner pages; `aria-current`), `site-footer.tsx` (says
  "read-only viewer").
- `not-found.tsx` links `/` as "Back to the cafe list". `error.tsx` and
  `components/data-source-problem.tsx` handle data source errors.

### What a new home at `/` has to amend

- `tests/app-shell.test.tsx` (`/` redirects to exactly `/cafes`; allowed shell hrefs),
  `tests/shell.test.tsx` (the four nav links and order, footer, `/` marks no link, not-found).
- `scripts/smoke.mjs` `RULES` (`/` `endsAt: "/cafes"`; exact page list and texts) and
  `tests/smoke.test.ts`, which pins the same.
- `web/README.md` (the `/` row, folder table) and `DESIGN.md` (page layouts, shell).
- `readme-final.test.ts` and `scaffold.test.ts`: README keeps "read-only", local only, page names.
- Header tests: `header-source-label.test.tsx`, `header-phone-width.test.tsx`.

## 4. Design tokens and primitives

- **`src/app/globals.css`**, the only style file: hex tokens in one `:root` ("Morning paper":
  background, card, popover, primary (terracotta), secondary, accent, muted, destructive,
  warning, success with `-foreground`; border, input, ring), `--radius` 2px, fonts.
  `@theme inline` wipes Tailwind's palette and sets type scale, spacing and a no-op
  `shadow-soft`. Fonts are self-hosted in `src/app/fonts/`: Newsreader 500 (`font-heading`,
  automatic on h1/h2) and Source Sans 3 400/600. No `web/public/`, images or `next/image`.
- **`web/DESIGN.md`:** tokens, type, spacing, component rules (square flat cards, one primary
  action, null shown as "not set", focus ring), **photography** (3:2, credit, finished without a
  photo), widths 390/1440, page layouts, charts. It has no home or result-card layout yet.
- **Primitives** (`src/components/ui/`): `button`, `badge` (default, secondary, accent,
  destructive, warning, success, outline), `card` (+Header/Title/Description/Content/Footer; 2px
  ink top rule), `input`, `native-select` (use for filter menus), `select`, `table`, `tabs`.
  Class join: `cn()` in `src/lib/utils.ts`. There is **no chip** component.
- **Mood board** (`web/design/mood-board/index.html`, direction A) has a search box sample.
- **Enforced** by `design-tokens.test.ts`, `contrast.test.ts`, `ui-primitives.test.tsx`: no hex,
  literal colour or palette class in components or `app/**/*.tsx`; no `border-2`, `shadow-pop`,
  `font-extrabold` (except Card); token names fixed. Some older code still uses `font-bold`.

## 5. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | `/`, `/cafes`, `/cafes/[id]`, `/conflicts`, `/explore`, `/map`; layout, error, not-found |
| `src/components/` | `shell/`, `cafes/`, `conflicts/`, `explore/`, `map/`, `ui/`, `data-source-problem.tsx` |
| `src/lib/` | `data/`, `public/`, `cafes/`, `conflicts/`, `breakdown/`, `map/` (pure logic) |
| `tests/`, `scripts/` | Page, shell and design tests with `helpers/`; smoke run |
| `fixtures/` | `dataset.json` (snapshot 2026-12-08) and README with its SQL |
| `design/` | Mood board and screenshots (not served) |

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
  `SUPABASE_ANON_KEY`. **No page calls it** (`/map` uses `toPublicDataset`). Its live read
  returns nothing until anon SELECT policies exist (finder opp. 52, in progress).
  `lib/public/profile.ts` `publicCafeProfile(data, id)`: attributes backed by confirmed quotes.
- **Fixture:** 43 cafes (18 with mentions, 3 work-friendly), 65 mentions, 35 documents, 5
  creators. Too small to exercise ranking: add cases in test helpers (the fixture is frozen).
- **Attribute values seen there:** wifi available/good/weekdays_only; outlets many/few/none;
  noise quiet; laptop_friendly yes/limited; seating ample/limited. Work keys in order:
  `WORK_ATTRIBUTES` in `lib/cafes/detail.ts`.

Live reads go through `selectAll` in `lib/data/readonly-client.ts` (the only `supabase-js`
importer): SELECT only, explicit columns, pages of 1,000 by `id`.

| Table | Rows | Owner reader (`supabase-source.ts`) | Public reader |
| --- | --- | --- | --- |
| `cafes` | 4,648 (4,606 coords, 2,921 website) | all rows; no `phone`, `opening_hours`, `neighborhood_code` | subset |
| `cafe_mentions` | 1,915 (1,851 live) | live only | live with a `cafe_id` |
| `documents` | 338 | all; no `body`, `raw_meta` | subset |
| `content_creators` | 20 | all | subset |
| `cafe_match_reviews` | 4,868 (1,339 pending with candidate) | pending with a candidate | not read |
| `cafe_profiles` | 531 | **not read** | **not read**; the only anon SELECT policy |

`cafe_profiles` (per-cafe `attributes`, counts, `work_friendly` + source and evidence, refreshed
by the pipeline) is a natural source for verdicts and ranking, but is in neither schema.

## 7. Cafe list search and filters (`/cafes`)

- `lib/cafes/query.ts` (pure, client safe): `parseCafeQuery(searchParams)` (bad values ignored),
  `cafeQueryParams`, `cafeListHref`, `filterCafes(dataset, query)`, `cafeListRows`,
  `cafeFilterOptions`. 50 rows a page.
- `q` is one case-insensitive **substring** of name or address: no words, keywords or
  attributes. Other params: borough, category (`(none)` allowed), work_friendly, match_exclude,
  evidence, conflict, sort (`mentions` default, or name), page. It does not hide excluded cafes
  by default and runs `computeConflicts` over the whole dataset on each call.
- UI: `components/cafes/cafe-filters.tsx` (client; search form and `NativeSelect` menus push
  URLs), `cafe-table.tsx`, `pagination.tsx`, `mark-badges.tsx`, `show-on-map-link.tsx`.

## 8. Rules the code follows

- **Eligible** = `match_exclude` null; a map point also needs coordinates. Only a null
  `cafe_id` is unmatched; scores are 0-100. `formatValue` (`lib/data/derive.ts`) renders values.
- State lives in the URL; pages are `force-dynamic` and render `DataSourceProblem`.
- `lib/data` and `lib/public/data.ts` are `server-only`; `server-only.test.ts` follows type
  imports too, so client files restate types.
- Kebab-case files (older `EvidenceList.tsx`, `MentionMatchInfo.tsx`); named exports except
  pages/layout; header comment saying what and which task; logic pure in `src/lib`.

## 9. Gaps and fragile spots

- **Place words:** no neighbourhood names in `web/`; only NTA codes on 2,167 cafes.
  `pipeline/matching/neighborhoods.py` has names, aliases, centres and radii (owned by the
  pipeline; `web/` needs its own copy or an export).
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
- Live mode is untested against the real database; the map is never run in a committed browser
  check; `/map?show=all` sends ~4,458 features as page props.
- **Large files:** `app/cafes/[id]/page.tsx` and `map/public-map.tsx` (~340 lines); several
  test files exceed 800.
