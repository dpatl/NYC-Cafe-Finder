import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Absolute path of `web/`. */
export const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

/** Absolute path of the repository root. */
export const repoRoot = path.resolve(webRoot, "..");

export function webPath(...parts: string[]): string {
  return path.join(webRoot, ...parts);
}

/** Reads a file under `web/`, failing with a clear message if it is missing. */
export function readWeb(...parts: string[]): string {
  const file = webPath(...parts);
  if (!existsSync(file)) {
    throw new Error(`Expected web/${parts.join("/")} to exist`);
  }
  return readFileSync(file, "utf8");
}

/** Runs git in the repository root; returns null if git fails. */
export function git(...args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

/** Exit status of a git command (0, 1, ...), or null if git is unavailable. */
export function gitStatus(...args: string[]): number | null {
  try {
    execFileSync("git", args, { cwd: repoRoot, stdio: "ignore" });
    return 0;
  } catch (error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === "number" ? status : null;
  }
}

/**
 * The ref to compare against: `origin/main`, else `main`, else null. The local
 * `main` can be stale or hold unpushed commits, so it comes second.
 */
export function baseRef(): string | null {
  for (const ref of ["origin/main", "main"]) {
    if (
      gitStatus("rev-parse", "--verify", "--quiet", `${ref}^{commit}`) === 0
    ) {
      return ref;
    }
  }
  return null;
}

/**
 * The commit where HEAD left `baseRef()`, so that what the base gained since is
 * not read as the branch's change. The ref itself if they share no commit.
 */
export function forkPoint(): string | null {
  const base = baseRef();
  if (base === null) return null;
  return git("merge-base", base, "HEAD")?.trim() ?? base;
}

export function lines(output: string | null): string[] {
  return (output ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** Every file below a directory under `web/`, as paths relative to `web/`. */
export function walkWeb(...parts: string[]): string[] {
  const start = webPath(...parts);
  if (!existsSync(start)) return [];
  const found: string[] = [];
  const visit = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === ".next") continue;
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) visit(full);
      else found.push(path.relative(webRoot, full).split(path.sep).join("/"));
    }
  };
  visit(start);
  return found.sort();
}
