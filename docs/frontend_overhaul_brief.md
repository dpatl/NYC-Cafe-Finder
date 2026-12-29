# Front end overhaul brief (owner interview, 2026-12-28)

> The look and home page described here are replaced by [frontend_redesign_v2_brief.md](frontend_redesign_v2_brief.md) (2026-12-29): map first, Apple Maps clean. Everything else here still holds.

The owner wants a complete overhaul of `web/`. This replaces the "internal
viewer only" scope of [frontend_brief.md](frontend_brief.md); everything in that
brief not contradicted here still holds (stack, read path, fixture, factory
project `nyc-cafe-web` owning `web/`).

## Why

The owner's complaints about the current viewer, all four of them:

- It looks generic and does not feel like theirs.
- It is hard to find a cafe: too many steps to get to a good answer.
- It is too data-heavy: tables, counts and evidence get in the way of
  "where should I go?"
- Features are missing (below).

## Decisions

- **Audience: both, in one app.** A public cafe finder for people looking for a
  cafe to work from, plus an owner-only area for reviewing the data.
- **Hosting: build it as a public product, host later.** It still runs
  locally (`npm --prefix web run viewer`). Going online is a later, separate
  decision; when it comes, the owner area needs a login and the public side a
  read-only database role (pipeline opportunity 52).
- **Home: search first.** One search box ("quiet cafe with outlets in
  Williamsburg") with results below it.
- **Search: smart keywords, no AI.** Words such as quiet, outlets, wifi,
  laptop, a neighborhood or borough name, "open now" and "near me" become
  filters. Free, fast, predictable; the filters it picked are shown as chips
  the user can remove. No model calls and no paid key.
- **Which cafes: all of them, evidence first.** All cafes are searchable, but
  cafes with creator evidence (about 535 of 4,648) and work-friendly cafes
  (about 272) rank first and get rich cards. The rest get plain rows.
- **Devices: phone and desktop equally,** from the first slice.
- **Look: warm cafe vibe.** Cream, coffee browns, a serif headline, photography;
  cozy and editorial. This replaces "playful and bold".
- **References: the factory picks them.** It gathers 3-5 warm, editorial
  references (cafe guides, food magazines) and shows the owner a mood board
  before the design system is built on it.
- **Name: keep "NYC Cafe Finder".**
- **Public cafe page: verdict only.** Tags and ratings (work-friendly, wifi,
  outlets, noise, seating), address, website, a small map, hours and photo when
  known. No quotes, sources or conflicts on the public side.
- **New features:** open now and hours; near me (distance and walking time from
  the browser's location, never stored); a photo per cafe.
- **Owner area: redesign it too.** The list, evidence, conflicts, explore charts
  and map move under `/admin` and are redesigned in the new look, keeping what
  each page answers today.
- **Rollout: build in slices.** Ship working pages one at a time, starting
  with the design system and search, so the owner can react as they go.

## Data the overhaul depends on

Checked on 2026-12-28 against the live database:

| Field         | Cafes with it | Plan                                         |
| ------------- | ------------- | -------------------------------------------- |
| coordinates   | 4,606         | ready                                        |
| website       | 2,921         | ready                                        |
| opening hours | 0             | pipeline: OpenStreetMap `opening_hours` tag  |
| photo         | 0             | pipeline: the cafe website's own share image |

Hours and photos come from free sources only, through the pipeline project
(`nyc-cafe-finder`). Some cafes will stay without them; the front end must look
right without either (no broken image, no "hours unknown" shouting).

## Slices (opportunities on `nyc-cafe-web`, in order)

1. Warm design system: mood board, `web/DESIGN.md`, tokens, responsive shell.
2. Search-first home with smart keywords and ranked result cards.
3. Public cafe page, verdict only.
4. Near me and open now.
5. Owner area redesign under `/admin`.

The map polish opportunities written for the old viewer (63, 65, 66, 67, 71,
73) are set aside as superseded; slice 5 decides what the owner map keeps.
