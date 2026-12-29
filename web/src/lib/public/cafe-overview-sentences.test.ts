// @vitest-environment node
//
// Task 381: the summary sentences of a cafe, acceptance criteria 1 to 11. No
// network. Criterion 12 is the three commands themselves.
//
// Surface pinned here, because tasks 382 to 384 build on it.
// `web/src/lib/public/cafe-overview.ts` exports:
// - `summarySentences(cafe, facts)`: `{ text, mentionIds }[]`. `facts` are
//   those of `cafeFacts`, as for `summaryLine`.
// - `cafeOverview(data, cafeId)`: null for an unknown or match-excluded cafe,
//   `{ kind: "summary", sentences, good, bad, liking }` above the floor, else
//   `{ kind: "not-enough", known }`.
// - `overviewFacts(cafe, confirmedMentions)`: what task 380 called
//   `cafeOverview`, unchanged. This task gives that name to another function.
//
// Wording is the implementer's, inside the spec's rules. The helper
// `overview-sentences.ts` reads facts back from the word lists that the spec
// says to reuse. The exact sentences of the five fixture cafes go in
// `cafe-overview-wording.test.ts`, written with the code (criterion 9 below
// checks that they are there).
//
// Decided here, as the spec's notes ask:
// - A time limit is not said while laptops are disputed: it states one side.
// - A Wi-Fi password is not said beside "no Wi-Fi" or disputed Wi-Fi.
// - An item holding "%" may be suggested. A time to go holding a banned word
//   or a percentage may not be repeated: only item names are exempt.
//
// Left open: "good for studying" beside "no laptops"; whether a cafe above the
// floor with no value that can be worded is "summary" without sentences or
// "not-enough"; which two of several bad points are said.
//
// Writes: none, the module is pure. "Same load twice" becomes: repeated and
// shuffled calls on a deep-frozen input give equal results.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { liveAbove, liveBelow } from "../../../tests/helpers/overview-live";
import {
  BAD_WORDS,
  LIVE_ITEMS,
  LIVE_TIMES,
  readSentence,
  subjectOf,
} from "../../../tests/helpers/overview-sentences";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import { searchCafe } from "../../../tests/helpers/search-cafes";
import {
  ENUM_LISTS,
  ENUMS,
  LONG_ITEM,
  LONG_WORD,
  NOUNS,
  SINGLES,
  type Values,
} from "../../../tests/helpers/summary-sample";
import {
  OVERVIEW_CAFES,
  overviewMentions,
  overviewSample,
  timelineSample,
  TIMELINE_CAFES,
} from "../../../tests/helpers/timeline-sample";
import { cafeFacts, type SummaryFact } from "./cafe-summary";
import type { PublicDataset } from "./data";

const MODULE = "src/lib/public/cafe-overview.ts";
const WORDING_TEST = "src/lib/public/cafe-overview-wording.test.ts";
const MAX = 160;
const ABOVE_IN_FIXTURE = [417, 608, 611, 739, 1201];

type Cafe = PublicDataset["cafes"][number];
type Mention = PublicDataset["mentions"][number];

interface Sentence {
  text: string;
  mentionIds: number[];
}
interface Known {
  subject: string;
  label: string;
  mentionIds: number[];
}
interface Summary {
  kind: "summary";
  sentences: Sentence[];
  good: unknown[];
  bad: Array<{ subject: string }>;
  liking: { wording: string };
}
type Overview = Summary | { kind: "not-enough"; known: Known[] };

interface OverviewModule {
  isAboveFloor(confirmed: readonly Mention[]): boolean;
  overviewFacts(
    cafe: Pick<Cafe, "id">,
    confirmed: readonly Mention[],
  ): {
    points: { good: unknown[]; bad: unknown[] };
    liking: unknown;
    known: Known[];
  };
  summarySentences(
    cafe: Pick<Cafe, "category">,
    facts: readonly SummaryFact[],
  ): Sentence[];
  cafeOverview(data: PublicDataset, cafeId: number): Overview | null;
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

/** The new `cafeOverview`; the one of task 380 took a cafe and mentions. */
const cafeOverview: OverviewModule["cafeOverview"] = (data, cafeId) => {
  exported("summarySentences");
  return exported("cafeOverview")(data, cafeId);
};

function summaryOf(data: PublicDataset, cafeId: number): Summary {
  const overview = cafeOverview(data, cafeId);
  if (overview?.kind !== "summary") {
    throw new Error(`cafe ${cafeId}: expected a summary`);
  }
  return overview;
}

/** Cafe 1 with one mention for each entry, each in a document of its own. */
function dataOf(
  values: readonly Values[],
  category: string | null = "coffee",
): PublicDataset {
  return {
    cafes: [searchCafe({ id: 1, category })],
    mentions: overviewMentions(
      1,
      1,
      values.map((one) => ({ values: one })),
    ),
    documents: [],
    creators: [],
  };
}

const sentencesOf = (...values: Values[]) =>
  summaryOf(dataOf(values), 1).sentences;
const textOf = (...values: Values[]) =>
  sentencesOf(...values)
    .map(({ text }) => text)
    .join(" ");

const confirmedOf = (data: PublicDataset, cafeId: number) =>
  data.mentions.filter(
    (one) => one.cafe_id === cafeId && one.needs_review === false,
  );

/** The floor, counted apart from the code under test. */
function passesFloor(confirmed: readonly Mention[]): boolean {
  const hours = ["opens", "closes", "open_late"];
  const keys = new Set(
    confirmed
      .flatMap(({ attributes }) => Object.keys(attributes))
      .filter((key) => !hours.includes(key)),
  );
  return (
    keys.size >= 2 && new Set(confirmed.map((one) => one.document_id)).size >= 2
  );
}

/** The subjects sources disagree on. Bright beside dim is one of them. */
function disputedIn(confirmed: readonly Mention[]): Set<string> {
  const facts = cafeFacts({ id: confirmed[0]?.cafe_id ?? 0 }, confirmed);
  return new Set(
    facts
      .filter(
        ({ subject, varies, values }) =>
          varies ||
          (subject === "vibe" &&
            values.includes("bright") &&
            values.includes("dim")),
      )
      .map(({ subject }) => subject),
  );
}

const PRAISE =
  /\b(?:best|known for|loved?|popular|favou?rites?|beloved|famous|great|perfect|ideal|amazing|excellent|must[- ]try|recommend\w*|enjoy\w*)\b/i;
const FEELINGS = /\b(?:people|mentions?|positive|negative|complain\w*)\b/i;

/**
 * Every rule of the spec that holds for any cafe above the floor. `where` names
 * the case in a failure.
 */
function checkSentences(
  sentences: readonly Sentence[],
  confirmed: readonly Mention[],
  where: string,
): void {
  const problems: string[] = [];
  const wrong = (bad: boolean, what: string) => {
    if (bad) problems.push(what);
  };
  const cafeId = confirmed[0]!.cafe_id!;
  const disputed = disputedIn(confirmed);
  const laptopValues = confirmed.flatMap(({ attributes }) =>
    ["laptop_friendly", "laptop_policy"].flatMap(
      (key) => attributes[key]?.value ?? [],
    ),
  );
  const welcome =
    laptopValues.length > 0 &&
    laptopValues.every((value) => value === "yes" || value === "allowed");

  // Criterion 1.
  wrong(
    sentences.length < 1 || sentences.length > 3,
    `${sentences.length} sentences`,
  );
  const timesSaid = new Map<string, number>();
  const count = (what: string) =>
    timesSaid.set(what, (timesSaid.get(what) ?? 0) + 1);

  for (const { text, mentionIds } of sentences) {
    const said = (what: string) => `${what}: ${JSON.stringify(text)}`;
    // Criterion 4.
    wrong([...text].length > MAX, said("too long"));
    wrong(!/[^.\s]\.$/u.test(text), said("not one full stop at the end"));
    wrong(!/^[\p{Lu}\p{N}]/u.test(text), said("no capital"));
    wrong(/_|undefined|null|\s\s|\.\.|…|\[object/.test(text), said("junk"));
    wrong(/ [,.;]|,[,.;]/.test(text), said("stray punctuation"));

    // Criterion 3.
    wrong(mentionIds.length === 0, said("no mention"));
    wrong(
      new Set(mentionIds).size !== mentionIds.length,
      said("a mention twice"),
    );
    for (const id of mentionIds) {
      const mention = confirmed.find((one) => one.id === id);
      wrong(!mention, said(`${id} is no confirmed mention of the cafe`));
    }
    const reading = readSentence(text, confirmed, mentionIds);
    wrong(reading.subjects.size === 0, said("says no fact"));
    wrong(
      reading.unbacked.length > 0,
      said(`not backed (${reading.unbacked.join(", ")})`),
    );
    for (const id of mentionIds) {
      const mention = confirmed.find((one) => one.id === id);
      const about = Object.keys(mention?.attributes ?? {}).map(subjectOf);
      wrong(
        !about.some((subject) => reading.subjects.has(subject)),
        said(`mention ${id} is about none of it`),
      );
    }

    // Criterion 5.
    for (const subject of reading.varying) {
      wrong(!disputed.has(subject), said(`${subject} is not disputed`));
      const named = confirmed.filter(({ id }) => mentionIds.includes(id));
      wrong(!disputedIn(named).has(subject), said(`one side of ${subject}`));
    }
    for (const subject of reading.stated) {
      if (subject === "vibe") continue;
      wrong(disputed.has(subject), said(`states a side of ${subject}`));
    }
    if (disputed.has("vibe")) {
      wrong(/\b(?:bright|dim)\b/i.test(reading.own), said("states lighting"));
    }
    if (disputed.has("laptop")) {
      wrong(/time limit|\d+[- ]minute/i.test(reading.own), said("time limit"));
    }

    // Criterion 6.
    wrong(
      !welcome && /\bwork(?:ing)?\b/i.test(reading.own),
      said("not known to be good for working"),
    );

    // Criterion 8.
    wrong(PRAISE.test(reading.own), said("praise"));
    wrong(FEELINGS.test(reading.own), said("how people feel"));
    wrong(/%|percent/i.test(reading.own), said("a percentage"));
    wrong(/\ba (?=[aeio])/i.test(reading.own), said("a for an"));
    wrong(/\ban (?=[^aeiou\d])/i.test(reading.own), said("an for a"));

    // Criterion 7: each subject in one sentence, each claim once.
    for (const subject of reading.subjects) count(`subject ${subject}`);
    for (const claim of reading.claims) count(`"${claim}"`);
    for (const one of new Set(reading.texts)) count(`"${one}"`);
  }
  for (const [what, times] of timesSaid) {
    wrong(times > 1, `${what} said ${times} times`);
  }

  expect(
    problems,
    `cafe ${cafeId}, ${where}: ${sentences.map(({ text }) => text).join(" ")}`,
  ).toEqual([]);
}

const check = (values: readonly Values[], category?: string | null) => {
  const data = dataOf(values, category);
  checkSentences(
    summaryOf(data, 1).sentences,
    confirmedOf(data, 1),
    JSON.stringify(values),
  );
};

/** The live shapes as cafes 1, 2, ...; a quarter has no category, as live. */
function liveData(shapes: ReturnType<typeof liveAbove>): PublicDataset {
  return {
    cafes: shapes.map((_, i) =>
      searchCafe({ id: i + 1, category: i % 4 === 0 ? null : "coffee" }),
    ),
    mentions: shapes.flatMap((shape, i) =>
      overviewMentions(i + 1, 100 * (i + 1), shape),
    ),
    documents: [],
    creators: [],
  };
}

const SETS: ReadonlyArray<readonly [string, () => PublicDataset]> = [
  ["fixture", loadFixture],
  ["overview sample", overviewSample],
  ["timeline sample", timelineSample],
  ["live shapes above the floor", () => liveData(liveAbove())],
  ["live shapes below the floor", () => liveData(liveBelow())],
];

/** A value of every descriptive attribute of the vocabulary. */
const DESCRIPTIVE: readonly Values[] = [
  ...SINGLES.filter((one) => !("open_late" in one)),
  { time_limit_minutes: 90 },
  { best_times: "weekday mornings" },
  { what_to_order: ["guava croissant"] },
  { what_to_order: [LONG_ITEM] },
];
const keyOf = (values: Values) => Object.keys(values)[0]!;

describe("the checker itself", () => {
  const values: Values[] = [
    { vibe: ["cozy"], laptop_friendly: "yes", outlets: "many", wifi: "good" },
    { laptop_policy: "time_limit", time_limit_minutes: 90, outlets: "few" },
    { best_times: "quiet weekday mornings", what_to_order: ["matcha latte"] },
  ];
  const run = (...texts: string[]) =>
    checkSentences(
      texts.map((text) => ({
        text,
        mentionIds: /cozy|wi-fi/i.test(text)
          ? [1]
          : /when|try/i.test(text)
            ? [3]
            : [1, 2],
      })),
      confirmedOf(dataOf(values), 1),
      "hand-written",
    );

  it("accepts sentences that keep the rules", () => {
    expect(() =>
      run(
        "A cozy coffee shop.",
        "Try the matcha latte.",
        "Reports vary on outlets and laptops.",
      ),
    ).not.toThrow();
    expect(() => run("When to go: quiet weekday mornings.")).not.toThrow();
  });

  it.each([
    ["a side of a dispute", "Plenty of outlets."],
    ["a dispute that is none", "Reports vary on Wi-Fi."],
    ["working while laptops are disputed", "Good for working."],
    ["a time limit beside that dispute", "90-minute time limit."],
    ["a fact that is not stored", "A cozy, historic coffee shop."],
    ["a value that is not stored", "No Wi-Fi."],
    ["the noun alone", "A coffee shop."],
    ["praise", "The best cozy coffee shop."],
    ["how people feel", "A cozy coffee shop people like."],
    ["a percentage", "A cozy coffee shop, 90% of the time."],
    ["two full stops", "A cozy coffee shop.."],
    ["no full stop", "A cozy coffee shop"],
    ["a double space", "A cozy  coffee shop."],
    ["the wrong article", "An cozy coffee shop."],
    ["161 characters", `A cozy coffee shop ${"z".repeat(141)}.`],
  ])("refuses %s", (_name, text) => {
    expect(() => run(text)).toThrow();
  });

  it("refuses a fact said twice", () => {
    expect(() => run("A cozy coffee shop.", "Cozy and with Wi-Fi.")).toThrow();
  });
});

describe("criterion 1: who gets a summary", () => {
  it.each(SETS)("sweep over the %s", (_name, load) => {
    const data = load();
    const facts = exported("overviewFacts");
    for (const cafe of data.cafes) {
      const overview = cafeOverview(data, cafe.id);
      const name = `${cafe.id} ${cafe.name}`;
      if (cafe.match_exclude !== null) {
        expect(overview, name).toBeNull();
        continue;
      }
      const confirmed = confirmedOf(data, cafe.id);
      const { points, liking, known } = facts(cafe, confirmed);
      if (passesFloor(confirmed)) {
        const { sentences, ...rest } = summaryOf(data, cafe.id);
        expect(rest, name).toEqual({
          kind: "summary",
          good: points.good,
          bad: points.bad,
          liking,
        });
        expect(sentences.length, name).toBeGreaterThanOrEqual(1);
        expect(sentences.length, name).toBeLessThanOrEqual(3);
      } else {
        expect(overview, name).toEqual({ kind: "not-enough", known });
      }
    }
  });

  it("summarises exactly the five fixture cafes above the floor", () => {
    const data = loadFixture();
    const ids = data.cafes
      .filter(({ id }) => cafeOverview(data, id)?.kind === "summary")
      .map(({ id }) => id);
    expect(ids.sort((a, b) => a - b)).toEqual(ABOVE_IN_FIXTURE);
  });

  it("gives the known facts of a cafe one short of the floor", () => {
    const data = overviewSample();
    for (const name of ["oneFact", "oneDocument", "hoursOnly"] as const) {
      const overview = cafeOverview(data, OVERVIEW_CAFES[name]);
      if (overview?.kind !== "not-enough") throw new Error(name);
      expect(overview.known.length, name).toBeGreaterThan(0);
    }
  });

  it("gives an empty list when nothing is known", () => {
    const empty = { kind: "not-enough", known: [] };
    const sample = overviewSample();
    expect(cafeOverview(sample, OVERVIEW_CAFES.workFriendlyOnly)).toEqual(
      empty,
    );
    expect(cafeOverview(dataOf([]), 1)).toEqual(empty);
    expect(cafeOverview(dataOf([{}, {}]), 1)).toEqual(empty);
  });

  it.each([0, -1, 1.5, 999_999_999, Number.NaN])("null for id %s", (id) => {
    expect(cafeOverview(loadFixture(), id)).toBeNull();
  });

  it("null for a match-excluded cafe, also one above the floor", () => {
    expect(cafeOverview(timelineSample(), TIMELINE_CAFES.excluded)).toBeNull();
    const data = dataOf([{ wifi: "good" }, { noise: "quiet" }]);
    data.cafes[0]!.match_exclude = "not_a_cafe";
    expect(cafeOverview(data, 1)).toBeNull();
  });

  it("says nothing it does not know when no stored value has words", () => {
    const overview = cafeOverview(
      dataOf([{ wifi: "blazing" }, { terrace: "yes" }]),
      1,
    );
    expect(overview).not.toBeNull();
    if (overview?.kind === "summary") expect(overview.sentences).toEqual([]);
    else expect(overview?.known).toEqual([]);
  });

  it("words the one fact it knows beside a value without words", () => {
    check([{ terrace: "yes" }, { wifi: "good" }]);
    check([{ outlets: "" }, { vibe: ["cosy"] }, { bathroom: "yes" }]);
  });

  it("ignores unconfirmed mentions and those of another cafe", () => {
    const data = dataOf([{ vibe: ["cozy"] }, { seating_types: ["couches"] }]);
    const before = cafeOverview(data, 1);
    const extra = overviewMentions(1, 50, [
      { values: { wifi: "none" }, needsReview: true },
    ]).concat(overviewMentions(2, 60, [{ values: { noise: "loud" } }]));
    data.mentions.push(...extra);
    expect(cafeOverview(data, 1)).toEqual(before);
  });
});

describe("summarySentences", () => {
  it.each(SETS)("gives the sentences of cafeOverview, %s", (_name, load) => {
    const data = load();
    for (const cafe of data.cafes) {
      const overview = cafeOverview(data, cafe.id);
      if (overview?.kind !== "summary") continue;
      const facts = cafeFacts(cafe, confirmedOf(data, cafe.id));
      expect(exported("summarySentences")(cafe, deepFreeze(facts))).toEqual(
        overview.sentences,
      );
    }
  });
});

describe("criteria 2 to 8: every pair of values", () => {
  it.each(DESCRIPTIVE.map((one) => [JSON.stringify(one), one] as const))(
    "%s with a value of each other attribute",
    (_name, first) => {
      const others = DESCRIPTIVE.filter((one) => keyOf(one) !== keyOf(first));
      expect(others.length).toBeGreaterThan(30);
      for (const second of others) check([first, second]);
    },
  );

  it("the same pairs for a cafe without a category", () => {
    for (const [i, first] of DESCRIPTIVE.entries()) {
      for (const second of DESCRIPTIVE.slice(i + 1)) {
        if (keyOf(first) !== keyOf(second)) check([first, second], null);
      }
    }
  });
});

describe("criteria 3 to 8: every rule, over whole sets", () => {
  it.each(SETS)("sweep over the %s", (name, load) => {
    const data = load();
    let seen = 0;
    for (const { id, match_exclude } of data.cafes) {
      const confirmed = confirmedOf(data, id);
      if (match_exclude !== null || !passesFloor(confirmed)) continue;
      seen += 1;
      checkSentences(summaryOf(data, id).sentences, confirmed, name);
    }
    if (name === "live shapes above the floor") expect(seen).toBe(75);
  });

  it.each(LIVE_ITEMS.map((item) => [item]))("the live item %j", (item) => {
    check([{ what_to_order: [item] }, { price: "$$" }]);
    check([{ what_to_order: [item] }, { vibe: ["cozy"] }], "matcha");
    expect(textOf({ what_to_order: [item] }, { price: "$$" })).toContain(item);
  });

  it.each(LIVE_TIMES.map((time) => [time]))("the live time %j", (time) => {
    check([{ best_times: time }, { price: "$$" }]);
    check([{ best_times: time }, { noise: "loud" }, { wifi: "none" }]);
  });

  it("all live items and times on one cafe", () => {
    check([
      ...LIVE_ITEMS.map((item) => ({ what_to_order: [item] })),
      ...LIVE_TIMES.map((time) => ({ best_times: time })),
    ]);
  });
});

describe("criterion 4: length and odd texts", () => {
  const everything: Values[] = [
    { vibe: ["cozy", "minimal", "bright", "aesthetic", "study", "social"] },
    { vibe: ["plants", "music", "historic"], wifi: "weekdays_only" },
    {
      seating_types: [...ENUM_LISTS.seating_types!],
      seating: "ample",
      noise: "quiet",
    },
    { laptop_friendly: "yes", outlets: "many", bathroom: "customers_only" },
    { crowding: "packed", price: "$$$", food: "full_menu", open_late: false },
    { what_to_order: [LONG_ITEM, LONG_WORD], time_limit_minutes: 90 },
    { best_times: "b".repeat(80), wifi_password_required: true },
  ];

  it.each([...NOUNS.map(([category]) => category), null, "unheard_of"])(
    "everything known at once, category %s",
    (category) => check(everything, category),
  );

  it.each([
    ["a 60-character item", LONG_ITEM],
    ["a 60-character word", LONG_WORD],
  ])("never cuts %s", (_name, item) => {
    expect([...item]).toHaveLength(60);
    for (const other of DESCRIPTIVE) {
      if (keyOf(other) === "what_to_order") continue;
      const text = textOf({ what_to_order: [item] }, other);
      if (text.includes(item.slice(0, 8))) expect(text).toContain(item);
    }
  });

  it("never cuts an 80-character time to go", () => {
    const time =
      "weekday mornings before the school run and again late in the ";
    const long = `${time}afternoon until six`;
    expect(long.length).toBeLessThanOrEqual(80);
    check([{ best_times: long }, { wifi: "none" }, { outlets: "none" }]);
    const text = textOf({ best_times: long }, { price: "$" });
    if (text.includes("weekday")) expect(text).toContain(long);
  });

  it.each([
    "bánh mì",
    "cafe\u0301 au lait",
    "s’mores dip",
    "matcha ☕",
    "抹茶ラテ",
    "Mr. Pistachio latte",
    "affogato.",
    "flat  white",
    "flat\nwhite",
    "oat_milk_latte",
    "$& special (iced) [2]",
  ])("the item %j", (item) => {
    check([{ what_to_order: [item] }, { price: "$$" }]);
  });

  it.each(["null", "undefined", "wait...", "..", "_", "\u0000"])(
    "an item that cannot be repeated, %j",
    (item) => {
      check([{ what_to_order: [item] }, { wifi: "good" }]);
      const values: Values[] = [{ what_to_order: [item] }, { price: "$$" }];
      check(values);
    },
  );
});

describe("criterion 5: sources that disagree", () => {
  const FILLERS: Values[] = [
    { vibe: ["cozy"], price: "$" },
    { time_limit_minutes: 90, wifi_password_required: true },
  ];
  const values = Object.entries(ENUMS).flatMap(([key, all]) =>
    all.map((value): Values => ({ [key]: value })),
  );

  it("sweep: every two values of one subject, with other facts", () => {
    let disputes = 0;
    for (const [i, a] of values.entries()) {
      for (const b of values.slice(i + 1)) {
        if (subjectOf(keyOf(a)) !== subjectOf(keyOf(b))) continue;
        for (const filler of FILLERS) {
          if (keyOf(a) in filler) continue;
          const data = dataOf([a, b, filler]);
          disputes += disputedIn(data.mentions).size > 0 ? 1 : 0;
          check([a, b, filler]);
        }
      }
    }
    expect(disputes).toBeGreaterThan(50);
  });

  it("says that reports vary when it is the one thing to know", () => {
    const text = textOf(
      { outlets: "many" },
      { outlets: "few" },
      { vibe: ["cozy"] },
    );
    expect(text).toMatch(/reports vary on outlets/i);
  });

  it("still gets a sentence when everything is disputed", () => {
    const all: Values[] = [
      { outlets: "many", wifi: "good" },
      { outlets: "few", wifi: "none" },
    ];
    check(all);
    expect(textOf(...all)).toMatch(/reports vary on/i);
  });

  it.each([
    ["yes and no", { laptop_friendly: "yes" }, { laptop_friendly: "no" }],
    [
      "yes and a time limit",
      { laptop_friendly: "yes" },
      { laptop_policy: "time_limit" },
    ],
  ] as ReadonlyArray<readonly [string, Values, Values]>)(
    "drops the time limit while laptops are disputed: %s",
    (_name, a, b) => {
      const text = textOf(a, { ...b, time_limit_minutes: 90 });
      expect(text).not.toMatch(/90|time limit/i);
      expect(text).toMatch(/reports vary on laptops/i);
    },
  );

  it.each([
    ["none", [{ wifi: "none" }]],
    ["disputed", [{ wifi: "good" }, { wifi: "none" }]],
  ] as ReadonlyArray<readonly [string, Values[]]>)(
    "does not say a password is needed for Wi-Fi that is %s",
    (_name, wifi) => {
      const text = textOf(...wifi, { wifi_password_required: true });
      expect(text).not.toMatch(/password/i);
    },
  );

  it("bright beside dim: neither, and the other vibes stay", () => {
    const rest: Values = { seating_types: ["couches"] };
    check([{ vibe: ["bright"] }, { vibe: ["dim"] }, rest]);
    check([{ vibe: ["bright", "dim", "cozy"] }, rest]);
    expect(
      textOf({ vibe: ["bright", "cozy"] }, { vibe: ["dim"] }, rest),
    ).toMatch(/cozy/i);
  });
});

describe("criterion 6: working, and bad values", () => {
  it.each(["no", "limited"])("laptops %s: not for working", (value) => {
    const text = textOf(
      { laptop_friendly: value },
      { noise: "quiet", wifi: "good", outlets: "many", seating: "ample" },
    );
    expect(text).not.toMatch(/\bwork(?:ing)?\b/i);
  });

  it("does not take the city list's word for it", () => {
    const data = dataOf([{ wifi: "good" }, { noise: "quiet" }]);
    const before = cafeOverview(data, 1);
    data.cafes[0]!.work_friendly = true;
    expect(cafeOverview(data, 1)).toEqual(before);
    expect(JSON.stringify(before)).not.toMatch(/\bwork(?:ing)?\b/i);
  });

  it("is good for working when laptops are welcome", () => {
    expect(textOf({ laptop_friendly: "yes" }, { wifi: "good" })).toMatch(
      /good for work/i,
    );
  });

  it("knows every bad value of the table", () => {
    const { POINT_KINDS } = loaded as unknown as {
      POINT_KINDS: Record<string, ReadonlyMap<unknown, string>>;
    };
    const bad = Object.entries(POINT_KINDS).flatMap(([key, kinds]) =>
      [...kinds]
        .filter(([, kind]) => kind === "bad")
        .map(([v]) => `${key} ${v}`),
    );
    expect(BAD_WORDS.map(([key, value]) => `${key} ${value}`).sort()).toEqual(
      bad.sort(),
    );
  });

  it.each(BAD_WORDS)("says %s %s plainly, last", (key, value, words) => {
    const sentences = sentencesOf(
      { [key]: value },
      { vibe: ["cozy"], seating_types: ["couches"] },
    );
    expect(sentences.at(-1)!.text).toMatch(words);
  });

  it("does not soften packed to busy", () => {
    // Task 380 words the point as packed too.
    const text = textOf(
      { crowding: "busy" },
      { crowding: "packed" },
      { vibe: ["cozy"] },
    );
    expect(text).toMatch(/\bpacked\b/i);
    expect(text).not.toMatch(/\bbusy\b/i);
  });

  it("says a bad point before a time to go", () => {
    const text = textOf(
      { best_times: "weekdays" },
      { wifi: "none", vibe: ["cozy"] },
      { crowding: "busy" },
    );
    expect(text).toMatch(/\bno wi-?fi/i);
  });

  it("says at most two things to know, and not none", () => {
    const text = sentencesOf(
      { vibe: ["cozy"], laptop_friendly: "yes", wifi: "none" },
      { outlets: "none", noise: "loud", bathroom: "no", food: "none" },
    ).at(-1)!.text;
    const said = BAD_WORDS.filter(([, , words]) => words.test(text));
    expect(said.length).toBeGreaterThanOrEqual(1);
    expect(said.length).toBeLessThanOrEqual(2);
  });
});

describe("the three sentences", () => {
  it("opens with the place, as in the spec's example", () => {
    const [first] = sentencesOf(
      { vibe: ["bright", "cozy"] },
      { seating_types: ["couches"] },
    );
    expect(first!.text).toBe("A cozy, bright coffee shop with couches.");
    expect(first!.mentionIds).toEqual([1, 2]);
  });

  it("then what it is good for, then what to know", () => {
    const sentences = sentencesOf(
      { vibe: ["cozy"], seating_types: ["couches"] },
      { laptop_friendly: "yes", wifi: "good", outlets: "many" },
      { noise: "quiet", seating: "ample" },
      { what_to_order: ["guava croissant"] },
      { bathroom: "no" },
    ).map(({ text }) => text);
    expect(sentences).toHaveLength(3);
    const [place, good, know] = sentences;
    expect(place).toMatch(/cozy/i);
    expect(place).toMatch(/coffee shop/i);
    for (const words of [
      /good for work/i,
      /quiet/i,
      /wi-?fi/i,
      /outlets/i,
      /seat/i,
      /guava croissant/i,
    ]) {
      expect(good).toMatch(words);
    }
    expect(know).toMatch(/no bathroom/i);
  });

  it("leaves out what is not known", () => {
    expect(
      sentencesOf({ vibe: ["cozy"] }, { seating_types: ["couches"] }),
    ).toHaveLength(1);
  });

  it.each(NOUNS)("names the kind of place for %s", (category, noun) => {
    const data = dataOf(
      [{ vibe: ["cozy"] }, { seating_types: ["couches"] }],
      category,
    );
    expect(summaryOf(data, 1).sentences[0]!.text.toLowerCase()).toContain(
      noun.toLowerCase(),
    );
  });

  it.each([null, "unheard_of"])("says cafe for category %s", (category) => {
    const data = dataOf(
      [{ vibe: ["aesthetic"] }, { seating_types: ["couches"] }],
      category,
    );
    expect(summaryOf(data, 1).sentences[0]!.text).toMatch(/^An .*\bcafe\b/);
  });
});

describe("criterion 7: nothing twice", () => {
  it("says an item once when its capitals differ", () => {
    const text = textOf(
      { what_to_order: ["Cold Brew"] },
      { what_to_order: ["cold brew"], price: "$" },
    );
    expect(text.match(/cold brew/gi)).toHaveLength(1);
  });

  it("says a time limit once when it is stored twice", () => {
    const values: Values[] = [
      { laptop_policy: "time_limit", time_limit_minutes: 120 },
      { vibe: ["cozy"] },
    ];
    check(values);
    expect(textOf(...values).match(/time limit/gi)).toHaveLength(1);
  });
});

describe("criterion 8: no praise, no percentage", () => {
  it("may suggest an item that has such words in its name", () => {
    for (const item of ["100% cacao mocha", "World's Best Cookie"]) {
      check([{ what_to_order: [item] }, { price: "$$" }]);
    }
  });

  it.each(["best before 9am", "popular on weekends", "90% full by noon"])(
    "does not repeat the time to go %j",
    (time) => {
      const values: Values[] = [{ best_times: time }, { price: "$$" }];
      check(values);
      expect(textOf(...values)).not.toMatch(/best|popular|%/i);
    },
  );

  it("does not depend on sentiments or quotes", () => {
    const data = dataOf([{ wifi: "good" }, { noise: "quiet" }]);
    const before = summaryOf(data, 1).sentences;
    for (const mention of data.mentions) {
      mention.sentiment = "negative";
      mention.evidence = "Everybody loves it";
    }
    expect(summaryOf(data, 1).sentences).toEqual(before);
  });
});

describe("criterion 9: the fixture cafes above the floor", () => {
  const EXPECTED: ReadonlyArray<readonly [number, RegExp[], RegExp[]]> = [
    [417, [/bright/i, /good for work/i, /outlets/i, /wi-?fi/i, /busy/i], []],
    [
      608,
      [
        /bright/i,
        /plants/i,
        /couches/i,
        /good for work/i,
        /guava croissant/i,
        /packed|limited seating|few seats/i,
      ],
      [/\bbusy\b/i],
    ],
    [611, [/bright/i, /plants/i, /good for work/i, /outlets/i, /9am/i], []],
    [
      739,
      [/^An aesthetic coffee shop/, /reports vary on outlets/i],
      [/\bwork/i, /few outlets|no outlets/i],
    ],
    [
      1201,
      [/quiet/i, /Honey Oat Latte/, /reports vary on laptops/i],
      [/\bwork/i],
    ],
  ];

  it.each(EXPECTED)("cafe %i says what is stored", (id, says, never) => {
    const text = summaryOf(loadFixture(), id)
      .sentences.map((one) => one.text)
      .join(" ");
    for (const words of says) expect(text).toMatch(words);
    for (const words of never) expect(text).not.toMatch(words);
  });

  it("their final wording is pinned in cafe-overview-wording.test.ts", () => {
    const data = loadFixture();
    const all = ABOVE_IN_FIXTURE.map((id) => summaryOf(data, id).sentences);
    expect(existsSync(webPath(WORDING_TEST)), WORDING_TEST).toBe(true);
    const pins = readWeb(WORDING_TEST);
    for (const { text } of all.flat()) expect(pins).toContain(text);
  });
});

describe("criterion 10: order does not matter and the input is kept", () => {
  it.each(SETS)("sweep over the %s", (_name, load) => {
    const data = load();
    const turned = deepFreeze({
      ...data,
      cafes: data.cafes.toReversed(),
      mentions: data.mentions.toReversed(),
      documents: data.documents.toReversed(),
    });
    const middle = Math.floor(data.mentions.length / 2);
    const cut = deepFreeze({
      ...data,
      mentions: [
        ...data.mentions.slice(middle),
        ...data.mentions.slice(0, middle),
      ],
    });
    deepFreeze(data);
    for (const { id } of data.cafes) {
      const first = cafeOverview(data, id);
      expect(cafeOverview(data, id)).toEqual(first);
      expect(cafeOverview(turned, id)).toEqual(first);
      expect(cafeOverview(cut, id)).toEqual(first);
    }
  });
});

describe("criterion 11: described in web/README.md", () => {
  const section = () =>
    readWeb("README.md")
      .split(/^#{1,2} /m)
      .find((part) => /^Cafe summary\s*$/im.test(part.split("\n")[0]!)) ?? "";

  it('has a "Cafe summary" section on the module, floor and rules', () => {
    expect(section(), 'a heading "## Cafe summary"').not.toBe("");
    for (const words of [
      "src/lib/public/cafe-overview.ts",
      "cafeOverview",
      "160",
      /floor/i,
      /2 (?:\S+ ){0,3}documents|two (?:\S+ ){0,3}documents/i,
      /reports vary on/i,
    ]) {
      expect(section().replace(/\s+/g, " ")).toMatch(words);
    }
  });

  it("lists the good and bad values", () => {
    const text = section().toLowerCase();
    expect(text).toMatch(/good/);
    expect(text).toMatch(/bad/);
    for (const [key, value] of BAD_WORDS) {
      expect(text.replace(/[\s_]+/g, " "), `${key} ${value}`).toContain(
        value.replaceAll("_", " "),
      );
    }
  });
});
