// @vitest-environment node
//
// Task 364: how many cafes get a summary line, criteria 2 to 5 on the function
// that builds the report. The command is tested in
// tests/summaries-command.test.ts. No network.
//
// Surface pinned here, because task 382 adds a section to the same command.
// `web/src/lib/public/summary-coverage.ts` is pure and exports:
// - `summaryCoverage(data)`: the counts, as data (see `Coverage` in
//   tests/helpers/summary-coverage.ts). `withFact` is counted from the
//   mentions, not through `cafeFacts`. `attributes` in a gap holds the
//   cafe's confirmed attribute keys, each once.
// - `summaryReport(coverage, { source, time })`: `{ text, exitCode }`, with
//   `source` "fixture" or "live" and `time` a Date. exitCode is 0 or 1.
//
// Only eligible cafes (`match_exclude` null) are counted, as on every public
// page. Left open: the wording, the order of the lists, how the percentage is
// rounded in the text, and whether a gap also names `opens` and `closes`.
//
// Imported by path so the type-check passes before the file exists.
// `server-only` is NOT mocked: the module must not pull in the data reader.
//
// Real data: the committed fixture, and `liveSample` / `liveShapes`, read from
// `cafes` and `cafe_mentions`. Checked again read-only on 2026-12-29: 4,500
// eligible cafes, 253 with a descriptive fact, 1 with hours only, 113 known
// only from mentions that need review, 6 excluded cafes with mentions.
//
// Writes: none, the module is pure.
import { describe, expect, it } from "vitest";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
} from "../../../tests/helpers/search-cafes";
import {
  counted,
  differingLines,
  independentCount,
  linesAbout,
  ownPart,
  type Coverage,
} from "../../../tests/helpers/summary-coverage";
import { liveShapes, type Value } from "../../../tests/helpers/summary-sample";
import type { PublicDataset } from "./data";

interface Report {
  text: string;
  exitCode: number;
}
interface CoverageModule {
  summaryCoverage(data: PublicDataset): Coverage;
  summaryReport(
    coverage: Coverage,
    run: { source: "fixture" | "live"; time: Date },
  ): Report;
}

const load = async () =>
  (await import(
    /* @vite-ignore */ webPath("src/lib/public/summary-coverage.ts")
  )) as CoverageModule;

const TIME = new Date("2026-12-29T15:04:05Z");

async function run(data: PublicDataset) {
  const { summaryCoverage, summaryReport } = await load();
  const coverage = summaryCoverage(data);
  return {
    coverage,
    report: summaryReport(coverage, { source: "fixture", time: TIME }),
  };
}

const byId = <T extends { id: number }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => a.id - b.id);

/** One cafe per entry, ids from 501, each with one confirmed mention. */
const cafesWith = (...values: Array<Record<string, Value>>): PublicDataset =>
  dataset(
    values.map((_, i) => searchCafe({ id: 501 + i, name: `PLACE ${i}` })),
    values.map((value, i) => searchMention(501 + i, value)),
  );

const WORDED = { wifi: "good" };
/** A confirmed attribute with a value the summary has no words for. */
const UNWORDED = { wifi: "carrier pigeon" };
const mixed = (worded: number, unworded: number) =>
  cafesWith(
    ...Array.from({ length: worded }, () => WORDED),
    ...Array.from({ length: unworded }, () => UNWORDED),
  );

const shapesData = (): PublicDataset => {
  const shapes = liveShapes();
  return dataset(
    shapes.map(({ category }, i) =>
      searchCafe({ id: i + 1, name: `CAFE ${i + 1}`, category }),
    ),
    shapes.flatMap(({ mentions }, i) =>
      mentions.map((values) => searchMention(i + 1, values)),
    ),
  );
};

describe("criterion 2: the counts equal an independent count", () => {
  it.each<[string, () => PublicDataset]>([
    ["the fixture", loadFixture],
    ["real cafes with excluded and unconfirmed rows", liveSample],
    ["real combinations of attributes", shapesData],
  ])("sweep: %s", async (_label, sample) => {
    const data = sample();
    const expected = independentCount(data);
    expect(expected.withLine).toBeGreaterThan(0);

    const { coverage, report } = await run(data);
    expect(coverage).toMatchObject({
      eligible: expected.eligible,
      withFact: expected.withFact,
      withLine: expected.withLine,
    });
    expect(coverage.percent).toBeCloseTo(
      (100 * expected.withLine) / expected.withFact,
      6,
    );
    expect(byId(coverage.lines)).toEqual(byId(expected.lines));
    expect(coverage.missing.map(({ id }) => id).sort()).toEqual(
      expected.missing.map(({ id }) => id).sort(),
    );
    for (const cafe of expected.lines) {
      expect(linesAbout(report.text, cafe, cafe.line), cafe.name).toHaveLength(
        1,
      );
    }
  });

  it("the text says each count and the percentage", async () => {
    const data = mixed(19, 1);
    data.cafes.push(...[1, 2, 3].map((id) => searchCafe({ id })));
    const { report } = await run(data);
    expect(counted(report.text, /eligible/i, 23)).not.toEqual([]);
    expect(counted(report.text, /fact/i, 20)).not.toEqual([]);
    expect(counted(report.text, /line/i, 19)).not.toEqual([]);
    expect(ownPart(report.text).join("\n")).toMatch(/\b95(\.0+)?\s?%/);
  });

  it("an excluded cafe is in no count and no list", async () => {
    const data = cafesWith(WORDED, WORDED, UNWORDED);
    data.cafes[1]!.match_exclude = "generic_name";
    data.cafes[2]!.match_exclude = "generic_name";
    const { coverage } = await run(data);
    expect(coverage).toMatchObject({ eligible: 1, withFact: 1, withLine: 1 });
    expect(coverage.missing).toEqual([]);
    expect(coverage.lines.map(({ id }) => id)).toEqual([501]);
  });

  it("a mention that needs review counts for nothing, also beside a confirmed one", async () => {
    const data = dataset(
      [searchCafe({ id: 1 }), searchCafe({ id: 2 })],
      [
        searchMention(1, WORDED, true),
        searchMention(2, UNWORDED),
        searchMention(2, { noise: "quiet" }, true),
      ],
    );
    const { coverage } = await run(data);
    expect(coverage).toMatchObject({ eligible: 2, withFact: 1, withLine: 0 });
    expect(coverage.missing.map(({ id }) => id)).toEqual([2]);
    expect(coverage.missing[0]!.attributes).toEqual(["wifi"]);
  });

  it("opens and closes are not descriptive, open_late is", async () => {
    const { coverage } = await run(
      cafesWith(
        { opens: "07:00" },
        { closes: "22:00" },
        { opens: "07:00", closes: "22:00" },
        { opens: "07:00", open_late: false },
        {},
      ),
    );
    expect(coverage).toMatchObject({ eligible: 5, withFact: 1, withLine: 1 });
    expect(coverage.lines[0]!.id).toBe(504);
  });

  it("mentions of no cafe, or of a cafe not in the data, are ignored", async () => {
    const data = cafesWith(WORDED);
    data.mentions.push(
      { ...searchMention(0, WORDED), id: 90, cafe_id: null },
      { ...searchMention(999999, WORDED), id: 91 },
    );
    const { coverage } = await run(data);
    expect(coverage).toMatchObject({ eligible: 1, withFact: 1, withLine: 1 });
  });

  it.each<[string, Record<string, Value>]>([
    ["a value outside the vocabulary", UNWORDED],
    ["the right word in the wrong case", { wifi: "GOOD" }],
    ["an empty text", { best_times: "" }],
    ["a blank text", { best_times: " \t " }],
    ["an empty list", { vibe: [] }],
    ["a list of unknown values", { vibe: ["grungy", "☕"] }],
    ["the wrong type", { open_late: "yes" }],
    ["a time limit out of range", { time_limit_minutes: 0 }],
    ["an attribute the summary does not know", { parking: "yes" }],
  ])("%s is a gap, not silently left out", async (_label, values) => {
    const { coverage } = await run(cafesWith(values));
    expect(coverage).toMatchObject({ withFact: 1, withLine: 0, percent: 0 });
    expect(coverage.missing).toEqual([
      { id: 501, name: "PLACE 0", attributes: Object.keys(values) },
    ]);
  });

  it("a cafe whose sources disagree on everything has a line", async () => {
    const data = dataset(
      [searchCafe({ id: 1 })],
      [
        searchMention(1, { bathroom: "yes" }),
        searchMention(1, { bathroom: "no" }),
      ],
    );
    const { coverage } = await run(data);
    expect(coverage.lines[0]!.line).toMatch(/reports vary/i);
    expect(coverage.missing).toEqual([]);
  });

  it("branches with one name, and names that hold one another, stay apart", async () => {
    const names = ["DEVOCION", "DEVOCION", "Devoción", "DEVOCION 2", "NA"];
    const ids = [611, 61, 6, 1, 11];
    const data = dataset(
      names.map((name, i) => searchCafe({ id: ids[i]!, name })),
      ids.map((id) => searchMention(id, WORDED)),
    );
    const { coverage, report } = await run(data);
    expect(coverage.withLine).toBe(5);
    const listed = ownPart(report.text).filter((line) =>
      line.includes(coverage.lines[0]!.line),
    );
    expect(listed).toHaveLength(5);
  });

  it("names are printed as stored", async () => {
    const names = ["El Rincón  Naranjaleño", "茶水站", "Cafe\u0301 ☕", "100%"];
    const data = dataset(
      names.map((name, i) => searchCafe({ id: 701 + i, name })),
      names.map((_, i) => searchMention(701 + i, WORDED)),
    );
    const { coverage, report } = await run(data);
    for (const cafe of coverage.lines) {
      expect(linesAbout(report.text, cafe, cafe.line), cafe.name).toHaveLength(
        1,
      );
    }
    expect(coverage.lines.map(({ name }) => name).sort()).toEqual(
      [...names].sort(),
    );
  });
});

describe("criterion 3: the same data gives the same report", () => {
  it("twice on frozen data, and only the time's line changes with the time", async () => {
    const { summaryCoverage, summaryReport } = await load();
    const data = deepFreeze(liveSample());
    const coverage = deepFreeze(summaryCoverage(data));
    expect(summaryCoverage(data)).toEqual(coverage);

    const at = (time: Date) =>
      summaryReport(coverage, { source: "fixture", time }).text;
    expect(at(TIME)).toBe(at(new Date(TIME)));
    expect(
      differingLines(at(TIME), at(new Date("2025-03-04T09:41:12Z"))),
    ).toHaveLength(1);
  });

  it("the text says which source was read", async () => {
    const { summaryCoverage, summaryReport } = await load();
    const coverage = summaryCoverage(cafesWith(WORDED));
    const from = (source: "fixture" | "live") =>
      summaryReport(coverage, { source, time: TIME }).text;
    expect(from("fixture")).toMatch(/fixture/i);
    expect(from("fixture")).not.toMatch(/\blive\b/i);
    expect(from("live")).toMatch(/\blive\b/i);
    expect(from("live")).not.toMatch(/fixture/i);
  });
});

describe("criterion 4: under 90% is an error that names the cafes", () => {
  it("names each missing cafe with its attribute keys", async () => {
    const data = dataset(
      [
        searchCafe({ id: 501, name: "WORDED PLACE" }),
        searchCafe({ id: 502, name: "Café Sin Palabras" }),
        searchCafe({ id: 503, name: "茶水站" }),
      ],
      [
        searchMention(501, WORDED),
        searchMention(502, { ...UNWORDED, vibe: [] }),
        searchMention(502, { ...UNWORDED, parking: "yes" }),
        searchMention(503, { best_times: "" }),
      ],
    );
    const { coverage, report } = await run(data);
    expect(report.exitCode).toBe(1);
    const gaps = byId(coverage.missing);
    expect(gaps.map(({ id }) => id)).toEqual([502, 503]);
    expect([...gaps[0]!.attributes].sort()).toEqual([
      "parking",
      "vibe",
      "wifi",
    ]);
    expect(
      linesAbout(report.text, gaps[0]!, "parking", "vibe", "wifi"),
    ).toHaveLength(1);
    expect(linesAbout(report.text, gaps[1]!, "best_times")).toHaveLength(1);
  });

  it.each([
    [9, 1, 0],
    [8, 1, 1],
    [90, 10, 0],
    [89, 11, 1],
    [91, 9, 0],
    // 89.95% and 89.99%: rounding must not let them pass.
    [1799, 201, 1],
    [8999, 1001, 1],
    [1, 0, 0],
    [0, 1, 1],
  ])(
    "%i with a line and %i without: exit code %i",
    async (worded, unworded, exitCode) => {
      const { summaryReport } = await load();
      const withFact = worded + unworded;
      const coverage: Coverage = {
        eligible: withFact,
        withFact,
        withLine: worded,
        percent: (100 * worded) / withFact,
        missing: Array.from({ length: unworded }, (_, i) => ({
          id: 20001 + i,
          name: "GAP",
          attributes: ["wifi"],
        })),
        lines: Array.from({ length: worded }, (_, i) => ({
          id: i + 1,
          name: "OK",
          line: "Cafe, has Wi-Fi",
        })),
      };
      const report = summaryReport(coverage, { source: "live", time: TIME });
      expect(report.exitCode).toBe(exitCode);
    },
  );

  it("exactly 90% from real counting passes and still names the gap", async () => {
    const { coverage, report } = await run(mixed(18, 2));
    expect(coverage.percent).toBeCloseTo(90, 6);
    expect(report.exitCode).toBe(0);
    for (const gap of coverage.missing) {
      expect(linesAbout(report.text, gap, "wifi")).toHaveLength(1);
    }
  });

  it("cafes without a fact do not lower the share", async () => {
    const data = cafesWith(WORDED);
    for (let id = 1; id <= 50; id++) data.cafes.push(searchCafe({ id }));
    const { coverage, report } = await run(data);
    expect(coverage).toMatchObject({ eligible: 51, percent: 100 });
    expect(report.exitCode).toBe(0);
  });
});

describe("criterion 5: no cafe with a fact", () => {
  it.each<[string, PublicDataset, number]>([
    ["no cafes at all", dataset([]), 0],
    ["cafes without mentions", dataset([searchCafe()]), 1],
    ["hours only", cafesWith({ opens: "07:00", closes: "19:00" }), 1],
    [
      "only a mention that needs review",
      dataset([searchCafe()], [searchMention(1, WORDED, true)]),
      1,
    ],
  ])("%s: 0 and 0, exit code 0", async (_label, data, eligible) => {
    const { coverage, report } = await run(data);
    expect(coverage).toEqual({
      eligible,
      withFact: 0,
      withLine: 0,
      percent: null,
      missing: [],
      lines: [],
    });
    expect(report.exitCode).toBe(0);
    expect(counted(report.text, /fact/i, 0)).not.toEqual([]);
    expect(counted(report.text, /line/i, 0)).not.toEqual([]);
    expect(report.text).not.toMatch(/NaN|Infinity|undefined|null/);
  });
});
