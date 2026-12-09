// @vitest-environment node
//
// Task 165 (spec, and the task 164 note): web/README.md documents the
// `rule`, `source`, `hide` and `sort` parameters of `/conflicts` in its
// parameter table, beside `tab` and `page`.
import { describe, expect, it } from "vitest";
import { readWeb } from "./helpers/repo";

/** The first-column names of the `/conflicts` parameter table. */
function conflictsParams(): string[] {
  const lines = readWeb("README.md").split(/\r?\n/);
  const start = lines.findIndex((line) =>
    /^\|\s*`\/conflicts` parameter\s*\|/.test(line),
  );
  expect(start, "a `/conflicts` parameter table").toBeGreaterThanOrEqual(0);
  const names: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("|")) break;
    const name = /^\|\s*`([a-z_]+)`/.exec(line)?.[1];
    if (name !== undefined) names.push(name);
  }
  return names;
}

function tableText(): string {
  const lines = readWeb("README.md").split(/\r?\n/);
  const start = lines.findIndex((line) =>
    /^\|\s*`\/conflicts` parameter\s*\|/.test(line),
  );
  const rows: string[] = [];
  for (const line of lines.slice(start)) {
    if (!line.startsWith("|")) break;
    rows.push(line);
  }
  return rows.join("\n");
}

describe("spec: README documents the unmatched-list parameters", () => {
  it.each(["tab", "page", "rule", "source", "hide", "sort"])(
    "the /conflicts parameter table has a `%s` row",
    (name) => {
      expect(conflictsParams()).toContain(name);
    },
  );

  it("names the accepted values no_candidates and score", () => {
    expect(tableText()).toContain("no_candidates");
    expect(tableText()).toMatch(/`score`/);
  });
});
