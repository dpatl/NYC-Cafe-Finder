# CODEBASE: nyc-cafe-web
Map of `web/` at 6c068a9 (2026-12-29, after task 382); counts queried the same day. Rules:
`CLAUDE.md`, `factory/PROJECTS.md`. URL parameters and wording: `web/README.md`.

## 1. Where it stands, and what is about to replace it

A read-only, local app (no login, no writes). Visitors: search-first home `/` with a map, public
cafe page `/cafes/<id>`. Owner: `/cafes`, `/admin/cafes/<id>` (evidence), `/conflicts`,
`/explore`, `/map`.

**`docs/frontend_redesign_v2_brief.md` (2026-12-29, newest owner decision) replaces the look and
the public side:** map-first home, floating search and chips, bottom sheet / side panel list synced
to the map, cafe detail as a sheet with its own URL, system sans, light and dark, Wi-Fi/outlets/
quiet icons (hidden when unknown), neighborhood not street address. Results, home and cafe layouts
and `web/DESIGN.md` direction A get rebuilt **after static mockups the owner approves**; pure logic
in `src/lib` can carry over. It keeps "verdict only on the public side". Also `docs/ux_brief.md`.
Next planned: opportunity 124, mockups under `web/design/v2-mockups/` (section 9).

This project owns `web/` and `factory/nyc-cafe-web/`. CI, migrations, views, RLS, hours, photos
and `pipeline/` belong to `nyc-cafe-finder` (raise an opportunity, never edit).

## 2. Stack and commands

Next.js 16.5 (App Router, server components), React 19, TypeScript 6 strict, Tailwind 4 (CSS
config), shadcn/ui on Radix, lucide, Recharts 3, MapLibre GL 6.22.0 (exact pin, OpenFreeMap tiles,
no key), zod 4, `@supabase/supabase-js` 2 (server only). ESLint 9, Prettier 3, Vitest 5 + jsdom +
Testing Library. Alias `@/` = `web/src/`. There is also a second Cloudflare toolchain
(`vinext`, `vite.config.ts`, `cloudflare.config.ts`, `*:vinext` scripts); the normal scripts and
checks use Next only.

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
PR #207 (`ci/web-checks`). Run for this map at 6c068a9: lint and type-check pass, 121 test files,
6,708 tests passed, 8 skipped, smoke 12/12.

**Real-browser check:** no committed browser test; Playwright must **not** be a `web/` dependency
(`scaffold.test.ts`). After `run build`, in `web/` run `CAFE_DATA_SOURCE=fixture node
node_modules/next/dist/bin/next start --port <p>`, drive it with a Playwright script kept outside
the repo (global install: `/opt/node22/lib` or `which playwright`; Chromium in `/opt/pw-browsers`),
then stop the server by its PID.

## 3. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | `page.tsx` (home), `cafes/`, `admin/cafes/[id]`, `conflicts/`, `explore/`, `map/`; layout, error, not-found, `globals.css` |
| `src/components/` | `search/` (home), `cafe/` (public page), `shell/`, `cafes/` (owner), `conflicts/`, `explore/`, `map/`, `ui/` |
| `src/lib/` | `data/`, `public/`, `search/`, `cafes/`, `conflicts/`, `breakdown/`, `map/`, `site.ts` (public vs owner path, plain error text) |
| `tests/`, `fixtures/`, `design/` | Page tests with `helpers/`; data snapshot; screenshots and mood board |
| `scripts/` | `smoke.mjs`; `summaries.mjs`; `load-modules.mjs` (`withModules`: scripts import app TS through Vite) |
| `docs/` | `cafe-score.md`: score proposal |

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
  `pipeline/matching/neighborhoods.py`.
- `lib/public/cafe-page.ts`: `publicCafePage(data, id)` (null if unknown or match-excluded) and
  `verdictLabel`; `links.ts`: `websiteLink`, `photoOf`. `profile.ts` (quotes) is used only by `/map`.
- `lib/data/derive.ts`: `mentionsByCafe`, `evidenceRows`; `lib/cafes/by-source.ts` groups evidence
  by document for `/admin/cafes/<id>`.

## 5. Public cafe page, and the data built for v2 that no page shows

`app/cafes/[id]/page.tsx` (server, `force-dynamic`): `parseCafeId` -> `publicCafePage` ->
`CafePhoto`, header (borough + zip), `components/cafe/{working-here,opening-hours,find-it}`,
`cafe-mini-map` (lazy `PublicMap`). Only the page model reaches components; query parameters are
ignored; metadata description = name, place, fact labels. Data failure shows `PublicDataProblem`.

**Tests forbid quotes on it** (`tests/cafe-page.test.tsx`, criterion 5): no quote, source, creator
or owner link, and no "conflict", "mention" or "evidence" in the HTML. Showing the timeline or
counts needs an owner answer (tasks 370, 383), then those tests and the docs changed.

All pure, client safe, in `src/lib/public/`; **no page imports them** (`README.md` has the rules):

| Module | Gives |
| --- | --- |
| `cafe-summary.ts` (362) | `cafeFacts(cafe, confirmed)`, `summaryLine` (max 3 facts, 70 chars, or null) |
| `glance.ts` (363) | `cafeGlances(data, ids, places)`: area, Wi-Fi/outlets/noise/food facts, summary, mention count, photo |
| `cafe-overview.ts` (380, 381) | `cafeOverview(data, id)`: `not-enough` or `summary` (1-3 sentences, good, bad, liking); floor = 2 facts from 2 documents |
| `timeline.ts` (368) | `cafeTimeline`: dated (newest first) and undated entries, anchor `mention-<id>` (a contract) |
| `timeline-filter.ts` (369) | `read/writeTimelineFilter` (URL state), `timelineChoices`, `filterTimeline` |
| `summary-coverage.ts` (364, 382) | Text and exit code of `npm run summaries` |

**Cafe score:** `docs/cafe-score.md` is a proposal waiting for the owner; **no code computes a
score**. `tests/cafe-score-doc.test.ts` checks the document's format and numbers against itself.

## 6. Home search and result components

`app/page.tsx` (server): `readHomeParams` (`/?q=&page=&view=map`) -> `searchCafes`, or
`goodPlacesToStart` (`lib/search/starters.ts`) when `q` is empty; 20 a page, at most 200;
`parse.ts` reads the text ("Near me" and "Open now" still change nothing).
`components/search/`: `result-list` (tier 1 = `result-card`, tiers 2-3 = `result-row`),
`verdicts.tsx` (`VerdictList`), `cafe-name-link` (the only link; its `::after` covers the card, so
nothing inside may be positioned), `show-more` and `search-map` (client; MapLibre loads only when
shown). Shell: `app/layout.tsx`, `SiteHeader` (owner nav only on owner paths), `SiteFooter`.

## 7. Tables (live, 2026-12-29)

| Table | Rows | Read by web/ |
| --- | --- | --- |
| `cafes` | 4,648 (**0 with hours**) | yes |
| `cafe_mentions` | 1,915 | live only |
| `documents` | 338 | yes; never `body`, `raw_meta` |
| `content_creators` | 55 | yes |
| `cafe_match_reviews` | 4,868 | owner source only, those pending |
| `cafe_profiles` | 531 | **not read** |

Web never writes. There is no photo column. Other tables (`creator_candidates`,
`harvest_requests`, `cafe_sources`, ...) belong to the pipeline and are not read.

**Evidence is thin:** 525 confirmed, matched mention rows on 358 cafes (257 had one at the last
report). About 75 cafes clear the summary floor and 54 the proposed score floor (REPORT.md).

**Fixture:** 47 cafes, 72 mentions (22 confirmed on 12 cafes), 39 documents, 5 creators, no hours
or photos; 5 cafes clear the summary floor. Small: add cases in `tests/helpers/`
(`summary-sample.ts`, `timeline-sample.ts`, `search-cafes.ts`, `cafe-page-sample.ts`, `rows.ts`);
`fixtures/README.md` says how rows are copied.

## 8. Test setup

`vitest.config.mts`: jsdom by default, `tests/**` and `src/**/*.test.ts(x)` (121 files). Lib tests
sit beside code, page tests in `tests/` (mock `server-only` and `next/navigation`, no network, fake
MapLibre and `matchMedia`). `src/guards.test.ts`: no writes, no secrets. Many tests pin the current
look and wording (`design-tokens`, `contrast`, `result-cards`, `visitor-shell`, `home-*`, `shell`,
`*-docs`), so v2 must replace tests with the code; `smoke.mjs` asserts page texts too.

## 9. Design artefacts (`web/design/`, 11 MB)

- **`mood-board/`** (task 237): one hand-written `index.html` (inline `<style>`, `@font-face` to
  local `fonts/*.woff2` with an OFL text per family, loads nothing from another host, made-up
  cafes), a `README.md` showing PNGs with `<img>`, and `screenshots/{a,b,c}-{390,1440}.png`.
- **`shell/`, `pages/`, `home/`, `cafe/`**: screenshots of the built app (fixture data, Chromium,
  390 and 1440 px, home and cafe full page) with a README each. **No screenshot script is
  committed**; it was a throwaway Playwright script.
- **`tests/mood-board.test.ts`** binds that folder only: exactly 3 directions, 6 screenshots, under
  3 MB, contrast pairs, references. `design-tokens.test.ts` requires the app's fonts
  (`src/app/fonts/`, under 400 KB) to be byte-identical to the board's. `home-docs` and
  `cafe-page-docs` tests check PNG widths (1x-3x of 390/1440) in `home/` and `cafe/`.
- **Whole-`web/` rules that reach a new folder:** image files (png, jpg, svg, webp, ...) only under
  `web/design/` (`cafe-page-docs.test.ts`); no real key or project URL in any file
  (`scaffold.test.ts`, `src/guards.test.ts`); Playwright not a dependency.
- **Lint coverage:** `design/` is not ignored. Prettier checks its HTML, CSS, Markdown and JSON
  (`npm --prefix web run format`); ESLint and `tsc` would check any JS/TS put there. Vitest runs no
  tests from it. The colour-literal scan covers `src` only.
- `globals.css` has no Tailwind `source()` limit, so class names in mockup HTML may be compiled
  into the app CSS (not verified).

## 10. Conventions

- Eligible = `match_exclude` null; only a null `cafe_id` is unmatched; scores are 0-100. Confirmed
  = `needs_review` false. Unknown is never shown as "no". Public pages show no quotes, sources,
  counts per cafe or owner words.
- State lives in the URL; pages are `force-dynamic`; `DataSourceError` is shown, others thrown.
- `lib/data` and `lib/public/data.ts` are `server-only`; client components restate their types.
- Kebab-case files (older `EvidenceList.tsx`, `MentionMatchInfo.tsx`); named exports except
  pages/layout; header comment saying what and which task; pure logic in `src/lib`.
- No hex or palette classes outside `globals.css`; primitives in `components/ui/`, `cn()`.
- No image files outside `web/design/`; no `next/image`.

## 11. Gaps and fragile spots

- **Branch-diff tests** compare with local `main` (keep it current): `scaffold.test.ts` fails on
  any change outside `web/` (also on docs-only factory branches like this map's) and on a changed
  web `config.json`; `explore-rows-page-size-guards.test.ts` freezes `.env.example`.
- **Guards** reject `.insert( .update( .upsert( .delete( .rpc(` anywhere in `src` and `scripts`,
  including `URLSearchParams.delete`.
- Live mode of the pages is untested against the real database; every page would load the whole
  dataset, and hand-copied place circles overlap. Cafe names are shown as stored, often ALL CAPS.
- The summary, glance, overview and timeline modules have no caller in the app; live checks of the
  wording (tasks 365, 384) wait for keys. `publicCafeProfile` is used only by `/map`.
- Waiting on the owner (REPORT.md): score (358), quotes and counts on the cafe page (370, 383),
  build now or after v2, small fixes 387, 388, 394-397.
- Older UI follow-ups: pin preview hidden on short phone screens (350), "map needs scripts" note
  too low (351), two links named "Map" (352).
