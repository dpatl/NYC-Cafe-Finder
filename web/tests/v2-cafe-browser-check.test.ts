// @vitest-environment jsdom
//
// Task 466: the record of the real-browser check of the cafe sheet, in
// web/design/v2-cafe/README.md. The check itself is run by hand; these tests
// read what was committed: no browser, no network, no database. They prove that
// the record is complete, not that what it says is true.
//
// The README's format (the wording around it is free, and so are extra columns
// and extra tables):
// - a line "Date: 2026-12-31" and a line "Commit: <7 to 40 hex digits>";
// - a results table: Check | Width | Theme | Result | Note, one row for each of
//   E1 to E5 at 390 and 1440 in light and dark. Result is "Pass", "Fixed" or
//   "Open". Every row has a note; the note of an Open row holds
//   "Follow-up: <title of the proposed task>" (or "Follow-up: task 512");
// - a table of what Back and Close restore, one row for each at each width:
//   Width | Action | Center moved | Zoom before | Zoom after | List moved |
//   Search and chips. Moves are in px; the last column is "Kept";
// - a heading with "axe", under it "axe-core <version>" and a table Cafe |
//   Width | Theme | Sheet | Serious | Critical, for 608, 2210 and
//   "photo and hours"; Sheet is "half" and "full" at 390, anything at 1440;
// - a line "Cafes in the large set: 4,500" and a table Measure | Measured |
//   Note, with the measures "Compressed HTML" (in KB), "Direct link" and
//   "Tap to sheet" (in s or ms); a miss has a follow-up in its note;
// - a heading that starts with "Open", with the known open work by number;
// - a heading with "Differences", and under it a table Difference | Outcome |
//   Reason (Outcome "Fixed", "Left" or "Open", the last two with a reason), or
//   "None found".
//
// The twelve pictures of 608, 2210 and the cafe with photo and hours have a
// size and type check of their own in cafe-sheet-docs.test.ts.
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEMES } from "./helpers/design-css";
import { sizeOf } from "./helpers/image-size";
import { isReason, tableRows, type Row } from "./helpers/markdown-table";
import {
  localPath,
  markdownImages,
  markdownLinks,
  markdownSection,
  plain,
  shownMarkdown,
} from "./helpers/mood-board";
import {
  baseRef,
  forkPoint,
  git,
  gitStatus,
  lines,
  readWeb,
  walkWeb,
  webPath,
} from "./helpers/repo";
import { realDate } from "./helpers/v2-mockups";

const FOLDER = "design/v2-cafe";
const CHECKS = ["E1", "E2", "E3", "E4", "E5"];
const WIDTHS = [390, 1440];

// ---------- Reading cells ----------

/** "390", "390px" and "390 x 844" are 390. */
const widthOf = (cell = ""): number =>
  Number(/^(\d+)(?:\s*px)?(?:\s*[x\u00d7]\s*\d+(?:\s*px)?)?$/i.exec(cell)?.[1]);

/** A plain number with an optional unit, or NaN. */
const amount = (cell = "", unit = ""): number =>
  Number(
    new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(?:${unit})$`, "i").exec(cell)?.[1],
  );
const px = (cell = ""): number => amount(cell, "px|");
const seconds = (cell = ""): number => {
  const ms = amount(cell, "ms");
  return Number.isNaN(ms) ? amount(cell, "s|seconds?") : ms / 1000;
};

/** "Follow-up: ..." with a title of three words, or the number of a task. */
function hasFollowUp(note = ""): boolean {
  const named = /\bfollow-?up:\s*(.+)/i.exec(note)?.[1] ?? "";
  if (/^(no|none|not|nothing|n\/a)\b/i.test(named)) return false;
  return isReason(named) || /^(task|draft|idea)\s*#?\d+\b/i.test(named);
}

/** What is missing from, unknown in or twice in a list of keys. */
function keyProblems(keys: string[], wanted: string[]): string[] {
  return [
    ...wanted.filter((k) => !keys.includes(k)).map((k) => `missing: ${k}`),
    ...keys.filter((k) => !wanted.includes(k)).map((k) => `unknown: ${k}`),
    ...keys.filter((k, i) => keys.indexOf(k) !== i).map((k) => `twice: ${k}`),
  ];
}

// ---------- The checks: each returns what is wrong ----------

function headProblems(markdown: string, now = Date.now()): string[] {
  const text = shownMarkdown(markdown).replace(/[`*]/g, "");
  const day = realDate(/^\W*date:\s*(\S+)/im.exec(text)?.[1] ?? "");
  const problems: string[] = [];
  if (
    day === null ||
    day < Date.parse("2026-12-31") ||
    day > now + 86_400_000
  ) {
    problems.push("no date, or one before the task or in the future");
  }
  if (!/^\W*commit:\s*\[?[0-9a-f]{7,40}(?![0-9a-z])/im.test(text)) {
    problems.push("no commit");
  }
  return problems;
}

function resultProblems(markdown: string): string[] {
  const rows = tableRows(markdown, [
    "check",
    "width",
    "theme",
    "result",
    "note",
  ]);
  // "E1" may be followed by what it stands for.
  const keys = rows.map(
    (row) =>
      `${/^E\d+\b/i.exec(row.check ?? "")?.[0].toUpperCase() ?? row.check} ` +
      `${widthOf(row.width)} ${(row.theme ?? "").toLowerCase()}`,
  );
  const wanted = CHECKS.flatMap((check) =>
    WIDTHS.flatMap((width) =>
      THEMES.map((theme) => `${check} ${width} ${theme}`),
    ),
  );
  const problems = keyProblems(keys, wanted);
  rows.forEach((row, i) => {
    const blank = Object.keys(row).filter((name) => !row[name]);
    if (blank.length > 0) problems.push(`blank: ${keys[i]} ${blank.join()}`);
    if (!/^(pass|fixed|open)$/i.test(row.result ?? "")) {
      problems.push(`result "${row.result ?? ""}": ${keys[i]}`);
    }
    if (row.note && !isReason(row.note)) {
      problems.push(`note says nothing: ${keys[i]}`);
    }
    if (/^open$/i.test(row.result ?? "") && !hasFollowUp(row.note)) {
      problems.push(`open without a follow-up: ${keys[i]}`);
    }
  });
  return problems;
}

function restoreProblems(markdown: string): string[] {
  const rows = tableRows(markdown, [
    "width",
    "action",
    "center moved",
    "zoom before",
    "zoom after",
    "list moved",
    "search and chips",
  ]);
  const keyOf = (row: Row) =>
    `${widthOf(row.width)} ${(row.action ?? "").toLowerCase()}`;
  const problems = keyProblems(
    rows.map(keyOf),
    WIDTHS.flatMap((width) => [`${width} back`, `${width} close`]),
  );
  for (const row of rows) {
    for (const column of ["center moved", "list moved"]) {
      if (!(px(row[column]) <= 5)) {
        problems.push(`${keyOf(row)}: ${column} "${row[column] ?? ""}"`);
      }
    }
    const before = amount(row["zoom before"]);
    if (!(before > 0) || before !== amount(row["zoom after"])) {
      problems.push(`${keyOf(row)}: zoom`);
    }
    if (!/^kept$/i.test(row["search and chips"] ?? "")) {
      problems.push(`${keyOf(row)}: search and chips`);
    }
  }
  return problems;
}

const AXE_CAFES = ["608", "2210", "photo and hours"];

function axeProblems(markdown: string): string[] {
  const section = markdownSection(markdown, /\baxe\b/i) ?? "";
  const problems = /\baxe(-core)?\s+v?\d+\.\d+\.\d+/i.test(
    section.replace(/[`*]/g, ""),
  )
    ? []
    : ["no axe version"];
  const rows = tableRows(section, [
    "cafe",
    "width",
    "theme",
    "sheet",
    "serious",
    "critical",
  ]);
  const keys = rows.map((row) => {
    const width = widthOf(row.width);
    const sheet = width === 390 ? ` ${(row.sheet ?? "").toLowerCase()}` : "";
    return `${(row.cafe ?? "").toLowerCase()} ${width} ${(row.theme ?? "").toLowerCase()}${sheet}`;
  });
  problems.push(
    ...keyProblems(
      keys,
      AXE_CAFES.flatMap((cafe) =>
        THEMES.flatMap((theme) => [
          `${cafe} 390 ${theme} half`,
          `${cafe} 390 ${theme} full`,
          `${cafe} 1440 ${theme}`,
        ]),
      ),
    ),
  );
  rows.forEach((row, i) => {
    if (row.serious !== "0" || row.critical !== "0") {
      problems.push(
        `${keys[i]}: serious "${row.serious ?? ""}", critical "${row.critical ?? ""}"`,
      );
    }
  });
  return problems;
}

const MEASURES: Record<string, (cell?: string) => boolean | null> = {
  "compressed html": (cell) => within(amount(cell, "KB"), 500),
  "direct link": (cell) => within(seconds(cell), 3),
  "tap to sheet": (cell) => within(seconds(cell), 1),
};
/** Null when nothing was measured. */
const within = (value: number, most: number): boolean | null =>
  value > 0 ? value <= most : null;

function largeSetProblems(markdown: string): string[] {
  const text = shownMarkdown(markdown).replace(/[`*]/g, "");
  const count = Number(
    /^\W*cafes in the large set:\s*([\d,]+)/im
      .exec(text)?.[1]
      ?.replace(/,/g, ""),
  );
  const problems =
    count >= 4_000 && count <= 5_000 ? [] : ["not about 4,500 cafes"];
  const rows = tableRows(markdown, ["measure", "measured", "note"]);
  // A measure may have more rows, such as one for each width.
  const nameOf = (row: Row) =>
    Object.keys(MEASURES).find((name) =>
      (row.measure ?? "").toLowerCase().startsWith(name),
    );
  for (const name of Object.keys(MEASURES)) {
    if (!rows.some((row) => nameOf(row) === name)) {
      problems.push(`missing: ${name}`);
    }
  }
  for (const row of rows) {
    const name = nameOf(row);
    if (name === undefined) continue;
    const met = MEASURES[name]!(row.measured);
    if (met === null) problems.push(`${name}: "${row.measured ?? ""}"`);
    else if (!met && !hasFollowUp(row.note)) {
      problems.push(`${name}: a miss without a follow-up`);
    }
  }
  return problems;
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
          (/^(left|open)\b/i.test(row.outcome ?? "") && isReason(row.reason))
        ),
    )
    .map((row) => `"${row.difference ?? ""}": "${row.outcome ?? ""}"`);
}

/** The work the task says to list as open and not to wait for. */
const KNOWN_OPEN = ["358", "385", "140", "141", "433", "447"];
function knownOpenProblems(markdown: string): string[] {
  const text = markdownSection(markdown, /^#+\s+open\b/i) ?? "";
  return KNOWN_OPEN.filter((id) => !new RegExp(`\\b${id}\\b`).test(text));
}

/** Addresses in the record that are neither web links nor files in web/. */
const addresses = (markdown: string): string[] => [
  ...markdownLinks(shownMarkdown(markdown)).map(({ url }) => url),
  ...markdownImages(markdown),
];
function deadLinks(markdown: string): string[] {
  return addresses(markdown).filter((url) => {
    if (/^(https?:|#)/i.test(url)) return false;
    const file = localPath(url, FOLDER);
    return file === null || !existsSync(webPath(file));
  });
}

// ---------- The committed record ----------

const readme = (): string => readWeb(FOLDER, "README.md");

describe("criterion 1: the record of the check", () => {
  it("gives the date and the commit checked", () => {
    expect(headProblems(readme())).toEqual([]);
  });

  it("has a result and a note for E1 to E5 at each width and theme, and a follow-up for each Open", () => {
    expect(resultProblems(readme())).toEqual([]);
  });

  it("lists the differences from b-cafe, each with its outcome and reason", () => {
    expect(differenceProblems(readme())).toEqual([]);
  });

  it("lists the work that is known to be open", () => {
    expect(knownOpenProblems(readme())).toEqual([]);
  });

  it("is linked from DESIGN.md", () => {
    const urls = markdownLinks(shownMarkdown(readWeb("DESIGN.md"))).map(
      ({ url }) => url,
    );
    expect(
      urls.filter((url) =>
        /^(\.\/)?design\/v2-cafe\/?(README\.md)?$/.test(url),
      ),
    ).not.toEqual([]);
  });
});

describe("criterion 4: the numbers of Back and Close", () => {
  it("are recorded at both widths, and are within the limits", () => {
    expect(restoreProblems(readme())).toEqual([]);
  });
});

describe("criterion 7: axe", () => {
  it("version and counts are recorded, all of them 0", () => {
    expect(axeProblems(readme())).toEqual([]);
  });
});

describe("criterion 9: about 4,500 cafes", () => {
  it("size and times are recorded, each miss with a follow-up", () => {
    expect(largeSetProblems(readme())).toEqual([]);
  });
});

describe("criterion 10: the screenshots", () => {
  const SHOTS = [
    ...["608", "2210", "photo-hours"].flatMap((cafe) =>
      WIDTHS.flatMap((width) =>
        THEMES.map((theme) => `cafe-${cafe}-${width}-${theme}.webp`),
      ),
    ),
    "cafe-163-390-light.webp",
  ];

  it("163 at 390 in light is a WebP of one window, at most 300 KB", () => {
    const file = webPath(FOLDER, "screenshots", "cafe-163-390-light.webp");
    expect(existsSync(file), "cafe-163-390-light.webp").toBe(true);
    const image = readFileSync(file);
    expect(image.toString("latin1", 8, 12)).toBe("WEBP");
    expect(image.length).toBeLessThanOrEqual(300_000);
    const size = sizeOf(image);
    expect([1, 2, 3].map((x) => `${390 * x} x ${844 * x}`)).toContain(
      `${size?.width} x ${size?.height}`,
    );
  });

  it.each(SHOTS)("the record links to %s", (name) => {
    expect(addresses(readme()).map((url) => localPath(url, FOLDER))).toContain(
      `${FOLDER}/screenshots/${name}`,
    );
  });
});

describe("criterion 11: what is in the repo", () => {
  it("every link and image of the record resolves", () => {
    expect(addresses(readme())).not.toEqual([]);
    expect(deadLinks(readme())).toEqual([]);
  });

  it("the folder holds the record and WebP pictures, nothing else", () => {
    const files = walkWeb(FOLDER);
    expect(files).toContain(`${FOLDER}/README.md`);
    expect(
      files.filter(
        (file) =>
          file !== `${FOLDER}/README.md` &&
          !/^design\/v2-cafe\/screenshots\/[^/]+\.webp$/.test(file),
      ),
    ).toEqual([]);
    for (const file of files) {
      expect(statSync(webPath(file)).size, file).toBeLessThanOrEqual(300_000);
    }
  });

  // Once this task is on the base, the comparison is over: later tasks may add
  // what they need.
  const base = baseRef();
  const merged =
    base !== null &&
    gitStatus("cat-file", "-e", `${base}:web/${FOLDER}/README.md`) === 0;

  describe.skipIf(base === null || merged)("against the base", () => {
    it("no script or data set is added, and the fixture is as it was", () => {
      const from = forkPoint()!;
      const added = [
        ...lines(
          git("diff", "--name-only", "--diff-filter=A", from, "--", "web"),
        ),
        ...lines(
          git("ls-files", "--others", "--exclude-standard", "--", "web"),
        ),
      ];
      const expected = /^web\/(design\/v2-cafe\/|(src|tests)\/.+\.(tsx?|css)$)/;
      expect(added.filter((file) => !expected.test(file))).toEqual([]);
      expect(
        lines(git("diff", "--name-only", from, "--", "web/fixtures")),
      ).toEqual([]);
    });

    it("package.json and its lockfile gain no package", () => {
      const from = forkPoint()!;
      const names = (text: string, keys: string[]): string[] => {
        const file = JSON.parse(text) as Record<string, object | undefined>;
        return keys.flatMap((key) => Object.keys(file[key] ?? {}));
      };
      for (const [file, keys] of [
        [
          "package.json",
          [
            "dependencies",
            "devDependencies",
            "optionalDependencies",
            "peerDependencies",
          ],
        ],
        ["package-lock.json", ["packages"]],
      ] as const) {
        const had = new Set(
          names(git("show", `${from}:web/${file}`) ?? "{}", [...keys]),
        );
        expect(
          names(readWeb(file), [...keys]).filter((name) => !had.has(name)),
          file,
        ).toEqual([]);
      }
    });
  });
});

// ---------- The checks catch a wrong record ----------

const line = (cells: readonly unknown[]): string => `| ${cells.join(" | ")} |`;
const table = (names: readonly string[], rows: unknown[][]): string =>
  [line(names), line(names.map(() => "---")), ...rows.map(line)].join("\n");
type Change = (rows: string[][]) => void;
const changed = (
  names: readonly string[],
  rows: string[][],
  change: Change = () => {},
): string => {
  change(rows);
  return table(names, rows);
};

describe("the check of the results table", () => {
  const results = (change?: Change): string =>
    changed(
      ["Check", "Width", "Theme", "Result", "Note"],
      CHECKS.flatMap((check) =>
        WIDTHS.flatMap((width) =>
          THEMES.map((theme) => [
            `**${check}** opens`,
            `${width} x 844`,
            theme,
            "Pass",
            "Ten rows and pins opened",
          ]),
        ),
      ),
      change,
    );
  const withRow = (result: string, note: string): string[] =>
    resultProblems(
      results((rows) => {
        rows[3]![3] = result;
        rows[3]![4] = note;
      }),
    );

  it("takes a full table, and none of another task's", () => {
    expect(resultProblems(results())).toEqual([]);
    expect(resultProblems(readWeb("design/v2/README.md"))).toHaveLength(20);
    expect(resultProblems("")).toHaveLength(20);
  });

  it("sees a row that is missing, twice or unknown", () => {
    expect(resultProblems(results((rows) => rows.pop()))).toEqual([
      "missing: E5 1440 dark",
    ]);
    expect(resultProblems(results((rows) => rows.push(rows[0]!)))).toEqual([
      "twice: E1 390 light",
    ]);
    for (const [cell, value] of [
      [0, "E6"],
      [0, "E11"],
      [1, "391"],
      [2, "sepia"],
    ] as const) {
      expect(
        resultProblems(results((rows) => (rows[5]![cell] = value))),
        value,
      ).toHaveLength(2);
    }
  });

  it.each(["Fail", "Not checked", "Pass, mostly", "\u200b", "\u2705"])(
    'does not take the result "%s"',
    (result) => {
      expect(withRow(result, "A note that says enough")).toHaveLength(1);
    },
  );

  it("does not take a blank cell or an empty note", () => {
    expect(withRow("", "A note that says enough")).not.toEqual([]);
    for (const note of ["", "  ", "-", "n/a", "TBD", "TODO write this later"]) {
      expect(withRow("Pass", note), note).toHaveLength(1);
    }
  });

  it.each([
    ["Focus is lost on Close", 1],
    ["Focus is lost on Close. Follow-up:", 1],
    ["Focus is lost on Close. Follow-up: TBD", 2],
    ["Focus is lost on Close. Follow-up: none proposed yet", 1],
    ["Focus is lost on Close, a follow-up may be needed", 1],
    ["Focus is lost on Close. Follow-up: Keep the focus on Close", 0],
    ["Focus is lost on Close. Follow-up: task 512", 0],
  ])("Open with the note %j: %i wrong", (note, count) => {
    expect(withRow("Open", note)).toHaveLength(count);
  });

  it("does not count a table in a comment or a code block", () => {
    expect(resultProblems(`<!--\n${results()}\n-->`)).toHaveLength(20);
    expect(resultProblems(`\`\`\`\n${results()}\n\`\`\``)).toHaveLength(20);
  });
});

describe("the check of the date and the commit", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  it.each([
    ["Date: 2026-12-31\nCommit: c7f8bb4", 0],
    ["- **Date:** 2027-01-01\n- **Commit:** `c7f8bb4`", 0],
    ["", 2],
    ["Date: 2026-12-30\nCommit: c7f8bb4", 1],
    ["Date: 2027-02-30\nCommit: c7f8bb4", 1],
    ["Date: 2028-01-01\nCommit: c7f8bb4", 1],
    ["Date: 2026-12-31\nCommit: latest", 1],
    ["Date: 2026-12-31\nCommit: c7f8bb", 1],
  ])("%j: %i wrong", (text, count) => {
    expect(headProblems(text, now)).toHaveLength(count);
  });
});

describe("the check of Back and Close", () => {
  const restored = (change?: Change): string =>
    changed(
      [
        "Width",
        "Action",
        "Center moved",
        "Zoom before",
        "Zoom after",
        "List moved",
        "Search and chips",
      ],
      WIDTHS.flatMap((width) =>
        ["Back", "Close"].map((action) => [
          `${width}`,
          action,
          "0px",
          "13.4",
          "13.4",
          "5",
          "Kept",
        ]),
      ),
      change,
    );

  it("takes moves of up to 5px", () => {
    expect(restoreProblems(restored())).toEqual([]);
    expect(restoreProblems("")).toHaveLength(4);
  });

  it.each([
    [2, "5.01px"],
    [2, ""],
    [2, "about 3px"],
    [2, "-9px"],
    [4, "13.5"],
    [5, "6"],
    [6, "Chips lost"],
    [6, ""],
  ])("sees column %i with %j", (cell, value) => {
    expect(
      restoreProblems(restored((rows) => (rows[1]![cell] = value))),
    ).toHaveLength(1);
  });
});

describe("the check of axe", () => {
  const axe = (change?: Change, version = "axe-core 4.14.1"): string =>
    `## axe\n\n${version}\n\n${changed(
      ["Cafe", "Width", "Theme", "Sheet", "Serious", "Critical"],
      AXE_CAFES.flatMap((cafe) =>
        THEMES.flatMap((theme) => [
          [cafe, "390", theme, "Half", "0", "0"],
          [cafe, "390", theme, "Full", "0", "0"],
          [cafe, "1440", theme, "Side", "0", "0"],
        ]),
      ),
      change,
    )}`;

  it("wants the version and all 18 rows at 0", () => {
    expect(axeProblems(axe())).toEqual([]);
    expect(axeProblems(axe(undefined, "axe ran fine"))).toHaveLength(1);
    expect(axeProblems("")).toHaveLength(19);
    // The phone sheet at full, given as half a second time.
    expect(axeProblems(axe((rows) => (rows[1]![3] = "Half")))).toEqual([
      "missing: 608 390 light full",
      "twice: 608 390 light half",
    ]);
    for (const value of ["1", "", "10", "-"]) {
      expect(axeProblems(axe((rows) => (rows[4]![4] = value)))).toHaveLength(1);
      expect(axeProblems(axe((rows) => (rows[4]![5] = value)))).toHaveLength(1);
    }
  });
});

describe("the check of the large set", () => {
  const large = (
    size: string,
    direct: string,
    tap: string,
    note = "",
    count = "4,500",
  ) =>
    largeSetProblems(
      `Cafes in the large set: ${count}\n\n${table(
        ["Measure", "Measured", "Note"],
        [
          ["Compressed HTML of `/cafes/608`", size, note],
          ["Direct link", direct, note],
          ["Tap to sheet", tap, note],
        ],
      )}`,
    );

  it("takes values up to each limit, and a miss with a follow-up", () => {
    expect(large("500 KB", "3 s", "1000 ms")).toEqual([]);
    expect(
      large("501 KB", "3.1 s", "1.01 s", "Follow-up: Send fewer cafes"),
    ).toEqual([]);
  });

  it("sees a miss without one, and what was not measured", () => {
    expect(large("500.1 KB", "3 s", "1 s")).toHaveLength(1);
    expect(large("500 KB", "3.01 s", "1001 ms", "Too slow here")).toHaveLength(
      2,
    );
    // No unit, another unit, nothing.
    expect(large("500", "1", "")).toHaveLength(3);
    expect(large("0.6 MB", "0 s", "fast")).toHaveLength(3);
    expect(large("1 KB", "1 s", "1 s", "", "45")).toHaveLength(1);
    expect(largeSetProblems("")).toHaveLength(4);
  });
});

describe("the check of the differences, the open work and the links", () => {
  const listed = (outcome: string, reason: string) =>
    differenceProblems(
      `## Differences\n\n${table(
        ["Difference", "Outcome", "Reason"],
        [["The photo is 150px high", outcome, reason]],
      )}`,
    );

  it("wants fixed, or left or open with a reason", () => {
    expect(listed("Fixed", "")).toEqual([]);
    expect(listed("Left", "No cafe has a photo yet")).toEqual([]);
    expect(listed("Open", "")).toHaveLength(1);
    expect(listed("", "No cafe has a photo yet")).toHaveLength(1);
    expect(differenceProblems("## Differences\n\nNone found.")).toEqual([]);
    expect(differenceProblems("")).toHaveLength(1);
  });

  it("wants each open task by its whole number, under its heading", () => {
    const text = "score (358, 385), search (140), names (141), 433 and 447";
    expect(knownOpenProblems(`## Open elsewhere\n\n${text}\n`)).toEqual([]);
    expect(knownOpenProblems(`## Results\n\n${text}\n`)).toHaveLength(6);
    expect(
      knownOpenProblems(`## Open\n\n${text.replace("140", "1400")}\n`),
    ).toEqual(["140"]);
  });

  it("sees a dead link, also one that leaves web/", () => {
    expect(
      deadLinks(
        plain(
          "[a](screenshots/cafe-608-390-light.webp) [b](../v2-mockups/) [c](#axe) [d](https://example.com/)",
        ),
      ),
    ).toEqual([]);
    expect(
      deadLinks(
        "![a](screenshots/cafe-608-390-lights.webp) [b](../../../factory/) [c](/etc/hosts)",
      ),
    ).toHaveLength(3);
  });
});
