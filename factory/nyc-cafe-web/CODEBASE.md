# CODEBASE: nyc-cafe-web
Map of `web/` at ba46af2 (after task 406); checks run and counts queried 2026-12-30. Rules:
`CLAUDE.md`, `factory/PROJECTS.md`. URL parameters and wording: `web/README.md`.

## 1. Where it stands, and what is about to replace it

A read-only, local app (no login, no writes). Visitors: search-first home `/` with a map, cafe page
`/cafes/<id>`. Owner: `/cafes`, `/admin/cafes/<id>` (evidence), `/conflicts`, `/explore`, `/map`.

**`docs/frontend_redesign_v2_brief.md` (2026-12-29) replaces the look and the public side:**
map-first home, floating search and chips, bottom sheet / side panel list synced to the map, cafe
detail as a sheet with its own URL, system sans (Inter fallback), light and dark, Wi-Fi/outlets/
quiet icons (hidden when unknown), neighborhood in rows. Public side = icons, 1-10 score and
summary; no mention counts, quotes, sources or timeline. Pure logic in `src/lib` can carry over.
Also `docs/ux_brief.md`. Step 1 (mockups, opportunity 124) is done: the owner picked **option B
"Floating cards"**. The app still wears "Morning paper". Next: 125 (design system v2), then 126
(home), 127 (cafe sheet), 128 (owner pages).

This project owns `web/` and `factory/nyc-cafe-web/`; CI, migrations, views, RLS, hours, photos
and `pipeline/` belong to `nyc-cafe-finder` (raise an opportunity, never edit).

## 2. Stack and commands

Next.js 16.5 (App Router, server components), React 19, TypeScript 6 strict, Tailwind 4 (CSS
config), shadcn/ui on Radix, lucide, Recharts 3, MapLibre GL 6.22.0 (exact pin, OpenFreeMap, no
key), zod 4, `supabase-js` (server only), ESLint 9, Prettier 3, Vitest 5 + jsdom + Testing Library.
Alias `@/` = `web/src/`. A second Cloudflare toolchain (`vinext`, `*:vinext` scripts) is not used by
the checks.

| What (from the repo root) | Command |
| --- | --- |
| Install | `npm --prefix web ci` |
| Run (owner's one command) | `npm --prefix web run viewer` (installs, then `next dev` on :3000) |
| Lint | `npm --prefix web run lint` (ESLint `--max-warnings 0`, then `prettier --check .`) |
| Type-check | `npm --prefix web run typecheck` |
| Test | `npm --prefix web test` (`vitest run`, then `node scripts/smoke.mjs`: build + 12 pages) |
| Smoke / build / format | `npm --prefix web run smoke` / `run build` / `run format` |
| Summary report (reads only) | `npm --prefix web run summaries` (fixture, or live with the anon key) |

`checks` in `factory/nyc-cafe-web/config.json` holds the lint, type-check and test commands above
(run `npm --prefix web ci` first). CI on `main` still checks Python only; a `web` CI job waits in
PR #207 (`ci/web-checks`). Run for this map at ba46af2: lint and type-check pass, 122 test files,
7,185 tests passed, 12 skipped, smoke 12/12.

**Real-browser check:** Playwright must not be a `web/` dependency. After `run build`, in `web/`:
`CAFE_DATA_SOURCE=fixture node node_modules/next/dist/bin/next start --port <p>`, drive it with a
script kept outside the repo (Chromium in `/opt/pw-browsers`), then stop the server by its PID.

## 3. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | `page.tsx` (home), `cafes/`, `admin/cafes/[id]`, `conflicts/`, `explore/`, `map/`; layout, error, not-found, `globals.css` |
| `src/components/` | `search/` (home), `cafe/` (public page), `shell/`, `cafes/` (owner), `conflicts/`, `explore/`, `map/`, `ui/` |
| `src/lib/` | `data/`, `public/`, `search/`, `cafes/`, `conflicts/`, `breakdown/`, `map/`, `site.ts` (public vs owner path, plain error text) |
| `tests/`, `fixtures/`, `design/`, `scripts/`, `docs/` | Tests and `helpers/`; data snapshot; design artefacts; `smoke.mjs`, `summaries.mjs`; `cafe-score.md` |

## 4. How data reaches the public pages

- `getDataset()` (`lib/data/index.ts`, `server-only`, once per process) picks by `CAFE_DATA_SOURCE`:
  empty/`fixture` = zod-checked `fixtures/dataset.json`; `supabase` = `supabase-source.ts` with
  `SUPABASE_URL` + `SUPABASE_SERVER_KEY`. Live reads go through `selectAll` (`readonly-client.ts`,
  the only `supabase-js` importer). Columns are the zod keys: **add a new field to the schema**.
- `lib/data/schema.ts`: `cafes`, `mentions` (`attributes` = key -> {value, evidence, locator},
  sentiment, needs_review), `documents`, `creators`, `matchReviews`, optional `photos`.
  `lib/public/data.ts` cuts it to the allowlisted `PublicDataset` (documents include
  `account_handle`/`account_url`). No neighborhood (derived from coordinates) or mention date
  (join `documents.published_at`).
- **Every public page calls `toPublicDataset(await getDataset())`**, so live mode needs the server
  key. `getPublicDataset()` (anon key) is called only by `scripts/summaries.mjs`.
- `lib/search/search.ts`: `verdictsFor(cafe, confirmed)` gives per wish (quiet, outlets, wifi,
  laptop, seating) yes/partly/no/unknown from `RULES`; laptop falls back to `work_friendly`.
  Also `rankCafes`, `searchCafes`, `foldName`. `wording.ts`: `WORDING`, `VALUE_LABELS`.
- `lib/search/places.ts`: `NEIGHBORHOODS` is a **hand copy** of
  `pipeline/matching/neighborhoods.py`. `lib/public/cafe-page.ts`: `publicCafePage(data, id)` (null
  if unknown or match-excluded), `verdictLabel`; `links.ts`: `websiteLink`, `photoOf`; `profile.ts`
  (quotes) is used only by `/map`.
- `lib/data/derive.ts` (`mentionsByCafe`, `evidenceRows`) and `lib/cafes/by-source.ts` serve
  `/admin/cafes/<id>`.

## 5. Public cafe page, and the data built for v2 that no page shows

`app/cafes/[id]/page.tsx` (server, `force-dynamic`): `parseCafeId` -> `publicCafePage` ->
`CafePhoto`, header (borough + zip), `components/cafe/{working-here,opening-hours,find-it}`,
`cafe-mini-map` (lazy `PublicMap`). Only the page model reaches components; query parameters are
ignored; metadata description = name, place, fact labels. Data failure shows `PublicDataProblem`.

**Tests forbid quotes on it** (`tests/cafe-page.test.tsx`, criterion 5): no quote, source, creator
or owner link, and no "conflict", "mention" or "evidence" in the HTML. Showing the timeline or
counts is ruled out by the owner's "Show score and summary" (2026-12-29; drafts 366, 370, 383, 385
need replanning).

All pure, client safe, in `src/lib/public/`, and **imported by no page** (`README.md` has the
rules): `cafe-summary.ts` (`cafeFacts`, `summaryLine`: max 3 facts, 70 chars, or null); `glance.ts`
(`cafeGlances`: area, Wi-Fi/outlets/noise/food, summary, mention count, photo); `cafe-overview.ts`
(`cafeOverview`: `not-enough` or a 1-3 sentence summary; floor 2 facts from 2 documents);
`timeline.ts` (dated then undated entries, anchor `mention-<id>` is a contract);
`timeline-filter.ts` (URL state); `summary-coverage.ts` (behind `npm run summaries`).

**Cafe score:** wanted on the public side, but the formula in `docs/cafe-score.md` still waits for
the owner (task 358); **no code computes a score** (`cafe-score-doc.test.ts` checks the document).

## 6. Home search and result components

`app/page.tsx` (server): `readHomeParams` (`/?q=&page=&view=map`) -> `searchCafes`, or
`goodPlacesToStart` (`lib/search/starters.ts`) when `q` is empty; 20 a page, at most 200;
`parse.ts` reads the text ("Near me" and "Open now" still change nothing).
`components/search/`: `result-list` (tier 1 = `result-card`, tiers 2-3 = `result-row`),
`verdicts.tsx` (`VerdictList`), `cafe-name-link` (the only link; its `::after` covers the card, so
nothing inside may be positioned), `show-more` and `search-map` (client; MapLibre loads only when
shown). Shell: `app/layout.tsx`, `SiteHeader` (owner nav only on owner paths), `SiteFooter`.

## 7. Tables (live, 2026-12-30)

Read by web/: `cafes` 4,648 (**0 with hours**), `documents` 351 (never `body`, `raw_meta`),
`content_creators` 55, `cafe_mentions` 1,915 (live only), `cafe_match_reviews` 4,868 (owner source
only, pending ones). `cafe_profiles` (531) and the other pipeline tables are not read. Web never
writes. There is no photo column.

**Evidence is thin:** 525 confirmed, matched mention rows on 358 cafes; about 75 cafes clear the
summary floor (REPORT.md, not re-counted). The fixture (47 cafes, 22 confirmed mentions on 12, no
hours or photos) is small: add cases in `tests/helpers/*-sample.ts` or `rows.ts`.

## 8. Design system today ("Morning paper"; 125 replaces it)

- **Tokens:** only `src/app/globals.css` (no `tailwind.config`; PostCSS plugin). One `:root` with
  23 hex colours (`background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `accent`,
  `muted`, `destructive`, `warning`, `success`, their `-foreground`s, `border`, `input`, `ring`),
  `--radius: 2px`, three font variables; `@theme inline` removes Tailwind's palette, maps them, sets
  type scale, `--spacing`, square `lg`/`xl` corners and an invisible `shadow-soft`. No dark theme.
  `@source not "../../design";` sits right after the import.
- **Fonts:** `src/app/fonts/` (Newsreader 500, Source Sans 3 400/600, OFL), `@font-face` in
  globals.css; no `next/font`, no other host.
- **Primitives** (`components/ui/`, shadcn new-york on Radix, `cva`, `cn()`): `button`, `badge`,
  `card`, `input`, `native-select`, `select`, `table`, `tabs`. **No sheet or chip** (search chips
  are outline buttons in `components/search/`). Icons: lucide. Shell: `components/shell/`.
- **`DESIGN.md`:** tokens, type, component rules, photography, per-page layouts, charts, plus
  "Pending: redesign v2" (records pick B; no v2 values).
- **Map:** OpenFreeMap **`liberty`** style (`STYLE_URL` in `components/map/public-map.tsx`; no dark
  variant). Cafe layers read `--primary`, `--primary-foreground`, `--accent`, `--foreground` when
  added and convert them to rgba (a theme change would not re-read them).

**Tests that pin this look** (125 must rewrite them with the code):

| Test (`tests/`) | Pins |
| --- | --- |
| `design-tokens.test.ts` | exactly those colour names, **one `:root`** (a dark `@media` `:root` fails), palette = mood board A, radius <= 2px, flat shadow, both fonts byte-identical to the board's (< 400 KB, none unused), h1/h2 classes, DESIGN.md's top and sections |
| `ui-primitives.test.tsx` | compiled look of the 8 primitives: square, 1px borders, ink rule on `Card`, no shadow, weights 400/500/600, focus ring, contrast |
| `contrast.test.ts`, `helpers/contrast.ts` | the helper; `PAIRS` (used by design-tokens) lists today's token pairs |
| `mood-board.test.ts` | `design/mood-board/` only |
| `v2-mockups.test.ts` | the mockups, and (not skipped later) DESIGN.md's "Pending: redesign v2" section naming "Morning paper ... until", "the app", "opportunity 125": **removing it fails** |
| `shell`, `visitor-shell`, `home-*`, `result-cards`, `search-*`, `breakdown-chart-look`, `*-docs` | layout, classes, wording, DESIGN.md sentences |
| `public-map`, `public-map-package`, `cafe-mini-map` | the `liberty` URL; `public-map` reads the first `:root` |

**Test setup:** `vitest.config.mts`: jsdom by default, `tests/**` and `src/**/*.test.ts(x)`. Lib
tests sit beside code, page tests in `tests/` (no network; mocked `server-only`, `next/navigation`,
MapLibre, `matchMedia`). `src/guards.test.ts`: no writes, no secrets. `smoke.mjs` asserts page texts.

## 9. Design artefacts (`web/design/`)

- **`v2-mockups/`** (401-403): static `{a,b,c}-{home,search,cafe}.html` (+ `a-extras-*`) on
  `shared.css` and `a|b|c.css`, `fonts/` (Inter 400-700), `photos/*.svg`, 40 screenshots (390 and
  1440 px, light and dark), `README.md` with the owner's pick. Under 12 MB by test.
- **`b.css` is the source for 125:** light / dark: `background` #eef3ef/#121714, `foreground`
  #16201a/#eff5f1, `card` #ffffff/#1e2621, `muted` #e9efea/#29322c, `muted-foreground`
  #526058/#a6b4ab, `primary` = `ring` #16703f/#55c886, `primary-foreground` #ffffff/#052312,
  `secondary` #e0f1e6/#173a27, `secondary-foreground` #0f5330/#b6eccc, `border` #dde6df/#2f3932,
  `input` #7c887f/#748279. **No** `popover`, `accent`, `destructive`, `warning`, `success`.
- B's shapes: radii sheet 30px (28 desktop), search 26, button 23, row card 20, chip 18, thumbnail
  16; desktop (from 900px) panel 408px. `shared.css`: `--shadow-float`, `--shadow-sheet`, stack
  `-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif` at 15px, dark by
  `prefers-color-scheme`, hand-drawn map colours (not a real tile style). B uses a moon for quiet.
- **`mood-board/`**: Morning paper's source. **`shell/`, `pages/`, `home/`, `cafe/`**: screenshots
  of the built app (**no screenshot script committed**).
- **Whole-`web/` rules:** image files only under `web/design/`; no real key or project URL; no
  Playwright dependency. Prettier checks `design/`; the colour-literal scan covers `src` only.

## 10. Conventions

- Eligible = `match_exclude` null; only a null `cafe_id` is unmatched; scores are 0-100. Confirmed
  = `needs_review` false. Unknown is never shown as "no". No owner words on public pages.
- State lives in the URL; pages are `force-dynamic`; `DataSourceError` is shown, others thrown.
- `lib/data` and `lib/public/data.ts` are `server-only`; client components restate their types.
- Kebab-case files; named exports except pages/layout; header comment saying what and which task;
  pure logic in `src/lib`; no hex or palette classes outside `globals.css`; no `next/image`.

## 11. Gaps and fragile spots

- **Branch-diff tests** compare with local `main` (keep it current): `scaffold.test.ts` fails on
  any change outside `web/` (also docs-only factory branches) and on a changed web `config.json`;
  `explore-rows-page-size-guards.test.ts` freezes `.env.example`.
- **Guards** reject `.insert( .update( .upsert( .delete( .rpc(` and `URLSearchParams.delete`.
- Live mode of the pages is untested against the real database; every page would load the whole
  dataset, and hand-copied place circles overlap. Cafe names are shown as stored, often ALL CAPS.
- The summary, glance, overview and timeline modules have no caller in the app; live checks
  (tasks 361, 365, 384) wait for keys. `publicCafeProfile` is used only by `/map`.
- Waiting on the owner (REPORT.md): score formula (358), rows with no facts (idea 136), search
  bar while a cafe is open on desktop (140), small fixes 387, 388, 394-397, PR #207.
- Older UI follow-ups: tasks 350, 351 (map notes and preview), 352 (two links named "Map").
