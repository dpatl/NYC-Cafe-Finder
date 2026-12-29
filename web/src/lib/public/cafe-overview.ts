// Tasks 380 and 381: the summary of one cafe: whether there is enough evidence
// to sum it up, one to three sentences about it, its good and bad points, and
// how much people liked it, all from confirmed mentions. Facts and their words
// come from `cafeFacts`. Rules: web/README.md, "Cafe summary". Pure, client
// safe, the input is not changed.

import { WORDING } from "../search/wording";
import {
  cafeFacts,
  capitalized,
  nounOf,
  sayable,
  SEATING_TYPE_WORDS,
  toldVibes,
  VALUE_WORDS,
  type FactSubject,
  type SummaryFact,
} from "./cafe-summary";
import type { PublicDataset } from "./data";

type Cafe = PublicDataset["cafes"][number];
type Mention = PublicDataset["mentions"][number];

// The evidence floor. Change it here and nowhere else.
const FLOOR_FACTS = 2;
const FLOOR_DOCUMENTS = 2;
/** Opening times say little about a place, so they are not counted. */
const NOT_DESCRIPTIVE: readonly string[] = ["opens", "closes", "open_late"];

export type PointKind = "good" | "bad" | "neither";

const kinds = (
  good: readonly unknown[],
  bad: readonly unknown[],
  neither: readonly unknown[] = [],
): ReadonlyMap<unknown, PointKind> =>
  new Map<unknown, PointKind>([
    ...good.map((value) => [value, "good"] as const),
    ...bad.map((value) => [value, "bad"] as const),
    ...neither.map((value) => [value, "neither"] as const),
  ]);

/**
 * What each stored value says about a cafe. Nothing is guessed from a text or a
 * sentiment. Every `what_to_order` item is also a good point, as a suggestion.
 */
export const POINT_KINDS: Readonly<
  Record<string, ReadonlyMap<unknown, PointKind>>
> = {
  wifi: kinds(["good", "available"], ["none", "unreliable", "weekdays_only"]),
  outlets: kinds(["many", "some"], ["few", "none"]),
  noise: kinds(["quiet"], ["loud"], ["moderate"]),
  crowding: kinds(["usually_empty"], ["packed"], ["busy", "moderate"]),
  seating: kinds(["ample"], ["limited", "very_limited"]),
  laptop_friendly: kinds(["yes"], ["limited", "no"]),
  laptop_policy: kinds(
    ["allowed"],
    ["time_limit", "weekends_no_laptops", "no_laptops"],
  ),
  bathroom: kinds(["yes"], ["no", "customers_only"]),
  open_late: kinds([true], [], [false]),
  food: kinds(["light_menu", "full_menu", "pastries"], ["none"]),
  vibe: kinds(
    [
      "cozy",
      "minimal",
      "bright",
      "aesthetic",
      "study",
      "social",
      "plants",
      "music",
      "historic",
    ],
    [],
    ["dim"],
  ),
  price: kinds([], [], ["$", "$$", "$$$"]),
  seating_types: kinds(
    [],
    [],
    ["bar", "communal_table", "small_tables", "couches", "outdoor", "booths"],
  ),
  wifi_password_required: kinds([], [], [true, false]),
};

export interface Point {
  subject: SummaryFact["subject"];
  /** "mixed" when the sources disagree. */
  kind: "good" | "bad" | "mixed";
  label: string;
  mentionIds: number[];
}

export interface Liking {
  positive: number;
  neutral: number;
  mixed: number;
  negative: number;
  /** No sentiment, or one that is not known. */
  unstated: number;
  total: number;
  wording: string;
}

export interface OverviewFacts {
  aboveFloor: boolean;
  /** A mixed point is in `bad` when any of its sides is bad. */
  points: { good: Point[]; bad: Point[] };
  /** Null below the floor. */
  liking: Liking | null;
  /** The facts of a cafe below the floor; empty above it. */
  known: Pick<SummaryFact, "subject" | "label" | "mentionIds">[];
}

/** Enough different facts, from enough different documents. */
export function isAboveFloor(confirmedMentions: readonly Mention[]): boolean {
  const confirmed = confirmedMentions.filter(
    (mention) => !mention.needs_review,
  );
  const facts = new Set(
    confirmed
      .flatMap((mention) => Object.keys(mention.attributes))
      .filter((key) => !NOT_DESCRIPTIVE.includes(key)),
  );
  const documents = new Set(confirmed.map((mention) => mention.document_id));
  return facts.size >= FLOOR_FACTS && documents.size >= FLOOR_DOCUMENTS;
}

/** True when the mention holds a value of this kind about the subject. */
const holds = (
  mention: Mention,
  subject: Point["subject"],
  kind: PointKind,
): boolean =>
  Object.entries(mention.attributes).some(
    ([attribute, { value }]) =>
      (attribute.startsWith("laptop_") ? "laptop" : attribute) === subject &&
      Object.hasOwn(POINT_KINDS, attribute) &&
      POINT_KINDS[attribute]!.get(value) === kind,
  );

/** The point of a subject with one value per mention, if it makes one. */
function pointOf(
  cafe: Pick<Cafe, "id">,
  fact: SummaryFact,
  behind: readonly Mention[],
): Point[] {
  const { subject } = fact;
  const bad = behind.filter((mention) => holds(mention, subject, "bad"));
  const good = behind.filter((mention) => holds(mention, subject, "good"));
  const side = bad.length > 0 ? bad : good;
  if (side.length === 0) return [];
  if (fact.varies) {
    const { label, mentionIds } = fact;
    return [{ subject, kind: "mixed", label, mentionIds }];
  }
  // Worded from its own side only: "busy" must not speak for "packed".
  const own = cafeFacts(cafe, side).find((one) => one.subject === subject)!;
  const kind = bad.length > 0 ? "bad" : "good";
  return [{ subject, kind, label: own.label, mentionIds: own.mentionIds }];
}

/** The mention as if it said only this about the vibe. */
const withVibe = (mention: Mention, value: string[]): Mention => ({
  ...mention,
  attributes: { vibe: { ...mention.attributes.vibe!, value } },
});

/**
 * One point for each vibe, naming only who said it. Bright and dim together are
 * one point on lighting instead.
 */
function vibePoints(
  cafe: Pick<Cafe, "id">,
  fact: SummaryFact,
  behind: readonly Mention[],
): Point[] {
  const said = (vibes: readonly string[]) =>
    behind.filter((mention) => {
      const value = mention.attributes.vibe?.value;
      return Array.isArray(value) && vibes.some((one) => value.includes(one));
    });
  const point = (kind: Point["kind"], vibes: string[]): Point => {
    const holders = said(vibes);
    const [{ label }] = cafeFacts(cafe, [withVibe(holders[0]!, vibes)]) as [
      SummaryFact,
    ];
    const mentionIds = holders.map(({ id }) => id).sort((a, b) => a - b);
    return { subject: "vibe", kind, label, mentionIds };
  };

  const values = fact.values.map(String);
  const disputed = values.includes("bright") && values.includes("dim");
  const good = values.filter(
    (vibe) =>
      POINT_KINDS.vibe!.get(vibe) === "good" &&
      !(disputed && vibe === "bright"),
  );
  return [
    ...good.map((vibe) => point("good", [vibe])),
    ...(disputed ? [point("mixed", ["bright", "dim"])] : []),
  ];
}

/** One suggestion for each item, the most often said first. */
function orderPoints(
  cafe: Pick<Cafe, "id">,
  behind: readonly Mention[],
): Point[] {
  const items = new Map<string, { text: string; mentionIds: Set<number> }>();
  for (const mention of behind) {
    const facts = cafeFacts(cafe, [mention]);
    const fact = facts.find((one) => one.subject === "what_to_order");
    for (const text of sayable(fact?.values ?? [])) {
      const key = text.toLowerCase();
      const item = items.get(key) ?? { text, mentionIds: new Set() };
      // The later in code order, whatever order the mentions come in.
      if (text > item.text) item.text = text;
      item.mentionIds.add(mention.id);
      items.set(key, item);
    }
  }
  return [...items]
    .sort(
      ([a, one], [b, other]) =>
        other.mentionIds.size - one.mentionIds.size || (a < b ? -1 : 1),
    )
    .map(([, { text, mentionIds }]) => ({
      subject: "what_to_order",
      kind: "good",
      label: `Try ${/^the /i.test(text) ? "" : "the "}${text}`,
      mentionIds: [...mentionIds].sort((a, b) => a - b),
    }));
}

function likingOf(confirmed: readonly Mention[]): Liking {
  const count = (sentiment: string) =>
    confirmed.filter((mention) => mention.sentiment === sentiment).length;
  const positive = count("positive");
  const neutral = count("neutral");
  const mixed = count("mixed");
  const negative = count("negative");
  const total = confirmed.length;
  const unstated = total - positive - neutral - mixed - negative;

  const is = (n: number) => (n === 1 ? "is" : "are");
  const wording = [
    `${positive} of ${total} mentions ${is(positive)} positive`,
    mixed > 0 ? `${mixed} ${is(mixed)} mixed` : "",
    neutral > 0 ? `${neutral} ${is(neutral)} neutral` : "",
    negative > 0 ? `${negative} ${is(negative)} negative` : "",
    unstated > 0
      ? `${unstated} ${unstated === 1 ? "does" : "do"} not say either way`
      : "",
  ]
    .filter(Boolean)
    .join(", ");
  return { positive, neutral, mixed, negative, unstated, total, wording };
}

/**
 * The summary facts of one cafe. Mentions that need review and mentions of
 * another cafe are ignored.
 */
export function overviewFacts(
  cafe: Pick<Cafe, "id">,
  confirmedMentions: readonly Mention[],
): OverviewFacts {
  const confirmed = confirmedMentions.filter(
    (mention) => mention.cafe_id === cafe.id && !mention.needs_review,
  );
  const facts = cafeFacts(cafe, confirmed);
  const points = facts.flatMap((fact) => {
    const behind = confirmed.filter(({ id }) => fact.mentionIds.includes(id));
    if (fact.subject === "vibe") return vibePoints(cafe, fact, behind);
    if (fact.subject === "what_to_order") return orderPoints(cafe, behind);
    return pointOf(cafe, fact, behind);
  });
  // A mixed point is bad when one of its mentions holds a bad value.
  const isBad = ({ kind, subject, mentionIds }: Point) =>
    kind === "bad" ||
    (kind === "mixed" &&
      confirmed.some(
        (mention) =>
          mentionIds.includes(mention.id) && holds(mention, subject, "bad"),
      ));
  const aboveFloor = isAboveFloor(confirmed);
  return {
    aboveFloor,
    points: {
      good: points.filter((point) => !isBad(point)),
      bad: points.filter(isBad),
    },
    liking: aboveFloor ? likingOf(confirmed) : null,
    known: aboveFloor
      ? []
      : facts.map(({ subject, label, mentionIds }) => ({
          subject,
          label,
          mentionIds,
        })),
  };
}

const MAX_SENTENCE = 160;
const MAX_VIBES = 2;
const MAX_SEATING_TYPES = 2;
const MAX_TO_KNOW = 2;
/** A time to go holding one of these is not repeated. Item names are exempt. */
const PRAISE = /\b(?:best|known for|loved|popular)\b|%|percent/i;

export interface Sentence {
  text: string;
  mentionIds: number[];
}

/** Some words and the fact they are about. */
interface Part {
  words: string;
  fact: SummaryFact;
}

type Known = ReadonlyMap<FactSubject, SummaryFact>;

/** "a", "a and b", "a, b and c". */
const listed = (words: readonly string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

const wordsOf = (parts: readonly Part[]) => parts.map(({ words }) => words);

function toSentence(text: string, parts: readonly Part[]): Sentence {
  const ids = new Set(parts.flatMap(({ fact }) => fact.mentionIds));
  return {
    text: `${capitalized(text)}.`,
    mentionIds: [...ids].sort((a, b) => a - b),
  };
}

/**
 * A sentence of as many parts as fit, leaving out the last ones first, or null
 * without parts. No stored text is ever cut.
 */
function fitted(
  parts: readonly Part[],
  write: (kept: readonly Part[]) => string,
): Sentence | null {
  for (let count = parts.length; count > 0; count--) {
    const kept = parts.slice(0, count);
    const sentence = toSentence(write(kept), kept);
    if ([...sentence.text].length <= MAX_SENTENCE) return sentence;
  }
  return null;
}

/** The subject's fact, unless its sources disagree. */
const agreed = (known: Known, subject: FactSubject) => {
  const fact = known.get(subject);
  return fact?.varies ? undefined : fact;
};

/** One part for the fact when there are words for it. */
const part = (
  fact: SummaryFact | undefined,
  words: (fact: SummaryFact) => string | undefined,
): Part[] => {
  const said = fact && words(fact);
  return fact && said ? [{ words: said, fact }] : [];
};

/** The words of `cafe-summary.ts` for the value of a fact. */
const valueWords = (fact: SummaryFact, value = fact.values[0]) =>
  VALUE_WORDS.get(fact.subject)?.get(value);

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Read from the values: the label is plain when two good values are stored. */
const amenities = (known: Known): Part[] => [
  ...part(agreed(known, "wifi"), ({ tone, values }) =>
    tone !== "yes"
      ? undefined
      : values.includes("good")
        ? `good ${WORDING.wifi.yes}`
        : WORDING.wifi.yes,
  ),
  ...part(agreed(known, "outlets"), ({ tone, values }) =>
    tone !== "yes"
      ? undefined
      : values.includes("many")
        ? "plenty of outlets"
        : "some outlets",
  ),
  ...part(agreed(known, "seating"), ({ tone }) =>
    tone === "yes" ? lower(WORDING.seating.yes) : undefined,
  ),
];

const quiet = (known: Known): Part[] =>
  part(agreed(known, "noise"), ({ tone }) =>
    tone === "yes" ? lower(WORDING.quiet.yes) : undefined,
  );

const worksHere = (known: Known) => {
  const laptop = agreed(known, "laptop");
  return laptop?.tone === "yes" ? laptop : undefined;
};

/** Sentence 1: the noun with vibe and seating, and quiet when not said later. */
function placeSentence(noun: string, known: Known): Sentence | null {
  const vibe = known.get("vibe");
  const vibes = toldVibes(vibe?.values ?? []).slice(0, MAX_VIBES);
  const vibePart = (value: string): Part => ({ words: value, fact: vibe! });
  const before = [
    ...(worksHere(known) ? [] : quiet(known)),
    ...vibes
      .map(String)
      .filter((one) => !["plants", "music", "study"].includes(one))
      .map(vibePart),
  ];
  const extras = [
    ...vibes
      .map(String)
      .filter((one) => one === "plants" || one === "music")
      .map(vibePart),
    ...(known.get("seating_types")?.values ?? [])
      .slice(0, MAX_SEATING_TYPES)
      .map((value) => ({
        words: SEATING_TYPE_WORDS.get(value)!,
        fact: known.get("seating_types")!,
      })),
  ];
  const study = vibes.includes("study")
    ? [{ words: "good for studying", fact: vibe! }]
    : [];
  const all = [...before, ...extras, ...study];
  if (all.length === 0) return null;

  const head = [
    wordsOf(before).join(", "),
    noun,
    extras.length > 0 ? `with ${listed(wordsOf(extras))}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const tail =
    study.length === 0
      ? ""
      : `${extras.length > 0 ? "," : ""} ${study[0]!.words}`;
  const article = /^[aeiou]/i.test(head) ? "an" : "a";
  return toSentence(`${article} ${head}${tail}`, all);
}

/** Sentence 2: working, when laptops are welcome, and what to order. */
function goodForSentence(known: Known): Sentence | null {
  const laptop = worksHere(known);
  const items = part(known.get("what_to_order"), ({ values }) => {
    const [item] = sayable(values);
    if (item === undefined) return undefined;
    return `try ${/^the /i.test(item) ? "" : "the "}${item}`;
  });
  if (!laptop) return fitted(items, (kept) => kept[0]!.words);

  const calm = quiet(known);
  const has = amenities(known);
  const opening =
    calm.length > 0 ? "quiet and good for working" : "good for working";
  const work = [{ words: opening, fact: laptop }, ...calm];
  const write = (withs: readonly Part[], order: readonly Part[]) =>
    [
      `${opening}${withs.length > 0 ? `, with ${listed(wordsOf(withs))}` : ""}`,
      ...wordsOf(order),
    ].join("; ");
  // The suggestion stays; what the place has gives way first.
  for (let count = has.length; ; count--) {
    const withs = has.slice(0, count);
    const sentence = toSentence(write(withs, items), [
      ...work,
      ...withs,
      ...items,
    ]);
    if ([...sentence.text].length <= MAX_SENTENCE || count === 0) {
      return sentence;
    }
  }
}

/** A bad value said plainly, as a clause of its own. */
function badClause(fact: SummaryFact): string | undefined {
  const { subject, tone, values } = fact;
  const has = (value: string) => values.includes(value);
  switch (subject) {
    case "laptop":
      if (tone === "no") return "no laptops are allowed";
      if (tone !== "partly") return undefined;
      if (values.every((value) => value === "weekends_no_laptops")) {
        return "there are no laptops on weekends";
      }
      return values.every((value) => value === "time_limit")
        ? "there is a laptop time limit"
        : "laptops are limited";
    case "crowding":
      return has("packed") ? "it is often packed" : undefined;
    case "seating":
      if (tone === "no") return "there are very few seats";
      return tone === "partly" ? "seating is limited" : undefined;
    case "noise":
      return tone === "no" ? "it is loud" : undefined;
    case "wifi":
      if (tone === "no") return "there is no Wi-Fi";
      if (tone !== "partly") return undefined;
      return has("unreliable")
        ? "Wi-Fi is unreliable"
        : "Wi-Fi is on weekdays only";
    case "outlets":
      if (tone === "no") return "there are no outlets";
      return tone === "partly" ? "there are few outlets" : undefined;
    case "bathroom":
      if (has("no")) return "there is no bathroom";
      return has("customers_only")
        ? "the bathroom is for customers only"
        : undefined;
    case "food":
      return has("none") ? "there is no food" : undefined;
    default:
      return undefined;
  }
}

/** The bad points, the most useful to know first. */
const BAD_ORDER: readonly FactSubject[] = [
  "laptop",
  "crowding",
  "seating",
  "noise",
  "wifi",
  "outlets",
  "bathroom",
  "food",
];

/** The time limit beside what is said about laptops, never one side of it. */
function withTimeLimit(known: Known, bad: readonly Part[]): Part[] {
  const limit = known.get("time_limit_minutes");
  const laptop = known.get("laptop");
  if (!limit || limit.varies || laptop?.varies || laptop?.tone === "no") {
    return [...bad];
  }
  const minutes = `${String(limit.values[0])}-minute`;
  // One limit, said once, with its length.
  const same = bad.findIndex(
    ({ words }) => words === "there is a laptop time limit",
  );
  if (same < 0) {
    const words = `there is a ${minutes} time limit`;
    return [...bad, { words, fact: limit }];
  }
  const words = `there is a ${minutes} laptop time limit`;
  return bad.flatMap((one, i) =>
    i === same
      ? [
          { words, fact: one.fact },
          { words, fact: limit },
        ]
      : [one],
  );
}

/** What sources disagree on, in the order of the facts. */
function disputes(facts: readonly SummaryFact[]): Part[] {
  const laptops = facts.find((fact) => fact.subject === "laptop");
  const wifi = facts.find((fact) => fact.subject === "wifi");
  return facts.flatMap((fact) => {
    const { subject, varies, values } = fact;
    // Bright beside dim: said only when no other vibe speaks for the subject.
    if (subject === "vibe") {
      return toldVibes(values).length === 0
        ? [{ words: "lighting", fact }]
        : [];
    }
    if (!varies) return [];
    // A password says there is Wi-Fi, so not beside "no" or a dispute.
    if (subject === "wifi_password_required") {
      if (wifi?.varies || wifi?.tone === "no") return [];
    }
    if (subject === "time_limit_minutes") {
      return laptops?.varies || laptops?.tone === "no"
        ? []
        : [{ words: "the time limit", fact }];
    }
    const label = fact.label.replace(/^Reports vary on /, "");
    return [{ words: label, fact }];
  });
}

/** Sentence 3: bad points, disagreements, busy times and when to go. */
function toKnowSentence(
  known: Known,
  facts: readonly SummaryFact[],
): Sentence | null {
  const bad = withTimeLimit(
    known,
    BAD_ORDER.flatMap((subject) => part(agreed(known, subject), badClause)),
  );
  const busy = part(agreed(known, "crowding"), ({ values }) =>
    values.includes("busy") && !values.includes("packed")
      ? "it is often busy"
      : undefined,
  );
  const time = part(known.get("best_times"), ({ values }) => {
    const [first] = sayable(values).filter((text) => !PRAISE.test(text));
    return first === undefined ? undefined : `when to go: ${first}`;
  });

  // Each item is one thing to know; a limit and its length are one item.
  const items: Part[][] = [];
  for (const one of bad) {
    const last = items.at(-1);
    if (last && last[0]!.words === one.words) last.push(one);
    else items.push([one]);
  }
  const vary = disputes(facts).slice(
    0,
    Math.max(0, MAX_TO_KNOW - items.length),
  );
  if (vary.length > 0) {
    const words = `reports vary on ${listed(wordsOf(vary))}`;
    items.push(vary.map((one) => ({ words, fact: one.fact })));
  }
  items.push(...[busy, time].filter((item) => item.length > 0));

  // Two disputed subjects fill both places.
  const room = MAX_TO_KNOW - Math.max(0, vary.length - 1);
  for (let count = Math.min(room, items.length); count > 0; count--) {
    const kept = items.slice(0, count);
    const clauses = kept.map((item) => item[0]!.words);
    const joined = clauses.reduce(
      (text, clause) =>
        `${text}${clause.startsWith("when to go") ? "; " : ", and "}${clause}`,
    );
    const sentence = toSentence(joined, kept.flat());
    if ([...sentence.text].length <= MAX_SENTENCE) return sentence;
  }
  return null;
}

/** Said only when sentences 1 and 2 have nothing: the other facts. */
function otherSentence(noun: string, known: Known): Sentence | null {
  const is = [
    ...part(agreed(known, "crowding"), (fact) =>
      fact.values.some((value) => value === "busy" || value === "packed")
        ? undefined
        : valueWords(fact, fact.values.at(-1)),
    ),
    ...part(agreed(known, "open_late"), (fact) => valueWords(fact)),
  ];
  const has = [
    ...part(agreed(known, "noise"), ({ tone }) =>
      tone === "partly" ? lower(WORDING.quiet.partly) : undefined,
    ),
    ...amenities(known),
    // A password says there is Wi-Fi, so only when nothing else is known of it.
    ...(known.has("wifi")
      ? []
      : part(agreed(known, "wifi_password_required"), ({ values }) =>
          values[0] ? "a Wi-Fi password" : "no Wi-Fi password",
        )),
    ...part(agreed(known, "food"), ({ values }) => {
      const menu = values.at(-1);
      if (menu === "pastries") return "pastries";
      if (menu === "light_menu") return "a light menu";
      return menu === "full_menu" ? "a full menu" : undefined;
    }),
    ...part(agreed(known, "price"), (fact) => valueWords(fact)),
    ...part(agreed(known, "bathroom"), ({ values }) =>
      values[0] === "yes" ? "a bathroom" : undefined,
    ),
  ];
  return fitted([...is, ...has], (kept) => {
    const are = wordsOf(kept.slice(0, is.length));
    const have = wordsOf(kept.slice(is.length));
    const that = are.length > 0 ? ` that is ${listed(are)}` : "";
    const withs =
      have.length > 0
        ? `${are.length > 0 ? "," : ""} with ${listed(have)}`
        : "";
    return `a ${noun}${that}${withs}`;
  });
}

/**
 * One to three sentences about a cafe from its facts: what kind of place, what
 * it is good for and what to know. Empty when no fact can be worded. The noun
 * comes from the category and is never a sentence alone. The last fallback is
 * "A coffee shop with tips on when to go." (with the cafe's noun).
 */
export function summarySentences(
  cafe: Pick<Cafe, "category">,
  facts: readonly SummaryFact[],
): Sentence[] {
  const noun = nounOf(cafe.category);
  const known: Known = new Map(facts.map((fact) => [fact.subject, fact]));
  const place = placeSentence(noun, known);
  const goodFor = goodForSentence(known);
  const other = place || goodFor ? null : otherSentence(noun, known);
  const sentences = [
    place,
    goodFor,
    other,
    toKnowSentence(known, facts),
  ].filter((sentence) => sentence !== null);
  if (sentences.length > 0) return sentences;

  // A time to go that cannot be repeated is still a tip.
  const time = part(known.get("best_times"), () => "tips on when to go");
  const tips = fitted(time, () => `a ${noun} with tips on when to go`);
  return tips ? [tips] : [];
}

export type CafeOverview =
  | {
      kind: "summary";
      sentences: Sentence[];
      good: Point[];
      bad: Point[];
      liking: Liking;
    }
  | { kind: "not-enough"; known: OverviewFacts["known"] };

/**
 * What the page and the command show for one cafe. Null for an unknown or
 * match-excluded cafe. A "summary" can have `sentences: []` (above the floor,
 * but no value has words), so callers must handle an empty list.
 */
export function cafeOverview(
  data: PublicDataset,
  cafeId: number,
): CafeOverview | null {
  const cafe = data.cafes.find(({ id }) => id === cafeId);
  if (!cafe || cafe.match_exclude !== null) return null;

  const confirmed = data.mentions.filter(
    (mention) => mention.cafe_id === cafe.id && !mention.needs_review,
  );
  const { aboveFloor, points, liking, known } = overviewFacts(cafe, confirmed);
  if (!aboveFloor) return { kind: "not-enough", known };
  return {
    kind: "summary",
    sentences: summarySentences(cafe, cafeFacts(cafe, confirmed)),
    good: points.good,
    bad: points.bad,
    liking: liking!,
  };
}
