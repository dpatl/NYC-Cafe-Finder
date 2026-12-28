# Front end brief: data viewer (owner interview, 2026-12-02)

> Superseded in part by [frontend_overhaul_brief.md](frontend_overhaul_brief.md) (2026-12-28): the app becomes a public finder plus an owner area, with a warm cafe look.

Status (2026-12-08): owner decisions recorded. The front end is factory project
`nyc-cafe-web`; this brief is opportunity 24 there. The setup items marked open
below are not yet decided.

## Decisions

- First version is a read-only viewer of the data for the owner. No edits to data yet.
- Desktop web first, list first. Runs locally only, no login.
- It must show:
  - what each cafe is marked as and why, with the evidence quotes behind it;
  - flagged conflicts;
  - breakdowns the owner builds with filters and group-by charts, clicking
    through to the rows behind each bar.
- Conflicts to flag:
  - attribute disagreement between mentions (wifi vs no wifi, quiet vs loud);
  - identity doubt (low match score, several close candidates, sources disagree);
  - older evidence contradicted by newer evidence, showing which is newer.
- Stack: Next.js, TypeScript, Tailwind, shadcn/ui, in `web/` in this repo.
- Look: playful and bold, steered by reference sites the owner will supply.
- Factory: same repo and same `factory_*` tables, as the separate project
  `nyc-cafe-web`, which owns `web/`.

## Setup

Done:

1. The factory supports several projects per repo. `nyc-cafe-web` is installed
   with settings in `factory/nyc-cafe-web/config.json` and `paths: ["web/"]`.
2. Opportunities on `nyc-cafe-web`: 24 is this read-only viewer (first); 8 is
   the public map (later, scope unchanged).

Open, to settle in planning:

3. Data contract: the viewer reads only from a few database views (cafe summary,
   evidence, conflicts), so pipeline table changes do not break the UI.
4. Read path: row-level security is on for every table, so a local app still
   needs a key. Proposed: a server-side key in gitignored `web/.env.local`.
5. Fixture snapshot: a small committed sample of real rows so cloud agents can
   render and check the UI without the owner's key.
6. Taste file: `web/DESIGN.md` plus design tokens (colours, type, spacing,
   component rules) that the implementer and ux-validator both follow.

## Still needed from the owner

- 3-5 reference links or screenshots with one line each on what they like, and
  1-2 they dislike.
- The first five questions the viewer must answer (these become acceptance
  criteria).
- A decision on setup item 3 (views are outside `web/`, so they are work for
  `nyc-cafe-finder`).
- Confirm the local key approach in item 4, or ask for a read-only database role.
