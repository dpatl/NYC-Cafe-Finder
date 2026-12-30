# CODEBASE: nyc-cafe-web
Map of `web/` at 4f0b6d3 (after task 415); checks run and counts queried 2026-12-30. Rules:
`CLAUDE.md`, `factory/PROJECTS.md`. URL parameters and wording: `web/README.md`.

## 1. Where it stands

A read-only, local app (no login, no writes). Visitors: search-first home `/` with a map, cafe page
`/cafes/<id>`. Owner: `/cafes`, `/admin/cafes/<id>`, `/conflicts`, `/explore`, `/map`, `/admin/design`.

**Redesign v2** (`docs/frontend_redesign_v2_brief.md`, also `docs/ux_brief.md`; owner picked mockup
**option B "Floating cards"**): design system v2 is **done** (idea 125): tokens, Inter, light and
dark, dark map, chip, fact icons, score, cafe row, sheet. The new parts are **used only by
`/admin/design`**; home and cafe page are still the old layouts in the new colours. Next: 136
(mockup of a realistic list), 126 (map-first home, synced list), 127 (cafe sheet, own URL), 128
(owner pages); 140 (search and chips stay while a cafe is open on desktop) belongs with 126/127.
The public side shows score and summary; never mention counts, quotes, sources or timeline.

This project owns `web/` and `factory/nyc-cafe-web/`; CI, migrations, views, RLS, hours, photos
and `pipeline/` belong to `nyc-cafe-finder` (raise an opportunity, never edit).

## 2. Stack and commands

Next.js 16.5 (App Router, server components), React 19, TypeScript 6 strict, Tailwind 4, shadcn/ui
on Radix, lucide, Recharts 3, MapLibre GL 6.22.0 (exact pin, OpenFreeMap, no key), zod 4,
`supabase-js` (server only), ESLint 9, Prettier 3, Vitest 5 + jsdom + Testing Library. Alias `@/` =
`web/src/`. The `vinext` Cloudflare scripts are not used by the checks.

- From the repo root: install `npm --prefix web ci`; lint `npm --prefix web run lint` (ESLint and
  Prettier); type-check `npm --prefix web run typecheck`; test `npm --prefix web test` (vitest,
  then `scripts/smoke.mjs`: build + 13 pages). The last three are `checks` in the web `config.json`.
- Run: `npm --prefix web run viewer` (:3000). Also `run smoke|build|format|summaries`.
- At 4f0b6d3: lint and type-check pass, 133 test files, 7,938 passed, 13 skipped, smoke 13/13.
  CI on `main` checks Python only; a `web` CI job waits in PR #207.
- **Real browser:** no Playwright dependency. After `run build`, in `web/`:
  `CAFE_DATA_SOURCE=fixture node node_modules/next/dist/bin/next start --port <p>`, drive it with a
  script outside the repo (`/opt/pw-browsers` Chromium or system Chrome), stop it by its PID.

## 3. Layout (`web/`)
- `src/app/`: `page.tsx` (home), `cafes/`, `admin/cafes/[id]`, `admin/design/`, `conflicts/`,
  `explore/`, `map/`, `fonts/`, layout, error, not-found, `globals.css`.
- `src/components/`: `search/` (home), `cafe/` (public page), `shell/`, `cafes/` (owner),
  `conflicts/`, `explore/`, `map/`, `ui/`.
- `src/lib/`: `data/`, `public/`, `search/`, `cafes/`, `conflicts/`, `breakdown/`, `map/`,
  `site.ts` (public vs owner path, plain error text).
- `tests/` (with `helpers/`), `fixtures/` (data snapshot), `design/`, `scripts/`, `docs/`.

## 4. How data reaches the public pages

- `getDataset()` (`lib/data/index.ts`, `server-only`, once per process) picks by `CAFE_DATA_SOURCE`:
  `fixture` (default, zod-checked `fixtures/dataset.json`) or `supabase` (`SUPABASE_URL` +
  `SUPABASE_SERVER_KEY`; `selectAll` in `readonly-client.ts` is the only `supabase-js` importer).
  Columns are the zod keys of `lib/data/schema.ts`: **add a new field there**.
- **Every public page calls `toPublicDataset(await getDataset())`** (`lib/public/data.ts`, the
  allowlisted cut), so live mode needs the server key; the anon reader serves only
  `scripts/summaries.mjs`. No neighborhood (derived from coordinates) or mention date (join
  `documents.published_at`).
- `lib/search/search.ts`: `verdictsFor(cafe, confirmed)` gives quiet, outlets, wifi, laptop,
  seating as yes/partly/no/unknown; also `rankCafes`, `searchCafes`, `foldName`.
- `lib/search/places.ts`: `NEIGHBORHOODS` is a **hand copy** of
  `pipeline/matching/neighborhoods.py`. `lib/public/cafe-page.ts`: `publicCafePage(data, id)` (null
  if unknown or match-excluded); `links.ts`: `websiteLink`, `photoOf`; `profile.ts` (quotes) is
  used only by `/map`. `lib/data/derive.ts`, `lib/cafes/by-source.ts` serve `/admin/cafes/<id>`.

## 5. Public cafe page, and the data built for v2 that no page shows

`app/cafes/[id]/page.tsx` (server, `force-dynamic`): `parseCafeId` -> `publicCafePage` ->
`CafePhoto`, header, `components/cafe/{working-here,opening-hours,find-it}`, `cafe-mini-map`. Only
the page model reaches components; data failure shows `PublicDataProblem`. **`cafe-page.test.tsx`
forbids** quotes, sources, creators, owner links and the words "conflict", "mention", "evidence"
(the owner's "Show score and summary"; drafts 366, 370, 383, 385 need replanning).

All pure and client safe in `src/lib/public/`, **imported by no page** (rules in `README.md`):
`cafe-summary.ts` (`cafeFacts`, `summaryLine`: 3 facts, 70 chars, or null); `glance.ts`
(`cafeGlances`: area, Wi-Fi/outlets/noise/food, summary, mention count, photo); `cafe-overview.ts`
(1-3 sentences or `not-enough`); `timeline.ts` (anchor `mention-<id>` is a contract),
`timeline-filter.ts`; `summary-coverage.ts` (behind `npm run summaries`).

No module maps facts to the v2 `wifi`/`outlets`/`quiet` icons; `verdictsFor` and `cafeGlances`
are the inputs. No code title-cases names. **Cafe score:** wanted on the public side, but the formula in `docs/cafe-score.md` still waits for
the owner (task 358); **no code computes a score** (`cafe-score-doc.test.ts` checks the document).

## 6. Home page and search (what 126 replaces)

- `app/page.tsx` (server, `force-dynamic`): `readHomeParams` (`/?q=&page=&view=map`) ->
  `searchCafes`, or `goodPlacesToStart` (`lib/search/starters.ts`, 12 at most) when `q` is empty.
  `searchCafes(data, q, page)` returns the first N pages of 20 (at most 200) plus `parsed`
  (places, wishes, nearMe, openNow, text, chips), `total`, `unconfirmed`. Pure and client safe,
  but the page runs it on the server; nothing filters by map bounds.
- `lib/search/parse.ts`: wishes quiet, outlets, wifi, laptop, seating; `homeHref`, `withoutChip`.
  "Near me" and "Open now" change nothing (no geolocation code; no cafe has hours). Wishes only
  **rank** (tier, then score); they do not drop cafes. Only places (and name words) filter.
- `components/search/`: `search-form` (GET form), `search-chips` (links that remove a parsed
  filter; not the new `Chip`), `search-notes`, `result-list` (tier 1 = `result-card`, else
  `result-row`), `verdicts.tsx` (word badges), `cafe-name-link` (its `::after` covers the card),
  `show-more` (client; focuses `#results`, `#results-heading`), `search-map`.
- Shell: `app/layout.tsx` wraps every page in `SiteHeader`, `<main class="max-w-7xl px-4 py-8">`
  and `SiteFooter`; a full-bleed home has to change that. Owner nav only on owner paths.

### Map (`components/map/`)

- `public-map.tsx` (client; load via `LazyPublicMap` in `map-view.tsx`): props `geojson` (points
  with id, name, workFriendly), `selectedId`, `onSelectHref(id)`, `onSelect?`, `focus?` (one-cafe
  map), `fit?`. OpenFreeMap `liberty` / `dark` follows the device (`style.load` re-adds layers;
  token colours are re-read). Clusters; pins are unnamed circles.
- **Lacks for 126:** no bounds/move callback, no camera or padding control (for the sheet), no
  user location. `fit` **refits whenever the set of places changes**, so feeding it an in-view
  list would move the map. Wrapper is a rounded bordered box, `min-h-80`, with a count line.
- `search-map.tsx`: preview box of the tapped cafe; mounts the map only from **64rem** (`lg`) or
  `view=map`. `Sheet` switches at **56.25rem** (`wide`).

## 7. Tables (live, 2026-12-30)
Read by web/: `cafes` 4,648 (**0 with hours**), `documents` 435 (never `body`, `raw_meta`),
`content_creators` 150, `cafe_mentions` 1,994 (live only), `cafe_match_reviews` 4,868 (owner source
only, pending ones). `cafe_profiles` and the other pipeline tables are not read. Web never writes.
There is no photo column.

**Evidence is thin (matters for 136):** 542 confirmed, matched mention rows on 369 cafes; only
**121 cafes** have a confirmed `wifi`, `outlets` or `noise` attribute of any value (so fewer show a
positive icon), under 3% of all. Mockup `b-home.html` has 2 of 8 rows without icons. The fixture
(47 cafes, no hours or photos) is small: add cases in `tests/helpers/*-sample.ts` or `rows.ts`.

## 8. Design system v2 (what 126 builds with)

- **Tokens:** only `src/app/globals.css` (no `tailwind.config`): `:root` plus one dark
  `prefers-color-scheme` `:root`, values from mockup `b.css` plus `popover`, `accent`,
  `destructive`, `warning`, `success`. Tailwind's palette is removed. Radii sm 8, md 12, lg 16,
  xl 20, 2xl 28, 3xl 30px; `shadow-float`, `shadow-sheet`; `wide:` = 900px; `ease-standard`,
  150ms, `--duration-sheet` 250ms; reduced motion global. Text base 15px, `text-md` 16px.
- **Font:** system sans, Inter 400-700 fallback in `src/app/fonts/` (five unused Newsreader /
  Source Sans files remain). `DESIGN.md` is current (parts, sheet, maps, old page layouts).
- **Older primitives** (`components/ui/`, shadcn on Radix): `button` (size `touch` = 46px),
  `badge`, `card`, `input`, `native-select`, `select`, `table`, `tabs`.

| v2 part (`components/ui/`) | Props | Limits |
| --- | --- | --- |
| `chip.tsx` `Chip` (client) | `pressed`, `asChild?`, `disabled?`, button props | caller owns state; `asChild` = link with `aria-current`; 36px, 44px tap area |
| `fact-icon.tsx` `FactIcon`, `FactIcons`, `knownFacts` | `fact` / `facts` of `wifi`, `outlets`, `quiet`; `size` `row`/`sheet` | yes-or-absent only (no partly, no, varies); nothing when empty; only file with these drawings |
| `score.tsx` `Score`, `isScore` | `value: number\|null` | whole 1-10 else nothing; computes none |
| `cafe-row.tsx` `CafeRow` | `name`, `href`, `area?`, `summary?`, `facts?`, `score?`, `thumbnail?`, `selected?` | one `next/link`; no `onClick`/hover/ref props; summary one truncated line; min 84px; absent parts leave no gap; name as given |
| `row-thumbnail.tsx` (client) | `src` | 64px, hides if it fails |
| `sheet.tsx` `Sheet` (client) | `label`, `position` (`peek`/`half`/`full`), `onPositionChange`, `header`, `children`, `surface?`, `onClose?`, `halfHeight?` (478), `top?` (20) | controlled; not modal, `z-40`, fixed; peek is 96px with content `inert`; from 900px a 408px left panel with no positions; content scroll never drags it; no scroll-to-row or height callback |

**Browser check** (task 415): `design/v2/README.md`, 8 screenshots in `design/v2/screenshots/`.
Left for 126: home has a 44px outlined search (mockup: 52px floating box), word badges instead of
icons, outline-button chips, header rule; dark map near black until tiles load; map credit wraps at
390. No floating search box component exists.

## 9. Design artefacts and the tests that bind them (`web/design/`)

- **`v2-mockups/`:** static `{a,b,c}-{home,search,cafe}.html` + `a-extras-{home,cafe}.html`,
  `shared.css`, `a|b|c.css`, `fonts/`, `photos/*.svg`, `screenshots/` (40 PNG), `README.md` (pick).
  No screenshot script is committed. Rows are marked `data-sample="cafe-row"`, `data-facts`, etc.
- **`tests/v2-mockups.test.ts` (helpers `v2-mockups.ts`) is exact; 136 must change it, or use a
  new folder under `design/`:** only those 11 HTML files; exactly those 40 screenshots (390 shots
  780x1688, 1440x900, under 500 KB, all different); folder under 12 MB; no other raster files, no
  unused SVG, no script; `b-home` rows = `a-home` rows in order; `b-search` rows and pins agree
  with home; pins name listed cafes; no real fixture cafe or creator name, street address in a row,
  all-caps name or "No info on"; `href="#"` links only; colours from tokens; README records the
  pick with only the date 2026-12-29 in its answer section.
- **Other folders:** `v2/` (check record; `v2-browser-check.test.ts` wants exactly its 8 pictures),
  `mood-board/` (old look, `mood-board.test.ts`), `home/`, `cafe/` (screenshots required by
  `home-docs`, `cafe-page-docs`), `pages/`, `shell/`.
- **Whole-`web/` rules:** image files only under `web/design/`; no real key or project URL; no
  Playwright dependency; Prettier checks `design/`; `globals.css` excludes `design/` from Tailwind.

### Tests that bind `src` (in `tests/`)

| Test | Pins |
| --- | --- |
| `design-tokens`, `morning-paper-sweep` | token names and values = `b.css`, two `:root` blocks, only Inter, no literal colour; every `h1` is `text-2xl`, no own weight on h1/h2, h3 600; `bg-primary` with a ring needs a ring offset; no `shadow-soft`, 2px border, uppercase; DESIGN.md statements |
| `ui-primitives`, `chip-icons-score`, `cafe-row`, `sheet`, `sheet-server`, `admin-design-page`, `v2-browser-fixes` | compiled look, contrast and behaviour of the parts; `helpers/{ui-parts,sheet}.tsx` |
| `home-page*`, `home-show-more`, `home-map-*`, `result-cards`, `search-*`, `home-docs`, `shell*`, `visitor-shell` | home heading, roles, order, links, wording, starters (`helpers/home-page.tsx` `STARTER_IDS`), README and DESIGN.md text. 126 rewrites many |
| `public-map*`, `cafe-mini-map*`, `map-credit-contrast` | both style URLs, theme switching, clicks, fit, attribution; MapLibre faked in `helpers/fake-maplibre.ts`; exact 6.22.0 |
| `scripts/smoke.mjs` | 13 pages and their texts (home: heading, "DEVOCION", "Remove Quiet", "No info on noise") |

**Test setup:** jsdom (`vitest.config.mts`); lib tests beside code, page tests in `tests/` (mocked `server-only`, `next/navigation`,
MapLibre, `matchMedia`). `src/guards.test.ts`: no writes, no secrets.

## 10. Conventions

- Eligible = `match_exclude` null; only a null `cafe_id` is unmatched; scores are 0-100. Confirmed
  = `needs_review` false. Unknown is never shown as "no". No owner words on public pages.
- State lives in the URL; pages are `force-dynamic`; `DataSourceError` is shown, others thrown.
  `lib/data` and `lib/public/data.ts` are `server-only`; client components restate their types.
- Kebab-case files; named exports except pages/layout; header comment saying what and which task;
  pure logic in `src/lib`; no hex or palette classes outside `globals.css`; no `next/image`.

## 11. Gaps and fragile spots

- **Branch-diff tests** compare with local `main` (keep it current): `scaffold.test.ts` fails on
  any change outside `web/` (also docs-only factory branches) and on a changed web `config.json`;
  `explore-rows-page-size-guards.test.ts` freezes `.env.example`.
- **Guards** reject `.insert( .update( .upsert( .delete( .rpc(` and `URLSearchParams.delete`.
- Live mode of the pages is untested against the real database; every page would load the whole
  dataset, and hand-copied place circles overlap. Cafe names are shown as stored, often ALL CAPS.
- Live checks of the unused summary, glance, overview and timeline modules (tasks 361, 365, 384)
  wait for keys.
- Waiting on the owner (REPORT.md): score formula (358), PR #207, small follow-ups.
