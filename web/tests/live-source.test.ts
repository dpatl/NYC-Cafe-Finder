// @vitest-environment node
//
// Task 112, acceptance criteria 6 and 8, and the README item of its spec:
// the live source stays read-only, keeps the Supabase package in one module,
// and adds no secret to the repo.
//
// Surface assumed (spec): `web/src/lib/data/readonly-client.ts` is the only
// module that imports `@supabase/supabase-js`, and the only function it
// exports is `selectAll(table, columns, filters)` (task 170 allows other
// read-only exports). `supabase-source.ts` and
// `readonly-client.ts` are server code: no "use client" file reaches them.
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { findSecrets, findWrites, scanWrites } from "./helpers/guards";
import { baseRef, git, lines, readWeb, walkWeb, webPath } from "./helpers/repo";

vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    throw new Error("no client in this test");
  },
}));

const PACKAGE = "@supabase/supabase-js";
const READONLY_CLIENT = "src/lib/data/readonly-client.ts";
const LIVE_SOURCE = "src/lib/data/supabase-source.ts";
const base = baseRef();

const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(["'])([^"']+)\1/g;

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .trimStart();
}

function specifiers(file: string): string[] {
  return [...stripComments(readWeb(file)).matchAll(IMPORT)].map(
    (match) => match[2]!,
  );
}

function isClientFile(file: string): boolean {
  return /^(["'])use client\1/.test(stripComments(readWeb(file)));
}

function resolveImport(fromFile: string, specifier: string): string | null {
  let target: string;
  if (specifier.startsWith("@/"))
    target = path.posix.join("src", specifier.slice(2));
  else if (specifier.startsWith("."))
    target = path.posix.join(path.posix.dirname(fromFile), specifier);
  else return null;
  for (const candidate of [
    target,
    `${target}.ts`,
    `${target}.tsx`,
    `${target}/index.ts`,
    `${target}/index.tsx`,
  ]) {
    const full = webPath(candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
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
    for (const specifier of specifiers(file)) {
      const found = resolveImport(file, specifier);
      if (found !== null && !seen.has(found)) queue.push(found);
    }
  }
  return seen;
}

const codeFiles = (): string[] =>
  walkWeb("src").filter((file) => /\.(ts|tsx|mts|cts|js|jsx|mjs)$/.test(file));

describe("criterion 6: @supabase/supabase-js only in readonly-client.ts, which cannot write", () => {
  it("readonly-client.ts and supabase-source.ts exist", () => {
    expect(existsSync(webPath(READONLY_CLIENT))).toBe(true);
    expect(existsSync(webPath(LIVE_SOURCE))).toBe(true);
  });

  it("grep: the only file under web/src that imports @supabase/supabase-js is readonly-client.ts", () => {
    const importers = codeFiles().filter((file) =>
      specifiers(file).some(
        (s) => s === PACKAGE || s.startsWith(`${PACKAGE}/`),
      ),
    );
    expect(importers).toEqual([READONLY_CLIENT]);
  });

  it("no other file under web/src or web/scripts imports any @supabase package", () => {
    const files = [...codeFiles(), ...walkWeb("scripts")].filter(
      (file) => file !== READONLY_CLIENT,
    );
    const offenders = files.filter((file) =>
      specifiers(file).some((s) => s.startsWith("@supabase/")),
    );
    expect(offenders).toEqual([]);
  });

  it("the package is a declared dependency (not pulled in by accident)", () => {
    const pkg = JSON.parse(readWeb("package.json")) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.[PACKAGE]).toBeTypeOf("string");
  });

  it("grep: readonly-client.ts holds no .insert( .update( .upsert( .delete( .rpc( and no hard-coded service role", () => {
    expect(findWrites(readWeb(READONLY_CLIENT))).toEqual([]);
  });

  it("grep: nothing under web/src or web/scripts holds a write call (the task 111 guard still passes)", () => {
    expect(scanWrites()).toEqual([]);
  });

  // Amended by task 170: its spec extends readonly-client.ts "so it can build
  // a client from a given URL and key", so another read-only export is
  // allowed. selectAll must stay, and no export may be named like a write.
  it("readonly-client.ts exports selectAll, and no function named like a write", async () => {
    // Imported by path so the type-check (and the smoke build) does not need
    // the file before the implementer writes it.
    const mod = (await import(
      /* @vite-ignore */ webPath(READONLY_CLIENT)
    )) as Record<string, unknown>;
    const functions = Object.entries(mod)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name);
    expect(functions).toContain("selectAll");
    expect(
      functions.filter((name) =>
        /insert|update|upsert|delete|remove|rpc|write|save|create/i.test(name),
      ),
    ).toEqual([]);
  });

  it("sweep: no client file under web/src reaches readonly-client.ts or supabase-source.ts", () => {
    const sources = codeFiles().filter(
      (file) => /\.(ts|tsx)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file),
    );
    const offenders: string[] = [];
    for (const file of sources.filter(isClientFile)) {
      const reached = reachable(file);
      for (const forbidden of [READONLY_CLIENT, LIVE_SOURCE]) {
        if (reached.has(forbidden)) offenders.push(`${file} -> ${forbidden}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the live source is wired in: index.ts reaches supabase-source.ts and readonly-client.ts", () => {
    const reached = reachable("src/lib/data/index.ts");
    expect(reached.has(LIVE_SOURCE)).toBe(true);
    expect(reached.has(READONLY_CLIENT)).toBe(true);
  });
});

describe("criterion 8: no key, JWT-shaped string or project URL in the diff", () => {
  it.skipIf(base === null)(
    "sweep: every file this branch adds or changes under web/ is free of secret shapes",
    () => {
      const changed = new Set([
        ...lines(
          git(
            "diff",
            "--name-only",
            "--diff-filter=d",
            `${base}...HEAD`,
            "--",
            "web",
          ),
        ),
        ...lines(
          git("diff", "--name-only", "--diff-filter=d", "HEAD", "--", "web"),
        ),
        ...lines(git("ls-files", "--others", "--exclude-standard", "web")),
      ]);
      const offenders = [...changed]
        .map((file) => file.replace(/^web\//, ""))
        .filter(
          (file) => file !== "src/guards.test.ts" && existsSync(webPath(file)),
        )
        .flatMap((file) => {
          const found = findSecrets(readWeb(file));
          return found.length === 0 ? [] : [`${file}: ${found.join(", ")}`];
        });
      expect(offenders).toEqual([]);
    },
  );

  it(".env.example keeps every value empty", () => {
    const filled = readWeb(".env.example")
      .split(/\r?\n/)
      .map((line) => /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=(.*)$/.exec(line))
      .filter((hit): hit is RegExpExecArray => hit !== null)
      .filter((hit) => !["", '""', "''"].includes((hit[2] ?? "").trim()))
      .map((hit) => hit[1]);
    expect(filled).toEqual([]);
  });

  it(".env.example still names the three variables", () => {
    const text = readWeb(".env.example");
    for (const name of [
      "CAFE_DATA_SOURCE",
      "SUPABASE_URL",
      "SUPABASE_SERVER_KEY",
    ]) {
      expect(text).toMatch(new RegExp(`^${name}=`, "m"));
    }
  });

  it.skipIf(base === null)(
    "web/.env.local is ignored by git and not tracked",
    () => {
      expect(lines(git("ls-files", "web/.env.local"))).toEqual([]);
      expect(
        lines(git("check-ignore", "--no-index", "web/.env.local")),
      ).toEqual(["web/.env.local"]);
    },
  );
});

describe("spec: README Live mode section", () => {
  function liveSection(): string {
    const text = readWeb("README.md");
    const start = text.search(/^#{1,6}\s+.*live mode.*$/im);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = text.slice(start);
    const firstLineEnd = rest.indexOf("\n");
    const body = firstLineEnd < 0 ? "" : rest.slice(firstLineEnd + 1);
    const next = body.search(/^#{1,6}\s+/m);
    return next < 0 ? rest : rest.slice(0, firstLineEnd + 1 + next);
  }

  it("no longer says live mode is not built", () => {
    expect(liveSection()).not.toMatch(/not built/i);
  });

  it("says to copy .env.example to .env.local and fill SUPABASE_URL and SUPABASE_SERVER_KEY", () => {
    const section = liveSection();
    expect(section).toContain(".env.example");
    expect(section).toContain(".env.local");
    expect(section).toContain("SUPABASE_URL");
    expect(section).toContain("SUPABASE_SERVER_KEY");
  });

  it("says to set CAFE_DATA_SOURCE=supabase and run the same one command", () => {
    const section = liveSection();
    expect(section).toContain("CAFE_DATA_SOURCE=supabase");
    expect(section).toMatch(/(?<![\w-])npm --prefix web run viewer(?![\w:-])/);
  });

  it("holds no value for either variable", () => {
    const section = liveSection();
    expect(findSecrets(section)).toEqual([]);
    expect(section).not.toMatch(
      /SUPABASE_(URL|SERVER_KEY)=(https?:|[A-Za-z0-9_.-]{20,})/,
    );
  });
});
