# CODEBASE: nyc-cafe-web
Map of `web/` at 4f0b6d3 (after task 415); checks run and counts queried 2026-12-30. Rules:
`CLAUDE.md`, `factory/PROJECTS.md`. URL parameters and wording: `web/README.md`.

## 1. Where it stands

A read-only, local app. Visitors: home `/`, cafe page `/cafes/<id>`. Owner: `/cafes`, `/admin/cafes/<id>` (evidence), `/admin/design` (samples),
`/conflicts`, `/explore`, `/map`.

**`docs/frontend_redesign_v2_brief.md`:** map-first home, floating search and chips, bottom sheet /
side panel list synced to the map, cafe detail as a sheet with its own URL. Public side = icons,
1-10 score and summary; no mention counts, quotes, sources or timeline. Owner picked mockup option B
"Floating cards". **125 (design system v2) is done:** new tokens, Inter, round primitives, shell, dark
map, new `ui/` parts, `Sheet`. **No page uses the new parts yet** (only `/admin/design`). Next: 126
(home), 127 (cafe sheet), 128 (owner pages); 136 and 140 are related.

This project owns `web/` and `factory/nyc-cafe-web/`; CI, migrations, views, RLS, hours, photos
and `pipeline/` belong to `nyc-cafe-finder` (raise an opportunity, never edit).

## 2. Stack and commands

Next.js 16.5 (App Router, server components), React 19, TypeScript 6 strict, Tailwind 4 (CSS
config), shadcn/ui on Radix, lucide, Recharts 3, MapLibre GL 6.22.0 (exact pin, OpenFreeMap),
zod 4, `supabase-js` (server only), ESLint 9, Prettier 3, Vitest 5 + jsdom. `@/` = `web/src/`.

| What (from the repo root) | Command |
| --- | --- |
| Install | `npm --prefix web ci` |
| Run | `npm --prefix web run viewer` (installs, then `next dev` on :3000) |
| Lint | `npm --prefix web run lint` (ESLint `--max-warnings 0`, then `prettier --check .`) |
| Type-check | `npm --prefix web run typecheck` |
| Test | `npm --prefix web test` (`vitest run`, then `node scripts/smoke.mjs`: build + 13 pages) |
| Smoke / build | `npm --prefix web run smoke` / `run build` |

`checks` in `factory/nyc-cafe-web/config.json` holds the lint, type-check and test commands. CI
(`.github/workflows/ci.yml`) checks Python only. At 4f0b6d3: lint and type-check pass, smoke 13/13,
133 test files, 7,937 passed, 13 skipped, **1 failed**: `tests/scaffold.test.ts` criterion 7
(`git diff --name-only main` must list only `web/`). `baseRef()` takes local `main` before
`origin/main`, and local `main` here is stale with an unpushed commit `cf`
(`web/cloudflare.config.ts`). Draft task 386 is the fix; do not move `main` yourself. Because
`&&` chains them, a vitest failure skips the smoke run: run `run smoke` on its own.

**Real-browser check:** there is no `/opt/pw-browsers` on this machine and Playwright must not be a
`web/` dependency. After `run build`, in `web/`:
`CAFE_DATA_SOURCE=fixture node node_modules/next/dist/bin/next start --port <p>`; drive the system
Google Chrome headless over the DevTools protocol (CDP) with throwaway scripts kept **outside the
repo**, at 390x844 (touch) and 1440x900, light and dark; then stop the server by its PID.
`web/design/v2/README.md` records the last one (task 415; axe from `node_modules`).

## 3. Layout (`web/`)
`src/app/` (routes; `page.tsx` = home), `src/components/` (`search/` home, `cafe/`, `ui/`, `map/`,
`shell/`, owner dirs), `src/lib/` (pure logic; `data/`), `tests/`, `fixtures/`, `design/`, `scripts/`.

## 4. Data flow

- `getDataset()` (`lib/data/index.ts`, `server-only`, once per process) picks by `CAFE_DATA_SOURCE`:
  empty/`fixture` = zod-checked `fixtures/dataset.json`; `supabase` = `supabase-source.ts` with
  `SUPABASE_URL` + `SUPABASE_SERVER_KEY`, read through `selectAll` (`readonly-client.ts`, the only
  `supabase-js` importer). Columns are the zod keys (`schema.ts`): **add a new field there**.
- Public pages call `toPublicDataset(await getDataset())` (`lib/public/data.ts`, an allowlist). No
  neighborhood column (derived from coordinates, `lib/search/places.ts`, a **hand copy** of
  `pipeline/matching/neighborhoods.py`). Client files restate types; they may not import them.
- Tables: `cafes` 4,648 (4,500 eligible, 4,458 with coordinates, 361 of them work friendly; **0
  with hours**), `documents` 435, `content_creators` 150, `cafe_mentions` 1,994 (542 confirmed and
  matched, on 369 cafes), `cafe_match_reviews` 4,868 (owner only). `cafe_profiles` (531) and other
  pipeline tables are not read. Web never writes. No photo column. The fixture is small (47 cafes,
  no hours or photos): add cases in `tests/helpers/`.

## 5. Home `/` today (`app/page.tsx`, server, `force-dynamic`)

**URL** (`lib/search/parse.ts`): `readHomeParams` -> `{q, page, view}`; `q` cut to 200 chars;
`page` a positive integer (else 1); `view=map` (else `list`). `homeHref()` builds it. Nothing else
is read: no selected cafe, chip, bounds or location parameter.

**Flow:** `getDataset` -> `searchCafes(publicData, q, page)` (`lib/search/search.ts`), or for an
empty `q` `goodPlacesToStart` (`starters.ts`: at most 12, one per chain, spread over areas; the
page adds `chain` from owner rows).
- `parseSearch`: places (only these and name words filter), wishes `quiet|outlets|wifi|laptop|
  seating` (only rank), `nearMe`/`openNow` (**read, do nothing**), negations (ignored), chips.
- `SearchResults`: `results` = the **first `page` x 20** (max 10 pages = 200), `total`,
  `unconfirmed`, `page`, `parsed`, `textUsed`. Each result: `{cafe, tier 1-3, verdicts, score}`;
  `score` is a ranking number, **not** the public 1-10 score.
- `verdictsFor(cafe, confirmed)`: per wish yes/partly/no/unknown (+`varies`, `value`) from `RULES`.

**Page:** h1, `SearchForm` (GET `/`), three example links, `SearchChips` (server; each is a link
that **removes** its words via `withoutChip`; there is **no helper that adds a wish or place**),
`SearchNotes`, a phone-only "Map"/"List" link, then `lg:grid-cols-2`: `ResultList` (tier 1
`result-card`, else `result-row`; one link each, via `cafe-name-link`) + `ShowMore` (client;
`replace`, no scroll; finds `#results a[href^="/cafes/"]`), and `SearchMap`.

**Map:** gets exactly the listed cafes (`mapCafes`: id, name, place text, href, lat, lng,
workFriendly): at most 12 on an empty search, at most 200 otherwise, never all cafes.
`components/search/search-map.tsx` (client) holds the chosen cafe in **local state**: a pin tap
shows a preview card under the map; **the list and map do not know each other** and the URL does
not change. It mounts only from `lg` (64rem, `matchMedia`) or with `view=map`.

**`components/map/public-map.tsx`** (client, loaded by `LazyPublicMap` in `map-view.tsx`, `ssr:
false`): props `geojson` (`{id,name,workFriendly}` points), `selectedId`, `onSelectHref(id)`,
`onSelect?`, `fit?`, `focus?` (`[lng,lat]`, the one-cafe map). Clusters up to zoom 14; `fit` refits
when the set of places changes, with fixed 40px padding (maxZoom 15), and puts the credit and a
count note under the map. **No** prop for padding around a sheet, pan to selection, move/bounds
events, empty-map click, user location or external hover; a selected cafe inside a cluster is not
drawn. `focus`/`fit` are read once. Styles are OpenFreeMap `liberty` / `dark` by device theme, with
layers re-added in token colours on change.

**`/map`** (owner) uses `lib/map/map.ts` (`mapPoints`, `toGeoJson`, `isOnMap`, `?show=all&cafe=<id>`):
work friendly by default (361 live), or all 4,458.

**Shell:** `app/layout.tsx` always renders `SiteHeader` (name; owner nav on owner paths), `<main
class="mx-auto max-w-7xl px-4 py-8 sm:px-6">` and `SiteFooter` (visitors: a line and "Owner"). A
full-bleed map home has to change or escape this for public paths only.

## 6. Public cafe page `/cafes/<id>`

`app/cafes/[id]/page.tsx` (server, `force-dynamic`): `parseCafeId` -> `publicCafePage(data, id)`
(`lib/public/cafe-page.ts`); null -> `notFound()` (404); data failure -> `PublicDataProblem`. Query
parameters are ignored, so "Back to the search" is a plain link to `/`. Title `<name> | NYC Cafe
Finder`, description = name, address, borough, fact labels. **No intercepting or parallel routes**:
it is a full page, not an overlay.

Model `PublicCafePage`: `id`, `name`, `place {address?, borough?, zipcode?}`, `website {href,label}
| null`, `location {latitude,longitude} | null`, `facts [{subject, label, tone:
yes|partly|no|varies}]`, `noInfoOn: string[]`, `hours: string[] | null`, `photo {imageUrl,
sourceUrl, credit} | null`. **No area, summary or score.** Rendered by `components/cafe/`:
`cafe-photo` (client), `working-here` (badges), `opening-hours`, `find-it` -> `cafe-mini-map`
(`PublicMap` with `focus`, 240px). `tests/cafe-page.test.tsx` criterion 5 forbids quotes, sources,
creators, owner links and "conflict", "mention", "evidence" in the HTML.

**Built but shown by no page** (`lib/public/`, pure): `glance.ts` `cafeGlances(data, ids, places)`
-> `{id, name, area, facts[wifi|outlets|noise|food {label,tone,varies}], summary, mentions, photo}`
(**drop `mentions` on the public side**); `cafe-summary.ts` (`cafeFacts`, `summaryLine`: max 3
facts, 70 chars, or null); `cafe-overview.ts` (`cafeOverview`: `not-enough` or 1-3 sentences; about
75 cafes clear its floor, not re-counted); `timeline*.ts` (ruled out publicly).
**Score:** no code computes one; `docs/cafe-score.md` waits for the owner (task 358).

## 7. New UI parts (`components/ui/`; none takes data-layer types)

| Part | Props and behavior |
| --- | --- |
| `Chip` (client) | button props + `pressed: boolean` (required), `asChild?` (child link becomes the chip; `aria-current`). Caller owns state. 36px pill, check mark when on, `shadow-float`; leave 8px between wrapped rows |
| `FactIcon` / `FactIcons` | `fact: "wifi"\|"outlets"\|"quiet"`, `size?: "row"\|"sheet"`; `facts[]`, `className?`; also `knownFacts()`. Draws only those given; no "no" or unknown state |
| `Score` | `value: number \| null`; draws "n/10" only for an integer 1-10; `isScore()` |
| `CafeRow` | `name`, `href`, `area?`, `summary?` (one truncated line), `facts?`, `score?`, `thumbnail?` (URL), `selected?` (ring, `aria-current="true"`). A card that is one `next/link`; no `onClick`, hover or `id` props; no photo credit |
| `RowThumbnail` (client) | `src`; 64px, hides itself on load error |
| `Sheet` (client) | `label`, `position: "peek"\|"half"\|"full"`, `onPositionChange`, `header`, `children`, `surface?: "background"` (list) `\|"card"` (cafe), `onClose?` (adds Close), `halfHeight?=478`, `top?=20` (desktop; 84 under a search bar). Controlled. `position: fixed; z-40`; below `wide` (900px) a bottom sheet dragged by grab bar/header (peek 104px), from 900px a 408px left panel with no positions. A labelled region, not a modal: no focus trap, Escape or focus return |

`Button` has `size="touch"` (46px). Other primitives: `badge`, `card`, `input`, `native-select`,
`select`, `table`, `tabs`. There is no floating search box component.

## 8. Design system

- Tokens only in `app/globals.css`: light `:root` and a dark `prefers-color-scheme` `:root`;
  `@theme inline` removes Tailwind's palette; radii sm 8 to 3xl 30; `shadow-float`, `shadow-sheet`;
  `--duration-sheet`; breakpoint `wide:` 56.25rem (**the home still uses `lg`, 64rem**); 15px body.
  `cn()` knows the shadow names. No hex or palette classes elsewhere.
- `web/DESIGN.md`: "Component rules", "Search chips and results", "Search map", "Photography"
  (linked photos local only), "Floating sheet", "Shell and widths", "Page layouts". Update it with a
  layout change: tests read it.
- Target layouts for 126/127: `web/design/v2-mockups/b-{home,search,cafe}.html` (+ `b.css`,
  `shared.css`, `screenshots/`).

## 9. Tests that pin the current pages

`vitest.config.mts`: jsdom, `tests/**` and `src/**/*.test.ts(x)`; no network (mocked `server-only`,
`next/navigation`, MapLibre (`helpers/fake-maplibre.ts`), `matchMedia`; `helpers/home-page.tsx`,
`cafe-page.tsx`, `sheet.tsx`). Replace these together with the code they pin:

| Change | Tests in `web/tests/` |
| --- | --- |
| 126 home | `home-page`, `home-page-sweep`, `home-map-view`, `home-map-loading`, `home-show-more`, `home-docs` (README, DESIGN.md sentences, screenshots), `result-cards`, `search-results`, `search-chips`, `search-map`, `search-map-loading` |
| 127 cafe | `cafe-page`, `cafe-page-hours-photo`, `cafe-page-docs` (docs, screenshots), `cafe-mini-map*` (4 files) |
| Either | `smoke.mjs` + `smoke.test.ts` (`/`: h1 "Find a cafe to work from", "DEVOCION", "Remove Quiet", "No info on noise"; `/cafes/739`: name, "Reports vary on outlets"; unknown id 404), `shell`, `shell-look`, `visitor-shell`, `app-shell`, `header-phone-width` (header/footer), `readme-final` |
| If `PublicMap` changes | `public-map*` (5 files), `map-credit-contrast`, `map-page*` |

Lib tests beside the code (`lib/search`, `lib/public`) and the `ui/` part tests (`cafe-row`,
`chip-icons-score`, `sheet*`, `v2-browser-fixes`, `admin-design-page`) should stay green.
`design-tokens`, `morning-paper-sweep`, `guards` sweep all of `src`.

## 10. Conventions

- Eligible = `match_exclude` null; only a null `cafe_id` is unmatched; scores are 0-100. Confirmed
  = `needs_review` false. Unknown is never shown as "no". No owner words on public pages.
- State lives in the URL; pages are `force-dynamic`; `DataSourceError` is shown, others thrown.
- `lib/data` and `lib/public/data.ts` are `server-only`; client components restate their types.
- Kebab-case files; named exports except pages/layout; header comment saying what and which task;
  pure logic in `src/lib`; no hex or palette classes outside `globals.css`; no `next/image`.

## 11. Gaps and fragile spots
- **Branch-diff tests** compare with local `main` (section 2): `scaffold.test.ts` also fails on
  docs-only factory branches and a changed web `config.json`;
  `explore-rows-page-size-guards.test.ts` freezes `.env.example`.
- **Guards** reject `.insert( .update( .upsert( .delete( .rpc(` and `URLSearchParams.delete`.
- Live mode is untested; every page loads the whole dataset. Cafe names are shown as stored, often ALL CAPS.
- Few cafes have facts, so most rows would have a name and area only (idea 136). No hours, so
  "Open now" cannot work; no location use for "Near me".
- Sheet and row follow-ups in draft: 419, 433, 437-439, 447. Map follow-up 431 (style fetch fails
  after a theme change). Older home/cafe drafts (295-306, 314-320, 325-327) may be overtaken.
