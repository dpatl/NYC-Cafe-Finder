// Task 362: what is known about one cafe (`cafeFacts`) and the one line said
// about it (`summaryLine`), built by rule from confirmed mentions. Shared with
// the longer summary, so reading facts and wording them stay apart. Words and
// choices: web/README.md, "Cafe summary line". Pure, client safe, the input is
// not changed.

import { WORDING } from "../search/wording";
import type { Wish } from "../search/parse";
import { RULES, verdictsFor, type Verdict } from "../search/search";
import { verdictLabel } from "./cafe-page";
import type { PublicDataset } from "./data";

type Cafe = PublicDataset["cafes"][number];
type Mention = PublicDataset["mentions"][number];

export type FactValue = string | number | boolean;
export type FactTone = "yes" | "partly" | "no" | "neutral";
export type FactSubject =
  | "vibe"
  | "laptop"
  | "seating"
  | "seating_types"
  | "crowding"
  | "open_late"
  | "price"
  | "noise"
  | "wifi"
  | "outlets"
  | "food"
  | "what_to_order"
  | "time_limit_minutes"
  | "bathroom"
  | "best_times"
  | "wifi_password_required";

export interface SummaryFact {
  subject: FactSubject;
  /** Every stored value, without repeats. Text differing in case is one. */
  values: FactValue[];
  label: string;
  tone: FactTone;
  /** Sources disagree. */
  varies: boolean;
  mentionIds: number[];
  documentIds: number[];
}

/** The subjects in the line's order of preference. */
const LEADING: readonly FactSubject[] = [
  "vibe",
  "laptop",
  "seating",
  "seating_types",
  "crowding",
  "open_late",
  "price",
];
/** What a result row already shows: said only when nothing leading is known. */
const ON_THE_ROW: readonly FactSubject[] = ["noise", "wifi", "outlets", "food"];
const REST: readonly FactSubject[] = [
  "what_to_order",
  "time_limit_minutes",
  "bathroom",
  "best_times",
  "wifi_password_required",
];
const ORDER: readonly FactSubject[] = [...LEADING, ...ON_THE_ROW, ...REST];

/** The subjects read and judged as the search does, each with its wish. */
const WISH_OF: ReadonlyMap<FactSubject, Wish> = new Map([
  ["laptop", "laptop"],
  ["seating", "seating"],
  ["noise", "quiet"],
  ["wifi", "wifi"],
  ["outlets", "outlets"],
]);

/** Vocabulary v2 values of the other enums, in the vocabulary's order. */
const LISTED: ReadonlyMap<string, readonly string[]> = new Map([
  ["crowding", ["usually_empty", "moderate", "busy", "packed"]],
  ["price", ["$", "$$", "$$$"]],
  ["food", ["none", "pastries", "light_menu", "full_menu"]],
  ["bathroom", ["yes", "no", "customers_only"]],
  [
    "seating_types",
    ["bar", "communal_table", "small_tables", "couches", "outdoor", "booths"],
  ],
  [
    "vibe",
    [
      "cozy",
      "minimal",
      "bright",
      "dim",
      "aesthetic",
      "study",
      "social",
      "plants",
      "music",
      "historic",
    ],
  ],
]);

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim() !== "" && value.length <= max;

/** The subject an attribute is about and the parts of its value that count. */
function read(
  attribute: string,
  value: unknown,
): [FactSubject, FactValue[]] | null {
  for (const [subject, wish] of WISH_OF) {
    for (const [name, table] of RULES[wish]) {
      if (name !== attribute) continue;
      return [subject, table.has(value) ? [value as FactValue] : []];
    }
  }
  const listed = LISTED.get(attribute);
  if (listed) {
    const list = attribute === "vibe" || attribute === "seating_types";
    const parts = list ? (Array.isArray(value) ? value : []) : [value];
    return [
      attribute as FactSubject,
      listed.filter((one) => parts.includes(one)),
    ];
  }
  switch (attribute) {
    case "open_late":
    case "wifi_password_required":
      return [attribute, typeof value === "boolean" ? [value] : []];
    case "time_limit_minutes": {
      const minutes =
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 15 &&
        value <= 480;
      return [attribute, minutes ? [value] : []];
    }
    case "best_times":
      return [attribute, isText(value, 80) ? [value] : []];
    case "what_to_order": {
      const items: unknown[] = Array.isArray(value) ? value : [];
      return [attribute, items.filter((item) => isText(item, 60))];
    }
    default:
      return null;
  }
}

const compare = <T extends string | number>(a: T, b: T) =>
  a < b ? -1 : a > b ? 1 : 0;

/** A stored text as it can be shown: one line, no underscores, no end mark. */
const tidy = (text: string) =>
  text
    .replace(/[\s_\p{Cc}]+/gu, " ")
    .trim()
    .replace(/[.,;:]+$/, "");

export const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** Values that disagree are of different classes. Lists and tips never do. */
function disagree(subject: FactSubject, values: readonly FactValue[]): boolean {
  if (
    subject === "vibe" ||
    subject === "seating_types" ||
    subject === "what_to_order" ||
    subject === "best_times"
  ) {
    return false;
  }
  const classOf = (value: FactValue) => {
    // Busy and packed both mean crowded; any menu means food is served.
    if (subject === "crowding" && value === "packed") return "busy";
    if (subject === "food" && value !== "none") return "served";
    return value;
  };
  return new Set(values.map(classOf)).size > 1;
}

export const SEATING_TYPE_WORDS: ReadonlyMap<unknown, string> = new Map([
  ["bar", "counter stools"],
  ["communal_table", "a communal table"],
  ["small_tables", "small tables"],
  ["couches", "couches"],
  // Not "seating": that word belongs to how many seats there are.
  ["outdoor", "outdoor tables"],
  ["booths", "booths"],
]);

/** The words for each value of the subjects that have no search wish. */
export const VALUE_WORDS: ReadonlyMap<
  FactSubject,
  ReadonlyMap<unknown, string>
> = new Map<FactSubject, ReadonlyMap<unknown, string>>([
  [
    "crowding",
    new Map([
      ["usually_empty", "rarely crowded"],
      ["moderate", "moderately crowded"],
      ["busy", "often busy"],
      ["packed", "often packed"],
    ]),
  ],
  [
    "open_late",
    new Map([
      [true, "open late"],
      [false, "not open late"],
    ]),
  ],
  [
    "price",
    new Map([
      ["$", "low prices"],
      ["$$", "mid-range prices"],
      ["$$$", "high prices"],
    ]),
  ],
  [
    "food",
    new Map([
      ["none", "no food"],
      ["pastries", "has pastries"],
      ["light_menu", "light menu"],
      ["full_menu", "full menu"],
    ]),
  ],
  [
    "bathroom",
    new Map([
      ["yes", "has a bathroom"],
      ["no", "no bathroom"],
      ["customers_only", "bathroom for customers only"],
    ]),
  ],
  [
    "wifi_password_required",
    new Map([
      [true, "Wi-Fi needs a password"],
      [false, "no Wi-Fi password needed"],
    ]),
  ],
]);

/** Completes "reports vary on" for the subjects that have no search wish. */
const DISPUTED: ReadonlyMap<FactSubject, string> = new Map([
  ["crowding", "how busy it gets"],
  ["open_late", "late opening"],
  ["price", "prices"],
  ["food", "food"],
  ["time_limit_minutes", "the time limit"],
  ["bathroom", "the bathroom"],
  ["wifi_password_required", "a Wi-Fi password"],
]);

const TONES: ReadonlyMap<FactSubject, ReadonlyMap<unknown, FactTone>> = new Map<
  FactSubject,
  ReadonlyMap<unknown, FactTone>
>([
  [
    "open_late",
    new Map<unknown, FactTone>([
      [true, "yes"],
      [false, "no"],
    ]),
  ],
  [
    "food",
    new Map<unknown, FactTone>([
      ["none", "no"],
      ["pastries", "yes"],
      ["light_menu", "yes"],
      ["full_menu", "yes"],
    ]),
  ],
  [
    "bathroom",
    new Map<unknown, FactTone>([
      ["yes", "yes"],
      ["customers_only", "partly"],
      ["no", "no"],
    ]),
  ],
]);

/** The one value to word when they agree: the fullest menu, else the first. */
const chosen = (subject: FactSubject, values: readonly FactValue[]) =>
  subject === "food" ? values.at(-1) : values[0];

/** Vibes without bright and dim when both are claimed. */
export const toldVibes = (values: readonly FactValue[]) =>
  values.includes("bright") && values.includes("dim")
    ? values.filter((value) => value !== "bright" && value !== "dim")
    : [...values];

/** The label of a subject without a search wish. */
function labelOf(subject: FactSubject, values: readonly FactValue[]): string {
  const texts = () => values.map((value) => tidy(String(value))).join(", ");
  switch (subject) {
    case "vibe":
      return capitalized(
        toldVibes(values).join(", ") || "reports vary on lighting",
      );
    case "seating_types":
      return capitalized(
        values.map((value) => SEATING_TYPE_WORDS.get(value)).join(", "),
      );
    case "what_to_order":
      return `To order: ${texts()}`;
    case "best_times":
      return `When to go: ${texts()}`;
    case "time_limit_minutes":
      return `${String(values[0])}-minute time limit`;
    default:
      return capitalized(
        VALUE_WORDS.get(subject)!.get(chosen(subject, values))!,
      );
  }
}

interface Found {
  values: Map<string, FactValue>;
  mentionIds: Set<number>;
  documentIds: Set<number>;
}

/**
 * One entry per known subject, from this cafe's mentions. Mentions that need
 * review are ignored, and so is every value outside the vocabulary.
 */
export function cafeFacts(
  cafe: Pick<Cafe, "id">,
  confirmedMentions: readonly Mention[],
): SummaryFact[] {
  const confirmed = confirmedMentions.filter(
    (mention) => mention.cafe_id === cafe.id && !mention.needs_review,
  );
  const found = new Map<FactSubject, Found>();
  for (const mention of confirmed) {
    for (const [attribute, { value }] of Object.entries(mention.attributes)) {
      const [subject, parts] = read(attribute, value) ?? [];
      if (!subject || !parts?.length) continue;
      const entry: Found = found.get(subject) ?? {
        values: new Map(),
        mentionIds: new Set(),
        documentIds: new Set(),
      };
      for (const part of parts) {
        const key = String(part).trim().toLowerCase();
        const known = entry.values.get(key);
        // The later in code order, so "matcha" rather than "Matcha".
        if (known === undefined || String(part) > String(known)) {
          entry.values.set(key, part);
        }
      }
      entry.mentionIds.add(mention.id);
      entry.documentIds.add(mention.document_id);
      found.set(subject, entry);
    }
  }

  // work_friendly has no mention behind it, so it gives no verdict here.
  const verdicts = verdictsFor({ work_friendly: null }, confirmed);

  return ORDER.flatMap((subject) => {
    const entry = found.get(subject);
    if (!entry) return [];
    const order = LISTED.get(subject);
    const values = [...entry.values]
      .sort(([a], [b]) =>
        order ? order.indexOf(a) - order.indexOf(b) : compare(a, b),
      )
      .map(([, value]) => value);
    const ids = {
      mentionIds: [...entry.mentionIds].sort(compare),
      documentIds: [...entry.documentIds].sort(compare),
    };

    const wish = WISH_OF.get(subject);
    if (wish) {
      const verdict: Verdict = verdicts[wish];
      return {
        subject,
        values,
        label: verdictLabel(wish, verdict),
        tone: verdict.verdict as FactTone,
        varies: verdict.varies,
        ...ids,
      };
    }
    const varies = disagree(subject, values);
    return {
      subject,
      values,
      label: varies
        ? `Reports vary on ${DISPUTED.get(subject)}`
        : labelOf(subject, values),
      tone: varies
        ? "partly"
        : (TONES.get(subject)?.get(chosen(subject, values)) ?? "neutral"),
      varies,
      ...ids,
    };
  });
}

const MAX_LENGTH = 70;
const MAX_FACTS = 3;
const MAX_VIBES = 2;

const NOUNS: ReadonlyMap<string | null, string> = new Map([
  ["coffee", "coffee shop"],
  ["bubble_tea", "bubble tea shop"],
  ["tea", "tea shop"],
  ["bakery", "bakery"],
  ["bagel_donut", "bagel and donut shop"],
  ["matcha", "matcha cafe"],
  ["juice", "juice bar"],
]);

/** What kind of place the category says it is. */
export const nounOf = (category: Cafe["category"]) =>
  NOUNS.get(category) ?? "cafe";

/** Where one fact's words go around the noun. */
interface Phrase {
  before?: string[];
  with?: string[];
  after?: string;
}

const VIBE_PHRASES: ReadonlyMap<unknown, Phrase> = new Map<unknown, Phrase>([
  ["study", { after: "good for studying" }],
  ["plants", { with: ["plants"] }],
  ["music", { with: ["music"] }],
]);

function vibePhrase(values: readonly FactValue[]): Phrase | null {
  const parts = toldVibes(values)
    .slice(0, MAX_VIBES)
    .map(
      (vibe): Phrase => VIBE_PHRASES.get(vibe) ?? { before: [String(vibe)] },
    );
  if (parts.length === 0) return null;
  return {
    before: parts.flatMap((part) => part.before ?? []),
    with: parts.flatMap((part) => part.with ?? []),
    after: parts.find((part) => part.after)?.after,
  };
}

/** A stored text that can be repeated without breaking the line's rules. */
export const sayable = (values: readonly FactValue[]) =>
  values
    .map((value) => tidy(String(value)))
    .filter((text) => text !== "" && !/null|undefined|\.\.|…/i.test(text))
    .sort((a, b) => [...a].length - [...b].length || compare(a, b));

/** A ruled fact in the search's own words, as part of a sentence. */
function wishPhrase({ subject, label, tone }: SummaryFact): Phrase {
  if (subject === "noise" && tone !== "partly") {
    return { before: [label.toLowerCase()] };
  }
  if (label === WORDING.wifi.yes) return { after: `has ${label}` };
  if (label === WORDING.outlets.yes) return { after: "has outlets" };
  return {
    after: label.startsWith("Wi-Fi")
      ? label
      : label.charAt(0).toLowerCase() + label.slice(1),
  };
}

/**
 * The words for one fact, or null when it cannot be said. `short` is the true
 * wording to use when a stored text does not fit.
 */
function phraseOf(fact: SummaryFact, short: boolean): Phrase | null {
  const { subject, values } = fact;
  if (fact.varies) return null;
  if (WISH_OF.has(subject)) return wishPhrase(fact);
  switch (subject) {
    case "vibe":
      return vibePhrase(values);
    case "seating_types": {
      const kinds = values.slice(0, 2).map((v) => SEATING_TYPE_WORDS.get(v));
      return { after: `has ${kinds.join(" and ")}` };
    }
    case "what_to_order": {
      const [item] = sayable(values);
      if (short || item === undefined) {
        return { after: "has tips on what to order" };
      }
      return { after: `try ${/^the /i.test(item) ? "" : "the "}${item}` };
    }
    case "best_times": {
      const [time] = sayable(values);
      return short || time === undefined
        ? { after: "has tips on when to go" }
        : { after: `when to go: ${time}` };
    }
    case "time_limit_minutes":
      return { after: `${String(values[0])}-minute time limit` };
    default:
      return {
        after: VALUE_WORDS.get(subject)!.get(chosen(subject, values))!,
      };
  }
}

function sentence(noun: string, phrases: readonly Phrase[]): string {
  const before = phrases.flatMap((phrase) => phrase.before ?? []);
  const extras = phrases.flatMap((phrase) => phrase.with ?? []);
  const head = [
    before.join(", "),
    noun,
    extras.length > 0 ? `with ${extras.join(" and ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const after = phrases.flatMap((phrase) => phrase.after ?? []);
  return capitalized([head, ...after].join(", "));
}

/** The facts worth saying, best first, without ones that repeat another. */
function worthSaying(facts: readonly SummaryFact[]): SummaryFact[] {
  const known = new Map(facts.map((fact) => [fact.subject, fact]));
  const sayableFact = (subject: FactSubject) => {
    const fact = known.get(subject);
    return fact && phraseOf(fact, false) ? [fact] : [];
  };
  const leading = LEADING.flatMap(sayableFact);
  const row = leading.length > 0 ? [] : ON_THE_ROW.flatMap(sayableFact);
  const said = [...leading, ...row, ...REST.flatMap(sayableFact)];

  const wifi = known.get("wifi");
  const laptopSaysLimit =
    known.get("laptop")?.label === "Laptop time limit" &&
    said.some((fact) => fact.subject === "laptop");
  return said.filter(({ subject }) => {
    if (subject === "time_limit_minutes") return !laptopSaysLimit;
    if (subject !== "wifi_password_required") return true;
    // A password says there is Wi-Fi, so not beside "no" or a dispute.
    return (
      !wifi?.varies &&
      wifi?.tone !== "no" &&
      !said.some((fact) => fact.subject === "wifi")
    );
  });
}

/** Said only when nothing else can be: the first thing sources disagree on. */
function disputeLine(
  noun: string,
  facts: readonly SummaryFact[],
): string | null {
  for (const subject of ORDER) {
    const fact = facts.find((one) => one.subject === subject);
    if (!fact) continue;
    const wish = WISH_OF.get(subject);
    const topic = fact.varies
      ? wish
        ? WORDING[wish].subject
        : DISPUTED.get(subject)
      : subject === "vibe" && toldVibes(fact.values).length === 0
        ? "lighting"
        : undefined;
    if (topic) return sentence(noun, [{ after: `reports vary on ${topic}` }]);
  }
  return null;
}

/**
 * One line about a cafe from its facts, at most 70 characters and three of
 * them, or null when none can be worded.
 */
export function summaryLine(
  cafe: Pick<Cafe, "category">,
  facts: readonly SummaryFact[],
): string | null {
  const noun = nounOf(cafe.category);
  const said = worthSaying(facts).slice(0, MAX_FACTS);
  if (said.length === 0) return disputeLine(noun, facts);

  const fits = (line: string) => [...line].length <= MAX_LENGTH;
  for (let count = said.length; count > 0; count--) {
    const line = sentence(
      noun,
      said.slice(0, count).map((fact) => phraseOf(fact, false)!),
    );
    if (fits(line)) return line;
  }
  return sentence(noun, [phraseOf(said[0]!, true)!]);
}
