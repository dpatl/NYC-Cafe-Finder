// @vitest-environment node
//
// Task 104, acceptance criterion 7: importing `web/src/lib/data/index.ts` from
// anything that is not server code fails.
//
// Vitest loads modules the way a browser bundle would (without the
// `react-server` condition), so here the real `server-only` package throws on
// import. That is the failure the criterion asks for. `index.test.ts` mocks
// the package for itself; this file must not, and the Vitest config must not
// alias or mock `server-only` for every test.
//
// The second half reads the source files: no file marked "use client" may
// import the data entry point or the fixture reader, directly or through
// another module.
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readWeb, walkWeb, webPath } from "../../../tests/helpers/repo";

const SERVER_ONLY_FILES = [
  "src/lib/data/index.ts",
  "src/lib/data/fixture-source.ts",
];

const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(["'])([^"']+)\1/g;

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .trimStart();
}

function isClientFile(file: string): boolean {
  return /^(["'])use client\1/.test(stripComments(readWeb(file)));
}

function specifiers(file: string): string[] {
  return [...stripComments(readWeb(file)).matchAll(IMPORT)].map(
    (match) => match[2]!,
  );
}

/** The file under `web/` an import points at, or null for a package. */
function resolveImport(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/"))
    base = path.posix.join("src", specifier.slice(2));
  else if (specifier.startsWith(".")) {
    base = path.posix.join(path.posix.dirname(fromFile), specifier);
  } else return null;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ];
  for (const candidate of candidates) {
    const full = webPath(candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  return null;
}

/** Every file under `web/` reachable from a file through its imports. */
function reachable(start: string): Set<string> {
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of specifiers(file)) {
      const target = resolveImport(file, specifier);
      if (target !== null && !seen.has(target)) queue.push(target);
    }
  }
  return seen;
}

describe("criterion 7: the data entry point is server-only", () => {
  it("the installed server-only package throws when imported outside a server bundle", async () => {
    await expect(import("server-only")).rejects.toThrow(/Client Component/i);
  });

  it("importing src/lib/data/index.ts the way client code would fails", async () => {
    expect(existsSync(webPath("src/lib/data/index.ts"))).toBe(true);
    await expect(import("./index")).rejects.toThrow(/Client Component/i);
  });

  it('index.ts imports "server-only" before anything else', () => {
    const first = specifiers("src/lib/data/index.ts")[0];
    expect(first).toBe("server-only");
  });

  it("sweep: no client file under src/ reaches the data entry point or the fixture reader", () => {
    for (const file of SERVER_ONLY_FILES) {
      expect(existsSync(webPath(file)), `${file} should exist`).toBe(true);
    }
    const sources = walkWeb("src").filter(
      (file) => /\.(ts|tsx)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file),
    );
    const clientFiles = sources.filter(isClientFile);
    const offenders: string[] = [];
    for (const file of clientFiles) {
      const reached = reachable(file);
      for (const forbidden of SERVER_ONLY_FILES) {
        if (reached.has(forbidden)) offenders.push(`${file} -> ${forbidden}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the error page is a client file, so the sweep above covers it", () => {
    expect(isClientFile("src/app/error.tsx")).toBe(true);
  });

  it("the modules client code may use do not pull in server-only code", () => {
    // error.tsx may import these to recognise a DataSourceError; later client
    // components use the pure functions.
    for (const file of [
      "src/lib/data/source.ts",
      "src/lib/data/derive.ts",
      "src/lib/data/empty.ts",
    ]) {
      const reached = reachable(file);
      expect(reached.has("src/lib/data/index.ts"), file).toBe(false);
      expect(reached.has("src/lib/data/fixture-source.ts"), file).toBe(false);
      const packages = [...reached].flatMap((item) => specifiers(item));
      expect(packages, file).not.toContain("server-only");
      expect(
        packages.filter((name) => /^(node:)?(fs|path)(\/|$)/.test(name)),
        file,
      ).toEqual([]);
    }
  });
});
