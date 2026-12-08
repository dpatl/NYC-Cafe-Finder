# NYC Cafe Finder: data viewer

The front end of NYC Cafe Finder (factory project `nyc-cafe-web`). The first
build is a data viewer for the owner. It is **read-only** (it never writes to
the database) and **local only** (it runs on your machine; it is not deployed
and has no login).

Stack: Next.js (App Router), TypeScript (strict), Tailwind CSS, shadcn/ui.
Built and checked with Node 22 and npm 10.

## Run the viewer

One command, from the repository root:

```sh
npm --prefix web run viewer
```

It installs the dependencies and starts the app at http://localhost:3000.
No key or environment variable is needed.

## Checks

Set up once, from the repository root:

```sh
npm --prefix web ci
```

Then the three checks:

```sh
npm --prefix web run lint
npm --prefix web run typecheck
npm --prefix web test
```

- `lint`: ESLint with zero warnings allowed, then `prettier --check .`.
- `typecheck`: `tsc --noEmit`.
- `test`: Vitest with React Testing Library (jsdom), run once.

`npm --prefix web run build` makes a production build; it also needs no
environment variables. `npm --prefix web run format` applies Prettier.

## Settings

`.env.example` names every variable, with no values. To change one, copy the
file to `.env.local` (ignored by git) and fill it in there. Never commit a real
value.

| Variable              | Meaning                                                     |
| --------------------- | ----------------------------------------------------------- |
| `CAFE_DATA_SOURCE`    | `fixture` (the default) or `supabase`                       |
| `SUPABASE_URL`        | Project URL; only for the `supabase` source                 |
| `SUPABASE_SERVER_KEY` | Server-side key; only for the `supabase` source, never sent |
|                       | to the browser                                              |

`CAFE_DATA_SOURCE` is read by the data layer (`src/lib/data/`). `supabase` is not
built yet: `getDataset()` rejects with a message saying so. The two Supabase
variables are not read yet.

## How pages read data

`/cafes` is the first page that calls `getDataset()`. Two choices were made on
purpose, and later data pages should follow them:

- **Rendered on each request, not at build time.** The page sets
  `export const dynamic = "force-dynamic"`. The build never reads the data, so
  `npm run build` passes whatever `CAFE_DATA_SOURCE` holds, including a wrong
  value, and the dataset is not frozen into the build. The running server loads
  the dataset on the first request and keeps it until it stops; restart the
  viewer to pick up a new fixture or setting.
- **A data source problem is shown by the page itself.** The page catches
  `DataSourceError` and renders its message (`DataSourceProblem`), so the owner
  reads the real message under `next dev` and under `next build` + `next start`
  alike. A production server hides the message of any error that reaches
  `src/app/error.tsx`, so that page is only the fallback for unexpected
  failures, which the cafe page does not catch.

## The cafe list (`/cafes`)

Everything the list shows is decided by the URL, so any view can be linked or
bookmarked. Unknown parameters and values are ignored.

| Parameter       | Values                                                    |
| --------------- | --------------------------------------------------------- |
| `q`             | Text found in the name or address, ignoring case          |
| `borough`       | An exact borough, or `(none)` for cafes without one       |
| `category`      | An exact category, or `(none)` for cafes without one      |
| `work_friendly` | `yes` or `unset`                                          |
| `match_exclude` | `generic_name`, `not_a_cafe` or `none`                    |
| `evidence`      | `with` or `without` (at least one matched live mention)   |
| `sort`          | `mentions` (the default: most first, then name) or `name` |
| `page`          | 1-based, 50 cafes a page; a bad value shows a valid page  |

Each name links to `/cafes/<id>`. That detail page is a later task; until it is
built the link shows "not found".

## Layout

| Path                  | What                                                   |
| --------------------- | ------------------------------------------------------ |
| `src/app/layout.tsx`  | App shell: header, product name, nav                   |
| `src/app/*/page.tsx`  | One page per route: `/cafes`, `/conflicts`, `/explore` |
| `src/app/globals.css` | Design tokens (CSS variables) wired into Tailwind      |
| `src/app/error.tsx`   | Shown when a page fails, such as a data source problem |
| `src/lib/data/`       | Data layer: `getDataset()`, sources, derived rows      |
| `src/lib/cafes/`      | Cafe list query: URL parsing, filtering, paging        |
| `src/components/`     | `cafes/` (table, badges, filters, paging) and shared   |
|                       | pieces such as `DataSourceProblem`                     |
| `fixtures/`           | Committed snapshot the viewer reads by default         |
| `src/components/ui/`  | shadcn/ui primitives, restyled to use the tokens       |
| `DESIGN.md`           | What the tokens mean and the rules for using them      |
| `tests/`              | Vitest tests                                           |

Colours come from tokens only. A test fails on a hex literal, a literal
`rgb()`/`hsl()`/`oklch()` or a Tailwind palette class in `src/components` or
`src/app/**/*.tsx`.
