# CODEBASE: nyc-cafe-web

Map of `web/` at 25b680e (2026-12-09), after tasks 102-112, 157-158 and
163-165 (PRs #114-#116). Rules: `CLAUDE.md`, `factory/PROJECTS.md`; owner
decisions: `docs/frontend_brief.md`. Every URL parameter and wording choice is
in `web/README.md`; read it before changing a page. Counts queried 2026-12-09.

## 1. What it is

A **read-only, local-only data viewer for the owner** (opportunity 24): no
login, no writes. Cafe marks, the evidence behind them, three kinds of
conflict, and a group-by chart with click-through. This project owns `web/` and
`factory/nyc-cafe-web/` only; CI, migrations, views and roles belong to
`nyc-cafe-finder` (a need there is an opportunity or blocker, never an edit).

## 2. Stack

Next.js 16 (App Router, server components), React 19, TypeScript 6 strict,
Tailwind 4, shadcn/ui on Radix, Recharts 3, zod 4, `@supabase/supabase-js` 2
(server only). Dev: ESLint 9 (next core-web-vitals + typescript), Prettier 3,
Vitest 5 + jsdom + Testing Library. Node 22, npm 10. Alias `@/` = `web/src/`.

## 3. Commands (from the repo root)

| What | Command |
| --- | --- |
| Install | `npm --prefix web ci` |
| Run (owner's one command) | `npm --prefix web run viewer` (installs, then `next dev` on :3000) |
| Lint | `npm --prefix web run lint` (ESLint `--max-warnings 0`, then `prettier --check .`) |
| Type-check | `npm --prefix web run typecheck` (`tsc --noEmit`) |
| Test | `npm --prefix web test` (`vitest run`, then `node scripts/smoke.mjs`) |
| Smoke only | `npm --prefix web run smoke` (build, `next start` on a free port, fetch 7 URLs) |
| Build / format | `npm --prefix web run build` / `npm --prefix web run format` |

On 25b680e: lint, typecheck clean; Vitest 51 files, 1,924 tests (~40 s); smoke
adds `next build` (~1 min). `checks` in config are null: owner's call (REPORT).

## 4. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | Routes: `/` (redirects to `/cafes`), `/cafes`, `/cafes/[id]`, `/conflicts`, `/explore`; `layout.tsx` shell (header shows "fixture" or "live" + load time); `error.tsx` fallback; `globals.css` tokens |
| `src/lib/data/` | Data layer: `getDataset()`, sources, zod schema, types, derived rows |
| `src/lib/cafes/` | `query.ts` (cafe list URL parse, filter, sort, 50/page); `detail.ts` (`cafeDetail`, `parseCafeId`, `WORK_ATTRIBUTES`, `safeSourceUrl`); `by-source.ts` (`evidenceBySource`, `parseEvidenceView`, task 157) |
| `src/lib/conflicts/` | `computeConflicts(dataset)`; rules in `rules.ts`; lists and thresholds in `config.ts`; `unmatched.ts` (join, filter, sort, facets; task 163) |
| `src/lib/breakdown/` | `breakdown()`, `rowsBehind()`, `mentionRows()`, URL parse/serialise; dimensions in `dimensions.ts` |
| `src/components/` | `cafes/` (incl. `evidence-by-source.tsx`), `conflicts/` (section 6a), `explore/` (Recharts chart, controls, rows), `ui/` (shadcn primitives on tokens), `data-source-problem.tsx` |
| `src/guards.test.ts` | No-write and no-secret guards (see section 7) |
| `fixtures/` | `dataset.json` snapshot (43 cafes, 65 mentions, 35 docs, 5 creators, 9 reviews, taken 2026-12-08) and `README.md` saying how it was built |
| `scripts/smoke.mjs` | Smoke run, forces `CAFE_DATA_SOURCE=fixture`, strips Supabase env vars |
| `tests/` | Page and component tests (`*.test.tsx`), plus `helpers/` (row builders, fake Supabase, repo readers) |
| `DESIGN.md` | Token meanings and rules; all values are **placeholders** |
| `.env.example` | `CAFE_DATA_SOURCE`, `SUPABASE_URL`, `SUPABASE_SERVER_KEY`, no values |

## 5. Data flow

1. A page (`force-dynamic`) calls `getDataset()` (`src/lib/data/index.ts`).
2. `CAFE_DATA_SOURCE`: unset/empty/`fixture` -> `fixture-source.ts` (zod-checked
   `fixtures/dataset.json`); `supabase` -> `supabase-source.ts`; else
   `DataSourceError`. `assertNotEmpty` throws on zero cafes (wrong key + RLS).
3. The `Dataset` (`meta`, `cafes`, `mentions`, `documents`, `creators`,
   `matchReviews`) is memoised per process (failures are not); restart to reload.
4. Pages call pure functions (`filterCafes`, `cafeDetail`, `evidenceBySource`,
   `computeConflicts`, `breakdown`/`rowsBehind`, `evidenceRows`) and render.
   Client components get plain props; all state lives in the URL.
5. A page catches `DataSourceError` by `error.name` and renders
   `DataSourceProblem`; other errors reach `error.tsx`.

### Supabase tables: where read, never written

All reads are in `src/lib/data/supabase-source.ts` through `selectAll` in
`readonly-client.ts`, the only importer of `@supabase/supabase-js`. It issues
SELECTs only, with explicit column lists taken from the zod schema keys, in
pages of 1,000 ordered by `id`. Nothing in `web/` writes, calls RPCs or reads
views.

| Table | Rows now | Read with | Used for |
| --- | --- | --- | --- |
| `cafes` | 4,648 | all rows; schema columns (no `phone`) | list, detail, breakdown |
| `cafe_mentions` | 605 (541 live) | `superseded_at is null` | evidence, match info, conflicts |
| `documents` | 168 | all rows; no `body`, no `raw_meta` | quotes' source, date, type |
| `content_creators` | 20 | all rows | creator name on quotes |
| `cafe_match_reviews` | 4,868 (1,339 pending with a candidate) | `status = 'pending'` and `candidate_cafe_id not null` | identity doubt |

Not read: `cafe_sources`, `cafe_field_sources`, `harvest_requests`,
`_cafes_raw`, views, `trace_cafe`; evidence rows are rebuilt by `evidenceRows`
(`derive.ts`). Live `published_at` offsets `+00` are normalised to `+00:00`.

## 6. Domain rules in code

- **Match status** (`derive.ts`): only a null `cafe_id` means unmatched;
  otherwise `needs_review` splits matched from matched-needs-review. Scores are
  0 to 100 and shown as stored ("47.06 / 100").
- **Conflicts** (`conflicts/config.ts`): `COMPARABLE_ATTRIBUTES` (14 keys;
  free-text keys like `vibe` are never compared), `LOW_MATCH_SCORE = 80`,
  `CLOSE_CANDIDATE_GAP = 10`, `SOURCE_CONFLICT_RULES` (address, street, other
  branch). Values compared after trim and lower-case; a value is dated by its
  latest source; ties or an undated side give no newer/older result.
- **Breakdown** (`breakdown/dimensions.ts`): cafe and mention dimensions;
  `(none)` and `(unmatched)` sort last. Components never restate `config.ts`.
- **Cafe detail evidence views** (tasks 157, 158): `?view=source` picks "By
  source" (`parseEvidenceView`), else "By attribute"; `ViewToggle` (two `Link`s,
  `aria-current`) is local to `app/cafes/[id]/page.tsx`. `evidenceBySource`
  gives one card per document (newest first), quotes grouped by collapsed exact
  text with their `supports` and sentiments; rendered by `EvidenceBySource`
  reusing `Missing`, `PublishedDate`, `SourceLink` from `EvidenceList.tsx`.

### 6a. `/conflicts`, identity doubt and unmatched mentions

- **Page** `app/conflicts/page.tsx`: `parseConflictsQuery` ->
  `computeConflicts(dataset)` -> `{ byCafe, unmatchedMentions }`. Unmatched =
  `cafe_id === null` plus a `mentionDoubtReasons` reason (`low_score`,
  `close_candidates`, `sources_disagree`), as `MentionDoubt`, in dataset order.
- **List pipeline** (tasks 163-165, identity-doubt tab): `joinUnmatched` ->
  `unmatchedFacets` (whole list) -> `filterUnmatched` (rule, source,
  hide `review_no_candidates`; AND) -> `sortUnmatched` (`as_listed`|`score`) ->
  `pageOf` (50, clamps). A rule/source not in the facets is dropped.
- **URL** `conflicts-url.ts`: `tab`, `page`, `rule`, `source`
  (`^[a-z0-9_]{1,64}$`), `hide=no_candidates`, `sort=score`; bad values read as
  defaults. `conflictsHref(tab, page, list)` drops defaults and keeps the list
  params; `tests/conflicts-readme-params.test.ts` checks the README table.
- **Render**: `unmatched-filters.tsx` (plain GET `<form>`, `NativeSelect`),
  `unmatched-mentions.tsx` (score, rule label from `wording.ts`, reasons,
  candidates, `SourceLink`). Builders: `tests/helpers/{conflicts,unmatched-filters}.ts`.

## 7. Conventions

- **Files:** kebab-case, except older `EvidenceList.tsx`, `MentionMatchInfo.tsx`.
  Named exports, except Next.js pages and layout.
- **Header comment** on each module: what it is, which task added it, server
  only or client safe.
- **Pure core, thin pages:** logic in `src/lib/**` as pure, non-mutating
  functions over `Dataset`; pages parse `searchParams`, call them, render. Bad
  URL values are ignored or clamped, never an error.
- **Errors:** only `DataSourceError` (owner-readable, names the variable or
  table, never the key), recognised by `name`.
- **Types:** `z.infer` from the zod schemas. Attribute values may be string,
  boolean, number or array.
- **Styling:** token colours only; `tests/design-tokens.test.ts` fails on any
  literal colour or Tailwind palette class.
- **Tests:** unit tests beside lib code (`src/lib/**/x.test.ts`), page and
  component tests in `tests/`, rows from `tests/helpers/rows.ts`; fixture tests
  assert facts about the snapshot; live tests use `tests/helpers/fake-supabase.ts`
  (no network). Test names are plain sentences, often "criterion N" blocks.
- **Guards in `npm test`:** `src/guards.test.ts` fails on insert, update,
  upsert, delete, RPC or service-role strings in `src/`/`scripts/`, key- or
  host-shaped text in tracked files, and tracked `.env*` other than
  `.env.example`. Also `tests/clean-tree.test.ts`, `tests/readme-final.test.ts`.

## 8. Known gaps and fragile spots

- **`app/cafes/[id]/page.tsx` has grown** (~340 lines with `AttributeSections`,
  `ViewToggle`, `Evidence`); the toggle is local to the page, not a reusable
  component. `pageOf` lives in `conflicts-url.ts`, `/cafes` has its own paging.
- **No CI for `web/`** (workflows run only Python); a `nyc-cafe-finder` need.
- **Live mode is untested against the real database** (fake client only) and
  loads everything into memory once per process.
- **Wrong "3,529 pending reviews on one cafe" claim** in `web/README.md`,
  `conflicts-panel.tsx`, `tests/helpers/conflicts.ts`: those reviews have a
  null `candidate_cafe_id` (filtered out); the most on one cafe is 11.
- **Fixture is a frozen 2026-12-08 snapshot**; no regeneration script, only
  the SQL in `fixtures/README.md`. Schema drift shows only in live mode.
- **Design tokens are placeholders** until the owner supplies reference sites.
- **Large test files** (700 to 1,100 lines); a rule change moves many assertions.
- **Open owner decisions** (brief): reference sites; first five questions;
  key or read-only role for live mode; data-contract views on `nyc-cafe-finder`.

## 9. For the public map (opportunity 8)

Facts the planner needs, checked 2026-12-09 against the live database.

- **All routes are owner-only** (scores, conflicts, data-source header); a
  public page wants its own route group and layout.
- **Data loading (task 112):** one `getDataset()`, fixture by default;
  `CAFE_DATA_SOURCE=supabase` uses `SUPABASE_URL` + `SUPABASE_SERVER_KEY`,
  server side only (`server-only`). Smoke and cloud agents use the fixture.
- **No coordinates in the app yet.** `cafes.latitude`/`longitude` exist in the
  database (double precision; 4,606 of 4,648 rows set) but are not in
  `cafeSchema`, `supabase-source.ts` or the fixture; a map must add them to
  all three (fixture SQL in `fixtures/README.md`). `opening_hours` is unread too.
- **Work-friendly default:** live `work_friendly` true 272, null 4,376, false 0
  (fixture: 3 true); 184 cafes have a live mention; `match_exclude` set on 148,
  `is_airport` on 20. What counts as "eligible" is a planning decision.
- **Anon / publishable key reads nothing.** RLS is on for every data table
  (`cafes`, `cafe_mentions`, `documents`, `content_creators`, reviews, sources,
  raw) with **zero policies**; `anon` has SELECT grants but gets no rows. Views
  `attribute_evidence`, `cafe_field_provenance` are `security_invoker`, so also
  empty. An anon-key map needs `nyc-cafe-finder` to add SELECT policies or
  public views by migration (blocker or proposed opportunity there, not a
  `web/` edit), choosing public columns (never `phone`, `body`, `raw_meta`).
- **Reusable:** `getDataset()`/`Dataset`; `cafeDetail`, `WORK_ATTRIBUTES`,
  `attributeLabel`, `formatValue` (detail panel); `evidenceRows`,
  `evidenceBySource` (quotes with source, date, author); `PublishedDate`,
  `SourceLink` (keeps `safeSourceUrl`), `Missing`; `mark-badges.tsx`;
  `parseCafeQuery`'s `work_friendly` filter as a model for a URL show-all
  toggle; `ui/` primitives and (placeholder) tokens.
- **Not present:** no map library (needs free tiles with no API key, per
  CLAUDE.md), no client-side Supabase, no `NEXT_PUBLIC_*` vars, no deployment
  target, no CI for `web/`. `src/guards.test.ts` flags key-shaped text.
