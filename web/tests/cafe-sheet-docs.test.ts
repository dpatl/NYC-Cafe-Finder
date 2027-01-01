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

  // Task 465, criterion 9: every one shows the map, so all are taken again with
  // the open cafe's name and ring and the other cafes as dots. These are the
  // files of tasks 463 and 464.
  it("none is from before the name under the pin (task 465)", () => {
    const OLD = new Set([
      "b77d9d202c0f29e0934cdb3dacbcb9792c9828037ad54a83c869de73126e9804",
      "3d43f057870eb03ddcf254c781c8493f1cc29e821840f6f389692bab9c82e0af",
      "1d8a42d2e5e55ae4e0c865d52ef9203997192245c101c7b1fdf3c21d0c782c6b",
      "3c9f3aa8fca00e50ec15ca0d97225f0b3d3e9c3027791f7a52814d2e7907a894",
      "f1092c90a780543e4ae2f24e5b8e201a9bf679d058a452a18dddee9bbee78332",
      "7a168b1bc1afce0136f49bdd831b04ddaaba3b79af0eb626a201c5b756fe8945",
      "38f580e5c7568395f80715d92ffee5b345a87682456a5b5c972212e75527852f",
      "aa305e3783f971aa6c83b99015c90ad83a0890df8002ff784f86e69173d5c1a1",
      "a34acf01abfb73cc0b8759e1c68f0e4b58d5728b155b947a2a77ae21cc7cc451",
      "c0c557010d4b002e595926476482306b64d79965a4ef93dfd3f9c4f6458c8e48",
      "fffe42fd3d01232efa95060cc25dd591574311eb475ce77183abcf8a429f3d84",
      "6324872086f3794d4c409ba4c28a6a98ad063944bbea803385f36133a94d6fc6",
      "0a741c9b49e2ec3234a65076becc38c63bffc33d7db2936429cb5f365db85600",
      "c4c1e2d33e6a827cea8dea4d04f4a6bbc0237240607905160f57a78ef5d00abc",
      "371c4ca94d12d3346707910e22d2d5c7458d16bfbd9cda069e72fc0afcafa267",
      "335482199ab54be84cd5aa5c9624c8e9e6a4768a386a33ba9a53980ca9d21364",
    ]);
    const old = walkWeb(...FOLDER).filter((file) =>
      OLD.has(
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
