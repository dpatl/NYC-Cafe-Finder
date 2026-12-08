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
built yet: `getDataset()` rejects with a message saying so. No page calls
`getDataset()` yet; once pages read data (a later task), the error page will
show that message. The two Supabase variables are not read yet.

## Layout

| Path                  | What                                                   |
| --------------------- | ------------------------------------------------------ |
| `src/app/layout.tsx`  | App shell: header, product name, nav                   |
| `src/app/*/page.tsx`  | One page per route: `/cafes`, `/conflicts`, `/explore` |
| `src/app/globals.css` | Design tokens (CSS variables) wired into Tailwind      |
| `src/app/error.tsx`   | Shown when a page fails, such as a data source problem |
| `src/lib/data/`       | Data layer: `getDataset()`, sources, derived rows      |
| `fixtures/`           | Committed snapshot the viewer reads by default         |
| `src/components/ui/`  | shadcn/ui primitives, restyled to use the tokens       |
| `DESIGN.md`           | What the tokens mean and the rules for using them      |
| `tests/`              | Vitest tests                                           |

Colours come from tokens only. A test fails on a hex literal, a literal
`rgb()`/`hsl()`/`oklch()` or a Tailwind palette class in `src/components` or
`src/app/**/*.tsx`.
