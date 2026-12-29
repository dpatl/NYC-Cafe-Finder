// @vitest-environment node
//
// Task 357: the cafe score proposal, web/docs/cafe-score.md. The document is
// checked against itself: weights, settings and cafe counts are read from it,
// so the owner can change them (and the numbers that follow from them) without
// touching this file.
//
// THE FORMAT. Ordinary markdown. `**bold**`, `code marks` and column padding
// are ignored, upper and lower case are the same, tables may have more columns
// than named here, and any prose may stand around them. Within one section only
// one table may have the named columns. Code blocks (the query) are not read.
//
// Eight `## ` headings in this order, a leading "1. " is fine. An appendix may
// follow.
//
// ## What the number means
//    One list item of one sentence each: `- **1**: ...`, `- **5**: ...`,
//    `- **10**: ...`
// ## Inputs and weights
//    | Subject | Fact | Stored value | Reading | Weight | Points |
//      One row per stored value, e.g. | Wi-Fi | `wifi` | `good` | 1 | 1 | 1 |.
//      Fact is the attribute name in search.ts. Reading is -1 to 1, Points is
//      Reading x Weight. All of them have at most two decimals.
//    | Input | In or out | Why |
//      Sentiment, Food quality, Recency, Health grade, `work_friendly`.
// ## How the points add up
//    | Setting | Value |, with exactly these settings:
//      Start; Lowest score; Highest score;
//      A total ending in .5 rounds  (up or down);
//      Backed by 1 document; Backed by 2 or more documents  (what the points
//      are multiplied by; "Backed by <n> [or more] documents" may be added).
//    The text says "one voice", "disagree" and how it is rounded.
//    THE RULE: average the readings within each document, then over the
//    documents, x Weight, x the "Backed by" value, rounded to hundredths (a
//    half may go either way). Total = Start + those rounded points, exactly.
//    Score = Total rounded to a whole number, kept within the two limits.
// ## Unknown facts
//    Says that an unknown fact "adds 0 points", and that a cafe with few known
//    facts stays near the "middle" and "cannot reach 10".
// ## Evidence floor
//    | Option | Known facts | Documents | Which documents count | Cafes |
//      A: any that mention the cafe. B: those that back a scored fact.
//      C: from different accounts. Known facts and Documents are the least
//      needed.
//    A line `Proposed floor: option A (<n> cafes)`
// ## Trial scores
//    Says `Data read on YYYY-MM-DD`.
//    | Id | Cafe | Documents | Known facts | <each Subject> | Total | Score |
//      A subject's cell is its points, or the word `unknown`. Points and Total
//      have at most two decimals. Documents is how many mention the cafe. Known
//      facts is the number of known subjects.
//    | Score | Cafes |   (how many cafes have each whole number)
// ## Worked examples
//    Ten times `### Example <n>: <Cafe> (cafe <id>), score <score>`, each with
//    | Subject | Mention | Document | Fact | Stored value | Reading |
//    | Part | Documents | Points |
//      Parts: Start, each Subject (points `unknown` and 0 documents when not
//      known), Total, Score. Documents may be empty for the other three.
//    Once `### Below the floor: <Cafe> (cafe <id>), no score`, with
//    | Known facts | Documents |   (one short of the floor in total, with
//      Documents counted as the proposed option counts them)
// ## Questions for the owner
//    A list with three questions or more. Then a heading `Owner's answer` (## or
//    ###) with only the line `Status: waiting for the owner`.
//
// tests/helpers/cafe-score-sample.ts writes a complete small example of this.
//
// Not covered here, for the reviewer: that ids, values and the three floor
// counts are what the database holds; that no source is quoted; that it reads
// well in five minutes. Writes: the task has none.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { verdictsFor } from "@/lib/search/search";
import {
  countProblems,
  exampleChoiceProblems,
  exampleSumProblems,
  floorProblems,
  inputProblems,
  meaningProblems,
  pointsTableProblems,
  questionProblems,
  ruleProblems,
  sectionProblems,
  spreadProblems,
  trialProblems,
  unknownTextProblems,
  waitingProblems,
  type SearchRules,
} from "./helpers/cafe-score-doc";
import { sampleDocument } from "./helpers/cafe-score-sample";
import { git, gitStatus, lines, readWeb, webPath } from "./helpers/repo";

const FILE = "docs/cafe-score.md";

/** RULES of search.ts, which does not export it, read from its source. */
function searchRules(): SearchRules {
  const [, block = ""] =
    /const RULES\b[^=]*=\s*\{([\s\S]*?)\n\};/.exec(
      readWeb("src/lib/search/search.ts"),
    ) ?? [];
  const list = String.raw`\[([^\]]*)\]\s*,?\s*`;
  const facts = [
    ...block.matchAll(
      new RegExp(
        String.raw`"(\w+)",\s*classes\(\s*${list}${list}${list}\)`,
        "g",
      ),
    ),
  ];
  return new Map(
    facts.map(([, fact = "", ...classes]) => [
      fact,
      new Map(
        ["yes", "partly", "no"].flatMap((name, n) =>
          (classes[n]?.match(/\w+/g) ?? []).map(
            (value) => [value, name] as const,
          ),
        ),
      ),
    ]),
  );
}

/** Facts outside RULES that the spec lets the proposal use. */
const OPTIONAL = ["crowding"];

type Check = (markdown: string) => string[];
const pointsTable: Check = (text) =>
  pointsTableProblems(text, searchRules(), OPTIONAL);
const exampleChoice: Check = (text) =>
  exampleChoiceProblems(text, searchRules());

const CHECKS: ReadonlyArray<readonly [string, Check]> = [
  ["criterion 1: the eight sections, in order", sectionProblems],
  ["criterion 2: 1, 5 and 10 are defined", meaningProblems],
  ["criterion 2: points for every value of RULES", pointsTable],
  ["criterion 2: each other input is in or out, and why", inputProblems],
  ["section 3: the settings and the hard cases", ruleProblems],
  ["criterion 3: an unknown fact adds 0 points", unknownTextProblems],
  ["criterion 4: rows, text and counts agree", countProblems],
  ["criterion 5: scores are 1 to 10 and spread out", spreadProblems],
  ["criteria 3 and 6: every row follows from the rule", trialProblems],
  ["criterion 7: which ten cafes, and one below", exampleChoice],
  ["criterion 7: every example adds up", exampleSumProblems],
  ["criterion 8: a count for each floor option", floorProblems],
  ["criterion 9: the questions", questionProblems],
];

describe("web/docs/cafe-score.md", () => {
  it.each(CHECKS)("%s", (_, problems) => {
    expect(problems(readWeb(FILE))).toEqual([]);
  });

  it("criterion 1: web/README.md links to it", () => {
    expect(existsSync(webPath(FILE)), `web/${FILE} exists`).toBe(true);
    expect(readWeb("README.md")).toMatch(/\]\((?:\.\/)?docs\/cafe-score\.md\)/);
  });
});

// Rules for this task's branch only: later the owner answers, and a later task
// may add the score to the code.
const onBranch = (git("branch", "--show-current") ?? "").startsWith(
  "factory/task-357-",
);
// origin/main first: the local main of a second checkout can be behind.
const base = ["origin/main", "main"]
  .map((ref) => git("merge-base", ref, "HEAD")?.trim())
  .find((commit) => commit);

describe.skipIf(!onBranch)("on the branch of task 357", () => {
  it("criterion 9: the owner has not answered yet", () => {
    expect(waitingProblems(readWeb(FILE))).toEqual([]);
  });

  it.skipIf(!base)("criterion 10: only docs, README and tests change", () => {
    const changed = [
      ...lines(git("diff", "--name-only", base!)),
      ...lines(
        git("ls-files", "--others", "--exclude-standard", "--full-name"),
      ),
    ];
    // The document must be among them, or the diff was not read.
    expect(changed).toContain(`web/${FILE}`);
    expect(
      changed.filter(
        (file) => !/^web\/(?:docs\/|tests\/|README\.md$)/.test(file),
      ),
    ).toEqual([]);
    expect(
      gitStatus("diff", "--quiet", base!, "--", "web/src", "web/scripts"),
    ).toBe(0);
  });
});

describe("the checks themselves", () => {
  const good = sampleDocument();

  /** The sample with one thing changed, which must be there to change. */
  function change(from: string | RegExp, to: string): string {
    const changed = good.replace(from, to);
    expect(changed, `nothing to change: ${String(from)}`).not.toBe(good);
    return changed;
  }

  it("RULES is read as the search uses it", () => {
    const rules = searchRules();
    expect([...rules.keys()].sort()).toEqual([
      "laptop_friendly",
      "laptop_policy",
      "noise",
      "outlets",
      "seating",
      "wifi",
    ]);
    for (const [fact, classes] of rules) {
      for (const [text, name] of classes) {
        const value = text === "true" ? true : text === "false" ? false : text;
        const mention = {
          attributes: { [fact]: { value, evidence: null, locator: null } },
        } as unknown as Parameters<typeof verdictsFor>[1][number];
        const verdicts = verdictsFor({ work_friendly: null }, [mention]);
        expect(
          Object.values(verdicts)
            .map(({ verdict }) => verdict)
            .filter((verdict) => verdict !== "unknown"),
          `${fact}: ${text}`,
        ).toEqual([name]);
      }
    }
  });

  it.each([...CHECKS, ["waiting", waitingProblems] as const])(
    "accept the sample: %s",
    (_, problems) => {
      expect(problems(good)).toEqual([]);
    },
  );

  it("the sample has the scores worked out by hand", () => {
    // 5 - 0.5 x 1 x 0.6 - 0.25 x 1.5 x 0.6 = 4.475, its parts rounded first.
    expect(good).toContain(
      "| 184 | BLACK BRICK | 3 | 2 | -0.23 | -0.30 | unknown | unknown | unknown | 4.47 | 4 |",
    );
    // Laptops 1.5, Wi-Fi (0.5 + 1) / 2, outlets 1, seating 0.75 x 0.6.
    expect(good).toContain(
      "| 417 | CAPITAL ONE CAFE | 3 | 4 | 1.50 | 0.75 | 1.00 | 0.45 | unknown | 8.70 | 9 |",
    );
  });

  it("accept padded tables, plain numbers, a true minus and an appendix", () => {
    const text = good
      .replace(/^\| (\S+) \|/gm, "|   $1    |")
      .replace(/\| -(\d)/g, "| \u2212$1")
      .replace(/\| 5\.00 \|/g, "| 5 |")
      .replace("Owner's", "Owner\u2019s")
      .concat("\n## Appendix\n\n```sql\n## not a heading\nselect 1;\n```\n");
    for (const [name, problems] of CHECKS) {
      expect(problems(text), name).toEqual([]);
    }
  });

  it("an owner's new setting asks for new scores, not for a new test", () => {
    const text = change("| Start | 5 |", "| Start | 4 |");
    expect(trialProblems(text).join("\n")).toMatch(/the points give/);
    expect(exampleSumProblems(text).join("\n")).toMatch(/another start/);
  });

  const BAD: ReadonlyArray<
    readonly [string, Check, string | RegExp, string, RegExp]
  > = [
    [
      "a missing section",
      sectionProblems,
      "## 4. Unknown facts",
      "Unknown facts",
      /No section "Unknown facts"/,
    ],
    [
      "sections in another order",
      sectionProblems,
      /(## 4\.[\s\S]*?)(## 5\.[\s\S]*?)(?=## 6\.)/,
      "$2$1",
      /order/,
    ],
    ["no meaning for 5", meaningProblems, "- **5**", "- **6**", /define 5/],
    [
      "a value of RULES without points",
      pointsTable,
      /^.*`weekdays_only` \| 0 .*\n/m,
      "",
      /No points for wifi: weekdays_only/,
    ],
    [
      "a value listed twice",
      pointsTable,
      /^(.*`loud` \| -1 .*\n)/m,
      "$1$1",
      /Two rows for noise: loud/,
    ],
    [
      "points that are not reading x weight",
      pointsTable,
      "| `quiet` | 1 | 0.75 | 0.75 |",
      "| `quiet` | 1 | 0.75 | 0.8 |",
      /reading x weight/,
    ],
    [
      "a bad value that adds points",
      pointsTable,
      "| `none` | -1 | 1 | -1 |",
      "| `none` | 1 | 1 | 1 |",
      /reads as well as/,
    ],
    [
      "points for something the search does not read",
      pointsTable,
      "| Noise | `noise` | `quiet`",
      "| Mood | `sentiment` | `positive` | 1 | 1 | 1 |\n| Noise | `noise` | `quiet`",
      /sentiment is not a fact/,
    ],
    [
      "an input without a reason",
      inputProblems,
      /\| Recency .*/,
      "| Recency | out | |",
      /No reason for Recency/,
    ],
    [
      "work_friendly counted",
      inputProblems,
      "work_friendly` | out",
      "work_friendly` | in",
      /must not add points/,
    ],
    [
      "limits outside 1 to 10",
      ruleProblems,
      "| Highest score | 10 |",
      "| Highest score | 11 |",
      /outside 1 to 10/,
    ],
    [
      "one document that counts for more than two",
      ruleProblems,
      "| Backed by 1 document | 0.6 |",
      "| Backed by 1 document | 1.5 |",
      /More documents count for less/,
    ],
    [
      "an unknown fact that costs points",
      unknownTextProblems,
      "adds 0 points",
      "takes 1 point",
      /adds 0 points/,
    ],
    [
      "a claim about 10 that the weights make untrue",
      unknownTextProblems,
      /\| 1\.5 \|/g,
      "| 5 |",
      /can reach the highest/,
    ],
    [
      "points for a fact marked unknown, by number",
      trialProblems,
      /(\| 184 \|.*?)unknown/,
      "$10.30",
      /3 facts have points, 2 are known/,
    ],
    [
      "points for a fact marked unknown, in words",
      trialProblems,
      /(\| 184 \|.*?)unknown/,
      "$1unknown (0.30)",
      /not a number: "unknown \(0\.30\)"/,
    ],
    [
      "an empty cell instead of unknown",
      trialProblems,
      /(\| 184 \|.*?)unknown/,
      "$1",
      /not a number/,
    ],
    [
      "a total that is not the sum",
      trialProblems,
      "| 4.47 | 4 |",
      "| 4.48 | 4 |",
      /the points give 4\.47, not 4\.48/,
    ],
    [
      "a score that is not the rounded total",
      trialProblems,
      "| 4.47 | 4 |",
      "| 4.47 | 5 |",
      /the rule gives 4, not 5/,
    ],
    [
      "points no stored value can give",
      trialProblems,
      /(\| 184 \| BLACK BRICK \| 3 \| 2 \| )-0\.23/,
      "$1-1.73",
      /no value of laptops gives/,
    ],
    [
      "a row missing from the trial table",
      countProblems,
      /^\| 1987 \|.*\n/m,
      "",
      /15 rows, the text says 16/,
    ],
    [
      "a text with another count",
      countProblems,
      "option A (16 cafes)",
      "option A (17 cafes)",
      /16 rows, the text says 17/,
    ],
    [
      "a count per number that is off",
      countProblems,
      /^(\| 9 \| )\d+( \|)$/m,
      "$199$2",
      /cafes score 9, not 99/,
    ],
    [
      "a cafe listed twice",
      countProblems,
      "| 611 | DEVOCION |",
      "| 608 | DEVOCION |",
      /Two rows for cafe 608/,
    ],
    [
      "a cafe below the floor in the table",
      countProblems,
      "| 184 | BLACK BRICK | 3 |",
      "| 184 | BLACK BRICK | 1 |",
      /Cafe 184 is below the floor/,
    ],
    [
      "no date for the data",
      countProblems,
      "Data read on 2026-12-29",
      "Data read lately",
      /Data read on/,
    ],
    [
      "a score of 11",
      spreadProblems,
      "| 8.70 | 9 |",
      "| 8.70 | 11 |",
      /11 is outside 1 to 10/,
    ],
    [
      "a score of 0",
      spreadProblems,
      "| 4.47 | 4 |",
      "| 4.47 | 0 |",
      /0 is outside 1 to 10/,
    ],
    [
      "nearly the same score for all",
      spreadProblems,
      /(\| \d+\.\d\d \| )\d+ \|$/gm,
      "$17 |",
      /Only 1 different[\s\S]*Over half/,
    ],
    [
      "an example whose parts do not add up",
      exampleSumProblems,
      "| Total | | 4.47 |",
      "| Total | | 4.57 |",
      /do not add up/,
    ],
    [
      "an example part that its evidence does not give",
      exampleSumProblems,
      "| Laptops | 1 | -0.23 |",
      "| Laptops | 1 | -0.38 |",
      /laptops gives -0\.225, not -0\.38/,
    ],
    [
      "an example part without evidence",
      exampleSumProblems,
      /^\| Wi-Fi \| 400 .*\n/m,
      "",
      /wi-fi has points but no evidence/,
    ],
    [
      "an example part without a mention id",
      exampleSumProblems,
      "| Wi-Fi | 400 |",
      "| Wi-Fi | |",
      /Mention is not a number/,
    ],
    [
      "one mention from two documents",
      exampleSumProblems,
      "| Outlets | 587 | 209 |",
      "| Outlets | 587 | 208 |",
      /mention 587 has two documents/,
    ],
    [
      "nine examples",
      exampleChoice,
      /### Example 9:[\s\S]*?(?=### Example 10:)/,
      "",
      /9 worked examples/,
    ],
    [
      "an example that is not in the trial table",
      exampleChoice,
      "(cafe 497)",
      "(cafe 498)",
      /498 is not in the trial table/,
    ],
    [
      "an example that differs from the trial table",
      exampleChoice,
      "| Laptops | 1 | -0.23 |",
      "| Laptops | 1 | -0.22 |",
      /184 differs from the trial table/,
    ],
    [
      "a cafe far below the floor",
      exampleChoice,
      "| 1 | 2 |\n\n## 8",
      "| 0 | 1 |\n\n## 8",
      /not just below/,
    ],
    [
      "a cafe below the floor that has a score",
      exampleChoice,
      "ABRACO (cafe 41)",
      "THAYER (cafe 1987)",
      /1987 below the floor has a score/,
    ],
    [
      "a floor option without a count",
      floorProblems,
      "different accounts | 13 |",
      "different accounts | |",
      /Cafes is not a number/,
    ],
    [
      "a stricter floor with more cafes",
      floorProblems,
      "different accounts | 13 |",
      "different accounts | 17 |",
      /C has more cafes than A/,
    ],
    [
      "no question on the floor",
      questionProblems,
      /3\. Is option A.*\n/,
      "",
      /No question on the floor/,
    ],
    [
      "an answer given for the owner",
      waitingProblems,
      "Status: waiting for the owner",
      "Status: approved",
      /holds more or less/,
    ],
    [
      "a claim that the owner approved",
      waitingProblems,
      "Data read on",
      "The owner has\napproved the floor. Data read on",
      /Claims/,
    ],
  ];

  it.each(BAD)("reject %s", (_, problems, from, to, message) => {
    expect(problems(change(from, to)).join("\n")).toMatch(message);
  });

  it("reject examples with no bad news or no disagreement", () => {
    // Every example but two loses its parts below zero.
    const text = good.replace(/(\| (?:Outlets|Wi-Fi) \| \d \| )-/g, "$1");
    expect(exampleChoice(text).join("\n")).toMatch(/2 with negative points/);
    const agreed = good.replace(
      /^(\| \S+ \| \d+ \| \d+ \| `(\w+)` \| )`\w+`/gm,
      (_row, start: string, fact: string) =>
        `${start}\`${{ outlets: "many", wifi: "good", seating: "ample", noise: "quiet", laptop_policy: "allowed" }[fact] ?? "yes"}\``,
    );
    expect(exampleChoice(agreed).join("\n")).toMatch(/sources disagree/);
  });

  it.each(["", " \n\n", "# Cafe score\n"])(
    "reject an empty document: %j",
    (text) => {
      for (const [name, problems] of CHECKS) {
        expect(problems(text), name).not.toEqual([]);
      }
    },
  );
});
