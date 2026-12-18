# CODEBASE: nyc-cafe-web

Map of `web/` at 5efec19 (2026-12-18), after tasks 102-112, 157-158, 163-165,
169-174, 194-195, 201-202 (PRs #114-#143). Rules: `CLAUDE.md`, `factory/PROJECTS.md`; owner
decisions: `docs/frontend_brief.md`. Every URL parameter and wording choice is
in `web/README.md`; read it before changing a page. Counts queried 2026-12-18.

## 1. What it is

A **read-only, local-only data viewer for the owner** (opportunity 24): no
login, no writes. Cafe marks, evidence, three kinds of conflict, a group-by
chart, and (opportunity 8, tasks 169-174) a **cafe map** at `/map` showing only
public columns. The map is still local only (owner decision 2026-12-17). This
project owns `web/` and `factory/nyc-cafe-web/`; CI, migrations, views, RLS
and roles belong to `nyc-cafe-finder` (a need there is an opportunity or
blocker, never an edit).

## 2. Stack

Next.js 16 (App Router, server components), React 19, TypeScript 6 strict,
Tailwind 4, shadcn/ui on Radix, Recharts 3, **MapLibre GL JS 6.22.0** (pinned
exact) on OpenFreeMap "liberty" tiles (no key), zod 4, `@supabase/supabase-js`
2 (server only). Dev: ESLint 9, Prettier 3, Vitest 5 + jsdom + Testing
Library. Node 22, npm 10. Alias `@/` = `web/src/`.

## 3. Commands (from the repo root)

| What | Command |
| --- | --- |
| Install | `npm --prefix web ci` |
| Run (owner's one command) | `npm --prefix web run viewer` (installs, then `next dev` on :3000) |
| Lint | `npm --prefix web run lint` (ESLint `--max-warnings 0`, then `prettier --check .`) |
| Type-check | `npm --prefix web run typecheck` (`tsc --noEmit`) |
| Test | `npm --prefix web test` (`vitest run`, then `node scripts/smoke.mjs`) |
| Smoke only | `npm --prefix web run smoke` (build, `next start` on a free port, fetch 9 URLs) |
| Build / format | `npm --prefix web run build` / `npm --prefix web run format` |

On 5efec19 (run 2026-12-18): lint, typecheck clean; Vitest 68 files, 2,653
tests (~37 s; 1 fails only against a stale local `main`, section 8); smoke 9/9
pages (adds `next build`, ~1 min). `checks` in config stay null: owner's call.

## 4. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | Routes: `/` (redirects to `/cafes`), `/cafes`, `/cafes/[id]`, `/conflicts`, `/explore`, `/map`; `layout.tsx` shell (nav incl. "Map"; header shows "fixture"/"live" + load time); `error.tsx`; `globals.css` tokens |
| `src/lib/data/` | Owner data layer: `getDataset()`, sources, zod schema (now with `latitude`/`longitude`), types, derived rows |
| `src/lib/public/` | `data.ts` (task 170: public-column schemas, `toPublicDataset`, anon-key `getPublicDataset`); `profile.ts` (task 172: `publicCafeProfile`) |
| `src/lib/map/map.ts` | Task 171: `mapPoints`, `toGeoJson`, `parseMapQuery`, `mapHref`; task 201: `isOnMap`, `mapLinkFor` (section 6d) |
| `src/lib/cafes/` | `query.ts` (list parse/filter/sort, 50/page); `detail.ts` (`cafeDetail`, `parseCafeId`, `WORK_ATTRIBUTES`, `safeSourceUrl`); `by-source.ts` |
| `src/lib/conflicts/` | `computeConflicts`; `rules.ts`; `config.ts` (lists, thresholds); `unmatched.ts` |
| `src/lib/breakdown/` | `breakdown()`, `rowsBehind()`, `mentionRows()`, URL parse; `dimensions.ts` |
| `src/components/` | `cafes/`, `conflicts/`, `explore/`, `map/` (section 6c), `ui/` (shadcn on tokens), `data-source-problem.tsx` |
| `src/guards.test.ts` | No-write and no-secret guards (section 7) |
| `fixtures/` | `dataset.json` (43 cafes, 65 mentions, 35 docs, 5 creators, 9 reviews; snapshot 2026-12-08, coordinates added 2026-12-09) and `README.md` with the SQL |
| `scripts/smoke.mjs` | Smoke run; forces `CAFE_DATA_SOURCE=fixture`, strips `SUPABASE_URL`/`SUPABASE_SERVER_KEY` |
| `tests/` | Page/component tests; `helpers/` (rows, fake Supabase, `fake-maplibre.ts`, `map-page.tsx`, repo readers) |
| `DESIGN.md` | Token meanings; all values are **placeholders** |
| `.env.example` | `CAFE_DATA_SOURCE`, `SUPABASE_URL`, `SUPABASE_SERVER_KEY`, `SUPABASE_ANON_KEY`, no values |

## 5. Data flow

1. A page (`force-dynamic`) calls `getDataset()` (`src/lib/data/index.ts`).
2. `CAFE_DATA_SOURCE`: unset/empty/`fixture` -> `fixture-source.ts` (zod-checked
   `fixtures/dataset.json`); `supabase` -> `supabase-source.ts`; else
   `DataSourceError`. `assertNotEmpty` throws on zero cafes.
3. The `Dataset` (`meta`, `cafes`, `mentions`, `documents`, `creators`,
   `matchReviews`) is memoised per process (failures are not); restart to reload.
4. Owner pages call pure functions (`filterCafes`, `cafeDetail`,
   `evidenceBySource`, `computeConflicts`, `breakdown`, `evidenceRows`).
   `/map` instead calls `toPublicDataset(await getDataset())` and then
   `mapPoints`/`toGeoJson`/`publicCafeProfile`. All state lives in the URL.
5. A page catches `DataSourceError` by `error.name` and renders
   `DataSourceProblem`; other errors reach `error.tsx`.

### Supabase tables: where read, never written

All reads go through `selectAll` in `src/lib/data/readonly-client.ts`, the
only importer of `@supabase/supabase-js`: SELECTs only, explicit column lists
from zod schema keys, pages of 1,000 ordered by `id`. Nothing writes, calls
RPCs or reads views. Two readers:

- **Owner** `src/lib/data/supabase-source.ts` (`SUPABASE_SERVER_KEY`), used by every page.
- **Public** `src/lib/public/data.ts` `getPublicDataset()` (`SUPABASE_ANON_KEY`,
  never the server key, never reviews). **No page uses it yet**; `/map` uses
  the owner dataset projected by `toPublicDataset`.

| Table | Rows now | Owner reader | Public reader (public columns only) |
| --- | --- | --- | --- |
| `cafes` | 4,648 (4,606 with coords) | all rows; schema columns (no `phone`) | id, name, category, work_friendly, match_exclude, address, borough, zipcode, website, lat/lng |
| `cafe_mentions` | 1,807 (1,743 live) | `superseded_at is null` | live and `cafe_id not null`; no scores/reasons/candidates |
| `documents` | 333 | all rows; no `body`, `raw_meta` | public subset |
| `content_creators` | 20 | all rows | public subset |
| `cafe_match_reviews` | 4,868 (1,339 pending with a candidate) | `status = 'pending'`, `candidate_cafe_id not null` | not read |

Not read: `cafe_sources`, `cafe_field_sources`, `harvest_requests`,
`_cafes_raw`, views, `trace_cafe`. Live `published_at` `+00` -> `+00:00` in both readers.

## 6. Domain rules in code

- **Match status** (`derive.ts`): only a null `cafe_id` means unmatched;
  `needs_review` splits matched from matched-needs-review. Scores 0 to 100.
- **Conflicts** (`conflicts/config.ts`): `COMPARABLE_ATTRIBUTES` (14 keys),
  `LOW_MATCH_SCORE = 80`, `CLOSE_CANDIDATE_GAP = 10`, `SOURCE_CONFLICT_RULES`.
  Values compared trimmed, lower-cased; dated by latest source.
- **Breakdown** (`dimensions.ts`): `(none)` and `(unmatched)` sort last.
- **Cafe detail views** (157, 158): `?view=source` -> "By source", else "By
  attribute"; `ViewToggle` is local to `app/cafes/[id]/page.tsx`.

### 6a. `/conflicts`

`parseConflictsQuery` -> `computeConflicts` -> `{ byCafe, unmatchedMentions }`.
Unmatched list: `joinUnmatched` -> `unmatchedFacets` -> `filterUnmatched` ->
`sortUnmatched` -> `pageOf` (50). URL helpers in `conflicts-url.ts`
(`tab`, `page`, `rule`, `source`, `hide=no_candidates`, `sort=score`);
`tests/conflicts-readme-params.test.ts` checks the README table.

### 6b. Match rule labels (tasks 194-195)

- `conflicts/wording.ts`: `RULE_WORDS` (22 rules -> plain words, each citing its
  pipeline file), `KNOWN_RULES`, `ruleLabel()` (own-property lookup, else "Other
  match rule (<raw>)"); the `/conflicts` rule filter options use `ruleLabel`.
- `conflicts/rule-name.tsx` `RuleName` (label, raw name small mono) at 3 sites:
  `unmatched-mentions.tsx`, `MentionMatchInfo.tsx`, `conflicts-panel.tsx`.

### 6c. Public map and profile (tasks 169-174)

- **Eligible** = `match_exclude` null (airport cafes stay). A point needs both
  coordinates finite. Default shows `work_friendly === true` only; `?show=all`
  every mapped cafe. Live: 4,500 eligible, 4,458 mapped, 269 work-friendly
  mapped (fixture: 3 work-friendly with coords; cafe 163 has none).
- **URL** (`parseMapQuery`/`mapHref`): `show=all`, `cafe=<id>` (via
  `parseCafeId`); defaults dropped. An eligible non-work-friendly `cafe` forces
  show-all; unknown or excluded id -> "Cafe not found".
- **Profile** (`publicCafeProfile`): only quotes from confirmed mentions
  (`needs_review` false) with a safe URL; attributes with no quote omitted;
  max 3 quotes (`MAX_QUOTES_PER_ATTRIBUTE`), newest first; `WORK_ATTRIBUTES` first.
- **Components** (`src/components/map/`): `public-map.tsx` (client MapLibre, clustered
  GeoJSON, click `router.push(..., {scroll:false})`, token colours as rgba, `setWorkerUrl`
  fix, no-WebGL message); `map-view.tsx` (`next/dynamic`, `ssr:false`); `panel-into-view.tsx` (phones).
- **Page** `app/map/page.tsx` holds `CafePanel`, `QuoteItem`; no scores or owner links.

### 6d. "Show on map" links (tasks 201-202, opportunity 62)

- `isOnMap` (eligible, both coordinates finite) is shared with `mapPoints`, so a
  link never lands on "Cafe not found"; `mapLinkFor` -> `/map?cafe=<id>` or null.
- `components/cafes/show-on-map-link.tsx` `ShowOnMapLink` (server, renders nothing
  when null): under the name in `cafe-table.tsx` rows, beside the address on
  `/cafes/[id]`. Fixture: 38 of 43 linked. Tests: `map-link.test.ts`, `tests/*-map-link.test.tsx`.

## 7. Conventions

- **Files:** kebab-case (except older `EvidenceList.tsx`, `MentionMatchInfo.tsx`);
  named exports except pages and layout; a header comment says what, which task.
- **Pure core, thin pages:** logic in `src/lib/**`, pure and non-mutating;
  bad URL values ignored or clamped, never an error.
- **Client/server split:** `src/lib/public/data.ts` and `src/lib/data` are
  `server-only`; `server-only.test.ts` fails if a `"use client"` file reaches
  them, **following type imports too**, so client map files restate types
  (`PublicMapGeoJson`) instead of importing `@/lib/map/map`.
- **Errors:** only `DataSourceError` (names the variable or table, never the key), matched by `name`.
- **Types:** `z.infer` from zod; public schemas are `.pick()` allowlists.
- **Styling:** token colours only; `tests/design-tokens.test.ts` fails on
  literal colours or palette classes (map component included).
- **Tests:** unit tests beside lib code, page/component tests in `tests/`,
  rows from `tests/helpers/rows.ts`; live paths use `fake-supabase.ts`, the map
  uses `fake-maplibre.ts` (no network, no WebGL). Names are plain sentences,
  often "criterion N" blocks. `tests/public-map-package.test.ts` checks the
  exact pin and no keyed map service.
- **Guards in `npm test`:** `src/guards.test.ts` (no insert/update/upsert/
  delete/RPC/service-role strings, no key- or host-shaped text, no tracked
  `.env*` but `.env.example`), `tests/clean-tree.test.ts`, `tests/readme-final.test.ts`.

## 8. Known gaps and fragile spots

- **`getPublicDataset()` is unused by any page** (tests only) and returns nothing live:
  **zero RLS policies** on the four tables (2026-12-18); waits on `nyc-cafe-finder` opp. 52.
- **`smoke.mjs` does not strip `SUPABASE_ANON_KEY`** (harmless; fixture forced).
- **`tests/scaffold.test.ts` criterion 7** diffs against local `main` (`baseRef`): fails
  when local `main` is stale or the branch touches files outside `web/` (e.g. `factory/`).
- **Map is not exercised in a real browser by any check**: smoke fetches HTML
  only and the component tests use a fake MapLibre. Tiles and style load from
  `tiles.openfreemap.org` at runtime (offline = blank map).
- **`/map` sends every point as GeoJSON in the page props**: fine for 269
  default points; `show=all` live is ~4,458 features per request.
- **3 live rules have no label** (`review_address_other_borough`, `review_borough_mismatch`,
  `review_flagged_generic`): shown as "Other match rule (...)"; add to `RULE_WORDS`.
- **Two large files:** `app/cafes/[id]/page.tsx` (345 lines), `components/map/public-map.tsx` (341).
- **No CI for `web/`** (`ci.yml`/`pipeline.yml` run only Python); a `nyc-cafe-finder` need.
- **Live mode untested against the real database**; loads all rows once per process.
- **Wrong "3,529 pending reviews on one cafe" claim** still in `web/README.md`,
  `conflicts-panel.tsx`, `wording.ts`, `tests/helpers/`, `cafe-detail-conflicts.test.tsx`:
  those reviews have a null candidate (filtered out); the most on one cafe is 11.
- **Fixture is frozen** (SQL in `fixtures/README.md`; coordinates need `set extra_float_digits = 3`).
- **Large test files** (500 to 1,130 lines: `profile.test.ts`, `map.test.ts`,
  `rule-label-sites.test.tsx`, `cafe-detail-map-link.test.tsx`, `cafes-page-map-link.test.tsx`).
- **Open owner decisions:** reference sites (tokens are placeholders); first five questions;
  public deployment and when the map leaves local-only; which columns are public (anon policies).
