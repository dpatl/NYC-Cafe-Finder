# CODEBASE: nyc-cafe-finder (starting brief)

Written 2026-11-28 by the codebase mapper. The repo has **no application code
yet**, so this is a starting brief, not a code map. Replace it with a real map
once the first task merges. Database facts below were read from Supabase on that
date; re-query before relying on a count.

## 1. Product

The best tool for finding NYC cafes by the criteria people actually care about
(laptop friendly, wifi, outlets, seating, noise, open late, and so on). The
facts come from creator videos first, then Reddit, blogs and reviews. Users are
people in NYC choosing a cafe to work or meet in. The owner is a single
developer; there is no team and no budget for paid APIs.

## 2. What is in the repo today

Factory files: `CLAUDE.md` (rules, read first), `factory/config.json`
(settings, cost rates, tag vocabulary, checks), `factory/TRACING.md` (how to log
spans and events), this file, and `.claude/agents` plus `.claude/commands`
(installed by the AI Factory; do not edit here).

Python scaffold (task 1): one `pyproject.toml` at the repo root (project
`nyc-cafe-finder-pipeline`, Python `>=3.12,<3.13`, no runtime dependencies yet,
dev group `ruff`, `mypy`, `pytest`, `pyyaml`, `types-PyYAML`), `uv.lock`,
`.python-version` (`3.12`), the package `pipeline/` (`__version__ = "0.1.0"`,
typed via `py.typed`), tests in `tests/`, an empty `supabase/migrations/`, a
`.gitignore` that blocks `.env*`, caches and video/audio files, and `README.md`.
There is no `.github/` folder, no `web/` folder, no Supabase code and no
migration yet.

Commands, all run from the repo root (also in `checks` in `factory/config.json`):

- Install: `uv sync`
- Lint and format: `uv run ruff check . && uv run ruff format --check .`
  (target py312, line length 100, rules E, F, I, UP, B)
- Type-check: `uv run mypy` (strict, on `pipeline` and `tests`)
- Test: `uv run pytest` (`testpaths = ["tests"]`)
- Lock is current: `uv lock --check`

## 3. What exists outside the repo: Supabase

Project id `uxyvxepuscjnqdboptzg` ("Project 1"), schema `public`.
Extensions installed: `pgcrypto`, `uuid-ossp`, `http`, `pg_stat_statements`,
`supabase_vault`. Not installed: `pg_trgm`, `postgis`, `vector`.

### `cafes` (2,209 rows)

Seeded from the NYC DOHMH restaurant inspection dataset (Coffee/Tea). Every row
has `source = 'nyc_dohmh_inspections'`.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigint identity | primary key |
| `camis` | text, unique | DOHMH record id; set on every row today |
| `name` | text, not null | |
| `chain` | text | set on 658 rows |
| `location_count` | int | locations sharing the chain or name |
| `category` | text | name heuristic: coffee 1947, bubble_tea 124, tea 73, bakery 25, bagel_donut 22, matcha 13, juice 5 |
| `is_airport` | bool, default false | true on 20 rows |
| `work_friendly` | bool | true on 272, null (not assessed) on 1937, never false |
| `address`, `borough`, `zipcode`, `phone` | text | borough: Manhattan 1104, Brooklyn 608, Queens 345, Bronx 90, Staten Island 57, null 5 |
| `latitude`, `longitude` | float8 | missing on 42 rows |
| `neighborhood_code`, `source` | text | |
| `last_inspection_date`, `not_yet_inspected` | date, bool default false | |
| `created_at`, `updated_at` | timestamptz, default now() | |

### `content_creators` (20 rows)

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigint identity | primary key |
| `name`, `niche` | text | name not null; niche is `cafes` on all 20 |
| `tiktok_handle`, `instagram_handle`, `youtube_handle` | text | 10 TikTok only, 10 Instagram only, 0 YouTube |
| `description` | text | |
| `created_at`, `updated_at` | timestamptz, default now() | |

### `documents` (14 rows)

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigint identity | primary key |
| `source_type` | text, not null | check: `reddit`, `blog`, `video`, `review`, `other` |
| `source_name` | text | all 14 are `tiktok` |
| `url` | text, not null, unique | the natural dedupe key |
| `creator_id` | bigint | FK to `content_creators.id`; set on all 14 |
| `title`, `body` | text | body length 213 to 426 characters, average 283 |
| `published_at`, `collected_at` | timestamptz | `collected_at` defaults to now() |
| `processed_at` | timestamptz | null means not yet extracted; index `documents_unprocessed_idx` |

All 14 rows are TikTok **photo posts** (`/photo/` URLs) with short caption
bodies, stored as `source_type = 'video'`, and all are already marked processed.
No real video has been transcribed yet.

### `cafe_mentions` (23 rows, across all 14 documents)

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigint identity | primary key |
| `document_id` | bigint, not null | FK to `documents.id`, indexed |
| `cafe_id` | bigint | FK to `cafes.id`, indexed; set on 9 of 23 |
| `raw_name` | text, not null | name as written in the source |
| `location_hint` | text | |
| `attributes` | jsonb, default `{}` | keys seen: `laptop_friendly` 22, `wifi` 7, `open_late` 7, `outlets` 5, `noise` 5, `seating` 3, `opens` 3, `wifi_note` 1, `no_video_calls` 1 |
| `sentiment`, `evidence` | text | sentiment is `positive` on all 23; evidence is the supporting quote |
| `match_score` | real | null on every row |
| `needs_review` | bool, default true | true on every row |
| `created_at` | timestamptz, default now() | |

### Other tables

- `_cafes_raw` (1 row): the raw DOHMH payload, a JSON array of 2,209 records,
  fetched 2026-11-27. Staging data; not part of the product model.
- `factory_opportunities` (10), `factory_tasks` (0), `factory_task_deps` (0),
  `factory_runs`, `factory_events`, and the views `factory_run_facts` and
  `factory_tag_metrics`: factory state and tracing. See `CLAUDE.md` and
  `factory/TRACING.md`.

### Access

Row level security is **enabled on all four product tables with zero
policies**. The service role (and the MCP tools) can read and write; a browser
client using the publishable key reads nothing. The front end needs read
policies added through a migration before it can show any data.

## 4. Planned product parts

All ten opportunities are `accepted`; none is planned into tasks yet.

1. Repo and scheduled runner (infra).
2. Video discovery: find new posts from tracked creators into `documents`.
3. Video text extraction: speech plus on-screen text, open models only.
4. Qualitative extraction: turn document text into `cafe_mentions` rows.
5. Cafe matching and new-cafe creation: link `cafe_mentions.cafe_id`, set `match_score`.
6. Cafe profiles: roll mentions up into per-cafe facts.
7. More sources: Reddit, blogs, reviews.
8. Front end: a map.
9. Review queue: a person confirms or fixes low-confidence matches.
10. Freshness: keep the DOHMH seed current.

Intended data flow: creators -> discovery -> `documents` -> text extraction
fills `body` -> qualitative extraction writes `cafe_mentions`, sets
`processed_at` -> matching sets `cafe_id`, `match_score`, `needs_review` ->
profiles aggregate per cafe -> map reads; review queue writes back.

## 5. Constraints found during evaluation

- **Scheduled work runs in GitHub Actions, with no paid API keys.** Models must
  be open and small enough for a hosted runner (CPU only).
- **One credential is needed:** a Supabase key with write access, stored as a
  GitHub Actions secret. The owner must add it; a task that needs it before
  then is `blocked`, not worked around. Never commit it.
- **TikTok and Instagram block datacenter traffic**, and Instagram likely needs
  a login. Plan TikTok first, expect failures from Actions runners, and make
  discovery and download fail soft (log, skip, retry next run).
- **Videos are temporary:** download, extract text, delete. Never commit or
  store a video file.
- **Never delete** rows from the four product tables unless acceptance criteria
  say so. Schema changes go through `apply_migration`, with the SQL committed
  under `supabase/migrations/`.

## 6. Stack (partly approved)

The owner approved the rows marked **APPROVED** on 2026-11-28 with the task plan
for opportunity 1. Every other row is still only proposed and is decided in the
opportunity that needs it (2 to 8). Do not treat a proposed row as decided.

| Area | Choice | Reason |
| --- | --- | --- |
| Pipeline language | Python 3.12, managed with `uv` (**APPROVED**) | The open speech, OCR and download tools are all Python first. |
| Scheduler | GitHub Actions cron workflows (**APPROVED**) | Required by `CLAUDE.md`; free for this size of job. |
| Video download | `yt-dlp` plus `ffmpeg` | Handles TikTok without an API key; file deleted after extraction. |
| Speech to text | `faster-whisper` (small or base, int8, CPU) | Open model that runs on a hosted runner without a GPU. |
| On-screen text | `RapidOCR` (ONNX) on sampled frames | Open OCR, CPU friendly, good with stylised caption text. |
| Qualitative extraction | Small open instruct model via `llama-cpp-python` (GGUF, 4-bit), JSON-schema constrained output | No paid key; constrained output keeps `attributes` well formed. |
| Cafe matching | `rapidfuzz` name score plus borough and location hint; `pg_trgm` for candidate lookup | Cheap, explainable score that maps directly to `match_score`. |
| Database access | `supabase-py` with the key from an Actions secret (**APPROVED**) | One client, one credential, same API the front end uses. |
| Schema changes | SQL files in `supabase/migrations/`, applied with `apply_migration` | Required by `CLAUDE.md`. |
| Front end | Vite, React, TypeScript, static build | No server to run or pay for; one page with a map and filters. |
| Map | MapLibre GL JS with a keyless OpenStreetMap-based tile source | Open source and needs no paid map key. |
| Front end data | `supabase-js` with the publishable key and read-only RLS policies | Browser reads directly; no backend to build. |
| Hosting | GitHub Pages, deployed by an Actions workflow | Free and already inside the same platform. |
| Review queue | A route in the same front end, behind Supabase Auth, with an owner-only write policy | Reuses the app; RLS limits writes to the owner. |
| Python checks | `ruff check`, `mypy`, `pytest` (**APPROVED**) | Fast, standard, one tool per check. |
| Front end checks | `eslint`, `tsc --noEmit`, `vitest` | Standard for a Vite and TypeScript project. |

Approved layout: one `pyproject.toml` at the repo root, package `pipeline/`, tests
in `tests/`, SQL in `supabase/migrations/`. Still proposed: `web/` (front end)
and `.github/workflows/` (added by the CI task).

Unverified, for the planner to confirm: the models fit a hosted runner's memory
and time limits; TikTok downloads work from Actions; the tile source's terms.

## 7. Known gaps and fragile points

- No code, no tests, no CI, no migrations folder. Existing tables were created
  outside the repo, so there is no committed SQL for the current schema; the
  first data-model task should capture a baseline migration.
- RLS with zero policies blocks any browser client (section 3, Access).
- `cafe_mentions`: every row still needs review, `match_score` is never set,
  and 14 of 23 have no `cafe_id`. Matching has effectively not been built.
- `documents`: all 14 rows are processed photo-post captions. Nothing tests the
  speech or on-screen text path, and `source_type = 'video'` does not
  distinguish photo posts from videos.
- `cafes`: 42 rows lack coordinates and cannot be mapped; 5 lack a borough;
  `work_friendly` is never false, so it cannot yet be used as a filter that
  excludes. `category` is a name heuristic, not verified.
- Cafes found in videos may not be in the DOHMH seed; `camis` is nullable to
  allow this, but no rule for creating such rows exists yet.
- `attributes` has no fixed key vocabulary; profiles need one to aggregate.
- No triggers exist, so `updated_at` is not maintained. `pg_trgm` and `postgis`
  are not installed; enabling either is a migration.
- Only 10 creators have a TikTok handle; the other 10 are Instagram only and
  are out of reach until the Instagram access question is answered.
