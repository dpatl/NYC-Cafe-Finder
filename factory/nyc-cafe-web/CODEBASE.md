# CODEBASE: nyc-cafe-web
Map of `web/` at 517554a (2026-12-29, after task 337); counts queried the same day. Rules:
`CLAUDE.md`, `factory/PROJECTS.md`. URL parameters and wording: `web/README.md`.

## 1. Where it stands, and what is about to replace it

A read-only, local app (no login, no writes). Visitors: search-first home `/` with a map, public
cafe page `/cafes/<id>`. Owner: `/cafes`, `/admin/cafes/<id>` (evidence), `/conflicts`,
`/explore`, `/map`.

**`docs/frontend_redesign_v2_brief.md` (2026-12-29, newest owner decision) replaces the look and
the whole public side:** map-first home, floating search, chips, bottom sheet / side panel list
synced to the map, cafe detail as a sheet with its own URL, system sans, light and dark, icons for
Wi-Fi/outlets/quiet (filled when confirmed, hidden when unknown, no "No info on" in lists),
neighborhood not street address. So `result-card/row`, `ResultList`, the home layout, the
public page layout and `web/DESIGN.md` direction A are all to be rebuilt, **after static mockups
the owner approves**. Pure logic in `src/lib` (search, verdicts, page model) can carry over. It
keeps "verdict only on the public side". `docs/ux_brief.md` holds journeys and principles.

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

`checks` in `factory/nyc-cafe-web/config.json` are **null** on `main`, so run the three by hand.
The unmerged branch `ci/web-checks` (f8b449b) sets them to the commands above and adds a `web`
job to `.github/workflows/ci.yml` (Node 26); on `main`, CI only checks Python. Last recorded run
(REPORT.md, task 335): 5,191 tests, 4 skipped, smoke 12/12 (not re-run for this map).

**Real-browser check:** no committed browser test; Playwright must **not** be a `web/` dependency
(`scaffold.test.ts`). After `run build`, in `web/` run `CAFE_DATA_SOURCE=fixture node
node_modules/next/dist/bin/next start --port <p>`, drive it with a global Playwright script kept
outside the repo, then stop the server by its PID. Screenshots live in `web/design/`.

## 3. Layout (`web/`)

| Path | What |
| --- | --- |
| `src/app/` | `page.tsx` (home), `cafes/`, `admin/cafes/[id]`, `conflicts/`, `explore/`, `map/`; layout, error, not-found, `globals.css` |
| `src/components/` | `search/` (home), `cafe/` (public page), `shell/`, `cafes/` (owner), `conflicts/`, `explore/`, `map/`, `ui/` |
| `src/lib/` | `data/`, `public/`, `search/`, `cafes/`, `conflicts/`, `breakdown/`, `map/`, `site.ts` (public vs owner path, plain error text) |
| `tests/`, `scripts/`, `fixtures/`, `design/` | Page tests with `helpers/`; smoke; snapshot; screenshots and mood board |

## 4. How data reaches the public pages

**Sources.** `getDataset()` (`lib/data/index.ts`, `server-only`, loaded once per process) picks by
`CAFE_DATA_SOURCE`: empty/`fixture` = zod-checked `fixtures/dataset.json`
(`fixture-source.ts`); `supabase` = `supabase-source.ts` with `SUPABASE_URL` +
`SUPABASE_SERVER_KEY`; else `DataSourceError`. Live reads go through `selectAll`
(`readonly-client.ts`, the only `supabase-js` importer): SELECT, explicit columns, pages of 1,000.
Column lists are the zod schema keys, so **a new field must be added to the schema**.

**Schemas.** `lib/data/schema.ts` (`Dataset`): `meta`, `cafes` (id, name, chain, category,
work_friendly, match_exclude(+reason), address, borough, zipcode, source, website, is_airport,
latitude, longitude, opening_hours optional), live `mentions` (cafe_id nullable, raw_name,
`attributes` = key -> {value, evidence, locator}, sentiment, evidence, match_score, needs_review),
`documents` (source_type/name, url, title, published_at, creator), `creators`, `matchReviews`,
optional `photos`. `lib/public/data.ts`: `PublicDataset` = allowlisted subset (cafes without
chain; mentions id, document_id, cafe_id, attributes, sentiment, evidence, needs_review;
documents; creators; photos), made by `toPublicDataset()`. No neighborhood field (derived from
coordinates), no mention date (join `documents.published_at`), no score, no summary.

**Every public page calls `toPublicDataset(await getDataset())`**, so live mode needs the server
key. `getPublicDataset()` (anon key) exists but no page calls it.

**Derived logic (pure, client safe):**
- `lib/search/search.ts`: `verdictsFor(cafe, confirmed)` gives per wish (quiet, outlets, wifi,
  laptop, seating) yes/partly/no/unknown, `varies`, single `value`, from the `RULES` table;
  laptop falls back to `work_friendly`. Confirmed = `needs_review` false. `rankCafes`,
  `searchCafes`, `foldName`. Dates play no part; counts only break ties.
- `lib/search/wording.ts`: `WORDING`, `VALUE_LABELS`, `noInfoOn`.
- `lib/search/places.ts`: `NEIGHBORHOODS` (**hand copy** of
  `pipeline/matching/neighborhoods.py`), `neighborhoodOf`, `cafeInPlaces`, `findPlaces`.
- `lib/public/cafe-page.ts`: `publicCafePage(data, id)` -> name, place, safe website, location,
  `facts` (subject, label, tone), `noInfoOn`, `hours` (split on ";"), one credited `photo`.
  Null for unknown or match-excluded.
- `lib/public/profile.ts`: `publicCafeProfile` -> attributes backed by up to 3 newest quotes with
  source, creator, date. **Only `/map` uses it.**
- `lib/data/derive.ts`: `mentionsByCafe`, `evidenceRows` (mention x attribute joined to document
  and creator), `matchStatus`, `formatValue`. `lib/cafes/by-source.ts` groups rows into one card
  per source document (used by `/admin/cafes/<id>`, via `components/cafes/evidence-by-source`):
  the closest existing thing to a mentions list. `lib/cafes/detail.ts`: `WORK_ATTRIBUTES`.

## 5. Public cafe page (`/cafes/<id>`)

`app/cafes/[id]/page.tsx` (server, `force-dynamic`): `parseCafeId` -> `publicCafePage` ->
`CafePhoto`, header (borough + zip), `components/cafe/{working-here,opening-hours,find-it}`,
`cafe-mini-map` (lazy `PublicMap`). Only the page model reaches components; query parameters are
ignored; metadata description = name, place, fact labels. Data failure shows `PublicDataProblem`.

**Tests forbid what a timeline would show** (`tests/cafe-page.test.tsx`, criterion 5): no quote,
source, creator or owner link in any fixture page, and no "conflict", "mention" or "evidence" in
the HTML. A mentions timeline, or a score or count on the page, needs an owner decision against
"verdict only", then those tests and the docs changed.

## 6. Home search and result components

`app/page.tsx` (server): `readHomeParams` (`/?q=&page=&view=map`, q cut at 200) ->
`searchCafes(toPublicDataset(dataset))`, or `goodPlacesToStart` (`lib/search/starters.ts`, 12,
chain once, spread by area; adds `chain` from owner rows) when `q` is empty. Renders
`SearchForm`, example links, `SearchChips`, `SearchNotes`, heading, `ResultList`, `ShowMore`,
and `SearchMap` (beside the list from `lg`; `view=map` below it). 20 a page, "Show more" grows
the list, at most 200. `parse.ts` turns text into places, wishes, `nearMe`, `openNow`, name
words and chips; "Near me" and "Open now" still change nothing.

`components/search/`:
- `result-list.tsx`: `<ol id="results">`; tier 1 = `ResultCard`, tiers 2-3 = `ResultRow` (tier 1
  confirmed mention or work friendly, 2 unconfirmed only, 3 none).
- `result-card.tsx` / `result-row.tsx` take `{result, wishes, places}`; `verdicts.tsx` has
  `VerdictList` (text badges, asked wishes first, one "No info on" line), `LOOK`, `WHOLE_LINK`.
- `cafe-name-link.tsx`: `CafeNameLink` is the only link (its `::after` covers the card, so nothing
  inside may be positioned); `CafePlace` = neighborhood or borough, then address.
- `show-more.tsx` (client; focus and announcement, finds `#results a[href^="/cafes/"]`),
  `search-map.tsx` (client; MapLibre loads only when shown; pin preview is name and place).

**Shell:** `app/layout.tsx` (`force-dynamic`, loads the dataset for the footer), `SiteHeader`
(owner nav only on owner paths), `SiteFooter` (visitors get one line and an "Owner" link).

## 7. Tables (live, 2026-12-29)

| Table | Rows | Read by web/ |
| --- | --- | --- |
| `cafes` | 4,648 (4,606 coords, 2,921 website, 366 work friendly, **0 hours**) | yes; no `phone`, `neighborhood_code` |
| `cafe_mentions` | 1,915 (1,851 live, 1,016 matched) | live only |
| `documents` | 338 | yes; never `body`, `raw_meta` |
| `content_creators` | 20 | yes |
| `cafe_match_reviews` | 4,868 (1,339 pending with candidate) | owner source only, those pending |
| `cafe_profiles` | 531 (per-cafe attributes, counts, work_friendly) | **not read** |

`anon` now has SELECT policies on all six. There is no photo column. Web never writes.

**What the next features have to work with** (confirmed, matched, live): 523 mentions on 358
cafes; **257 cafes have one mention**, 71 two, 30 three or more. 350 mentions (254 cafes) have any
attribute. Sentiment: 461 positive, 45 neutral, 17 mixed, no negative. 426 have a document date.
All 523 have an evidence quote. Sources: blog 284, reddit 194, video 42, review 3. Most common
keys: laptop_friendly 134, wifi 117, what_to_order 108, outlets 77, seating_types 72, seating 72,
open_late 69, closes 63, vibe 62, opens 53; noise only 20. A 1-10 score from this would rest on
one mention for most cafes and none for the other ~4,290.

**Fixture:** 47 cafes, 72 mentions (22 confirmed on 12 cafes, 21 dated), 39 documents, 5
creators, no hours or photos. Small: add cases in `tests/helpers/` (`search-cafes.ts`,
`cafe-page-sample.ts`, `rows.ts`, `places.ts`); `fixtures/README.md` says how rows are copied.

## 8. Test setup

`vitest.config.mts`: jsdom by default, includes `tests/**` and `src/**/*.test.ts(x)` (108
files). Lib tests sit beside code, page tests in `tests/`, which mock `server-only` and
`next/navigation`, use no network, and fake MapLibre (`helpers/fake-maplibre.ts`) and
`matchMedia` (`helpers/search-map.tsx`). `src/guards.test.ts`: no writes, no secrets. Many tests
pin the current look and wording (`design-tokens`, `contrast`, `result-cards`, `visitor-shell`,
`home-*`, `shell`, `readme-final`, `*-docs`), so v2 will have to replace tests with the code.
`scripts/smoke.mjs` asserts page texts such as "No info on noise" and "Reports vary on outlets".

## 9. Conventions

- Eligible = `match_exclude` null; only a null `cafe_id` is unmatched; scores are 0-100. Unknown
  is never shown as "no". Public pages show no quotes, sources, counts per cafe or owner words.
- State lives in the URL; pages are `force-dynamic`; `DataSourceError` is shown, others thrown.
- `lib/data` and `lib/public/data.ts` are `server-only`; client components restate their types.
- Kebab-case files (older `EvidenceList.tsx`, `MentionMatchInfo.tsx`); named exports except
  pages/layout; header comment saying what and which task; pure logic in `src/lib`.
- No hex or palette classes outside `globals.css`; primitives in `components/ui/`, `cn()`.
- No image files outside `web/design/`; no `next/image`.

## 10. Gaps and fragile spots

- **Branch-diff tests** compare with local `main` (keep it current): `scaffold.test.ts` fails on
  any change outside `web/` (also on docs-only factory branches like this map's) and on a changed
  web `config.json`; `explore-rows-page-size-guards.test.ts` freezes `.env.example`.
- **Guards** reject `.insert( .update( .upsert( .delete( .rpc(` anywhere in `src` and `scripts`,
  including `URLSearchParams.delete`.
- Live mode is untested against the real database; every page would load the whole dataset, and
  hand-copied place circles overlap. Cafe names are shown as stored, often ALL CAPS.
- `publicCafeProfile` and `getPublicDataset` are near-unused paths.
- In flight at the time of writing: tasks 338-340 (need chips, no dead ends, back to my list),
  then 341, all on the current home page. Re-check `components/search/` after they merge.
- Known follow-ups (REPORT.md): pin preview hidden on short phone screens (350), "map needs
  scripts" note too low (351), two links named "Map" (352).
