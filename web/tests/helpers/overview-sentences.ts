// Task 381: reads the summary sentences back into facts, for
// src/lib/public/cafe-overview-sentences.test.ts. Test-only.
//
// It knows the word lists of `cafe-summary.ts` (the spec says to reuse them)
// and no sentence: which facts are worded, not how they are joined. "Good for
// working" may be said in any words with "work", "working" or "laptop".
import type { PublicDataset } from "../../src/lib/public/data";

type Mention = PublicDataset["mentions"][number];

/**
 * Menu items and times to go as stored, read from `cafe_mentions` with a
 * read-only select on 2026-12-29: the shortest and longest, with accents,
 * signs, digits and capitals, repeats that differ in case, items inside other
 * items, and one-word items that are also in the place noun. They are names of
 * dishes: no cafe, quote, person or id is included.
 */
export const LIVE_ITEMS = [
  "Coffee",
  "coffee",
  "Matcha",
  "matcha",
  "matcha latte",
  "Matcha Latte",
  "Iced matcha latte",
  "matchas",
  "Sake",
  "Okinawa",
  "Black Orange",
  "Pastries",
  "baked goods",
  "creative lattes",
  "Honey Oat Latte",
  "light-roast single origins",
  "Cappuccino with oat milk",
  "coconut water with egg cream",
  "chunky chocolate chip cookies",
  "vanilla latte with oat milk",
  "bacon egg and cheese bagel",
  "Cold Brew & Yuzu",
  "Kotor Café",
  "einspänner latte",
  "gf focaccia sandwiches",
  "hot espresso poured over cold gelato",
  "Colombia Huila single-origin espresso",
] as const;
export const LIVE_TIMES = [
  "avoid 12-3 pm weekdays, 10-4 weekends",
  "before 9am",
  "early",
  "early, for a good table",
  "mornings and early afternoons",
  "quiet weekday mornings",
  "right at opening",
  "Tuesday through Thursday",
  "weekday afternoons",
  "weekdays",
] as const;

export const subjectOf = (attribute: string) =>
  attribute.startsWith("laptop_") ? "laptop" : attribute;

/** What may follow "reports vary on", and the subject it is about. */
const TOPICS: ReadonlyArray<readonly [string, string]> = [
  ["a Wi-Fi password", "wifi_password_required"],
  ["how busy it gets", "crowding"],
  ["late opening", "open_late"],
  ["time limit", "time_limit_minutes"],
  ["bathroom", "bathroom"],
  ["lighting", "vibe"],
  ["laptops", "laptop"],
  ["outlets", "outlets"],
  ["seating", "seating"],
  ["prices", "price"],
  ["Wi-Fi", "wifi"],
  ["noise", "noise"],
  ["food", "food"],
];
const TOPIC = `(?:the )?(?:${TOPICS.map(([words]) => words).join("|")})\\b`;
const VARY = new RegExp(
  `reports vary on ${TOPIC}(?:(?:, and |, | and )${TOPIC})*`,
  "gi",
);
const PLACE =
  /\b(?:coffee shop|bubble tea shop|tea shop|bakery|bagel and donut shop|matcha cafe|juice bar|cafe)\b(?!\p{M})/giu;
const PASSWORD =
  /(?:wi-?fi (?:needs|requires) (?:a|no) password|(?:no |a )?(?:wi-?fi )?password(?: (?:needed|required))?(?: for (?:the )?wi-?fi)?)/gi;

/** Words that show a subject is spoken of, whatever is said about it. */
const SUBJECTS: Readonly<Record<string, RegExp>> = {
  laptop: /laptop|\bwork(?:ing)?\b|(?<!minute )time limit/i,
  time_limit_minutes: /\d+[- ]minute/i,
  wifi: /wi-?fi/i,
  outlets: /\boutlets?\b/i,
  noise: /\b(?:quiet|noise|noisy|loud)\b/i,
  seating: /\b(?:seats?|seating)\b/i,
  crowding: /\b(?:busy|crowded|crowds?|packed)\b/i,
  bathroom: /bathroom/i,
  food: /\bfood\b|pastries|\bmenu\b/i,
  price: /\bprices?\b/i,
  open_late: /\blate\b/i,
  what_to_order: /what to (?:order|eat|drink)/i,
  best_times: /when to go/i,
  seating_types:
    /counter stools|communal table|small tables|couches|outdoor tables|booths/i,
  vibe: /\b(?:cozy|minimal|bright|dim|aesthetic|study|studying|social|plants|music|historic)\b/i,
};

/** Words that are true only of a mention holding one of the values. */
type Claim = readonly [
  words: RegExp,
  attributes: readonly string[],
  ...values: unknown[],
];
const LAPTOP = ["laptop_friendly", "laptop_policy"];
const CLAIMS: readonly Claim[] = [
  [/\bcozy\b/gi, ["vibe"], "cozy"],
  [/\bminimal\b/gi, ["vibe"], "minimal"],
  [/\bbright\b/gi, ["vibe"], "bright"],
  [/\bdim\b/gi, ["vibe"], "dim"],
  [/\baesthetic\b/gi, ["vibe"], "aesthetic"],
  [/\bstudy(?:ing)?\b/gi, ["vibe"], "study"],
  [/\bsocial\b/gi, ["vibe"], "social"],
  [/\bplants\b/gi, ["vibe"], "plants"],
  [/\bmusic\b/gi, ["vibe"], "music"],
  [/\bhistoric\b/gi, ["vibe"], "historic"],
  [/counter stools/gi, ["seating_types"], "bar"],
  [/communal table/gi, ["seating_types"], "communal_table"],
  [/small tables/gi, ["seating_types"], "small_tables"],
  [/couches/gi, ["seating_types"], "couches"],
  [/outdoor tables/gi, ["seating_types"], "outdoor"],
  [/booths/gi, ["seating_types"], "booths"],
  [/\bno wi-?fi/gi, ["wifi"], "none"],
  [/\bgood wi-?fi/gi, ["wifi"], "good"],
  [/unreliable/gi, ["wifi"], "unreliable"],
  [/weekdays only|only on weekdays/gi, ["wifi"], "weekdays_only"],
  [/\bno outlets/gi, ["outlets"], "none"],
  [/\bfew outlets/gi, ["outlets"], "few"],
  [/\bsome outlets/gi, ["outlets"], "some"],
  [/\b(?:plenty of|many) outlets/gi, ["outlets"], "many"],
  [/\bquiet\b/gi, ["noise"], "quiet"],
  [/\bmoderate noise/gi, ["noise"], "moderate"],
  [/\b(?:loud|noisy)\b/gi, ["noise"], "loud"],
  [/\bplenty of seats/gi, ["seating"], "ample"],
  [/\blimited seating/gi, ["seating"], "limited"],
  [/\bfew seats/gi, ["seating"], "limited", "very_limited"],
  [/\brarely crowded/gi, ["crowding"], "usually_empty"],
  [/\bmoderately crowded/gi, ["crowding"], "moderate"],
  [/\bbusy\b/gi, ["crowding"], "busy", "packed"],
  [/\bpacked\b/gi, ["crowding"], "packed"],
  [/\bno bathroom/gi, ["bathroom"], "no"],
  [/\bcustomers/gi, ["bathroom"], "customers_only"],
  [/\ba bathroom/gi, ["bathroom"], "yes"],
  [/\bno food/gi, ["food"], "none"],
  [/\bpastries/gi, ["food"], "pastries"],
  [/\blight menu/gi, ["food"], "light_menu"],
  [/\bfull menu/gi, ["food"], "full_menu"],
  [/\blow prices/gi, ["price"], "$"],
  [/\bmid-range prices/gi, ["price"], "$$"],
  [/\bhigh prices/gi, ["price"], "$$$"],
  [/\bnot open late/gi, ["open_late"], false],
  [/(?<!not )\bopen late/gi, ["open_late"], true],
  [/\bwork(?:ing)?\b|laptop[- ]friendly/gi, LAPTOP, "yes", "allowed"],
  // Also what `cafe-summary.ts` says for two different limits together.
  [
    /laptops? (?:are )?limited/gi,
    LAPTOP,
    "limited",
    "time_limit",
    "weekends_no_laptops",
  ],
  [/no laptops on weekends/gi, LAPTOP, "weekends_no_laptops"],
  [/no laptops(?! on weekends)/gi, LAPTOP, "no", "no_laptops"],
];

/** A bad value and how it is said when it is said plainly. */
export const BAD_WORDS: ReadonlyArray<readonly [string, string, RegExp]> = [
  ["wifi", "none", /\bno wi-?fi/i],
  ["wifi", "unreliable", /unreliable wi-?fi|wi-?fi is unreliable/i],
  ["wifi", "weekdays_only", /wi-?fi (?:is )?(?:on weekdays only|only on w)/i],
  ["outlets", "few", /\bfew outlets/i],
  ["outlets", "none", /\bno outlets/i],
  ["noise", "loud", /\b(?:loud|noisy)\b/i],
  ["crowding", "packed", /\bpacked\b/i],
  ["seating", "limited", /limited seating|seating is limited|few seats/i],
  ["seating", "very_limited", /very (?:few|limited) seat/i],
  ["laptop_friendly", "limited", /laptops (?:are )?limited/i],
  ["laptop_friendly", "no", /\bno laptops/i],
  ["laptop_policy", "time_limit", /time limit/i],
  ["laptop_policy", "weekends_no_laptops", /no laptops on weekends/i],
  ["laptop_policy", "no_laptops", /\bno laptops/i],
  ["bathroom", "no", /\bno bathroom/i],
  ["bathroom", "customers_only", /bathroom (?:is )?for customers only/i],
  ["food", "none", /\bno food/i],
];

/** A stored text as `cafe-summary.ts` shows it. */
const shown = (text: string) =>
  text
    .replace(/[\s_\p{Cc}]+/gu, " ")
    .trim()
    .replace(/[.,;:]+$/, "");

const holds = (
  mention: Mention,
  attributes: readonly string[],
  test: (value: unknown) => boolean,
) =>
  attributes.some((key) => {
    const value: unknown = mention.attributes[key]?.value;
    return Array.isArray(value) ? value.some(test) : test(value);
  });

const textsOf = (mention: Mention, key: string): string[] => {
  const value: unknown = mention.attributes[key]?.value;
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list
    .filter((one): one is string => typeof one === "string")
    .map(shown)
    .filter(Boolean);
};

const wholeText = (text: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
    "giu",
  );

export interface Reading {
  /** The text without place nouns, stored texts and "reports vary on ...". */
  own: string;
  /** Every subject spoken of, disputed ones too. */
  subjects: Set<string>;
  /** Subjects said to vary. */
  varying: Set<string>;
  /** Subjects about which something is stated. */
  stated: Set<string>;
  /** Stored items and times that are repeated, in lower case. */
  texts: string[];
  /** Words that no named mention backs. */
  unbacked: string[];
  /** Every claim as often as it is made. */
  claims: string[];
}

/** What one sentence says, checked against the mentions it names. */
export function readSentence(
  text: string,
  confirmed: readonly Mention[],
  mentionIds: readonly number[],
): Reading {
  const named = confirmed.filter(({ id }) => mentionIds.includes(id));
  const stated = new Set<string>();
  const varying = new Set<string>();
  const texts: string[] = [];
  const unbacked: string[] = [];
  const claims: string[] = [];

  let own = text.replace(PLACE, "place");
  const stored = ["what_to_order", "best_times"].flatMap((key) =>
    confirmed.flatMap((mention) =>
      textsOf(mention, key).map((one) => [key, one] as const),
    ),
  );
  stored.sort(([, a], [, b]) => b.length - a.length);
  for (const [key, one] of stored) {
    const pattern = wholeText(one);
    if (!pattern.test(own)) continue;
    own = own.replace(pattern, "◊");
    stated.add(key);
    texts.push(one.toLowerCase());
    const same = (value: string) => value.toLowerCase() === one.toLowerCase();
    if (!named.some((mention) => textsOf(mention, key).some(same))) {
      unbacked.push(one);
    }
  }

  own = own.replace(VARY, (clause) => {
    let rest = clause.replace(/reports vary on /i, "");
    for (const [words, subject] of TOPICS) {
      const without = rest.replace(new RegExp(words, "gi"), "");
      if (without !== rest) varying.add(subject);
      rest = without;
    }
    return "◊";
  });

  if (/password/i.test(own)) stated.add("wifi_password_required");
  const plain = own.replace(PASSWORD, "◊");
  for (const [subject, words] of Object.entries(SUBJECTS)) {
    if (words.test(plain)) stated.add(subject);
  }
  for (const [words, attributes, ...values] of CLAIMS) {
    for (const [said] of plain.matchAll(words)) {
      claims.push(said.toLowerCase());
      if (
        !named.some((one) => holds(one, attributes, (v) => values.includes(v)))
      )
        unbacked.push(said);
    }
  }
  for (const [said, minutes] of plain.matchAll(/(\d+)[- ]minute/gi)) {
    claims.push(said.toLowerCase());
    const same = (value: unknown) => value === Number(minutes);
    if (!named.some((one) => holds(one, ["time_limit_minutes"], same))) {
      unbacked.push(said);
    }
  }
  for (const subject of [...stated, ...varying]) {
    const about = (one: Mention) =>
      Object.keys(one.attributes).some((key) => subjectOf(key) === subject);
    if (!named.some(about)) unbacked.push(subject);
  }
  return {
    own,
    subjects: new Set([...stated, ...varying]),
    varying,
    stated,
    texts,
    unbacked,
    claims,
  };
}
