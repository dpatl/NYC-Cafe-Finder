// @vitest-environment node
//
// Task 311: the documents of the public cafe page and the screenshots of
// criterion 10. What the screenshots show is for the UX check.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readWeb, walkWeb, webPath } from "./helpers/repo";

const rowsFor = (text: string, first: string): string[] =>
  text
    .split("\n")
    .filter((line) => line.split("|")[1]?.trim() === `\`${first}\``);

describe("web/README.md", () => {
  it("the page table has a row for /cafes/<id>", () => {
    expect(rowsFor(readWeb("README.md"), "/cafes/<id>")).toHaveLength(1);
  });

  it("the smoke table says what /cafes/739 must show now", () => {
    const readme = readWeb("README.md");
    const [row = ""] = rowsFor(readme, "/cafes/739");
    // The cell may go on in the next row.
    const from = readme.slice(readme.indexOf(row)).split("\n").slice(0, 2);
    expect(from.join(" ")).toContain("Reports vary on outlets");
    expect(rowsFor(readme, "/cafes/999999")).toHaveLength(1);
  });

  it("has a section on the page", () => {
    expect(readWeb("README.md")).toMatch(/^##+ .*public cafe page/im);
  });

  it("no longer says that /cafes/<id> redirects", () => {
    const readme = readWeb("README.md");
    expect(readme).not.toMatch(/`\/cafes\/<id>`\s+redirects/i);
    expect(readme).not.toMatch(/temporary redirect/i);
    const [files = ""] = rowsFor(readme, "src/app/cafes/[id]/");
    expect(files).not.toBe("");
    expect(files).not.toMatch(/redirect/i);
  });
});

describe("web/DESIGN.md", () => {
  it('has "Public cafe page" under Page layouts', () => {
    const layouts = readWeb("DESIGN.md").split(/^## /m);
    const section = layouts.find((part) => /^page layouts/i.test(part)) ?? "";
    expect(section).toMatch(/public cafe page/i);
  });
});

describe("criterion 10: screenshots in web/design/cafe/", () => {
  const shots = () =>
    walkWeb("design", "cafe").filter((file) => file.endsWith(".png"));

  // /cafes/417, /cafes/611, /cafes/2210 and /cafes/163.
  it.each([390, 1440])("four different ones or more at %ipx", (width) => {
    const images = shots()
      .map((file) => readFileSync(webPath(file)))
      .filter(
        (png) =>
          png.toString("latin1", 1, 4) === "PNG" &&
          // One, two or three device pixels per CSS pixel.
          [1, 2, 3].some((scale) => png.readUInt32BE(16) === scale * width),
      )
      .map((png) => png.toString("base64"));
    expect(new Set(images).size).toBeGreaterThanOrEqual(4);
  });

  it("a README shows each of them and names the four cafes", () => {
    const readme = readWeb("design", "cafe", "README.md");
    expect(shots()).not.toEqual([]);
    for (const file of shots()) {
      expect(readme).toContain(path.basename(file));
    }
    for (const id of [417, 611, 2210, 163]) {
      expect(readme).toContain(`/cafes/${id}`);
    }
  });
});
