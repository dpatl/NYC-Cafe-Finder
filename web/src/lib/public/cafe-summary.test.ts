// @vitest-environment node
//
// Task 362: the one-line cafe summary, acceptance criteria 1 to 10. No network.
//
// Surface pinned here, because tasks 363, 364, 380 and 381 build on it.
// `web/src/lib/public/cafe-summary.ts` exports:
// - `cafeFacts(cafe, confirmedMentions)`: an array with one entry per known
//   subject: `{ subject, values, label, tone, varies, mentionIds, documentIds }`.
//   `subject` is the attribute name, except that laptop_friendly and
//   laptop_policy are one subject, "laptop" (one wish in `RULES`). `values` is
//   flat, distinct and as stored. `mentionIds` and `documentIds` are distinct
//   and cover both sides of a disagreement. For wifi, outlets, noise, seating
//   and laptop, `tone` and `varies` are those of `verdictsFor`, and `label` is
//   the one the cafe page shows.
// - `summaryLine(cafe, facts)`: a string or null.
//
// It is imported by path so the type-check passes before the file exists.
// `server-only` is deliberately NOT mocked: the real package throws here, so
// these tests also fail if the module pulls in the server-only data file.
//
// Wording is the implementer's. These tests look for subject words and for
// negations, not for sentences. Left open by the spec, so not decided here:
// whether "crowding" busy and packed (or two best times) disagree, what a cafe
// known only as both bright and dim gets, and whether items to order count as
// "food" in the order of preference.
//
// Writes: none, the module is pure. "Same load twice" becomes: two calls on a
// deep-frozen input give equal results.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { readWeb, repoRoot, webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  searchCafe,
  searchMention,
  type SearchCafe,
  type SearchMention,
} from "../../../tests/helpers/search-cafes";
import {
  BOOLS,
  ENUM_LISTS,
  ENUMS,
  FREE,
  liveShapes,
  LONG_ITEM,
  LONG_WORD,
  NOT_DESCRIPTIVE,
  NOUNS,
  SINGLES,
  type Value,
  type Values,
} from "../../../tests/helpers/summary-sample";
import type { Wish } from "../search/parse";
import { verdictsFor } from "../search/search";
import { publicCafePage } from "./cafe-page";

const MODULE = "src/lib/public/cafe-summary.ts";
const MAX = 70;

interface Fact {
  subject: string;
  values: Array<string | number | boolean>;
  label: string;
  tone: "yes" | "partly" | "no" | "neutral";
  varies: boolean;
  mentionIds: number[];
  documentIds: number[];
}

interface Summary {
  cafeFacts: (cafe: SearchCafe, confirmed: readonly SearchMention[]) => Fact[];
  summaryLine: (cafe: SearchCafe, facts: readonly Fact[]) => string | null;
}

let cafeFacts: Summary["cafeFacts"];
let summaryLine: Summary["summaryLine"];

beforeAll(async () => {
  const file = webPath(MODULE);
  const loaded: Partial<Summary> = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as Partial<Summary>)
    : {};
  const missing = (name: string) => () => {
    throw new Error(`Expected web/${MODULE} to export ${name}`);
  };
  cafeFacts = loaded.cafeFacts ?? missing("cafeFacts");
  summaryLine = loaded.summaryLine ?? missing("summaryLine");
});

/** Confirmed mentions 1, 2, ... of cafe 1, each in its own document. */
const confirmed = (...mentions: Values[]): SearchMention[] =>
  mentions.map((values, i) => ({
    ...searchMention(1, values),
    id: i + 1,
    document_id: 101 + i,
  }));

const lineOf = (cafe: SearchCafe, mentions: readonly SearchMention[]) =>
  summaryLine(cafe, cafeFacts(cafe, mentions));

/** The line of a coffee shop with these confirmed mentions. */
const lineWith = (...mentions: Values[]) =>
  lineOf(searchCafe(), confirmed(...mentions));

function factFor(subject: string, ...mentions: Values[]): Fact | undefined {
  const found = cafeFacts(searchCafe(), confirmed(...mentions)).filter(
    (fact) => fact.subject === subject,
  );
  expect(found.length).toBeLessThanOrEqual(1);
  return found[0];
}

// --- An independent reading of the vocabulary ---

const subjectOf = (attribute: string) =>
  attribute.startsWith("laptop_") ? "laptop" : attribute;

/** The parts of a stored value that the vocabulary lists. */
function listed(attribute: string, value: Value): Fact["values"] {
  const texts = (max: number, parts: readonly unknown[]) =>
    parts.filter(
      (part): part is string =>
        typeof part === "string" && part.trim() !== "" && part.length <= max,
    );
  const own = <T>(table: Readonly<Record<string, T>>) =>
    Object.hasOwn(table, attribute) ? table[attribute] : undefined;
  const single = own(ENUMS);
  if (single) return single.filter((one) => one === value);
  const many = own(ENUM_LISTS);
  if (many) {
    return Array.isArray(value)
      ? many.filter((one) => value.includes(one))
      : [];
  }
  if ((BOOLS as readonly string[]).includes(attribute)) {
    return typeof value === "boolean" ? [value] : [];
  }
  if (attribute === "time_limit_minutes") {
    return typeof value === "number" && value >= 15 && value <= 480
      ? [value]
      : [];
  }
  if (attribute === "best_times") return texts(80, [value]);
  if (attribute === "what_to_order") {
    return Array.isArray(value) ? texts(60, value) : [];
  }
  return [];
}

/** Per subject: the values and the mentions that hold one. */
function expectedFacts(mentions: readonly SearchMention[]) {
  const found = new Map<
    string,
    { values: Set<unknown>; ids: Set<number>; documents: Set<number> }
  >();
  for (const mention of mentions) {
    for (const [attribute, { value }] of Object.entries(mention.attributes)) {
      const parts = listed(attribute, value);
      if (parts.length === 0) continue;
      const subject = subjectOf(attribute);
      const entry = found.get(subject) ?? {
        values: new Set(),
        ids: new Set(),
        documents: new Set(),
      };
      for (const part of parts) entry.values.add(part);
      entry.ids.add(mention.id);
      entry.documents.add(mention.document_id);
      found.set(subject, entry);
    }
  }
  return found;
}

const sorted = (values: Iterable<unknown>) => [...values].map(String).sort();

function expectFacts(cafe: SearchCafe, mentions: readonly SearchMention[]) {
  const facts = cafeFacts(cafe, mentions);
  const expected = expectedFacts(mentions);
  expect(sorted(facts.map((fact) => fact.subject))).toEqual(
    sorted(expected.keys()),
  );
  for (const fact of facts) {
    const { values, ids, documents } = expected.get(fact.subject)!;
    expect(sorted(fact.values), fact.subject).toEqual(sorted(values));
    expect(sorted(fact.mentionIds), fact.subject).toEqual(sorted(ids));
    expect(sorted(fact.documentIds), fact.subject).toEqual(sorted(documents));
    expect(fact.mentionIds.length).toBeGreaterThan(0);
    expect(fact.label.trim()).not.toBe("");
    expect(fact.label).not.toMatch(/_|undefined|null/);
    expect(["yes", "partly", "no", "neutral"]).toContain(fact.tone);
  }
}

// --- What a line says ---

/** Words that state something, and the subjects that may be behind them. */
const CLAIMS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/laptop|\bwork/, ["laptop", "time_limit_minutes"]],
  [/wi-?fi/, ["wifi", "wifi_password_required"]],
  [/outlet|\bplugs?\b/, ["outlets"]],
  [/quiet|\bloud|nois/, ["noise"]],
  [/\bseat/, ["seating", "seating_types"]],
  [/couch|communal|booth|outdoor|small tables?/, ["seating_types"]],
  [/crowd|\bbusy|packed|\bempty/, ["crowding"]],
  [/\blate\b|close[sd]? early/, ["open_late"]],
  [/\$|price|cheap|expensive|affordable/, ["price"]],
  [/pastr|\bmenu|\bfood\b/, ["food", "what_to_order"]],
  [/bathroom|restroom|toilet/, ["bathroom"]],
  [/minute|\bhours?\b/, ["time_limit_minutes", "open_late"]],
  [/\btry\b/, ["what_to_order"]],
];
const VIBE_WORDS: Readonly<Record<string, RegExp>> = {
  cozy: /cozy|cosy/,
  minimal: /minimal/,
  bright: /bright/,
  dim: /\bdim/,
  aesthetic: /aesthetic/,
  study: /\bstud(y|ies|ying)\b/,
  social: /social/,
  plants: /plant/,
  music: /music/,
  historic: /histor/,
};

const nounOf = (category: string | null) =>
  NOUNS.find(([key]) => key === category)?.[1] ?? "Cafe";

/** The line in lower case, without the noun and without stored free text. */
function wordsOf(line: string, cafe: SearchCafe, facts: readonly Fact[]) {
  let text = line.toLowerCase();
  for (const { subject, values } of facts) {
    if (subject !== "what_to_order" && subject !== "best_times") continue;
    for (const value of values) {
      text = text.replaceAll(String(value).trim().toLowerCase(), "");
    }
  }
  return text.replace(nounOf(cafe.category).toLowerCase(), "");
}

/**
 * Each side of the comparison is a fact subject. A positive wording of a
 * negative value is a match of `never`.
 */
const NEGATIVES: ReadonlyArray<{
  subject: string;
  value: string | boolean;
  topic: RegExp;
  says: RegExp;
  never?: RegExp;
}> = [
  ...["no", "no_laptops"].map((value) => ({
    subject: "laptop",
    value,
    topic: /laptop|\bwork/,
    says: /\b(no|not for|without|or|nor) laptops?|laptops? (are )?not |laptop-free/,
    never: /(good|great) for (laptops|work)|laptop[- ]friendly/,
  })),
  {
    subject: "wifi",
    value: "none",
    topic: /wi-?fi/,
    says: /\b(no|without|or|nor) wi-?fi/,
    never: /good wi-?fi/,
  },
  {
    subject: "outlets",
    value: "none",
    topic: /outlet/,
    says: /\b(no|without|or|nor) (power )?outlets?/,
  },
  {
    subject: "noise",
    value: "loud",
    topic: /quiet|loud|nois/,
    says: /loud|noisy|not quiet/,
    never: /(?<!not )\bquiet/,
  },
  {
    subject: "seating",
    value: "very_limited",
    topic: /\bseat/,
    says: /few|limited|little|hardly|scarce/,
    never: /plenty|ample|\blots|roomy|spacious/,
  },
  {
    subject: "food",
    value: "none",
    topic: /\bfood|menu|pastr/,
    says: /\b(no|without|or|nor) food/,
  },
  {
    subject: "bathroom",
    value: "no",
    topic: /bathroom|restroom|toilet/,
    says: /\b(no|without|or|nor) (customer |public )?(bathroom|restroom|toilet)/,
  },
  {
    subject: "open_late",
    value: false,
    topic: /\blate\b/,
    says: /\b(not|never|isn't|doesn't)\b.* late/,
  },
];

/** Criteria 3, 4, 5 and 6 on one line, whatever its wording. */
function expectGoodLine(
  line: string,
  cafe: SearchCafe,
  facts: readonly Fact[],
): void {
  const about = `${line} <- ${JSON.stringify(facts.map((f) => [f.subject, f.values]))}`;
  // Criterion 3.
  expect([...line].length, about).toBeLessThanOrEqual(MAX);
  expect(line, about).not.toMatch(/_|undefined|null|\s\s|[\t\r\n]|…|\.\.\./);
  expect(line, about).toBe(line.trim());
  expect(line, about).toMatch(/^\p{Lu}/u);
  expect(line, about).not.toMatch(/[,;:]$|,\s*,|\b(and|or|with|the|for|on)$/);
  expect(line.toLowerCase(), about).toContain(
    nounOf(cafe.category).toLowerCase(),
  );

  // Criterion 4: every fact worded is in the facts.
  const text = wordsOf(line, cafe, facts);
  const known = new Set(facts.map((fact) => fact.subject));
  const claims = CLAIMS.filter(([words]) => words.test(text));
  for (const [words, subjects] of claims) {
    expect(
      subjects.some((subject) => known.has(subject)),
      `${String(words)} in ${about}`,
    ).toBe(true);
  }
  const vibes = facts.find(({ subject }) => subject === "vibe")?.values ?? [];
  const told = Object.entries(VIBE_WORDS).filter(([, words]) =>
    words.test(text),
  );
  for (const [vibe] of told) expect(vibes, about).toContain(vibe);
  // Bright with dim leaves both out.
  if (vibes.includes("bright") && vibes.includes("dim")) {
    expect(text, about).not.toMatch(/bright|\bdim/);
  }
  // No praise that is not stored.
  expect(text, about).not.toMatch(
    /\bbest\b|known for|famous|popular|loved|favou?rite|amazing|perfect|must[- ]try/,
  );

  for (const { subject, values, varies } of facts) {
    const [words] =
      CLAIMS.find(([, subjects]) => subjects[0] === subject) ?? [];
    // Criterion 5: a disputed subject is only ever "reports vary on ...".
    if (varies && words) {
      // The password and the time limit are facts of their own.
      const alsoBehind =
        (subject === "wifi" && known.has("wifi_password_required")) ||
        (subject === "laptop" && known.has("time_limit_minutes"));
      const undisputed = text.replace(/reports vary on .*/, "");
      if (!alsoBehind) {
        expect(undisputed, about).not.toMatch(words);
      }
    }
    // Criterion 6: a negative is never worded as a positive.
    if (!varies) {
      for (const negative of NEGATIVES) {
        if (negative.subject !== subject) continue;
        if (!values.includes(negative.value)) continue;
        if (negative.never) expect(text, about).not.toMatch(negative.never);
        // Seat and pastry words may come from another subject's fact.
        const shared =
          (subject === "seating" && known.has("seating_types")) ||
          (subject === "food" && known.has("what_to_order")) ||
          (subject === "laptop" && known.has("time_limit_minutes")) ||
          (subject === "wifi" && known.has("wifi_password_required"));
        if (!shared && negative.topic.test(text)) {
          expect(text, about).toMatch(negative.says);
        }
      }
    }
  }
}

function checkCafe(
  cafe: SearchCafe,
  mentions: readonly SearchMention[],
): string | null {
  const facts = cafeFacts(cafe, mentions);
  const line = summaryLine(cafe, facts);
  if (line !== null) expectGoodLine(line, cafe, facts);
  return line;
}

const show = (values: Values) => JSON.stringify(values);

/** Eligible fixture cafes with their confirmed mentions, read independently. */
function fixtureCafes() {
  const data = loadFixture();
  return data.cafes
    .filter((cafe) => cafe.match_exclude === null)
    .map((cafe) => ({
      cafe,
      mentions: data.mentions.filter(
        (mention) => mention.cafe_id === cafe.id && !mention.needs_review,
      ) as SearchMention[],
    }));
}

const sampleCafes = () =>
  liveShapes().map(({ category, mentions }) => ({
    cafe: searchCafe({ category }),
    mentions: confirmed(...mentions),
  }));

const isDescriptive = (key: string) =>
  !(NOT_DESCRIPTIVE as readonly string[]).includes(key);

describe("the vocabulary of these tests", () => {
  it("is v2 of pipeline/extract/vocab.py", () => {
    const source = readFileSync(
      path.join(repoRoot, "pipeline", "extract", "vocab.py"),
      "utf8",
    );
    expect(source).toContain('VOCAB_VERSION = "v2"');
    const specs = source.slice(
      source.indexOf("_V1_SPECS"),
      source.indexOf("_V1: Mapping"),
    );
    const names = [
      ...specs.matchAll(/(?:_enum|AttributeSpec)\(\s*"([a-z_]+)"/g),
    ].map((match) => match[1]);
    expect(names.sort()).toEqual(
      [
        ...Object.keys(ENUMS),
        ...Object.keys(ENUM_LISTS),
        ...BOOLS,
        ...FREE,
        ...NOT_DESCRIPTIVE,
      ].sort(),
    );
    for (const values of [
      ...Object.values(ENUMS),
      ...Object.values(ENUM_LISTS),
    ]) {
      for (const value of values) expect(source).toContain(`"${value}"`);
    }
  });
});

describe("criterion 1: every value alone gives a line", () => {
  it.each(SINGLES.map((values) => [show(values), values] as const))(
    "%s",
    (_, values) => {
      const line = checkCafe(searchCafe(), confirmed(values));
      expect(line).not.toBeNull();
      // More than the noun: the value is said.
      expect(line!.toLowerCase()).not.toBe("coffee shop");
    },
  );

  it.each<[string, Values]>([
    ["an item", { what_to_order: ["guava croissant"] }],
    ["a 60-character item", { what_to_order: [LONG_ITEM] }],
    ["a 60-character word", { what_to_order: [LONG_WORD] }],
    ["a best time", { best_times: "weekday mornings" }],
    ["a 60-character best time", { best_times: LONG_ITEM }],
    [
      "an 80-character best time",
      { best_times: `${LONG_ITEM} on early weekdays` },
    ],
    ["the shortest time limit", { time_limit_minutes: 15 }],
    ["a time limit", { time_limit_minutes: 90 }],
    ["the longest time limit", { time_limit_minutes: 480 }],
  ])("%s, for every kind of place", (_, values) => {
    for (const category of [null, ...NOUNS.map(([key]) => key)]) {
      const line = checkCafe(searchCafe({ category }), confirmed(values));
      expect(line, String(category)).not.toBeNull();
    }
  });

  it("an item is a suggestion", () => {
    expect(lineWith({ what_to_order: ["guava croissant"] })).toMatch(
      /\btry\b.*guava croissant/i,
    );
  });

  it("two different values of a subject do not share a line", () => {
    for (const [key, values] of Object.entries({ ...ENUMS, ...ENUM_LISTS })) {
      if (key === "wifi" || key === "outlets" || key.startsWith("laptop_")) {
        continue; // Values of one class may share a label.
      }
      const lines = values.map((value) =>
        lineWith({ [key]: key in ENUM_LISTS ? [value] : value }),
      );
      expect(new Set(lines).size, key).toBe(values.length);
    }
  });
});

describe("criterion 2: nothing known gives null", () => {
  it.each<[string, SearchMention[]]>([
    ["no mention", []],
    ["a mention without attributes", confirmed({})],
    ["only opens and closes", confirmed({ opens: "07:00", closes: "25:00" })],
  ])("%s", (_, mentions) => {
    for (const work_friendly of [true, false, null]) {
      for (const category of [null, "coffee", "bagel_donut"]) {
        const cafe = searchCafe({ work_friendly, category });
        expect(cafeFacts(cafe, mentions)).toEqual([]);
        expect(lineOf(cafe, mentions)).toBeNull();
      }
    }
  });

  it("only mentions that need review", () => {
    const mentions = confirmed({ wifi: "good" }, { vibe: ["cozy"] }).map(
      (mention) => ({ ...mention, needs_review: true }),
    );
    expect(cafeFacts(searchCafe(), mentions)).toEqual([]);
    expect(lineOf(searchCafe(), mentions)).toBeNull();
  });

  it("a mention that needs review adds nothing to a confirmed one", () => {
    const [quiet, loud] = confirmed({ noise: "quiet" }, { noise: "loud" });
    const mixed = [quiet!, { ...loud!, needs_review: true }];
    expect(cafeFacts(searchCafe(), mixed)).toEqual(
      cafeFacts(searchCafe(), [quiet!]),
    );
  });

  it("work_friendly changes no fact and no line", () => {
    const mentions = confirmed({ vibe: ["cozy"] });
    const [first, ...others] = [true, false, null].map((work_friendly) => {
      const cafe = searchCafe({ work_friendly });
      return { facts: cafeFacts(cafe, mentions), line: lineOf(cafe, mentions) };
    });
    for (const other of others) expect(other).toEqual(first);
  });
});

describe("values outside the vocabulary are ignored, not guessed", () => {
  it.each<[string, Values]>([
    ["an unknown attribute", { parking: "yes", dog_friendly: true }],
    [
      "an unknown value",
      { wifi: "blazing", noise: "deafening", food: "tapas" },
    ],
    ["another case", { wifi: "Good", noise: "QUIET", laptop_friendly: "Yes" }],
    ["spaces around a value", { wifi: " good", noise: "quiet " }],
    ["an empty value", { wifi: "", noise: " ", best_times: "", price: "" }],
    ["blank text", { best_times: " \t\n ", what_to_order: ["", "  ", "\n"] }],
    ["empty lists", { vibe: [], seating_types: [], what_to_order: [] }],
    [
      "unknown list items",
      { vibe: ["Cozy", "chaotic"], seating_types: ["bed"] },
    ],
    ["names every object has", { crowding: "constructor", vibe: ["toString"] }],
    ["an attribute every object has", { constructor: "yes", valueOf: true }],
    [
      "wrong types",
      { wifi: true, outlets: 3, noise: ["quiet"], open_late: "yes" },
    ],
    ["numbers in a list", { what_to_order: [1, true], vibe: [0] }],
    ["a time limit under the range", { time_limit_minutes: 14 }],
    ["a time limit over the range", { time_limit_minutes: 481 }],
    ["a time limit as text", { time_limit_minutes: "90" }],
    ["a price of four signs", { price: "$$$$" }],
  ])("%s", (_, values) => {
    const mentions = confirmed(values);
    expect(cafeFacts(searchCafe(), mentions)).toEqual([]);
    expect(lineOf(searchCafe(), mentions)).toBeNull();
  });

  it("beside a listed value, only the listed one counts", () => {
    const facts = cafeFacts(
      searchCafe(),
      confirmed({ wifi: "good" }, { wifi: "blazing" }, { vibe: ["x", "cozy"] }),
    );
    expect(facts.map((fact) => fact.subject).sort()).toEqual(["vibe", "wifi"]);
    const wifi = facts.find((fact) => fact.subject === "wifi")!;
    expect(wifi).toMatchObject({
      values: ["good"],
      varies: false,
      mentionIds: [1],
      documentIds: [101],
    });
    expect(facts.find((fact) => fact.subject === "vibe")!.values).toEqual([
      "cozy",
    ]);
  });
});

describe("criterion 3: the shape of every line", () => {
  it("every single value, for every kind of place", () => {
    for (const category of [null, ...NOUNS.map(([key]) => key)]) {
      for (const values of SINGLES) {
        checkCafe(searchCafe({ category }), confirmed(values));
      }
    }
  });

  it.each(["coffee", "bagel_donut"])(
    "every pair of values, in two mentions, category %s",
    (category) => {
      const cafe = searchCafe({ category });
      SINGLES.forEach((one, i) => {
        for (const other of SINGLES.slice(i + 1)) {
          const line = checkCafe(cafe, confirmed(one, other));
          const [a] = Object.keys(one);
          const [b] = Object.keys(other);
          if (subjectOf(a!) !== subjectOf(b!)) {
            expect(line, show({ ...one, ...other })).not.toBeNull();
          }
        }
      });
    },
  );

  it("every value with a long item to order", () => {
    for (const values of SINGLES) {
      const line = checkCafe(
        searchCafe({ category: "bagel_donut" }),
        confirmed({ ...values, what_to_order: [LONG_ITEM, LONG_WORD] }),
      );
      expect(line, show(values)).not.toBeNull();
    }
  });

  it("every fixture cafe and every live shape", () => {
    for (const { cafe, mentions } of [...fixtureCafes(), ...sampleCafes()]) {
      checkCafe(cafe, mentions);
    }
  });

  it.each([LONG_ITEM, LONG_WORD, "hot espresso poured over cold gelato"])(
    "an item is said whole or not at all: %s",
    (item) => {
      for (const category of [null, ...NOUNS.map(([key]) => key)]) {
        const cafe = searchCafe({ category });
        const line = lineOf(cafe, confirmed({ what_to_order: [item] }))!;
        if (line.includes(item)) continue;
        expect(line).not.toMatch(/zz|zucch|marzi|focac|rhub|poured|gelato/i);
      }
    },
  );

  it.each([
    ["accents", "einspänner at Kotor Café"],
    ["decomposed accents", "cafe\u0301 con leche"],
    ["emoji", "matcha \u{1F375} latte"],
    ["another script", "\u62b9\u8336\u30e9\u30c6"],
    ["spaces to tidy", "  iced \t matcha\n latte  "],
    ["an underscore", "butter_croissant"],
    ["punctuation", "Cold Brew & Yuzu, (large)"],
    ["pattern characters", "$& $1 latte"],
  ])("text with %s still gives one clean line", (_, text) => {
    for (const values of [
      { what_to_order: [text] },
      { best_times: text },
    ] as Values[]) {
      const line = lineWith(values);
      expect(line).not.toBeNull();
      expect([...line!].length).toBeLessThanOrEqual(MAX);
      expect(line).not.toMatch(/_|undefined|null|\s\s|[\t\r\n]/);
      expect(line).toBe(line!.trim());
    }
  });

  it("everything known at once is one line with at most three facts", () => {
    const cafe = searchCafe({ category: "bagel_donut" });
    const mentions = confirmed(
      {
        laptop_friendly: "yes",
        wifi: "good",
        outlets: "many",
        noise: "quiet",
        seating: "ample",
        crowding: "busy",
        open_late: true,
        price: "$$",
        food: "full_menu",
        bathroom: "yes",
        best_times: "weekday mornings",
        time_limit_minutes: 90,
        wifi_password_required: true,
      },
      { vibe: [...ENUM_LISTS.vibe!] },
      { seating_types: [...ENUM_LISTS.seating_types!] },
      ...Array.from({ length: 60 }, (_, i) => ({
        what_to_order: [`made-up bun ${i}`, `made-up tea ${i}`],
      })),
    );
    expect(checkCafe(cafe, mentions)).not.toBeNull();
    expect(
      cafeFacts(cafe, mentions).find((f) => f.subject === "what_to_order")!
        .values,
    ).toHaveLength(120);
  });

  it("at most three subjects are worded", () => {
    for (const { cafe, mentions } of [...fixtureCafes(), ...sampleCafes()]) {
      const facts = cafeFacts(cafe, mentions);
      const line = summaryLine(cafe, facts);
      if (line === null) continue;
      const text = wordsOf(line, cafe, facts);
      const subjects = new Set(
        CLAIMS.filter(([words]) => words.test(text)).map(
          // Seat words belong to seating types when only those are known.
          ([, [first, second]]) =>
            facts.some((fact) => fact.subject === first) ? first : second,
        ),
      );
      if (Object.values(VIBE_WORDS).some((words) => words.test(text))) {
        subjects.add("vibe");
      }
      expect(subjects.size, line).toBeLessThanOrEqual(3);
    }
  });
});

describe("criterion 4: facts and the mentions behind them", () => {
  it("every single value: its subject, value, mention and document", () => {
    for (const values of SINGLES) expectFacts(searchCafe(), confirmed(values));
  });

  it("every fixture cafe and every live shape", () => {
    let count = 0;
    for (const { cafe, mentions } of [...fixtureCafes(), ...sampleCafes()]) {
      expectFacts(cafe, mentions);
      count += cafeFacts(cafe, mentions).length;
    }
    expect(count).toBeGreaterThan(0);
  });

  it("two mentions in one document are two mentions and one document", () => {
    const mentions = confirmed({ wifi: "good" }, { wifi: "good" }).map(
      (mention) => ({ ...mention, document_id: 7 }),
    );
    const [wifi] = cafeFacts(searchCafe(), mentions);
    expect(sorted(wifi!.mentionIds)).toEqual(["1", "2"]);
    expect(wifi!.documentIds).toEqual([7]);
    expect(wifi!.values).toEqual(["good"]);
  });

  it("lists are combined without duplicates and never vary", () => {
    const mentions: Values[] = [
      { vibe: ["cozy", "plants"], seating_types: ["couches"] },
      { vibe: ["plants", "music"], seating_types: ["outdoor", "couches"] },
    ];
    const vibe = factFor("vibe", ...mentions)!;
    expect(sorted(vibe.values)).toEqual(["cozy", "music", "plants"]);
    expect(vibe.varies).toBe(false);
    const seats = factFor("seating_types", ...mentions)!;
    expect(sorted(seats.values)).toEqual(["couches", "outdoor"]);
    expect(seats.varies).toBe(false);
  });

  it("an item stored in two cases is one item, whichever came first", () => {
    const one: Values = { what_to_order: ["Matcha", "babka"] };
    const other: Values = { what_to_order: ["matcha"] };
    const items = factFor("what_to_order", one, other)!;
    expect(items.values.map((v) => String(v).toLowerCase()).sort()).toEqual([
      "babka",
      "matcha",
    ]);
    expect(items.varies).toBe(false);
    expect(sorted(items.mentionIds)).toEqual(["1", "2"]);
    const line = lineWith(one, other)!;
    expect(line.toLowerCase().split("matcha").length).toBeLessThanOrEqual(2);
  });

  it("the line needs its facts: without them there is none", () => {
    const cafe = searchCafe({ work_friendly: true });
    expect(summaryLine(cafe, [])).toBeNull();
    const facts = cafeFacts(
      cafe,
      confirmed({ vibe: ["cozy"], laptop_friendly: "yes", wifi: "good" }),
    );
    for (const dropped of facts) {
      const left = facts.filter((fact) => fact !== dropped);
      expectGoodLine(summaryLine(cafe, left)!, cafe, left);
    }
  });
});

const WISHES: ReadonlyArray<readonly [Wish, string, string]> = [
  // The wish, the fact's subject, and the subject on the cafe page.
  ["laptop", "laptop", "working here"],
  ["wifi", "wifi", "Wi-Fi"],
  ["outlets", "outlets", "outlets"],
  ["quiet", "noise", "noise"],
  ["seating", "seating", "seating"],
];

describe("the search, the cafe page and the facts agree", () => {
  function expectAgreement(mentions: readonly SearchMention[]) {
    const cafe = searchCafe({ work_friendly: null });
    const own = mentions.map((mention) => ({ ...mention, cafe_id: cafe.id }));
    const facts = cafeFacts(cafe, own);
    const verdicts = verdictsFor(cafe, own);
    const page = publicCafePage(dataset([cafe], own), cafe.id)!;
    for (const [wish, subject, onPage] of WISHES) {
      const fact = facts.find((one) => one.subject === subject);
      const { verdict, varies } = verdicts[wish];
      if (verdict === "unknown") {
        expect(fact, subject).toBeUndefined();
        continue;
      }
      expect(fact, subject).toMatchObject({ tone: verdict, varies });
      const shown = page.facts.find((one) => one.subject === onPage);
      expect(fact!.label).toBe(shown!.label);
    }
  }

  it("every fixture cafe and every live shape", () => {
    for (const { mentions } of [...fixtureCafes(), ...sampleCafes()]) {
      expectAgreement(mentions);
    }
  });

  it("every pair of values of the same wish", () => {
    const ruled = SINGLES.filter((values) =>
      WISHES.some(([, s]) => s === subjectOf(Object.keys(values)[0]!)),
    );
    for (const one of ruled) {
      for (const other of ruled) {
        if (
          subjectOf(Object.keys(one)[0]!) === subjectOf(Object.keys(other)[0]!)
        ) {
          expectAgreement(confirmed(one, other));
        }
      }
    }
  });
});

describe("criterion 5: sources that disagree", () => {
  const DISPUTES: ReadonlyArray<readonly [string, Values, Values]> = [
    ["wifi", { wifi: "good" }, { wifi: "none" }],
    ["wifi", { wifi: "available" }, { wifi: "unreliable" }],
    ["outlets", { outlets: "many" }, { outlets: "few" }],
    ["noise", { noise: "quiet" }, { noise: "loud" }],
    ["seating", { seating: "ample" }, { seating: "very_limited" }],
    ["laptop", { laptop_friendly: "yes" }, { laptop_friendly: "no" }],
    ["laptop", { laptop_friendly: "yes" }, { laptop_policy: "no_laptops" }],
    ["open_late", { open_late: true }, { open_late: false }],
    ["bathroom", { bathroom: "yes" }, { bathroom: "no" }],
    ["food", { food: "full_menu" }, { food: "none" }],
    ["crowding", { crowding: "usually_empty" }, { crowding: "packed" }],
    ["price", { price: "$" }, { price: "$$$" }],
  ];

  it.each(DISPUTES)("%s: %j and %j", (subject, one, other) => {
    const fact = factFor(subject, one, other)!;
    expect(fact.varies).toBe(true);
    expect(sorted(fact.values)).toEqual(
      sorted([...Object.values(one), ...Object.values(other)]),
    );
    expect(sorted(fact.mentionIds)).toEqual(["1", "2"]);
    expect(sorted(fact.documentIds)).toEqual(["101", "102"]);

    // All that is known: the line says so.
    const alone = checkCafe(searchCafe(), confirmed(one, other));
    expect(alone).toMatch(/reports vary on/i);

    // Something else is known: the subject is left out.
    const beside = checkCafe(
      searchCafe(),
      confirmed(one, other, { vibe: ["cozy"] }),
    );
    expect(beside).toMatch(/cozy/i);
    expect(beside).not.toMatch(/vary/i);
  });

  it("names Wi-Fi as the subject reports vary on", () => {
    expect(lineWith({ wifi: "good" }, { wifi: "none" })).toMatch(
      /reports vary on wi-fi/i,
    );
  });

  it("values of one class do not disagree", () => {
    const wifi = factFor("wifi", { wifi: "good" }, { wifi: "available" })!;
    expect(wifi).toMatchObject({ varies: false, tone: "yes" });
    expect(sorted(wifi.values)).toEqual(["available", "good"]);
    const outlets = factFor(
      "outlets",
      { outlets: "many" },
      { outlets: "some" },
    );
    expect(outlets).toMatchObject({ varies: false, tone: "yes" });
  });

  it("many disputes and nothing else is still one good line", () => {
    const line = checkCafe(
      searchCafe({ category: "bagel_donut" }),
      confirmed(
        ...DISPUTES.map(([, one]) => one),
        ...DISPUTES.map(([, , other]) => other),
      ),
    );
    expect(line).toMatch(/reports vary on/i);
  });

  it("bright with dim leaves both out, and keeps the rest", () => {
    const line = checkCafe(
      searchCafe(),
      confirmed({ vibe: ["bright", "cozy"] }, { vibe: ["dim"] }),
    );
    expect(line).toMatch(/cozy/i);
    checkCafe(searchCafe(), confirmed({ vibe: ["bright"] }, { vibe: ["dim"] }));
  });
});

describe("criterion 6: a negative is said plainly", () => {
  it.each(NEGATIVES)("$subject $value", ({ subject, value, says }) => {
    const attribute =
      subject === "laptop"
        ? value === "no"
          ? "laptop_friendly"
          : "laptop_policy"
        : subject;
    const line = checkCafe(searchCafe(), confirmed({ [attribute]: value }));
    // "Closes early" is as plain as "not open late".
    if (subject === "open_late" && /early/i.test(line!)) return;
    expect(line!.toLowerCase()).toMatch(says);
  });

  it.each<[Values, RegExp]>([
    [{ laptop_friendly: "limited" }, /limit|some/i],
    [{ laptop_policy: "time_limit" }, /limit/i],
    [{ laptop_policy: "weekends_no_laptops" }, /weekend|limit/i],
    [{ wifi: "unreliable" }, /unreliable|limit/i],
    [{ wifi: "weekdays_only" }, /weekday|limit/i],
    [{ outlets: "few" }, /few|limit/i],
    [{ seating: "limited" }, /limit|few/i],
    [{ bathroom: "customers_only" }, /customer/i],
  ])("%j keeps its limit", (values, limit) => {
    expect(lineWith(values)).toMatch(limit);
  });

  it("no laptops beside good facts", () => {
    const line = checkCafe(
      searchCafe(),
      confirmed({ vibe: ["cozy"], laptop_friendly: "no" }, { wifi: "good" }),
    );
    expect(line).toMatch(/cozy/i);
    expect(line).toMatch(/laptop/i);
  });
});

describe("criterion 7: the noun", () => {
  it.each(NOUNS)("%s is %s", (category, noun) => {
    const line = checkCafe(
      searchCafe({ category }),
      confirmed({ laptop_friendly: "yes" }),
    );
    expect(line!.toLowerCase()).toContain(noun.toLowerCase());
  });

  it.each([
    null,
    "",
    " ",
    "restaurant",
    "Coffee",
    " coffee",
    "coffee_shop",
    "constructor",
    "__proto__",
  ])("%j is Cafe", (category) => {
    const line = lineOf(
      searchCafe({ category }),
      confirmed({ laptop_friendly: "yes" }),
    )!;
    expect(line).toMatch(/\bcafe\b/i);
    expect(line).not.toMatch(/shop|bakery|matcha|juice|restaurant|_/i);
    expect(line).toBe(
      lineOf(
        searchCafe({ category: null }),
        confirmed({ laptop_friendly: "yes" }),
      ),
    );
  });
});

describe("the order of preference", () => {
  it("the example: vibe, then laptops", () => {
    const line = lineWith({ vibe: ["cozy", "bright"], laptop_friendly: "yes" });
    for (const word of [/cozy/i, /bright/i, /coffee shop/i, /laptops?/i]) {
      expect(line).toMatch(word);
    }
  });

  it.each<Values>([
    { vibe: ["cozy"] },
    { laptop_friendly: "yes" },
    { seating: "ample" },
    { seating_types: ["couches"] },
    { crowding: "busy" },
    { open_late: true },
    { price: "$$" },
  ])("with %j known, Wi-Fi, outlets, noise and food are left out", (first) => {
    const line = lineWith(first, {
      wifi: "good",
      outlets: "many",
      noise: "quiet",
      food: "pastries",
    });
    expect(line).not.toBeNull();
    expect(line).not.toMatch(/wi-?fi|outlet|quiet|nois|pastr|food/i);
  });

  it("vibe, laptops and seating come before crowding, hours and price", () => {
    const line = lineWith({
      price: "$$",
      open_late: true,
      crowding: "busy",
      seating: "ample",
      laptop_friendly: "yes",
      vibe: ["cozy"],
    });
    expect(line).toMatch(/cozy/i);
    expect(line).toMatch(/laptop/i);
    expect(line).not.toMatch(/\$|price|late|busy|crowd/i);
  });
});

describe("criterion 8: order does not matter and nothing is changed", () => {
  it("every fixture cafe and every live shape, shuffled and frozen", () => {
    for (const { cafe, mentions } of [...fixtureCafes(), ...sampleCafes()]) {
      deepFreeze(cafe);
      deepFreeze(mentions);
      const facts = deepFreeze(cafeFacts(cafe, mentions));
      const line = summaryLine(cafe, facts);
      expect(summaryLine(cafe, [...facts].reverse())).toBe(line);
      const orders = [
        mentions,
        [...mentions].reverse(),
        ...mentions.map((_, i) => [
          ...mentions.slice(i),
          ...mentions.slice(0, i),
        ]),
      ];
      for (const order of orders) {
        expect(cafeFacts(cafe, order)).toEqual(facts);
        expect(lineOf(cafe, order)).toBe(line);
      }
    }
  });

  it("items that differ in case only, and many disputes", () => {
    const mentions = confirmed(
      { what_to_order: ["Matcha", "babka"], best_times: "weekdays" },
      { what_to_order: ["matcha", "Babka"], best_times: "early" },
      { what_to_order: ["MATCHA"], wifi: "good", outlets: "none" },
      { wifi: "none", outlets: "many" },
    );
    const back = [...mentions].reverse();
    expect(cafeFacts(searchCafe(), back)).toEqual(
      cafeFacts(searchCafe(), mentions),
    );
    expect(lineOf(searchCafe(), back)).toBe(lineOf(searchCafe(), mentions));
  });
});

describe("criterion 9: coverage", () => {
  const hasFact = (mentions: readonly SearchMention[]) =>
    mentions.some((mention) =>
      Object.keys(mention.attributes).some(isDescriptive),
    );

  it("at least 90% of the fixture cafes with a descriptive fact", () => {
    const cafes = fixtureCafes();
    const described = cafes.filter(({ mentions }) => hasFact(mentions));
    expect(described).toHaveLength(12);
    const withLine = described.filter(
      ({ cafe, mentions }) => lineOf(cafe, mentions) !== null,
    );
    expect(withLine.length / described.length).toBeGreaterThanOrEqual(0.9);
    // And no line for the others.
    for (const { cafe, mentions } of cafes) {
      if (!hasFact(mentions)) expect(lineOf(cafe, mentions)).toBeNull();
    }
  });

  it("every live shape", () => {
    for (const { cafe, mentions } of sampleCafes()) {
      expect(lineOf(cafe, mentions)).not.toBeNull();
    }
  });
});

describe("criterion 10: client safe and documented", () => {
  it("exports both functions and imports without server-only", async () => {
    expect(existsSync(webPath(MODULE)), `web/${MODULE} exists`).toBe(true);
    const loaded = (await import(
      /* @vite-ignore */ webPath(MODULE)
    )) as Partial<Summary>;
    expect(typeof loaded.cafeFacts).toBe("function");
    expect(typeof loaded.summaryLine).toBe("function");
  });

  it('web/README.md has a "Cafe summary line" section with the nouns', () => {
    const section =
      readWeb("README.md")
        .split(/^##+ /m)
        .find((part) => /^.*cafe summary line/i.test(part)) ?? "";
    expect(section).toContain("cafe-summary.ts");
    for (const [, noun] of NOUNS) {
      expect(section.replace(/\s+/g, " ").toLowerCase()).toContain(
        noun.toLowerCase(),
      );
    }
  });
});
