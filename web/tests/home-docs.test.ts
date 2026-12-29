// @vitest-environment node
//
// Task 284: the documents of the home page and the screenshots of criterion
// 10. What the screenshots show is for the UX check.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readWeb, walkWeb, webPath } from "./helpers/repo";

/** The text under a heading that matches, up to the next one of its level. */
function section(text: string, title: RegExp): string {
  const lines = text.split("\n");
  const start = lines.findIndex(
    (line) => /^#+ /.test(line) && title.test(line),
  );
  if (start === -1) return "";
  const level = /^#+/.exec(lines[start]!)![0].length;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(
    (line) => (/^(#+) /.exec(line)?.[1]?.length ?? 99) <= level,
  );
  return rest.slice(0, end === -1 ? undefined : end).join("\n");
}

const row = (text: string, first: string): string =>
  text
    .split("\n")
    .find((line) => line.split("|")[1]?.trim() === `\`${first}\``) ?? "";

describe("web/README.md describes the home page", () => {
  it("the / row no longer says that it sends you to /cafes", () => {
    const pages = row(section(readWeb("README.md"), /what each page/i), "/");
    expect(pages).not.toBe("");
    expect(pages).not.toMatch(/nothing of its own|sends you|\/cafes/i);
  });

  it("the smoke table has the new rules", () => {
    const smoke = section(readWeb("README.md"), /smoke run/i);
    expect(row(smoke, "/")).not.toBe("");
    expect(row(smoke, "/")).not.toMatch(/\/cafes/);
    expect(smoke).toContain("/?q=quiet+cafe+with+outlets+in+Williamsburg");
  });

  it('"Home search" has the words, the ranking and what no info means', () => {
    const home = section(readWeb("README.md"), /home search/i);
    for (const word of [
      /quiet/i,
      /outlets/i,
      /wi-?fi/i,
      /laptop/i,
      /seat/i,
      /near me/i,
      /open now/i,
      /rank/i,
      /no info/i,
    ]) {
      expect(home).toMatch(word);
    }
  });
});

describe("task 332: the documents describe Show more", () => {
  const layout = () =>
    /^- \*\*Home \(`\/`\)[\s\S]*?(?=^- \*\*)/m.exec(
      section(readWeb("DESIGN.md"), /page layouts/i),
    )?.[0] ?? "";

  it("README's home search: Show more, and the limit of 200", () => {
    const home = section(readWeb("README.md"), /home search/i);
    expect(home).toMatch(/show more/i);
    // Not the 200 characters that are read of a search.
    expect(home).toMatch(/\b200\b(?!\s+characters)/);
  });

  it("DESIGN's home layout: Show more, no Previous and Next", () => {
    expect(layout()).toMatch(/show more/i);
    expect(layout()).not.toMatch(/\bPrevious\b|\bNext\b/);
  });
});

describe("task 334: the documents describe the good places to start", () => {
  it("README's home search says how the list is chosen", () => {
    const home = section(readWeb("README.md"), /home search/i);
    const about =
      home
        .split(/\n\s*\n/)
        .find((text) => /good places to start/i.test(text)) ?? "";
    expect(about).toMatch(/\b(?:12|twelve)\b/i);
    expect(about).toMatch(/\bchain\b/i);
    expect(about).toMatch(/\bneighborhoods?\b/i);
  });
});

describe("task 335: the documents describe the map beside the results", () => {
  it("README's home search: view=map, and a search map that is on a page", () => {
    const home = section(readWeb("README.md"), /home search/i);
    expect(home).toMatch(/view=map/);
    expect(home).not.toMatch(/not yet on a page/i);
  });

  it("DESIGN's home layout: the map from lg, and the Map and List links", () => {
    const home =
      /^- \*\*Home \(`\/`\)[\s\S]*?(?=^- \*\*)/m.exec(
        section(readWeb("DESIGN.md"), /page layouts/i),
      )?.[0] ?? "";
    expect(home).toMatch(/`lg`/);
    expect(home).toMatch(/"Map"/);
    expect(home).toMatch(/"List"/);
  });

  it("the screenshots have the phone's map view too", () => {
    expect(readWeb("design/home", "README.md")).toMatch(/view=map/);
    const phone = walkWeb("design", "home", "screenshots")
      .filter((file) => file.endsWith(".png"))
      .map((file) => readFileSync(webPath(file)))
      .filter((png) =>
        [1, 2, 3].some((scale) => png.readUInt32BE(16) === scale * 390),
      );
    // No search, the list and the map.
    expect(
      new Set(phone.map((png) => png.toString("base64"))).size,
    ).toBeGreaterThanOrEqual(3);
  });
});

describe("web/DESIGN.md describes the home page", () => {
  it("has a layout for it under Page layouts", () => {
    const layouts = section(readWeb("DESIGN.md"), /page layouts/i);
    expect(layouts).toMatch(/\bhome\b[^\n]*`\/`/i);
  });
});

describe("criterion 10: screenshots in web/design/home/", () => {
  const FOLDER = "design/home";
  const shots = () =>
    walkWeb(...FOLDER.split("/"), "screenshots").filter((file) =>
      file.endsWith(".png"),
    );

  it.each([390, 1440])("two different ones or more at %ipx", (width) => {
    const images = shots()
      .map((file) => readFileSync(webPath(file)))
      .filter(
        (png) =>
          png.toString("latin1", 1, 4) === "PNG" &&
          // One, two or three device pixels per CSS pixel.
          [1, 2, 3].some((scale) => png.readUInt32BE(16) === scale * width),
      )
      .map((png) => png.toString("base64"));
    expect(new Set(images).size).toBeGreaterThanOrEqual(2);
  });

  it("a README shows each of them", () => {
    const readme = readWeb(FOLDER, "README.md");
    expect(shots()).not.toEqual([]);
    for (const file of shots()) {
      expect(readme).toContain(`screenshots/${path.basename(file)}`);
    }
  });
});

describe("task 337: DESIGN.md describes the new cards and rows", () => {
  const bullet = (name: string): string =>
    (
      section(readWeb("DESIGN.md"), /search chips and results/i)
        .split(/^- /m)
        .find((part) => part.startsWith(`**${name}**`)) ?? ""
    ).replace(/\s+/g, " ");

  it.each(["Result card", "Result row"])("%s: the place line", (name) => {
    expect(bullet(name)).not.toBe("");
    expect(bullet(name)).toMatch(/neighborhood/i);
    expect(bullet(name)).not.toMatch(/address and borough/i);
  });

  it("unknown wishes no longer stand among a card's verdicts", () => {
    expect(bullet("Result card")).not.toMatch(/unknown ones included/i);
  });
});
