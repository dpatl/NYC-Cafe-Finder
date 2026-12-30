// @vitest-environment node
/**
 * Task 386: `baseRef()` compares with `origin/main` before the local `main`.
 *
 * Each case builds a throwaway repository in the temp directory and points git
 * at it with GIT_DIR, so the refs of this checkout are never read or changed.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { baseRef, forkPoint, lines } from "./helpers/repo";

const LOCAL = "refs/heads/main";
const REMOTE = "refs/remotes/origin/main";

let dir: string;

/** The environment without the caller's git settings (hooks set GIT_DIR). */
const cleanEnv = (): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  ),
  NODE_ENV: "test",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
});

/** Runs git in the throwaway repository. */
const inRepo = (...args: string[]): string =>
  execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: cleanEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** Commits one file on the current branch and returns the commit. */
function commit(file: string): string {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, `${file}\n`);
  inRepo("add", "--", file);
  inRepo("commit", "--quiet", "-m", `add ${file}`);
  return inRepo("rev-parse", "HEAD");
}

const setRef = (ref: string, sha: string) => inRepo("update-ref", ref, sha);

let first: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "base-ref-"));
  // The branch is `work`, so neither `main` ref exists until a case adds it.
  inRepo("init", "--quiet");
  inRepo("symbolic-ref", "HEAD", "refs/heads/work");
  first = commit("README.md");
  vi.stubEnv("GIT_DIR", path.join(dir, ".git"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("task 386 criterion 1: origin/main comes before local main", () => {
  it("picks origin/main when both refs are the same commit", () => {
    setRef(LOCAL, first);
    setRef(REMOTE, first);
    expect(baseRef()).toBe("origin/main");
  });

  it("picks origin/main when both refs are packed", () => {
    setRef(LOCAL, first);
    setRef(REMOTE, first);
    inRepo("pack-refs", "--all");
    expect(baseRef()).toBe("origin/main");
  });

  it("picks origin/main when local main is behind it", () => {
    setRef(LOCAL, first);
    setRef(REMOTE, commit("pipeline/merged.py"));
    expect(baseRef()).toBe("origin/main");
  });

  it("a diverged local main adds no file outside web/ to the comparison", () => {
    // Local main: an unpushed commit outside web/.
    inRepo("checkout", "--quiet", "-b", "main");
    commit("pipeline/unpushed.py");
    // origin/main: other work merged since; the task branch is cut from it.
    inRepo("checkout", "--quiet", "work");
    setRef(REMOTE, commit("pipeline/merged.py"));
    commit("web/tests/new.test.ts");

    const changed = (ref: string) =>
      lines(inRepo("diff", "--name-only", ref, "HEAD"));
    // The setup reproduces the fault: local main lists files outside web/.
    expect(changed("refs/heads/main")).toContain("pipeline/unpushed.py");

    const base = baseRef();
    expect(base).toBe("origin/main");
    expect(changed(base ?? "")).toEqual(["web/tests/new.test.ts"]);
  });
});

describe("task 386 criterion 2: falls back to main, then skips", () => {
  it("picks origin/main when there is no local main", () => {
    setRef(REMOTE, first);
    expect(baseRef()).toBe("origin/main");
  });

  it("falls back to main when there is no origin/main", () => {
    setRef(LOCAL, first);
    expect(baseRef()).toBe("main");
  });

  it("does not take a remote branch whose name only starts or ends alike", () => {
    setRef(LOCAL, first);
    setRef("refs/remotes/origin/main-old", first);
    setRef("refs/remotes/origin/feature/main", first);
    setRef("refs/remotes/upstream/main", first);
    expect(baseRef()).toBe("main");
  });

  it("falls back to main when origin/main names a missing commit", () => {
    setRef(LOCAL, first);
    const file = path.join(dir, ".git", REMOTE);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${"1".repeat(40)}\n`);
    expect(baseRef()).toBe("main");
  });

  it("returns null, so callers skip, when neither ref exists", () => {
    expect(baseRef()).toBeNull();
  });

  it("returns null, so callers skip, outside a git repository", () => {
    vi.stubEnv("GIT_DIR", path.join(dir, "no-such-repository"));
    expect(baseRef()).toBeNull();
  });
});

describe("task 386: diffs start where the branch left the base", () => {
  it("leaves out what origin/main gained after the branch was cut", () => {
    setRef(LOCAL, first);
    inRepo("checkout", "--quiet", "-b", "upstream");
    setRef(REMOTE, commit("factory/report.md"));
    inRepo("checkout", "--quiet", "work");
    commit("web/page.tsx");
    const changed = lines(
      inRepo("diff", "--name-only", forkPoint() ?? "", "HEAD"),
    );
    expect(changed).toEqual(["web/page.tsx"]);
  });

  it("is the base itself when the branch shares no commit with it", () => {
    inRepo("checkout", "--quiet", "--orphan", "other");
    setRef(REMOTE, commit("other.md"));
    inRepo("checkout", "--quiet", "work");
    expect(forkPoint()).toBe("origin/main");
  });

  it("returns null, so callers skip, when there is no base", () => {
    expect(forkPoint()).toBeNull();
  });
});
