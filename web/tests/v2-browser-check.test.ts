// @vitest-environment node
//
// Task 415: the record of the real-browser check of design system v2, in
// web/design/v2/. The check itself is run by hand; these tests read what was
// committed: no browser, no network, no database.
//
// The README's format (wording around it is free; extra columns are allowed):
// - a line "Date: 2026-12-30" and a line "Commit: <7 to 40 hex digits>";
// - a results table: Page | Width | Theme | Result | Sideways scroll | Note.
//   Result starts with "Pass" or "Fixed"; anything else needs a reason in Note.
//   Sideways scroll is "No";
// - a parts table: Part | Theme | Width | Expected height | Measured height |
//   Expected radius | Measured radius | Expected text | Measured text |
//   Expected background | Measured background. Radius is the one drawn, so a
//   pill has half its height, not the huge number the browser computes;
// - a contrast table: Theme | Lowest normal text | Lowest large text;
// - a heading with "axe", and under it "Serious or critical contrast issues
//   open: 0" or "axe could not run: <reason>";
// - a heading with "Differences", and under it a table Difference | Outcome |
//   Reason (Outcome "Fixed" or "Left", and a reason when left), or "None found".
//
// Criterion 6 belongs to each fix. Criterion 7's sweep, lint and typecheck have
// checks of their own.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rootVariables, THEMES, type Theme } from "./helpers/design-css";
import {
  markdownImages,
  markdownLinks,
  markdownSection,
  plain,
  shownMarkdown,
} from "./helpers/mood-board";
import { git, gitStatus, readWeb, webPath } from "./helpers/repo";
import { pngSize, realDate } from "./helpers/v2-mockups";

const FOLDER = "design/v2";
const PAGES = [
  "/admin/design",
  "/",
  "/cafes/739",
  "/cafes",
  "/admin/cafes/739",
  "/conflicts",
  "/explore",
  "/map",
];
const WIDTHS = [390, 1440];
const SHOTS = ["admin-design", "home"].flatMap((page) =>
  WIDTHS.flatMap((width) =>
    THEMES.map((theme) => ({ name: `${page}-${width}-${theme}`, width })),
  ),
);
const MAX_BYTES = 4_000_000;

// ---------- Reading the README ----------

/** One table row: cell text by lower-case column name. */
type Row = Record<string, string>;

/** A cell without code marks, bold, or the address of a link. */
const cellText = (cell: string): string =>
  plain(
    cell
      .replace(/\\\|/g, "|")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[`*]/g, ""),
  );

const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map(cellText);

/** The rows of every table that has all these columns, in order. */
function tableRows(markdown: string, columns: readonly string[]): Row[] {
  const rows = shownMarkdown(markdown).split("\n");
  const found: Row[] = [];
  rows.forEach((line, at) => {
    if (!/^\s*\|?(\s*:?-+:?\s*\|)+\s*(:?-+:?\s*)?$/.test(line)) return;
    const names = cellsOf(rows[at - 1] ?? "").map((name) => name.toLowerCase());
    if (!columns.every((column) => names.includes(column))) return;
    for (const row of rows.slice(at + 1)) {
      if (!row.includes("|")) break;
      const cells = cellsOf(row);
      found.push(
        Object.fromEntries(names.map((name, i) => [name, cells[i] ?? ""])),
      );
    }
  });
  return found;
}

const NUMBER = /^(\d+(?:\.\d+)?)\s*(?:px|:\s*1)?(?:\s*\(.*\))?$/i;
const number = (cell = ""): number =>
  Number.parseFloat(NUMBER.exec(cell)?.[1] ?? "NaN");

/** "390", "390px" and "390 x 844" are 390. */
const widthOf = (cell = ""): number =>
  number(cell.replace(/\s*[x\u00d7]\s*\d+(px)?$/i, ""));

/** An opaque colour as "#rrggbb", or null. */
function hex(cell = ""): string | null {
  const value = cell.toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(value)) return value;
  const rgb = /^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/.exec(value);
  if (rgb === null) return null;
  const parts = rgb.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return null;
  return `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/** Three words or more, and not a note to come back later. */
const isReason = (text = ""): boolean =>
  (text.match(/[\p{L}\p{N}]{2,}/gu) ?? []).length >= 3 &&
  !/\b(tbd|todo|to do|fill in)\b/i.test(text);

// ---------- The checks: each returns what is wrong ----------

function headProblems(markdown: string, now = Date.now()): string[] {
  const text = shownMarkdown(markdown).replace(/[`*]/g, "");
  const date = /^\W*date(?: checked)?:\s*(\S+)/im.exec(text)?.[1] ?? "";
  const day = realDate(date.replace(/[.,;]$/, ""));
  const problems: string[] = [];
  if (day === null) problems.push("no real date");
  else if (day < Date.parse("2026-12-30") || day > now + 86_400_000) {
    problems.push(`date ${date} is before the task or in the future`);
  }
  if (
    !/^\W*commit(?: checked)?:\s*\[?[0-9a-f]{7,40}(?![0-9a-z])/im.test(text)
  ) {
    problems.push("no commit");
  }
  return problems;
}

const RESULT_COLUMNS = ["page", "width", "theme", "result", "note"];
const SCROLL = "sideways scroll";

function resultProblems(markdown: string): string[] {
  const rows = tableRows(markdown, RESULT_COLUMNS);
  const keys = rows.map(
    (row) =>
      `${row.page} ${widthOf(row.width)} ${(row.theme ?? "").toLowerCase()}`,
  );
  const wanted = PAGES.flatMap((page) =>
    WIDTHS.flatMap((width) =>
      THEMES.map((theme) => `${page} ${width} ${theme}`),
    ),
  );
  const problems = [
    ...wanted
      .filter((key) => !keys.includes(key))
      .map((key) => `missing: ${key}`),
    ...keys
      .filter((key) => !wanted.includes(key))
      .map((key) => `unknown: ${key}`),
    ...keys
      .filter((key, i) => keys.indexOf(key) !== i)
      .map((key) => `twice: ${key}`),
  ];
  rows.forEach((row, i) => {
    const result = row.result ?? "";
    const good =
      /^(pass(ed)?|fixed)\b/i.test(result) &&
      !/\b(fail\w*|left|open|not|except|but)\b/i.test(result);
    if (!good && !isReason(row.note)) {
      problems.push(`"${result}" without a reason: ${keys[i]}`);
    }
  });
  return problems;
}

/** No reason excuses a page that scrolls sideways. */
function scrollProblems(markdown: string): string[] {
  const rows = tableRows(markdown, [...RESULT_COLUMNS, SCROLL]);
  if (rows.length === 0) return [`no results table with "${SCROLL}"`];
  return rows
    .filter((row) => !/^(no|none|0(\s*px)?)$/i.test(row[SCROLL] ?? ""))
    .map(
      (row) => `${row.page} ${row.width} ${row.theme}: "${row[SCROLL] ?? ""}"`,
    );
}

/** What b.css draws, where it draws the same part. Colours are its tokens. */
const PARTS: Record<
  string,
  {
    height?: (width: number) => number[];
    radius: (width: number, height: number) => number;
    text: string;
    background: string[];
  }
> = {
  // The chip that is off.
  chip: {
    height: () => [36],
    radius: () => 18,
    text: "--card-foreground",
    background: ["--card"],
  },
  // The size used in a row.
  "fact icon": {
    height: () => [22],
    radius: () => 11,
    text: "--primary-foreground",
    background: ["--primary"],
  },
  // A row whose text is no taller than its picture. b.css has 82 on a desktop.
  row: {
    height: (width) => (width === 390 ? [84] : [84, 82]),
    radius: () => 20,
    text: "--card-foreground",
    background: ["--card"],
  },
  // Its height depends on what it holds.
  sheet: {
    radius: (width) => (width === 390 ? 30 : 28),
    text: "--foreground",
    background: ["--background", "--card"],
  },
  // The main button, size "touch".
  button: {
    height: () => [46],
    radius: () => 23,
    text: "--primary-foreground",
    background: ["--primary"],
  },
  // b.css draws only a search box, so the height is the README's to give.
  input: {
    radius: (_width, height) => height / 2,
    text: "--foreground",
    background: ["--background", "--card"],
  },
};

const PART_COLUMNS = [
  "part",
  "theme",
  "width",
  ...["height", "radius", "text", "background"].flatMap((what) => [
    `expected ${what}`,
    `measured ${what}`,
  ]),
];

function partProblems(markdown: string, mockupCss: string): string[] {
  const rows = tableRows(markdown, PART_COLUMNS);
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const name = (row.part ?? "").toLowerCase();
    const theme = (row.theme ?? "").toLowerCase() as Theme;
    const width = widthOf(row.width);
    const key = `${name} ${theme} ${width}`;
    const say = (problem: string) => problems.push(`${key}: ${problem}`);
    const part = Object.hasOwn(PARTS, name) ? PARTS[name] : undefined;
    if (!part || !THEMES.includes(theme) || !WIDTHS.includes(width)) {
      say("unknown part, theme or width");
      continue;
    }
    if (seen.has(key)) say("twice");
    seen.add(key);

    for (const what of ["height", "radius"]) {
      const expected = number(row[`expected ${what}`]);
      const measured = number(row[`measured ${what}`]);
      if (!(expected > 0) || !(measured > 0)) say(`${what} is not a number`);
      else if (Math.abs(expected - measured) > 1 + 1e-9) {
        say(`${what} ${measured}, expected ${expected}`);
      }
    }
    const height = number(row["expected height"]);
    const heights = part.height?.(width);
    if (heights && !heights.includes(height)) {
      say(`the mockup's height is ${heights.join(" or ")}`);
    }
    const radius = part.radius(width, height);
    if (number(row["expected radius"]) !== radius) {
      say(`the mockup's radius is ${radius}`);
    }

    const tokens = rootVariables(mockupCss, theme);
    for (const [what, names] of [
      ["text", [part.text]],
      ["background", part.background],
    ] as const) {
      const expected = hex(row[`expected ${what}`]);
      const measured = hex(row[`measured ${what}`]);
      if (expected === null || measured === null) {
        say(`${what} is not a colour`);
        continue;
      }
      if (expected !== measured) say(`${what} ${measured}, not ${expected}`);
      if (!names.some((token) => tokens.get(token) === expected)) {
        say(`${what} ${expected} is not the mockup's ${names.join(" or ")}`);
      }
    }
  }
  for (const name of Object.keys(PARTS)) {
    for (const theme of THEMES) {
      if (![...seen].some((key) => key.startsWith(`${name} ${theme} `))) {
        problems.push(`missing: ${name} ${theme}`);
      }
    }
  }
  return problems;
}

function contrastProblems(markdown: string): string[] {
  const rows = tableRows(markdown, [
    "theme",
    "lowest normal text",
    "lowest large text",
  ]);
  return THEMES.flatMap((theme) => {
    const own = rows.filter((row) => row.theme?.toLowerCase() === theme);
    if (own.length !== 1) return [`${theme}: ${own.length} rows, not 1`];
    return (
      [
        ["lowest normal text", 4.5],
        ["lowest large text", 3],
      ] as const
    )
      .filter(([column, least]) => {
        const ratio = number(own[0]?.[column]);
        return !(ratio >= least && ratio <= 21);
      })
      .map(([column]) => `${theme}: ${column} "${own[0]?.[column] ?? ""}"`);
  });
}

function axeProblems(markdown: string): string[] {
  const text = plain(
    (markdownSection(markdown, /\baxe\b/i) ?? "").replace(/[`*]/g, ""),
  );
  const open = /serious or critical contrast issues open:\s*(\w+)/i.exec(text);
  if (open) {
    return /^(0|none|no)$/i.test(open[1] ?? "") ? [] : ["issues are open"];
  }
  const failed = /\baxe could not run:\s*(.+)/i.exec(text);
  return isReason(failed?.[1]) ? [] : ["no axe result and no reason"];
}

function differenceProblems(markdown: string): string[] {
  const text = markdownSection(markdown, /\bdifferences\b/i);
  if (text === null) return ['no "Differences" section'];
  const rows = tableRows(text, ["difference", "outcome", "reason"]);
  if (rows.length === 0) {
    return /\bnone found\b/i.test(text) ? [] : ['no table and no "None found"'];
  }
  return rows
    .filter(
      (row) =>
        !row.difference ||
        !(
          /^fixed\b/i.test(row.outcome ?? "") ||
          (/^left\b/i.test(row.outcome ?? "") && isReason(row.reason))
        ),
    )
    .map((row) => `"${row.difference ?? ""}": "${row.outcome ?? ""}"`);
}

// ---------- Pictures ----------

/** Pixel width from the header of a whole PNG, JPEG or WebP file, or null. */
function imageWidth(file: Buffer): { type: string; width: number } | null {
  const png = pngSize(file);
  if (png) return { type: "png", width: png.width };
  if (file.length < 30) return null;
  if (
    file.toString("latin1", 0, 4) === "RIFF" &&
    file.toString("latin1", 8, 12) === "WEBP" &&
    file.readUInt32LE(4) + 8 <= file.length
  ) {
    const kind = file.toString("latin1", 12, 16);
    if (kind === "VP8X") {
      return { type: "webp", width: file.readUIntLE(24, 3) + 1 };
    }
    if (kind === "VP8L") {
      return { type: "webp", width: (file.readUInt16LE(21) & 0x3fff) + 1 };
    }
    if (kind === "VP8 ") {
      return { type: "webp", width: file.readUInt16LE(26) & 0x3fff };
    }
    return null;
  }
  if (file.readUInt16BE(0) !== 0xffd8) return null;
  if (file.readUInt16BE(file.length - 2) !== 0xffd9) return null;
  let at = 2;
  while (at + 9 <= file.length && file[at] === 0xff) {
    const marker = file[at + 1] ?? 0;
    // Start of frame: C0 to CF without the tables C4, C8 and CC.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return { type: "jpeg", width: file.readUInt16BE(at + 7) };
    at += 2 + file.readUInt16BE(at + 2);
  }
  return null;
}

function shotProblem(name: string, width: number, file: Buffer): string | null {
  const image = imageWidth(file);
  if (image === null) return `${name} is not a whole PNG, JPEG or WebP`;
  const type = name.split(".").pop()?.replace("jpg", "jpeg");
  if (image.type !== type) return `${name} holds a ${image.type}`;
  return image.width > 0 && image.width % width === 0
    ? null
    : `${name} is ${image.width}px wide, not a multiple of ${width}`;
}

const shotFiles = (): string[] => {
  const folder = webPath(FOLDER, "screenshots");
  return existsSync(folder)
    ? readdirSync(folder)
        .filter((file) => !file.startsWith("."))
        .sort()
    : [];
};
const shotFile = (file: string): Buffer =>
  readFileSync(webPath(FOLDER, "screenshots", file));
const stem = (file: string): string => file.replace(/\.(png|jpe?g|webp)$/, "");

// ---------- The committed record ----------

const readme = (): string => readWeb(FOLDER, "README.md");
const mockup = (): string => readWeb("design/v2-mockups/b.css");

describe("criterion 1: the record of the check", () => {
  it("gives the date and the commit checked", () => {
    expect(headProblems(readme())).toEqual([]);
  });

  it("has one result for each page, width and theme, and a reason for each failure", () => {
    expect(resultProblems(readme())).toEqual([]);
  });

  it("lists the differences found, each fixed or left with a reason", () => {
    expect(differenceProblems(readme())).toEqual([]);
  });
});

describe("criterion 2: the screenshots", () => {
  it("are the 8 named files and no others", () => {
    expect(shotFiles().map(stem)).toEqual(SHOTS.map(({ name }) => name).sort());
  });

  it("are each linked or shown by the README, with no dead link", () => {
    const linked = [
      ...markdownLinks(shownMarkdown(readme())).map(({ url }) => url),
      ...markdownImages(readme()),
    ]
      .map((url) => url.replace(/^\.\//, ""))
      .filter((url) => url.startsWith("screenshots/"))
      .map((url) => url.slice("screenshots/".length));
    expect([...new Set(linked)].sort()).toEqual(shotFiles());
    expect(linked.length).toBeGreaterThanOrEqual(SHOTS.length);
  });

  it.each(SHOTS)("$name is a whole multiple of $width wide", (shot) => {
    const file = shotFiles().find((name) => stem(name) === shot.name);
    expect(file, `${shot.name}.(png|jpg|jpeg|webp)`).toBeDefined();
    expect(shotProblem(file!, shot.width, shotFile(file!))).toBeNull();
  });

  it("are eight different pictures, under 4 MB in all", () => {
    const files = shotFiles().map(shotFile);
    expect(new Set(files.map((file) => file.toString("base64"))).size).toBe(8);
    expect(files.reduce((sum, file) => sum + file.length, 0)).toBeLessThan(
      MAX_BYTES,
    );
  });
});

describe("criterion 3: the parts", () => {
  it("each measure within 1px of the mockup's, in the same colours", () => {
    expect(partProblems(readme(), mockup())).toEqual([]);
  });
});

describe("criterion 4: contrast", () => {
  it("the lowest in each theme is at least 4.5, and 3 for large text", () => {
    expect(contrastProblems(readme())).toEqual([]);
  });

  it("the axe result, or why it could not run, is recorded", () => {
    expect(axeProblems(readme())).toEqual([]);
  });
});

describe("criterion 5: sideways scroll", () => {
  it("no page scrolls sideways", () => {
    expect(scrollProblems(readme())).toEqual([]);
  });
});

interface Package {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}
const direct = (pkg: Package): string[] =>
  Object.keys({
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...pkg.optionalDependencies,
    ...pkg.peerDependencies,
  });
const locked = (lock: { packages: Record<string, unknown> }): string[] =>
  Object.keys(lock.packages);

describe("criterion 7: no new dependency", () => {
  // Local `main` can be stale, so origin/main comes first. Once this task is on
  // it, the comparison is over: later tasks may add what they need.
  const base = ["origin/main", "main"].find(
    (ref) =>
      gitStatus("rev-parse", "--verify", "--quiet", `${ref}^{commit}`) === 0,
  );
  const merged =
    base !== undefined &&
    gitStatus("cat-file", "-e", `${base}:web/${FOLDER}/README.md`) === 0;

  it.skipIf(base === undefined || merged)(
    "package.json and its lockfile gain nothing",
    () => {
      const before = (file: string) =>
        JSON.parse(git("show", `${base}:web/${file}`) ?? "");
      const had = direct(before("package.json"));
      expect(
        direct(JSON.parse(readWeb("package.json"))).filter(
          (name) => !had.includes(name),
        ),
      ).toEqual([]);
      const held = new Set(locked(before("package-lock.json")));
      expect(
        locked(JSON.parse(readWeb("package-lock.json"))).filter(
          (name) => !held.has(name),
        ),
      ).toEqual([]);
    },
  );

  // axe-core is in the lockfile already, through eslint-config-next.
  it("the browser tools stay outside web/", () => {
    const tool = /(^|\/)(@playwright\/|playwright|@axe-core\/)/;
    const names = direct(JSON.parse(readWeb("package.json")));
    expect(names.filter((name) => tool.test(name))).toEqual([]);
    expect(names).not.toContain("axe-core");
    expect(
      locked(JSON.parse(readWeb("package-lock.json"))).filter((name) =>
        tool.test(name),
      ),
    ).toEqual([]);
  });
});

describe("criterion 8: links to the record", () => {
  it.each(["DESIGN.md", "README.md"])("web/%s links to design/v2/", (file) => {
    const urls = markdownLinks(shownMarkdown(readWeb(file))).map(
      ({ url }) => url,
    );
    expect(
      urls.filter((url) => /^(\.\/)?design\/v2\/?(README\.md)?$/.test(url)),
    ).not.toEqual([]);
  });
});

// ---------- The checks catch a wrong record ----------

const line = (cells: readonly unknown[]): string => `| ${cells.join(" | ")} |`;
const table = (names: readonly string[], rows: unknown[][]): string =>
  [line(names), line(names.map(() => "---")), ...rows.map(line)].join("\n");

const RESULT_HEAD = [
  "Page",
  "Width",
  "Theme",
  "Result",
  "Sideways scroll",
  "Note",
];
const goodResults = (): string[][] =>
  PAGES.flatMap((page) =>
    WIDTHS.flatMap((width) =>
      THEMES.map((theme) => [
        `\`${page}\``,
        `${width}px`,
        theme,
        "Pass",
        "No",
        "",
      ]),
    ),
  );
const results = (change: (rows: string[][]) => void = () => {}): string => {
  const rows = goodResults();
  change(rows);
  return table(RESULT_HEAD, rows);
};

/** A parts table that follows b.css, with some cells of row 0 (chip) changed. */
function parts(changed: Record<string, string> = {}, drop = 0): string {
  const rows = Object.entries(PARTS).flatMap(([name, part]) =>
    THEMES.map((theme) => {
      const tokens = rootVariables(mockup(), theme);
      const height = part.height?.(390)[0] ?? 40;
      const radius = part.radius(390, height);
      const text = tokens.get(part.text);
      const background = tokens.get(part.background[0]!);
      return [
        ...[name, theme, "390", height, height, radius, radius],
        ...[text, text, background, background],
      ];
    }),
  );
  for (const [column, value] of Object.entries(changed)) {
    rows[0]![PART_COLUMNS.indexOf(column)] = value;
  }
  return table(PART_COLUMNS, rows.slice(drop));
}

const contrast = (light: string[], dark: string[]): string =>
  table(
    ["Theme", "Lowest normal text", "Lowest large text", "Where"],
    [
      ["Light", ...light, "/map"],
      ["Dark", ...dark, "/"],
    ],
  );

describe("the check of the results table", () => {
  it("takes a full table", () => {
    expect(resultProblems(results())).toEqual([]);
    expect(scrollProblems(results())).toEqual([]);
  });

  it("sees 31 rows", () => {
    expect(resultProblems(results((rows) => rows.pop()))).toEqual([
      "missing: /map 1440 dark",
    ]);
  });

  it("sees a row given twice, also in place of another", () => {
    expect(resultProblems(results((rows) => rows.push(rows[0]!)))).toEqual([
      "twice: /admin/design 390 light",
    ]);
    expect(
      resultProblems(results((rows) => (rows[1] = rows[0]!))),
    ).toHaveLength(2);
  });

  it("sees a page, width or theme that is not one of ours", () => {
    for (const [cell, value] of [
      [0, "/cafes/740"],
      [1, "391"],
      [2, "sepia"],
    ] as const) {
      expect(
        resultProblems(results((rows) => (rows[5]![cell] = value))),
      ).toHaveLength(2);
    }
  });

  it.each(["Fail", "Failed", "", "Not checked", "Pass, but one left open"])(
    'needs a reason for "%s"',
    (result) => {
      const withNote = (note: string) =>
        resultProblems(
          results((rows) => {
            rows[3]![3] = result;
            rows[3]![5] = note;
          }),
        );
      for (const note of ["", "-", "n/a", "TBD", "TODO write the reason here"])
        expect(withNote(note), note).toHaveLength(1);
      expect(withNote("The table header is cut; task 128 redoes it")).toEqual(
        [],
      );
    },
  );

  it.each(["Yes", "", "Not measured", "12px"])(
    'takes no excuse for sideways scroll "%s"',
    (value) => {
      expect(
        scrollProblems(
          results((rows) => {
            rows[2]![4] = value;
            rows[2]![5] = "A long reason that explains it all";
          }),
        ),
      ).toHaveLength(1);
    },
  );

  it("does not count a table in a comment or a code block", () => {
    expect(resultProblems(`<!--\n${results()}\n-->`)).toHaveLength(32);
    expect(resultProblems(`\`\`\`\n${results()}\n\`\`\``)).toHaveLength(32);
  });
});

describe("the check of the date and the commit", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  it("takes plain and marked-up lines", () => {
    expect(headProblems("Date: 2026-12-31\nCommit: 142214f", now)).toEqual([]);
    expect(
      headProblems("- **Date:** 2026-12-31\n- **Commit:** `142214f`", now),
    ).toEqual([]);
  });

  it.each([
    ["", 2],
    ["Date: 2026-02-30\nCommit: 142214f", 1],
    ["Date: 2025-12-31\nCommit: 142214f", 1],
    ["Date: 2027-06-01\nCommit: 142214f", 1],
    ["Date: 2026-12-31\nCommit: latest", 1],
    ["Date: 2026-12-31\nCommit: 14221", 1],
  ])("refuses %j", (text, count) => {
    expect(headProblems(text, now)).toHaveLength(count);
  });
});

describe("the check of the parts table", () => {
  const problems = (changed: Record<string, string>) =>
    partProblems(parts(changed), mockup());

  it("takes the mockup's values, and a difference of 1px", () => {
    expect(problems({})).toEqual([]);
    expect(problems({ "measured height": "37px" })).toEqual([]);
    expect(problems({ "measured background": "rgb(255, 255, 255)" })).toEqual(
      [],
    );
  });

  it.each<[string, Record<string, string>]>([
    ["2px off", { "measured height": "38" }],
    ["just over 1px off", { "measured height": "37.01" }],
    ["a radius 2px off", { "measured radius": "16" }],
    ["the radius the browser computes", { "measured radius": "33554400" }],
    ["no measure", { "measured height": "" }],
    ["another colour", { "measured text": "#16201b" }],
    ["a see-through colour", { "measured text": "rgba(0, 0, 0, 0)" }],
    [
      "an expected height bent to the measure",
      { "expected height": "38", "measured height": "38" },
    ],
    [
      "an expected colour of the other theme",
      { "expected background": "#1e2621", "measured background": "#1e2621" },
    ],
  ])("sees %s", (_name, changed) => {
    expect(problems(changed)).toHaveLength(1);
  });

  it("sees a part that is missing in one theme", () => {
    expect(partProblems(parts({}, 1), mockup())).toEqual([
      "missing: chip light",
    ]);
    expect(partProblems("", mockup())).toHaveLength(12);
  });
});

describe("the check of contrast and axe", () => {
  it.each<[string[], string[], number]>([
    [["4.5", "3"], ["7.12:1", "3.0"], 0],
    [["4.49", "3"], ["5", "4"], 1],
    [["4.5", "2.99"], ["5", "4"], 1],
    [["", "3"], ["22", "4"], 2],
  ])("light %j, dark %j: %i wrong", (light, dark, count) => {
    expect(contrastProblems(contrast(light, dark))).toHaveLength(count);
  });

  it("needs each theme once", () => {
    expect(contrastProblems("")).toHaveLength(2);
  });

  it.each([
    ["Serious or critical contrast issues open: 0", 0],
    ["Serious or critical contrast issues open: 2", 1],
    ["axe could not run: the script was blocked by the page", 0],
    ["axe could not run: TBD", 1],
    ["It went well.", 1],
  ])("%s", (text, count) => {
    expect(axeProblems(`## axe\n\n${text}\n`)).toHaveLength(count);
  });
});

describe("the check of the differences", () => {
  const listed = (outcome: string, reason: string) =>
    differenceProblems(
      `## Differences\n\n${table(
        ["Difference", "Outcome", "Reason"],
        [["Chip is 34px high", outcome, reason]],
      )}`,
    );

  it("wants fixed, or left with a reason", () => {
    expect(listed("Fixed", "")).toEqual([]);
    expect(listed("Left", "Task 126 lays the page out")).toEqual([]);
    expect(listed("Left", "")).toHaveLength(1);
    expect(listed("", "Task 126 lays the page out")).toHaveLength(1);
    expect(differenceProblems("## Differences\n\nNone found.")).toEqual([]);
    expect(differenceProblems("## Differences\n")).toHaveLength(1);
    expect(differenceProblems("")).toHaveLength(1);
  });
});

describe("the check of a picture", () => {
  const png = (width: number): Buffer => {
    const file = Buffer.alloc(57);
    file.write("89504e470d0a1a0a", 0, "hex");
    file.write("IHDR", 12, "latin1");
    file.writeUInt32BE(width, 16);
    file.write("IEND", 49, "latin1");
    return file;
  };
  const jpeg = (width: number): Buffer => {
    const file = Buffer.alloc(40);
    // An APP0 block of 4 bytes, then the start of frame.
    file.write("ffd8ffe000040000ffc2000b08", 0, "hex");
    file.writeUInt16BE(844, 13);
    file.writeUInt16BE(width, 15);
    file.write("ffd9", 38, "hex");
    return file;
  };
  const webp = (kind: string, write: (file: Buffer) => void): Buffer => {
    const file = Buffer.alloc(40);
    file.write("RIFF", 0, "latin1");
    file.writeUInt32LE(32, 4);
    file.write(`WEBP${kind}`, 8, "latin1");
    write(file);
    return file;
  };

  it("reads the width of each kind of file", () => {
    expect(imageWidth(png(780))).toEqual({ type: "png", width: 780 });
    expect(imageWidth(jpeg(1440))).toEqual({ type: "jpeg", width: 1440 });
    for (const file of [
      webp("VP8X", (f) => f.writeUIntLE(779, 24, 3)),
      webp("VP8L", (f) => f.writeUInt16LE(779, 21)),
      webp("VP8 ", (f) => f.writeUInt16LE(780, 26)),
    ]) {
      expect(imageWidth(file)).toEqual({ type: "webp", width: 780 });
    }
  });

  it("reads a committed screenshot", () => {
    const file = readFileSync(
      webPath("design/v2-mockups/screenshots/b-home-390-light.png"),
    );
    expect(shotProblem("b-home-390-light.png", 390, file)).toBeNull();
  });

  it("takes whole multiples only", () => {
    expect(shotProblem("a.png", 390, png(390))).toBeNull();
    expect(shotProblem("a.png", 390, png(1170))).toBeNull();
    for (const width of [0, 195, 389, 391, 585, 1440]) {
      expect(shotProblem("a.png", 390, png(width)), `${width}`).not.toBeNull();
    }
    expect(shotProblem("a.png", 1440, png(780))).not.toBeNull();
  });

  it("refuses a cut or empty file and a wrong extension", () => {
    expect(shotProblem("a.png", 390, png(390).subarray(0, 50))).not.toBeNull();
    expect(shotProblem("a.png", 390, Buffer.alloc(0))).not.toBeNull();
    expect(shotProblem("a.webp", 390, png(390))).not.toBeNull();
    expect(shotProblem("a.jpg", 1440, jpeg(1440))).toBeNull();
  });
});
