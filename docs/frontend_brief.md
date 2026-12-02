# Front end brief: data viewer (owner interview, 2026-12-02)

Status: owner decisions recorded; setup items below are NOT yet approved or done.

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
- Factory: same repo and same `factory_*` tables, with a separate project tag
  for the front end so two factory runs do not pick up each other's tasks.

## Setup needed before the front end factory runs

1. Factory supports only one project today: `factory/config.json` has one
   project name and one set of checks (Python), and `CLAUDE.md` says project is
   always `nyc-cafe-finder`. Add a front end project tag with its own lint,
   type-check and test commands. Change this in the Software-Factory repo and
   re-install.
2. Opportunity 8 "Front end" already exists (accepted, no tasks). Re-scope it to
   this viewer and move it to the new project tag instead of adding a duplicate.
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
- Go-ahead on setup items 1-3.
- Confirm the local key approach in item 4, or ask for a read-only database role.
