// @vitest-environment node
//
// Task 364: `npm --prefix web run summaries`, run for real. Criteria 1 to 3
// and 6 to 8; criteria 4 and 5 are in src/lib/public/summary-coverage.test.ts.
//
// All runs but one use a copy of web/ in the temp folder, so a developer's own
// web/.env.local is neither read nor written. "Live" runs read a stand-in on
// 127.0.0.1 that holds the fixture's rows as the database stores them. No
// outside network, no real key.
//
// Task 382 adds a "Longer summaries" section after this output; text checks
// here stop at that heading.
//
// Criterion 9 (lint, type-check, whole suite) is the checks themselves. The
// guards of criterion 7 are src/guards.test.ts.
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  dbCafe,
  dbCreator,
  dbDocument,
  dbMention,
  type Tables,
} from "./helpers/fake-supabase";
import { baseRef, git, readWeb, webRoot } from "./helpers/repo";
import { loadFixture } from "./helpers/rows";
import {
  copyOfWeb,
  runSummaries,
  standInDatabase,
  type Ran,
  type StandIn,
} from "./helpers/summaries-command";
import {
  counted,
  differingLines,
  independentCount,
  linesAbout,
  ownPart,
} from "./helpers/summary-coverage";

const SLOW = 90_000;
// Not shaped like a real key, and new on each run.
const random = () => Math.random().toString(36).slice(2, 12);
const KEY = `unit-test-anon-${random()}`;
const SERVER_KEY = `unit-test-server-${random()}`;

const expected = independentCount(loadFixture());

let web = "";
beforeAll(() => {
  web = copyOfWeb();
});
afterAll(() => {
  if (web) rmSync(path.dirname(web), { recursive: true, force: true });
});

const open: StandIn[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((server) => server.close()));
});
async function database(
  ...args: Parameters<typeof standInDatabase>
): Promise<StandIn> {
  const server = await standInDatabase(...args);
  open.push(server);
  return server;
}

const live = (url: string, key = KEY) => ({
  CAFE_DATA_SOURCE: "supabase",
  SUPABASE_URL: url,
  SUPABASE_ANON_KEY: key,
  SUPABASE_SERVER_KEY: SERVER_KEY,
});

/** The fixture's rows as the database holds them, plus a superseded one. */
function tables(): Tables {
  const fixture = loadFixture();
  const old = fixture.mentions.find((one) => one.cafe_id !== null)!;
  const unknown = fixture.cafes.find(
    (cafe) =>
      cafe.match_exclude === null &&
      !fixture.mentions.some((one) => one.cafe_id === cafe.id),
  )!;
  return {
    cafes: fixture.cafes.map((cafe) => dbCafe(cafe)),
    cafe_mentions: [
      ...fixture.mentions.map((mention) => dbMention(mention)),
      dbMention(
        {
          ...old,
          id: 900001,
          cafe_id: unknown.id,
          needs_review: false,
          attributes: {
            wifi: { value: "good", evidence: null, locator: null },
          },
        },
        true,
      ),
    ],
    documents: fixture.documents.map((doc) => dbDocument(doc)),
    content_creators: fixture.creators.map((creator) => dbCreator(creator)),
  };
}

function expectCounts({ stdout }: Ran) {
  expect(counted(stdout, /eligible/i, expected.eligible)).not.toEqual([]);
  expect(counted(stdout, /fact/i, expected.withFact)).not.toEqual([]);
  expect(counted(stdout, /line/i, expected.withLine)).not.toEqual([]);
  expect(ownPart(stdout).join("\n")).toMatch(/\d\s?%/);
  for (const cafe of expected.lines) {
    expect(linesAbout(stdout, cafe, cafe.line), cafe.name).toHaveLength(1);
  }
}

function expectNoCounts({ all }: Ran) {
  expect(all).not.toMatch(/eligible/i);
  for (const { line } of expected.lines) expect(all).not.toContain(line);
}

/** The npm script exists; else every failing run would pass as "an error". */
function expectScript() {
  const { scripts = {} } = JSON.parse(readWeb("package.json")) as {
    scripts?: Record<string, string>;
  };
  expect(scripts.summaries, "the summaries script").toMatch(
    /\bscripts\/[\w-]+\.(mjs|ts|mts)\b/,
  );
}

describe("criteria 1 to 3: the fixture", () => {
  it(
    "in web/ itself: exits 0 with no key, says fixture, and prints the counts and every line",
    { timeout: SLOW },
    async () => {
      const ran = await runSummaries(webRoot, { CAFE_DATA_SOURCE: "fixture" });
      expect(ran.code, ran.all).toBe(0);
      expect(ownPart(ran.stdout).join("\n")).toMatch(/fixture/i);
      expectCounts(ran);
    },
  );

  it(
    "is the default, prints the same twice apart from the time, and writes no file",
    { timeout: SLOW },
    async () => {
      const files = () =>
        readdirSync(web, { recursive: true, encoding: "utf8" })
          .filter((file) => !file.startsWith("node_modules"))
          .sort();
      const before = files();
      const first = await runSummaries(web, {});
      const second = await runSummaries(web, { CAFE_DATA_SOURCE: "fixture" });
      expect(first.code, first.all).toBe(0);
      expect(second.code, second.all).toBe(0);
      expectCounts(first);
      expect(
        differingLines(first.stdout, second.stdout).length,
      ).toBeLessThanOrEqual(1);
      expect(files()).toEqual(before);
    },
  );
});

describe("live data, from the stand-in", () => {
  it(
    "reads only, says live, counts the same, and prints no key or URL",
    { timeout: SLOW },
    async () => {
      const server = await database(tables());
      const ran = await runSummaries(web, live(server.url));
      expect(ran.code, ran.all).toBe(0);
      const text = ownPart(ran.stdout).join("\n");
      expect(text).toMatch(/\blive\b/i);
      expect(text).not.toMatch(/fixture/i);
      expectCounts(ran);
      expect(new Set(server.requests)).toEqual(
        new Set([
          "GET cafes",
          "GET cafe_mentions",
          "GET documents",
          "GET content_creators",
        ]),
      );
      for (const secret of [KEY, SERVER_KEY, new URL(server.url).host]) {
        expect(ran.all).not.toContain(secret);
      }
    },
  );

  it(
    "exits non-zero when under 90% have a line",
    { timeout: SLOW },
    async () => {
      const rows = tables();
      for (const mention of rows.cafe_mentions!) {
        mention.attributes = {
          parking: { value: "yes", evidence: null, locator: null },
        };
      }
      const server = await database(rows);
      const ran = await runSummaries(web, live(server.url));
      expect(ran.code, ran.all).not.toBe(0);
      expect(counted(ran.stdout, /fact/i, expected.withFact)).not.toEqual([]);
      expect(ran.stdout).toContain("parking");
    },
  );

  it(
    "takes the settings from .env.local, and the environment wins over it",
    { timeout: SLOW },
    async () => {
      const server = await database(tables());
      const file = path.join(web, ".env.local");
      const { CAFE_DATA_SOURCE, SUPABASE_URL, SUPABASE_ANON_KEY } = live(
        server.url,
      );
      writeFileSync(
        file,
        `CAFE_DATA_SOURCE=${CAFE_DATA_SOURCE}\nSUPABASE_URL=${SUPABASE_URL}\nSUPABASE_ANON_KEY=${SUPABASE_ANON_KEY}\n`,
      );
      try {
        const fromFile = await runSummaries(web, {});
        expect(fromFile.code, fromFile.all).toBe(0);
        expect(ownPart(fromFile.stdout).join("\n")).toMatch(/\blive\b/i);
        const asked = server.requests.length;
        expect(asked).toBeGreaterThan(0);

        const fixture = await runSummaries(web, {
          CAFE_DATA_SOURCE: "fixture",
        });
        expect(fixture.code, fixture.all).toBe(0);
        expect(ownPart(fixture.stdout).join("\n")).toMatch(/fixture/i);
        expect(server.requests).toHaveLength(asked);
        expect(fromFile.all + fixture.all).not.toContain(KEY);
      } finally {
        rmSync(file, { force: true });
      }
    },
  );
});

describe("criterion 6: a bad setting", () => {
  const URL_VALUE = "http://127.0.0.1:9";
  it.each<[string, Record<string, string>, string[]]>([
    ["no URL", { SUPABASE_ANON_KEY: KEY }, ["SUPABASE_URL"]],
    ["no key", { SUPABASE_URL: URL_VALUE }, ["SUPABASE_ANON_KEY"]],
    [
      "a blank key, with the server key set",
      {
        SUPABASE_URL: URL_VALUE,
        SUPABASE_ANON_KEY: "  ",
        SUPABASE_SERVER_KEY: SERVER_KEY,
      },
      ["SUPABASE_ANON_KEY"],
    ],
    ["neither", {}, ["SUPABASE_URL", "SUPABASE_ANON_KEY"]],
  ])(
    "supabase with %s: non-zero, names it, no counts",
    { timeout: SLOW },
    async (_label, settings, names) => {
      expectScript();
      const ran = await runSummaries(web, {
        CAFE_DATA_SOURCE: "supabase",
        ...settings,
      });
      expect(ran.code).not.toBe(0);
      for (const name of names) expect(ran.all).toContain(name);
      expectNoCounts(ran);
      for (const secret of [KEY, SERVER_KEY, "127.0.0.1"]) {
        expect(ran.all).not.toContain(secret);
      }
    },
  );

  it.each(["postgres", "Fixture", "fixture2"])(
    "the unknown source %s: non-zero, names the setting, no counts",
    { timeout: SLOW },
    async (source) => {
      expectScript();
      const ran = await runSummaries(web, { CAFE_DATA_SOURCE: source });
      expect(ran.code).not.toBe(0);
      expect(ran.all).toContain("CAFE_DATA_SOURCE");
      expectNoCounts(ran);
    },
  );
});

describe("criterion 7: a failed read prints no key or project URL", () => {
  // The data layer's own messages for the first three repeat SUPABASE_URL.
  it("nothing listens at the URL", { timeout: SLOW }, async () => {
    expectScript();
    const server = await standInDatabase({});
    await server.close();
    const ran = await runSummaries(web, live(server.url));
    expect(ran.code).not.toBe(0);
    expect(ran.all).toContain("SUPABASE_URL");
    expectNoCounts(ran);
    expect(ran.all).not.toContain(new URL(server.url).host);
    expect(ran.all).not.toContain(KEY);
  });

  it(
    "nothing listens, and the setting has spaces and a slash around it",
    { timeout: SLOW },
    async () => {
      expectScript();
      const server = await standInDatabase({});
      await server.close();
      const ran = await runSummaries(web, live(`  ${server.url}/ `));
      expect(ran.code).not.toBe(0);
      expect(ran.all).toContain("SUPABASE_URL");
      expect(ran.all).not.toContain(new URL(server.url).host);
    },
  );

  it("the URL is not a URL", { timeout: SLOW }, async () => {
    expectScript();
    const host = `project-${random()}`;
    const ran = await runSummaries(web, live(host));
    expect(ran.code).not.toBe(0);
    expect(ran.all).toContain("SUPABASE_URL");
    expectNoCounts(ran);
    expect(ran.all).not.toContain(host);
  });

  it("the URL has literal quotes around it", { timeout: SLOW }, async () => {
    expectScript();
    const host = `project-${random()}.invalid`;
    const ran = await runSummaries(web, live(`"https://${host}"`));
    expect(ran.code).not.toBe(0);
    expect(ran.all).toContain("SUPABASE_URL");
    expectNoCounts(ran);
    expect(ran.all).not.toContain(host);
  });

  it(
    "the server refuses, and repeats the key and the URL",
    { timeout: SLOW },
    async () => {
      expectScript();
      const server = await database(
        tables(),
        ({ headers }) =>
          `Invalid key ${String(headers.apikey)} for http://${headers.host}`,
      );
      const ran = await runSummaries(web, live(server.url));
      expect(ran.code).not.toBe(0);
      expect(ran.all).toContain("Invalid key");
      expectNoCounts(ran);
      expect(ran.all).not.toContain(KEY);
      expect(ran.all).not.toContain(new URL(server.url).host);
    },
  );

  it(
    "one table fails after the others were read: no counts",
    { timeout: SLOW },
    async () => {
      expectScript();
      const server = await database(tables(), ({ url }) =>
        url?.includes("/content_creators") ? "refused" : null,
      );
      const ran = await runSummaries(web, live(server.url));
      expect(ran.code).not.toBe(0);
      expect(ran.all).toContain("content_creators");
      expectNoCounts(ran);
    },
  );
});

describe("criterion 7: package.json", () => {
  type Package = Record<string, Record<string, string> | undefined>;
  const base = baseRef();
  const before = JSON.parse(
    (base && git("show", `${base}:web/package.json`)) || "{}",
  ) as Package;
  // Only on this task's branch: later tasks may add a package.
  const merged = base === null || before.scripts?.summaries !== undefined;

  it("has the script, backed by a file in web/scripts/", () => {
    expectScript();
    const { scripts } = JSON.parse(readWeb("package.json")) as Package;
    const [file = ""] =
      /\bscripts\/[\w-]+\.(mjs|ts|mts)\b/.exec(scripts!.summaries!) ?? [];
    expect(readWeb(file)).not.toBe("");
  });

  it.skipIf(merged)("adds no dependency", () => {
    const now = JSON.parse(readWeb("package.json")) as Package;
    expect(now.dependencies).toEqual(before.dependencies);
    expect(now.devDependencies).toEqual(before.devDependencies);
  });
});

describe("criterion 8: the README", () => {
  it('"Cafe summary line" documents the command for fixture and live data', () => {
    const section =
      readWeb("README.md")
        .split(/^## /m)
        .find((part) => part.startsWith("Cafe summary line")) ?? "";
    for (const text of [
      "npm --prefix web run summaries",
      "CAFE_DATA_SOURCE",
      "fixture",
      "supabase",
      "SUPABASE_URL",
      "SUPABASE_ANON_KEY",
      "90%",
    ]) {
      expect(section).toContain(text);
    }
  });
});
