// @vitest-environment node
//
// Task 382: `npm --prefix web run summaries` also prints "Longer summaries".
// The command run for real, as in tests/summaries-command.test.ts (task 364,
// unchanged): criteria 1, 2 and 6 to 9. The section itself, with the gaps of
// criteria 3 to 5, is tested in src/lib/public/longer-summaries.test.ts, whose
// header says which texts are pinned.
//
// Runs use a copy of web/ in the temp folder and, for "live", a stand-in on
// 127.0.0.1 with the fixture's rows. No outside network, no real key.
//
// Criterion 10 is the checks themselves. The no-write and no-secret guards of
// criterion 8 are src/guards.test.ts.
import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { cafeOverview } from "../src/lib/public/cafe-overview";
import {
  summaryCoverage,
  summaryReport,
} from "../src/lib/public/summary-coverage";
import {
  dbCafe,
  dbCreator,
  dbDocument,
  dbMention,
  type Tables,
} from "./helpers/fake-supabase";
import {
  countsIn,
  expectEntry,
  independentFloor,
  longerPart,
  namedIn,
  type Summary,
} from "./helpers/longer-summaries";
import { baseRef, git, readWeb } from "./helpers/repo";
import { cafeRow, entry, loadFixture, mentionRow } from "./helpers/rows";
import {
  copyOfWeb,
  runSummaries,
  standInDatabase,
  type StandIn,
} from "./helpers/summaries-command";
import { differingLines } from "./helpers/summary-coverage";

const SLOW = 90_000;
// Not shaped like a real key, and new on each run.
const random = () => Math.random().toString(36).slice(2, 12);
const KEY = `unit-test-anon-${random()}`;
const SERVER_KEY = `unit-test-server-${random()}`;

const fixture = loadFixture();
const { above, bad } = independentFloor(fixture);

let web = "";
beforeAll(() => {
  web = copyOfWeb();
});
afterAll(() => {
  if (web) rmSync(path.dirname(web), { recursive: true, force: true });
});

let server: StandIn | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

const tables = (): Tables => ({
  cafes: fixture.cafes.map((cafe) => dbCafe(cafe)),
  cafe_mentions: fixture.mentions.map((mention) => dbMention(mention)),
  documents: fixture.documents.map((doc) => dbDocument(doc)),
  content_creators: fixture.creators.map((creator) => dbCreator(creator)),
});

const live = (url: string) => ({
  CAFE_DATA_SOURCE: "supabase",
  SUPABASE_URL: url,
  SUPABASE_ANON_KEY: KEY,
  SUPABASE_SERVER_KEY: SERVER_KEY,
});

/** Task 364's report on the fixture, with the time left out. */
const withoutTime = (text: string) => text.replace(/^Time: .*$/m, "Time:");
const earlierReport = (source: "fixture" | "live") =>
  withoutTime(
    summaryReport(summaryCoverage(fixture), { source, time: new Date() }).text,
  );

function expectSection(stdout: string) {
  const section = longerPart(stdout);
  expect(section, "the Longer summaries section").not.toBe("");
  expect(countsIn(section)).toEqual({
    above: above.length,
    summary: above.length,
    badPoint: bad.length,
    badValue: bad.length,
  });
  for (const id of above) {
    const cafe = fixture.cafes.find((one) => one.id === id)!;
    expect(namedIn(section, cafe)).toHaveLength(1);
    expectEntry(
      section,
      cafe,
      fixture.cafes,
      cafeOverview(fixture, id) as Summary,
    );
  }
}

describe("criteria 1, 2, 6 and 7: the fixture", () => {
  it(
    "prints 5 and 5 after the unchanged first part, the same twice, and writes no file",
    { timeout: SLOW },
    async () => {
      expect(above).toHaveLength(5);
      const files = () =>
        readdirSync(web, { recursive: true, encoding: "utf8" })
          .filter((file) => !file.startsWith("node_modules"))
          .sort();
      const before = files();
      const first = await runSummaries(web, { CAFE_DATA_SOURCE: "fixture" });
      const second = await runSummaries(web, { CAFE_DATA_SOURCE: "fixture" });
      expect(first.code, first.all).toBe(0);
      expect(second.code, second.all).toBe(0);
      expectSection(first.stdout);

      const earlier = earlierReport("fixture");
      const printed = withoutTime(first.stdout);
      expect(printed).toContain(earlier);
      expect(printed.indexOf(earlier)).toBeLessThan(
        printed.indexOf(longerPart(printed)),
      );
      expect(
        differingLines(first.stdout, second.stdout).filter(
          (line) => !line.startsWith("Time: "),
        ),
      ).toEqual([]);
      expect(files()).toEqual(before);
    },
  );
});

describe("criteria 3, 7 and 8: live data, from the stand-in", () => {
  it(
    "prints the same section, only reads, and shows no key, URL or quote",
    { timeout: SLOW },
    async () => {
      const rows = tables();
      for (const mention of rows.cafe_mentions!) mention.evidence = "MARKED";
      server = await standInDatabase(rows);
      const ran = await runSummaries(web, live(server.url));
      expect(ran.code, ran.all).toBe(0);
      expectSection(ran.stdout);
      expect(withoutTime(ran.stdout)).toContain(earlierReport("live"));
      expect(new Set(server.requests)).toEqual(
        new Set([
          "GET cafes",
          "GET cafe_mentions",
          "GET documents",
          "GET content_creators",
        ]),
      );
      const { host } = new URL(server.url);
      for (const secret of [KEY, SERVER_KEY, host, "MARKED"]) {
        expect(ran.all).not.toContain(secret);
      }
    },
  );

  it(
    "exits non-zero for one gap although over 90% have a line, and hides a key or URL in a name",
    { timeout: SLOW },
    async () => {
      const rows = tables();
      server = await standInDatabase(rows);
      const { host } = new URL(server.url);
      // Read on each request, so the rows may still be added to.
      rows.cafes!.push(
        dbCafe(cafeRow({ id: 800001, name: `GAP ${KEY} ${server.url}` })),
      );
      rows.cafe_mentions!.push(
        ...["parking", "music_volume"].map((key, i) =>
          dbMention(
            mentionRow({
              id: 800001 + i,
              document_id: fixture.documents[i]!.id,
              cafe_id: 800001,
              attributes: { [key]: entry("yes", null) },
            }),
          ),
        ),
      );
      const ran = await runSummaries(web, live(server.url));
      expect(ran.stdout).toMatch(/meets the 90% needed/);
      expect(ran.code, ran.all).not.toBe(0);
      const section = longerPart(ran.stdout);
      expect(countsIn(section)).toMatchObject({
        above: above.length + 1,
        summary: above.length,
      });
      const [named = ""] = namedIn(section, { id: 800001, name: "GAP" });
      expect(named).toContain("parking");
      expect(named).toContain("music_volume");
      for (const secret of [KEY, host]) expect(ran.all).not.toContain(secret);
    },
  );
});

describe("criterion 8: package.json", () => {
  const base = baseRef();
  const show = (file: string) => (base && git("show", `${base}:${file}`)) || "";
  // Only on this task's branch: later tasks may add a package.
  const merged =
    base === null ||
    show("web/src/lib/public/summary-coverage.ts").includes("longerSummaries");

  it.skipIf(merged)("adds no dependency", () => {
    type Package = Record<string, unknown>;
    const before = JSON.parse(show("web/package.json")) as Package;
    const now = JSON.parse(readWeb("package.json")) as Package;
    expect(now.dependencies).toEqual(before.dependencies);
    expect(now.devDependencies).toEqual(before.devDependencies);
  });
});

describe("criterion 9: the README", () => {
  it('"Cafe summary" documents the section', () => {
    const part =
      readWeb("README.md")
        .split(/^## /m)
        .find((one) => one.startsWith("Cafe summary\n")) ?? "";
    expect(part).toContain("npm --prefix web run summaries");
    expect(part).toMatch(/longer summaries/i);
    expect(part).toMatch(/\bexits? /i);
  });
});
