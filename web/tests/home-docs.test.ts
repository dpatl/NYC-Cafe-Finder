// @vitest-environment node
//
// Task 452: what the home page leaves behind and what is written about it: the
// old components are gone, README.md and DESIGN.md describe the map-first home,
// and the four screenshots of criterion 11 are there. What the screenshots show
// is for the UX check.
//
// Replaces the document tests of tasks 284, 332, 334, 335 and 337. The pictures
// of the old page in design/home/ are a record and stay.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { THEMES } from "./helpers/design-css";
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

const oneLine = (text: string): string => text.replace(/\s+/g, " ");

/** Task 457: what the list offers when few or no cafes are in view. */
const WAYS_ON = [
  /no matches here/i,
  /show the nearest/i,
  /"Drop /,
  /clear all/i,
  /back to new york cafes/i,
];
const OLD_WAYS = /try zooming out|show all cafes|links to all cafes/i;

describe("the old home components are gone", () => {
  /** The files of `src/` that a file imports, by path or by the `@/` alias. */
  function importsOf(file: string): string[] {
    return [
      ...readWeb(file).matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g),
    ].flatMap(([, name]) => {
      const base = name!.startsWith("@/")
        ? path.posix.join("src", name!.slice(2))
        : name!.startsWith(".")
          ? path.posix.join(path.posix.dirname(file), name!)
          : null;
      if (base === null) return [];
      return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].filter(
        (each) => /\.\w+$/.test(each) && existsSync(webPath(each)),
      );
    });
  }

  it("every file of components/search/ and components/home/ is on some page", () => {
    const used = new Set<string>();
    const visit = (file: string): void => {
      if (used.has(file)) return;
      used.add(file);
      if (/\.tsx?$/.test(file)) importsOf(file).forEach(visit);
    };
    walkWeb("src", "app")
      .filter((file) => file.endsWith(".tsx"))
      .forEach(visit);
    expect(used).toContain("src/components/home/home-view.tsx");
    const unused = ["search", "home"]
      .flatMap((folder) => walkWeb("src", "components", folder))
      .filter((file) => !/\.test\.tsx?$/.test(file) && !used.has(file));
    expect(unused).toEqual([]);
  });

  it("home-view.tsx is a client component without server code", () => {
    const source = readWeb("src/components/home/home-view.tsx");
    const first = source
      .split(/\r?\n/)
      .find((line) => line.trim() !== "" && !line.trim().startsWith("//"));
    expect(first?.trim()).toMatch(/^["']use client["'];?$/);
    expect(source).not.toMatch(
      /from ["'](?:@\/lib\/data|@\/lib\/map\/map|maplibre-gl)["']/,
    );
  });
});

describe("web/README.md describes the map-first home", () => {
  const home = () => oneLine(section(readWeb("README.md"), /^#+ home search/i));

  it("the words, the ranking and what does nothing yet", () => {
    for (const word of [
      /quiet/i,
      /outlets/i,
      /wi-?fi/i,
      /laptop/i,
      /seat/i,
      /near me/i,
      /open now/i,
      // Task 455: they filter (was: rank).
      /confirmed/i,
    ]) {
      expect(home()).toMatch(word);
    }
  });

  it("the map, the sheet, and old links", () => {
    expect(home()).toMatch(/\bmap\b/i);
    expect(home()).toMatch(/\b(?:sheet|panel)\b/i);
    expect(home()).toMatch(/view|page=/);
  });

  it("the filter chips and their address (task 455)", () => {
    expect(home()).toMatch(/\bchips?\b/i);
    expect(home()).toMatch(/with=/);
    expect(home()).toMatch(/opening hours/i);
    expect(home()).not.toMatch(
      /wishes only rank|open now[^|]*\| read, not used/i,
    );
  });

  it("Near me: when it asks, and where the location stays (task 458)", () => {
    expect(home()).not.toMatch(/near me[^|]*\|\s*not used yet/i);
    // Not on load: only by the chip or a search.
    expect(home()).toMatch(/near me/i);
    expect(home()).toMatch(
      /\bonly (?:then|when|after|by|if)\b|on (?:page )?load/i,
    );
    expect(home()).toMatch(/you are here|\bdot\b/i);
    expect(home()).toMatch(/neighbou?rhood instead/i);
    // Moving the map there loads the tiles of that area from another server.
    expect(home()).toMatch(/OpenFreeMap/);
    expect(home()).toMatch(/\btiles\b/i);
    for (const place of [/address/i, /storage/i, /cookie/i, /\blogs?\b/i]) {
      expect(home()).toMatch(place);
    }
  });

  it("the list follows the map, 30 rows at a time (task 453)", () => {
    expect(home()).toMatch(/\bin view\b/i);
    expect(home()).toMatch(/show 30 more/i);
    expect(home()).not.toMatch(/does not follow the map|at most 100 rows/i);
  });

  it("few or no cafes in view (task 457)", () => {
    for (const word of WAYS_ON) expect(home()).toMatch(word);
    expect(home()).not.toMatch(OLD_WAYS);
  });

  it("nothing of the page it replaced", () => {
    expect(home()).not.toMatch(
      /show more|good places to start|stops at 200|no info|search-map\.tsx|a chip that removes it/i,
    );
  });

  it("the smoke table has the rules of the script", () => {
    const smoke = section(readWeb("README.md"), /smoke run/i);
    for (const page of [
      "/",
      "/?q=quiet+cafe+with+outlets+in+Williamsburg",
      "/?with=wifi",
      "/?view=map&page=2",
    ]) {
      expect(smoke).toContain(`\`${page}\``);
    }
    expect(smoke).not.toMatch(/Remove Quiet|No info on/);
  });
});

describe("web/DESIGN.md describes the map-first home", () => {
  const layout = () =>
    oneLine(
      /^- \*\*Home \(`\/`\)[\s\S]*?(?=^- \*\*)/m.exec(
        section(readWeb("DESIGN.md"), /page layouts/i),
      )?.[0] ?? "",
    );

  it("the home layout: map, search bar, sheet and panel", () => {
    for (const word of [
      /\bmap\b/i,
      /\bsearch b(?:ar|ox)\b/i,
      /`?\bSheet\b/i,
      /`wide`|900px/,
      /\bOwner\b/,
      /cafes nearby/i,
    ]) {
      expect(layout()).toMatch(word);
    }
    expect(layout()).not.toMatch(
      /show more|good places to start|view=map|two equal columns|sticky/i,
    );
  });

  it("the row of chips and the header of a filtered list (task 455)", () => {
    expect(layout()).toMatch(/\bchips?\b/i);
    expect(layout()).toMatch(/\bN matches\b/);
    expect(layout()).toMatch(/confirmed/i);
    expect(readWeb("DESIGN.md")).not.toMatch(
      /"Near me" and\s+"Open now" \(one shared line/,
    );
  });

  it("the Near me chip and its dot (task 458)", () => {
    const design = oneLine(readWeb("DESIGN.md"));
    expect(design).toMatch(/you are here|location dot/i);
    // Its note on the list is gone.
    expect(design).not.toMatch(/left out, "Near me", and negated words/);
  });

  it("the list follows the map, 30 rows at a time (task 453)", () => {
    expect(layout()).toMatch(/\bin view\b/i);
    expect(layout()).toMatch(/show 30 more/i);
    expect(layout()).not.toMatch(/best 100/i);
  });

  it("few or no cafes in view (task 457)", () => {
    for (const word of WAYS_ON) expect(layout()).toMatch(word);
    expect(layout()).not.toMatch(OLD_WAYS);
  });

  it("the shell rule says that the map page has none", () => {
    const design = readWeb("DESIGN.md");
    const start = design.indexOf("- The app shell (");
    expect(start).toBeGreaterThan(-1);
    const bullet = design.slice(start).split(/\n(?:- |\n)/)[0]!;
    expect(bullet).toMatch(/`\/`|\bhome\b/i);
  });

  it("the removed parts are no longer described", () => {
    expect(readWeb("DESIGN.md")).not.toMatch(
      /\*\*Result (?:card|row)\*\*|search-map\.tsx|"Your filters"/,
    );
  });
});

describe("criterion 11: screenshots of / in web/design/v2-home/", () => {
  /** Width and height of a PNG or WebP, or null. */
  function sizeOf(file: Buffer): { width: number; height: number } | null {
    if (file.toString("latin1", 1, 4) === "PNG") {
      return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
    }
    if (file.toString("latin1", 8, 12) !== "WEBP") return null;
    switch (file.toString("latin1", 12, 16)) {
      case "VP8X":
        return {
          width: file.readUIntLE(24, 3) + 1,
          height: file.readUIntLE(27, 3) + 1,
        };
      case "VP8L": {
        const bits = file.readUInt32LE(21);
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1,
        };
      }
      default:
        return {
          width: file.readUInt16LE(26) & 0x3fff,
          height: file.readUInt16LE(28) & 0x3fff,
        };
    }
  }

  const shots = [
    [390, 844],
    [1440, 900],
  ].flatMap(([width, height]) =>
    THEMES.map((theme) => ({ width: width!, height: height!, theme })),
  );

  it.each(shots)(
    "home-$width-$theme: one window, at 1x to 3x",
    ({ width, height, theme }) => {
      const found = walkWeb("design", "v2-home", "screenshots").filter((file) =>
        new RegExp(`/home-${width}-${theme}\\.(?:png|webp)$`).test(file),
      );
      expect(found).toHaveLength(1);
      const size = sizeOf(readFileSync(webPath(found[0]!)));
      expect([1, 2, 3].map((x) => `${width * x} x ${height * x}`)).toContain(
        `${size?.width} x ${size?.height}`,
      );
    },
  );

  it("they are four different pictures", () => {
    const files = walkWeb("design", "v2-home", "screenshots");
    const bytes = files.map((file) =>
      readFileSync(webPath(file)).toString("base64"),
    );
    expect(new Set(bytes).size).toBeGreaterThanOrEqual(4);
    expect(new Set(bytes).size).toBe(files.length);
  });
});
