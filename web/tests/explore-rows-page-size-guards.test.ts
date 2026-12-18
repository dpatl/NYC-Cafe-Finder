// @vitest-environment node
//
// Task 208, acceptance criteria 4 and 5: EXPLORE_ROWS_PAGE_SIZE is read on
// the server only, documented in the README's /explore section as test-only,
// and added to nothing else (not .env.example).
//
// Readings chosen where the spec left room:
// - "No client file reads it" covers every file a "use client" file reaches
//   through its imports, as `src/lib/data/server-only.test.ts` does for the
//   data layer, not only the client file itself.
// - The variable is never exposed to the browser: no NEXT_PUBLIC_ twin and
//   no `env` entry in next.config.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { baseRef, git, readWeb, walkWeb, webPath } from "./helpers/repo";

const VARIABLE = "EXPLORE_ROWS_PAGE_SIZE";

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

function resolveImport(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = path.posix.join("src", specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.posix.join(path.posix.dirname(fromFile), specifier);
  } else return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ]) {
    if (existsSync(webPath(candidate)) && /\.tsx?$/.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

function reachable(start: string): Set<string> {
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of stripComments(readWeb(file)).matchAll(IMPORT)) {
      const target = resolveImport(file, match[2]!);
      if (target !== null && !seen.has(target)) queue.push(target);
    }
  }
  return seen;
}

/** Source files under src/, tests left out. */
function sources(): string[] {
  return walkWeb("src").filter(
    (file) => /\.(ts|tsx)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file),
  );
}

/** Whether code (comments stripped) reads the variable from process.env. */
function readsVariable(file: string): boolean {
  const code = stripComments(readWeb(file));
  return (
    code.includes(VARIABLE) &&
    /process\s*\.\s*env|process\s*\[|import\.meta\.env/.test(code)
  );
}

/** The README's "## Explore (`/explore`)" section, up to the next "## ". */
function exploreSection(): string {
  const readme = readWeb("README.md");
  const start = readme.indexOf("## Explore (`/explore`)");
  expect(start, "README has the /explore section").toBeGreaterThanOrEqual(0);
  const rest = readme.slice(start + 3);
  const end = rest.search(/^## /m);
  return end === -1 ? rest : rest.slice(0, end);
}

describe("criterion 4: no client file reads EXPLORE_ROWS_PAGE_SIZE", () => {
  it("the variable is read somewhere under src/, so the checks below are not empty", () => {
    const readers = sources().filter(readsVariable);
    expect(readers.length).toBeGreaterThan(0);
  });

  it('every file that reads it is server code: not marked "use client"', () => {
    const offenders = sources().filter(readsVariable).filter(isClientFile);
    expect(offenders).toEqual([]);
  });

  it('sweep: no "use client" file reaches, through its imports, a file that reads it or mentions process.env', () => {
    const clientFiles = sources().filter(isClientFile);
    expect(clientFiles.length).toBeGreaterThan(0);
    const offenders: string[] = [];
    for (const client of clientFiles) {
      for (const file of reachable(client)) {
        if (readsVariable(file)) offenders.push(`${client} -> ${file}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no "use client" file under src/ reads process.env at all', () => {
    const offenders = sources()
      .filter(isClientFile)
      .filter((file) =>
        /process\s*\.\s*env|process\s*\[/.test(stripComments(readWeb(file))),
      );
    expect(offenders).toEqual([]);
  });

  it("explore-url.ts (safe for client code) does not read process.env", () => {
    const code = stripComments(
      readWeb("src/components/explore/explore-url.ts"),
    );
    expect(code).not.toMatch(/process\s*\.\s*env|process\s*\[/);
  });

  it("the variable is never sent to the browser: no NEXT_PUBLIC_ twin, no next.config env entry", () => {
    const files = [
      ...walkWeb("src"),
      ...["next.config.ts", "next.config.mjs", "next.config.js"].filter(
        (name) => existsSync(webPath(name)),
      ),
    ].filter((file) => /\.(ts|tsx|js|mjs)$/.test(file));
    for (const file of files) {
      expect(readWeb(file), file).not.toContain(`NEXT_PUBLIC_${VARIABLE}`);
    }
    for (const name of [
      "next.config.ts",
      "next.config.mjs",
      "next.config.js",
    ]) {
      if (!existsSync(webPath(name))) continue;
      expect(readWeb(name), name).not.toContain(VARIABLE);
    }
  });
});

describe("criterion 5: the README documents EXPLORE_ROWS_PAGE_SIZE as test-only; .env.example is unchanged", () => {
  it("the /explore section of web/README.md names the variable", () => {
    expect(exploreSection()).toContain(VARIABLE);
  });

  it("the /explore section says it is for tests only and never for the viewer", () => {
    const section = exploreSection();
    const at = section.indexOf(VARIABLE);
    expect(at).toBeGreaterThanOrEqual(0);
    // The paragraph or table row holding the variable.
    const before = section.lastIndexOf("\n\n", at);
    const after = section.indexOf("\n\n", at);
    const text = section
      .slice(before === -1 ? 0 : before, after === -1 ? undefined : after)
      .replace(/\s+/g, " ")
      .toLowerCase();
    expect(text).toMatch(/\btests?\b/);
    expect(text).toMatch(/\bonly\b/);
    expect(text).toMatch(/\bnever\b/);
  });

  it("web/.env.example does not mention the variable", () => {
    expect(readWeb(".env.example")).not.toContain(VARIABLE);
  });

  it("web/.env.example is byte-for-byte what the base branch has", () => {
    const base = baseRef();
    if (base === null) return; // No git history to compare with.
    const original = git("show", `${base}:web/.env.example`);
    expect(original).not.toBeNull();
    expect(readWeb(".env.example")).toBe(original);
  });

  it("the variable is added to nothing else: not the smoke script, not package.json", () => {
    for (const file of ["scripts/smoke.mjs", "package.json"]) {
      expect(readWeb(file), file).not.toContain(VARIABLE);
    }
  });
});
