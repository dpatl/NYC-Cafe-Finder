# NYC Cafe Finder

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
