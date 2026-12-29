// @vitest-environment node
//
// Task 382: the "Longer summaries" section of `npm run summaries`, criteria 1
// to 6 and 8 on the function that builds it. The command is tested in
// tests/longer-summaries-command.test.ts. No network.
//
// Surface pinned here. `web/src/lib/public/summary-coverage.ts` also exports
// `longerSummaries(data)`: `{ text, exitCode }`, pure, exitCode 0 or 1. In
// `text`:
// - the first line holds "Longer summaries";
// - four lines "Above the floor: N", "With a summary: N", "With a bad point: N"
//   and "With a stored bad value: N", each once. All count cafes; the last two
//   are of the summarised cafes;
// - a cafe is named on a line that starts with its id, then its name. One above
//   the floor without a summary has its attribute keys on that line;
// - a summarised cafe has such a line, followed by its sentences, a line
//   "Good points: ...", a line "Bad points: ..." (or "Good:", "Bad:") and the
//   liking wording. Without points of a kind the line is left out, or empty, or
//   says none;
// - a cafe with a stored bad value and no bad point is also named apart from
//   its own entry.
// `isAboveFloor`, `cafeOverview` and `POINT_KINDS` come from `cafe-overview.ts`:
// a gap cannot be made from data alone when that file is right, so some tests
// replace one of them. `summaryCoverage` and `summaryReport` stay as they are.
//
// Left open: the other wording, the order of the cafes and lists, whether
// `opens` and `closes` are among the keys, and a cafe with several bad values
// of which only some have a point (the spec counts cafes).
//
// Real data: the committed fixture; `liveAbove` and `liveBelow` (task 380, the
// values of all 75 live cafes above the floor). Checked again read-only on
// 2026-12-29 in `cafes` and `cafe_mentions`: 75 above the floor, 30 of them
// with a bad value. `LIVE_NAMES` are real business names of those cafes.
//
// Writes: none, the module is pure.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  countsIn,
  expectEntry,
  independentFloor,
  namedIn,
  type Summary,
} from "../../../tests/helpers/longer-summaries";
import { liveAbove, liveBelow } from "../../../tests/helpers/overview-live";
import { BAD_WORDS } from "../../../tests/helpers/overview-sentences";
import { webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
} from "../../../tests/helpers/search-cafes";
import type { Values } from "../../../tests/helpers/summary-sample";
import {
  overviewMentions,
  overviewSample,
  timelineSample,
} from "../../../tests/helpers/timeline-sample";
import { cafeOverview } from "./cafe-overview";
import type { PublicDataset } from "./data";

type Overview = typeof import("./cafe-overview");
interface Section {
  text: string;
  exitCode: number;
}

/** The section, with parts of `cafe-overview.ts` replaced when asked. */
async function section(
  data: PublicDataset,
  replaced: Partial<Overview> = {},
): Promise<Section> {
  vi.resetModules();
  vi.doMock("./cafe-overview", async (original) => ({
    ...(await original<Overview>()),
    ...replaced,
  }));
  const { longerSummaries } = (await import(
    /* @vite-ignore */ webPath("src/lib/public/summary-coverage.ts")
  )) as { longerSummaries?: (data: PublicDataset) => Section };
  if (longerSummaries === undefined) {
    throw new Error("Expected summary-coverage.ts to export longerSummaries");
  }
  return longerSummaries(data);
}

afterEach(() => {
  vi.doUnmock("./cafe-overview");
  vi.resetModules();
});

/** `cafeOverview`, with the summary of one cafe changed. */
const changing =
  (id: number, change: (summary: Summary) => ReturnType<typeof cafeOverview>) =>
  (data: PublicDataset, cafeId: number) => {
    const given = cafeOverview(data, cafeId);
    return cafeId === id && given?.kind === "summary" ? change(given) : given;
  };

const LIVE_NAMES = [
  "Nook",
  "DEVOCION",
  "DEVOCION",
  "Devoción",
  "Càphê Đen",
  "ROOM 205",
  "787 COFFEE",
  "7 GRAMS CAFFE",
  "Espresso 77",
  "MILK & PULL",
  "FELIX ROASTING CO.",
  "B-CUP CAFE",
  "SWEETLEAF COFFEE ROASTERS",
];

/** Cafes 501, 502, ...: each a list of mentions, in documents of their own. */
const cafesOf = (...cafes: Values[][]): PublicDataset =>
  dataset(
    cafes.map((_, i) => searchCafe({ id: 501 + i, name: `PLACE ${i}` })),
    cafes.flatMap((mentions, i) =>
      mentions.map((values, nth) => ({
        ...searchMention(501 + i, values),
        document_id: 100 * i + nth + 1,
        sentiment: "positive",
      })),
    ),
  );

const GOOD: Values[] = [{ wifi: "good" }, { noise: "quiet" }];
const BAD: Values[] = [{ wifi: "none" }, { noise: "quiet" }];
/** Above the floor, but no value has words. */
const UNWORDED: Values[] = [{ wifi: "carrier pigeon" }, { parking: "yes" }];
/** One document short of the floor, with a bad value. */
const SHORT: Values[] = [{ wifi: "none", noise: "quiet" }];

const liveData = (): PublicDataset => {
  const shapes = [...liveAbove(), ...liveBelow()];
  return {
    ...dataset(
      shapes.map((_, i) =>
        searchCafe({
          id: i + 1,
          name: LIVE_NAMES[i % LIVE_NAMES.length]!,
        }),
      ),
    ),
    mentions: shapes.flatMap((shape, i) =>
      overviewMentions(i + 1, 100 * (i + 1), shape),
    ),
  };
};

const cafeIn = (data: PublicDataset, id: number) =>
  data.cafes.find((cafe) => cafe.id === id)!;

describe("criteria 1 and 2: the counts and every summary", () => {
  it.each<[string, () => PublicDataset, number | null, number | null]>([
    ["the fixture", loadFixture, 5, null],
    ["the live shapes", liveData, 75, 30],
    ["the overview sample", overviewSample, null, null],
    ["the timeline sample", timelineSample, null, null],
    ["real cafes with excluded and unconfirmed rows", liveSample, null, null],
  ])("sweep: %s", async (_name, load, aboveFloor, withBad) => {
    const data = load();
    const { above, bad } = independentFloor(data);
    if (aboveFloor !== null) expect(above).toHaveLength(aboveFloor);
    if (withBad !== null) expect(bad).toHaveLength(withBad);

    const { text, exitCode } = await section(data);
    expect(text.trimStart().split("\n")[0]).toMatch(/longer summaries/i);
    expect(countsIn(text)).toEqual({
      above: above.length,
      summary: above.length,
      badPoint: bad.length,
      badValue: bad.length,
    });
    expect(exitCode).toBe(0);
    for (const cafe of data.cafes) {
      const named = namedIn(text, cafe);
      if (!above.includes(cafe.id)) {
        expect(named, `cafe ${cafe.id}`).toEqual([]);
        continue;
      }
      expect(named, `cafe ${cafe.id}`).toHaveLength(1);
      const summary = cafeOverview(data, cafe.id) as Summary;
      expectEntry(text, cafe, data.cafes, summary);
    }
  });

  it("counts no excluded cafe, unconfirmed mention or mention of no cafe", async () => {
    const data = cafesOf(GOOD, BAD, BAD);
    data.cafes[1]!.match_exclude = "generic_name";
    for (const mention of data.mentions) {
      if (mention.cafe_id === 503 && "wifi" in mention.attributes) {
        mention.needs_review = true;
      }
    }
    data.mentions.push(
      ...[null, null, 999999, 999999].map((cafe_id, i) => ({
        ...searchMention(0, BAD[i % 2]),
        id: 900 + i,
        document_id: 900 + i,
        cafe_id,
      })),
    );
    const { text, exitCode } = await section(data);
    expect(countsIn(text)).toEqual({
      above: 1,
      summary: 1,
      badPoint: 0,
      badValue: 0,
    });
    expect(exitCode).toBe(0);
  });

  it.each(BAD_WORDS.map(([key, value]) => [key, value] as const))(
    "%s %s is a stored bad value with a bad point",
    async (key, value) => {
      const other: Values =
        key === "wifi" ? { noise: "quiet" } : { wifi: "good" };
      const { text, exitCode } = await section(
        cafesOf(GOOD, [{ [key]: value }, other]),
      );
      expect(countsIn(text)).toEqual({
        above: 2,
        summary: 2,
        badPoint: 1,
        badValue: 1,
      });
      expect(exitCode).toBe(0);
    },
  );

  it("counts a cafe once, however many bad values and mentions it has", async () => {
    const { text, exitCode } = await section(
      cafesOf([
        { wifi: "none", outlets: "none" },
        { wifi: "none", noise: "loud" },
        { wifi: "good", seating: "limited" },
      ]),
    );
    expect(countsIn(text)).toMatchObject({ badPoint: 1, badValue: 1 });
    expect(exitCode).toBe(0);
  });

  it("reads attributes named like built-in properties as unknown ones", async () => {
    const { text, exitCode } = await section(
      cafesOf([
        { wifi: "good", constructor: "no", toString: "none" } as Values,
        { hasOwnProperty: "loud" } as unknown as Values,
      ]),
    );
    expect(countsIn(text)).toEqual({
      above: 1,
      summary: 1,
      badPoint: 0,
      badValue: 0,
    });
    expect(exitCode).toBe(0);
  });

  it("keeps a name with line breaks on one line, and other names as stored", async () => {
    const data = cafesOf(GOOD, GOOD, GOOD, GOOD);
    const names = [
      "TWO\nAbove the floor: 9\r\nLINES",
      "El Rincón  Naranjaleño",
      "茶水站",
      "Cafe\u0301 ☕ 100%",
    ];
    data.cafes.forEach((cafe, i) => (cafe.name = names[i]!));
    const { text } = await section(data);
    expect(countsIn(text).above).toBe(4);
    expect(
      namedIn(text, { id: 501, name: "TWO Above the floor: 9" }),
    ).toHaveLength(1);
    for (const cafe of data.cafes.slice(1)) {
      expect(namedIn(text, cafe), cafe.name).toHaveLength(1);
    }
  });
});

describe("criterion 3: above the floor without a summary", () => {
  it("names the cafe with its attribute keys, and exits 1", async () => {
    const data = cafesOf(GOOD, UNWORDED, SHORT);
    data.mentions.push({
      ...searchMention(502, { crowding: "packed" }, true),
      id: 900,
    });
    expect(cafeOverview(data, 502)).toMatchObject({ sentences: [] });

    const { text, exitCode } = await section(data);
    expect(exitCode).toBe(1);
    expect(countsIn(text)).toMatchObject({ above: 2, summary: 1 });
    const named = namedIn(text, cafeIn(data, 502));
    expect(named).toHaveLength(1);
    expect(named[0]).toMatch(/\bwifi\b/);
    expect(named[0]).toMatch(/\bparking\b/);
    expect(named[0]).not.toMatch(/crowding|carrier pigeon/);
    expect(namedIn(text, cafeIn(data, 501))).toHaveLength(1);
    expect(namedIn(text, cafeIn(data, 503))).toEqual([]);
  });

  it("one gap among the 75 live cafes is enough: there is no 90% here", async () => {
    const data = liveData();
    data.cafes.push(searchCafe({ id: 9001, name: "GAP" }));
    data.mentions.push(
      ...UNWORDED.map((values, i) => ({
        ...searchMention(9001, values),
        id: 90010 + i,
        document_id: 90010 + i,
      })),
    );
    const { text, exitCode } = await section(data);
    expect(countsIn(text)).toMatchObject({ above: 76, summary: 75 });
    expect(namedIn(text, cafeIn(data, 9001))).toHaveLength(1);
    expect(exitCode).toBe(1);
  });

  it.each<[string, (summary: Summary) => ReturnType<typeof cafeOverview>]>([
    [
      "only blank sentences",
      (one) => ({
        ...one,
        sentences: ["", " \t\n", "\u00a0"].map((text) => ({
          text,
          mentionIds: [1],
        })),
      }),
    ],
    ["not enough", () => ({ kind: "not-enough", known: [] })],
    ["nothing", () => null],
  ])(
    "a cafe for which cafeOverview gives %s is a gap",
    async (_name, change) => {
      const data = cafesOf(GOOD, GOOD);
      const { text, exitCode } = await section(data, {
        cafeOverview: changing(502, change),
      });
      expect(countsIn(text)).toMatchObject({ above: 2, summary: 1 });
      expect(namedIn(text, cafeIn(data, 502))[0]).toMatch(
        /wifi.*noise|noise.*wifi/,
      );
      expect(exitCode).toBe(1);
    },
  );

  it("one sentence that is not blank is a summary", async () => {
    const data = cafesOf(GOOD);
    const { text, exitCode } = await section(data, {
      cafeOverview: changing(501, (one) => ({
        ...one,
        sentences: [{ text: " ", mentionIds: [] }, ...one.sentences],
      })),
    });
    expect(countsIn(text)).toMatchObject({ above: 1, summary: 1 });
    expect(exitCode).toBe(0);
  });

  it("the floor is counted with isAboveFloor, not from the summaries", async () => {
    const data = cafesOf(GOOD, GOOD, SHORT);
    const none = await section(data, { isAboveFloor: () => false });
    expect(countsIn(none.text)).toMatchObject({ above: 0, summary: 2 });
    expect(none.exitCode).toBe(1);
    const all = await section(data, { isAboveFloor: () => true });
    expect(countsIn(all.text)).toMatchObject({ above: 3, summary: 2 });
    expect(namedIn(all.text, cafeIn(data, 503))).toHaveLength(1);
    expect(all.exitCode).toBe(1);
  });

  it("a gap is not hidden by a summary of a cafe below the floor", async () => {
    const data = cafesOf(GOOD, GOOD, SHORT);
    const { text, exitCode } = await section(data, {
      cafeOverview: (given, id) =>
        id === 502 ? null : cafeOverview(given, id === 503 ? 501 : id),
    });
    expect(namedIn(text, cafeIn(data, 502))).not.toEqual([]);
    expect(exitCode).toBe(1);
  });
});

describe("criterion 4: a stored bad value without a bad point", () => {
  const noBad = (one: Summary): Summary => ({ ...one, bad: [] });

  it("names the cafe apart from its entry, and exits 1", async () => {
    const data = cafesOf(GOOD, BAD, BAD);
    const { text, exitCode } = await section(data, {
      cafeOverview: changing(503, noBad),
    });
    expect(countsIn(text)).toEqual({
      above: 3,
      summary: 3,
      badPoint: 1,
      badValue: 2,
    });
    expect(exitCode).toBe(1);
    expect(namedIn(text, cafeIn(data, 501))).toHaveLength(1);
    expect(namedIn(text, cafeIn(data, 502))).toHaveLength(1);
    expect(namedIn(text, cafeIn(data, 503))).toHaveLength(2);
  });

  it("exits 1 for a bad point without a stored bad value", async () => {
    const [point] = (cafeOverview(cafesOf(BAD), 501) as Summary).bad;
    const { text, exitCode } = await section(cafesOf(GOOD), {
      cafeOverview: changing(501, (one) => ({ ...one, bad: [point!] })),
    });
    expect(countsIn(text)).toMatchObject({ badPoint: 1, badValue: 0 });
    expect(exitCode).toBe(1);
  });

  it("is not hidden by another cafe with a bad point too many", async () => {
    const data = cafesOf(GOOD, BAD);
    const { bad } = cafeOverview(data, 502) as Summary;
    const { text, exitCode } = await section(data, {
      cafeOverview: (given, id) => {
        const one = cafeOverview(given, id) as Summary;
        return { ...one, bad: id === 501 ? bad : [] };
      },
    });
    expect(namedIn(text, cafeIn(data, 502))).toHaveLength(2);
    expect(exitCode).toBe(1);
  });

  it("stored values are read with the exported table", async () => {
    const { text, exitCode } = await section(cafesOf(GOOD, BAD), {
      POINT_KINDS: {},
    });
    expect(countsIn(text)).toMatchObject({ badPoint: 1, badValue: 0 });
    expect(exitCode).toBe(1);
  });
});

describe("criterion 5: no cafe above the floor", () => {
  it.each<[string, PublicDataset]>([
    ["no cafes at all", dataset([])],
    ["a cafe without mentions", dataset([searchCafe()])],
    ["one document short, with a bad value", cafesOf(SHORT)],
    ["one fact short", cafesOf([{ wifi: "none" }, { wifi: "none" }])],
    ["opening times only", cafesOf([{ opens: "07:00" }, { open_late: true }])],
  ])("%s: 0 and 0, exit code 0", async (_name, data) => {
    const { text, exitCode } = await section(data);
    expect(countsIn(text)).toEqual({
      above: 0,
      summary: 0,
      badPoint: 0,
      badValue: 0,
    });
    expect(exitCode).toBe(0);
    expect(text).not.toMatch(/NaN|undefined|null/);
    for (const cafe of data.cafes) expect(namedIn(text, cafe)).toEqual([]);
  });
});

describe("criteria 6 and 8: the same again, and nothing private", () => {
  it("gives the same text twice and keeps its input", async () => {
    const data = deepFreeze(liveData());
    const first = await section(data);
    expect(await section(data)).toEqual(first);
  });

  it("prints no quote, address, link or person", async () => {
    const data = loadFixture();
    for (const cafe of data.cafes) cafe.address = "MARKED address";
    for (const mention of data.mentions) {
      mention.evidence = "MARKED quote";
      for (const one of Object.values(mention.attributes)) {
        one.evidence = "MARKED quote";
      }
    }
    for (const document of data.documents) {
      document.title = "MARKED title";
      document.account_handle = "MARKED person";
    }
    for (const creator of data.creators) creator.name = "MARKED person";
    const { text } = await section(data);
    expect(countsIn(text).summary).toBe(5);
    expect(text).not.toMatch(/MARKED|https?:/);
  });
});
