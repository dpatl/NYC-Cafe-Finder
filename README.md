# NYC Cafe Finder

[![ci](https://github.com/dpatl/NYC-Cafe-Finder/actions/workflows/ci.yml/badge.svg)](https://github.com/dpatl/NYC-Cafe-Finder/actions/workflows/ci.yml)

Find NYC cafes by the criteria people care about (laptop friendly, wifi,
outlets, seating, noise, open late), built from creator videos, Reddit, blogs
and reviews. The data pipeline is a Python package in `pipeline/`; data lives in
Supabase. Schema changes are committed under `supabase/migrations/`.

## Install

Requires [uv](https://docs.astral.sh/uv/). uv installs Python 3.12 if needed.

```sh
uv sync
```

## Checks

```sh
uv run ruff check . && uv run ruff format --check .   # lint and format
uv run mypy                                           # type-check (strict)
uv run pytest                                         # tests
```

CI (`.github/workflows/ci.yml`) runs these same three checks on every pull request and on pushes to `main`.

## Running a step

Pipeline work is split into named steps that scheduled jobs run one at a time.

```sh
uv run python -m pipeline list               # registered steps, one per line
uv run python -m pipeline run healthcheck    # run one step
```

`run` needs `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` in the environment (in
GitHub Actions, from a secret; never commit the key). It prints one JSON line,
`{"step", "ok", "summary", "data", "duration_seconds"}`, and, when
`GITHUB_STEP_SUMMARY` is set, appends a short Markdown summary to that file. The
key is redacted from everything it prints or writes.

Exit codes: `0` step ok, `1` step failed or raised, `2` unknown step or bad
usage, `3` missing settings.

To add a step, create a module in `pipeline/steps/` with a function decorated
`@step("name")` that takes a `StepContext` and returns a `StepResult`, and import
the module in `pipeline/cli.py` so it is registered.

## How to audit a datapoint

Every cafe fact can be traced back to the request that fetched it (task 78):

```sh
uv run python -m pipeline trace --cafe 3769                 # every datapoint of a cafe
uv run python -m pipeline trace --cafe "Grumpy Cafe" --attr wifi
uv run python -m pipeline trace --cafe 3769 --attr wifi --json
```

`--cafe` takes an id or a name (case and surrounding spaces ignored; an ambiguous
name lists the candidate ids instead of guessing). For each datapoint it prints the
value, the verbatim quote, its locator (section, a Reddit comment permalink) and a
link, the account, published and collected dates, and the harvest request
(`harvest_requests`: provider, capability, request id, provider request id, query),
plus the mention id and its review status. When the locator carries a `request_key`,
the harvest fields come from the request that produced that section (a TikTok
caption from its feed fetch, the transcript from its video fetch). It needs the same
settings as `run`, only reads, and redacts the key. Exit codes: `0` ok, `1` unknown
or ambiguous cafe, `2` usage, `3` missing settings.

## Scheduled runs

`.github/workflows/pipeline.yml` runs one pipeline step in GitHub Actions:

- **When:** daily at 09:17 UTC (`17 9 * * *`), running the `healthcheck` step.
  Runs never overlap: a new run waits for the previous one to finish. GitHub
  keeps at most one pending run per concurrency group, so if another run is
  queued while one is already pending, the older pending run is dropped.
- **By hand:** Actions tab, `pipeline`, "Run workflow", and enter a step name
  (default `healthcheck`). From the command line:
  `gh workflow run pipeline.yml -f step=healthcheck`.
- **Secret:** it needs exactly one repository secret, `SUPABASE_SERVICE_KEY`
  (Settings, Secrets and variables, Actions). `SUPABASE_URL` is set in the
  workflow and is not a secret. Without the secret the job fails with exit
  code `3` (missing settings) and does nothing else.
- **Pauses:** in a public repository, GitHub disables scheduled workflows
  after 60 days without activity in the repository. Re-enable it from the Actions tab (`pipeline`,
  "Enable workflow").
