# CODEBASE: nyc-cafe-web

Map of `web/`, refreshed 2026-12-09 after tasks 102 to 112 (last: task 112, live
Supabase source, PR #107). Rules: `CLAUDE.md`, `factory/PROJECTS.md`; owner
decisions: `docs/frontend_brief.md`. Full user-facing detail (every URL
parameter, every wording choice) is in `web/README.md`; read it before changing
a page. Row counts were queried 2026-12-09 and move when the pipeline runs.

## 1. What it is

A **read-only, local-only data viewer for the owner** (opportunity 24): desktop
web, no login, no writes. It shows what each cafe is marked as, the evidence
behind it, three kinds of conflict, and a group-by chart with click-through to
rows. The public map (opportunity 8) is later and should reuse this scaffold.
Scope: this project owns `web/` and `factory/nyc-cafe-web/` only. CI
(`.github/`), migrations, views and roles belong to `nyc-cafe-finder`; a need
there is a proposed opportunity or a blocker, never a quiet edit.

## 2. Stack

Next.js 16 (App Router, server components), React 19, TypeScript 6 `strict`,
Tailwind 4 (`@tailwindcss/postcss`), shadcn/ui on Radix, Recharts 3, zod 4,
`@supabase/supabase-js` 2 (server only), `server-only`. Dev: ESLint 9 flat
config (`eslint-config-next` core-web-vitals + typescript), Prettier 3, Vitest 5
with jsdom and React Testing Library. Node 22, npm 10, committed
`web/package-lock.json`. Path alias `@/` = `web/src/`.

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

State on main 2026-12-09: lint and typecheck clean; Vitest 43 files, 1,547
tests, all pass (~40 s). The smoke run needs a working `next build` (~1 min more).
`checks` in `factory/nyc-cafe-web/config.json` are still **null**; they should
be the lint, typecheck and test commands above.

## 4. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | Routes: `/` (redirects to `/cafes`), `/cafes`, `/cafes/[id]`, `/conflicts`, `/explore`; `layout.tsx` shell (header shows "fixture" or "live" + load time); `error.tsx` fallback; `globals.css` tokens |
| `src/lib/data/` | Data layer: `getDataset()`, sources, zod schema, types, derived rows |
| `src/lib/cafes/` | `query.ts` (cafe list URL parse, filter, sort, 50/page); `detail.ts` (`cafeDetail`, `parseCafeId`, `WORK_ATTRIBUTES`, `safeSourceUrl`) |
| `src/lib/conflicts/` | `computeConflicts(dataset)`; rules in `rules.ts`; lists and thresholds in `config.ts` |
| `src/lib/breakdown/` | `breakdown()`, `rowsBehind()`, `mentionRows()`, URL parse/serialise; dimensions in `dimensions.ts` |
| `src/components/` | `cafes/`, `conflicts/` (incl. `wording.ts`, URL helper), `explore/` (Recharts chart, controls, rows), `ui/` (shadcn primitives on tokens), `data-source-problem.tsx` |
| `src/guards.test.ts` | No-write and no-secret guards (see section 7) |
| `fixtures/` | `dataset.json` snapshot (43 cafes, 65 mentions, 35 docs, 5 creators, 9 reviews, taken 2026-12-08) and `README.md` saying how it was built |
| `scripts/smoke.mjs` | Smoke run, forces `CAFE_DATA_SOURCE=fixture`, strips Supabase env vars |
| `tests/` | Page and component tests (`*.test.tsx`), plus `helpers/` (row builders, fake Supabase, repo readers) |
| `DESIGN.md` | Token meanings and rules; all values are **placeholders** |
| `.env.example` | `CAFE_DATA_SOURCE`, `SUPABASE_URL`, `SUPABASE_SERVER_KEY`, no values |

## 5. Data flow

1. A page (`force-dynamic`, never prerendered) calls `getDataset()` from
   `src/lib/data/index.ts` (`server-only`).
2. `CAFE_DATA_SOURCE` picks the source: unset, empty or `fixture` gives
   `fixture-source.ts` (imports `fixtures/dataset.json`, validates with
   `datasetSchema`); `supabase` gives `supabase-source.ts`; anything else
   throws `DataSourceError`.
3. `assertNotEmpty` throws if there are no cafes (RLS with no policies makes a
   wrong key read zero rows silently).
4. The resulting `Dataset` (`meta`, `cafes`, `mentions`, `documents`,
   `creators`, `matchReviews`) is memoised per server process; a failed load is
   not memoised. Restart the server to see new data.
5. Pages pass it to pure functions (`filterCafes`, `cafeDetail`,
   `computeConflicts`, `breakdown`/`rowsBehind`, `evidenceRows`) and render.
   Client components receive plain props; all state lives in the URL.
6. A page catches `DataSourceError` by `error.name` and renders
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

Not read by the viewer: `cafe_sources`, `cafe_field_sources`,
`harvest_requests`, `_cafes_raw`, views `attribute_evidence` and
`cafe_field_provenance`, function `trace_cafe`. The viewer rebuilds evidence
rows itself (`evidenceRows` in `derive.ts`), so it does not depend on the views.
Live `documents.published_at` with an hours-only offset (`+00`) is normalised
to `+00:00` before use.

## 6. Domain rules in code

- **Match status** (`derive.ts`): only a null `cafe_id` means unmatched;
  otherwise `needs_review` splits matched from matched-needs-review. Scores are
  0 to 100 and shown as stored ("47.06 / 100").
- **Conflicts** (`conflicts/config.ts`): `COMPARABLE_ATTRIBUTES` (14 keys;
  free-text keys like `vibe` are never compared), `LOW_MATCH_SCORE = 80`,
  `CLOSE_CANDIDATE_GAP = 10`, `SOURCE_CONFLICT_RULES` (address, street, other
  branch). Values compared after trim and lower-case; a value is dated by its
  latest source; ties or an undated side give no newer/older result.
- **Breakdown** (`breakdown/dimensions.ts`): cafes by borough, category, work
  friendly, match exclusion; mentions by borough, category, source, sentiment,
  attribute, match status. `(none)` and `(unmatched)` sort last.
- The detail panel and `/conflicts` read `config.ts` (via `how-decided.tsx`); rules are never
  restated in components.

## 7. Conventions

- **Files:** kebab-case for most components and lib files
  (`cafe-table.tsx`, `supabase-source.ts`); two older components are PascalCase
  (`EvidenceList.tsx`, `MentionMatchInfo.tsx`). Exports are named, not default,
  except Next.js pages and layout.
- **Header comment** on each module says what it is, which task added it, and
  whether it is server only or safe for client code.
- **Pure core, thin pages:** logic lives in `src/lib/**` as pure functions over
  `Dataset` that never mutate input; pages parse `searchParams`, call them, and
  render. Unknown or bad URL values are ignored or clamped, never an error.
- **Errors:** one error type, `DataSourceError`, with owner-readable messages
  that name the variable or table and never the key. Recognised by `name`.
- **Types:** derived from zod schemas (`types.ts` uses `z.infer`), so schema and
  types cannot drift. Attribute values may be string, boolean, number or array.
- **Styling:** colours from tokens only; Tailwind's palette is switched off and
  `tests/design-tokens.test.ts` fails on any literal colour or palette class.
- **Tests:** unit tests sit beside lib code (`src/lib/**/x.test.ts`); page and
  component tests in `tests/`. Rows are built with `tests/helpers/rows.ts`
  (made-up text, schema-valid); fixture tests assert facts about the real
  snapshot; live source tests mock `@supabase/supabase-js` with
  `tests/helpers/fake-supabase.ts` (no network). Test names are plain sentences.
- **Guards in `npm test`:** `src/guards.test.ts` fails on any insert, update,
  upsert, delete, RPC or service-role string under `src/` or `scripts/`, on
  anything shaped like a key, token or Supabase host in a tracked file, and on
  any tracked `.env*` other than `.env.example`. `tests/clean-tree.test.ts` (running Next writes no files into the repo) and
  `tests/readme-final.test.ts` (README content) also run.

## 8. Known gaps and fragile spots

- **`checks` are null** in `factory/nyc-cafe-web/config.json`, although the
  commands exist and pass. Fill them in (lint, typecheck, test from section 3).
- **No CI for `web/`.** `.github/workflows/ci.yml` and `pipeline.yml` run only
  Python; `web/` checks run only in factory runs. Needs a `nyc-cafe-finder`
  opportunity.
- **Live mode is untested against the real database.** Cloud agents have no
  key; task 112 was tested only with the fake client. The owner's first live
  run may surface schema mismatches (each would show as a `DataSourceError`
  naming the table and row).
- **Live mode loads everything into memory** (4,648 cafes, 541 mentions, 1,339
  reviews) on first request, and never refreshes until restart. Fine now; will
  not scale to the public map.
- **Wrong "3,529 pending reviews on one cafe" claim** in `web/README.md`,
  `conflicts-panel.tsx`, `tests/helpers/conflicts.ts` and a test name. In the
  database those 3,529 pending reviews have a **null** `candidate_cafe_id` (and
  the live source filters them out); the most any one cafe has is 11. The code
  path (show count, list first 20) is harmless, but the text is wrong.
- **Fixture is a frozen 2026-12-08 snapshot** copied via MCP; there is no
  script in `web/scripts/` to regenerate it, only the SQL in
  `fixtures/README.md`. Schema drift in the pipeline is caught only in live mode.
- **Design tokens are placeholders** until the owner supplies reference sites.
- **Large test files** (several of 800 to 1,100 lines, e.g.
  `src/lib/data/fixture.test.ts`, `query.test.ts`) and 1,547 tests make the
  suite ~40 s; change a rule and expect many fixture assertions to move.
- **Open owner decisions** (brief): reference sites; the first five questions
  the viewer must answer; which key or read-only role for live mode; whether to
  add data-contract views on `nyc-cafe-finder`.
