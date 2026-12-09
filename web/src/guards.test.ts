// @vitest-environment node
//
// Task 111, acceptance criteria 4 and 5: the no-write guard and the no-secret
// guard. They run in `npm test`.
//
// The surface these tests assume (chosen by the test writer; the spec leaves
// the shape open):
//
//   web/tests/helpers/guards.ts
//     findWrites(text: string): string[]
//       The forbidden write patterns found in `text`: `.insert(`, `.update(`,
//       `.upsert(`, `.delete(`, `.rpc(`, or `service_role` hard-coded as a
//       string value. [] means clean.
//     findSecrets(text: string): string[]
//       The secret shapes found in `text`: a JWT (`eyJ` followed by 20 or more
//       base64 characters), `sb_secret_`, `sb_publishable_`, or a
//       `<something>.supabase.co` host. [] means clean.
//     scanWrites(): string[]
//       One entry per offending file under web/src and web/scripts (the entry
//       names the file, relative to web/). This file is excluded.
//     scanSecrets(): string[]
//       One entry per offending git-tracked file under web/ (the entry names
//       the file). This file is excluded.
//
// The helper file is itself tracked under web/, so it must not spell the
// secret shapes literally (build its patterns at runtime). This file builds
// every secret-shaped sample at runtime for the same reason, so it would pass
// the secret scan even if it were not excluded. Write-shaped samples are
// literal: this file is the one the no-write scan excludes.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  findSecrets,
  findWrites,
  scanSecrets,
  scanWrites,
} from "../tests/helpers/guards";
import { baseRef, git, lines, readWeb, webPath } from "../tests/helpers/repo";

const base = baseRef();

// Secret-shaped samples, assembled so no source line holds one.
const JWT_HEAD = ["ey", "J"].join("");
const SB_SECRET = ["sb", "secret", ""].join("_");
const SB_PUBLISHABLE = ["sb", "publishable", ""].join("_");
const SUPABASE_CO = ["supabase", "co"].join(".");
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function jwtShaped(tailLength: number): string {
  return JWT_HEAD + B64.repeat(2).slice(0, tailLength);
}

describe("criterion 4: the no-write guard", () => {
  it("passes on the repo (web/src and web/scripts, this file excluded)", () => {
    expect(scanWrites()).toEqual([]);
  });

  it("this file holds write-shaped text, so passing on the repo proves it is excluded", () => {
    expect(findWrites(readWeb("src", "guards.test.ts")).length).toBeGreaterThan(
      0,
    );
  });

  it("fails on a fixture string holding `.insert(`", () => {
    const sample = 'await supabase.from("cafes").insert({ name: "x" });';
    expect(findWrites(sample).length).toBeGreaterThan(0);
  });

  it.each([
    ['supabase.from("cafes").insert({ id: 1 })', ".insert("],
    ['supabase.from("cafes").update({ id: 1 })', ".update("],
    ['supabase.from("cafes").upsert([{ id: 1 }])', ".upsert("],
    ['supabase.from("cafes").delete().eq("id", 1)', ".delete("],
    ['supabase.rpc("trace_cafe", { p_cafe_id: 1 })', ".rpc("],
  ])("flags %s (%s)", (sample) => {
    expect(findWrites(sample).length).toBeGreaterThan(0);
  });

  it("flags a write split over lines in a chained call", () => {
    const sample =
      'const result = await client\n  .from("cafes")\n  .delete()\n';
    expect(findWrites(sample).length).toBeGreaterThan(0);
  });

  it("flags `.delete(` on any object, as the spec words the rule", () => {
    expect(findWrites("seen.delete(key);").length).toBeGreaterThan(0);
  });

  it.each([
    'const role = "service_role";',
    "const role = 'service_role';",
    "createClient(url, key, { role: `service_role` });",
  ])("flags service_role hard-coded as a value: %s", (sample) => {
    expect(findWrites(sample).length).toBeGreaterThan(0);
  });

  it("reports each pattern when several appear", () => {
    const sample = 'db.insert(row);\ndb.rpc("f");\n';
    expect(findWrites(sample).length).toBeGreaterThanOrEqual(2);
  });

  it.each([
    ["empty text", ""],
    ["whitespace only", "  \n\t \n"],
    ["a read", 'supabase.from("cafes").select("id, name").eq("id", 1)'],
    ["a longer method name", "node.insertBefore(child, ref); list.updated(1);"],
    ["a call with no dot", "insert(row); update(row); upsert(row);"],
    ["a method that only starts with rpc", "client.rpcCall(x);"],
    ["the words in prose", "This page never inserts, updates or deletes rows."],
    ["a past-tense key", "const { deleted, updated_at } = row;"],
  ])("leaves %s alone", (_label, sample) => {
    expect(findWrites(sample)).toEqual([]);
  });

  it("fails when a file containing `.insert(` is added under web/src", () => {
    const probe = webPath("src", "__guard_probe_task_111__.ts");
    expect(existsSync(probe)).toBe(false);
    try {
      writeFileSync(
        probe,
        "export const probe = (db: { insert(x: unknown): void }) => db.insert({});\n",
      );
      const found = scanWrites();
      expect(found.length).toBe(1);
      expect(found[0]).toContain("__guard_probe_task_111__.ts");
    } finally {
      rmSync(probe, { force: true });
    }
    expect(scanWrites()).toEqual([]);
  });
});

describe("criterion 5: the no-secret guard", () => {
  it.skipIf(base === null)(
    "passes on the repo (tracked files under web/)",
    () => {
      expect(scanSecrets()).toEqual([]);
    },
  );

  it("fails on a sample string holding a JWT-shaped token", () => {
    const token = `${jwtShaped(36)}.${B64.slice(0, 30)}.${B64.slice(5, 40)}`;
    expect(findSecrets(`const key = "${token}";`).length).toBeGreaterThan(0);
  });

  it("fails on a sample string holding abc.supabase.co", () => {
    expect(
      findSecrets(`url = "https://abc.${SUPABASE_CO}"`).length,
    ).toBeGreaterThan(0);
  });

  it("boundary: eyJ followed by exactly 20 base64 characters is flagged", () => {
    expect(findSecrets(`${jwtShaped(20)} `).length).toBeGreaterThan(0);
  });

  it("boundary: eyJ followed by 19 base64 characters is not flagged", () => {
    expect(findSecrets(`x ${jwtShaped(19)} y`)).toEqual([]);
  });

  it.each([
    ["a Supabase secret key", `${SB_SECRET}abcdefghijklmnop`],
    ["a Supabase publishable key", `${SB_PUBLISHABLE}abcdefghijklmnop`],
    [
      "a project URL",
      `https://abcdefghijklmnopqrst.${SUPABASE_CO}/rest/v1/cafes`,
    ],
    ["a bare project host", `abcdefghijklmnopqrst.${SUPABASE_CO}`],
    ["a filled env line", `SUPABASE_URL=https://abc.${SUPABASE_CO}`],
  ])("flags %s", (_label, sample) => {
    expect(findSecrets(sample).length).toBeGreaterThan(0);
  });

  it("reports each shape when several appear", () => {
    const sample = `${SB_SECRET}abc https://abc.${SUPABASE_CO}`;
    expect(findSecrets(sample).length).toBeGreaterThanOrEqual(2);
  });

  it.each([
    ["empty text", ""],
    ["whitespace only", " \n\t"],
    [
      "the docs site, whose name starts with supabase.co",
      "https://supabase.com/docs",
    ],
    ["the dashboard host", "https://app.supabase.com/project/x"],
    ["the variable names alone", "SUPABASE_URL=\nSUPABASE_SERVER_KEY=\n"],
    ["the word supabase", "CAFE_DATA_SOURCE=supabase reads the live database"],
    ["a lower-case look-alike", "eyjhbgcioijiuzi1niisinr5cci6ikpxvcj9abc"],
    ["the JWT prefix alone", `${JWT_HEAD} is how a JWT starts`],
  ])("leaves %s alone", (_label, sample) => {
    expect(findSecrets(sample)).toEqual([]);
  });

  it("sweep: .env.example holds names only, every value empty", () => {
    const filled = readWeb(".env.example")
      .split(/\r?\n/)
      .map((line) => /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=(.*)$/.exec(line))
      .filter((hit): hit is RegExpExecArray => hit !== null)
      .filter((hit) => !["", '""', "''"].includes((hit[2] ?? "").trim()))
      .map((hit) => hit[1]);
    expect(filled).toEqual([]);
  });

  it.skipIf(base === null)(
    "sweep: no tracked .env* file under web/ other than .env.example",
    () => {
      const envFiles = lines(git("ls-files", "web")).filter((file) =>
        (file.split("/").pop() ?? "").startsWith(".env"),
      );
      expect(envFiles).toEqual(["web/.env.example"]);
    },
  );
});
