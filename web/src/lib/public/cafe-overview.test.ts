// @vitest-environment node
//
// Task 380: the summary facts of a cafe, acceptance criteria 1 to 10. No
// network. Criterion 11 is the three commands themselves.
//
// Task 381 gave the name `cafeOverview` to the whole summary of a cafe, so the
// function tested here is now `overviewFacts`. Nothing else changed.
//
// Surface pinned here, because tasks 381 to 383 build on it.
// `web/src/lib/public/cafe-overview.ts` exports:
// - `isAboveFloor(confirmedMentions)`: boolean.
// - `overviewFacts(cafe, confirmedMentions)`: `{ aboveFloor, points, liking,
//   known }`, with the shapes below. Like `cafeFacts`, it skips mentions that
//   need review and mentions of another cafe. `points` does not depend on the
//   floor (criterion 3 asks for a point from one mention); `liking` is null
//   below it.
// - `POINT_KINDS`: attribute -> Map of stored value -> "good", "bad" or
//   "neither", for every enum and boolean value of the vocabulary. A list
//   attribute (vibe, seating_types) has its single values as keys.
//
// It is imported by path so the type-check passes before the file exists.
// `server-only` is deliberately NOT mocked: the real package throws here, so
// these tests also fail if the module pulls in the server-only data file.
//
// Left open by the spec, so not decided here: `known` for a cafe above the
// floor; one vibe point or one for each vibe, and the same for items to order;
// whether bright with dim gives a mixed point on lighting; whether two bad
// values of different strength (seating limited and very_limited) make a bad or
// a mixed point; whether crowding busy with moderate, both "neither", gives a
// point; how unstated sentiments are worded.
//
// Writes: none, the module is pure. "Same load twice" becomes: repeated and
// shuffled calls on a deep-frozen input give equal results.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { liveAbove, liveBelow } from "../../../tests/helpers/overview-live";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  BOOLS,
  ENUM_LISTS,
  ENUMS,
  SINGLES,
  type Value,
  type Values,
} from "../../../tests/helpers/summary-sample";
import {
  OVERVIEW_CAFES,
  overviewMentions,
  overviewSample,
  timelineSample,
  type OverviewMention,
} from "../../../tests/helpers/timeline-sample";
import { datasetSchema } from "../data/schema";
import type { Dataset, Mention } from "../data/types";
import { cafeFacts } from "./cafe-summary";
import type { PublicDataset } from "./data";

const MODULE = "src/lib/public/cafe-overview.ts";

type Listed = "good" | "bad" | "neither";

interface Point {
  subject: string;
  kind: "good" | "bad" | "mixed";
  label: string;
  mentionIds: number[];
}
interface Known {
  subject: string;
  label: string;
  mentionIds: number[];
}
interface Liking {
  positive: number;
  neutral: number;
  mixed: number;
  negative: number;
  unstated: number;
  total: number;
  wording: string;
}
interface Overview {
  aboveFloor: boolean;
  points: { good: Point[]; bad: Point[] };
  liking: Liking | null;
  known: Known[];
}
type PublicMention = PublicDataset["mentions"][number];

interface OverviewModule {
  isAboveFloor(confirmed: readonly PublicMention[]): boolean;
  overviewFacts(
    cafe: { id: number; work_friendly: boolean | null },
    confirmed: readonly PublicMention[],
  ): Overview;
  POINT_KINDS: Readonly<Record<string, ReadonlyMap<unknown, Listed>>>;
}

let loaded: Partial<OverviewModule> = {};

beforeAll(async () => {
  const file = webPath(MODULE);
  if (existsSync(file)) {
    loaded = (await import(/* @vite-ignore */ file)) as OverviewModule;
  }
});

function exported<K extends keyof OverviewModule>(name: K): OverviewModule[K] {
  const found = loaded[name];
  if (found === undefined) {
    throw new Error(`Expected web/${MODULE} to export ${name}`);
  }
  return found as OverviewModule[K];
}

const isAboveFloor: OverviewModule["isAboveFloor"] = (mentions) =>
  exported("isAboveFloor")(mentions);
const overviewFacts: OverviewModule["overviewFacts"] = (cafe, mentions) =>
  exported("overviewFacts")(cafe, mentions);

const CAFE = { id: 1, work_friendly: null };

/** Mentions 1, 2, ... of cafe 1, each in its own document unless told. */
const rows = (...mentions: OverviewMention[]): Mention[] =>
  overviewMentions(CAFE.id, 1, mentions);
const said = (...values: Values[]): Mention[] =>
  rows(...values.map((one) => ({ values: one })));

const overviewOf = (...values: Values[]) =>
  overviewFacts(CAFE, said(...values));
const everyPoint = ({ points }: Overview) => [...points.good, ...points.bad];
const about = (points: readonly Point[], subject: string) =>
  points.filter((point) => point.subject === subject);

// --- The table of the spec, written out a second time ---

const BAD: Readonly<Record<string, readonly unknown[]>> = {
  wifi: ["none", "unreliable", "weekdays_only"],
  outlets: ["few", "none"],
  noise: ["loud"],
  crowding: ["packed"],
  seating: ["limited", "very_limited"],
  laptop_friendly: ["limited", "no"],
  laptop_policy: ["time_limit", "weekends_no_laptops", "no_laptops"],
  bathroom: ["no", "customers_only"],
  food: ["none"],
};
const GOOD: Readonly<Record<string, readonly unknown[]>> = {
  wifi: ["good", "available"],
  outlets: ["many", "some"],
  noise: ["quiet"],
  seating: ["ample"],
  crowding: ["usually_empty"],
  laptop_friendly: ["yes"],
  laptop_policy: ["allowed"],
  bathroom: ["yes"],
  open_late: [true],
  food: ["light_menu", "full_menu", "pastries"],
  vibe: ENUM_LISTS.vibe!.filter((vibe) => vibe !== "dim"),
};

const listedAs = (attribute: string, value: unknown): Listed => {
  const has = (table: typeof BAD) =>
    Object.hasOwn(table, attribute) && table[attribute]!.includes(value);
  return has(BAD) ? "bad" : has(GOOD) ? "good" : "neither";
};

const subjectOf = (attribute: string) =>
  attribute.startsWith("laptop_") ? "laptop" : attribute;
const parts = (value: Value): readonly unknown[] =>
  Array.isArray(value) ? value : [value];

/** The subjects for which one of the mentions holds a value of this kind. */
function subjectsWith(kind: Listed, mentions: readonly PublicMention[]) {
  const found = new Set<string>();
  for (const { attributes } of mentions) {
    for (const [attribute, { value }] of Object.entries(attributes)) {
      if (parts(value).some((part) => listedAs(attribute, part) === kind)) {
        found.add(subjectOf(attribute));
      }
    }
  }
  return [...found].sort();
}

/** The floor, counted apart from the code under test. */
function passesFloor(confirmed: readonly PublicMention[]): boolean {
  const hours = ["opens", "closes", "open_late"];
  const keys = new Set(
    confirmed
      .flatMap(({ attributes }) => Object.keys(attributes))
      .filter((key) => !hours.includes(key)),
  );
  const documents = new Set(confirmed.map((one) => one.document_id));
  return keys.size >= 2 && documents.size >= 2;
}

// --- Cafes to sweep over ---

interface SweepCafe {
  name: string;
  cafe: { id: number; work_friendly: boolean | null };
  /** Every mention of the cafe, unconfirmed ones too. */
  all: Mention[];
  confirmed: Mention[];
}

const cafesOf = (data: Dataset): SweepCafe[] =>
  data.cafes
    .filter((cafe) => cafe.match_exclude === null)
    .map((cafe) => {
      const all = data.mentions.filter((one) => one.cafe_id === cafe.id);
      return {
        name: `${cafe.id} ${cafe.name}`,
        cafe,
        all,
        confirmed: all.filter((one) => one.needs_review === false),
      };
    });

const liveCafes = (shapes: OverviewMention[][]): SweepCafe[] =>
  shapes.map((shape, i) => {
    const mentions = overviewMentions(i + 1, 100 * (i + 1), shape);
    return {
      name: `live shape ${i + 1}`,
      cafe: { id: i + 1, work_friendly: null },
      all: mentions,
      confirmed: mentions,
    };
  });

const SETS: ReadonlyArray<readonly [string, () => SweepCafe[]]> = [
  ["fixture", () => cafesOf(loadFixture())],
  ["overview sample", () => cafesOf(overviewSample())],
  ["timeline sample", () => cafesOf(timelineSample())],
  ["live shapes above the floor", () => liveCafes(liveAbove())],
  ["live shapes below the floor", () => liveCafes(liveBelow())],
];

/** The overview of a cafe of `overviewSample()`, and its confirmed mentions. */
function sampleCafe(name: keyof typeof OVERVIEW_CAFES) {
  const found = cafesOf(overviewSample()).find(
    ({ cafe }) => cafe.id === OVERVIEW_CAFES[name],
  )!;
  return { ...found, overview: overviewFacts(found.cafe, found.all) };
}

describe("the test data itself", () => {
  it("passes the dataset schema and shares no id with other rows", () => {
    const sample = overviewSample();
    expect(() => datasetSchema.parse(sample)).not.toThrow();
    for (const other of [loadFixture(), timelineSample()]) {
      for (const key of ["cafes", "mentions", "documents"] as const) {
        const taken = new Set(other[key].map((row) => row.id));
        const ids = sample[key].map((row) => row.id);
        expect(new Set(ids).size, key).toBe(ids.length);
        expect(ids.filter((id) => taken.has(id))).toEqual([]);
      }
    }
  });

  it("holds the counts read from the live tables", () => {
    const above = liveCafes(liveAbove());
    expect(above).toHaveLength(75);
    expect(above.every(({ confirmed }) => passesFloor(confirmed))).toBe(true);
    expect(
      above.filter(({ confirmed }) => subjectsWith("bad", confirmed).length),
    ).toHaveLength(30);
    const below = liveCafes(liveBelow());
    expect(below.some(({ confirmed }) => passesFloor(confirmed))).toBe(false);
  });
});

describe("criterion 1: the evidence floor", () => {
  it("passes with exactly 2 facts and 2 documents", () => {
    expect(isAboveFloor(said({ wifi: "good" }, { noise: "quiet" }))).toBe(true);
    const { all, overview } = sampleCafe("atFloor");
    expect(isAboveFloor(all)).toBe(true);
    expect(overview.aboveFloor).toBe(true);
  });

  it("passes when one document holds both facts and the other none", () => {
    expect(isAboveFloor(said({ wifi: "good", noise: "quiet" }, {}))).toBe(true);
  });

  it.each([
    "oneFact",
    "oneDocument",
    "unconfirmed",
    "hoursOnly",
    "workFriendlyOnly",
  ] as const)("does not pass for the sample cafe %s", (name) => {
    const { all, overview } = sampleCafe(name);
    expect(isAboveFloor(all)).toBe(false);
    expect(overview.aboveFloor).toBe(false);
  });

  it("does not pass with nothing, or with mentions that hold no fact", () => {
    expect(isAboveFloor([])).toBe(false);
    expect(isAboveFloor(said({}, {}, {}))).toBe(false);
  });

  it("does not count two values of one fact as two facts", () => {
    expect(isAboveFloor(said({ outlets: "many" }, { outlets: "few" }))).toBe(
      false,
    );
    expect(
      isAboveFloor(said({ vibe: ["cozy", "plants"] }, { vibe: ["music"] })),
    ).toBe(false);
  });

  it.each(["opens", "closes", "open_late"])("never counts %s", (key) => {
    const value = key === "open_late" ? true : "08:00";
    expect(isAboveFloor(said({ wifi: "good" }, { [key]: value }))).toBe(false);
  });

  it("does not count the three opening-time keys together either", () => {
    const hours = { opens: "08:00", closes: "23:00", open_late: true };
    expect(isAboveFloor(said(hours, hours))).toBe(false);
  });

  it("does not count a needs_review mention, as a fact or as a document", () => {
    const review = { needsReview: true };
    expect(
      isAboveFloor(
        rows(
          { values: { wifi: "good" } },
          {},
          {
            values: { noise: "quiet" },
            ...review,
          },
        ),
      ),
    ).toBe(false);
    expect(
      isAboveFloor(
        rows({ values: { wifi: "good", noise: "quiet" } }, { ...review }),
      ),
    ).toBe(false);
  });

  it("counts a value the summary has no words for, so the gap shows", () => {
    const odd = said({ wifi: "blazing" }, { terrace: "yes" });
    expect(cafeFacts(CAFE, odd)).toEqual([]);
    expect(isAboveFloor(odd)).toBe(true);
    expect(everyPoint(overviewFacts(CAFE, odd))).toEqual([]);
  });
});

describe("criterion 2: the cafes above the floor", () => {
  it("are exactly 417, 608, 611, 739 and 1201 in the fixture", () => {
    const cafes = cafesOf(loadFixture());
    const ids = (keep: (one: SweepCafe) => boolean) =>
      cafes
        .filter(keep)
        .map(({ cafe }) => cafe.id)
        .sort((a, b) => a - b);
    const above = ids(({ all }) => isAboveFloor(all));
    expect(above).toEqual([417, 608, 611, 739, 1201]);
    expect(above).toEqual(ids(({ confirmed }) => passesFloor(confirmed)));
  });

  it.each(SETS)("sweep: agree with a second count, %s", (_name, load) => {
    for (const { name, cafe, all, confirmed } of load()) {
      const expected = passesFloor(confirmed);
      expect(isAboveFloor(all), name).toBe(expected);
      expect(overviewFacts(cafe, all).aboveFloor, name).toBe(expected);
    }
  });
});

describe("criterion 3: the table decides", () => {
  const VOCABULARY = [
    ...Object.entries({ ...ENUMS, ...ENUM_LISTS }).flatMap(([key, values]) =>
      values.map((value) => [key, value] as const),
    ),
    ...BOOLS.flatMap((key) => [[key, true] as const, [key, false] as const]),
  ];

  it.each(VOCABULARY)("lists %s %s as the spec does", (key, value) => {
    expect(exported("POINT_KINDS")[key]?.get(value)).toBe(listedAs(key, value));
  });

  it("lists nothing outside the vocabulary", () => {
    const listed = Object.entries(exported("POINT_KINDS")).flatMap(
      ([key, values]) => [...values.keys()].map((one) => `${key} ${one}`),
    );
    expect(listed.sort()).toEqual(
      VOCABULARY.map(([key, value]) => `${key} ${value}`).sort(),
    );
  });

  it.each(SINGLES.map((one) => [JSON.stringify(one), one] as const))(
    "one mention holding only %s",
    (_name, values) => {
      const [attribute, value] = Object.entries(values)[0]!;
      const kind = listedAs(attribute, parts(value)[0]);
      const { points } = overviewOf(values);
      const expected = (list: Listed) =>
        list === kind
          ? [
              expect.objectContaining({
                subject: subjectOf(attribute),
                kind,
                mentionIds: [1],
              }),
            ]
          : [];
      expect(points.good).toEqual(expected("good"));
      expect(points.bad).toEqual(expected("bad"));
    },
  );

  it.each(
    SINGLES.filter((one) => !("vibe" in one) && !("seating_types" in one)).map(
      (one) => [JSON.stringify(one), one] as const,
    ),
  )("words %s as cafeFacts does, not a second way", (_name, values) => {
    const [fact] = cafeFacts(CAFE, said(values));
    for (const point of everyPoint(overviewOf(values))) {
      expect(point.label).toBe(fact!.label);
    }
  });

  it("gives no point for a price, a time limit or a best time", () => {
    const { points } = overviewOf(
      { price: "$$$", time_limit_minutes: 60, best_times: "early mornings" },
      { price: "$", time_limit_minutes: 90 },
    );
    expect(points).toEqual({ good: [], bad: [] });
  });

  it.each([
    ["guava croissant", /try the guava croissant/i],
    ["bánh mì", /try the bánh mì/i],
    ["s’mores dip", /try the s’mores dip/i],
    // It has its own article.
    ["the totoro", /try the totoro/i],
  ])("suggests the item %j", (item, wording) => {
    const { points } = overviewOf({ what_to_order: [item] });
    expect(points.bad).toEqual([]);
    expect(points.good).toEqual([
      expect.objectContaining({
        subject: "what_to_order",
        kind: "good",
        mentionIds: [1],
      }),
    ]);
    expect(points.good[0]!.label).toMatch(wording);
  });

  it("names only the mentions that said the suggested item", () => {
    const items = ["cold brew", "miso cookie"];
    const { points } = overviewOf(
      { what_to_order: ["cold brew"] },
      { what_to_order: ["Cold Brew"] },
      { what_to_order: ["miso cookie"] },
    );
    const suggestions = about(points.good, "what_to_order");
    expect(suggestions.length).toBeGreaterThan(0);
    for (const { label, mentionIds } of suggestions) {
      const named = items.filter((item) => label.toLowerCase().includes(item));
      expect(named.length, label).toBeGreaterThan(0);
      const expected = [
        ...(named.includes("cold brew") ? [1, 2] : []),
        ...(named.includes("miso cookie") ? [3] : []),
      ];
      expect(mentionIds, label).toEqual(expected);
    }
    // "cold brew" and "Cold Brew" are one item, so never two suggestions.
    expect(
      suggestions.filter(({ label }) => /cold brew/i.test(label)).length,
    ).toBeLessThanOrEqual(1);
  });

  it("names only the mentions that said the vibe in the label", () => {
    const mentions = said(
      { vibe: ["cozy"] },
      { vibe: ["dim"] },
      { vibe: ["plants", "cozy"] },
      { vibe: ["historic"] },
    );
    const vibes = about(overviewFacts(CAFE, mentions).points.good, "vibe");
    const labels = vibes.map(({ label }) => label.toLowerCase()).join(" ");
    for (const vibe of ["cozy", "plants", "historic"]) {
      expect(labels).toContain(vibe);
    }
    expect(labels).not.toContain("dim");
    for (const { label, mentionIds } of vibes) {
      const holders = mentions.filter(({ attributes }) =>
        parts(attributes.vibe!.value).some((vibe) =>
          label.toLowerCase().includes(String(vibe)),
        ),
      );
      expect(mentionIds, label).toEqual(holders.map(({ id }) => id));
    }
  });

  it.each([
    ["two mentions", [{ vibe: ["bright"] }, { vibe: ["dim"] }]],
    ["one mention", [{ vibe: ["bright", "dim"] }]],
    ["beside cozy", [{ vibe: ["bright", "cozy"] }, { vibe: ["dim"] }]],
  ] as ReadonlyArray<readonly [string, Values[]]>)(
    "never praises a bright room that is also called dim: %s",
    (name, mentions) => {
      const { points } = overviewOf(...mentions);
      expect(points.bad).toEqual([]);
      for (const { kind, label } of points.good) {
        expect(label).not.toMatch(/bright/i);
        if (/lighting/i.test(label)) expect(kind).toBe("mixed");
      }
      const cozy = points.good.filter(({ label }) => /cozy/i.test(label));
      expect(cozy).toHaveLength(name === "beside cozy" ? 1 : 0);
      for (const point of cozy) expect(point.mentionIds).toEqual([1]);
    },
  );

  it.each([
    { wifi: "" },
    { wifi: "   " },
    { wifi: "NONE" },
    { wifi: "none " },
    { wifi: "no\u200bne" },
    { wifi: false },
    { wifi: 0 },
    { wifi: ["none"] },
    { outlets: "fe" },
    { outlets: "few outlets" },
    { open_late: "true" },
    { open_late: 1 },
    { vibe: "cozy" },
    { vibe: [] },
    { vibe: ["cosy", "", "☕"] },
    { what_to_order: [] },
    { what_to_order: ["", "   "] },
    { what_to_order: "latte" },
    { constructor: "none" },
    { toString: "loud" },
  ] as unknown as Values[])("makes nothing of the unlisted %j", (values) => {
    const overview = overviewOf(values);
    expect(overview.points).toEqual({ good: [], bad: [] });
    expect(overview.known).toEqual([]);
  });

  it("does not guess from the sentiment or the quote", () => {
    const mentions = rows(
      { sentiment: "negative" },
      { sentiment: "negative", values: { price: "$$" } },
    ).map((one) => ({ ...one, evidence: "Terrible wifi, loud, no outlets" }));
    expect(everyPoint(overviewFacts(CAFE, mentions))).toEqual([]);
  });
});

describe("criterion 4: the bad list", () => {
  it.each(SETS)("sweep: loses no stored bad value, %s", (_name, load) => {
    for (const { name, cafe, all, confirmed } of load()) {
      const { points } = overviewFacts(cafe, all);
      expect(points.bad.map(({ subject }) => subject).sort(), name).toEqual(
        subjectsWith("bad", confirmed),
      );
      for (const { kind } of points.bad) {
        expect(["bad", "mixed"]).toContain(kind);
      }
      for (const { kind } of points.good) {
        expect(["good", "mixed"]).toContain(kind);
      }
    }
  });

  it.each(SETS)("sweep: loses no good subject either, %s", (_name, load) => {
    for (const { name, cafe, all, confirmed } of load()) {
      const subjects = new Set(
        everyPoint(overviewFacts(cafe, all)).map(({ subject }) => subject),
      );
      for (const subject of subjectsWith("good", confirmed)) {
        // Only vibe can lose its good values: bright beside dim.
        if (subject !== "vibe") expect([...subjects], name).toContain(subject);
      }
    }
  });

  it("finds the 30 live cafes above the floor that have a bad point", () => {
    const withBad = liveCafes(liveAbove()).filter(
      ({ cafe, all }) => overviewFacts(cafe, all).points.bad.length > 0,
    );
    expect(withBad).toHaveLength(30);
  });

  it("is empty, and says nothing about it, when nothing is bad", () => {
    const { overview } = sampleCafe("noBad");
    expect(overview.points.bad).toEqual([]);
    expect(overview.points.good.length).toBeGreaterThan(0);
    expect(JSON.stringify(overview)).not.toMatch(
      /nobody|no one|no complaint|complain|nothing bad|no downside/i,
    );
  });

  it("ignores bad values of unconfirmed mentions and of other cafes", () => {
    const { all, overview } = sampleCafe("unconfirmed");
    expect(all.some((one) => one.needs_review)).toBe(true);
    expect(overview.points.bad).toEqual([]);

    const own = said({ wifi: "good" }, { noise: "quiet" });
    const stray = overviewMentions(2, 50, [
      { values: { wifi: "none" }, sentiment: "negative" },
    ]);
    expect(overviewFacts(CAFE, [...own, ...stray])).toEqual(
      overviewFacts(CAFE, own),
    );
  });

  it("does not word a packed cafe by the milder mention", () => {
    // Busy is no point at all, so "Often busy" would hide the stored negative.
    const { points } = overviewOf({ crowding: "busy" }, { crowding: "packed" });
    expect(points.good).toEqual([]);
    expect(points.bad).toHaveLength(1);
    expect(points.bad[0]!.mentionIds).toContain(2);
    expect(points.bad[0]!.label).not.toBe(
      cafeFacts(CAFE, said({ crowding: "busy" }))[0]!.label,
    );
  });
});

describe("criterion 5: sources that disagree", () => {
  it("gives one mixed point on outlets, in the bad list, with both sides", () => {
    const { overview, confirmed } = sampleCafe("disputed");
    expect(about(overview.points.good, "outlets")).toEqual([]);
    expect(overview.points.bad).toEqual([
      expect.objectContaining({
        subject: "outlets",
        kind: "mixed",
        label: "Reports vary on outlets",
        mentionIds: confirmed.slice(0, 2).map(({ id }) => id),
      }),
    ]);
  });

  it("counts a mention that disagrees with itself (a live case)", () => {
    const { points } = overviewOf({
      laptop_friendly: "yes",
      laptop_policy: "weekends_no_laptops",
    });
    expect(points.good).toEqual([]);
    expect(points.bad).toEqual([
      expect.objectContaining({
        subject: "laptop",
        kind: "mixed",
        mentionIds: [1],
      }),
    ]);
  });

  const SINGLE_VALUED: Array<readonly [string, readonly Values[]]> = [
    ...Object.entries(ENUMS)
      .filter(([key]) => !key.startsWith("laptop_") && key !== "price")
      .map(
        ([key, values]) =>
          [key, values.map((value) => ({ [key]: value }))] as const,
      ),
    ["open_late", [{ open_late: true }, { open_late: false }]],
    [
      "laptop",
      ["laptop_friendly", "laptop_policy"].flatMap((key) =>
        ENUMS[key]!.map((value) => ({ [key]: value })),
      ),
    ],
  ];

  it.each(SINGLE_VALUED)("every pair of values of %s", (subject, values) => {
    const kindOf = (one: Values) => {
      const [attribute, value] = Object.entries(one)[0]!;
      return listedAs(attribute, value);
    };
    let pairs = 0;
    for (const [i, a] of values.entries()) {
      for (const b of values.slice(i + 1)) {
        const name = `${JSON.stringify(a)} ${JSON.stringify(b)}`;
        const kinds = [kindOf(a), kindOf(b)];
        const overview = overviewOf(a, b);
        const { bad } = overview.points;
        const all = everyPoint(overview);
        pairs += 1;

        expect(bad.length, name).toBe(kinds.includes("bad") ? 1 : 0);
        if (kinds.every((kind) => kind === "neither")) continue;
        expect(all, name).toHaveLength(1);
        const [point] = all;
        expect(point!.subject, name).toBe(subject);
        if (kinds[0] === kinds[1]) {
          // Two bad values may differ in strength; two good ones agree.
          if (kinds[0] === "good") expect(point!.kind, name).toBe("good");
          else expect(point!.mentionIds, name).toEqual([1, 2]);
          continue;
        }
        // Busy and packed both mean crowded: see criterion 4.
        if (name.includes("busy") && name.includes("packed")) continue;
        expect(point, name).toMatchObject({
          kind: "mixed",
          mentionIds: [1, 2],
        });
        expect(point!.label, name).toMatch(/^Reports vary on \S/);
      }
    }
    expect(pairs).toBeGreaterThan(0);
  });
});

describe("criterion 6: the mentions behind every point and known fact", () => {
  it.each(SETS)("sweep over the %s", (_name, load) => {
    let seen = 0;
    for (const { name, cafe, all, confirmed } of load()) {
      const overview = overviewFacts(cafe, all);
      const points = everyPoint(overview);
      for (const { subject, label, mentionIds } of [
        ...points,
        ...overview.known,
      ]) {
        const where = `${name}: ${label}`;
        seen += 1;
        expect(label.trim(), where).not.toBe("");
        expect(label, where).not.toMatch(/undefined|null|_|%/);
        expect(mentionIds.length, where).toBeGreaterThan(0);
        expect(new Set(mentionIds).size, where).toBe(mentionIds.length);
        for (const id of mentionIds) {
          const mention = confirmed.find((one) => one.id === id);
          expect(mention, `${where}, mention ${id}`).toBeDefined();
          expect(
            Object.keys(mention!.attributes).map(subjectOf),
            `${where}, mention ${id}`,
          ).toContain(subject);
        }
      }
      // A good point never leans on a mention that says otherwise.
      for (const { kind, subject, label, mentionIds } of points) {
        if (kind !== "good" || subject === "what_to_order") continue;
        const behind = confirmed.filter(({ id }) => mentionIds.includes(id));
        for (const mention of behind) {
          expect(
            subjectsWith("good", [mention]),
            `${name}: ${label}`,
          ).toContain(subject);
        }
      }
    }
    // The timeline sample has two mentions with a value.
    expect(seen).toBeGreaterThan(0);
  });

  it.each(SETS)("known facts are those of cafeFacts, %s", (_name, load) => {
    for (const { name, cafe, all, confirmed } of load()) {
      const { aboveFloor, known } = overviewFacts(cafe, all);
      if (aboveFloor) continue;
      const short = (facts: readonly Known[]) =>
        facts.map(({ subject, label, mentionIds }) => ({
          subject,
          label,
          mentionIds,
        }));
      expect(short(known), name).toEqual(short(cafeFacts(cafe, confirmed)));
    }
  });
});

describe("criterion 7: the liking counts", () => {
  /** A cafe above the floor with these sentiments. */
  function likingOf(...sentiments: Array<string | null>): Liking {
    const { liking } = overviewFacts(
      CAFE,
      rows(
        ...sentiments.map((sentiment, i): OverviewMention => ({
          sentiment,
          values: i === 0 ? { wifi: "good", noise: "quiet" } : {},
        })),
      ),
    );
    if (liking === null) throw new Error("no liking above the floor");
    return liking;
  }
  const many = (count: number, sentiment: string) =>
    Array.from({ length: count }, () => sentiment);

  it("names the mixed one of 5", () => {
    const liking = likingOf(...many(4, "positive"), "mixed");
    expect(liking).toMatchObject({
      positive: 4,
      neutral: 0,
      mixed: 1,
      negative: 0,
      unstated: 0,
      total: 5,
    });
    expect(liking.wording).toMatch(/^4 of 5 mentions are positive\b/);
    expect(liking.wording).toMatch(/\b1 is mixed\b/);
    expect(liking.wording).not.toMatch(/neutral|negative/);
  });

  it("says 0 of 3 when none is positive", () => {
    const { wording } = likingOf("neutral", "neutral", "negative");
    expect(wording).toMatch(/^0 of 3 mentions are positive\b/);
    expect(wording).toMatch(/\b2 are neutral\b/);
    expect(wording).toMatch(/\b1 is negative\b/);
  });

  it("uses the singular for one positive mention", () => {
    const { wording } = likingOf("positive", "neutral", "neutral");
    expect(wording).toMatch(/^1 of 3 mentions is positive\b/);
  });

  it("adds nothing when all are positive", () => {
    const { wording } = likingOf("positive", "positive");
    expect(wording).toMatch(/^2 of 2 mentions are positive\.?$/);
  });

  it("counts every sentiment, and a missing one as unstated", () => {
    const { overview } = sampleCafe("sentiments");
    expect(overview.liking).toMatchObject({
      positive: 3,
      neutral: 1,
      mixed: 1,
      negative: 1,
      unstated: 1,
      total: 7,
    });
    const { wording } = overview.liking!;
    expect(wording).toMatch(/^3 of 7 mentions are positive\b/);
    for (const word of ["mixed", "neutral", "negative"]) {
      expect(wording).toMatch(new RegExp(`\\b1 is ${word}\\b`));
    }
  });

  it("does not hide unstated sentiments behind the total", () => {
    const { wording } = likingOf("positive", "positive", null, null, null);
    expect(wording).toMatch(/^2 of 5 mentions are positive\b.*\b3\b/);
  });

  it("still adds up with a sentiment it does not know", () => {
    const liking = likingOf("positive", "glowing", "");
    expect(liking).toMatchObject({ positive: 1, unstated: 2, total: 3 });
  });

  it("counts mentions, not documents", () => {
    const { liking } = overviewFacts(
      CAFE,
      rows(
        { values: { wifi: "good" }, doc: 0 },
        { values: { noise: "quiet" }, doc: 0, sentiment: "mixed" },
        { doc: 1 },
      ),
    );
    expect(liking).toMatchObject({ positive: 2, mixed: 1, total: 3 });
  });

  it.each(SETS)("sweep: adds up, or is absent, %s", (_name, load) => {
    for (const { name, cafe, all, confirmed } of load()) {
      const overview = overviewFacts(cafe, all);
      expect(JSON.stringify(overview), name).not.toContain("%");
      const { liking } = overview;
      if (!passesFloor(confirmed)) {
        expect(liking, name).toBeNull();
        continue;
      }
      expect(liking, name).not.toBeNull();
      const { positive, neutral, mixed, negative, unstated, total } = liking!;
      expect(total, name).toBe(confirmed.length);
      expect(positive + neutral + mixed + negative + unstated, name).toBe(
        total,
      );
      const count = (sentiment: string) =>
        confirmed.filter((one) => one.sentiment === sentiment).length;
      expect([positive, neutral, mixed, negative], name).toEqual(
        ["positive", "neutral", "mixed", "negative"].map(count),
      );
      expect(liking!.wording, name).toMatch(
        new RegExp(`^${positive} of ${total} mentions (is|are) positive\\b`),
      );
      expect(liking!.wording, name).not.toMatch(
        /most|great|loved|popular|percent|well liked/i,
      );
    }
  });
});

describe("criterion 8: work_friendly has no mention behind it", () => {
  it.each([true, false])("work_friendly %s alone gives nothing", (value) => {
    const cafe = { id: 1, work_friendly: value };
    for (const mentions of [[], said({}), said({}, {})]) {
      expect(overviewFacts(cafe, mentions)).toEqual({
        aboveFloor: false,
        points: { good: [], bad: [] },
        liking: null,
        known: [],
      });
    }
  });

  it("changes nothing beside a laptop mention", () => {
    const mentions = said({ laptop_friendly: "limited" }, { wifi: "good" });
    expect(overviewFacts({ id: 1, work_friendly: true }, mentions)).toEqual(
      overviewFacts(CAFE, mentions),
    );
  });
});

describe("criterion 9: order does not matter and the input is kept", () => {
  it.each(SETS)("sweep over the %s", (_name, load) => {
    for (const { name, cafe, all } of load()) {
      const first = overviewFacts(cafe, deepFreeze(all));
      expect(overviewFacts(cafe, all), name).toEqual(first);
      expect(overviewFacts(cafe, all.toReversed()), name).toEqual(first);
      for (let by = 1; by < all.length; by++) {
        const turned = deepFreeze([...all.slice(by), ...all.slice(0, by)]);
        expect(overviewFacts(cafe, turned), name).toEqual(first);
        expect(isAboveFloor(turned), name).toBe(first.aboveFloor);
      }
    }
  });

  it("holds for texts that differ only in case", () => {
    const mentions = said(
      { what_to_order: ["Flat White", "einspänner latte"] },
      { what_to_order: ["flat white", "Einspänner Latte"] },
      { what_to_order: ["açaí bowl"] },
    );
    expect(overviewFacts(CAFE, mentions.toReversed())).toEqual(
      overviewFacts(CAFE, mentions),
    );
  });
});

describe("criterion 10: client safe", () => {
  it("loads without server-only and imports only types from data.ts", () => {
    // The import in `beforeAll` ran with the real `server-only`, which throws.
    expect(loaded.overviewFacts).toBeTypeOf("function");
    const source = readWeb(MODULE);
    expect(source).not.toMatch(/^\s*import\s+["']server-only["']/m);
    const statements = source.match(/^import\b[\s\S]*?["'][^"']+["'];/gm) ?? [];
    for (const statement of statements) {
      if (/["']\.\/data["'];$/.test(statement)) {
        expect(statement).toMatch(/^import type\b/);
      }
    }
  });
});
