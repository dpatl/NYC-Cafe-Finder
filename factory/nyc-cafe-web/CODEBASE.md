# CODEBASE: nyc-cafe-web

Starting brief, written 2026-12-08. `web/` does not exist yet, so there is no
application code to map. Rules live in `CLAUDE.md` and `factory/PROJECTS.md`;
owner decisions are in `docs/frontend_brief.md`. Row counts below were queried
on 2026-12-08 and move whenever the pipeline runs; re-query before relying on one.

## 1. Product

NYC Cafe Finder helps people find NYC cafes by the criteria they care about
(laptop friendly, wifi, outlets, seating, noise, open late), built from creator
videos, Reddit, blogs and reviews. This project is its front end.

- First build (opportunity 24, accepted, rank 1): a read-only **data viewer for
  the owner**. Desktop web, list first, local only, no login, no writes.
- Later (opportunity 8): the public map. It reuses the scaffold built here.

Opportunity 24's done criteria, in short:

1. Cafe list shows what each cafe is marked as (`category`, `work_friendly`,
   `match_exclude`); opening one shows the evidence quotes and source links.
2. Conflicts are flagged and filterable, three kinds: mentions disagreeing on an
   attribute; identity doubt (low match score, close candidates, sources
   disagreeing); older evidence contradicted by newer, showing which is newer.
3. Filter and group by borough, category, source, sentiment, attribute and match
   status; chart of counts; click a bar to see the rows behind it.
4. Runs locally with one documented command, no database writes, no secrets in repo.
5. Renders against a committed fixture snapshot, so checks and the UX check run
   without the owner's key.

Caps on opportunity 24: 20 tasks, 60 USD.

## 2. Scope of this project

- Owns `web/` and `factory/nyc-cafe-web/` only (`paths: ["web/"]`).
- Everything else belongs to `nyc-cafe-finder`: `pipeline/`, `tests/`,
  `supabase/migrations/`, `.github/workflows/`, root `.gitignore`, `docs/`.
  A needed change there (a database view, a CI job for `web/`, a read-only
  role) is a `proposed` opportunity on `nyc-cafe-finder` or a blocker, never a
  quiet edit.
- `checks` in `factory/nyc-cafe-web/config.json` are all null. The first task
  must create the lint, type-check and test commands and fill them in.

## 3. Stack

Owner's stated choice (`docs/frontend_brief.md`, 2026-12-02):

| Choice | Note |
| --- | --- |
| Next.js | App in `web/` in this repo |
| TypeScript | |
| Tailwind | |
| shadcn/ui | |

Everything below is **proposed, not yet approved**:

| Proposal | One-line reason |
| --- | --- |
| Next.js App Router, server components for data reads | Keeps the database key on the server; nothing secret reaches the browser |
| `npm` with a committed `web/package-lock.json` | Already on the machine (Node 22, npm 10); no extra tool to install |
| TypeScript `strict`, check with `tsc --noEmit` | Matches the pipeline's strict typing; catches shape drift from the database |
| ESLint (`eslint-config-next`) plus Prettier | The Next.js default; least setup |
| Vitest with React Testing Library for unit and component tests | Fast, offline, no browser needed in cloud sessions |
| Playwright for a few end-to-end checks against the fixture | Lets the UX check and click-through criteria be tested for real |
| `@supabase/supabase-js`, server side only | Official client; free; reads go through PostgREST |
| Data layer behind one interface with two sources, `fixture` and `supabase`, chosen by an env var | Cloud agents and checks use the fixture; the owner uses live data |
| Fixture as JSON under `web/fixtures/`, built by a script in `web/scripts/` | Criterion 5; a script makes the snapshot reproducible |
| Recharts for the group-by charts | Free, React-native, bar click handlers are simple |
| Conflict rules as pure TypeScript functions in `web/` | Testable without a database; avoids waiting on views from `nyc-cafe-finder` |
| `web/DESIGN.md` plus Tailwind theme tokens, placeholders at first | Brief item 6; the owner's reference sites are not supplied yet |

Constraints: no paid API keys, no secrets in the repo; the viewer needs no scheduled work.

## 4. What already exists outside `web/`

Supabase project `uxyvxepuscjnqdboptzg`, schema `public`.

**Access.** Every table has row-level security on with **no policies**, and both
views are `security_invoker = true`, as is the function `trace_cafe`. So a
publishable (anon) key reads **zero rows** from tables and views alike, with no
error. Only a service-role key, or a new read-only role or policy (work for
`nyc-cafe-finder`), returns data. The brief proposes a server-side key in
`web/.env.local`; the owner has not confirmed it. Root `.gitignore` already
ignores `.env` and `.env.*`.

### Tables

| Table | Rows | Columns |
| --- | --- | --- |
| `cafes` | 4,648 | `id`, `camis`, `name`, `chain`, `location_count`, `category`, `is_airport`, `work_friendly`, `address`, `borough`, `zipcode`, `phone`, `latitude`, `longitude`, `neighborhood_code`, `last_inspection_date`, `not_yet_inspected`, `source`, `website`, `opening_hours`, `match_exclude`, `match_exclude_reason`, `created_at`, `updated_at` |
| `content_creators` | 20 | `id`, `name`, `niche`, `description`, `tiktok_handle`, `instagram_handle`, `youtube_handle`, `created_at`, `updated_at` |
| `documents` | 168 | `id`, `source_type`, `source_name`, `url`, `creator_id`, `title`, `body`, `published_at`, `collected_at`, `processed_at`, `raw_meta` (jsonb), `media_kind`, `content_hash`, `harvest_request_id`, `account_handle`, `account_url` |
| `cafe_mentions` | 605 (541 live) | `id`, `document_id`, `cafe_id`, `raw_name`, `location_hint`, `attributes` (jsonb), `sentiment`, `evidence`, `match_score`, `needs_review`, `match_reasons` (jsonb), `match_candidates` (jsonb), `extractor_version`, `mention_key`, `superseded_at`, `superseded_by`, `created_at`, `updated_at` |
| `cafe_match_reviews` | 4,868 (all `pending`) | `id`, `source`, `source_id`, `candidate_cafe_id`, `score`, `reasons` (jsonb), `status`, `created_at`, `resolved_at` |
| `cafe_sources` | 10,316 | `id`, `cafe_id`, `source`, `source_id`, `name`, `confidence`, `raw` (jsonb), `fetched_at`, `updated_at` |
| `cafe_field_sources` | 30,508 | `id`, `cafe_id`, `field`, `value`, `source`, `source_record_id`, `fetched_at`, `harvest_request_id`, `notes`, `created_at` |
| `harvest_requests` | 114 | `id`, `provider`, `capability`, `query_or_params` (jsonb), `external_request_id`, `fetched_at`, `credits`, `factory_task_id`, `factory_run_id`, `notes`, `request_key`, `created_at` |
| `_cafes_raw` | 1 | `payload` (jsonb), `fetched_at`. Import staging; not for the viewer |

### Views and function

| Name | Rows | Columns |
| --- | --- | --- |
| `attribute_evidence` | 969 | `cafe_id`, `cafe_name`, `attribute`, `value` (jsonb), `quote`, `locator` (jsonb), `document_url`, `source_type`, `platform`, `account_handle`, `account_url`, `creator_name`, `published_at`, `collected_at`, `mention_id`, `match_rule`, `needs_review`, `document_id`, `harvest_request_id`, `harvest_provider`, `harvest_capability`, `harvest_query`, `external_request_id`, `harvest_fetched_at`, `harvest_credits`, `harvest_factory_task_id`, `harvest_factory_run_id`, `harvest_notes`, `harvest_source` |
| `cafe_field_provenance` | 30,508 | `cafe_id`, `cafe_name`, `field`, `value`, `source`, `source_record_id`, `fetched_at`, `notes`, `is_current`, `harvest_request_id`, `harvest_provider`, `harvest_capability`, `harvest_query`, `external_request_id`, `harvest_fetched_at`, `harvest_factory_task_id`, `harvest_factory_run_id` |
| `trace_cafe(p_cafe_id, p_attribute default null)` | | Returns `attribute_evidence` rows for one cafe, optionally one attribute |

`attribute_evidence` is one row per live mention per attribute key: it unpacks
`cafe_mentions.attributes` and joins the document, creator and harvest request.
It already excludes superseded mentions. `cafe_field_provenance` is one row per
`cafe_field_sources` row, saying which source supplied each cafe field.

Definitions: `supabase/migrations/20261203021503_*.sql` and `20261203050140_*.sql`.

## 5. Data shapes the viewer must handle

- **Live mentions.** Always filter `cafe_mentions.superseded_at is null` (64 of
  605 rows are superseded re-extractions).
- **Unmatched mentions.** 275 of 541 live mentions have no `cafe_id`, and 440 of
  969 `attribute_evidence` rows have null `cafe_id` and `cafe_name`. Only 184
  cafes have at least one matched mention; the other 4,464 have no evidence.
- **`attributes` jsonb.** An object keyed by attribute name; each value is
  `{"value": ..., "evidence": "<quote>", "locator": {"found", "section", "request_key"}}`.
  `value` is a string, boolean, number or array depending on the attribute
  (`"yes"`, `true`, `"24:00"`, a list). Never assume one type.
- **Attribute keys seen (19).** `laptop_friendly` 176, `wifi` 128, `seating` 88,
  `outlets` 76, `what_to_order` 69, `open_late` 60, `vibe` 59, `closes` 53,
  `food` 50, `seating_types` 50, `opens` 42, `noise` 29, `best_times` 25,
  `crowding` 23, `bathroom` 20, `laptop_policy` 15, `wifi_password_required` 4,
  `price` 1, `time_limit_minutes` 1. Treat the list as open.
- **`match_score` is 0 to 100, not 0 to 1.** Among live mentions 134 are exactly
  0 and 174 are under 80. `cafe_match_reviews.score` is also 0 to 100. (The
  evaluator's note "134 score under 0.8" counts the zeros.)
- **`match_reasons` jsonb.** Has `rule` plus details (`name_score`, `distance_m`,
  `hint`, `chain`). Rules seen: `address_match`, `street_match`,
  `name_in_neighborhood`, and review rules `review_ambiguous`, `review_chain`,
  `review_no_hint`, `review_no_candidates`, `review_borough_only`,
  `review_generic_name`, `review_descriptive_name`, `review_document`,
  `review_other_branch`, `review_address_conflict`, `review_street_conflict`.
- **`match_candidates` jsonb.** Array of `{cafe_id, name, name_score, distance_m}`;
  155 live mentions have more than one.
- **`cafe_match_reviews`.** Pairs a place-source record (`source`, `source_id`)
  with a `candidate_cafe_id`; it is about cafe identity across `dohmh` and
  `overture`, not about mentions. `reasons` has `rule`, `name_score`,
  `distance_m`, `best_cafe_id` and equality flags.
- **Cafe marks are sparse.** `category`: null 2,439, coffee 1,947, bubble_tea
  124, tea 73, bakery 25, bagel_donut 22, matcha 13, juice 5. `work_friendly`:
  true 272, null 4,376, never false. `match_exclude`: null 4,500,
  generic_name 77, not_a_cafe 71.
- **Group-by values.** Borough: Manhattan 2,117, Brooklyn 1,282, Queens 863,
  Bronx 255, Staten Island 126, null 5. Document `source_type`: video 125,
  reddit 30, blog 10, review 3. Live mention sentiment: positive 468,
  neutral 49, mixed 22, negative 2. `published_at` runs 2016-07-09 to 2026-11-28.

## 6. Conflicts: where the data is

Per the evaluator, compute all three kinds inside `web/` from existing tables and views.

| Kind | Source | Volume today |
| --- | --- | --- |
| Attribute disagreement | `attribute_evidence` grouped by `cafe_id`, `attribute`, with differing `value` | 11 cafe-attribute pairs on 8 cafes |
| Identity doubt | `cafe_mentions.needs_review`, `match_score`, `match_candidates`; `cafe_match_reviews` for source disagreement | 415 live mentions need review; 155 have several candidates; 4,868 pending reviews |
| Older contradicted by newer | Same pairs as the first kind, ordered by `published_at` | 10 of the 11 pairs span different months |

The fixture **must include those 8 cafes** or criterion 2 cannot be shown.
Free-text attributes (`vibe`, `what_to_order`, `best_times`) can differ between
mentions without being a contradiction; the disagreement rule needs a list of
comparable attributes.

## 7. Entry points, commands, conventions

None yet. The first tasks create them, and the next refresh records them here:
install, run, lint, type-check and test commands (then `checks` in config);
`web/README.md` with the one local run command (criterion 4); `web/.env.example`
naming the variables with no values. Naming, error handling and test style have
no code to be derived from yet.

## 8. Known gaps and risks

- **No key for cloud agents.** Agents cannot read live data from `web/` code;
  the Supabase MCP tools are the only way to build the fixture. Build and check
  against the fixture.
- **Fixture holds real rows.** Quotes, account handles and URLs are public
  content, but keep the snapshot small and leave out `documents.body`,
  `raw_meta` and `cafe_sources.raw`.
- **Silent empty reads.** With row-level security and no policies, a wrong key
  shows an empty app rather than an error. The data layer should detect zero
  cafes and say why.
- **No CI for `web/`.** `.github/workflows/ci.yml` runs only the Python checks
  and belongs to `nyc-cafe-finder`. Until a job is added there, the `web/`
  checks run only inside factory runs.
- **Large lists.** 4,648 cafes and 30,508 provenance rows need paging or
  server-side filtering; PostgREST returns 1,000 rows per request by default.
- **Schema drift.** The viewer would read pipeline tables directly; a pipeline
  migration can break it. Data-contract views (brief item 3) are undecided.
- **Open owner decisions** (from the brief): 3 to 5 liked reference sites and 1
  to 2 disliked; the first five questions the viewer must answer; confirm the
  `.env.local` key or ask for a read-only role; whether to add data-contract
  views on `nyc-cafe-finder`.
