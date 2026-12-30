// @vitest-environment node
//
// Task 102, criteria 1, 2, 4, 5 and 7: the scaffold's scripts, documented
// commands, environment template and repository hygiene. These read files and
// git only; nothing here needs a network, a key or a database.
import { existsSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  forkPoint,
  git,
  gitStatus,
  lines,
  readWeb,
  webPath,
} from "./helpers/repo";

interface PackageJson {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function packageJson(): PackageJson {
  return JSON.parse(readWeb("package.json")) as PackageJson;
}

function script(name: string): string {
  const value = packageJson().scripts?.[name];
  if (typeof value !== "string") {
    throw new Error(`web/package.json has no "${name}" script`);
  }
  return value.replace(/\s+/g, " ").trim();
}

/** True when `text` holds `command` as a whole command, not as a prefix. */
function hasCommand(text: string, command: string): boolean {
  const escaped = command.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w:-])`).test(text);
}

const base = forkPoint();

describe("criterion 1: lint, typecheck, test and build scripts exist", () => {
  it("lint runs eslint with zero warnings allowed and prettier --check .", () => {
    const lint = script("lint");
    expect(lint).toMatch(/\beslint\b/);
    expect(lint).toMatch(/--max-warnings[ =]0\b/);
    expect(lint).toMatch(/\bprettier --check \.(?: |$)/);
    // Both must gate the exit code: `a ; b` or `a || b` would hide a failure.
    expect(lint).not.toMatch(/\|\||;/);
  });

  it("typecheck runs tsc --noEmit", () => {
    expect(script("typecheck")).toMatch(/\btsc\b.*--noEmit\b/);
  });

  it("test runs vitest once, not in watch mode", () => {
    expect(script("test")).toMatch(/^vitest run\b/);
    expect(script("test")).not.toMatch(/--watch\b/);
  });

  it("build and dev run next", () => {
    expect(script("build")).toMatch(/\bnext build\b/);
    expect(script("dev")).toMatch(/\bnext dev\b/);
  });

  it("commits a lockfile so `npm ci` works", () => {
    expect(existsSync(webPath("package-lock.json"))).toBe(true);
  });

  it("declares the stack the spec names and leaves Playwright out", () => {
    const pkg = packageJson();
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const name of [
      "next",
      "react",
      "react-dom",
      "typescript",
      "tailwindcss",
      "eslint",
      "eslint-config-next",
      "prettier",
      "vitest",
      "jsdom",
      "@testing-library/react",
    ]) {
      expect(Object.keys(all), `missing dependency ${name}`).toContain(name);
    }
    expect(
      Object.keys(all).filter((name) => name.includes("playwright")),
    ).toEqual([]);
  });

  it("turns on TypeScript strict mode", () => {
    expect(readWeb("tsconfig.json")).toMatch(/"strict"\s*:\s*true/);
  });
});

describe("criterion 2: config.json unchanged and README lists the checks", () => {
  it.skipIf(base === null)(
    "factory/nyc-cafe-web/config.json is unchanged from main",
    () => {
      expect(
        gitStatus(
          "diff",
          "--quiet",
          base ?? "",
          "--",
          "factory/nyc-cafe-web/config.json",
        ),
      ).toBe(0);
    },
  );

  it.each([
    "npm --prefix web run lint",
    "npm --prefix web run typecheck",
    "npm --prefix web test",
  ])("README lists the check command `%s` exactly", (command) => {
    expect(hasCommand(readWeb("README.md"), command)).toBe(true);
  });

  it("README gives the setup command for the checks", () => {
    expect(hasCommand(readWeb("README.md"), "npm --prefix web ci")).toBe(true);
  });

  it("README says the app is read-only and local only", () => {
    const readme = readWeb("README.md");
    expect(readme).toMatch(/read[- ]only/i);
    expect(readme).toMatch(/local(ly)?[- ]only|only (runs? )?locally/i);
  });

  it("the command matcher rejects prefixes and near misses", () => {
    expect(
      hasCommand("run `npm --prefix web test`", "npm --prefix web test"),
    ).toBe(true);
    expect(
      hasCommand("npm --prefix web test:watch", "npm --prefix web test"),
    ).toBe(false);
    expect(hasCommand("npm --prefix web tests", "npm --prefix web test")).toBe(
      false,
    );
    expect(
      hasCommand("npm --prefix web run lint-fix", "npm --prefix web run lint"),
    ).toBe(false);
    expect(
      hasCommand("pnpm --prefix web run lint", "npm --prefix web run lint"),
    ).toBe(false);
    expect(hasCommand("", "npm --prefix web run lint")).toBe(false);
  });
});

describe("criterion 4: one documented run command", () => {
  it("README contains the exact command `npm --prefix web run viewer`", () => {
    expect(
      hasCommand(readWeb("README.md"), "npm --prefix web run viewer"),
    ).toBe(true);
  });

  it("package.json has a viewer script that installs and starts next dev", () => {
    expect(script("viewer")).toBe(
      "npm install --no-audit --no-fund && next dev",
    );
  });
});

describe("criterion 5: .env.example names the variables with empty values", () => {
  const NAMES = ["CAFE_DATA_SOURCE", "SUPABASE_URL", "SUPABASE_SERVER_KEY"];

  function envLines(): string[] {
    return readWeb(".env.example").split(/\r?\n/);
  }

  function assignments(): Array<{ name: string; value: string; row: number }> {
    return envLines().flatMap((text, row) => {
      const hit = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(
        text,
      );
      return hit ? [{ name: hit[1] ?? "", value: hit[2] ?? "", row }] : [];
    });
  }

  it.each(NAMES)("%s is listed once with an empty value", (name) => {
    const found = assignments().filter((entry) => entry.name === name);
    expect(found).toHaveLength(1);
    expect(["", '""', "''"]).toContain(found[0]?.value.trim());
  });

  it.each(NAMES)("%s has a comment on the line above it", (name) => {
    const entry = assignments().find((item) => item.name === name);
    expect(entry).toBeDefined();
    const above = envLines()[(entry?.row ?? 0) - 1] ?? "";
    expect(above.trim()).toMatch(/^#\s*\S/);
  });

  it("explains both data sources and the default", () => {
    const text = readWeb(".env.example");
    expect(text).toMatch(/fixture/);
    expect(text).toMatch(/supabase/);
    expect(text).toMatch(/default/i);
  });

  it("sweep: no variable in .env.example has a value", () => {
    const filled = assignments().filter(
      (entry) => !["", '""', "''"].includes(entry.value.trim()),
    );
    expect(filled).toEqual([]);
  });

  it("web/.gitignore names node_modules, .next and .env files", () => {
    const ignore = readWeb(".gitignore");
    expect(ignore).toMatch(/^\/?node_modules\/?$/m);
    expect(ignore).toMatch(/^\/?\.next\/?$/m);
    expect(ignore).toMatch(/^\.env/m);
    expect(ignore).toMatch(/^!\.env\.example$/m);
  });

  it
    .skipIf(base === null)
    .each([
      "web/.env",
      "web/.env.local",
      "web/.env.production",
      "web/.env.development.local",
      "web/.env.example.local",
      "web/.envrc",
      "web/node_modules/next/package.json",
      "web/.next/BUILD_ID",
    ])("git ignores %s", (file) => {
    expect(gitStatus("check-ignore", "--quiet", "--no-index", file)).toBe(0);
  });

  it.skipIf(base === null)("git does not ignore web/.env.example", () => {
    expect(
      gitStatus("check-ignore", "--quiet", "--no-index", "web/.env.example"),
    ).toBe(1);
  });

  it.skipIf(base === null)(
    "sweep: git tracks no .env* file under web/ other than .env.example",
    () => {
      const tracked = lines(git("ls-files", "web"));
      expect(tracked).toContain("web/.env.example");
      const envFiles = tracked.filter((file) =>
        (file.split("/").pop() ?? "").startsWith(".env"),
      );
      expect(envFiles).toEqual(["web/.env.example"]);
    },
  );

  it.skipIf(base === null)(
    "sweep: no file under web/ holds a real key or project URL",
    () => {
      const files = lines(
        git("ls-files", "--cached", "--others", "--exclude-standard", "web"),
      ).filter((file) => {
        const stat = statSync(webPath("..", file), { throwIfNoEntry: false });
        return stat?.isFile() ?? false;
      });
      const secrets: ReadonlyArray<readonly [string, RegExp]> = [
        [
          "JWT",
          /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/,
        ],
        // Joined at runtime so this file passes the task 111 no-secret guard.
        [
          "Supabase secret key",
          new RegExp(`${["sb", "secret", ""].join("_")}[A-Za-z0-9_-]{8,}`),
        ],
        ["Supabase project URL", /https?:\/\/[a-z0-9]{20}\.supabase\.co/],
        ["filled server key", /SUPABASE_SERVER_KEY\s*=\s*["']?[A-Za-z0-9]/],
      ];
      const leaks: string[] = [];
      for (const file of files) {
        const text = readWeb("..", file);
        for (const [label, pattern] of secrets) {
          if (pattern.test(text)) leaks.push(`${file}: ${label}`);
        }
      }
      expect(files.length).toBeGreaterThan(0);
      expect(leaks).toEqual([]);
    },
  );
});

describe("criterion 7: only web/ changes", () => {
  it.skipIf(base === null)(
    "git diff --name-only main lists only paths under web/",
    () => {
      const changed = lines(git("diff", "--name-only", base ?? ""));
      expect(changed.filter((file) => !file.startsWith("web/"))).toEqual([]);
    },
  );
});
