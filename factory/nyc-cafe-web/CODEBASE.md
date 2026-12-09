# CODEBASE: nyc-cafe-web

Map of `web/` at cc003b8 (2026-12-09), after tasks 102-112, 157 (evidence by
source, PR #110) and 158 (view toggle, PR #111). Rules: `CLAUDE.md`,
`factory/PROJECTS.md`; owner decisions: `docs/frontend_brief.md`. Every URL
parameter and wording choice is in `web/README.md`; read it before changing a
page. Row counts queried 2026-12-09.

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

On cc003b8: lint and typecheck clean; Vitest 45 files, 1,655 tests pass
(~31 s); smoke adds a `next build` (~1 min). `checks` in `config.json` are still
**null**; they should be the lint, typecheck and test commands above.

## 4. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | Routes: `/` (redirects to `/cafes`), `/cafes`, `/cafes/[id]`, `/conflicts`, `/explore`; `layout.tsx` shell (header shows "fixture" or "live" + load time); `error.tsx` fallback; `globals.css` tokens |
| `src/lib/data/` | Data layer: `getDataset()`, sources, zod schema, types, derived rows |
| `src/lib/cafes/` | `query.ts` (cafe list URL parse, filter, sort, 50/page); `detail.ts` (`cafeDetail`, `parseCafeId`, `WORK_ATTRIBUTES`, `safeSourceUrl`); `by-source.ts` (`evidenceBySource`, `parseEvidenceView`, task 157) |
| `src/lib/conflicts/` | `computeConflicts(dataset)`; rules in `rules.ts`; lists and thresholds in `config.ts` |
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
- **Cafe detail evidence views** (tasks 157, 158): `?view=source` (first value,
  exactly) picks "By source", anything else "By attribute" (`parseEvidenceView`).
  `ViewToggle` in `app/cafes/[id]/page.tsx` is two plain `Link`s with
  `aria-current="page"`, inside `nav aria-label="Evidence layout"`. By source:
  `evidenceBySource(evidenceRows({...dataset, mentions}))` gives one card per
  `document_id` (newest `published_at` first, undated last, ties by id), quotes
  grouped by whitespace-collapsed exact text (blank = one `quote: null` group),
  each with its `supports` (mention, attribute, value) and distinct sentiments;
  author = `creator_name`, else `account_handle`. Rendered by
  `EvidenceBySource`, reusing `Missing`, `PublishedDate`, `SourceLink` from
  `EvidenceList.tsx`. Marks, conflicts panel and Mentions are the same in both.

### 6a. `/conflicts`, identity doubt and unmatched mentions

- **Page** `src/app/conflicts/page.tsx`: `parseConflictsQuery` ->
  `computeConflicts(dataset)` -> `{ byCafe, unmatchedMentions }`; tabs with cafe
  counts (`conflict-tabs.tsx`), `conflict-cafe-list.tsx`, `how-decided.tsx`.
- **URL** `src/components/conflicts/conflicts-url.ts`: `tab` (one of
  `CONFLICT_KINDS`, default `attribute_disagreement`) and `page` (digits only,
  >= 1, else 1). Unknown params are ignored. `conflictsHref(tab, page)` drops
  defaults; `pageOf(items, page)` slices `UNMATCHED_PAGE_SIZE = 50` and clamps
  past-the-end to the last page. `UNMATCHED_ANCHOR = "unmatched-mentions"`.
  `page` applies only to the unmatched list; no filter or sort params exist yet.
- **Which mentions** (`lib/conflicts/index.ts` + `rules.ts`):
  `unmatchedMentions` = every mention with `cafe_id === null` and at least one
  `mentionDoubtReasons` reason, as `MentionDoubt { mention_id, cafe_id,
  reasons }`, in dataset order (live: ordered by mention id). Reasons:
  `low_score` (score null or < 80), `close_candidates` (top two numeric
  `name_score`s within 10), `sources_disagree` (`match_reasons.rule` in
  `SOURCE_CONFLICT_RULES`). Unmatched mentions with no reason are left out.
  Unmatched mentions never feed `byCafe`.
- **Rows**: only on the `identity_doubt` tab, the page pages the doubts first,
  then joins each to its `Mention` and `SourceDocument` (`documentById`) as
  `UnmatchedRow { doubt, mention, document? }`; a doubt whose mention is
  missing is dropped. Any future filter/sort must run on the full list BEFORE
  `pageOf`, and `total` must be the filtered length.
- **Render** `unmatched-mentions.tsx` (`UnmatchedMentions`): heading
  "Unmatched mentions", count line ("N mentions matched to no cafe, showing a
  to b"), one `li[data-testid=unmatched-mention]` per row with
  `mentionName`, `mention #id`, match score "x / 100" or "not recorded",
  `match_reasons.rule`, "Why in doubt" (`reasonText` from `wording.ts`),
  candidates with name scores, source type and `SourceLink`. Previous/Next
  `PageLink`s go to `conflictsHref("identity_doubt", p)#unmatched-mentions`
  (so they would drop any new params unless extended). A "Skip to the mentions
  matched to no cafe" link sits in the Cafes header.
- **Fields available for filter/sort** without new reads: mention
  `match_score`, `match_reasons.rule`, `match_candidates`, `raw_name`,
  `location_hint`, `sentiment`, `document_id`; document `source_type`,
  `published_at`, `account_handle`; plus `doubt.reasons`.
- **Sizes**: fixture 28 (one page); live 275 unmatched, >= 169 in doubt (4+ pages).
- **Tests**: `tests/conflicts-page.test.tsx` ("criterion 7", `walkUnmatchedPages`),
  `src/lib/conflicts/*.test.ts`; builders in `tests/helpers/conflicts.ts`.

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
  component. `/conflicts` paging helpers are named for one list only.
- **`checks` are null** in `config.json` though the commands pass (section 3).
- **No CI for `web/`** (workflows run only Python); a `nyc-cafe-finder` need.
- **Live mode is untested against the real database** (no key for agents; fake
  client only). Mismatches would surface as a `DataSourceError`.
- **Live mode loads everything into memory** once per process; won't scale.
- **Wrong "3,529 pending reviews on one cafe" claim** in `web/README.md`,
  `conflicts-panel.tsx`, `tests/helpers/conflicts.ts`: those reviews have a
  null `candidate_cafe_id` (filtered out); the most on one cafe is 11.
- **Fixture is a frozen 2026-12-08 snapshot**; no regeneration script, only
  the SQL in `fixtures/README.md`. Schema drift shows only in live mode.
- **Design tokens are placeholders** until the owner supplies reference sites.
- **Large test files** (700 to 1,100 lines, e.g. `tests/cafe-detail-by-source.test.tsx`);
  change a rule and expect many fixture assertions to move.
- **Open owner decisions** (brief): reference sites; first five questions;
  key or read-only role for live mode; data-contract views on `nyc-cafe-finder`.
