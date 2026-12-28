// @vitest-environment node
//
// Task 111, acceptance criterion 6 (and the README items of its spec): the
// final web/README.md.
import { describe, expect, it } from "vitest";
import { readWeb } from "./helpers/repo";

const readme = (): string => readWeb("README.md");

/** Markdown headings (any level), lower-cased. */
function headings(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => /^#{1,6}\s+(.*)$/.exec(line)?.[1]?.trim().toLowerCase())
    .filter((heading): heading is string => heading !== undefined);
}

describe("criterion 6: web/README.md", () => {
  it("contains the run command `npm --prefix web run viewer`", () => {
    expect(readme()).toMatch(/(?<![\w-])npm --prefix web run viewer(?![\w:-])/);
  });

  it('contains the words "read-only"', () => {
    expect(readme()).toContain("read-only");
  });

  it("has a section for fixture mode", () => {
    expect(headings(readme()).some((h) => h.includes("fixture mode"))).toBe(
      true,
    );
  });

  it("has a section for live mode", () => {
    expect(headings(readme()).some((h) => h.includes("live mode"))).toBe(true);
  });

  it("the live-mode heading is not the fixture-mode heading", () => {
    const hs = headings(readme());
    const fixture = hs.filter((h) => h.includes("fixture mode"));
    const live = hs.filter((h) => h.includes("live mode"));
    expect(live.filter((h) => !fixture.includes(h)).length).toBeGreaterThan(0);
  });
});

describe("criterion 6 (spec items): what else the README says", () => {
  it("says how to run the smoke run", () => {
    expect(readme()).toMatch(/(?<![\w-])npm --prefix web run smoke(?![\w:-])/);
  });

  it("links to fixtures/README.md for regenerating the fixture", () => {
    expect(readme()).toMatch(/\]\((\.\/)?fixtures\/README\.md\)/);
  });

  it("names the variable that chooses fixture or live mode", () => {
    expect(readme()).toContain("CAFE_DATA_SOURCE");
  });

  it("says each of the pages it answers for", () => {
    for (const page of [
      "/cafes",
      "/admin/cafes/<id>",
      "/conflicts",
      "/explore",
    ]) {
      expect(readme(), page).toContain(page);
    }
  });

  it("notes that web checks run only in factory runs until a CI job exists", () => {
    expect(readme()).toMatch(/factory run/i);
    expect(readme()).toMatch(/\bCI\b/);
  });
});
