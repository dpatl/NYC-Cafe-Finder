# CODEBASE: nyc-cafe-web

Map of `web/` at 4e407c1 (2026-12-28); counts queried the same day. Rules: `CLAUDE.md`,
`factory/PROJECTS.md`. Owner decisions: `docs/frontend_overhaul_brief.md` (current) over
`docs/frontend_brief.md`. URL parameters and wording are in `web/README.md`.

## 1. What it is, and where it is going

**Today:** a read-only, local-only data viewer for the owner: no login, no writes, nothing
hosted. Cafe marks, evidence, conflicts, a group-by chart and a map (public columns only).

**Direction (overhaul brief, 2026-12-28):** a public cafe finder plus an owner-only area in one
app, built as a public product and hosted later (login and a read-only DB role then). Warm cafe
look (cream, coffee browns, serif headline, photography; replaces "playful and bold"), phone and
desktop equally, search-first home, smart keywords (no AI, no paid key). Public cafe page is
verdict only: no quotes, sources or conflicts. Unknown is never shown as "no". Keeps the name.

| Opp. (slice) | What | Status |
| --- | --- | --- |
| 85 (1) | Mood board (owner approves it **before** the design system), `DESIGN.md`, tokens, responsive shell; old pages work inside it | accepted, **plan next** |
| 86 (2) | Search-first home, ranked result cards | accepted |
| 87 (3) | Public `/cafes/<id>` | accepted |
| 88 (4) | Near me and open now (location never stored or sent) | accepted |
| 89 (5) | Owner pages redesigned under `/admin/...` | accepted |

This project owns `web/` and `factory/nyc-cafe-web/`. CI, migrations, views, RLS, hours and
photos belong to `nyc-cafe-finder` (raise an opportunity or blocker, never edit).

## 2. Stack

Next.js 16.5 (App Router, server components, Turbopack), React 19, TypeScript 6 strict,
Tailwind 4 (CSS config, no `tailwind.config`), shadcn/ui (new-york) on Radix, lucide icons,
Recharts 3, MapLibre GL 6.22.0 (exact pin) on OpenFreeMap "liberty" tiles (no key), zod 4,
`@supabase/supabase-js` 2 (server only). ESLint 9, Prettier 3, Vitest 5 + jsdom + Testing
Library. Node 22, npm 10. Alias `@/` = `web/src/`.

## 3. Commands (from the repo root)

| What | Command |
| --- | --- |
| Install | `npm --prefix web ci` |
| Run (owner's one command) | `npm --prefix web run viewer` (installs, then `next dev` on :3000) |
| Lint | `npm --prefix web run lint` (ESLint `--max-warnings 0`, then `prettier --check .`) |
| Type-check | `npm --prefix web run typecheck` |
| Test | `npm --prefix web test` (`vitest run`, then `node scripts/smoke.mjs`) |
| Smoke / build / format | `npm --prefix web run smoke` / `run build` / `run format` |

At 4e407c1: lint and typecheck clean; 71 files, 2,760 tests pass (~45 s); smoke 9/9 (includes
`next build`). `checks` in `config.json` are deliberately **null**: setting them was left to the
owner (REPORT.md: reply "set the checks as proposed"), and `tests/scaffold.test.ts` criterion 2
fails on any branch whose `config.json` differs from local `main`. Run the three by hand. No CI
for `web/` (`ci.yml`/`pipeline.yml` are Python only).

### Real-browser checks

No committed browser test. Playwright is **not** a dependency of `web/` (`scaffold.test.ts`
fails if one is added); tasks 207/209/210 (e2e suite) were rejected by the owner on 2026-12-28:
"browser tests come with the new pages", so the overhaul must amend that assertion when it adds
them. This sandbox has global Playwright 1.63 with Chromium: build, `next start` on a free port
with `CAFE_DATA_SOURCE=fixture`, then run a script kept outside the repo with
`NODE_PATH=$(npm root -g) node script.cjs` (`require('playwright')`). At 4e407c1, `/cafes`,
`/conflicts`, `/explore`, `/map` have no horizontal page scroll at 375px or 1280px.

## 4. Design system and shell (what slice 1 sits on)

- **Tokens:** `src/app/globals.css`, the only style file. `:root` holds `oklch` colours
  (background, card, popover, primary, secondary, accent, muted, destructive, warning, success,
  each with `-foreground`; border, input, ring), `--radius`, `--font-body`, `--font-code`.
  `@theme inline` maps them to Tailwind, wipes its palette (`--color-*: initial`), and sets the
  type scale, `--spacing` and the hard `--shadow-pop`. `@layer base` sets body colour and font.
- **`web/DESIGN.md`:** token meanings, component rules, per-page layouts, chart rules. All values
  are declared placeholders.
- **Enforcement:** `tests/design-tokens.test.ts` + `tests/helpers/colour-scan.ts` fail on hex,
  literal `rgb()/hsl()/oklch()` or palette classes in `src/components` and `src/app/**/*.tsx`
  (not `globals.css`). It **also requires** "placeholder" and "reference sites ... not supplied"
  in `DESIGN.md`'s first 15 lines, its five sections, and `ui/` button, badge, table, input,
  select, card, tabs. Slice 1 has to amend the placeholder assertion.
- **Primitives:** `src/components/ui/` (badge, button, card, input, native-select, select, table,
  tabs); "bold" look = `border-2`, `font-bold`/`extrabold`, `shadow-pop`, written in these **and
  inline in most pages and feature components**, so a token swap alone will not reach a warm
  look. Class join: `cn()` in `src/lib/utils.ts`.
- **Fonts:** system stacks only; no `next/font`, no font files. There is no `web/public/`, no
  image assets and no `<img>` or `next/image` anywhere.
- **Shell:** `src/app/layout.tsx` (101 lines) is header, nav and `<main>` (`max-w-7xl px-6 py-8`)
  in one file. **No footer, no separate header component, no route groups or nested layouts, no
  dark theme, no mobile menu** (rows just wrap). It is `force-dynamic`, calls `getDataset()` for
  a "fixture"/"live" + load-time label, and lists `NAV_LINKS` Cafes, Conflicts, Explore, Map,
  all owner pages. `/` redirects to `/cafes`.
- **Other shared UI:** `src/app/error.tsx`, `components/data-source-problem.tsx` (both say
  "viewer"). `public-map.tsx` reads `--primary` etc. at runtime and converts to rgba.

### Tests that pin the current shell (expect to amend)

- `tests/app-shell.test.tsx`: shell links limited to `/`, `/cafes`, `/conflicts`, `/explore`,
  `/map`; one nav link each; `/` redirects to `/cafes`.
- `tests/header-source-label.test.tsx` (source label and `<time>` in the header),
  `tests/header-phone-width.test.tsx` (`flex-wrap`, `whitespace-nowrap` classes).
- `scripts/smoke.mjs` + `tests/smoke.test.ts`: exact page list and texts; `/` ends at `/cafes`.
- `tests/readme-final.test.ts`, `scaffold.test.ts`: README must say "read-only", local only,
  and name the current pages and commands.

## 5. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | `/`, `/cafes`, `/cafes/[id]`, `/conflicts`, `/explore`, `/map`; layout, error, globals.css |
| `src/components/` | `cafes/`, `conflicts/`, `explore/`, `map/`, `ui/`, `data-source-problem.tsx` |
| `src/lib/data/` | Owner data layer: `getDataset()`, sources, zod `schema.ts`, types, `derive.ts` |
| `src/lib/public/` | `data.ts` (public columns, `toPublicDataset`, anon-key `getPublicDataset`); `profile.ts` (`publicCafeProfile`) |
| `src/lib/map/`, `cafes/`, `conflicts/`, `breakdown/` | Pure logic: map points and URL; list filter/sort (50/page) and detail; conflicts; group-by |
| `src/guards.test.ts` | No-write and no-secret guards |
| `fixtures/` | `dataset.json` (43 cafes, snapshot 2026-12-08) and README with the SQL |
| `scripts/`, `tests/` | Smoke run; page/component tests and `helpers/` (rows, fake Supabase, fake MapLibre) |

## 6. Data flow and tables

A page (`force-dynamic`) calls `getDataset()`: `CAFE_DATA_SOURCE` empty/`fixture` reads the
zod-checked JSON, `supabase` reads live, anything else throws `DataSourceError`. Loaded once per
process. Owner pages run pure functions over it; `/map` first projects it with
`toPublicDataset`. State lives in the URL. Pages render `DataSourceProblem` on that error.

Live reads go through `selectAll` in `src/lib/data/readonly-client.ts` (the only
`supabase-js` importer): SELECT only, explicit columns, pages of 1,000 by `id`. Nothing writes.

- **Owner** `data/supabase-source.ts` (`SUPABASE_SERVER_KEY`): every page.
- **Public** `public/data.ts` `getPublicDataset()` (`SUPABASE_ANON_KEY` only, never reviews):
  **used by no page**. Its live read returns nothing: the four tables have no RLS policies
  (finder opp. 52).

| Table | Rows | Owner reader | Public reader |
| --- | --- | --- | --- |
| `cafes` | 4,648 (4,606 coords, 2,921 website) | all rows; no `phone`, `opening_hours`, `neighborhood_code` | id, name, category, work_friendly, match_exclude, address, borough, zipcode, website, lat/lng |
| `cafe_mentions` | 1,915 (1,851 live) | live only | live with a `cafe_id`; no scores/reasons |
| `documents` | 338 | all; no `body`, `raw_meta` | public subset |
| `content_creators` | 20 | all | public subset |
| `cafe_match_reviews` | 4,868 (1,339 pending with candidate) | pending with a candidate | not read |
| `cafe_profiles` (new) | 531 | **not read** | **not read**; has the only anon SELECT policy (linked cafes) |

`cafe_profiles` (task 204-205): per-cafe `attributes`, counts, `work_friendly` + source and
evidence; refreshed by the pipeline. A natural source for verdicts and ranking (slices 2-3).

### Gaps the overhaul will meet

- 366 cafes are `work_friendly` (361 eligible with coords); 531 have live evidence.
- `opening_hours` is empty for all cafes and there is no photo column (finder opp. 90,
  proposed). Pages must look right without either.
- No neighborhood names: only NTA codes (`BK68`) on 2,167 cafes, unread by `web/`.
- `/cafes/[id]` is the owner page today; the brief gives owner pages `/admin/...` (slice 3 vs 5
  address clash is an open owner question in REPORT.md).

## 7. Rules the code follows

- **Eligible** = `match_exclude` null; a map point also needs both coordinates. `/map` shows
  work-friendly by default, `?show=all` all eligible, `?cafe=<id>` opens a panel (`lib/map/map.ts`;
  `isOnMap`/`mapLinkFor` drive "Show on map" links).
- **Public profile:** quotes only from confirmed mentions with a safe URL, max 3 each.
- **Match status:** only a null `cafe_id` is unmatched; scores are 0-100.
- **Conflicts:** config in `lib/conflicts/config.ts`; rule names to plain words in
  `components/conflicts/wording.ts`.
- **`/explore`:** 50 rows a page; `EXPLORE_ROWS_PAGE_SIZE` (1-50, read by the server page, parsed
  by `rowsPageSize`) is for browser tests only and is in no `.env` file (task 208).
- **Files:** kebab-case (older `EvidenceList.tsx`, `MentionMatchInfo.tsx`); named exports except
  pages/layout; header comment saying what and which task. Logic pure in `src/lib`; bad URL
  values ignored or clamped. Errors: only `DataSourceError`, matched by `name`.
- **Client/server:** `lib/data` and `lib/public/data.ts` are `server-only`;
  `server-only.test.ts` follows type imports too, so client files restate types.
- **Tests:** unit tests beside lib code, page tests in `tests/`, plain-sentence names, no network.

## 8. Fragile spots

- **Guards:** `guards.test.ts` rejects `.insert( .update( .upsert( .delete( .rpc(` anywhere in
  `src`/`scripts` (including `URLSearchParams.delete`), `service_role` strings and secret shapes.
- **Branch-diff tests** (against local `main`; keep it current): `scaffold.test.ts` fails on any
  change outside `web/`; `cafe-detail-by-source.test.tsx` freezes `EvidenceList.tsx`;
  `explore-rows-page-size-guards.test.ts` freezes `.env.example`. Slices that must touch those
  files need to amend the test.
- **Map never runs in a committed browser check** (fake MapLibre); tiles load at runtime.
- **`/map?show=all`** sends ~4,458 features in page props. The owner loader reads every row.
- **Live mode** is untested against the real database. `smoke.mjs` does not strip
  `SUPABASE_ANON_KEY` (harmless).
- **3 live match rules have no label** (`review_address_other_borough`,
  `review_borough_mismatch`, `review_flagged_generic`): add to `RULE_WORDS`.
- **Stale "3,529 pending reviews on one cafe" claim** in `README.md`, `conflicts-panel.tsx`,
  `wording.ts` and two test files.
- **Large files:** `app/cafes/[id]/page.tsx` (345), `map/public-map.tsx` (341); several test
  files exceed 900 lines. The fixture is frozen (SQL in `fixtures/README.md`).
