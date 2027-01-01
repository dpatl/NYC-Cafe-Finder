// Task 461: which files of `src/app` Next takes for an address. Test-only.
//
// A folder in round brackets (a route group) is not in the address, so a page
// can move into one, and under a layout of its own, without its address
// changing. The tests ask here instead of naming the folder, which is free.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { webPath, webRoot } from "./repo";

export interface Route {
  /** The page's file, absolute. */
  page: string;
  /** The layouts around it, outermost first, without the root layout. */
  layouts: string[];
  /** The nearest `not-found.tsx` at or above the page. */
  notFound: string;
  params: Record<string, string>;
}

const foldersIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

/** The folders from `folder` down to the one with the page. */
function chainTo(
  folder: string,
  segments: readonly string[],
): string[] | undefined {
  if (segments.length === 0 && existsSync(path.join(folder, "page.tsx"))) {
    return [folder];
  }
  const [first, ...rest] = segments;
  const below = foldersIn(folder);
  const tries: [string, readonly string[]][] = [
    ...below
      .filter((name) => name === first)
      .map((name): [string, readonly string[]] => [name, rest]),
    ...below
      .filter((name) => /^\([^.)]+\)$/.test(name))
      .map((name): [string, readonly string[]] => [name, segments]),
    ...below
      .filter((name) => first !== undefined && /^\[\w+\]$/.test(name))
      .map((name): [string, readonly string[]] => [name, rest]),
  ];
  for (const [name, left] of tries) {
    const found = chainTo(path.join(folder, name), left);
    if (found !== undefined) return [folder, ...found];
  }
  return undefined;
}

/** The files for a path such as "/" or "/cafes/739". */
export function routeAt(pathname: string): Route {
  const app = webPath("src", "app");
  const segments = pathname.split("/").filter(Boolean);
  const chain = chainTo(app, segments);
  if (chain === undefined) throw new Error(`No page for ${pathname}`);
  const shown = chain
    .map((folder) => path.basename(folder))
    .slice(1)
    .filter((name) => !name.startsWith("("));
  const params: Record<string, string> = {};
  shown.forEach((name, i) => {
    const key = /^\[(\w+)\]$/.exec(name)?.[1];
    if (key !== undefined) params[key] = segments[i]!;
  });
  const has = (name: string) =>
    chain
      .map((folder) => path.join(folder, name))
      .filter((file) => existsSync(file));
  return {
    page: path.join(chain.at(-1)!, "page.tsx"),
    layouts: has("layout.tsx").filter((file) => path.dirname(file) !== app),
    notFound: has("not-found.tsx").at(-1)!,
    params,
  };
}

/** The page's file as `walkWeb` names it: "src/app/page.tsx". */
export const pageFile = (pathname: string): string =>
  path
    .relative(webRoot, routeAt(pathname).page)
    .split(path.sep)
    .join(path.posix.sep);
