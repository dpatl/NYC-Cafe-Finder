# NYC Cafe Finder

The best tool for finding NYC cafes by the criteria people care about, built from
creator videos, Reddit, blogs and reviews. Data lives in Supabase project
`uxyvxepuscjnqdboptzg` ("Project 1"): `cafes`, `content_creators`, `documents`,
`cafe_mentions`.

This repo is built by the **AI Factory** (https://github.com/dpatl/Software-Factory).
Its agents and commands are installed in `.claude/`; settings are in
`factory/config.json` (pipeline) and `factory/nyc-cafe-web/config.json` (front
end). Do not edit the files in `.claude/agents` or
`.claude/commands` here: change them in the factory repo and re-run its
`install.sh`.

## Rules for every agent in this repo

- Factory state lives in Supabase tables `factory_opportunities`, `factory_tasks`,
  `factory_task_deps`, `factory_runs`. Read and write it with the Supabase MCP
  `execute_sql` tool. Never keep task status only in files or in your head.
- Every stage logs one row to `factory_runs` when it starts and updates it when it
  ends (`passed`, `failed` or `blocked`) with a one or two sentence summary. The
  dashboard is built on this log, so an unlogged step is invisible.
- This repo holds two factory projects, and every command and agent works on
  exactly one of them (rules in `factory/PROJECTS.md`):
  - `nyc-cafe-finder`: the data pipeline. Settings in `factory/config.json`.
  - `nyc-cafe-web`: the front end, in `web/`. Settings in
    `factory/nyc-cafe-web/config.json`.
- Schema changes go through `apply_migration`, never ad hoc `execute_sql` DDL, and
  a copy of the SQL is committed under `supabase/migrations/`.
- Never delete rows from `cafes`, `content_creators`, `documents` or
  `cafe_mentions` unless the task's acceptance criteria say so.
- No secrets in the repo. If a task needs a credential, mark it `blocked` with the
  reason; do not work around it.
- No paid API keys. The owner does not want to set any up. Prefer open models that
  run inside GitHub Actions.
- Downloaded videos are temporary: extract text, then delete the file. Never commit
  or store video files.
- One task = one branch (`factory/task-<id>-<slug>`) = one pull request.
- If you are stuck after two honest attempts, stop and mark the task `blocked` with
  a specific question for the owner. Do not guess on anything irreversible.

## Open decisions

- Approved pipeline stack (2026-11-28): Python 3.12 with `uv`, `ruff`, strict `mypy`, `pytest`, GitHub Actions cron, `supabase-py` with one secret; package in `pipeline/`, tests in `tests/`. Other stack choices stay open.
- YouTube search stopped (2026-12-30): the owner said "Stop YouTube search". YouTube's `robots.txt` disallows `/results`, so `pipeline.creators.youtube` makes no request; do not search YouTube's site by any other route either. Rows it already added stay.
