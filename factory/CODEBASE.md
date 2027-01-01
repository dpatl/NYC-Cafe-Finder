# CODEBASE: nyc-cafe-finder

Code map, refreshed 2026-12-30 (through task 379). Rules live in `CLAUDE.md`; read it
first. Row counts were read on 2026-12-30 unless dated; re-query before relying on one.

## 1. Product

Find NYC cafes by the criteria people care about (laptop friendly, wifi,
outlets, seating, noise, open late), built from creator videos, Reddit, blogs
and reviews. Single owner, no budget for paid APIs. This project is the data
pipeline; the front end (`web/`) belongs to nyc-cafe-web.

## 2. Stack and commands

Approved (2026-11-28): Python 3.12 with `uv`, `ruff`, strict `mypy`, `pytest`,
`supabase-py` (runtime deps `supabase>=2.34.1`, `postgrest>=2.34.1`), GitHub
Actions cron. Everything else (front end, models, matching) is still open.

All from the repo root; the three checks are also `checks` in `factory/config.json`.

- Install: `uv sync`
- Lint and format: `uv run ruff check . && uv run ruff format --check .`
  (py312, line length 100, rules E F I UP B; isort: `pipeline` first-party,
  `supabase` third-party)
- Type-check: `uv run mypy` (strict, files `pipeline` and `tests`)
- Test: `uv run pytest` (2026-12-30: 6,082 passed, 590 skipped, about 2.5 min, offline;
  `postgres` tests skip without a local server)
- Lock is current: `uv lock --check`
- Run: `uv run python -m pipeline list` and `uv run python -m pipeline run <step>`
  (`run` needs `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`)
- Workflows (`.github/workflows/`):
  - `ci.yml`: the three checks on every pull request and push to `main`; job
    `checks` has a `postgres:16` service so the `postgres` tests run (task 54).
  - `pipeline.yml`: daily 09:17 UTC cron plus `workflow_dispatch` (input `step`,
    default `healthcheck`); runs `uv run --no-dev python -m pipeline run "$STEP"`
    with `SUPABASE_URL` fixed and `SUPABASE_SERVICE_KEY` from the one Actions
    secret; concurrency group `pipeline`, no cancelling; never add
    `pull_request`/`push` triggers. Exit 3 until the owner adds the secret.
    The boolean `dry_run` input of `workflow_dispatch` (default false, task 476) sets
    `PLACES_BUILD_DRY_RUN` and `PLACES_PUBLISH_DRY_RUN` on the run step (`1` when ticked,
    else empty). Only `places_build` and `places_publish` read them; other steps run for real.

## 3. Layout

| Path | What it is |
| --- | --- |
| `pipeline/` | The Python package (`__version__ = "0.1.0"`) |
| `pipeline/steps/` | Step registry (`__init__.py`) and one module per step |
| `pipeline/harvest/` | Raw agent responses to `documents` rows and load SQL (one converter per source, `prepare`, privacy scrubbers, Monid client) |
| `pipeline/extract/`, `pipeline/matching/` | Mention validation and load SQL, re-match; cafe and mention matching and its evaluation |
| `pipeline/places/`, `pipeline/provenance/` | DOHMH/Overture/OSM places merge; request records, locators, `trace` |
| `tests/` | pytest suite (`test_<area>_*.py`, `test_task<id>_*.py`), `*_support.py` helpers, `fixtures/` |
| `docs/` | Extraction guide, harvest findings, quality gates, profile queries (front-end briefs too) |
| `pipeline/creators/` | Creator discovery: candidates, score, documents route, SQL, `discover` CLI (task 374), Monid route (task 375), YouTube search route (task 376) |
| `pipeline/places/data/` | Committed reference data: `nyc_boroughs.geojson` (task 62) |
| `scripts/` | One-off reproducible build scripts (`build_nyc_boroughs.py`), stdlib only |
| `supabase/` | `migrations/` (committed SQL) and `loads/` (per-run data manifests and load SQL/JSON) |
| `factory/` | `config.json`, `PROJECTS.md`, `TRACING.md`, `REPORT.md`, this file |
| `.claude/` | Installed AI Factory agents and commands; never edit here |
| `pyproject.toml`, `uv.lock`, `.python-version` | Project, lock, Python 3.12 pin |
| `README.md`, `CLAUDE.md`, `.gitignore` | Docs, rules; ignore blocks `.env*`, caches, video/audio |
| `.github/workflows/` | `ci.yml` (checks) and `pipeline.yml` (scheduled step runner) |

`web/` belongs to the project nyc-cafe-web (see `factory/PROJECTS.md`): it may or may not be
present in a checkout, and this project never changes it or imports from it.

### Packaging decision (task 7)

`pipeline` is not an installed package: `pyproject.toml` keeps `[tool.uv] package = false`
and has no `[build-system]`. Every caller (local checks, CI and the GitHub Actions cron) runs
it from the repo root as `python -m pipeline...`, where the current directory is on
`sys.path`, so installing it would add build risk for no current user. `pipeline/py.typed`
was deleted because it only matters for an installed package. Revisit this if another repo
needs to import `pipeline`.

## 4. Modules and public API

- `pipeline/settings.py`: `URL_VAR`, `KEY_VAR`; `Settings(supabase_url,
  supabase_service_key)` frozen dataclass, key hidden from `repr`;
  `load_settings(env=None) -> Settings` (blank counts as missing);
  `MissingSettingError(names)` names every missing variable, never the key.
- `pipeline/db.py`: `get_client(settings) -> Client` (wraps `create_client`);
  `count_rows(client, table) -> int` (exact head count; raises `RuntimeError`
  when the response has no count, request errors propagate).
- `pipeline/healthcheck.py`: `PRODUCT_TABLES` (the four product tables),
  `SERVICE_ONLY_CANARY = "cafe_sources"`; `HealthReport(counts, ok, problems)`;
  `run_healthcheck(client)` counts the product tables then the canary, records only
  the exception type on failure, flags 0 cafes (`ZERO_CAFES_PROBLEM`: empty or
  unreadable) and 0 canary rows (`WRONG_KEY_PROBLEM`: cafe_sources has RLS with no
  policy, so only a key that bypasses RLS reads it). Keep it that way: a select
  policy on it would blind this check (task 271).
- `pipeline/steps/__init__.py`: `StepResult(ok, summary, data)` (validated in
  `__post_init__`: `ok` bool, `summary` str, `data` dict with str keys, else
  `TypeError` naming the field; `field_problem(result)` returns that message or None),
  `StepContext(settings, client)`, `StepFn`, `STEPS` dict, `@step(name)`
  decorator (duplicate name raises `ValueError`).
- `pipeline/steps/healthcheck.py`: step `healthcheck`, wraps `run_healthcheck`,
  `data = {"key_role", "counts", "problems"}`; also fails on the key's shape
  (`key_role` `anon` or an `sb_publishable_` prefix), without printing any of it.
- `pipeline/steps/creators_link.py`: step `creators_link` (task 372), calls the SQL
  function `link_creator_documents()`; `data = {"linked": N}`, a failed or malformed call
  is `ok=False`. Not in the daily cron. See "Creator links" below.
- `pipeline/steps/dohmh_land.py`: step `dohmh_land` (task 470), lands the DOHMH extract:
  reads `_cafes_raw` (exactly one row), writes `harvest_requests` and `dohmh_places`
  (`source_id` = `camis`, `name` = `dba`, `raw` = the record). The request key
  (`dohmh:dohmh_land:<payload fetched_at>`) is **reused**: one request row per extract, so a
  second run adds none. `first_seen_at` is kept, places gone from the payload stay.
  Records without a `camis` or `dba` are counted as skipped; two different records with one
  `camis` fail the run before any write. `data = {"landed", "skipped",
  "harvest_request_id"}`. Not in the daily cron (`workflow_dispatch`, `step=dohmh_land`).
- `pipeline/places/dohmh.py`: `from_dohmh(record) -> CafeCandidate | None` (task 470) for
  the places build; never raises. None without `camis`, `dba` or a usable point (`0, 0`
  counts as none).
- `pipeline/cli.py`: `main(argv=None, *, env=None, client_factory=get_client)
  -> int`. `list` prints sorted step names (no env needed); `run <step>` loads
  settings, builds the client, runs the step, prints exactly one strict JSON
  line `{"step","ok","summary","data","duration_seconds"}`, and appends Markdown
  to `$GITHUB_STEP_SUMMARY` if set (a `counts` mapping becomes a table). A step
  that raises, returns a non-`StepResult`, returns one whose fields fail `field_problem`
  (re-checked, as `object.__setattr__` can bypass `__post_init__`), or returns non-JSON data (NaN, inf,
  cycles) is reported as `ok=false`. The service key is redacted (raw and
  JSON-escaped) from all output. Exit codes: 0 ok, 1 step failed, 2 unknown
  step or usage, 3 missing settings.
- `pipeline/__main__.py`: `sys.exit(main())`.

### Places load and the Overture refresh (tasks 43 and 46)

- `pipeline/matching/cafe_match.py`: `ExistingCafe(id, name, address, phone,
  website, latitude, longitude, borough=None, opening_hours=None)`. `borough`
  (spelled as in `cafes.borough`) is read only by the mention matcher's borough
  rule; `opening_hours` is not used for
  matching: it lets the planner skip a fill when the cafe already has a value.
- `pipeline/places/plan.py`: `build_plan(candidates, existing, already_linked,
  relink_keys=frozenset()) -> LoadPlan(source_rows, new_cafes, reviews,
  cafe_updates, stats, relink=())`, pure. `relink_keys` are keys already in
  `cafe_sources` unlinked; a new cafe's key among them is listed in
  `LoadPlan.relink` so the writer links the existing row (an `ignore_duplicates`
  link upsert cannot). Closed places (`CLOSED_STATUSES`) and coffee-role places
  that are not an `accept` are deferred and matched again against the existing
  cafes plus the plan's own new cafes, so the next run has nothing left to add.
  A deferred place reviewed against a new cafe gets a null-candidate review with
  `rule = "review_new_twin"` and is counted in `stats["review_twin"]`; one
  reviewed against existing cafes is counted in `stats["review"]` (task 46).
  Donor rule (`_donates`): only open, cafe-like records supply cafe fields (a
  new cafe's phone, address, website, opening hours, and fills of existing
  cafes); a closed or coffee-role record may be linked but never donates, so the
  cafe ends up the same whichever run links it. Invariant: every unlinked
  `cafe_sources` row the plan writes has a pending review.
- `pipeline/places/encoding.py` (task 136): `looks_double_encoded(text)`, pure, finds
  UTF-8 read as Latin-1 / Windows-1252 (Latin, punctuation, CJK and emoji ranges). Some
  source names arrive double-encoded (Overture `2026-11-18.0`, e.g. cafe 3474); the load
  path keeps them as delivered and does not call this check.
- `pipeline/places/writer.py` (no step calls it since task 475): `apply_plan(client, plan, errors=None) ->
  dict[str, int]` with keys `source_rows`, `new_cafes`, `cafe_fills`,
  `relinked` (relink updates that landed, task 46), `reviews`,
  `reviews_skipped_source_failed`, `failed_batches`; errors are recorded by type
  only. `queue_missing_reviews(client, keys, plan_reviews=(), errors=None) ->
  int` heals unlinked keys with no review (`HEAL_RULE` for keys the plan has no
  review for).
- `pipeline/steps/overture_refresh.py`: step `overture_refresh`. **Land-only since task
  475**: reads the release (DuckDB) and upserts `overture_places` through
  `_places_refresh.land`; it reads no table and writes no live one. Live cafes change only
  through `places_build` and `places_publish`, so a refresh alone changes nothing users
  see. `data` holds `release`, `landed`, `skipped`, `harvest_request_id`. `apply_plan`, `build_plan`'s writer path and
  the field-source heal have no step caller (`pipeline/places/writer.py`,
  `pipeline/places/provenance.py`; tests still cover them).
- `tests/refresh_harness.py` (not a test module): recorded East Village input
  (346 Overture records, 38 DOHMH cafes), `use_places` / `use_recorded_places`.
  `tests/task475_support.py` drives both refresh steps and builds what they land.

### OSM Overpass source (task 29)

- `pipeline/places/osm.py`: `OVERPASS_QUERY` (`[out:json][timeout:55]`, within the
  60 s client timeout, task 62; `nwr["amenity"="cafe"]` and
  `nwr["shop"="coffee"]` over `NYC_BBOX` as south,west,north,east, `out center tags;`).
  `from_osm(element) -> CafeCandidate | None`: source `osm`, source_id `<type>/<id>`;
  node `lat`/`lon`, else `center`; address `"<addr:housenumber> <addr:street>"` (only when
  both), zipcode `addr:postcode`, borough via `borough_for`; phone `phone` then
  `contact:phone`, website `website` then `contact:website` (normalised as Overture's);
  `opening_hours` copied; confidence None; category from `policy.OSM_CATEGORIES`;
  `raw = {type, id, lat/lon or center, tags}` (every tag). None on a blank name, no
  coordinates or malformed input; never raises.
- `pipeline/places/policy.py`: `OSM_CATEGORIES`, `NYC_BOROUGHS`. `qualifies_as_new_cafe`
  sends `source == "osm"` to `qualifies_as_new_osm_cafe` (coffee role, name, NYC borough,
  address or website, not closed, and `opening_hours` not exactly `closed`/`off` after
  strip and lower, `policy.hours_mean_closed`, task 62); the Overture rule is unchanged
  (Overture `opening_hours` is never read by it). `from_osm` sets `operating_status =
  "closed"` for those hours, so the plan's closed-place handling applies: deferred, linked
  only on an accept, never donating fields, otherwise `skipped_closed` with no review. Failing OSM places
  take the `review_low_confidence` path (unlinked row plus pending review).
- `pipeline/places/overpass.py`: `fetch(query, *, http_post=default_http_post) -> dict`.
  `http_post(url, body: bytes, headers, timeout) -> (status, body)`; the default uses
  `urllib.request.urlopen(Request(..., method="POST"), timeout=60)` and turns `HTTPError`
  into its status. Posts `data=<query>` to `OVERPASS_URL` (overpass-api.de) with
  User-Agent `nyc-cafe-finder`. One retry on 429/504 after `time.sleep(30)`; otherwise
  `OverpassError` naming the status, never the body. A 200 whose `remark` starts with
  `runtime error` (server timeout, out of memory) raises `OverpassError` without the
  remark text and without a retry, so `osm_refresh` is `ok=False` and writes nothing
  (task 62).
- `pipeline/steps/_places_refresh.py`: `land(client, table, label, provider, capability,
  query, candidates, invalid, extra=None) -> StepResult`, shared by both refresh steps
  (task 475). One new `harvest_requests` row per run, then upserts of 500 on `source_id`
  (`name`, `raw`, `harvest_request_id`, `last_seen_at`; `first_seen_at` never sent;
  nothing read or deleted). No valid place: `ok=False`, nothing written. Of two records
  with one id the first lands. A failed batch stops the run; earlier batches stay.
- `pipeline/steps/osm_refresh.py`: step `osm_refresh`, the same for source `osm` into
  `osm_places`. `data`: `landed`, `skipped`, `harvest_request_id`. A failed fetch is
  `ok=False` and writes nothing. No cron (run by `workflow_dispatch` with
  `step=osm_refresh`). Overpass from Actions is still unverified. As for
  `overture_refresh`, what it lands reaches users only through `places_build` and
  `places_publish`.
- Tests: `tests/test_places_osm.py`, `tests/test_places_overpass.py`,
  `tests/test_osm_refresh_step.py`, helpers `tests/osm_support.py` (socket blocking,
  `FakePost`, `FakeUrlopen`), invented fixture `tests/fixtures/osm_overpass.json`.

### Borough from coordinates (task 62)

- `pipeline/places/boroughs.py`: `point_in_geometry(geometry, lat, lon)` (GeoJSON
  Polygon/MultiPolygon, `[lon, lat]`, first ring outer, later rings holes; even-odd ray
  casting, stdlib only); `borough_at(lat, lon) -> str | None` reads the data file once
  (`functools.cache`) and checks each feature's bbox first (2000 lookups well under 1 s).
- `pipeline/places/data/nyc_boroughs.geojson`: NYC Open Data "Borough Boundaries (water
  areas included)", dataset `wh2p-dxnf` (https://data.cityofnewyork.us/d/wh2p-dxnf,
  NYC Open Data Terms of Use; attribution: NYC Department of City Planning), GeoJSON export
  `https://data.cityofnewyork.us/api/geospatial/wh2p-dxnf?method=export&format=GeoJSON`
  downloaded 2026-11-29 (142,831 bytes raw). Built by `scripts/build_nyc_boroughs.py
  <raw> <out>`: properties cut to `boroname`/`borocode`, coordinates rounded to 5
  decimals, no simplification (tolerance 0); 76,019 bytes, 5 MultiPolygon features; its
  top-level `source` field carries the attribution. Rebuilding is byte-reproducible.
  Water areas are included, so Manhattan-side Hudson piers (Pier 57) are Manhattan and
  the New Jersey shore (Hoboken, Fort Lee) is outside every borough, but the water areas
  do not follow the mid-Hudson state line everywhere, and ocean or Jamaica Bay points can
  come back as Queens.
- `pipeline/places/nyc.py`: `_zip5` takes the first ZIP: a run of exactly 5 digits, or a
  ZIP+4 (9 digits, or `5-4`), as its first five (`NY 10009`, `100091234`, `10009-1234`);
  6 to 8 or 10+ digit runs are not ZIPs. `borough_for_zip(zipcode)` is the ZIP-only
  lookup. `borough_for(zipcode, lat, lon)` is None outside `NYC_BBOX`; None for a ZIP
  starting with 0 (out of state, before the polygons); else the NYC ZIP's borough; else
  `borough_at` (also for a non-NYC New York ZIP such as Floral Park 11001). `pipeline/matching/neighborhoods.py` uses `borough_for_zip` for ZIPs
  in text hints, so a non-NYC ZIP never becomes a borough.
- `pipeline/places/plan.py`: a candidate with no borough counts as `skipped_outside_nyc`
  when `borough_at` is None for its point, else `skipped_no_borough`; both are always in
  `stats` and never overlap.
- Tests: `tests/test_task62_boroughs.py`, `tests/test_task62_osm_fixes.py`,
  `tests/test_task62_review_round2.py`.

### Places lineage contract (task 472)

- `pipeline/lineage.py`: `STEP_IO` (step -> `(reads, writes)`, the target design of
  the five places steps), `table_calls(path)` (static: `.table`/`.rpc` names in a step
  and in the functions it uses from `pipeline.places` and `pipeline.steps._*`),
  `find_cycles(edges)`, and `python -m pipeline.lineage` for the edge list. An rpc
  counts as a write of its own name, except those in `_RPC_IO`, which count as the
  tables listed there (`places_publish`: reads the four `places_build_*`, writes the
  four live tables). A step calling a new SQL function needs an entry there.
- `table_calls` raises `ValueError` only when a call it recognises has a `.table(...)`
  with no `select`/`insert`/`upsert`/`update`/`delete` chained on it, or a name argument
  that is neither a string literal, a module constant holding one, nor a parameter of the
  enclosing function. It silently misses: a helper's name parameter left to its default,
  calls unpacking `*args`/`**kwargs`, a helper passed to `functools.partial` or a wrapper,
  relative imports, and aliased or `from_` calls (`t = c.table; t("cafes")`,
  `c.from_("cafes")`). Write direct calls with literals or module constants.
- `tests/test_places_lineage.py` holds code to `STEP_IO`; every step must match it.

### Places flow and order (tasks 467 to 476)

Flow: sources -> landing tables -> `places_build` -> shadow tables -> `places_publish` -> `cafes`.

- Landing (`dohmh_places`, `overture_places`, `osm_places`) is written by `dohmh_land`,
  `overture_refresh` and `osm_refresh`. The state tables (`cafe_identity`, `match_decisions`,
  `cafe_overrides`, `cafe_match_holds`) are inputs the build never writes.
- Shadow (`places_build_cafes`, `places_build_sources`, `places_build_field_sources`,
  `places_build_reviews`) is the build's output; `places_publish` alone merges it into `cafes`,
  `cafe_sources`, `cafe_field_sources` and `cafe_match_reviews`.
- Run by `workflow_dispatch` in the order land/refresh, `places_build`, `places_publish`,
  with a dry run first. No cron for these steps (opportunity 10 owns scheduling).
- The old path, refresh steps writing the live tables through `apply_plan`, is removed
  (task 475).
- Cut-over snapshot (task 476): `places_cutover_cafes`, `places_cutover_cafe_sources`,
  `places_cutover_match_reviews`, `places_cutover_field_sources` and
  `places_cutover_mentions` (service only), filled once by
  `supabase/loads/2027-01-01_task476_cutover_snapshot.sql` (a second run fails and changes
  nothing). `supabase/checks/places_cutover_compare_live_check.sql` (read-only) gives one
  summary row per measure and one row per difference between the snapshot and live.
  Dropping the snapshot tables is left for later.

### Places build step (task 469)

- `pipeline/steps/places_build.py`: step `places_build`, `build_cafes` over the three
  landing and four state tables (own pager, ordered by each table's unique key; these
  tables have no `id`), replacing the four `places_build_*` shadow tables under one new
  `build_id`. `PLACES_BUILD_DRY_RUN=1` writes nothing. Maps `dohmh_places.raw` to
  `DohmhRecord` itself. No cron; run by `workflow_dispatch` (`step=places_build`).
  Cafes without a name are left out of `places_build_cafes` (ids in `data.unnamed_cafes`) but keep their source rows. No
  transaction: publishing must refuse more than one `build_id` in `places_build_cafes`.
  A single `build_id` does not prove a whole build (a failed first build whose cleanup
  also failed, or two overlapping runs, can leave a partial one), so a publisher must
  also check completeness, for example that every built cafe has a source row and every
  linked source row's cafe is built or is in `data.unnamed_cafes`.
- `cafe_match_holds` (task 511; input only, no step writes it; seeded by task 474): held
  keys that are not matched again while their record is unchanged (`Hold`, `split_holds`
  in `pipeline/places/build.py`; `data.holds`). Resolve a held key by adding a
  `match_decisions` row (merged, new or rejected); changing `cafe_match_reviews.status`
  has no effect on the build.

### Places publish (task 473)

- SQL `places_publish(build_id uuid, dry_run boolean) returns jsonb` (migration
  `places_publish`; security definer, execute for `service_role` only) is the one merge
  of a build into `cafes`, `cafe_sources`, `cafe_field_sources` and `cafe_match_reviews`.
  It removes nothing: new cafes are inserted with the build's ids, build-owned `cafes`
  columns follow the build (a build null overwrites too), only a null
  `cafe_sources.cafe_id` is filled (live `name`, `confidence`, `raw` stay), field sources
  and reviews are insert-only. A key live on another cafe is returned in `id_conflicts`.
  A live cafe keeps its `camis` while the live row (`dohmh`, that `camis`) is linked to it,
  whatever the build says, null included; another cafe takes a `camis` only if no live cafe
  holds it. A new cafe whose keys are all live on other cafes is not inserted. It raises on
  a build that is not whole. It locks and `analyze`s the shadow tables first (without
  statistics 30,000 rows took minutes). `dry_run` anything but false rolls the writes back
  and returns the same counts.
- The live migration history holds this function twice, as 20261230190626 (first body) and
  20261230193712 (the corrected body after review); the repo keeps one file,
  `supabase/migrations/20261230190626_places_publish.sql`, which holds the corrected SQL, so
  the extra live version is not a missing file.
- Known limits (from the review; neither state exists live today): a cafe can take a `camis`
  whose live DOHMH row is linked to another cafe that does not hold that `camis` (the key is
  still reported in `id_conflicts`), and a cafe with two linked DOHMH records keeps its
  first `camis` silently when a later build prefers the other.
- `pipeline/steps/places_publish.py`: step `places_publish`, publishes the single
  `build_id` of `places_build_cafes` (refuses two). `PLACES_PUBLISH_DRY_RUN=1` for a dry
  run; `ok` is false on a conflict or error. No cron; run by `workflow_dispatch`
  (`step=places_publish`) after `places_build`.
- Tests: `tests/test_task473_*.py` (the `postgres` one runs the step on the real function).

### Places state backfill (task 471)

- `supabase/loads/2026-12-30_task471_places_state_backfill.sql` (applied 2026-12-30,
  re-runnable) filled `overture_places` (8,107), `cafe_identity` (5,703: 2,209 dohmh,
  3,494 overture, `pinned_by` `backfill`) and `cafe_overrides` (1: cafe 3474 name).
  `match_decisions` is empty (all 4,868 reviews pending). `harvest_request_id` is null
  on every backfilled row. Request 114 is the origin (its notes count 8053 + 54 = 8107);
  it was not linked because `raw` names no release. Task 474 set it on all 8,107
  (`supabase/loads/2026-12-30_task474_overture_harvest_request.sql`).
  Later hand edits of a build-owned `cafes` field need a `cafe_overrides` row.
- Live check: `supabase/checks/places_state_backfill_live_check.sql` (compares with the
  live links, so later loads into `cafe_sources` will show as differences).

### Places comparison (task 474)

- `python -m pipeline places-compare [--json]` (`pipeline/places/compare.py`): selects only;
  `read_tables(client)` then the pure `compare(build_id, tables)`. Kinds `missing_cafe`,
  `relinked_key`, `missing_review`, `changed_review`, `field_source_request`,
  `missing_mention_cafe`, `value`, `extra_cafe`, `extra_link`, `extra_review`. It does not
  compare field source values. Exit 1 unless there is exactly one build. It needs the
  service key, so it cannot run from an agent session; it has no workflow step.
- `cafe_match_holds` was seeded from the live reviews (4,613 keys, 4,868 reviews,
  `supabase/loads/2026-12-30_task474_match_holds.sql`).
  Live runs with `extra_float_digits = 0`: a `real` put into jsonb or text there is rounded
  to 6 digits, so set it to 1 in the transaction first, and compare scores as `real`.
- The first seed run had already rounded 3,059 of the held scores. Owner decision: they were
  corrected in place on 2027-01-01 by `supabase/loads/2027-01-01_task474_exact_held_scores.sql`
  (all 4,868 held scores and reasons now equal `cafe_match_reviews`).
- Live result (`docs/places_build_compare_2027-01-01.md`, build
  `99992883-d2bc-47c5-ab3a-c61943b31df8`, made after that correction): build and live agree. Only
  the harvest request of the DOHMH field sources differs (735 in the build, 113 live; accepted).
- `cafe_overrides` also pins the websites of cafes 267 and 642 (closed Overture records).

### Documents load: never downgrade (tasks 47, 50 and 54)

- `pipeline/harvest/sql.py`: `render_documents_sql` upserts on `url`; the
  do-update `where` is `documents.content_hash is distinct from
  excluded.content_hash and <DOWNGRADE_GUARD>`. The guard is always on: the update
  is skipped when both rows have a numeric `raw_meta.comments_kept` and the new one
  is lower, or when the stored `raw_meta.has_transcript` is `true` and the new one
  is not. It is null-safe (no casts; missing keys mean "not a downgrade"), so older
  rows without those keys update on the hash alone. Reddit rows set
  `comments_kept`, TikTok and Instagram rows set `has_transcript` (true/false).
  `should_replace(stored, new) -> bool` is the same rule in Python for a stored
  export row, and also treats a `Transcript:` section in a stored body without
  `has_transcript` as a transcript.
- `python -m pipeline.harvest.prepare ... --stored <stored.json>` (optional, any
  kind) drops rows `should_replace` refuses and counts them in `stats.json` as
  `refused_downgrades` (0 without `--stored`; equal-hash rows are rendered and not
  counted). Export the stored rows with:

  ```sql
  select json_agg(json_build_object('url', url, 'body', body,
      'raw_meta', raw_meta, 'content_hash', content_hash))
  from documents where source_name = 'reddit';
  ```

  (`null` means no rows.) Pass it so refusals show up in the stats; the SQL guard
  skips them silently.
- `--allow-downgrade-urls <file>` (task 54; one url per line, blanks and whitespace
  ignored, missing file exits 2): listed urls skip `--stored` refusal and are rendered
  by `render_documents_sql(rows, guard_downgrades=False)`, which keeps the
  content-hash guard but drops `DOWNGRADE_GUARD`, in statements of their own (after
  the guarded ones). Each line matches as written and as `canonical_url(line)`
  (review round 2: slug, slashless, `old.reddit.com`, mixed-case TikTok handle and
  Instagram `/reels/` spellings; the raw form keeps reviews urls with their
  `#reviews-YYYY-MM` fragment, which the canonical form drops). `stats.json` and the
  summary line count rendered matched rows as `allowed_downgrades` and listed urls
  matching no input row as `allowed_unmatched` (spellings of one url count once;
  it should be 0 before a load). Use it for a correct refetch with fewer comments (deleted or
  mod-removed) or to remove a wrong transcript. `should_replace` and the SQL guard
  were left unchanged: they agree on the task 54 truth table (`comments_seen` is not
  compared; the guard still refuses fewer kept comments with the same seen count).
- Postgres tests (task 54): `tests/test_task54_postgres.py` is marked `postgres` and
  skips unless `TEST_DATABASE_URL` is set. It builds a fresh `t54_<random>` schema
  from the committed migrations and runs the documents guard truth table, the
  unguarded variant and `pipeline.extract.load.render_mentions_sql` (legacy_link
  merge, human guard, idempotence). CI's `checks` job runs a `postgres:16` service
  (throwaway password in the workflow, `pg_isready` health check) and sets
  `TEST_DATABASE_URL` on the `uv run pytest` step. Driver: `psycopg[binary]` 3, dev
  group only. Locally, with PG 16 installed: `initdb -U ci --auth=trust` in a temp dir
  owned by `postgres`, `pg_ctl ... -o '-p 55432'`, then
  `TEST_DATABASE_URL=postgresql://ci@localhost:55432/postgres uv run pytest`; stop and
  delete it afterwards. Never point it at Supabase (the fixture refuses such a url).
- No "materially shorter body" rule, by decision: body length changes for real
  reasons (edited captions, privacy scrubbing, better-scored comments replacing
  others), so any threshold either refuses real updates or misses real downgrades.
  The `raw_meta` signals name what was lost directly.
- Stats rename: task 47 renamed `stats.json` key `empty_bodies` to `skipped_empty_bodies`;
  the pilot manifest
  (`supabase/loads/2026-11-29_pilot_harvest_manifest.json`) still uses the old name.

Data flow today: env -> `load_settings` -> `get_client` -> step -> reads only
(`healthcheck` counts the four product tables and `cafe_sources`). The
refresh steps only land (`overture_places`, `osm_places`); live cafes change only through
`places_build` + `places_publish` (task 475).

### Social text privacy: accounts stay visible (task 68)

Owner decision 2026-12-02: "i do not care about hiding peoples names"; the
qualitative cafe information matters. Since task 68 Instagram and TikTok captions,
transcripts, photo titles and alt text keep every account as written: tagged accounts
(Instagram `usertags` / `coauthor_producers`, TikTok `text_extra`) with their
`@handles` and display names, untagged `@handles`, `@ name`, `@/name` and bare account
names ("follow latte_loop on tiktok"). Review round 2 (run 386, same day): the
creator's own handle and display name stay too. The converters no longer read
`text_extra` offsets, tagged payload names or the creator's name for scrubbing, and
`raw_meta` still never holds the nickname or full name.

`privacy.SocialScrubber(own_handle, display_names=(), other_handles=())` now only:

- strips hidden characters (`strip_private_use`: private-use and Cf format
  characters, keeping a zero-width joiner between two emoji) and NFKC-normalises;
- replaces emails with `[email]`;
- `display_names` is accepted and ignored. Round 1 scrubbed it as `[name]`, which
  cut into handles when the nickname looked like one ("@stamped.by.ana" ->
  "@[name]", "@chlo_eats.nyc" -> "@[name].nyc"); the owner then kept it visible;
- `other_handles` (bare usernames to `[user]`, never the creator's own) is kept for
  its unit test; the converters pass none.

`from_tiktok` / `from_instagram` still accept `keep_names` (`prepare` requires
`--cafes` for the social kinds), but it no longer changes social bodies. Unchanged:
Reddit, blog and review scrubbing (`scrub_handles`, `scrub_spaced_mentions`,
`scrub_account_names`, `UsernameScrubber`, `PersonNameScrubber`, `scrub_social_urls`).
Removed as dead code: task 64's `kept_identifiers`, `name_is_cafe`,
`is_business_account`, `PERSON_CATEGORIES` and the kept-identifier masking; task
66's by-parts tag scrubbing (`PersonNameScrubber(any_case, skip_parts)`,
`tiktok.SHORT_WORDS`); and the `text_extra` offset readers of tasks 49, 56 and 58
(`_tag_names`, UTF-16/code-point/blank-line/nearby readings, `_whole_handle`,
`HANDLE_END`). `handle_is_cafe` stays: extraction uses it (task 67).

`documents` stores only the scrubbed body and `raw_meta`, never the raw `desc` or
`text_extra`, so a different scrub needs a re-fetch; never pass `trim: true` to the
scrapecreators list endpoints when tags matter.

- Live data (2026-12-02, run 383). Candidates were the bodies holding a `[user]` or
  `[name]` placeholder (read-only SQL): 7 Instagram and 21 TikTok documents. That is
  an inference (tasks 64 and 66 re-prepared every social document, and the new rule
  differs from theirs only where theirs wrote a placeholder), checked on the 6
  refetched Instagram posts without one; the other 91 documents were not
  re-prepared. Their 8 creators were
  re-fetched with 13 calls (13 credits; 2 `instagram/user-reels`, 11
  `tiktok/user-videos` including 5 second pages) and re-prepared with all 4,648 cafe
  names. All 28 changed and were loaded through the content-hash upsert; the 6
  refetched Instagram posts without a placeholder re-prepared to their stored hash.
  0 social bodies now hold a placeholder. Re-extraction under guide v2 added Kiko,
  Norte New York, JONGRO BBQ MARKET, CHAAT DOG, SEE JOY (restaurants and a food
  stall, which the current guide treats as cafes; task 69 re-checks them) and La
  Colombe (`#lacolombe`), and revived Salt Bread Ko (row 100) with
  `supabase/loads/2026-12-02_keep_tagged_accounts_revive.sql`. Active mentions:
  Instagram 8 -> 9, TikTok 51 -> 57. See
  `supabase/loads/2026-12-02_keep_tagged_accounts_manifest.json`.
- Task 69 (run 388) added the restaurant rule to the guide (a food-first venue needs
  cafe-like drinks AND ample space where working is welcome) and superseded 14 active
  mentions that fail it, those five included, with
  `supabase/loads/2026-12-02_restaurant_rule_supersede.sql` (re-runnable). Active
  mentions 525 -> 511. Per-row decisions:
  `supabase/loads/2026-12-02_restaurant_rule_manifest.json`.
- Review round 2 (run 386): 0 of the 125 stored Instagram and TikTok bodies hold
  `[name]` (or `[user]`), and the 34 refetched payloads re-prepare to their stored
  hashes with the new code, so no body changed: no refetch (0 credits), load or
  re-extraction.
- History. Task 64 (run 362, `2026-11-29_instagram_reprepare_manifest.json`) kept a
  tagged account only when it was a two-word cafe or a flagged business; task 66
  (runs 372 and 379, `2026-11-29_tiktok_byparts_manifest.json`) scrubbed every other
  TikTok tag by its parts, which took venue words ("salt bread", "BBQ", "chicken")
  out of bodies. Task 68 reverses both.

### Handle-named venues and the partial-placeholder check (task 67)

- A venue line may name its cafe by an `@handle` or `#hashtag` (all handles stay
  in social text since task 68)
  (`mentions.handle_name_spans`: `privacy.handle_is_cafe`, which now also drops a
  leading `#`) when it matches the `cafe_name` (rule below, task 70). The
  handle counts as the name for the venue-line, nearest-name, shared-evidence and
  weak-line (`name_only`) rules. A name inside a handle does not count as a word
  occurrence (`venue_name_spans`): only the handle rule can make `@simpl` name "SIMPL".
- Task 70 (owner decision 2026-12-02) replaced task 67's two-word condition.
  `handle_is_cafe(handle, names)`: after dropping `@`/`#`, splitting on `.`, `_`,
  `-` and camelCase, an optional leading `the` and one optional trailing `cafe`,
  `coffee`, `nyc`, `co` or `us` (as its own word; `cafe`, `coffee`, `nyc` also glued,
  so `@campus` never names "Camp"), the handle's joined form equals a joined form
  of a name (`_handle_name_forms`, cached per name set, returns `(multi, single)`):
  - multi-word name: whole, or with trailing `_KEEP_TRIM` words dropped while at
    least two words remain (`@partners` never names "Partners Coffee");
  - review round 2 (run 395): a name's leading "The" is part of it (`@thewest`
    names THE WEST, `@west`/`#west` do not; `@thehungryllama` still names Hungry
    Llama), and a one-word name is matched exactly and only by an `@handle`
    (`@simpl`, `@simpl_coffee` name SIMPL; `#simpl`, `#toast`, `#dripcoffee`,
    `@simpler` do not).
  A handle made only of allowances (`@coffee`, `@thecoffee`) names nothing.
  `_cafe_account_forms` was removed (no other caller).
  Live data (run 392): of all 125 social bodies, the new rule adds handles on docs
  70 (`#aritzia`, a clothing post), 80 (`#starbucks`, a home recipe), 173, 174, 178
  and 184. The last four were re-extracted (SIMPL, Hungry Llama, La Colombe in
  place of its `#lacolombe` hashtag-cloud row, Ten Thousand); active mentions 511 ->
  514. Round 2 re-scan (603 handles and hashtags): only `#aritzia` and `#starbucks`
  drop out (never loaded); all 10 active `name_from_handle` rows still qualify.
  Generic multi-word hashtags still match generic cafe names (`#coffeeshop` ->
  "Coffee Shop", `#coffeetime`, `#workcafe`), as under task 67; the extractor must
  not take them as venues. See `supabase/loads/2026-12-02_any_cafe_handle_manifest.json`.
- Review round 2: `validate(file, bodies, cafe_names)` gates a handle on the cafes
  list too (`prepare` passes every `cafes` name; the default None is no gate), since
  hashtags are never scrubbed. `_HANDLE_TOKEN` skips handles inside a URL or glued
  to more word characters. In the weak-line check other `#hashtags` are not words.
- `load.build_mention_rows` stores the handle as written in
  `match_reasons.name_from_handle` when the row's stored evidence (a venue-only
  line, or an attributed row's first quote) names the cafe only by it, gated on the
  `cafes` names; `rematch` keeps the entry (`PRESERVED_REASONS`) without forcing
  review.
- Partial-placeholder check. `privacy.PARTIAL_PLACEHOLDER` finds a placeholder glued
  to the rest of a handle (`@[user].nyc`, `@cafe.[name]`, `joe_[name]`) but not a
  whole placeholder after a sentence stop (`lounge.[name] is a sweetheart`, doc
  222). Run it against the database (Postgres ARE accepts the same text):

  ```sql
  select id, source_type from documents
  where body ~ '\[(?:user|name)\][._][A-Za-z0-9]|@[A-Za-z0-9_.]*[A-Za-z0-9][._]\[(?:user|name)\]|[A-Za-z0-9]_@?\[(?:user|name)\]';
  ```

### Flagged cafes rows (task 71)

`cafes.match_exclude` is null, `not_a_cafe` or `generic_name`, with
`match_exclude_reason` (never delete from `cafes`). `ExistingCafe.match_exclude`
carries it; `extract.prepare.read_cafes` reads it from the `--cafes` export (optional;
unknown values exit 2) and `rematch.read_cafe_export` from a seventh array value.
`cafe_match.handle_names(cafes)` is every unflagged name (a flagged name's other
spellings, case-folded, are left out too); prepare's `validate` and
`load.build_mention_rows` gate handles on it, so `#coffeeshop`, `#coffeetime`,
`#workcafe` and `@aritzia` name no venue. `MentionIndex` drops `not_a_cafe` rows; a
rule that would auto-match a `generic_name` row gives `review_flagged_generic` with that
cafe as the suggestion (WORK CAFE is the Santander Work Cafe, THE COFFEE SHOP is a
Greenpoint cafe). `cafe_match.match` (places dedupe) and the harvest
`--cafes` names are unchanged. Live (run 397): 75 `not_a_cafe` and 68 `generic_name`
rows, `supabase/loads/2026-12-02_cafes_match_exclude.sql` and `_manifest.json`; chains
stay cafes. Same task: the guide's "Public spaces and food halls" and "Venues outside
New York City" sections, and `2026-12-02_noncity_bar_supersede.sql` (5 Chicago cafes
in doc 191, Burp Castle, Evil Twin; active mentions 514 -> 507, manifest
`2026-12-02_noncity_bar_manifest.json`). Tests: `tests/test_task71_match_exclude.py`.

### Chain branches (task 135)

- `pipeline/matching/chains.py` (task 135): `plan_chain_updates` labels `chain`-null cafes
  whose name equals a chain value or a labelled branch name. Exact only, and the *leading*
  stop words must agree too: "Cafe Coco" is not CoCo, but "Coco Cafe" would still match.
  `REVIEWED_SKIPS` lists cafes left out after review (347, 3000). `render_chain_sql` gives
  the guarded load: `supabase/loads/2026-12-28_task135_*` (680 rows, dry run).

### Mention matcher hardening (task 44)

`pipeline/matching/mention_match.py` (module docstring is the full rule list):

- Names compare in a matcher form: `normalize_name` (now maps number words one to
  twelve to digits: "Five Flies" = "5 Flies", "Cafe One" = "Cafe 1") minus trailing
  `NAME_SUFFIXES` ("roasters"). A strict token subset ("Prince Tea House" vs "PRINCE
  COFFEE HOUSE") scores below 92 and is never auto-matched or suggested; its uncapped
  score still makes a name-only match ambiguous (keeps the twin count at 6).
- One-word `DESCRIPTIVE_WORDS` names ("Roast", "Corner Cafe") auto-match only by
  address (`review_descriptive_name`). `review_other_branch` has `cafe_id` None.
- Street hints (`normalize.street_name`, no house number) from `address_hint`,
  `location_hint` or a name parenthesis: `street_match` auto-matches the one exact
  non-chain name on that street. A numbered street is a cross street: Manhattan
  candidates rank by `_grid_street` distance (linear fit, within about a street)
  and the nearest same-name branch is suggested when the next is 5+ streets farther;
  outside-area branches are listed. Parentheses naming an area are the location hint.
- Rounds 2 and 3: `normalize.numbers_differ` (both names carry digit tokens and
  they differ; a number against none is left to the subset rule) caps mention
  scores below 85 and `cafe_match` name scores below `ACCEPT_NAME_SCORE`, so "Twelve
  Chairs" never takes "Two Chairs" while "Brooklyn Standard" still address-matches
  "Brooklyn Standard 2". A street hit must be inside the hinted area, and with a
  neighbourhood hint another strong same-name cafe there off the street refuses
  `street_match`; outside-area branches are listed, never suggested. A bare street
  that contradicts the chosen cafe's street is `review_street_conflict` only for two
  numbered streets or two avenues/named streets; numbered vs avenue is a possible
  cross street either way. `street_name` reads `ONE_WORD_STREETS` (Broadway, Bowery;
  "W Broadway" keeps its direction), lettered avenues ("ave n") and a leading "on",
  and returns None for intersections ("&" or "and").
- `neighborhoods.py`: abbreviated aliases (Union Sq, Wall St, St Marks Pl, Arthur
  Ave, Bedford L stop, Parkside, Morningside) and `STREET_BOROUGHS` (Coney Island
  Ave is Brooklyn).
- Regression: `tests/test_task44_matcher_hardening.py` leave-one-out sweep over
  `tests/fixtures/cafes_snapshot_task44.json`; `leave_one_out_approved.json` stays
  empty.

### Suggestion quality (task 65)

Suggestions only (`needs_review` rows); no auto-match rule changed. In
`mention_match.py`:

- (a) `_street_pick`: with a street or address hint and no inside candidate of the
  exact name, the one local candidate on that street whose name holds every
  distinctive token of the mention is suggested over higher fuzzy scores ("Mud" ->
  MUD SPOT on E 9th St, "Butler Bakeshop & Espresso Bar" -> BUTLER at its address).
  It may suggest a chain branch or a strict subset, never as an auto-match.
- (b) `_token_gate`: below `TOKEN_GATE_SCORE` (90) a distinctive token (not
  `DESCRIPTIVE_WORDS` or `GENERIC_SUFFIX_WORDS`) must be an exact cafe token; a name
  of 4 characters or fewer always needs an exact token. `_token_hits` also counts
  joined spellings ("bcup" / "b cup", "sou sou" / "sousou") and a trailing
  possessive or plural "s" ("joes" / "joe").
- (c) soft subset: the cafe name only adds `GENERIC_SUFFIX_WORDS` (and, goods, bakery,
  bakeshop, bar, espresso, kitchen, eatery) or the hinted neighbourhood's tokens
  ("STONE STREET COFFEE SOHO") to a mention name with a distinctive token. It scores
  exactly `SOFT_SUBSET_SCORE` (91, pinned, not a floor) and may be suggested, never
  for a chain name; `subset` stays true, so every auto-match rule still refuses it. One-directional: "City
  Coffee Bar" is not softened to "City Cafe".
- (d) `_lone_branch`: `review_other_branch` keeps the suggestion when every other
  branch has coordinates outside the neighbourhood and the name is not in
  `MULTI_BOROUGH_NAMES`.
- `_plural_only`: names that differ only in a plural "s" ("The Cloisters" / "The
  Cloister Cafe") are not suggested on a borough-only hint with no street or address.
- Regression: `tests/test_task65_suggestion_quality.py` over
  `tests/fixtures/suggestion_labels_task65.json`: precision 124/124 (baseline
  104/107 on main 336038e), 124 correct suggestions (minimum 104).
- Rematch dry run 2026-11-29 (not applied):
  `supabase/loads/2026-11-29_task65_rematch_mentions.sql` and `_report.json`, 27 of
  514 active rows (21 cafe_id changes, no rule changes; linked 235 -> 252,
  needs_review and auto-matched unchanged). The 3 `review_document` rows (task 38
  `PROTECTED_RULES`) are skipped.

### Decimal names and the outside-area suggestion (task 199)

- A decimal is one ordered token: `normalize_name("18.5 GRAM COFFEE")` is
  `18.5 gram` (was `18 5 gram`), so "5.18" no longer equals "18.5". The dot in "No.2"
  still separates. `number_tokens` / `numbers_differ` compare decimals whole;
  `_chain_key` never strips a trailing decimal as a branch number, and names whose
  decimals differ are never one chain group. On the cafes snapshot only two
  normalised names change (cafes 4 and 888) and no chain group does.
- `review_outside_area` (`mention_match.RULE_OUTSIDE_AREA`): a neighbourhood hint
  left no candidate, exactly one cafe in that borough reaches `CANDIDATE_NAME_SCORE`
  (subset and longer names count) and it is a near-exact, non-subset name. Skipped
  for a chain name, any non-empty `address_hint` (a matching one is `address_match`),
  a bare street hint (task 44 lists such far branches but never suggests them), and a
  name with no distinctive word outside neighbourhood and borough names
  (`neighborhoods.without_area_names`). Generic and descriptive names have no check
  of their own here: their rules are decided first. Suggested with `needs_review`
  true, never confirmed. No radius changed. The web app has no wording for it yet.
- Near spellings stay suggestions or nothing, never confirmed: "Mo Cafe" scores 50
  against MOKAFÉ (below `CANDIDATE_NAME_SCORE` 80, so nothing); "Off Grids Commons"
  scores 97 but cafe 1390 is in Bayside, so hinted Flushing it is a
  `review_outside_area` suggestion.
- Labelled set (`evaluate report`, opportunity 15 files): the report is identical
  before and after, mentions and places.

  | result set (before -> after) | correct | wrong | precision | recall |
  |---|---|---|---|---|
  | `auto_accept` | 107 -> 107 | 1 -> 1 | 0.9907 -> 0.9907 | 0.5632 -> 0.5632 |
  | `auto_accept` holdout | 54 -> 54 | 1 -> 1 | 0.9818 -> 0.9818 | 0.5567 -> 0.5567 |
  | `suggested` | 64 -> 64 | 1 -> 1 | 0.9846 -> 0.9846 | 0.3368 -> 0.3368 |
  | `suggested` holdout | 34 -> 34 | 1 -> 1 | 0.9714 -> 0.9714 | 0.3505 -> 0.3505 |

  Place rules: `accept_name_distance` 26/0, `accept_phone_name_distance` 4/1
  (correct/wrong), one-token false accepts 1, multi-token 0. Without the street-hint
  exclusion one more labelled mention would be suggested ("here bk", Bushwick Ave,
  correct), but task 44's far-branch tests fail.
- Stored mentions were not re-matched. A read-only rematch dry run of the 1851 active
  mentions (2026-12-28) would change 32 rows: 29 `review_no_candidates` ->
  `review_outside_area` (27 hand-checked correct, 2 doubtful branches: mentions 473
  and 1120), 2 -> `name_in_neighborhood`, 1 candidate-list change; linked 981 -> 1012.

### Provenance going forward and `trace` (task 78)

Task 77 added the schema (`harvest_requests`, `documents.harvest_request_id` /
`account_handle` / `account_url`, `cafe_field_sources`, the `attribute_evidence` and
`cafe_field_provenance` views, `trace_cafe(p_cafe_id, p_attribute)`) and backfilled it
(`supabase/loads/2026-12-03_task77_*`). Task 78 makes new work record it; no schema change.

- `pipeline/provenance/requests.py`: `RequestRecord`, `PROVIDERS` (the check values
  minus `legacy_unknown`), `clean_params` (is `pipeline.provenance.scrub.scrub`, task
  80), `fingerprint`, `request_key` (lower case
  `<provider>:<capability>:<item id>:<digest>`; same raw file gives the same key, a
  later fetch a new one), `render_requests_sql` (`on conflict (request_key) do nothing`).
- `pipeline.harvest.prepare` (every kind): one request per item (aweme_id, shortcode,
  Reddit post, blog url, place) with the item id in `query_or_params` (`post_id`,
  `shortcode`, `url`, `place_id`; never `aweme_id`/`platform` keys). Defaults from the
  response shape; an optional top-level `"harvest"` object in a raw file sets
  `provider`, `capability`, `params`, `fetched_at`, `request_id`, `credits`,
  `factory_task_id`, `factory_run_id` and `transcripts` (`{<item id>: {...}}`, the
  `tiktok/video` fetch that produced a feed post's transcript). A provider outside
  `PROVIDERS` exits 1. Provider request id: `harvest.request_id`, else the response's
  `requestId`, else a scrape's `metadata.scrapeId`. Writes `harvest_requests.json`,
  counts `stats.harvest_requests`, and leads each numbered SQL file with the insert of
  the requests its documents link. Each row gets `raw_meta.section_requests`
  (`{section: request_key}`) and `account_handle` / `account_url` (creator; `r/<sub>`
  for Reddit because authors are scrubbed; the blog host).
- `pipeline.harvest.sql.render_documents_sql(..., allow_legacy=False)`: raises
  `ValueError` naming the url for a row without `DocumentRow.harvest_request_key`; sets
  `harvest_request_id` by `request_key` on insert and in the guarded update (a rewritten
  body points at its new request; an unchanged body or refused downgrade keeps the old
  one; task 80: a legacy row that rewrites the body sets it to NULL, since no recorded
  request wrote that body); accounts fill only while both are empty.
- TikTok sticker (TTS) text has its own `On-screen text:` block after `Transcript:`
  (lines already said in the transcript are dropped there); a sticker-only post has no
  `Transcript:` block but keeps `has_transcript = true`, so re-preparing a stored body
  is not a downgrade. `locate_quote` and `LOCATOR_SQL` read the last block header before
  the quote (`transcript`, `on_screen_text`, then `description` after its blank line);
  stored pre-task-78 bodies still locate sticker quotes as `transcript`.
  `locate_quote(..., section_requests=...)` adds `request_key`.
- `pipeline.extract.prepare` stores `attributes.<attr>.locator` on every attribute it
  renders (export `source_type`, `source_name`, `raw_meta` with the documents).
- `osm_refresh` / `overture_refresh` insert one `harvest_requests` row per run
  (`overpass` + query, `overture` + release; a failed insert writes nothing) and stamp its
  id on every place they land. They write no `cafe_field_sources` (task 475).
- `python -m pipeline trace` (`pipeline/provenance/trace.py`, wired in `cli.py`).
- `python -m pipeline.places.prepare` is retired (review round 3): its SQL loads
  recorded no provenance, so it now refuses to run, prints to land places with
  `python -m pipeline run overture_refresh` (or `osm_refresh`), exits 2 and writes
  nothing. `check_candidate` stays in that module for the refresh steps.
- Review round 3 also: `clean_params` strips secret-named query parameters inside url
  values (`token`, `key`, `sig`, `auth`, `expires`, `credential`, `session`,
  `password`, `x-goog-*`; email values, plain or `%40`), keeping host, path and
  harmless parameters, drops a signed url (`signature`/`expires` parameters) whole, and
  masks `AIza...` keys, `Basic`/`Bearer` credentials and emails in plain values. A blog
  request records the canonical url (or the operator's cleaned `harvest.params.url`),
  never the raw page url. A `request_key` with no `harvest_requests` row fails the
  documents statement (`invalid input syntax for type bigint: "missing harvest_request
  <key>"`), so nothing is written, on insert and on a rewrite.
- Task 80: `pipeline/provenance/scrub.py` `scrub(value)` is the one scrubber, applied to
  `query_or_params` (`clean_params = scrub`), `documents.raw_meta` (`make_row` and
  `render_documents_sql`) and every `trace` datapoint. Beyond the round 3 forms it cleans
  every url found inside text (not only values that start with `http`; text around it
  is kept), treats a url fragment like a query (`#access_token=`, `#/cb?id_token=`; a
  signed link loses query and fragment, and a value that is only a signed link is
  dropped), and redacts bare secret assignments anywhere in text (`access_token=...`,
  `"client_secret": "..."`, `Authorization: Bearer ...`) to `name=[redacted]`; a
  harmless `name:` / `name=` in front (`note: api_key=...`) never hides one. The trace
  `quote` is evidence and gets only `scrub_evidence` (urls, emails, Google keys, HTTP
  credentials), so `Cookie: chocolate chip` prints as written. It is
  idempotent and leaves real stored rows unchanged (corpus in
  `tests/test_task80_scrubber_trace_gaps.py`). Add new secret forms there, not in a
  second scrubber.

### Per-section provenance backfill and field-source heal (task 79)

- `supabase/loads/2026-12-03_task79_section_requests_backfill.sql` (applied live 2026-12-03,
  run 484) sets `raw_meta.section_requests` on all 108 stored TikTok documents and adds
  `locator.request_key` to the 84 active TikTok attributes (84/84 recovered, 0
  unrecoverable). Caption = the latest recorded fetch that changed the body (run 208 pilot
  feed, run 247, 289, 372 or 383 feeds, or the run 247 `tiktok/video` refresh of docs
  1-14); transcript = the run 461 `tiktok/video` call. Guarded by id and url, keeps newer
  keys, update-only; a re-run changes 0 rows. Per-document basis and the hash chain in
  `2026-12-03_task79_manifest.json`. `documents.harvest_request_id` still names the latest
  body request; the locator key is the section's.
- The refresh steps no longer heal field sources (task 475 removed `heal_field_sources`);
  `pipeline.places.provenance.heal_field_source_rows` has no step caller.

### How to audit a datapoint

```sh
uv run python -m pipeline trace --cafe 3769 --attr wifi        # text
uv run python -m pipeline trace --cafe "MOKAFÉ" --json         # one JSON object
```

`--cafe` is an id or a name (exact name wins, found however many names contain it;
whitespace runs collapse; `%`, `_`, `\` and `*` are literal (`*` is sent as `_`, since
PostgREST reads `*` as `%`; a name of only `*` is an error); an ambiguous name lists ids,
exit 1);
`--attr` keeps one attribute; `--json` prints `{"cafe", "datapoints"}`. The chain per
datapoint: `cafe_mentions.attributes.<attr>` (value, verbatim `evidence`, `locator`
with `section`, Reddit `comment_permalink` and, for new loads, `request_key`) ->
`documents` (url, account, published/collected) -> `harvest_requests` (provider,
capability, `id`, `external_request_id`, `query_or_params`, factory task and run). With
a locator `request_key` the request is that section's (`harvest_requests.request_key`),
else `documents.harvest_request_id`. Same in SQL (task 83,
`*_section_request_view.sql`): `select * from trace_cafe(3769, 'wifi')`; its
`harvest_*` columns come from the locator's request when its `request_key` resolves,
else the document's, and `harvest_source` says which (`section`, `document`, or null). Base fields: `select * from cafe_field_provenance where cafe_id = 3769`.
Needs `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`; read-only; output redacted.

## 5. How to add a step

1. Create `pipeline/steps/<name>.py` with
   `@step("<name>") def <name>(ctx: StepContext) -> StepResult`. `cli.py` calls
   `discover_steps()`, so every module in `pipeline/steps` registers itself (task 19).
2. Keep `data` JSON-serialisable; never put the key or raw exception text from
   requests in `summary` or `data` (use the exception type).
3. Test it with a fake client (see `tests/test_healthcheck.py`) and, for CLI
   behaviour, `main([...], env=..., client_factory=FakeFactory(...))`.

## 6. Conventions

- `from __future__ import annotations`, full type hints, frozen dataclasses for
  value objects, module and function docstrings.
- Secrets: env only, redacted everywhere, never in exceptions or `repr`.
- Errors: steps report failure through `StepResult(ok=False)`; per-table errors
  are collected, not raised; `count_rows` raises rather than returning a wrong 0.
- Tests: names `test_criterion_<n>_...`, `test_task<id>_criterion_<n>_...`, or
  `test_spec_...` tied to task acceptance criteria. Hand-written fakes, no
  mocking library. An autouse fixture blocks network (`create_client`) and
  clears Supabase env vars. Temporary steps are registered in fixtures and
  removed afterwards, with a test that checks the registry is clean.
- Tests also guard config: `test_scaffold.py` checks `factory/config.json`
  checks, `.gitignore` entries, that no Python file under `pipeline/` imports
  the top-level module `web` (`_web_imports`, task 122; `web/` itself may exist
  or not), and that `.github/` holds only `ci.yml` and `pipeline.yml`
  (`test_criterion_8_github_folder_holds_only_ci_and_pipeline_workflows`; a new
  workflow must update it). `test_pipeline_workflow.py` parses `pipeline.yml`.
  `test_tooling.py` checks ruff isort config and the lock.

## 7. Supabase (project `uxyvxepuscjnqdboptzg`, schema `public`)

Extensions: `pgcrypto`, `uuid-ossp`, `http`, `pg_stat_statements`,
`supabase_vault`. Not installed: `pg_trgm`, `postgis`, `vector`.

| Table | Rows | Read/written by code | Notes |
| --- | --- | --- | --- |
| `cafes` | 4,648 | written only by `places_publish` since the task 476 cut-over; read (count) by `healthcheck` | Seeded from NYC DOHMH inspections (Coffee/Tea); `camis` unique; `category`, `chain`, `work_friendly` (366 true, 9 false, 4,273 null on 2026-12-28; 272 of the true are the seed), lat/lon missing on 42; `website`, `opening_hours` text (added by task 24, all null); anon/authenticated: select all columns (task 272) |
| `content_creators` | 150 | read (count) | 130 with a TikTok handle, 10 Instagram, 10 YouTube (task 377 added 95); each handle unique per platform ignoring case (task 372: partial unique indexes on `lower(<platform>_handle)`); anon/authenticated: select all columns (task 272) |
| `documents` | 435 | read (count) | 273 TikTok, 17 Instagram, 94 Reddit, 48 blog, 3 Google Maps reviews; `url` unique, `processed_at` set once a load's mentions are in; `source_type` in reddit/blog/video/review/other (TikTok and Instagram are `video`), `source_name` the platform or blog host. Task 30 added `raw_meta` jsonb not null default `{}` (platform ids, engagement, permalinks, harvest run id; never usernames), `media_kind` text null or `video`/`photo`/`text`, `content_hash` text (sha256 of body). Anon/authenticated: select 11 columns only (task 272) |
| `cafe_mentions` | 1,994 | read (count) | 1,930 not superseded, 1,054 of those linked to a cafe; `attributes` jsonb, `evidence` quote. Task 30 added `extractor_version` text, `mention_key` text (stable per document; partial unique `cafe_mentions_doc_key_uidx` on (`document_id`, `mention_key`) where not null), `match_reasons` jsonb default `{}`, `match_candidates` jsonb default `[]`, `superseded_at` timestamptz, `superseded_by` -> `cafe_mentions` (on delete set null), `updated_at` default now(); index `cafe_mentions_active_cafe_id_idx` on `cafe_id` where `superseded_at` is null. Mention match reviews live here, not in `cafe_match_reviews`. Anon/authenticated: select all columns (task 272) |
| `_cafes_raw` | 1 | read by step `dohmh_land` | Raw DOHMH JSON payload (staging); no `id` column |
| `cafe_sources` | 10,316 (2026-12-28) | written only by `places_publish` since the task 476 cut-over; read (count) by `healthcheck` | One row per (`source`, `source_id`), `source` in `dohmh`/`overture`/`osm`, unique; `cafe_id` -> `cafes` (on delete restrict), null only while a review is pending; `raw` jsonb, `confidence`. Backfilled with one `dohmh` row per cafe (`source_id` = `camis`) |
| `cafe_field_sources` | 30,508 (2027-01-01) | written only by `places_publish` since the task 476 cut-over (inserts; never updates or deletes an existing row) | Provenance of each `cafes` field: `cafe_id`, `field`, source record and `harvest_request_id`. Service only |
| `cafe_match_reviews` | 4,868 (2026-12-28) | no step writes it directly since task 475 (`places_publish` adds rows); 7 columns read by `anon`/`authenticated` | Pending/merged/new/rejected match decisions for a `(source, source_id)` in `cafe_sources` against a `candidate_cafe_id`; unique nulls not distinct on all three. Anon/authenticated: select 7 columns only (task 272) |
| `cafe_profiles` | 531 (all linked; 2026-12-28; one per cafe with an active linked mention) | written by step `profiles_refresh` (via `refresh_cafe_profiles()`); read by `anon`/`authenticated` | Task 204: `cafe_id` -> `cafes` (primary key), `linked`, `mention_count`, `document_count`, `confirmed_document_count`, `attributes` jsonb, `profile_version` `v1`, `updated_at`; task 205: `work_friendly`, `work_friendly_source`, `work_friendly_evidence`. See "Cafe profiles" below |
| `creator_candidates` | 622 | loaded and promoted by the SQL from `pipeline.creators.discover` | Scored creator candidates (loaded by task 377), unique (`platform`, `handle`); service only (RLS, no policy). See "Creator candidates" below |
| `harvest_requests` | 611 | written by load SQL and the places refresh steps; read by `trace` | One row per provider request (`request_key`), see "Provenance going forward"; service only |
| `factory_*` | not listed | agents via MCP | Factory state and tracing, see `factory/TRACING.md`; views `factory_run_facts`, `factory_tag_metrics` |

The places tables are service only (RLS, no policy): the landing, state and shadow tables
and the five `places_cutover_*` snapshot tables listed under "Places flow and order".

RLS is on for every table. Policies are select-only, for `anon` and
`authenticated`: `<table>_viewer_select` (all rows) on `cafes`, `cafe_mentions`,
`documents`, `content_creators` and `cafe_match_reviews` (task 272), and
`cafe_profiles_read_linked` (linked rows) on `cafe_profiles`. Task 272 revoked
every privilege of those two roles on every public base table, then granted back
`select` only: whole table on `cafes`, `cafe_mentions`, `content_creators`,
`cafe_profiles`; columns only on `documents` (`id`, `source_type`, `source_name`,
`url`, `creator_id`, `title`, `published_at`, `collected_at`, `media_kind`,
`account_handle`, `account_url`, so `select *` fails with 42501) and
`cafe_match_reviews` (`id`, `source`, `source_id`, `candidate_cafe_id`, `score`,
`reasons`, `status`). A column the viewer newly reads from those two needs its
own grant. Anything granted to `anon` is effectively public. `cafe_sources` must
stay without any policy: it is the healthcheck's service-only canary (task 271).
Task 275 (migration `default_privileges`): tables and views that `postgres`
creates in `public` from then on give those two roles nothing, and new
sequences give them nothing: a new table or view is readable by the public key only
once its own migration grants `select` (and adds an RLS policy). It also left them
`select` only on the ten public views, took every privilege on the existing
sequences, and made `trace_cafe` executable by `service_role`, not by them or
`PUBLIC`. `supabase_admin`'s default privileges still grant ALL (`postgres` may
not alter them), and new functions are still executable by both roles.
Product schema is committed under `supabase/migrations/`
(`<14-digit version>_<name>.sql`, versions as `list_migrations` reports them):
`baseline_product_tables` (the five product tables, a no-op on the live DB) and
`cafe_sources_and_reviews` (`cafe_sources`, `cafe_match_reviews`, `cafes.website`,
`cafes.opening_hours`, dohmh backfill) and `qualitative_harvest_schema` (the
`documents` and `cafe_mentions` columns above, no row changes) and `cafes_match_exclude`
(task 71: `cafes.match_exclude`, `cafes.match_exclude_reason`, a check constraint). Apply new migrations with the Supabase MCP
`apply_migration` and commit the same SQL byte for byte. Every statement must be
re-runnable (`if not exists`, `on conflict`) and never drop, truncate or delete;
`tests/test_migrations.py` enforces this. `factory_*` tables are not in these files.

Venue-only mentions (tasks 55 and 57): a `cafe_mentions` row with `attributes =
'{}'` only records that a document covers the cafe; its `evidence` is the venue's
own line, not a quote for any criterion. Any count of support per cafe (how many
documents back wifi, outlets, laptop use and so on) must filter `attributes <>
'{}'`, or venue-only rows inflate it. Venue lines must name the cafe with at
least one capital letter, or all lower case only when `cafe_name` is too
(`mentions.venue_name_spans`; `stats.json` counts rejected lines in
`venue_line_errors`). A venue-only row whose line is little more than the name, or
that is `positive` with a negation word outside the name, has `needs_review` and
`match_reasons.weak_venue_line`.

### Creator links (task 372)

Migration `creator_handles_unique`: `tiktok_handle`, `instagram_handle` and
`youtube_handle` of `content_creators` are each unique ignoring case where not
null (`content_creators_<platform>_handle_lower_key`).
`link_creator_documents() returns integer` (service role only, `security
invoker`) fills a null `documents.creator_id` where `account_handle`, without its
leading `@`, equals (ignoring case) the creator's handle for the platform in
`source_name` (`tiktok`, `instagram`, `youtube`); it never changes a non-null
`creator_id` and returns the rows linked. Run it with
`uv run python -m pipeline run creators_link`; it is not in the daily cron.

### Creator candidates (task 374)

Table `creator_candidates` (migration `creator_candidates`, service only): `platform`
(`tiktok`/`instagram`/`youtube`), `handle` (lower case, no `@`), `display_name`,
`score` numeric(4,3), `score_parts` (`nyc_focus`, `naming`, `recency`, `items_seen`),
`sources` (`documents`, `monid_search`, `monid_handle`, `youtube_search`), `evidence`,
`evidence_urls` (at most 5), `status` (`candidate`/`promoted`/`rejected`), `creator_id`,
`first_seen_at`, `last_scored_at`. Set `status = 'rejected'` to stop a candidate from
ever being promoted. A re-run replaces `score`, `score_parts` and `evidence` with
what that run saw (`sources` accumulate, so pass every route's files together);
`display_name` is kept from the first run that saw the candidate and never refreshed.
Promotion links an existing creator with the same handle without changing its row, and
`link_creator_documents()` may then fill `creator_id` on that creator's unlinked documents.

`pipeline/creators/` (no database; not a pipeline step; only `monid_route handle` uses the
network, through the harvest's Monid client, and `youtube`, through `urllib`):
`candidates.aggregate` (one candidate per platform and handle; the same url counts once),
`score.score` (0.4 NYC share + 0.4 cafe-naming share + 0.2 recency: 1 up to 180 days,
0 from 730; `THRESHOLD` 0.5; generic names in `GENERIC_NAMES` and names under 4
characters never count), `documents_route`, `sql.render_candidates_sql` /
`render_promote_sql`, and the CLI:

`uv run python -m pipeline.creators.discover --documents <json> [--observations <jsonl>...]
--cafes <json> --out <dir outside the repo> [--threshold X]`

`--documents` is a JSON array exported with `execute_sql`: `select d.account_handle,
d.source_name, d.url, d.published_at, d.body, exists (select 1 from cafe_mentions m where
m.document_id = d.id and m.cafe_id is not null and m.superseded_at is null) as
has_active_cafe_mention from documents d where d.source_name in
('tiktok','instagram','youtube')`. `--cafes` is `[{"name": ...}]` with one entry per `cafes` row (`select name from cafes`,
never `distinct`: repeats are how a chain is recognised, so a deduplicated export switches
the chain rule off); an `--observations`
line has `platform`, `handle`, `display_name`, `url`, `text`, `posted_at`, `source`.
Run `candidates.sql`, then `promote.sql`, each as one `execute_sql` call (atomic, safe to
repeat). Promotion needs status `candidate`, score at or above the threshold, naming
above 0 and, for Instagram, a document with an active cafe-linked mention; an existing
creator with the handle is linked, never changed. A re-run replaces score, parts and
evidence with what that run saw (`sources` accumulate), so pass every route's files
together.

Search items (`--observations`) use stricter text rules than documents, because a
promotion is permanent (`score.search_names`, `score.search_signals`): an item names a cafe
only when it also has an NYC signal; names on 3 or more `cafes` rows (apostrophes ignored)
single ordinary words (`score.ORDINARY_WORDS`;
`tests/test_task398_single_word_names.py` classifies every live single-word name), brand,
person, street and cooking words (`score.BRAND_WORDS`) and generic multi-word names such as
"coffee shop" or "happy hour" (`score.GENERIC_PHRASES`, accents and apostrophes ignored)
never name. These are reviewed stop lists, not complete: extend them when needed; one other
cafe name beside an NYC signal is enough to name. The `score.AMBIGUOUS_AREAS` aliases (soho,
chelsea, les, chinatown, harlem, union square, ...) are no NYC signal without nyc, New York
or a borough name ("Manhattan Beach" does not count as Manhattan). The documents route's
rules are unchanged.

#### Monid route (task 375)

`python -m pipeline.creators.monid_route` reuses `pipeline.harvest.monid`'s client and
stored runs (`<out>/.monid-runs/`); `--out` must be outside the repo.

- `handle --handle H [--handle H ...] --out DIR [--max-videos 5]` (needs `MONID_API_KEY`):
  one free search per handle, only that author's videos, newest first, written to
  `<out>/picks-<handle>.json` (`ids`, `counts`) for `pipeline.harvest.monid --pick` with
  the same `--out`. A re-run calls only for handles not yet searched; the limit exits 3.
  Whether a search for a bare handle returns that author's videos is unverified: read
  `counts.own_videos`.
- `observations --runs DIR --cafes <json> --out <file.jsonl>` (no key): one line per video
  in the stored searches, for `discover --observations`.

#### YouTube search route (task 376)

Stopped by the owner on 2026-12-30 (task 449): YouTube's `robots.txt` disallows `/results`.
The CLI exits 2 without a request if any query is not already saved, and
`default_http_get` raises `SearchStoppedError`; saved searches are still turned into
observations. The 132 `youtube_search` candidates and 10 YouTube creators from task 377 stay.

`uv run python -m pipeline.creators.youtube --query Q [--query Q...] --cafes <json> --out
<dir outside the repo>` (no key): one GET of the public results page per query (20 s, no
cookies), parsed from its `ytInitialData` (`parse_search_page`; videos and Shorts whose
channel has an `/@handle`, so no Shorts-shelf items, collaborations, ads, playlists, mixes
or channels). Parsed videos are saved as `<out>/search-<hash>.json` (never the page or a
video), and `<out>/observations.jsonl` is rewritten from every saved search, each video
once, for `discover --observations` (same search rules as the Monid route). A saved query
is not searched again (delete its file to refresh) and its relative dates ("3w ago") stay
relative to the day it was searched; months count 30 days, years 365. A failed query is
listed in `skipped` in the last stdout line and tried again next run; exit 1 only if all
failed. A YouTube creator promoted this way has no documents yet.

### Cafe profiles (task 204)

`cafe_profiles` is rebuilt by the SQL function `refresh_cafe_profiles()` (service
role only, `security invoker`), which the step `profiles_refresh`
(`uv run python -m pipeline run profiles_refresh`) calls; it is not in the daily
cron. The aggregation rules live only in the function (migration
`cafe_profiles`), with no Python copy.
Live checks of opportunity 6 are read-only queries in `docs/profiles/criteria_queries.sql`
(task 206; spot check in `docs/profiles/spot_check_2026-12-28.md`).

- Confirmed link: active (`superseded_at` null), `cafe_id` set, `needs_review`
  false; suggested link: the same with `needs_review` true.
- The counting unit is the distinct `document_id`. Venue-only mentions count
  toward `mention_count` / `document_count` only.
- `attributes.<name>` = `{value, basis, agree, conflict, values}`. `basis` is
  `confirmed` when any confirmed document states the attribute, else
  `suggested`. Scalars: most basis documents, then most suggested, then text
  ascending; `conflict` counts basis documents stating another value; `values`
  holds `{confirmed, suggested}` document counts per value (the work_friendly
  rule, task 205, reads `laptop_friendly` from these). Lists: sorted union,
  `conflict` 0. Free text (the function's array, today `best_times`; extend it
  when the vocabulary gains a `text` attribute): top 5 strings, no `values`.
- Rows are never deleted: a cafe with no active linked mention gets
  `linked = false` (hidden from clients), other columns untouched. A re-run over
  unchanged mentions writes nothing. Quotes and urls are not in the profile.
- Returns `{inserted, updated, unlinked, unchanged, profiles}` plus the four
  work_friendly counts below; `profiles` counts the linked profiles.
- work_friendly (task 205, migration `cafe_profiles_work_friendly`), Decision
  option A: over confirmed links and distinct documents, a document is `yes`,
  `limited` or `no` by its `laptop_friendly` value (only those exact strings), and
  `laptop_policy` `no_laptops` makes it a `no` document (once per document). True
  only when `yes` outnumbers `limited` + `no`. The function's
  `limited_counts_against` constant holds the Decision.
  - With evidence: `cafes.work_friendly` is updated only when it differs; the
    profile stores `work_friendly`, `work_friendly_source` `mentions` and
    `work_friendly_evidence` `{rule: v1, yes, limited, no, mention_ids}`.
  - Without: `cafes` is not touched; the profile copies the value, source `seed`
    when true, else null. A `mentions` value whose evidence has gone is kept and
    counted once in `work_friendly_evidence_lost` (the evidence gets `lost: true`),
    also for a cafe that became unlinked.
  - Counts: `work_friendly_set_true` / `_false` are `cafes` rows changed by this
    refresh; `work_friendly_unchanged` is the other linked profiles.

## 8. Data sources (findings 2026-11-29, opportunities 13 and 14)

Firecrawl has **no API key** in the repo or Actions (no-paid-keys rule). It is
usable only from agent sessions through the Firecrawl MCP; budget credits per
run in `factory/config.json` and log credits used in `factory_runs.metadata`.

| Need | Source | Where it runs | Notes |
| --- | --- | --- | --- |
| Blogs (Eater, Infatuation, Time Out, laptop guides) | `firecrawl_search`, `firecrawl_scrape` | Agent session | Scrape refuses reddit.com |
| Reddit | Alexandria `scrapecreators` `reddit/search-posts`, `reddit/post-comments` | Agent session | 1 credit each, full comment trees; store text and URL only, never usernames |
| TikTok | `scrapecreators` `tiktok/user-videos`, `tiktok/video` (captions and TTS, task 48) | Agent session | ~10 posts per credit; `tiktok/video` 2 credits; no video download needed |
| TikTok (free, task 182) | Monid `sft` `/free/tiktok/search`, `/video`, `/transcript`, `/comments` (`python -m pipeline.harvest.monid`) | Agent session (key `MONID_API_KEY`; the cloud proxy injects it) | $0; 50 calls/hour, 200/day, reset 00:00 UTC; keyword search and comments |
| Instagram | `scrapecreators` `instagram/user-reels`, `post` | Agent session | 1 credit |
| YouTube (creator discovery only, task 376) | Public results page `youtube.com/results` (`python -m pipeline.creators.youtube`) | Agent session | $0, no key; one request per query; title and description snippet only, no documents, transcripts or video download |
| Business search, reviews | Alexandria `firecrawl-maps` `businesses/search`, `businesses/reviews` | Agent session | 10 credits per 20 places / 60 reviews; use reviews selectively |
| Places (coverage) | Alexandria `overturemaps-org` `places/places_in_bbox` | Agent session | `coffee_shop`, 5 credits per 500 |
| Places (repeatable) | Overture open parquet release (S3/Azure) via DuckDB | GitHub Actions | Free, no key; preferred path |
| Places + tags | OSM Overpass (`amenity=cafe`, wifi, outdoor seating, hours) | GitHub Actions | Step `osm_refresh` (task 29); blocked by the agent container proxy; should work from Actions, unverified |

Extraction is done by the agent into a fixed attribute vocabulary with evidence
quotes, validated by repo code; no paid model API. Matching places and mentions
to `cafes` (name similarity plus distance) is part of opportunities 13 and 14.

### Blog harvest path (`pipeline/harvest/blog.py`)

Flow: the agent saves one `firecrawl_scrape` result (or `{"url", "markdown", "title",
"published_at"}`) per JSON file, then `python -m pipeline.harvest.prepare --kind blog
--raw <dir> --out <dir> [--cafes <names.json>] [--stored <json>]`; `prepare._blog` calls
`blog.from_blog(url, markdown, title, published_at, keep_names)`, and the numbered SQL
is run with `execute_sql`; `pipeline.extract.prepare` then handles the mentions. The row
has `source_type` `blog`, `source_name` and `account_handle` = host, canonical url.

`clean_markdown` is line-based, in this order: find author-link slugs
(`/author|contributor|writer|staff/<first-last>`); drop banner lines (300 chars or
fewer); cut at a comments heading, then at an author heading ("Written by", "About the
author") or "About this author" link after the first third; trim link-only runs at both
ends; drop images and unlink prose links (`_unlink`); drop credit lines (`_is_credit`:
a whole line `Photo: ...`, `By Jane Roe`, `Jane Roe, Staff Writer`, staff and contact
forms); cut "Photo by Jane Roe" clauses (lines up to 200 chars); replace author-slug
names with `[name]`; scrub emails, handles, account names (`privacy.py`).

Still kept (checked 2026-12-30; opportunity 60, accepted, not built):

- a byline glued to the date ("<name>July 30, 2025Food & Drink") or to "by"
  ("by<name>September 2"); also "By <name> | <date>" (`_BYLINE` needs the whole line);
- an inline "Photo: <name>" after caption text (`_PHOTO_CREDIT` is start-of-line only,
  `_PHOTO_BY` needs "by" or "courtesy");
- an author bio under a linked-name heading with no author-shaped url slug;
- a markdown-escaped handle is half scrubbed: `@x\_coffee` -> `@[user]\_coffee`
  (unescaped `@x_coffee` goes whole, even with `X Coffee` in `keep_names`).

Tests: `tests/test_harvest_blog.py` (5 `from_blog` checks on
`tests/fixtures/firecrawl/blog_eater.md`), `tests/test_task37_blog_links.py` (links,
images, bylines, credits, author and comment cuts, cafe-name protection, inline pages),
plus blog cases in `test_harvest_privacy.py`, `test_privacy_corpus.py`,
`test_task45_review_fixes.py`, `test_task68_keep_tagged_accounts.py` and
`test_harvest_empty_threads.py`. None covers the four forms above.

### Creator-linked runs (tasks 377 to 379, opportunity 129)

- Task 377 (2026-12-30): discovery over documents, Monid search (40 calls) and YouTube
  search; 622 candidates, 119 would promote, 24 rejected after reading captions (scorer
  precision 0.80: cafe businesses, media, one-offs), `content_creators` 55 to 150. Read
  captions before running `promote.sql`. Manifest only (`..._task377_discovery_manifest.json`).
- Task 378 (run 1, 2026-12-29): 79 Monid calls, 28 documents, 12 mentions.
- Task 379 (run 2, 2026-12-30): 140 Monid calls, 69 documents, 67 mentions
  (`agent-claude-sonnet-5-6-v1`). Creators with 3+ documents 16 to 35; distinct cafes
  linked through a creator 75 to 103. Its `mentions.sql` uses live document ids 580-648
  and will not replay on a fresh database; match documents by url.
- Manifests in `supabase/loads/` are checked by `tests/test_task378_harvest_run1.py` and
  `tests/test_task379_harvest_run2.py` (shared `tests/task378_support.py`,
  `tests/task379_support.py`; baseline `tests/fixtures/task379/`). The support modules
  hold the read-only SQL for the targets (`uv run python -m tests.task379_support`).

### Pilot harvest (task 34, 2026-11-29)

First agent load: 10 Reddit threads and 87 TikTok posts (10 creators), 27
Firecrawl credits, 73 `agent-*` mentions (25 linked to a cafe). The manifest is
`supabase/loads/2026-11-29_pilot_harvest_manifest.json` (ids and counts only).
What an agent run should know:

- Alexandria results over ~20k tokens stay in a remote workspace; pull them with
  the `firecrawl` `bash` capability and `jq` (pad output to ~64 kB inside jq so the
  client saves it to a file instead of the context). Each scrapecreators call was
  billed 1 credit, not the 2 the contracts quote.
- `reddit/post-comments` nests replies as `{"items": [...], "more": ...}`; since
  task 47 `pipeline.harvest.reddit` reads that shape (flat or t1-wrapped items),
  the Listing shape and bare lists, depth-first, and never follows `more`. The real
  nested item shape is still unconfirmed against a live thread with replies.
- TikTok photo posts carry no alt or OCR text (`images[]` has only
  `ocr_language`); `image_post_info.title` sometimes holds the cover text.
  `tiktok/video` returns no transcript, only an expiring auto-caption WebVTT url
  (task 48 fetches it as text; see below).
- Since task 68 TikTok and Instagram text keeps every tagged and untagged account
  and the creator's own handle and display name as written (owner decisions
  2026-12-02); only emails and hidden characters are scrubbed there. Tasks 64 and 66 had hidden tagged
  accounts that were not cafes.
- `pipeline.extract.prepare` renders up to 200 rows in one statement; for agent
  runs through `execute_sql` pass `--rows-per-statement 8` (task 47).

### Scale-up harvest (task 37, 2026-11-29)

Added 20 Reddit threads (10 to 30), 17 Instagram reels (4 creators) and 10 blog
articles (documents 172-204, 206-210 and 211-219), 359 `agent-claude-opus-5-5-v2`
mentions, 95 Firecrawl credits. Criterion 1 asks for Reddit to grow by 20; the first
hand-back grew it by 11 and was sent back, and a third batch added the other 9. The manifest is
`supabase/loads/2026-11-29_scaleup_harvest_manifest.json` and the batch-1 gate is
`docs/quality/2026-11-29_scaleup_batch1.md`. What an agent run should know:

- `instagram/user-reels` wraps each live item as `{"media": {...}}`; the converter
  unwraps it. `instagram/post` returns a GraphQL shape with no transcript, so
  selected posts are loaded from the user-reels items.
- Reddit text goes through `scrub_social_urls`: TikTok, Instagram, X/Twitter, YouTube,
  Linktree, Facebook, Threads and `<name>.substack.com` urls become the bare domain.
- Guide pages carry bylines, staff and photo credits, author bios and reader
  comments. `pipeline.harvest.blog` drops the common forms (see its docstring), but
  still check each body for names before loading; skip pages whose byline is a
  bare name line, whose links carry usernames, or which quote private people.
- A scrape with `formats: ["markdown", "rawHtml"]` is large enough that the client
  saves it to a file, so the article never has to be retyped.
- Pasted SQL cannot carry a non-breaking space. In an `E'...'` body write
  `\u00A0`; in a plain `'...'` body paste a space and fix it after the load with
  `overlay(body placing chr(160) from <pos> for 1)`, then re-check `content_hash`.
- An `on conflict` re-run of a documents insert still consumes a sequence value, so
  ids can skip (205).

### Selective maps reviews (task 38, 2026-11-29)

Google Maps reviews only for cafes with at least 2 laptop-friendly (`yes`/`limited`,
`needs_review = false`, not superseded) mentions from distinct documents, skipping any
with a `review` document collected in the last 90 days, at most 25. Four qualified
(44 under a 1-document rule). Documents 222-224 (cafes 417, 608, 1201), 3 mentions,
70 Firecrawl credits (`businesses/search` 10 per call, `businesses/reviews` count 60
10 per call). Manifest: `supabase/loads/2026-11-29_maps_reviews_manifest.json`. What an
agent run should know:

- Search with name plus street address and the cafe's lat/lon (`radius_km` 1,
  `include_opening_hours` false); accept only when `pipeline.matching` agrees: name
  score (`token_set_ratio` of `normalize_name`, capped by `numbers_differ`) >= 90 and
  equal `street_key`. Also check `business_status`: cafe 61 (Amano Cafe) matched but is
  `permanently_closed`, so it was skipped with that reason.
- Each 60-review response is about 50 kB; the client saves it to `tool-results/`, so
  build the prepare input (`{"cafe_id", "place", "reviews"}`) from that file locally.
- Reviewer names are scrubbed per batch, but review text also names staff (invented
  example: "Staffa poured my latte", an owner reply "Thanks, Staffb!"). Read every body and list those names in the
  raw file's `scrub_names`; the reviews converter scrubs them like reviewer names.
  Check the render for full names, name parts (word-bounded, stopwords skipped),
  `author_url`, `author_photo`, `review_url` and raw `review_id` before loading.
- Review documents bypass the mention matcher: export `source_type` and `raw_meta`
  with the documents for `pipeline.extract.prepare`, and mentions of a `review` row take
  its `raw_meta.cafe_id`, `needs_review` false, rule `review_document`. The negation and
  weak venue line guards still apply, so pick quotes without a negation in the four
  words before them. The export must carry `source_type`: a row whose url holds
  `#reviews-` but has no `source_type` exits 2, so review mentions never reach the
  matcher by accident.
- `pipeline.extract.load.PROTECTED_RULES` (`human`, `review_document`) are the rules
  no automatic re-match changes: `pipeline.extract.rematch` skips those rows (counted
  as `skipped_human_reviewed` and `skipped_review_document`) and its SQL guards each
  rule with `is distinct from`. The loader's upsert still guards only `human`: a
  review document's reload recomputes the same `review_document` row, and the exact
  human-only form is pinned by the task 33 and 49 tests. Write one mention per document, named as the reviews spell it,
  and quote only claims about that cafe.
- Review sets disagree (busy vs not crowded); store a value only when a quote states
  it, and prefer the claim most reviews share.

### TikTok transcripts: TTS text and auto-captions (task 48)

- `pipeline/harvest/tiktok.py`: `tts_text(item)` joins every non-blank
  `content_model.standard_biz.tts_voice_info.tts_voice_reuse_params[].text_str` (a
  list, or a JSON-encoded string as live responses send it; `""` means none).
  `from_tiktok` merges it into the one `Transcript:` section after the given
  transcript (`merge_transcript`: a TTS line already said, compared without case,
  punctuation or spacing, is dropped), scrubbed by `SocialScrubber`; TTS alone sets
  `has_transcript = true`. `caption_url(item)` picks the WebVTT track from
  `video.cla_info.caption_infos[]` (`url`, else `url_list[0]`): English (`en`,
  `eng-US`, `en-GB`...), else `original_language_info`, else the first with a url.
  `caption_transcript(item, *, http_get, now)` skips a missing track or an `expire`
  not after `now` without a request, else calls `webvtt.fetch_caption_text`.
  `add_caption_transcripts(page, *, http_get, now)` writes caption text into a saved
  response's `transcripts` mapping (skipping posts that already have one) and
  returns `aweme_id -> "ok" | reason`.
- `pipeline/harvest/webvtt.py`: `vtt_to_text` (header, NOTE/STYLE/REGION, cue ids,
  timings, tags and entities removed; a line repeated from the previous cue is
  dropped); `fetch_caption_text(url, *, http_get) -> CaptionText(text, reason)`, never
  raising; refuses urls whose path ends in a video extension; reasons are `http
  <status>`, `request failed: <ExceptionType>` or a fixed phrase, never the url.
  `default_http_get` (urllib, 20 s) reads the first 9 bytes and stops unless they
  start `WEBVTT`, so a media body is never downloaded; captions are capped at 1 MB.
- Decision (orchestrator, 2026-12-02): fetch captions as text only, immediately after
  each `tiktok/video` call, because the signed links expire. Never fetch video,
  cover or download links; never store a caption link. Harvest flow: save the
  `tiktok/video` response, run `python -m pipeline.harvest.captions <file>...` at
  once (adds `transcripts`, prints a JSON summary of fetched and not-fetched reasons),
  then `prepare --kind tiktok` as before.
- Live probe (run 413, 2026-12-02; 2 `tiktok/video` calls on docs 149 and 69, 2
  Firecrawl credits charged in total): each video had exactly one caption track,
  `caption_format` `webvtt`, `is_auto_generated` true, `language_code` **`en`** (short)
  with `lang` `eng-US`, `original_language_info` the same. `url` equals `url_list[0]`;
  `url_list` has 3 entries (`v16-cla` and `v19-cla.tiktokcdn-us.com`, then an
  `api16-normal-useast5.tiktokv.us/aweme/v1/play/?format=webvtt` redirect). The CDN
  url has no file extension, its path contains `/video/tos/` and its query
  `mime_type=video_mp4`, so only the path extension marks a video url. `expire` is
  epoch seconds about 30 days after the call (`caption_length` 1,635 and 1,751).
  `tts_voice_info` was present on both, with `tts_voice_reuse_params` an empty string
  and `tts_voice_attr` the string `"[]"`: neither had TTS. Fetching a caption link
  from the agent container was not confirmed (the session's permission check refused
  the request); fetching from Actions is untested too.
- Backfill done in task 76 (run 461, 2026-12-02): `tiktok/video` for all 69 stored
  videos (69 calls, 69 credits; every call billed 1 credit, batches of up to 10), the
  captions step run at once on each saved response. Caption text fetched from the agent
  container for 53; 16 had no caption track, 3 of them (docs 52, 68, 110) because the
  provider answered from its fallback source (no `video.cla_info`, and a stub
  `image_post_info` that would turn the video into a `/photo/` url, so those were not
  re-prepared). 28 items carry `tts_voice_reuse_params` text (on-screen text stickers);
  9 documents got a Transcript from that alone. 62 bodies changed, each exactly the
  stored body plus the Transcript section, loaded by the hash-guarded append
  `supabase/loads/2026-12-02_task76_tiktok_transcripts.sql`; 31 mention rows (28 new)
  from `2026-12-02_task76_tiktok_mentions.json` / `.sql`. Manifest:
  `2026-12-02_task76_tiktok_transcripts_manifest.json`. Batch results stay in a
  Firecrawl workspace: project the needed fields with the `firecrawl` `bash` capability
  and jq, and strip `cla_info` from scratch copies once captions are fetched. The 39
  photo posts have no caption track.
- Tests: `tests/test_task48_tiktok_transcripts.py`, `tests/test_task48_caption_wiring.py`;
  fixtures `tiktok_video_captions.json`, `tiktok_captions_en.vtt` (invented).

### Monid TikTok path (task 182, opportunity 59)

- `pipeline/harvest/monid.py`: `MonidClient(api_key, *, http_post, sleep)` (`run`,
  `search`, `video`, `transcript`, `comments`) POSTs `{"provider": "sft", "endpoint",
  "input": {"body"}}` to `https://api.monid.ai/v1/run`. Retries only 5xx, 408 and
  timeouts (3 attempts). 429, a run with `providerResponse.httpStatus` 429 or a
  `BLOCKED` run raise `MonidLimitError`; 404 (either way) `MonidNotFoundError`; the rest
  `MonidError`. Messages never hold a body or the key.
- `python -m pipeline.harvest.monid --query Q... --video URL... --out DIR`: one search
  per query, `/free/tiktok/video` per url not already found, then transcript and top 20
  comments per distinct video; one bundle `<out>/<video id>.json`
  (`{"monid": {"video_id", "video", "transcript", "comments"}}`, a 404 as `null`).
  Every answered call is kept in `<out>/.monid-runs/`, so after a limit (exit 3,
  summary `"stopped_on_limit": true`) the same command resumes without repeating one.
  Task 183: any other `MonidError` on a video's transcript or comments call (400, 5xx or
  timeout after 3 tries, a non-JSON body, a run not `COMPLETED`) is stored with its
  reason (never retried), that part is `null`, the next video goes on, and the summary's
  `skipped` lists `{video_id, part, reason}` (endpoint and status only); exit 1 only when
  parts failed and none was fetched. Stored runs lose `thumbnailUrl` and `hints` and pass
  the shared scrubber: a signed url in a stored run has its signature (query and
  fragment) stripped while its host and path are kept, and a value that is only a signed
  link is dropped. A network error with no answer (DNS, refused or dropped connection,
  proxy tunnel; `MonidNetworkError` from `default_http_post`) stops the run with exit 1
  and is not stored or listed in `skipped`, so a resume retries that call; finished
  bundles and stored calls are kept. Reasons name a run status only from `RUN_STATES`
  (else `other`) and a provider status only when it is an integer, at most 200
  characters. `--retry-failed` clears the stored answered failures so that run fetches
  them again (a new failure is stored again); stored successes and 404s are kept.
  `--out` inside the git checkout (resolved: relative, `..`, symlinks)
  exits 2 before any request or write. Live calls from the cloud session: `MONID_API_KEY=proxy-injected`
  for that command only.
- Pick mode (task 200): `--pick <id or /video/ url>` (repeatable, not with `--query`)
  fetches transcript and comments for those videos only and never searches. Values are
  ASCII-digit ids or urls on `tiktok.com`, `www.` or `m.` (query never sent); one bad
  value exits 2 before any request. The caption comes from the video's bundle or a run
  stored in `<out>/.monid-runs`, so reusing a search result needs that search stored in
  the same `--out`; otherwise one `/video` call (404 skips the id). Whether Monid's
  transcript and comments endpoints accept a bare id is unconfirmed live (sent only when
  `/video` returns no url).
- A bundle may carry a top-level `"harvest": {"factory_task_id", "factory_run_id"}`
  block; monid prepare sets both on every record, outside `request_key`, so a call keeps
  one `harvest_requests` row (the first load's tags stay). The CLI does not write the
  block, and rewriting a bundle drops it: add it after the last harvest run.
  Exception: the 186 live rows from the task 184 pilot were keyed by a scratch prepare
  that put `factory_run_id` (942/1029) into the fingerprint, so re-preparing a pilot
  bundle gives different keys. Never re-load the pilot bundles: it would insert duplicate
  `harvest_requests` rows.
- `pipeline/harvest/monid_tiktok.py` converts a bundle; `prepare --kind tiktok` reads
  bundles next to scrapecreators pages. Body: caption, `Transcript:` (one segment per
  line, else the run's `text`; the live `text` is the segments joined, so never both),
  `Comments:` (one comment per line, whitespace folded, at most 20, the most liked; no
  author shown). Same url as the scrapecreators path, so doc 34 and others update in
  place. `raw_meta.comments` holds `{id, likes}`; `has_transcript` drives the downgrade
  guard. One `monid` request per section's run (`runId` as `external_request_id`);
  `section_requests` maps `caption`, `transcript`, `comment`.
- `locate_quote` and `LOCATOR_SQL`: after a `Comments:` header (after a blank line)
  every quote is `comment`, with no permalink.
- Caption header guard (task 183): `pipeline.harvest.tiktok.guard_caption`, used by
  `from_monid` and `from_tiktok` after the scrubber (NFKC can make a header), rewrites a
  caption line that reads as `Transcript:`, `On-screen text:` or `Comments:` (any case,
  spacing) to the bare word, so a caption cannot open a block in `locate_quote` or
  `LOCATOR_SQL`; `Comments: open till 10pm` stays as written.
- Migration `20261217182422_harvest_requests_provider_monid.sql` adds `monid` to
  `harvest_requests_provider_check`.
- API facts (live, 2026-12-17). Transcript output: `{videoId, language, text,
  segments: [{startMs, durationMs, text}]}`. `/free/tiktok/video` output is the video
  item itself (`id, url, author{handle, displayName}, text, likes, comments, shares,
  views, durationSeconds, postedAt, thumbnailUrl` (signed CDN url), `hashtags[]`), not
  wrapped in `videos`; responses carry `RateLimit-Limit: 50`, `RateLimit-Remaining`,
  `RateLimit-Reset` (seconds). Limits (Monid docs, `POST /v1/run`, read 2026-12-17, not
  provoked): HTTP 429 with `{code, message, errorCode}` (`RATE_LIMITED`, or
  `FREE_LOOKUPS_USED` for the free quota) and `Retry-After`; a workspace run cap or
  budget gives 200 with `status: BLOCKED`; provider errors pass through with their
  status; 202 means an async run (not seen on the free TikTok endpoints; treated as an
  error).
- Tests: `tests/test_task182_*.py`, `tests/monid_support.py`, fixtures
  `tests/fixtures/monid/` (recorded live, thumbnails replaced).

### Monid pilot (task 184, 2026-12-17/18)

68 NYC cafe TikToks loaded through the Monid path (documents 275-301, 398-419 from
attempt 1; 439-446, 451-454, 456-459, 464-466, 469-471, 529-536 from attempt
2), 52 with both a transcript and comments, 96
mentions (206 attributes, 20 from the comment section), 156 answered calls, $0. Per
100 calls: 43.6 documents, 61.5 mentions, 19.2 newly linked cafes, 73.7 wifi/outlets/
noise/laptop facts; scrapecreators (task 76) gave 44.9 mentions per 100 paid credits
and no work facts. Manifest: `supabase/loads/2026-12-17_task184_monid_pilot_manifest.json`.
What a run should know:

- Do not run the CLI with `--query` for a pilot: it fetches transcript and comments for
  every search result (20 per query). Search first, pick videos by caption, then run it
  with `--pick` (task 200) and the same `--out`.
- The hourly limit is a sliding window: after 49 calls in 15 minutes, wait until the
  first call is an hour old.
- Put the `harvest` block (above) in each bundle before prepare, so
  `harvest_requests.factory_task_id` and `factory_run_id` are set by the load.
- About one video in four has no transcript (404) even with speech; pick videos that
  already show comments in the search item.

### Re-extraction loads (tasks 53, 59)

A re-extraction of already-processed documents feeds prepare the documents by id
(not the `processed_at is null` query) and a **subset of `cafes`**: the full table
(4,648 rows) is too large to move through `execute_sql`. Task 59's subset, repeatable
for any mentions file:

1. Take every `cafe_name` in the file, lower-case it, split on non-letters, and keep
   tokens of 3+ characters that are not generic (`cafe`, `café`, `coffee`, `tea`,
   `house`, `the`, `and`, `with`, `not`, `shop`, `bar`, `co`). Add the unaccented spelling of
   accented tokens (`rêve` and `reve`).
2. Run (tokens joined with `|`):

   ```sql
   with c as (select *, left(regexp_replace(lower(name), '[^a-z0-9]', '', 'g'), 5) p
              from cafes),
   s as (select * from c where name ~* '\m(<token>|<token>|...)'),
   sub as (select * from c
           where id in (select id from s) or p in (select p from s where length(p) = 5))
   select md5(string_agg(id||'|'||name||'|'||coalesce(address,'')||'|'||coalesce(borough,''),
                         ';' order by id)),
          json_agg(json_build_array(id, name, address, latitude, longitude, borough)
                   order by id)
   from sub;
   ```

   Word-prefix matches on the name tokens, plus every cafe sharing the first five
   letters of a match's compact name (catches chain spellings such as "KUNGFU TEA").
3. Expand the arrays to prepare's `--cafes` objects (`phone` and `website` are not
   used by mention matching) and check the same md5 locally before running prepare.

The subset can miss a far-fetched candidate with no shared word or prefix; an
auto-match needs one strong candidate in the neighbourhood, which the subset holds.
Task 59 (docs 4-14, 19, 57): 356 cafes, md5 `dc97841db324cf2c216444ce4d93d456`.
Task 60 (docs 1, 3, 9, 14, 18, 29): 713 cafes, md5 `e4157594937cd1ec0418df4d18c679cb`.

Moving large inputs: an `execute_sql` result over the client's size limit is saved to
a file under the session's `tool-results/` folder instead of the context. Add a
`repeat('#', 70000) pad` column to the subset (or documents) query so it always is,
then parse the JSON out of that file locally and check the md5 there (task 60). This
avoids retyping hundreds of rows.

The subset is lossy for fuzzy and generic-name candidates (task 63: against the whole
table it gave other candidates, rules or suggestions for 16 of 510 rows, such as
LA BOMBONIERA for "La Bombiniera", "T Shop", "Cafe 57" for "Pier 57"). The whole
`cafes` table (0.5 MB) also fits one padded `execute_sql` result; prefer it.

Pass `--extractor-version agent-<model>-v<N>` so the generation is visible on every
row the load touches; the file itself keeps `agent-<model>-v1`. The upsert keys on
`(document_id, mention_key)` and does not rewrite `raw_name` or `location_hint`; rows
whose key disappeared are superseded by a committed, re-runnable file under
`supabase/loads/` (`superseded_at is null` guard), run after the load.
Because `location_hint` is never rewritten, re-keying a mention to another
neighbourhood (task 60: Frame Cafe Soho -> Nolita, docs 9 and 14) goes through the
same path: the new key is inserted by the load and the old row is superseded by it.
Task 60's file only supersedes such a row once its replacement exists.

### Re-matching stored mentions (task 63)

`python -m pipeline.extract.rematch --mentions <active.json> --cafes <cafes.json> --sql
<file> --report <file>` re-runs `match_mention` over every active mention as the loader
would today: input `raw_name`, `location_hint` and `match_reasons.hint` (borough,
address_hint); keeps stored `negation_nearby` / `weak_venue_line` (they force
`needs_review`) and `legacy_link` candidates first. Skips rows whose rule is in
`pipeline.extract.load.PROTECTED_RULES` (`human`, and `review_document` since task 38).
Writes `update ... from (values ...)` statements guarded by `superseded_at is null`, one
`is distinct from` line per protected rule and `is distinct from` on the five match columns, so a re-run updates 0 rows. The
module docstring has both export queries (`--cafes` takes the objects or the md5 query's
arrays). Run 2026-11-29: `supabase/loads/2026-11-29_rematch_mentions.sql` (85 of 510 rows)
and `2026-11-29_rematch_report.json` (counts, transitions, 11 examples, per-row ids);
linked 216 -> 232 ("linked" includes needs_review suggestions: filter `needs_review = false`
for confirmed matches), needs_review 394 -> 391. Run it on the export taken before the
update so the report keeps the old values. Re-run it after any matcher change.

Task 73 (2026-12-02): `legacy_link` candidates for a `not_a_cafe` cafe are dropped too
(`_legacy_first(..., excluded)`). Flag revision `supabase/loads/2026-12-02_cafes_flag_revision.sql`
and `_manifest.json` (32 named rows decided, 22 changed: 4 cleared, 9 `not_a_cafe`, 9
`generic_name`; 70 / 77 after; every `not_a_cafe` row has a `reason_kind` from an allowed
list); the final flag state is task 71's manifest overlaid with its `decisions`. The re-match
after it (`2026-12-02_task73_rematch_*`) changed 0 of 508 active rows.

### New areas, rematch revert and Reddit search records (task 186)

- `neighborhoods.py` adds Yorkville, Lenox Hill, Lincoln Square, Sutton Place, Bath
  Beach, Navy Yard, Brooklyn Bridge Park, South Slope, Montrose, Hunts Point, Throggs
  Neck, Eltingville and Great Kills, with aliases "Lennox Hill", "Throgs Neck",
  "Brooklyn Navy Yard", "BK Navy Yard", "Lincoln Sq" and "Sutton Pl". There is no bare
  Lenox, York, Sutton or Lincoln alias, and "Montrose Ave" is a street. A comment on an
  entry's line names the neighbour circle it sits in or overlaps.
- `pipeline.extract.rematch` updates a row only while it still holds its exported match
  columns, so a row changed since the export is skipped (re-export and re-run). The
  optional `--revert-sql <file>` writes the same statements with old and new swapped.
- Labelled set (opportunity 15 files), before -> after. m176 moved from suggestion to
  auto-accept; place rules are unchanged.

  | result set | correct | wrong | precision | recall |
  |---|---|---|---|---|
  | `auto_accept` | 107 -> 108 | 1 -> 1 | 0.991 -> 0.991 | 0.563 -> 0.568 |
  | `auto_accept` holdout | 54 -> 55 | 1 -> 1 | 0.982 -> 0.982 | 0.557 -> 0.567 |
  | `suggested` | 64 -> 63 | 1 -> 1 | 0.985 -> 0.984 | 0.337 -> 0.332 |
  | `suggested` holdout | 34 -> 33 | 1 -> 1 | 0.971 -> 0.971 | 0.351 -> 0.340 |

- Rematch dry run of the 1851 active mentions (2026-12-28, not applied):
  `supabase/loads/2026-12-28_task186_rematch_mentions.sql`, `_revert.sql` and
  `_report.json`. 68 rows change, 9 of them to a new auto-link; 32 of the 68 were
  already pending from task 199 (`rows_already_pending_on_main` in the report).
- `harvest prepare --kind reddit` also takes saved `reddit/search-posts` responses
  (`harvest.capability`, or a `posts` list and no `post`): one `scrapecreators`
  `harvest_requests` record per call holding `harvest.params` only, no document and no
  post list. Save each search response with a `harvest` block (`params`, `credits`,
  `factory_task_id`, `factory_run_id`) in the run's `--raw` directory.

### Match evaluation: label files and `pipeline.matching.evaluate` (task 116)

Tooling to measure both matchers against hand-labelled pairs. Code only; the labelled
real pairs and the numbers are in "Measured thresholds" below. Nothing here reads or
writes Supabase. `pipeline/matching/evalset.py` holds
the label-file types, the samplers and the checker as pure functions;
`python -m pipeline.matching.evaluate <subcommand>` is the command (every input is a
JSON file; the module docstring has the four read-only export queries). Tests:
`tests/test_task116_match_evaluate.py`, `tests/test_task116_match_evaluate_report.py`,
invented fixtures in `tests/fixtures/match_eval/`.

Label file: one JSON object `{description, created, seed, pairs}`, mention pairs or
place pairs. Every pair ends with `split` (`tune` | `holdout`, from
`sha256(seed, pair_id)`, about half each, unchanged when other pairs are added),
`label` (null | `same` | `different` | `unsure`), `label_evidence` and `labeller`.

- Mention pair: `pair_id` (`m<mention id>-c<cafe id>`), `mention_id`, `document_id`,
  `document_url`, `raw_name`, `location_hint`, `borough`, `address_hint` (both from
  `match_reasons.hint`), `evidence`, `forced_review` (the stored `match_reasons` has
  `negation_nearby` or `weak_venue_line`), `cafe` {id, name, address, borough},
  `stored` {rule, needs_review, cafe_id}, `stratum` (`auto` | `review_suggested` |
  `review_candidate`).
- Place pair: `pair_id` (`<source>:<source_id>-c<cafe id>`), `source`, `source_id`,
  `place` {name, address, phone, website, latitude, longitude, category,
  operating_status}, `cafe` {id, name, address, phone, website, latitude, longitude,
  borough}, `stored` {kind: `review` | `accepted`, rule, review_id}, `one_token` (the
  place name or the cafe name is one token after `normalize_name`).

Subcommands (exit 0 done, 1 `check` found a problem, 2 usage or a bad input; a sampler
that exits 2 leaves `--out` untouched):

- `sample-mentions --mentions <export> --cafes <export> --out <file> [--seed N]
  [--created DATE] [--quota auto=110,review_suggested=60,review_candidate=40]`.
  `auto` = not needs_review with a cafe; `review_suggested` = needs_review with a
  cafe (so an auto rule held back by `forced_review` lands here); `review_candidate`
  = no cafe, paired with the first `match_candidates` entry that has a cafe and is not
  a `legacy_link`. Never a `PROTECTED_RULES` row. One pair per (lower-cased raw_name,
  location_hint, cafe), the lowest mention id.
- `sample-places --reviews <export> --accepted <export> --out <file> [--seed N]
  [--created DATE] [--quota review=100,accepted=30]
  [--min-one-token review=30,accepted=30]`. A review needs a `candidate_cafe_id`. Per
  kind the `one_token` minimum is taken first, then the rest of the quota.
- Both samplers: no random generator and no clock (`created` is null unless
  `--created` is given), so the same inputs and seed give a byte-identical file. Pairs
  are picked round-robin across the stored rule, in seeded-hash order; a `--quota`
  names only the values it changes; a short stratum gives all it has and the
  shortfall goes to stderr.
- `check <file>... [--require-labels] [--min-pairs N]`: lists each problem by
  `pair_id`: duplicate id, unknown label, a `same` / `different` label with a
  `label_evidence` under 20 characters (stripped) or a blank `labeller`, a missing
  field (a null value is not missing). `--require-labels` fails on a null label
  (`unsure` is a label). `--min-pairs` counts `same` and `different` over all the
  files together.
- `report --cafes <cafes export> [--mentions <labels>] [--places <labels>] [--json]
  [--set NAME=VALUE ...]`. Re-runs the matchers; the `stored` fields are not read. A
  label file that fails `check` is refused (exit 2).

Metric definitions (`report --json` prints `{overrides, mentions, places}`; the text
output is one table per set):

- Counts per rule and per total: `n`, `correct` (the returned cafe's pair is labelled
  `same`), `wrong` (`different`), `unlabelled` (no pair for the returned cafe, or
  `unsure` / null), `no_cafe` (the matcher returned none); `precision` = correct /
  (correct + wrong); null when the denominator is 0.
- Mentions: each `mention_id` is matched once (`pipeline.extract.rematch.rematch`,
  input and `split` from its first pair). `recall` = correct / mentions with a `same`
  pair. `auto_accept` = a cafe, no review and no `forced_review`; `suggested` = every
  other result with a cafe. Both carry `precision_wilson_lower` (95% Wilson lower
  bound, z = 1.96) and a `holdout` block with the same numbers.
- Places: each pair is one unit (`cafe_match.match` against a `GridIndex` of the
  whole cafes export); a result for another cafe is `unlabelled`; `recall` = correct /
  pairs labelled `same`. `one_token` and `multi_token`: `accepts`, `false_accepts`,
  `false_accept_rate` = false_accepts / accepts of the pair's cafe labelled `same` or
  `different`.
- `--set` takes only the eight names in `evaluate.OVERRIDABLE`
  (`mention_match.AUTO_MATCH_NAME_SCORE`, `SUGGEST_NAME_SCORE`, and `cafe_match`'s
  six `ACCEPT_*` constants), each once, for that run only: the module values are put
  back even when the run fails, and the overrides are echoed. `SOFT_SUBSET_SCORE`
  moves with `AUTO_MATCH_NAME_SCORE` (`evaluate.DERIVED`): a new module-level constant
  computed from an overridable one must be added there.

### Measured thresholds (task 117, 2026-12-08)

Both matchers measured on labelled real pairs; full write-up and per-rule tables in
`docs/quality/2026-12-08_match_thresholds.md`. No constant changed.

- Files in `tests/fixtures/match_labels/`: `mention_pairs.json` (223 pairs, 209
  decided, 14 `unsure`; extra top-level key `stratum_rule_counts` = export rows per
  stratum and stored rule), `place_pairs.json` (140 Overture pairs, 136 decided: 106
  review, 30 accepted, all accepted one-token) and `cafes_snapshot.json` (object
  `{description, exported, md5, cafes}`: the whole table, 4,648 rows, md5
  `1a5b0a2e8fb6f99af0f963935d5b047c`; `report --cafes` wants the `cafes` array in its
  own file). Sampled with seed 15; the quotas were raised (mentions 116/68/44,
  review places 110) because `unsure` pairs do not count toward the minimums, and a
  larger quota returns the earlier pairs plus more.
- Mention auto-accept precision: 0.991 on all pairs (107 of 108, Wilson lower bound
  0.949) and 0.982 on `holdout` (54 of 55, lower bound 0.904). One wrong link,
  `m58-c1201`: the post names a cross street, the brand has two branches in the
  neighbourhood and `cafes` holds one. Suggestions: 64 of 65.
- Overture one-token false-accept rate: 0.033 (1 of 30), multi-token 0.000 (1
  accept). The false accept is a live accepted merge (a Starbucks place at 600 8th
  Ave on the cafe row at 625 8 Avenue).
- Pending Overture reviews, measured on 106 decided pairs (recommendation only,
  nothing cleared): name score >= 90 with an equal street address was `same` 21 of
  21; name score < 70 with no equal phone was `different` 39 of 40; more than 500 m
  apart was `different` 15 of 15.
- `tests/test_task117_match_labels.py` re-runs `report` on these files in CI and
  fails under 0.95 (all pairs or `holdout`), so a matcher change that breaks a
  labelled pair is seen. It pins every numeric matcher constant (`MAIN_CONSTANTS`,
  `MAIN_OTHER_CONSTANTS`): a task that changes one on purpose updates those
  dictionaries and the doc's `<name> = <value>  kept` lines.
- Label conventions: `same` = this cafe row (for places: one shop at one location);
  another branch of the brand is `different`; a brand with several branches and no
  street or area in the text is `unsure`. `label_evidence` must not name a matcher
  rule or score. The owner spot-check sheet is
  `docs/quality/2026-12-08_match_labels_spotcheck.md` (20 pairs, not filled in yet).

### Coverage worklist (opportunity 21)

Which independent cafes have no evidence yet, by area (task 128, read 2026-12-08;
read-only, no Firecrawl). Harvest tasks start from it instead of from whatever turns up.

- `docs/harvest/coverage_queries.sql`: the criteria query (five integers: 156, 27,
  99, 415, 541 on 2026-12-08) and the worklist export query (one row per independent
  eligible cafe with `zip5` and `has_mention`). Re-run the first to measure progress.
- `docs/harvest/2026-12_coverage_worklist.md`: baseline, per-borough totals, the table
  of the 98 areas with 10 or more independent cafes, and three target lists
  (Manhattan; Brooklyn; Queens, Bronx and Staten Island).
- `docs/harvest/2026-12_coverage_worklist.json`: all 207 areas with every cafe that
  has no mention (`id`, `name`, `address`); 3,836 independent cafes, 156 covered.
- An area is `(borough, five-digit ZIP)`. `cafes.zipcode` holds ZIP+4 on 793 of these
  cafes, so group on the query's `zip5`, never on the raw column; 8 cafes have no ZIP
  and 4 no borough (null key in the JSON). Neighbourhood names per ZIP were assigned
  by hand (names from `pipeline/matching/neighborhoods.py` where one fits); they are
  search terms, not borders.
- The export query repairs one double-encoded name (cafe 3474, stored as
  `Caonabo CafÃ©`, source `overture`); the row in `cafes` is unchanged.
- The files are a snapshot. To rebuild: run the export query through the padded
  `execute_sql` path ("Moving large inputs"), group the saved rows, and write a new
  dated pair of files; the build script was a throwaway and is not committed.
- Task 132 (2026-12-17, batch 1): 31 Reddit threads for the Upper West Side, Upper
  East Side, Harlem and East Village (documents 290-358, not contiguous), 333 mentions
  (58 auto-linked, 115 linked for review, 160 unmatched), 46 credits. Criteria query
  173, 31, 107, 438, 582 before and 254, 58, 128, 761, 1019 after; parallel loads ran,
  so the gain owned by task 132 is measured as the query minus the same query without
  its documents: c1 +40, c2 +22, c3 +12. Manifest:
  `supabase/loads/2026-12-17_task132_reddit_manhattan_manifest.json`. `Yorkville` (19),
  `Lincoln Square` (2), `Lenox Hill` and `Sutton Place` (1 each) are not neighbourhoods
  the matcher knows, so those hints fell back to the borough.

### Cafe-first pilot (task 134, 2026-12-17)

One `firecrawl_search` per uncovered cafe by name, for 25 worklist cafes (finding
`docs/harvest/2026-12_cafe_first_pilot.md`, manifest
`supabase/loads/2026-12-17_task134_cafe_first_pilot_manifest.json`). 35 credits, 3 pages
found, 1 loaded: document 282 (blog, harvest request 136), mentions 765 and 766 (both
venue-only, both `needs_review`). Counts this task added: documents +1, cafe_mentions +2,
harvest_requests +1; criteria 156/27/99/415/541 -> 157/27/99/417/543. Recommendation:
drop cafe-first (35 credits per linked cafe). What a run should know:

- `firecrawl_search` with `lane: "instant"` bills 2 credits per search that returns web
  results and 0 for one that returns none.
- `pipeline.harvest.blog` keeps a byline glued to the date on one line
  ("<name>July 30, 2025Food & Drink"), a byline glued to "by" ("by<name>September 2"),
  an inline "Photo: <name>" credit after a caption, and an author bio under a linked
  name heading. Pages with those were skipped, not hand-edited.
- An `extract.prepare` evidence quote holding a non-breaking space renders as a plain
  `'...'` string; paste it as `'...' || chr(160) || '...'`.

Harvest runs against the worklist (each manifest is in `supabase/loads/`):

- Task 129 (2026-12-17, Manhattan neighbourhood and work-cafe guides): 17 blog
  documents (ids 310-360, not contiguous; 6 work guides), 235 mentions, 120 cafes
  linked (73 with no mention before), 88 Firecrawl credits (search 40, scrape 48).
  Own gain c1 +64, c2 +23, c3 +25 (72.7 c1 per 100 credits). Criteria after the
  last load, parallel tasks 132, 134 and 184 included: 286, 66, 144, 853, 1150.
  Tasks ran in parallel, so a task's own gain is the criteria query with and
  without its documents, not after minus before. Pin-list pages (polomaps) give
  mostly venue-only mentions (51 of 53), most needing review (46 of 53).
- Task 133 (2026-12-17/18, Reddit threads for Brooklyn, Queens, the Bronx and Staten
  Island): 33 documents (394-397, 408-412, 420-438, 447-450, 455), 364 mentions (80
  auto-linked, 123 linked for review, 161 unmatched; 78% need review), 149 cafes linked
  (91 independent cafes with no other mention), 59 Firecrawl credits (search 11,
  post-comments 48). Own gain c1 +91, c2 +20, c3 +26 (154 c1 per 100 credits); criteria
  after, parallel tasks 130 and 184 included: 404, 95, 187, 1205, 1608. Manifest:
  `supabase/loads/2026-12-18_task133_reddit_outer_boroughs_manifest.json`. Attempt 1 lost
  its raw responses after loading 20 documents, so 13 fetched threads were fetched again
  (their first requests, 305-317, keep no document): save raw files outside the session
  scratch area before a long extraction. Bath Beach, Eltingville, Great Kills, Hunts Point
  and Throggs Neck are not neighbourhoods the matcher knows. A long generated load can be
  sent compressed: a `DO` block that expands a substitution dictionary with `replace()`
  and runs the text only if its `md5` equals the generated SQL's md5.
- Task 130 (2026-12-18, Brooklyn neighbourhood and work-cafe guides): 15 blog
  documents (ids 460-494, not contiguous; 7 work guides), 172 mentions, 83 cafes
  linked (46 with no mention before), 62 Firecrawl credits (search 32, scrape 30).
  Own gain c1 +40, c2 +21, c3 +17 (64.5 c1 per 100 credits). Criteria after the
  last load, parallel tasks 133 and 184 included: 432, 108, 198, 1271, 1732.
  Brooklyn work guides name many venues missing from `cafes` (74 of 172 mentions
  unmatched), and the four studynearby guides repeat the same few cafes. brewatlas
  neighbourhood pages under 5 cafes were skipped.
- Task 131 (2026-12-27, Queens, Bronx and Staten Island neighbourhood and work-cafe
  guides): 5 blog documents (ids 537-541; 3 work guides), all Queens, 108 mentions, 52
  cafes linked (35 with no mention before), 54 Firecrawl credits. Own gain c1 +32, c2
  +14, c3 +7 (59.3 c1 per 100 credits); criteria after: 466, 122, 206, 1337, 1851. No
  Bronx or Staten Island guide passed the page rules: search mostly returns
  directories, bot walls and bylined or undated pages there. A load sent as a compact
  JSON payload and rebuilt in SQL can be checked with an `md5` over the stored columns.

## 9. Known gaps and fragile points

- The Actions secret `SUPABASE_SERVICE_KEY` had to be added by the owner (unverified);
  without it every `pipeline` run exits 3. GitHub pauses the cron after 60 days without
  repo activity.
- The daily cron runs only `healthcheck`; other steps are manual, and harvest and
  extraction run only from agent sessions.
- `pipeline.harvest.blog` leaves some names in bodies (see "Blog harvest path"), so read
  each body before loading.
- Some tests read this file (`tests/test_migrations.py` section 7,
  `test_creators_link.py`, `test_creators_discover_cli.py`): rerun them after editing it.
- `pg_trgm`/`postgis` not installed.
- This file is far over the 200-line limit its mapper is given; it needs a condensing pass.
- The git proxy refuses branch deletes: delete merged branches from the GitHub UI.
- `uv` prints a deprecation warning for `UV_NATIVE_TLS` in this container; harmless.
