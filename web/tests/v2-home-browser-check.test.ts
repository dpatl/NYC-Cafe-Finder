// @vitest-environment jsdom
//
// Task 459: the record of the real-browser check of the home, in
// web/design/v2-home/README.md. The check itself is run by hand; these tests
// read what was committed: no browser, no network, no database. They prove that
// the record is complete, not that what it says is true.
//
// The README's format (the wording around it is free, and so are extra columns
// and extra tables). A row's Note cell is never left empty in the results table.
// - a line "Date: 2026-12-31" and a line "Commit: <7 to 40 hex digits>";
// - a results table: Check | Width | Theme | Result | Note, one row for each of
//   D1 to D6 at 390 and 1440 in light and dark (24 rows). Result is "Pass",
//   "Fixed" or "Open". Every note says something (three words or more); the
//   note of an Open row holds "Follow-up: <title of the proposed task>" (or
//   "Follow-up: task 512");
// - a heading with "axe", under it "axe-core <version>" and a table State |
//   Width | Theme | Serious | Critical, in light and dark, for the states
//   "Opening", "Two chips on" and "No matches" at 390 and 1440, and "Sheet at
//   peek" and "Sheet at full" at 390 (16 rows; more states may be added). Every
//   count is 0;
// - a line "Cafes in the large set: 4,500" and a table Measure | Measured |
//   Note, with measures that start with "Compressed HTML" (in KB, at most 500),
//   "Pins shown" (s or ms, at most 3 s) and "List updated" (s or ms, at most
//   300 ms). Measured is one number and its unit, "412 KB". A measure may have
//   more rows, such as one for each width. A miss has "Follow-up: ..." in Note;
// - a heading with "Crowding", and under it what the map looked like with the
//   large set, naming 141;
// - a heading that starts with "Open", with the known open work by number: 119
//   and 122 (score), 136 (rows without facts), 433 and 447;
// - a heading with "Differences" (from b-home and b-search), and under it a
//   table Difference | Outcome | Reason (Outcome "Fixed", "Left" or "Open", the
//   last two with a reason), or "None found";
// - a link to, or a picture of, each of the nine files in screenshots/:
//   home-<390|1440>-<light|dark>.webp (opening),
//   chips-<390|1440>-<light|dark>.webp (two chips on) and
//   no-matches-390-light.webp. Each is one window (390 x 844 or 1440 x 900, at
//   1x to 3x) and at most 300 KB (300,000 bytes).
// DESIGN.md links to design/v2-home/.
//
// Criteria 2, 3, 5 and 6 need the real browser, as does the truth of the rest.
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEMES } from "./helpers/design-css";
import {
  addresses,
  AXE_STATES,
  axeProblems,
  CHECKS,
  crowdingProblems,
  deadLinks,
  differenceProblems,
  FOLDER,
  headProblems,
  knownOpenProblems,
  largeSetProblems,
  resultProblems,
  WIDTHS,
} from "./helpers/home-record";
import { sizeOf } from "./helpers/image-size";
import { localPath, markdownLinks, shownMarkdown } from "./helpers/mood-board";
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

const readme = (): string => readWeb(FOLDER, "README.md");

// ---------- The committed record ----------

describe("criterion 1: the record of the check", () => {
  it("gives the date and the commit checked", () => {
    expect(headProblems(readme())).toEqual([]);
  });

  it("has a result and a note for D1 to D6 at each width and theme, and a follow-up for each Open", () => {
    expect(resultProblems(readme())).toEqual([]);
  });

  it("lists the differences from the mockups, each with its outcome and reason", () => {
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
        /^(\.\/)?design\/v2-home\/?(README\.md)?$/.test(url),
      ),
    ).not.toEqual([]);
  });
});

describe("criterion 4: axe", () => {
  it("version and counts are recorded for every state, all of them 0", () => {
    expect(axeProblems(readme())).toEqual([]);
  });
});

describe("criterion 7: about 4,500 cafes", () => {
  it("size and times are recorded, each miss with a follow-up", () => {
    expect(largeSetProblems(readme())).toEqual([]);
  });

  it("crowding on the map is recorded for 141", () => {
    expect(crowdingProblems(readme())).toEqual([]);
  });
});

describe("criterion 8: the screenshots", () => {
  const SHOTS = [
    ...["home", "chips"].flatMap((state) =>
      WIDTHS.flatMap((width) =>
        THEMES.map((theme) => ({
          name: `${state}-${width}-${theme}.webp`,
          width,
        })),
      ),
    ),
    { name: "no-matches-390-light.webp", width: 390 },
  ];

  it.each(SHOTS)(
    "$name is a WebP of one window, at most 300 KB",
    ({ name, width }) => {
      const file = webPath(FOLDER, "screenshots", name);
      expect(existsSync(file), `${name} exists`).toBe(true);
      const image = readFileSync(file);
      expect(image.toString("latin1", 8, 12)).toBe("WEBP");
      const height = width === 390 ? 844 : 900;
      const size = sizeOf(image);
      expect([1, 2, 3].map((x) => `${width * x} x ${height * x}`)).toContain(
        `${size?.width} x ${size?.height}`,
      );
      expect(image.length).toBeLessThanOrEqual(300_000);
    },
  );

  it.each(SHOTS)("the record links to $name", ({ name }) => {
    expect(addresses(readme()).map((url) => localPath(url, FOLDER))).toContain(
      `${FOLDER}/screenshots/${name}`,
    );
  });
});

describe("criterion 9: what is in the repo", () => {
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
          !/^design\/v2-home\/screenshots\/[^/]+\.webp$/.test(file),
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
      const expected = /^web\/(design\/v2-home\/|(src|tests)\/.+\.(tsx?|css)$)/;
      expect(added.filter((file) => !expected.test(file))).toEqual([]);
      expect(
        lines(git("diff", "--name-only", from, "--", "web/fixtures")),
      ).toEqual([]);
    });

    it("package.json and its lockfile gain no package", () => {
      const from = forkPoint()!;
      const names = (text: string, keys: readonly string[]): string[] => {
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
          names(git("show", `${from}:web/${file}`) ?? "{}", keys),
        );
        expect(
          names(readWeb(file), keys).filter((name) => !had.has(name)),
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
            "Pins and list agreed",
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
    expect(resultProblems(readWeb("design/v2/README.md"))).toHaveLength(24);
    expect(resultProblems("")).toHaveLength(24);
  });

  it("sees a row that is missing, twice or unknown", () => {
    expect(resultProblems(results((rows) => rows.pop()))).toEqual([
      "missing: D6 1440 dark",
    ]);
    expect(resultProblems(results((rows) => rows.push(rows[0]!)))).toEqual([
      "twice: D1 390 light",
    ]);
    for (const [cell, value] of [
      [0, "D7"],
      [0, "D11"],
      [0, "E1"],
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
    ["Focus is lost after Near me", 1],
    ["Focus is lost after Near me. Follow-up:", 1],
    ["Focus is lost after Near me. Follow-up: TBD", 2],
    ["Focus is lost after Near me. Follow-up: none proposed yet", 1],
    ["Focus is lost after Near me, a follow-up may be needed", 1],
    ["Focus is lost after Near me. Follow-up: Keep the focus there", 0],
    ["Focus is lost after Near me. Follow-up: task 512", 0],
  ])("Open with the note %j: %i wrong", (note, count) => {
    expect(withRow("Open", note)).toHaveLength(count);
  });

  it("does not count a table in a comment or a code block", () => {
    expect(resultProblems(`<!--\n${results()}\n-->`)).toHaveLength(24);
    expect(resultProblems(`\`\`\`\n${results()}\n\`\`\``)).toHaveLength(24);
  });
});

describe("the check of the date and the commit", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  it.each([
    ["Date: 2026-12-31\nCommit: 80cb407", 0],
    ["- **Date:** 2027-01-01\n- **Commit:** `80cb407`", 0],
    ["", 2],
    ["Date: 2026-12-30\nCommit: 80cb407", 1],
    ["Date: 2027-02-30\nCommit: 80cb407", 1],
    ["Date: 2028-01-01\nCommit: 80cb407", 1],
    ["Date: 2026-12-31\nCommit: latest", 1],
    ["Date: 2026-12-31\nCommit: 80cb40", 1],
  ])("%j: %i wrong", (text, count) => {
    expect(headProblems(text, now)).toHaveLength(count);
  });
});

describe("the check of axe", () => {
  const axe = (change?: Change, version = "axe-core 4.14.1"): string =>
    `## axe\n\n${version}\n\n${changed(
      ["State", "Width", "Theme", "Serious", "Critical"],
      WIDTHS.flatMap((width) =>
        AXE_STATES[width]!.flatMap((state) =>
          THEMES.map((theme) => [state, `${width}`, theme, "0", "0"]),
        ),
      ),
      change,
    )}`;

  it("wants the version and all 16 rows at 0", () => {
    expect(axeProblems(axe())).toEqual([]);
    expect(axeProblems(axe(undefined, "axe ran fine"))).toHaveLength(1);
    expect(axeProblems("")).toHaveLength(17);
    for (const value of ["1", "", "10", "-"]) {
      expect(axeProblems(axe((rows) => (rows[4]![3] = value)))).toHaveLength(1);
      expect(axeProblems(axe((rows) => (rows[4]![4] = value)))).toHaveLength(1);
    }
  });

  it("sees a state given twice, and holds an extra one to the same counts", () => {
    expect(axeProblems(axe((rows) => (rows[8]![0] = "Sheet at peek")))).toEqual(
      ["missing: sheet at full 390 light", "twice: sheet at peek 390 light"],
    );
    const extra = (serious: string) =>
      axeProblems(
        axe((rows) =>
          rows.push(["Near me refused", "390", "dark", serious, "0"]),
        ),
      );
    expect(extra("0")).toEqual([]);
    expect(extra("2")).toHaveLength(1);
  });
});

describe("the check of the large set", () => {
  const large = (
    size: string,
    pins: string,
    list: string,
    note = "",
    count = "4,500",
  ) =>
    largeSetProblems(
      `Cafes in the large set: ${count}\n\n${table(
        ["Measure", "Measured", "Note"],
        [
          ["Compressed HTML of `/`", size, note],
          ["Pins shown after opening, 390", pins, note],
          ["List updated after a pan", list, note],
        ],
      )}`,
    );

  it("takes values up to each limit, and a miss with a follow-up", () => {
    expect(large("500 KB", "3 s", "300 ms")).toEqual([]);
    expect(large("500 KB", "3000 ms", "0.3 s")).toEqual([]);
    expect(
      large("501 KB", "3.1 s", "301 ms", "Follow-up: Send fewer cafes"),
    ).toEqual([]);
  });

  it("sees a miss without one, and what was not measured", () => {
    expect(large("500.1 KB", "3 s", "300 ms")).toHaveLength(1);
    expect(large("500 KB", "3001 ms", "0.31 s", "Too slow here")).toHaveLength(
      2,
    );
    // No unit, another unit, nothing.
    expect(large("500", "1", "")).toHaveLength(3);
    expect(large("0.6 MB", "0 s", "fast")).toHaveLength(3);
    expect(large("1 KB", "1 s", "1 ms", "", "45")).toHaveLength(1);
    expect(largeSetProblems("")).toHaveLength(4);
  });

  it("wants what was seen of crowding, naming 141", () => {
    const seen = "Pins overlap below zoom 12, see 141.";
    expect(crowdingProblems(`### Crowding\n\n${seen}`)).toEqual([]);
    expect(crowdingProblems("### Crowding\n\nTBD, 141")).toHaveLength(1);
    expect(crowdingProblems("### Crowding\n")).toHaveLength(2);
    expect(crowdingProblems(seen)).toHaveLength(1);
  });
});

describe("the check of the differences, the open work and the links", () => {
  const listed = (outcome: string, reason: string) =>
    differenceProblems(
      `## Differences\n\n${table(
        ["Difference", "Outcome", "Reason"],
        [["Rows are 84px high", outcome, reason]],
      )}`,
    );

  it("wants fixed, or left or open with a reason", () => {
    expect(listed("Fixed", "")).toEqual([]);
    expect(listed("Left", "Task 447 is about it")).toEqual([]);
    expect(listed("Open", "")).toHaveLength(1);
    expect(listed("", "Task 447 is about it")).toHaveLength(1);
    expect(differenceProblems("## Differences\n\nNone found.")).toEqual([]);
    expect(differenceProblems("")).toHaveLength(1);
  });

  it("wants each open item by its whole number, under its heading", () => {
    const text = "score (119, 122), rows without facts (136), 433 and 447";
    expect(knownOpenProblems(`## Open elsewhere\n\n${text}\n`)).toEqual([]);
    expect(knownOpenProblems(`## Results\n\n${text}\n`)).toHaveLength(5);
    expect(
      knownOpenProblems(`## Open\n\n${text.replace("136", "1360")}\n`),
    ).toEqual(["136"]);
  });

  it("sees a dead link, also one that leaves web/", () => {
    expect(
      deadLinks(
        "![a](screenshots/home-390-light.webp) [b](../v2-mockups/) [c](#axe) [d](https://example.com/)",
      ),
    ).toEqual([]);
    expect(
      deadLinks(
        "![a](screenshots/home-390-lights.webp) [b](../../../factory/) [c](/etc/hosts)",
      ),
    ).toHaveLength(3);
  });
});
