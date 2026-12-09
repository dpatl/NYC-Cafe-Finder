// The no-write and no-secret guards (task 111), used by src/guards.test.ts.
//
// This file is tracked under web/, so the secret scan reads it too. Its secret
// patterns are therefore assembled at runtime, so no line here spells one.
import { existsSync, readFileSync } from "node:fs";
import { git, lines, walkWeb, webPath } from "./repo";

/** The guards' own test file, which holds samples on purpose. */
const GUARD_TEST = "src/guards.test.ts";

const WRITE_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  ...["insert", "update", "upsert", "delete", "rpc"].map((method) => ({
    name: `.${method}(`,
    pattern: new RegExp(`\\.${method}\\s*\\(`, "g"),
  })),
  {
    name: "service_role as a string value",
    pattern: /["'`]service_role["'`]/g,
  },
];

const SECRET_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  {
    name: "JWT-shaped token",
    pattern: new RegExp(`${["ey", "J"].join("")}[A-Za-z0-9+/_-]{20,}`, "g"),
  },
  {
    name: "Supabase secret key",
    pattern: new RegExp(["sb", "secret", ""].join("_"), "g"),
  },
  {
    name: "Supabase publishable key",
    pattern: new RegExp(["sb", "publishable", ""].join("_"), "g"),
  },
  {
    name: "Supabase project host",
    pattern: new RegExp(
      `[A-Za-z0-9-]+\\.${["supabase", "co"].join("\\.")}(?![A-Za-z0-9-])`,
      "g",
    ),
  },
];

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

function find(
  text: string,
  patterns: ReadonlyArray<{ name: string; pattern: RegExp }>,
): string[] {
  return patterns.flatMap(({ name, pattern }) =>
    [...text.matchAll(pattern)].map(
      (match) => `${name} at line ${lineOf(text, match.index)}`,
    ),
  );
}

/** The forbidden write patterns in `text`; [] means clean. */
export function findWrites(text: string): string[] {
  return find(text, WRITE_PATTERNS);
}

/** The secret shapes in `text`; [] means clean. */
export function findSecrets(text: string): string[] {
  return find(text, SECRET_PATTERNS);
}

function scan(files: string[], finder: (text: string) => string[]): string[] {
  return files
    .filter((file) => file !== GUARD_TEST && existsSync(webPath(file)))
    .flatMap((file) => {
      const found = finder(readFileSync(webPath(file), "utf8"));
      return found.length === 0 ? [] : [`${file}: ${found.join(", ")}`];
    });
}

/** One entry per file under web/src or web/scripts holding a write pattern. */
export function scanWrites(): string[] {
  return scan([...walkWeb("src"), ...walkWeb("scripts")], findWrites);
}

/** One entry per git-tracked file under web/ holding a secret shape. */
export function scanSecrets(): string[] {
  const tracked = lines(git("ls-files", "web")).map((file) =>
    file.replace(/^web\//, ""),
  );
  return scan(tracked, findSecrets);
}
