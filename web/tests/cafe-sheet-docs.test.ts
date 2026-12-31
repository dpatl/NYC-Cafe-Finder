// @vitest-environment node
//
// Task 461: what the old cafe page leaves behind, what README.md and DESIGN.md
// say of the sheet at `/cafes/<id>`, and the eight screenshots of criterion 13.
// What the screenshots show is for the UX check.
//
// Amended by task 463: both documents name the summary, likes and complaints and
// the new photo, eight more screenshots, and the photo and hours components may
// be renamed or merged (they were kept for that task).
//
// Amended by task 464: both documents name the suggested cafes, README.md says
// where their rule is, and the screenshots of 2210 are new ones.
//
// Replaces the document tests of tasks 311 and 312 (`cafe-page-docs.test.ts`).
// The pictures of the old page in design/cafe/ are a record and stay. The two
// rules of task 312 on images are kept at the end.
import { createHash } from "node:crypto";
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
  // Task 463.
  /\bsummary\b/i,
  /What people like/,
  /What people complain about/,
  /Not enough info yet for a summary\./,
  // Task 464.
  /Work-friendly cafes nearby/,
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
    expect(section(), "the photo's old crop").not.toMatch(/3:2/);
  });

  it("says which cafes are suggested, and where the rule is (task 464)", () => {
    const readme = oneLine(readWeb("README.md"));
    expect(readme).toContain("nearbyWorkCafes");
    expect(readme).toMatch(/1,600 ?m\b|1\.6 ?km\b/);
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
    expect(layout()).toMatch(/\b150px/);
    expect(layout()).toMatch(/\b212px/);
    expect(layout(), "the photo's old crop").not.toMatch(/3:2/);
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

// Task 462, criterion 10: the rules are written where the sheet is described.
describe("the history and focus rules (task 462)", () => {
  /** The section of a document under a heading of the second level. */
  const under = (file: string, title: RegExp) =>
    oneLine(
      readWeb(file)
        .split(/^## /m)
        .find((part) => title.test(part.split("\n")[0]!)) ?? "",
    );
  const sentences = (text: string) => text.split(/(?<=[.:;])\s/);
  const readmeSheet = () => under("README.md", /`\/cafes\/<id>`/);
  const designSheet = () =>
    `${under("DESIGN.md", /^floating sheet/i)} ${under("DESIGN.md", /^page layouts/i)}`;

  it("README: what Back, Close and Forward do", () => {
    const text = readmeSheet();
    for (const word of [
      /\bBack\b/,
      /\bClose\b/,
      /\bForward\b/,
      /\bhistory\b/i,
    ]) {
      expect(text).toMatch(word);
    }
    // One cafe to another.
    expect(sentences(text).some((each) => /\breplaces?\b/i.test(each))).toBe(
      true,
    );
    // An address opened directly.
    expect(text).toMatch(
      /\bdirect(?:ly)?\b[^.]*\bClose\b|\bClose\b[^.]*\bdirect/i,
    );
    expect(text).toMatch(/scroll/i);
  });

  it("README no longer says that the map stays at the cafe", () => {
    const home = under("README.md", /^home search/i);
    expect(home).not.toMatch(/the map stays where the cafe is/i);
    expect(home).not.toMatch(/the map as they are/i);
  });

  it.each([
    ["README.md", readmeSheet],
    ["DESIGN.md", designSheet],
  ])("%s: Escape, and where the focus goes", (_file, text) => {
    expect(text()).toMatch(/\bEsc(?:ape)?\b/);
    const onFocus = sentences(text()).filter((each) => /\bfocus/i.test(each));
    expect(
      onFocus.some((each) => /`h1`|\bname\b/i.test(each)),
      "opening moves the focus to the h1",
    ).toBe(true);
    expect(
      onFocus.some((each) => /\brow\b/i.test(each) && /heading/i.test(each)),
      "Close and Back move it to the row, else the heading",
    ).toBe(true);
  });

  it("DESIGN.md: Close and Back restore the list", () => {
    const text = under("DESIGN.md", /^page layouts/i);
    expect(
      sentences(text).some(
        (each) => /\bBack\b(?! to)/.test(each) && /\bClose\b/.test(each),
      ),
    ).toBe(true);
  });
});

// The last two are criterion 11 of task 463: `cafe-608-390-light.webp`, and
// `cafe-photo-hours-390-light.webp` for the made-up cafe with both.
describe("criterion 13: screenshots in web/design/v2-cafe/screenshots/", () => {
  const FOLDER = ["design", "v2-cafe", "screenshots"] as const;
  const shots = ["739", "2210", "608", "photo-hours"].flatMap((id) =>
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
        return [...id.split("-"), String(width), theme].every((word) =>
          words.includes(word),
        );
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

  // Task 464, criterion 10: those of task 463, without the suggestions.
  it("those of 2210 are not the old ones", () => {
    const OLD = [
      "2cc84abbc8187bc589ed2d16b6e08911582e0f7bd06ddee880ffb00201d82c84",
      "f4be998ccea4fbeee3eb1127a43dda793926c7c00a70a72e84187968fa25524b",
      "067f5e32dcfc6e9ac5fcd2d7b7af9322ae3f5de7b4a81a50211e6b3caa559a9a",
      "a6e7925c200cdf69c4ac8c307ef099e4e190df993f633d51bd4143483c672fd2",
    ];
    const old = walkWeb(...FOLDER).filter((file) =>
      OLD.includes(
        createHash("sha256")
          .update(readFileSync(webPath(file)))
          .digest("hex"),
      ),
    );
    expect(old).toEqual([]);
  });

  it("they are sixteen different pictures", () => {
    const bytes = walkWeb(...FOLDER).map((file) =>
      readFileSync(webPath(file)).toString("base64"),
    );
    expect(new Set(bytes).size).toBeGreaterThanOrEqual(16);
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
