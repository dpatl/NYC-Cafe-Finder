// @vitest-environment node
//
// Task 280: a typed search becomes places, wishes, flags, text and chips,
// acceptance criteria 1 to 8 (9 is lint, typecheck and the suite itself).
//
// Surface assumed (spec): `web/src/lib/search/parse.ts` exports `parseSearch`,
// `withoutChip`, `homeHref` and `readHomeParams`. `wishes` holds the keys
// "quiet", "outlets", "wifi", "laptop", "seating"; `places` holds the places
// `findPlaces` names (each with a `name`); `readHomeParams` takes Next's
// awaited `searchParams`, as `parseCafeQuery` does. The module is loaded in
// `beforeAll`, so each test fails by itself when it is missing.
//
// Left open on purpose, because the spec does not decide it:
// - what one entry of `negated` looks like (only that there is one per pair,
//   and that it mentions both words), and what a chip's `key` looks like;
// - whether `places` and `wishes` repeat a repeated entry (chips do not);
// - whether punctuation next to a removed word stays (punctuation inside a
//   removed phrase goes with it: "Wi-Fi" leaves no "-" behind);
// - whether the 200 characters are UTF-16 units or code points;
// - a removal that brings two other parts together so that they mean something
//   else ("no near me wifi" without Near me is "no wifi"). The sweep keeps a
//   filler word between parts, so there every other chip must survive.
//
// Amended by task 335: the address also has a view, "list" or "map".
//
// Real data (read-only selects, 2026-12-28): `cafes.name` and
// `cafe_mentions.location_hint`, see tests/helpers/searches.ts.
//
// Writes: none (pure functions), so "same load twice" becomes "same input,
// same output" and "half-written" does not apply.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PIPELINE_NEIGHBORHOODS } from "../../../tests/helpers/places";
import { webPath } from "../../../tests/helpers/repo";
import {
  CAFE_NAMES,
  COLLIDING_NAMES,
  LOCATION_HINTS,
} from "../../../tests/helpers/searches";
import { normalizeWords } from "./places";

const PARSE_FILE = webPath("src", "lib", "search", "parse.ts");

interface Chip {
  kind: "place" | "wish" | "near" | "open" | "text";
  key: string;
  label: string;
}

interface Parsed {
  places: ReadonlyArray<{ name: string }>;
  wishes: readonly string[];
  nearMe: boolean;
  openNow: boolean;
  text: readonly string[];
  negated: readonly unknown[];
  chips: readonly Chip[];
}

interface HomeParams {
  q: string;
  page: number;
  view: "list" | "map";
}

type SearchParams = Record<string, string | string[] | undefined>;

interface ParseModule {
  parseSearch(q: string): Parsed;
  withoutChip(q: string, chip: Chip): string;
  homeHref(params: Omit<HomeParams, "view"> & Partial<HomeParams>): string;
  readHomeParams(searchParams: SearchParams): HomeParams;
}

let mod: ParseModule;

beforeAll(async () => {
  const loaded: Record<string, unknown> = existsSync(PARSE_FILE)
    ? ((await import(/* @vite-ignore */ PARSE_FILE)) as Record<string, unknown>)
    : {};
  mod = new Proxy(
    {},
    {
      get(_target, name) {
        const value = loaded[String(name)];
        if (value === undefined) {
          throw new Error(
            `Expected web/src/lib/search/parse.ts to export ${String(name)}`,
          );
        }
        return value;
      },
    },
  ) as ParseModule;
});

// ----------------------------------------------------------------- the spec

const WISHES: Readonly<
  Record<string, { label: string; phrases: readonly string[] }>
> = {
  quiet: {
    label: "Quiet",
    phrases: ["quiet", "quieter", "silent", "peaceful", "calm"],
  },
  outlets: {
    label: "Outlets",
    phrases: [
      ..."outlet outlets plug plugs power socket sockets charging".split(" "),
    ],
  },
  wifi: {
    label: "Wi-Fi",
    phrases: ["wifi", "wi fi", "internet", "wireless"],
  },
  laptop: {
    label: "Laptop friendly",
    phrases: [
      ..."laptop laptops work working study studying".split(" "),
      "laptop friendly",
      "work friendly",
      "remote work",
    ],
  },
  seating: {
    label: "Seating",
    phrases: ["seating", "seat", "seats", "spacious", "roomy"],
  },
};

/** [phrase, wish key, chip label] for the whole wish list. */
const WISH_PHRASES = Object.entries(WISHES).flatMap(
  ([key, { label, phrases }]) =>
    phrases.map((phrase): [string, string, string] => [phrase, key, label]),
);

const NEAR_PHRASES = ["near me", "nearby", "close to me", "around me"];

const FILLERS = [
  ..."a an the and or with in near at on by for to of from that has".split(" "),
  ..."have is some good great nice best lots plenty cafe cafes".split(" "),
  ..."coffee shop shops place places spot spots nyc".split(" "),
];

const NEGATIONS = ["no", "not", "without"];

// ----------------------------------------------------------------- helpers

const labels = (q: string): string[] =>
  mod.parseSearch(q).chips.map((chip) => chip.label);

const placeNames = (q: string): string[] =>
  mod.parseSearch(q).places.map((place) => place.name);

const sameChip = (a: Chip, b: Chip): boolean =>
  a.kind === b.kind && a.key === b.key;

function chipLabelled(q: string, label: string): Chip {
  const found = mod.parseSearch(q).chips.filter((chip) => chip.label === label);
  expect(found, `chips labelled ${label} in ${JSON.stringify(q)}`).toHaveLength(
    1,
  );
  return found[0] as Chip;
}

/** The search after removing the chip with this label. */
const without = (q: string, label: string): string =>
  mod.withoutChip(q, chipLabelled(q, label));

/** Removes the first chip until none is left; gives the text that remains. */
function removeAll(q: string): string {
  let rest = q;
  const limit = normalizeWords(q).length + 1;
  for (let step = 0; step <= limit; step += 1) {
    const [chip] = mod.parseSearch(rest).chips;
    if (!chip) return rest;
    rest = mod.withoutChip(rest, chip);
  }
  throw new Error(
    `Chips are never used up in ${JSON.stringify(q)}: ${JSON.stringify(rest)}`,
  );
}

function expectNothing(q: string) {
  const parsed = mod.parseSearch(q);
  expect(parsed.chips).toEqual([]);
  expect(parsed.text).toEqual([]);
  expect(parsed.places).toEqual([]);
  expect(parsed.wishes).toEqual([]);
  expect(parsed.nearMe).toBe(false);
  expect(parsed.openNow).toBe(false);
}

/** What holds for every search, whatever was typed. Gives the broken rules. */
function brokenRules(q: string): string[] {
  const broken: string[] = [];
  const check = (rule: string, holds: boolean) => {
    if (!holds) broken.push(`${rule}: ${JSON.stringify(q)}`);
  };
  const parsed = mod.parseSearch(q);
  const { chips, text } = parsed;
  const words = normalizeWords(q);

  const ids = chips.map((chip) => `${chip.kind} ${chip.key}`);
  check("chips are unique", new Set(ids).size === ids.length);
  check(
    "chip labels are unique",
    new Set(chips.map((chip) => chip.label)).size === chips.length,
  );
  const chipLabels = (kind: Chip["kind"]) =>
    chips.filter((chip) => chip.kind === kind).map((chip) => chip.label);
  const same = (a: Iterable<string>, b: Iterable<string>) =>
    JSON.stringify([...new Set(a)].sort()) ===
    JSON.stringify([...new Set(b)].sort());
  check(
    "place chips are the places",
    same(
      chipLabels("place"),
      parsed.places.map((place) => place.name),
    ),
  );
  check(
    "wish chips are the wishes",
    same(
      chipLabels("wish"),
      parsed.wishes.map((wish) => WISHES[wish]?.label ?? `unknown ${wish}`),
    ),
  );
  check(
    "near chip is nearMe",
    chipLabels("near").length === Number(parsed.nearMe),
  );
  check(
    "open chip is openNow",
    chipLabels("open").length === Number(parsed.openNow),
  );
  check(
    "text chip is the text, and last",
    text.length === 0
      ? chipLabels("text").length === 0
      : chips.at(-1)?.label === `Name: ${text.join(" ")}`,
  );

  // `text` keeps the order typed and never takes a word twice.
  let from = 0;
  const inOrder = text.every((word) => {
    const index = words.indexOf(word, from);
    from = index + 1;
    return index >= 0;
  });
  check("text is part of what was typed, in order", inOrder);
  const single = WISH_PHRASES.map(([phrase]) => phrase);
  check(
    "no filler or wish word in text",
    !text.some((word) => FILLERS.includes(word) || single.includes(word)),
  );
  const parts =
    text.length +
    parsed.places.length +
    parsed.wishes.length +
    Number(parsed.nearMe) +
    Number(parsed.openNow) +
    2 * parsed.negated.length;
  check("no word is used twice", parts <= words.length);

  for (const chip of chips) {
    const rest = mod.withoutChip(q, chip);
    check(
      `${chip.label} is gone after removal`,
      !mod.parseSearch(rest).chips.some((other) => sameChip(other, chip)),
    );
  }
  check("no chips after removing all", labels(removeAll(q)).length === 0);
  return broken;
}

// ------------------------------------------------------------- criterion 1

const EXAMPLE = "quiet cafe with outlets in Williamsburg";

describe("criterion 1: the example search", () => {
  it("gives two wishes, one place, and nothing else", () => {
    const parsed = mod.parseSearch(EXAMPLE);
    expect(parsed.wishes).toEqual(["quiet", "outlets"]);
    expect(parsed.places).toHaveLength(1);
    expect(parsed.places[0]).toMatchObject({
      name: "Williamsburg",
      borough: "Brooklyn",
    });
    expect(parsed.text).toEqual([]);
    expect(parsed.negated).toEqual([]);
    expect(parsed.nearMe).toBe(false);
    expect(parsed.openNow).toBe(false);
  });

  it("gives the chips Quiet, Outlets, Williamsburg in that order", () => {
    const { chips } = mod.parseSearch(EXAMPLE);
    expect(chips.map(({ kind, label }) => [kind, label])).toEqual([
      ["wish", "Quiet"],
      ["wish", "Outlets"],
      ["place", "Williamsburg"],
    ]);
    for (const chip of chips) expect(chip.key).toEqual(expect.any(String));
  });

  it("orders chips by first appearance across kinds, with the text last", () => {
    expect(
      labels("devocion wburg open now, seats, near me, quiet, Astoria, seat"),
    ).toEqual([
      "Williamsburg",
      "Open now",
      "Seating",
      "Near me",
      "Quiet",
      "Astoria",
      "Name: devocion",
    ]);
  });

  it("gives the same answer each time", () => {
    const first = structuredClone(mod.parseSearch(EXAMPLE));
    mod.parseSearch("no wifi near me in Astoria");
    expect(mod.parseSearch(EXAMPLE)).toEqual(first);
  });
});

// ------------------------------------------------------------- criterion 2

describe("criterion 2: every wish word, in any case", () => {
  it.each(WISH_PHRASES)("%j is the wish %s", (phrase, key, label) => {
    const title = phrase.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    const hyphened = phrase.replace(" ", "-");
    for (const q of [
      phrase,
      phrase.toUpperCase(),
      title,
      hyphened,
      `  ${phrase}! `,
      `cafe with ${phrase} in nyc`,
    ]) {
      const parsed = mod.parseSearch(q);
      expect(parsed.wishes, q).toEqual([key]);
      expect(
        parsed.chips.map((chip) => [chip.kind, chip.label]),
        q,
      ).toEqual([["wish", label]]);
      expect(parsed.text, q).toEqual([]);
      expect(parsed.negated, q).toEqual([]);
    }
  });

  it.each([
    "Wi-Fi",
    "wi fi",
    "WIFI",
    "wifi wi-fi internet",
    "W\u00ed-F\u00ed",
    "\uFF37\uFF49\uFF26\uFF49",
    "wi\u2011fi",
  ])("%j gives one Wi-Fi chip", (q) => {
    expect(labels(q)).toEqual(["Wi-Fi"]);
    expect(new Set(mod.parseSearch(q).wishes)).toEqual(new Set(["wifi"]));
  });

  it("different words for one wish give one chip, where it first appears", () => {
    expect(labels("calm outlets quiet plug silent")).toEqual([
      "Quiet",
      "Outlets",
    ]);
  });

  it.each<[string, string[]]>([
    // Prefixes, longer words and halves of a phrase are not the wish.
    ["quietly", ["quietly"]],
    ["powerful", ["powerful"]],
    ["workshop", ["workshop"]],
    ["seated", ["seated"]],
    ["friendly", ["friendly"]],
    ["remote", ["remote"]],
    ["wi", ["wi"]],
    ["fi wi", ["fi", "wi"]],
    ["qui\u200bet", ["qui", "et"]],
  ])("%j is no wish", (q, text) => {
    const parsed = mod.parseSearch(q);
    expect(parsed.wishes).toEqual([]);
    expect(parsed.text).toEqual(text);
  });

  it.each<[string, string[], string[]]>([
    // A word already used, or dropped, does not bring its neighbours together.
    ["wi quiet fi", ["Quiet"], ["wi", "fi"]],
    ["wi the fi", [], ["wi", "fi"]],
    ["laptop quiet friendly", ["Laptop friendly", "Quiet"], ["friendly"]],
    ["Park outlets Slope", ["Outlets"], ["park", "slope"]],
    ["Park no wifi Slope", [], ["park", "slope"]],
    ["Park the Slope", [], ["park", "slope"]],
    ["new quiet york", ["Quiet"], ["new", "york"]],
    ["open quiet now", ["Quiet"], ["open", "now"]],
    ["near quiet me", ["Quiet"], ["me"]],
  ])("%j does not join words that are not adjacent", (q, chips, text) => {
    expect(labels(q)).toEqual([...chips, `Name: ${text.join(" ")}`]);
    expect(mod.parseSearch(q).text).toEqual(text);
  });
});

// ------------------------------------------------------------- criterion 3

describe("criterion 3: near me and open now", () => {
  it.each(NEAR_PHRASES)("%j sets only nearMe", (phrase) => {
    for (const q of [phrase, phrase.toUpperCase(), `cafes ${phrase}?`]) {
      const parsed = mod.parseSearch(q);
      expect(parsed, q).toMatchObject({
        nearMe: true,
        openNow: false,
        wishes: [],
        places: [],
        text: [],
        negated: [],
      });
      expect(parsed.chips, q).toHaveLength(1);
      expect(parsed.chips[0], q).toMatchObject({
        kind: "near",
        label: "Near me",
      });
    }
  });

  it("open now sets only openNow", () => {
    const parsed = mod.parseSearch("Open Now");
    expect(parsed).toMatchObject({
      nearMe: false,
      openNow: true,
      wishes: [],
      places: [],
      text: [],
      negated: [],
    });
    expect(parsed.chips).toHaveLength(1);
    expect(parsed.chips[0]).toMatchObject({ kind: "open", label: "Open now" });
  });

  it("near Astoria gives only the Astoria chip", () => {
    const parsed = mod.parseSearch("near Astoria");
    expect(parsed.nearMe).toBe(false);
    expect(parsed.chips.map(({ kind, label }) => [kind, label])).toEqual([
      ["place", "Astoria"],
    ]);
  });

  it("all the ways to say near me give one chip", () => {
    expect(labels("near me nearby, close to me around me")).toEqual([
      "Near me",
    ]);
  });

  it.each<[string, string[]]>([
    ["open", ["open"]],
    ["now open", ["now", "open"]],
    ["me", ["me"]],
    ["close to Astoria", ["close"]],
    ["near the me", ["me"]],
  ])("%j sets no flag", (q, text) => {
    const parsed = mod.parseSearch(q);
    expect(parsed.nearMe).toBe(false);
    expect(parsed.openNow).toBe(false);
    expect(parsed.text).toEqual(text);
  });
});

// ------------------------------------------------------------- criterion 4

describe("criterion 4: places and the words that are left", () => {
  it("Devoci\u00f3n Williamsburg is a place and a name", () => {
    const parsed = mod.parseSearch("Devoci\u00f3n Williamsburg");
    expect(parsed.text).toEqual(["devocion"]);
    expect(parsed.places.map((place) => place.name)).toEqual(["Williamsburg"]);
    expect(parsed.chips.map(({ kind, label }) => [kind, label])).toEqual([
      ["place", "Williamsburg"],
      ["text", "Name: devocion"],
    ]);
  });

  it("Flatbush Ave is text, not a place", () => {
    const parsed = mod.parseSearch("Flatbush Ave");
    expect(parsed.text).toEqual(["flatbush", "ave"]);
    expect(parsed.places).toEqual([]);
    expect(parsed.chips.map(({ kind, label }) => [kind, label])).toEqual([
      ["text", "Name: flatbush ave"],
    ]);
  });

  it.each<[string, string[]]>([
    // One chip for a place typed twice, or by two of its names.
    ["Williamsburg williamsburg", ["Williamsburg"]],
    ["wburg or Billyburg, Williamsburg", ["Williamsburg"]],
    ["BK Brooklyn", ["Brooklyn"]],
    // Names that hold one another are different places.
    ["Williamsburg, Brooklyn", ["Williamsburg", "Brooklyn"]],
    [
      "Williamsburg or East Williamsburg",
      ["Williamsburg", "East Williamsburg"],
    ],
    // Places whose names hold filler words are read before the fillers go.
    ["the village", ["Greenwich Village"]],
    ["cafe in the Bronx", ["Bronx"]],
    ["Sutton Place", ["Sutton Place"]],
    ["coffee on St Marks Place", ["East Village"]],
    // "new york" is a filler only as a pair.
    ["new york", []],
    ["New York City", ["Name: city"]],
    ["new york new dorp", ["New Dorp"]],
    ["york new", ["Name: york new"]],
  ])("%j gives the chips %j", (q, expected) => {
    expect(labels(q)).toEqual(expected);
  });

  it("the same name as a street and as a place is both", () => {
    const parsed = mod.parseSearch("Flatbush Ave, Flatbush");
    expect(parsed.places.map((place) => place.name)).toEqual(["Flatbush"]);
    expect(parsed.text).toEqual(["flatbush", "ave"]);
  });

  it.each(COLLIDING_NAMES.map((name) => [name.search, name] as const))(
    "real cafe name %j",
    (search, { labels: expected, text }) => {
      expect(mod.parseSearch(search).text).toEqual(text);
      expect(labels(search)).toEqual(expected);
    },
  );

  it.each(FILLERS)("the filler %j is dropped", (filler) => {
    expect(mod.parseSearch(filler).chips).toEqual([]);
    expect(mod.parseSearch(`${filler} maman ${filler}`).text).toEqual([
      "maman",
    ]);
  });
});

// ------------------------------------------------------------- criterion 5

describe("criterion 5: a negated wish is no wish", () => {
  it.each([
    ["no laptops", "no", "laptop"],
    ["not quiet", "not", "quiet"],
    ["without wifi", "without", "wifi"],
    ["WITHOUT Wifi", "without", "wifi"],
  ])("%j", (q, negation, wish) => {
    const parsed = mod.parseSearch(q);
    expect(parsed.wishes).toEqual([]);
    expect(parsed.chips).toEqual([]);
    expect(parsed.text).toEqual([]);
    expect(parsed.negated).toHaveLength(1);
    const pair = JSON.stringify(parsed.negated).toLowerCase();
    expect(pair).toContain(negation);
    expect(pair).toContain(wish);
  });

  it("sweep: every negation with every wish phrase uses up the whole phrase", () => {
    const wrong: string[] = [];
    for (const negation of NEGATIONS) {
      for (const [phrase] of WISH_PHRASES) {
        const q = `${negation} ${phrase}`;
        const { wishes, chips, text, negated } = mod.parseSearch(q);
        if (wishes.length + chips.length + text.length || negated.length !== 1)
          wrong.push(q);
      }
    }
    expect(wrong).toEqual([]);
  });

  it.each<[string, string[], number]>([
    // Only the word directly after is negated.
    ["no wifi outlets", ["Outlets"], 1],
    ["no wifi, no outlets", [], 2],
    ["outlets no wifi", ["Outlets"], 1],
    ["not the quiet", ["Quiet", "Name: not"], 0],
    ["not good wifi", ["Wi-Fi", "Name: not"], 0],
    ["quiet no", ["Quiet", "Name: no"], 0],
    ["no no wifi", ["Name: no"], 1],
    // Only a wish can be negated.
    ["not Astoria", ["Astoria", "Name: not"], 0],
    ["not near me", ["Near me", "Name: not"], 0],
    ["not open now", ["Open now", "Name: not"], 0],
    ["no", ["Name: no"], 0],
    ["without", ["Name: without"], 0],
    // Words that only start with a negation.
    ["nothing quiet", ["Quiet", "Name: nothing"], 0],
    // Wanted and not wanted: each mention is read by itself.
    ["quiet not quiet", ["Quiet"], 1],
    ["not quiet, quiet", ["Quiet"], 1],
  ])("%j gives the chips %j and %i negated", (q, expected, negated) => {
    expect(labels(q)).toEqual(expected);
    expect(mod.parseSearch(q).negated).toHaveLength(negated);
  });
});

// ------------------------------------------------------------- criterion 6

const ODD_INPUTS: readonly string[] = [
  "\u5496\u5561 \u7d10\u7d04",
  "\ucee4\ud53c",
  "\u0642\u0647\u0648\u0629",
  "\u200b",
  "\u200d\ufeff\u2060",
  "quiet\u200bwifi",
  "\ud800",
  "\udc00 quiet",
  "quiet \ud83d wifi",
  "constructor",
  "__proto__",
  "no constructor",
  "toString valueOf hasOwnProperty",
  "\u0000\u0001",
  "\u0301\u0301\u0301",
  `e${"\u0301".repeat(500)}`,
  "\ufdfa".repeat(200),
  "\u00bd wifi \u2122",
  "(((((((([[[[{{{{\\\\\\\\****++++????",
  "$& $1 .* \\b",
  "<script>alert(1)</script>",
  "%E0%A4%A quiet",
  "no ".repeat(300),
  "near me ".repeat(100),
  "\u{1F600}".repeat(300),
  `${"x".repeat(199)}\u{1F600}`,
];

describe("criterion 6: empty, filler only and odd input", () => {
  it.each([
    "",
    "   ",
    "\t\n\u00a0",
    "cafe",
    "best coffee shops in NYC",
    "\u2615\uFE0F \u{1F600}\u{1F469}\u200D\u{1F4BB}",
    "!?.,-()/&'\"",
  ])("%j gives nothing", (q) => {
    expectNothing(q);
    expect(mod.parseSearch(q).negated).toEqual([]);
  });

  it("reads exactly the first 200 characters", () => {
    // "quiet" ends on character 200.
    const fits = `${"x".repeat(194)} quiet wifi`;
    expect(fits.indexOf(" wifi")).toBe(200);
    expect(mod.parseSearch(fits).wishes).toEqual(["quiet"]);
    // One further: the last letter is cut off.
    const cut = `${"x".repeat(195)} quiet wifi`;
    expect(mod.parseSearch(cut).wishes).toEqual([]);
    expect(mod.parseSearch(cut).text).toEqual(["x".repeat(195), "quie"]);
    // Starts after the limit.
    expect(labels(`${"and ".repeat(50)}quiet Astoria no wifi`)).toEqual([]);
    expect(mod.parseSearch("x".repeat(100_000)).text).toEqual([
      "x".repeat(200),
    ]);
  });

  it("a word that is also a property of every object is plain text", () => {
    const parsed = mod.parseSearch("constructor");
    expect(parsed.text).toEqual(["constructor"]);
    expect(parsed.wishes).toEqual([]);
    expect(mod.parseSearch("no constructor").negated).toEqual([]);
    expect(mod.parseSearch("__proto__").text).toEqual(["proto"]);
  });

  it.each(ODD_INPUTS.map((q, i) => [i, q] as const))(
    "odd input %i does not throw and keeps every rule",
    (_index, q) => {
      expect(brokenRules(q)).toEqual([]);
    },
  );
});

// ------------------------------------------------------------- criterion 7

const SAMPLES: ReadonlyArray<[string, string[]]> = [
  [EXAMPLE, ["Quiet", "Outlets", "Williamsburg"]],
  [
    "Devoci\u00f3n, Williamsburg (quiet)",
    ["Williamsburg", "Quiet", "Name: devocion"],
  ],
  ["Wi-Fi/outlets near me", ["Wi-Fi", "Outlets", "Near me"]],
  [
    "HELL'S KITCHEN open now, laptop-friendly",
    ["Hell's Kitchen", "Open now", "Laptop friendly"],
  ],
  [
    "quiet and calm in wburg or Williamsburg, peaceful, wifi",
    ["Quiet", "Williamsburg", "Wi-Fi"],
  ],
  [
    "Williamsburg, Brooklyn spacious place",
    ["Williamsburg", "Brooklyn", "Seating"],
  ],
  ["no laptops, quiet, Bed-Stuy", ["Quiet", "Bedford-Stuyvesant"]],
  ["not quiet but wifi and seats", ["Wi-Fi", "Seating", "Name: but"]],
  ["Flatbush Ave with wifi", ["Wi-Fi", "Name: flatbush ave"]],
  [
    "Joe\u2019s caf\u00e9 in the Village with plugs",
    ["Greenwich Village", "Outlets", "Name: joes"],
  ],
  [
    "remote work in St. George or Astoria nearby",
    ["Laptop friendly", "St. George", "Astoria", "Near me"],
  ],
  [
    "caf\u00e9 grumpy chelsea power cobra",
    ["Chelsea", "Outlets", "Name: grumpy cobra"],
  ],
];

describe("criterion 7: removing a chip", () => {
  it("removes Outlets from the example and keeps the rest as typed", () => {
    const rest = without(EXAMPLE, "Outlets");
    expect(rest).toBe("quiet cafe with in Williamsburg");
    expect(labels(rest)).toEqual(["Quiet", "Williamsburg"]);
  });

  it.each(SAMPLES)("each chip of %j", (q, expected) => {
    expect(labels(q)).toEqual(expected);
    for (const label of expected) {
      expect(labels(without(q, label)), `without ${label}`).toEqual(
        expected.filter((other) => other !== label),
      );
    }
    // One by one, from either end.
    expect(labels(removeAll(q))).toEqual([]);
    const backwards = [...expected]
      .reverse()
      .reduce((rest, label) => without(rest, label), q);
    expect(labels(backwards)).toEqual([]);
  });

  it.each<[string, string, string]>([
    // Case and accents of the other words stay; spaces collapse.
    ["Quiet   DEVOCI\u00d3N    Astoria", "Quiet", "DEVOCI\u00d3N Astoria"],
    ["Quiet DEVOCI\u00d3N Astoria", "Name: devocion", "Quiet Astoria"],
    // Every occurrence, under any of its words.
    ["quiet Astoria peaceful and calm", "Quiet", "Astoria and"],
    ["wburg wifi Billyburg", "Williamsburg", "wifi"],
    // Every word of a phrase.
    ["laptop friendly Astoria", "Laptop friendly", "Astoria"],
    ["Wi-Fi Astoria", "Wi-Fi", "Astoria"],
    ["Astoria close to me", "Near me", "Astoria"],
    ["Hell\u2019s Kitchen wifi", "Hell's Kitchen", "wifi"],
  ])("%j without %j is %j", (q, label, expected) => {
    expect(without(q, label).trim()).toBe(expected);
  });

  it.each<[string, string]>([
    // Taking out the middle leaves another one behind: repeat until gone.
    ["wi wifi fi", "Wi-Fi"],
    ["near near me me", "Near me"],
    ["open open now now", "Open now"],
    ["Park Park Slope Slope", "Park Slope"],
  ])("%j without %j leaves none behind", (q, label) => {
    const chip = chipLabelled(q, label);
    const rest = mod.parseSearch(mod.withoutChip(q, chip)).chips;
    expect(rest.some((other) => sameChip(other, chip))).toBe(false);
  });

  it("a word that comes into the first 200 characters does not bring the chip back", () => {
    const q = `quiet ${"and ".repeat(49)}quiet wifi`;
    expect(labels(q)).toEqual(["Quiet"]);
    expect(labels(without(q, "Quiet"))).not.toContain("Quiet");
    expect(labels(removeAll(q))).toEqual([]);
  });

  it("keeps a negated pair, and a street with the place's name", () => {
    const negated = without("not quiet, quiet, outlets", "Quiet");
    expect(labels(negated)).toEqual(["Outlets"]);
    expect(mod.parseSearch(negated).negated).toHaveLength(1);

    const street = without("Flatbush Ave, Flatbush", "Flatbush");
    expect(labels(street)).toEqual(["Name: flatbush ave"]);
    expect(placeNames(street)).toEqual([]);
  });

  it("a chip that is not in the search takes nothing away", () => {
    const outlets = chipLabelled("outlets", "Outlets");
    expect(labels(mod.withoutChip("quiet Astoria", outlets))).toEqual([
      "Quiet",
      "Astoria",
    ]);
    expect(mod.withoutChip("", outlets)).toBe("");
  });
});

describe("sweep: real names and places", () => {
  it("every rule holds for real cafe names, alone and inside a search", () => {
    const names = [...CAFE_NAMES, ...COLLIDING_NAMES.map((n) => n.search)];
    const broken = names.flatMap((name) =>
      [
        name,
        `quiet ${name}`,
        `${name} wburg no wifi`,
        `${name}, ${name}`,
        `no ${name} near me`,
      ].flatMap(brokenRules),
    );
    expect(broken).toEqual([]);
  });

  it("the way sources write a place never costs a wish, nor is it lost", () => {
    const wrong: string[] = [];
    for (const hint of LOCATION_HINTS) {
      const q = `quiet cafe in ${hint} with outlets`;
      const { wishes, places, text } = mod.parseSearch(q);
      if (wishes.join() !== "quiet,outlets") wrong.push(`wishes: ${q}`);
      if (places.length + text.length === 0) wrong.push(`lost: ${q}`);
      wrong.push(...brokenRules(q));
    }
    expect(wrong).toEqual([]);
    expect(labels("quiet cafe in Coney Island Ave with outlets")).toEqual([
      "Quiet",
      "Outlets",
      "Name: coney island ave",
    ]);
    expect(labels("North Williamsburg")).toEqual([
      "Williamsburg",
      "Name: north",
    ]);
  });
});

describe("sweep: generated searches", () => {
  /** A small seeded generator (mulberry32), so a failure can be repeated. */
  function seeded(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
  }

  type Part = { typed: string; label?: string; word?: string; negated?: true };

  const PARTS: ReadonlyArray<readonly Part[]> = [
    WISH_PHRASES.map(([typed, , label]) => ({ typed, label })),
    PIPELINE_NEIGHBORHOODS.flatMap(({ name, aliases }) =>
      [name, ...aliases].map((typed) => ({ typed, label: name })),
    ),
    [
      ...NEAR_PHRASES.map((typed) => ({ typed, label: "Near me" })),
      { typed: "open now", label: "Open now" },
    ],
    NEGATIONS.flatMap((negation) =>
      WISH_PHRASES.map(([phrase]) => ({
        typed: `${negation} ${phrase}`,
        negated: true as const,
      })),
    ),
    [
      ["Devoci\u00f3n", "devocion"],
      ["GRUMPY", "grumpy"],
      ["Joe\u2019s", "joes"],
      ["maman", "maman"],
      ["n25", "n25"],
      ["matcha", "matcha"],
    ].map(([typed, word]) => ({ typed: typed as string, word })),
  ];

  // Always a filler between two parts, so that parts cannot combine.
  const JOINERS = [" and ", ", with ", " for ", " or ", "  nice  ", " / of "];

  it("1,000 searches give exactly their parts, and each chip removes only itself", () => {
    const random = seeded(280);
    const pick = <T>(from: readonly T[]): T =>
      from[Math.floor(random() * from.length)] as T;
    const wrong: string[] = [];
    let swept = 0;
    while (swept < 1000) {
      const parts = Array.from({ length: 1 + Math.floor(random() * 6) }, () =>
        pick(pick(PARTS)),
      );
      const typed = parts
        .map((part) => part.typed)
        .reduce((left, right) => left + pick(JOINERS) + right);
      const q = random() < 0.25 ? typed.toUpperCase() : typed;
      if (q.length > 200) continue;
      swept += 1;

      const words = parts.flatMap((part) => part.word ?? []);
      const expected = [
        ...new Set(parts.flatMap((part) => part.label ?? [])),
        ...(words.length > 0 ? [`Name: ${words.join(" ")}`] : []),
      ];
      const parsed = mod.parseSearch(q);
      const got = parsed.chips.map((chip) => chip.label);
      if (got.join("|") !== expected.join("|"))
        wrong.push(`${JSON.stringify(q)} gives ${got.join("|")}`);
      if (parsed.text.join(" ") !== words.join(" "))
        wrong.push(`${JSON.stringify(q)} text ${parsed.text.join(" ")}`);
      if (parsed.negated.length !== parts.filter((p) => p.negated).length)
        wrong.push(`${JSON.stringify(q)} negated`);
      for (const chip of parsed.chips) {
        const rest = labels(mod.withoutChip(q, chip));
        const others = got.filter((label) => label !== chip.label);
        if (rest.join("|") !== others.join("|"))
          wrong.push(
            `${JSON.stringify(q)} without ${chip.label} gives ${rest.join("|")}`,
          );
      }
      wrong.push(...brokenRules(q));
    }
    expect(wrong.slice(0, 20)).toEqual([]);
  });
});

// ------------------------------------------------------------- criterion 8

describe("criterion 8: the home page's address", () => {
  /** An href's query the way Next hands `searchParams` to a page. */
  function paramsOf(href: string): SearchParams {
    const url = new URL(href, "http://localhost");
    expect(url.pathname).toBe("/");
    expect(url.hash).toBe("");
    const out: SearchParams = {};
    for (const key of new Set(url.searchParams.keys())) {
      const values = url.searchParams.getAll(key);
      out[key] = values.length > 1 ? values : values[0];
    }
    return out;
  }

  it.each([
    "quiet & calm",
    "a&page=9",
    "#1 cafe",
    "c++",
    "100% arabica %20 %",
    `Joe's "best" \u2019`,
    "Devoci\u00f3n",
    "cafe\u0301",
    "\u5496\u5561 \u2615",
    "a=b?c/d\\e;f",
    "<b>",
  ])("%j comes back with its page", (q) => {
    for (const page of [1, 2, 37]) {
      for (const view of ["list", "map"] as const) {
        const href = mod.homeHref({ q, page, view });
        expect(mod.readHomeParams(paramsOf(href))).toEqual({ q, page, view });
      }
    }
  });

  it("leaves out an empty q and page 1", () => {
    expect(mod.homeHref({ q: "", page: 1 })).toBe("/");
    expect(paramsOf(mod.homeHref({ q: "quiet", page: 1 }))).toEqual({
      q: "quiet",
    });
    expect(paramsOf(mod.homeHref({ q: "", page: 3 }))).toEqual({ page: "3" });
    for (const page of [0, -1]) {
      expect(mod.homeHref({ q: "", page })).toBe("/");
    }
  });

  it("does not throw on half an emoji", () => {
    expect(() => mod.homeHref({ q: "quiet \ud83d", page: 2 })).not.toThrow();
  });

  it.each(["0", "-1", "abc", "1e3", "", " ", "2.5", "2abc", "0x10", "NaN"])(
    "page %j reads as 1",
    (page) => {
      expect(mod.readHomeParams({ q: "quiet", page })).toEqual({
        q: "quiet",
        page: 1,
        view: "list",
      });
    },
  );

  it("a page with hundreds of digits is still a whole number", () => {
    const { page } = mod.readHomeParams({ page: "9".repeat(400) });
    expect(Number.isInteger(page) && page >= 1).toBe(true);
  });

  it("no parameters give no search on page 1", () => {
    const nothing = { q: "", page: 1, view: "list" };
    expect(mod.readHomeParams({})).toEqual(nothing);
    expect(mod.readHomeParams({ q: undefined, page: undefined })).toEqual(
      nothing,
    );
    expect(mod.readHomeParams({ q: [], page: [] })).toEqual(nothing);
    expect(mod.readHomeParams({ q: "   " })).toEqual(nothing);
  });

  it("a repeated parameter keeps the first, and q is trimmed", () => {
    expect(
      mod.readHomeParams({ q: ["  quiet ", "wifi"], page: ["2", "3"] }),
    ).toEqual({ q: "quiet", page: 2, view: "list" });
    expect(mod.readHomeParams({ q: ["", "wifi"] }).q).toBe("");
  });
});

describe("task 335, criterion 1: the view in the address", () => {
  const viewOf = (view: string | string[] | undefined) =>
    mod.readHomeParams({ q: "quiet", page: "2", view }).view;

  it("view=map is the map, and changes neither q nor page", () => {
    expect(mod.readHomeParams({ q: "quiet", page: "2", view: "map" })).toEqual({
      q: "quiet",
      page: 2,
      view: "map",
    });
  });

  it.each([
    [["map", "list"], "map"],
    [["map", "map"], "map"],
    [["list", "map"], "list"],
    [["", "map"], "list"],
    [["maps", "map"], "list"],
    [[], "list"],
  ])("%j: the first value counts", (view, expected) => {
    expect(viewOf(view)).toBe(expected);
  });

  it.each([
    undefined,
    "",
    " ",
    "list",
    "MAP",
    "Map",
    "maps",
    "ma",
    "map,list",
    "map&x=1",
    "m\u0430p",
    "map\u200b",
    "\u{1f5fa}",
    "1",
    "true",
    "null",
    "constructor",
    "__proto__",
  ])("%j is the list", (view) => {
    expect(viewOf(view)).toBe("list");
  });

  const SEARCHES = [
    "",
    "quiet & calm",
    "view=map",
    "a&view=map",
    "caf\u00e9 #1",
  ];

  it("only the map view is written, once, beside the same q and page", () => {
    for (const q of SEARCHES) {
      for (const page of [1, 2, 37]) {
        const params = (href: string) => [
          ...new URL(href, "http://localhost").searchParams,
        ];
        const plain = mod.homeHref({ q, page });
        const list = mod.homeHref({ q, page, view: "list" });
        const map = mod.homeHref({ q, page, view: "map" });
        expect(list).toBe(plain);
        expect(params(map).sort()).toEqual(
          [...params(plain), ["view", "map"]].sort(),
        );
      }
    }
    expect(mod.homeHref({ q: "", page: 1, view: "map" })).toBe("/?view=map");
  });

  it("the list keeps the addresses of before", () => {
    const view = "list";
    expect(mod.homeHref({ q: "", page: 1, view })).toBe("/");
    expect(mod.homeHref({ q: "quiet wifi", page: 1, view })).toBe(
      "/?q=quiet+wifi",
    );
    expect(mod.homeHref({ q: "wifi", page: 2, view })).toBe("/?q=wifi&page=2");
  });

  it("a view that is not one is left out of the address", () => {
    const view = "grid" as unknown as "list";
    expect(mod.homeHref({ q: "wifi", page: 1, view })).toBe("/?q=wifi");
  });
});
