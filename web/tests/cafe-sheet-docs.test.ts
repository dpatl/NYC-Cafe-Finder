// @vitest-environment node
//
// Task 461: what the old cafe page leaves behind, what README.md and DESIGN.md
// say of the sheet at `/cafes/<id>`, and the eight screenshots of criterion 13.
// What the screenshots show is for the UX check.
//
// Replaces the document tests of tasks 311 and 312 (`cafe-page-docs.test.ts`).
// The pictures of the old page in design/cafe/ are a record and stay. The two
// rules of task 312 on images are kept at the end.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEMES } from "./helpers/design-css";
import { sizeOf } from "./helpers/image-size";
import { baseRef, git, lines, readWeb, walkWeb, webPath } from "./helpers/repo";
import { pageFile } from "./helpers/routes";

const oneLine = (text: string): string => text.replace(/\s+/g, " ");

/** The words of the page this replaces. */
const OLD_PAGE =
  /"Working here"|"Find it"|"Back to the search"|small map|No info yet|max-w-5xl/i;

/** What every description of the sheet names, as the sheet writes it. */
const PARTS = [
  /\bsheet\b/i,
  /directions/i,
  /website/i,
  /good to know/i,
  /not enough info yet/i,
  /\baddress\b/i,
  /\bhours\b/i,
  /\bphoto\b/i,
];

const rowsFor = (text: string, first: string): string[] =>
  text
    .split("\n")
    .filter((line) => line.split("|")[1]?.trim() === `\`${first}\``);

describe("the old page is gone", () => {
  it.each(["find-it", "working-here", "cafe-mini-map"])(
    "components/cafe/%s.tsx",
    (name) => {
      const file = webPath("src", "components", "cafe", `${name}.tsx`);
      expect(existsSync(file)).toBe(false);
    },
  );

  it.each(["cafe-photo", "opening-hours"])(
    "components/cafe/%s.tsx stays, for task 463",
    (name) => {
      const file = webPath("src", "components", "cafe", `${name}.tsx`);
      expect(existsSync(file)).toBe(true);
    },
  );

  it("PublicMap has no `focus` prop: only the small map used it", () => {
    const source = readWeb("src", "components", "map", "public-map.tsx");
    expect(source).not.toMatch(/\bfocus\?:/);
  });
});

describe("web/README.md", () => {
  /** The section with `/cafes/<id>` in its heading, not the owner's. */
  const section = () =>
    oneLine(
      readWeb("README.md")
        .split(/^## /m)
        .find((part) => /^.*`\/cafes\/<id>`/.test(part)) ?? "",
    );

  it("describes the sheet, and nothing of the page it replaced", () => {
    expect(rowsFor(readWeb("README.md"), "/cafes/<id>")).toHaveLength(1);
    for (const part of PARTS) expect(section()).toMatch(part);
    expect(section()).toMatch(/\bmap\b/i);
    expect(section()).not.toMatch(OLD_PAGE);
  });

  it("the smoke table says what /cafes/739 must show", () => {
    const readme = readWeb("README.md");
    const [row = ""] = rowsFor(readme, "/cafes/739");
    expect(row).not.toBe("");
    // The cell may go on in the next rows.
    const from = readme.slice(readme.indexOf(row)).split("\n").slice(0, 3);
    expect(from.join(" ")).toContain("Reports vary on outlets");
    expect(rowsFor(readme, "/cafes/999999")).toHaveLength(1);
  });

  it("the folder table names the folder both pages are in now", () => {
    const group = pageFile("/").replace(/page\.tsx$/, "");
    expect(group).not.toBe("src/app/");
    const rows = readWeb("README.md")
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .join("\n");
    expect(rows).toContain(`\`${group}`);
    expect(rows).not.toMatch(/`src\/app\/(?:page\.tsx|cafes\/\[id\]\/)`/);
  });
});

describe("web/DESIGN.md", () => {
  const design = () => readWeb("DESIGN.md");
  /** The bullet on `/cafes/<id>` under "Page layouts". */
  const layout = () => {
    const layouts =
      design()
        .split(/^## /m)
        .find((part) => /^page layouts/i.test(part)) ?? "";
    return oneLine(
      layouts
        .split(/^- (?=\*\*)/m)
        .find((part) => /^\*\*[^*]*`\/cafes\/<id>`/.test(part)) ?? "",
    );
  };

  it("Page layouts describes the sheet over the map, at both widths", () => {
    for (const part of PARTS) expect(layout()).toMatch(part);
    expect(layout()).toMatch(/\bmap\b/i);
    expect(layout()).toMatch(/\bhalf\b/i);
    expect(layout()).toMatch(/602/);
    expect(layout()).toMatch(/`wide`|900px|408px/);
    expect(layout()).not.toMatch(OLD_PAGE);
  });

  it("the shell rule says that an open cafe has none", () => {
    const start = design().indexOf("- The app shell (");
    expect(start).toBeGreaterThan(-1);
    const bullet = design()
      .slice(start)
      .split(/\n(?:- |\n)/)[0]!;
    expect(bullet).toContain("`/cafes/<id>`");
  });
});

describe("criterion 13: screenshots in web/design/v2-cafe/screenshots/", () => {
  const FOLDER = ["design", "v2-cafe", "screenshots"] as const;
  const shots = ["739", "2210"].flatMap((id) =>
    [
      [390, 844],
      [1440, 900],
    ].flatMap(([width, height]) =>
      THEMES.map((theme) => ({ id, width: width!, height: height!, theme })),
    ),
  );

  // The name is free, as long as it holds the three.
  it.each(shots)(
    "$id at $width in $theme: a WebP of one window, at most 300 KB",
    ({ id, width, height, theme }) => {
      const found = walkWeb(...FOLDER).filter((file) => {
        const words = file.split("/").at(-1)!.split(/[-_.]/);
        return [id, String(width), theme].every((word) => words.includes(word));
      });
      expect(found).toHaveLength(1);
      const image = readFileSync(webPath(found[0]!));
      expect(image.toString("latin1", 8, 12)).toBe("WEBP");
      expect(image.length).toBeLessThanOrEqual(300_000);
      const size = sizeOf(image);
      expect([1, 2, 3].map((x) => `${width * x} x ${height * x}`)).toContain(
        `${size?.width} x ${size?.height}`,
      );
    },
  );

  it("they are eight different pictures", () => {
    const bytes = walkWeb(...FOLDER).map((file) =>
      readFileSync(webPath(file)).toString("base64"),
    );
    expect(new Set(bytes).size).toBeGreaterThanOrEqual(8);
    expect(new Set(bytes).size).toBe(bytes.length);
  });
});

describe("task 312: images", () => {
  it("criterion 8: Next.js has no images setting", () => {
    expect(readWeb("next.config.ts")).not.toMatch(/\bimages\b/);
  });

  it.skipIf(baseRef() === null)(
    "criterion 8: git has no image file outside web/design/",
    () => {
      const files = lines(
        git("ls-files", "--cached", "--others", "--exclude-standard", "web"),
      );
      expect(files.length).toBeGreaterThan(100);
      expect(
        files.filter(
          (file) =>
            /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|heic)$/i.test(file) &&
            !file.startsWith("web/design/"),
        ),
      ).toEqual([]);
    },
  );
});
