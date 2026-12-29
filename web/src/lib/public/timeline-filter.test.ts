// @vitest-environment node
//
// Task 369: filter and search the mentions timeline, with the state in the
// address. Acceptance criteria 1 to 10. No network.
//
// Surface assumed: `web/src/lib/public/timeline-filter.ts` exports the four
// functions of `FilterModule` below ("" means "not set" in every field of the
// state). It is imported by path so the type-check passes before the file
// exists. `server-only` is deliberately NOT mocked: the real package throws
// here, so these tests also fail if the module pulls in a server-only file.
//
// Left open by the spec, so not decided here: the order of the choices (only
// that it is stable), whether spaces around the search text are trimmed, and
// whether a straight apostrophe finds a curly one.
//
// Real data (read-only selects on `cafe_mentions` and `documents`, 2026-12-29,
// 525 confirmed mentions, 1,452 quotes, at most 8 mentions on one cafe): the
// quotes in REAL_QUOTES keep the shapes found there. No account was copied.
//
// Writes: none, the module is pure. "Same load twice" becomes: repeated calls
// on a deep-frozen input give equal results.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import {
  cafeRow,
  deepFreeze,
  documentRow,
  loadFixture,
  mentionRow,
} from "../../../tests/helpers/rows";
import {
  BUSY_DATED,
  BUSY_UNDATED,
  TIMELINE_CAFES,
  TIMELINE_CREATOR,
  timelineSample,
} from "../../../tests/helpers/timeline-sample";
import type { Dataset } from "../data/types";
import {
  cafeTimeline,
  type CafeTimeline,
  type TimelineEntry,
} from "./timeline";

const MODULE = "src/lib/public/timeline-filter.ts";

/** One source key, one account key and one search text; "" is "not set". */
interface TimelineFilter {
  source: string;
  who: string;
  find: string;
}

/** Next's awaited `searchParams`, or the browser's. */
type TimelineParams =
  URLSearchParams | Record<string, string | string[] | undefined>;

interface TimelineChoice {
  key: string;
  label: string;
  count: number;
}

interface FilteredTimeline {
  dated: TimelineEntry[];
  undated: TimelineEntry[];
  /** `dated` and `undated` together. */
  shown: number;
  /** All mentions of the cafe, whatever the filter. */
  total: number;
  /** A filter is applied, also when it matches nothing. */
  active: boolean;
  /** The controls are shown: 3 or more mentions. */
  controls: boolean;
  /** The state really applied: ignored values are "". */
  filter: TimelineFilter;
}

interface FilterModule {
  readTimelineFilter(params: TimelineParams): TimelineFilter;
  /** All parameters: the others as they were, plus the state. */
  writeTimelineFilter(
    params: TimelineParams,
    filter: TimelineFilter,
  ): URLSearchParams;
  timelineChoices(timeline: CafeTimeline): {
    sources: TimelineChoice[];
    accounts: TimelineChoice[];
  };
  filterTimeline(
    timeline: CafeTimeline,
    filter: TimelineFilter,
  ): FilteredTimeline;
}

let loaded: Partial<FilterModule> = {};

beforeAll(async () => {
  const file = webPath(MODULE);
  if (existsSync(file)) {
    loaded = (await import(/* @vite-ignore */ file)) as FilterModule;
  }
});

function exported<K extends keyof FilterModule>(name: K): FilterModule[K] {
  const found = loaded[name];
  if (typeof found !== "function") {
    throw new Error(`Expected web/${MODULE} to export ${name}`);
  }
  return found as FilterModule[K];
}

const read: FilterModule["readTimelineFilter"] = (params) =>
  exported("readTimelineFilter")(params);
const write: FilterModule["writeTimelineFilter"] = (params, filter) =>
  exported("writeTimelineFilter")(params, filter);
const choicesOf: FilterModule["timelineChoices"] = (timeline) =>
  exported("timelineChoices")(timeline);

const NONE: TimelineFilter = { source: "", who: "", find: "" };

const apply = (
  timeline: CafeTimeline,
  state: Partial<TimelineFilter>,
): FilteredTimeline =>
  exported("filterTimeline")(timeline, { ...NONE, ...state });

function timelineIn(data: Dataset, id: number): CafeTimeline {
  const timeline = cafeTimeline(data, id);
  if (timeline === null) throw new Error(`cafe ${id} gave null`);
  return timeline;
}

const sampleTimeline = (name: keyof typeof TIMELINE_CAFES) =>
  timelineIn(timelineSample(), TIMELINE_CAFES[name]);

const every = ({
  dated,
  undated,
}: Pick<CafeTimeline, "dated" | "undated">): TimelineEntry[] => [
  ...dated,
  ...undated,
];
const idsOf = (one: Pick<CafeTimeline, "dated" | "undated">): number[] =>
  every(one).map((entry) => entry.mentionId);
const unique = (values: readonly string[]): string[] => [...new Set(values)];

/** The key of a busy-cafe entry, so that no key text is repeated here. */
function entryOf(timeline: CafeTimeline, id: number): TimelineEntry {
  const found = every(timeline).find((entry) => entry.mentionId === id);
  if (found === undefined) throw new Error(`no mention ${id}`);
  return found;
}

/** Independent of the module and of `foldName`. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function expectedOf(
  timeline: CafeTimeline,
  { source, who, find }: TimelineFilter,
): Pick<CafeTimeline, "dated" | "undated"> {
  const words = plain(find)
    .split(/\s+/)
    .filter((word) => word !== "");
  const keep = (entry: TimelineEntry) =>
    (source === "" || entry.source.key === source) &&
    (who === "" || entry.who.key === who) &&
    words.every((word) =>
      entry.quotes.some((quote) => plain(quote).includes(word)),
    );
  return {
    dated: timeline.dated.filter(keep),
    undated: timeline.undated.filter(keep),
  };
}

function expectWhole(result: FilteredTimeline, timeline: CafeTimeline): void {
  expect(result.dated).toEqual(timeline.dated);
  expect(result.undated).toEqual(timeline.undated);
  expect(result.shown).toBe(timeline.total);
  expect(result.total).toBe(timeline.total);
  expect(result.active).toBe(false);
  expect(result.filter).toEqual(NONE);
}

/** A cafe with one blog mention for each quote, the first ones undated. */
function quotesTimeline(quotes: readonly string[], undated = 0): CafeTimeline {
  return timelineIn(
    {
      ...timelineSample(),
      cafes: [cafeRow()],
      mentions: quotes.map((evidence, i) =>
        mentionRow({ id: i + 1, document_id: i + 1, evidence }),
      ),
      documents: quotes.map((_, i) =>
        documentRow({
          id: i + 1,
          source_type: "blog",
          source_name: "notes.example",
          account_handle: "notes.example",
          published_at: i < undated ? null : "2026-01-01T00:00:00+00:00",
        }),
      ),
    },
    1,
  );
}

const REAL_QUOTES = [
  "Must try: Kotor Café, latte",
  "NBHD Brûlée is a great long-haul coffee shop in Harlem.",
  "Züri is an intimate spot with just a few tables",
  "Must try: einspänner latte, Cortado, Flat White",
  "the duo📍Flushing, Queens  ✔️ wifi  ✔️ outlets (limited) ✔️ bathroom",
  "they just opened today!! (4/21) my new wfh spot😍",
  "coffee was a 10/10 and lots of place for remote work/hanging out!",
  "Long Island City **No Stress Coffee**",
  "although they don't have wifi, the vibe is 100% wfh cafe vibes.",
  "There is free\u00a0Wifi, and just a few power outlets",
  "a drink called “Cinnamon Bun on Ice.”",
  "纽约长岛市有一家很适合学习的咖啡店。 空间宽敞明亮,每张桌子旁边都有插座。",
] as const;

/** Every eligible cafe of the fixture and of the sample. */
function everyTimeline(): CafeTimeline[] {
  return [loadFixture(), timelineSample()].flatMap((data) =>
    data.cafes
      .filter((cafe) => cafe.match_exclude === null)
      .map((cafe) => timelineIn(data, cafe.id)),
  );
}

describe("criterion 1: no state", () => {
  it("gives the whole busy timeline in the same order", () => {
    const timeline = sampleTimeline("busy");
    const result = apply(timeline, NONE);
    expect(result.dated.map((one) => one.mentionId)).toEqual(BUSY_DATED);
    expect(result.undated.map((one) => one.mentionId)).toEqual(BUSY_UNDATED);
    expectWhole(result, timeline);
    expect(result.controls).toBe(true);
  });

  it("sweep over every cafe of the fixture and the sample", () => {
    const all = everyTimeline();
    expect(all.length).toBeGreaterThan(40);
    for (const timeline of all) {
      const result = apply(timeline, read({}));
      expectWhole(result, timeline);
      expect(result.controls).toBe(timeline.total >= 3);
    }
  });
});

describe("criterion 2: source, account and text, alone and together", () => {
  const timeline = sampleTimeline("busy");
  const TIKTOK = entryOf(timeline, 970003).source.key;

  it.each([
    ["TikTok", 970003, [970003, 970001]],
    ["Instagram", 970002, [970002, 970004]],
    ["Reddit", 970007, [970005, 970006, 970007]],
    ["Blog", 970008, [970008, 970009, 970010]],
    ["Review", 970011, [970011]],
  ])("source %s", (_name, one, ids) => {
    const result = apply(timeline, {
      source: entryOf(timeline, one).source.key,
    });
    expect(idsOf(result)).toEqual(ids);
    expect(result).toMatchObject({
      shown: ids.length,
      total: 11,
      active: true,
    });
  });

  it.each([
    ["one creator on two sources", 970001, [970001, 970002]],
    ["a TikTok handle", 970003, [970003]],
    ["the same handle on Instagram", 970004, [970004]],
    ["a subreddit", 970006, [970005, 970006]],
    ["another subreddit", 970007, [970007]],
    ["an undated blog", 970009, [970009]],
  ])("account: %s", (_name, one, ids) => {
    const result = apply(timeline, { who: entryOf(timeline, one).who.key });
    expect(idsOf(result)).toEqual(ids);
    expect(result.active).toBe(true);
  });

  it("a word alone, across sources and in both groups", () => {
    const result = apply(timeline, { find: "wifi" });
    expect(result.dated.map((one) => one.mentionId)).toEqual([970002, 970008]);
    expect(result.undated.map((one) => one.mentionId)).toEqual([970010]);
    expect(result).toMatchObject({ shown: 3, total: 11, active: true });
  });

  it("source and text narrow one creator to one mention", () => {
    const who = entryOf(timeline, 970001).who.key;
    expect(idsOf(apply(timeline, { source: TIKTOK, who }))).toEqual([970001]);
    expect(idsOf(apply(timeline, { who, find: "quiet" }))).toEqual([970002]);
    expect(apply(timeline, { source: TIKTOK, who, find: "quiet" }).shown).toBe(
      0,
    );
  });

  it("sweep: every combination, for every cafe with 3 or more mentions", () => {
    const cafes = everyTimeline().filter(({ total }) => total >= 3);
    expect(cafes).toHaveLength(5);
    let checked = 0;
    let empty = 0;
    for (const one of cafes) {
      const entries = every(one);
      const words = unique(
        entries.flatMap((entry) =>
          entry.quotes.flatMap((quote) => quote.split(/\s+/)),
        ),
      ).filter((word) => word !== "");
      for (const source of ["", ...unique(entries.map((e) => e.source.key))]) {
        for (const who of ["", ...unique(entries.map((e) => e.who.key))]) {
          for (const find of ["", "zebra", ...words]) {
            const state = { source, who, find };
            const result = apply(one, state);
            const { dated, undated } = expectedOf(one, state);
            const label = JSON.stringify(state);
            expect(result.dated, label).toEqual(dated);
            expect(result.undated, label).toEqual(undated);
            expect(result.shown, label).toBe(dated.length + undated.length);
            expect(result.total, label).toBe(one.total);
            expect(result.active, label).toBe(source + who + find !== "");
            expect(result.filter, label).toEqual(state);
            checked += 1;
            if (result.shown === 0) empty += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(empty).toBeGreaterThan(100);
  });
});

describe("criterion 3: the search", () => {
  const busy = sampleTimeline("busy");
  const found = (find: string) => idsOf(apply(busy, { find }));

  it.each(["cafe", "CAFE", "café", "CAFÉ", "cafe\u0301", "CaFe"])(
    "%s finds Café",
    (find) => {
      expect(found(find)).toEqual([970001]);
    },
  );

  it.each([
    "wifi strong",
    "strong wifi",
    "  STRONG \t\n wifi  ",
    "wifi wifi strong",
  ])("%j needs every word, in any order", (find) => {
    expect(found(find)).toEqual([970002]);
  });

  it("one missing word is enough to leave a mention out", () => {
    expect(found("strong wifi zebra")).toEqual([]);
  });

  it("finds a second quote, and words spread over two quotes", () => {
    expect(found("communal")).toEqual([970008]);
    expect(found("communal plenty")).toEqual([970008]);
  });

  it("does not find a word made by joining two quotes", () => {
    const { quotes } = entryOf(busy, 970008);
    expect(quotes.length).toBeGreaterThan(1);
    for (const [i, quote] of quotes.slice(1).entries()) {
      const joined = quotes[i]!.split(" ").at(-1)! + quote.split(" ")[0]!;
      expect(found(joined), joined).toEqual([]);
    }
  });

  it("searches the quotes only, not names, sources or titles", () => {
    for (const find of ["cafe_hopper", "AskNYC", "TikTok", "Made-up", "Nora"]) {
      expect(found(find), find).toEqual([]);
    }
  });

  it("a mention without a quote is never found by text", () => {
    expect(entryOf(busy, 970004).quotes).toEqual([]);
    expect(found("e")).not.toContain(970004);
    expect(found("null")).toEqual([]);
    expect(found("undefined")).toEqual([]);
  });

  it.each([
    ["100%", [970005]],
    ["%", [970005]],
    ["(bring", [970005]],
    ["(", [970005]],
    [":", [970009]],
    ["w.fi", []],
    [".*", []],
    ["*", []],
    [".", []],
    ["[a-z]", []],
    ["wifi|quiet", []],
    ["^go", []],
    ["\\w", []],
    ["_", []],
    ["$&", []],
  ] as Array<[string, number[]]>)("%s is read literally", (find, ids) => {
    expect(found(find)).toEqual(ids);
  });

  it.each(["", " ", "   ", "\t\n", "\u00a0", "\u3000"])(
    "the blank text %j is no search",
    (find) => {
      expectWhole(apply(busy, { find }), busy);
      expectWhole(apply(busy, read({ find })), busy);
    },
  );

  it("blank text does not switch off the other filters", () => {
    const { key } = entryOf(busy, 970011).source;
    const result = apply(busy, { source: key, find: "  " });
    expect(idsOf(result)).toEqual([970011]);
    expect(result.active).toBe(true);
  });

  it.each([
    ["kotor cafe", [1]],
    ["brulee", [2]],
    ["BRÛLÉE harlem", [2]],
    ["zuri", [3]],
    ["einspanner", [4]],
    ["latte", [1, 4]],
    ["📍", [5]],
    ["✔️ (limited)", [5]],
    ["spot😍", [6]],
    ["(4/21)", [6]],
    ["10/10", [7]],
    ["**no", [8]],
    ["100% vibes.", [9]],
    ["wifi", [5, 9, 10]],
    ["free wifi", [10]],
    ["free\u00a0wifi", [10]],
    ["“cinnamon", [11]],
    ["插座", [12]],
    ["咖啡店 桌子", [12]],
  ] as Array<[string, number[]]>)("real quote shapes: %s", (find, ids) => {
    expect(idsOf(apply(quotesTimeline(REAL_QUOTES), { find }))).toEqual(ids);
  });

  it("sweep: every word of every real quote finds that quote", () => {
    const timeline = quotesTimeline(REAL_QUOTES);
    for (const [i, quote] of REAL_QUOTES.entries()) {
      for (const word of quote.split(/\s+/)) {
        for (const find of [word, word.toUpperCase(), plain(word)]) {
          const ids = idsOf(apply(timeline, { find }));
          expect(ids, find).toContain(i + 1);
        }
      }
      expect(idsOf(apply(timeline, { find: quote }))).toEqual([i + 1]);
    }
  });
});

describe("criterion 4: the choices", () => {
  const counts = (choices: readonly TimelineChoice[]) =>
    Object.fromEntries(choices.map(({ key, count }) => [key, count]));

  it("the busy cafe: each source with its label and number", () => {
    const { sources } = choicesOf(sampleTimeline("busy"));
    const found = sources.map(({ label, count }) => [label, count] as const);
    expect(new Map(found)).toEqual(
      new Map([
        ["TikTok", 2],
        ["Instagram", 2],
        ["Reddit", 3],
        ["Blog", 3],
        ["Review", 1],
      ]),
    );
    expect(sources).toHaveLength(5);
  });

  it("the busy cafe: each account once, a creator over two sources too", () => {
    const { accounts } = choicesOf(sampleTimeline("busy"));
    const found = accounts
      .map(({ label, count }) => `${label} ${count}`)
      .sort();
    expect(found).toEqual(
      [
        `${TIMELINE_CREATOR.name} 2`,
        // Two people: one on TikTok, one on Instagram.
        "@cafe_hopper 1",
        "@cafe_hopper 1",
        "r/AskNYC 2",
        "r/Brooklyn 1",
        "slow-pour.example 1",
        "crumb-notes.example 1",
        "the-very-long-coffee-notebook-of-new-york.example 1",
        "Google Maps 1",
      ].sort(),
    );
  });

  it("sweep: only what the cafe has, once each, adding up to the total", () => {
    for (const timeline of everyTimeline()) {
      const { sources, accounts } = choicesOf(timeline);
      const entries = every(timeline);
      for (const [choices, sides] of [
        [sources, entries.map((one) => one.source)],
        [accounts, entries.map((one) => one.who)],
      ] as const) {
        const keys = choices.map(({ key }) => key);
        expect(new Set(keys).size).toBe(keys.length);
        const expected: Record<string, number> = {};
        for (const { key } of sides) expected[key] = (expected[key] ?? 0) + 1;
        expect(counts(choices)).toEqual(expected);
        const sum = choices.reduce((total, { count }) => total + count, 0);
        expect(sum).toBe(timeline.total);
        for (const { key, label } of choices) {
          const own = sides.filter((side) => side.key === key);
          expect(own.map((side) => side.label)).toContain(label);
        }
      }
    }
  });

  it("sweep: choosing one shows as many mentions as it says", () => {
    const timeline = sampleTimeline("busy");
    const { sources, accounts } = choicesOf(timeline);
    for (const { key, count } of sources) {
      expect(apply(timeline, { source: key }).shown).toBe(count);
    }
    for (const { key, count } of accounts) {
      expect(apply(timeline, { who: key }).shown).toBe(count);
    }
  });

  it("the order is the same on every call and for shuffled rows", () => {
    const data = timelineSample();
    const expected = choicesOf(timelineIn(data, TIMELINE_CAFES.busy));
    expect(choicesOf(timelineIn(data, TIMELINE_CAFES.busy))).toEqual(expected);
    const mixed = {
      ...data,
      mentions: [...data.mentions].reverse(),
      documents: [...data.documents].reverse(),
    };
    expect(choicesOf(timelineIn(mixed, TIMELINE_CAFES.busy))).toEqual(expected);
  });
});

describe("criterion 5: the state in the address", () => {
  const STATES: TimelineFilter[] = [
    { source: "reddit", who: "r/AskNYC", find: "strong wifi" },
    { source: "a b", who: "a&b=c", find: "wifi & outlets #1" },
    { source: "", who: "", find: "a+b 100% ?x=1;y" },
    { source: "", who: "creator:960001", find: "" },
    { source: "tiktok", who: "", find: "" },
    { source: "", who: "", find: "Café Brûlée cafe\u0301" },
    { source: "", who: "", find: "📍 ✔️ 😍 👩🏽‍💻 插座" },
    { source: "", who: "", find: "%20 %zz \\ \" ' <b>" },
  ];

  it.each(STATES)("write, then read: %j", (state) => {
    const written = write({}, state);
    expect(read(written)).toEqual(state);
    // As an address, in the browser and as Next hands it to a page.
    const address = new URL(`https://x.example/cafes/1?${written.toString()}`);
    expect(address.hash).toBe("");
    expect(read(address.searchParams)).toEqual(state);
    expect(read(Object.fromEntries(address.searchParams))).toEqual(state);
  });

  it("sweep: every choice of the busy cafe survives the address", () => {
    const { sources, accounts } = choicesOf(sampleTimeline("busy"));
    for (const { key: source } of sources) {
      for (const { key: who } of accounts) {
        const state = { source, who, find: "wifi" };
        const query = write({ q: "x" }, state).toString();
        expect(read(new URLSearchParams(query))).toEqual(state);
      }
    }
  });

  it("uses the names source, who and find, and leaves empty ones out", () => {
    const names = (state: Partial<TimelineFilter>) =>
      [...write({}, { ...NONE, ...state }).keys()].sort();
    expect(names({ source: "a", who: "b", find: "c" })).toEqual([
      "find",
      "source",
      "who",
    ]);
    expect(names({ who: "b" })).toEqual(["who"]);
    expect(names({})).toEqual([]);
    expect(write({}, NONE).toString()).toBe("");
  });

  const OTHERS =
    "q=quiet+caf%C3%A9&page=2&view=map&from=list&tag=a&tag=b&empty=";
  const state = { source: "blog", who: "blog:x", find: "wifi" };
  const own = new Set(["source", "who", "find"]);
  const others = (params: URLSearchParams) =>
    [...params].filter(([name]) => !own.has(name));

  it.each([
    ["the browser's parameters", new URLSearchParams(OTHERS)],
    [
      "a page's parameters",
      {
        q: "quiet café",
        page: "2",
        view: "map",
        from: "list",
        tag: ["a", "b"],
        empty: "",
        missing: undefined,
      },
    ],
  ] as Array<[string, TimelineParams]>)(
    "keeps every other parameter of %s, and clears only its own",
    (_name, params) => {
      const written = write(params, state);
      expect(others(written)).toEqual([...new URLSearchParams(OTHERS)]);
      expect(read(written)).toEqual(state);
      const cleared = write(written, NONE);
      expect([...cleared]).toEqual([...new URLSearchParams(OTHERS)]);
    },
  );

  it("replaces an earlier state, also a repeated one, instead of adding", () => {
    const before = new URLSearchParams(
      "source=a&source=b&q=x&who=c&find=d&find=e",
    );
    const written = write(before, state);
    for (const name of own) expect(written.getAll(name)).toHaveLength(1);
    expect(read(written)).toEqual(state);
    expect(write(before, NONE).toString()).toBe("q=x");
  });

  it("does not take q, page, view or from for its own", () => {
    expect(read({ q: "a", page: "2", view: "map", from: "b" })).toEqual(NONE);
  });
});

describe("criterion 6: values that do not count", () => {
  const busy = sampleTimeline("busy");
  const three = sampleTimeline("three");
  const ODD = [
    "",
    "nope",
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
    "tik",
    "tiktok,reddit",
    "0",
    "*",
    "😍",
  ];

  it.each(ODD)("source and account %j are ignored", (value) => {
    expectWhole(apply(busy, { source: value, who: value }), busy);
    expectWhole(apply(busy, read({ source: value, who: value })), busy);
  });

  it("an ignored value does not switch off a valid one", () => {
    const { key } = entryOf(busy, 970011).source;
    const result = apply(busy, { source: key, who: "__proto__" });
    expect(idsOf(result)).toEqual([970011]);
    expect(result.active).toBe(true);
    expect(result.filter).toEqual({ source: key, who: "", find: "" });
  });

  it("a source or account of another cafe is ignored", () => {
    const has = (pick: (one: TimelineEntry) => string) =>
      new Set(every(three).map(pick));
    const sources = has((one) => one.source.key);
    const accounts = has((one) => one.who.key);
    const elsewhere = every(busy).filter((one) => !accounts.has(one.who.key));
    expect(elsewhere).toHaveLength(11);
    for (const { source, who } of elsewhere) {
      expectWhole(apply(three, { who: who.key }), three);
      if (!sources.has(source.key)) {
        expectWhole(apply(three, { source: source.key }), three);
      }
    }
    expect(sources.has(entryOf(busy, 970001).source.key)).toBe(false);
  });

  it("a source key is not an account key, nor the other way round", () => {
    const { source, who } = entryOf(busy, 970001);
    expectWhole(apply(busy, { source: who.key, who: source.key }), busy);
  });

  it.each([
    [{ source: ["a", "b"], who: ["c", "d"], find: ["e", "f"] }],
    [new URLSearchParams("source=a&who=c&find=e&find=f&who=d&source=b")],
  ])("the first of a repeated parameter counts", (params) => {
    expect(read(params)).toEqual({ source: "a", who: "c", find: "e" });
  });

  it("a first value that is empty still counts, and an empty list is none", () => {
    expect(read({ source: ["", "b"], who: [], find: undefined })).toEqual(NONE);
  });

  it.each([
    [199, 199],
    [200, 200],
    [201, 200],
    [5000, 200],
  ])("search text of %i characters is read as %i", (typed, kept) => {
    expect(read({ find: "a".repeat(typed) }).find).toBe("a".repeat(kept));
  });

  it("text beyond the cut has no say", () => {
    const find = `strong ${"wifi ".repeat(40)}zebra`;
    expect(find.indexOf("zebra")).toBeGreaterThan(200);
    expect(idsOf(apply(busy, read({ find })))).toEqual([970002]);
  });

  it("a cut inside an emoji still gives a state the address can hold", () => {
    const { find } = read({ find: `${"a".repeat(199)}😍😍` });
    expect(find.startsWith("a".repeat(199))).toBe(true);
    expect([...find].length).toBeLessThanOrEqual(200);
    const written = write({}, { ...NONE, find }).toString();
    expect(read(new URLSearchParams(written)).find).toBe(find);
  });
});

describe("criterion 7: two valid values that match nothing together", () => {
  it("sweep: gives zero mentions, with the filter active", () => {
    const busy = sampleTimeline("busy");
    const { sources, accounts } = choicesOf(busy);
    let pairs = 0;
    for (const { key: source } of sources) {
      for (const { key: who } of accounts) {
        const together = every(busy).some(
          (one) => one.source.key === source && one.who.key === who,
        );
        if (together) continue;
        pairs += 1;
        expect(apply(busy, { source, who })).toEqual({
          dated: [],
          undated: [],
          shown: 0,
          total: 11,
          active: true,
          controls: true,
          filter: { source, who, find: "" },
        });
      }
    }
    // 5 sources by 9 accounts, less the 10 pairs that exist.
    expect(pairs).toBe(35);
  });
});

describe("criterion 8: controls from 3 mentions", () => {
  it.each(["none", "one", "two", "unconfirmed"] as const)(
    "cafe '%s': no controls, and any state gives all mentions",
    (name) => {
      const timeline = sampleTimeline(name);
      const first = every(timeline)[0];
      const states: Array<Partial<TimelineFilter>> = [
        {},
        { find: "zebra" },
        { source: "nope", who: "nope", find: "zebra" },
        { source: first?.source.key ?? "", who: first?.who.key ?? "" },
      ];
      for (const state of states) {
        const result = apply(timeline, state);
        expectWhole(result, timeline);
        expect(result.controls).toBe(false);
      }
    },
  );

  it("exactly 3, one of them undated: controls, and the state applies", () => {
    const three = sampleTimeline("three");
    expect([three.dated.length, three.undated.length]).toEqual([2, 1]);
    expect(apply(three, {}).controls).toBe(true);
    const { key } = entryOf(three, 970303).source;
    const result = apply(three, { source: key });
    expect(idsOf(result)).toEqual([970303]);
    expect(result).toMatchObject({
      shown: 1,
      total: 3,
      active: true,
      controls: true,
    });
  });

  it.each([
    [2, 0, false],
    [2, 2, false],
    [3, 0, true],
    [3, 3, true],
    [4, 2, true],
  ])("%i mentions, %i undated: controls %s", (count, undated, controls) => {
    const quotes = ["wifi", "outlets", "seats", "music"].slice(0, count);
    const timeline = quotesTimeline(quotes, undated);
    expect(timeline.undated).toHaveLength(undated);
    const result = apply(timeline, { find: "wifi" });
    expect(result.controls).toBe(controls);
    expect(result.active).toBe(controls);
    expect(result.shown).toBe(controls ? 1 : count);
  });

  it("a filter that leaves fewer than 3 does not hide the controls", () => {
    const busy = sampleTimeline("busy");
    expect(apply(busy, { find: "communal" }).controls).toBe(true);
    expect(apply(busy, { find: "zebra" }).controls).toBe(true);
  });
});

describe("criterion 9: groups and anchors", () => {
  it("undated mentions stay in their own group, entries unchanged", () => {
    const busy = sampleTimeline("busy");
    const { key } = entryOf(busy, 970009).source;
    const result = apply(busy, { source: key });
    expect(result.dated).toEqual([entryOf(busy, 970008)]);
    expect(result.undated).toEqual([
      entryOf(busy, 970009),
      entryOf(busy, 970010),
    ]);
    for (const one of every(result)) {
      expect(one.anchor).toBe(`mention-${one.mentionId}`);
    }
  });
});

describe("criterion 10: pure, client safe, and described", () => {
  it("does not change its input, and gives the same result twice", () => {
    const timeline = deepFreeze(sampleTimeline("busy"));
    const before = JSON.stringify(timeline);
    const { key } = entryOf(timeline, 970008).source;
    const state = deepFreeze({ source: key, who: "", find: "wifi" });
    expect(apply(timeline, state)).toEqual(apply(timeline, state));
    expect(choicesOf(timeline)).toEqual(choicesOf(timeline));
    expect(JSON.stringify(timeline)).toBe(before);

    const params = new URLSearchParams("q=x&source=old&tag=a&tag=b");
    write(params, state);
    write(params, NONE);
    read(params);
    expect(params.toString()).toBe("q=x&source=old&tag=a&tag=b");
    const record = deepFreeze({ q: "x", source: ["old", "b"], tag: ["a"] });
    expect(read(write(record, state))).toEqual(state);
  });

  it("exports its functions without server-only being replaced", () => {
    for (const name of [
      "readTimelineFilter",
      "writeTimelineFilter",
      "timelineChoices",
      "filterTimeline",
    ] as const) {
      expect(exported(name)).toBeTypeOf("function");
    }
  });

  it("web/README.md names the module and its parameters in Mentions timeline", () => {
    const section = readWeb("README.md")
      .split(/^#+ /m)
      .find((part) => /^Mentions timeline\b/i.test(part));
    expect(section).toContain("src/lib/public/timeline-filter.ts");
    for (const name of ["source", "who", "find"]) {
      expect(section).toContain(`\`${name}\``);
    }
  });
});
