// Task 281: which cafes a search gives, in what order, and what is said about
// each wish. Only confirmed mentions give a verdict: an unconfirmed one may
// belong to another cafe. Unknown is never "no". Pure, client safe, the input
// is not changed.

import type { PublicDataset } from "../public/data";
import { parseSearch, type ParsedSearch, type Wish } from "./parse";
import { cafeInPlaces, normalizeWords } from "./places";

type Cafe = PublicDataset["cafes"][number];
type Mention = PublicDataset["mentions"][number];
type Value = Mention["attributes"][string]["value"];

export type VerdictName = "yes" | "partly" | "no" | "unknown";

export interface Verdict {
  verdict: VerdictName;
  /** The readings are of different classes; the verdict is then "partly". */
  varies: boolean;
  /**
   * The one attribute value behind the verdict. Null when the verdict is
   * unknown, when it comes from work_friendly, or when more than one distinct
   * value is behind it, even of the same class (such as "many" and "some").
   */
  value: Value | null;
}

export interface SearchResult {
  cafe: Cafe;
  tier: 1 | 2 | 3;
  verdicts: Record<Wish, Verdict>;
  score: number;
}

export interface SearchResults {
  parsed: ParsedSearch;
  /** The name words narrowed the cafes. False when they were ignored. */
  textUsed: boolean;
  results: SearchResult[];
  total: number;
  /** Asked-for wishes that are "yes" for none of the matches, on any page. */
  unconfirmed: Wish[];
  page: number;
  pageCount: number;
}

export const PAGE_SIZE = 20;
/** The longest list is this many pages: 200 cafes (task 332). */
export const MAX_PAGES = 10;

type Class = Exclude<VerdictName, "unknown">;
/** The attributes read for a wish, each with the class of its listed values. */
type Rules = ReadonlyArray<readonly [string, ReadonlyMap<unknown, Class>]>;

function classes(yes: Value[], partly: Value[], no: Value[]) {
  return new Map<unknown, Class>([
    ...yes.map((value) => [value, "yes"] as const),
    ...partly.map((value) => [value, "partly"] as const),
    ...no.map((value) => [value, "no"] as const),
  ]);
}

export const RULES: Readonly<Record<Wish, Rules>> = {
  quiet: [["noise", classes(["quiet"], ["moderate"], ["loud"])]],
  outlets: [["outlets", classes(["many", "some"], ["few"], ["none"])]],
  wifi: [
    [
      "wifi",
      classes(["available", "good"], ["weekdays_only", "unreliable"], ["none"]),
    ],
  ],
  laptop: [
    ["laptop_friendly", classes(["yes", true], ["limited"], ["no", false])],
    [
      "laptop_policy",
      classes(
        ["allowed"],
        ["weekends_no_laptops", "time_limit"],
        ["no_laptops"],
      ),
    ],
  ],
  seating: [["seating", classes(["ample"], ["limited"], ["very_limited"])]],
};

const POINTS: Readonly<Record<VerdictName, number>> = {
  yes: 2,
  partly: 1,
  unknown: 0,
  no: -1,
};

function verdictFor(wish: Wish, confirmed: readonly Mention[]): Verdict {
  const found = new Set<Class>();
  const values = new Set<Value>();
  for (const { attributes } of confirmed) {
    for (const [attribute, table] of RULES[wish]) {
      const value = attributes[attribute]?.value;
      const read = table.get(value);
      if (value === undefined || read === undefined) continue;
      found.add(read);
      values.add(value);
    }
  }
  const [first] = found;
  if (first === undefined) {
    return { verdict: "unknown", varies: false, value: null };
  }
  const varies = found.size > 1;
  const [value] = values;
  return {
    verdict: varies ? "partly" : first,
    varies,
    value: !varies && values.size === 1 ? value! : null,
  };
}

/**
 * The verdicts of one cafe from its confirmed mentions, as the search and the
 * public cafe page both say them. With no laptop mention, work_friendly gives
 * the laptop verdict.
 */
export function verdictsFor(
  cafe: Pick<Cafe, "work_friendly">,
  confirmed: readonly Mention[],
): Record<Wish, Verdict> {
  const laptop = verdictFor("laptop", confirmed);
  if (laptop.verdict === "unknown" && cafe.work_friendly !== null) {
    laptop.verdict = cafe.work_friendly ? "yes" : "no";
  }
  return {
    quiet: verdictFor("quiet", confirmed),
    outlets: verdictFor("outlets", confirmed),
    wifi: verdictFor("wifi", confirmed),
    laptop,
    seating: verdictFor("seating", confirmed),
  };
}

/** Every word starts a word of the cafe's name or address. */
export function hasWords(
  cafe: Pick<Cafe, "name" | "address">,
  words: readonly string[],
): boolean {
  const own = normalizeWords(`${cafe.name} ${cafe.address ?? ""}`);
  return words.every((word) => own.some((other) => other.startsWith(word)));
}

/** A name without case and accents. */
export const foldName = (name: string) =>
  name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** All matches of a search, best first, on no pages (task 452). */
export function findCafes(data: PublicDataset, q: string) {
  const parsed = parseSearch(q);

  const eligible = data.cafes.filter(
    (cafe) => cafe.match_exclude === null && cafeInPlaces(cafe, parsed.places),
  );
  const named =
    parsed.text.length > 0
      ? eligible.filter((cafe) => hasWords(cafe, parsed.text))
      : [];
  const textUsed = named.length > 0;

  const ranked = rankCafes(
    textUsed ? named : eligible,
    data.mentions,
    parsed.wishes,
  );

  return {
    parsed,
    textUsed,
    ranked,
    /** Asked-for wishes that are "yes" for none of the matches. */
    unconfirmed: parsed.wishes.filter(
      (wish) =>
        !ranked.some(({ verdicts }) => verdicts[wish].verdict === "yes"),
    ),
  };
}

export function searchCafes(
  data: PublicDataset,
  q: string,
  page: number,
): SearchResults {
  const { parsed, textUsed, ranked, unconfirmed } = findCafes(data, q);
  const total = ranked.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const shown = Math.min(
    Math.max(Math.trunc(page) || 1, 1),
    pageCount,
    MAX_PAGES,
  );
  return {
    parsed,
    textUsed,
    // Every match from the first to the end of page `shown`, not that page alone.
    results: ranked.slice(0, shown * PAGE_SIZE),
    total,
    unconfirmed,
    page: shown,
    pageCount,
  };
}

/** All of `cafes` as results, best first for `wishes`. */
export function rankCafes(
  cafes: readonly Cafe[],
  allMentions: readonly Mention[],
  wishes: readonly Wish[],
): SearchResult[] {
  const mentionsByCafe = new Map<number, Mention[]>();
  for (const mention of allMentions) {
    if (mention.cafe_id === null) continue;
    const known = mentionsByCafe.get(mention.cafe_id);
    if (known) known.push(mention);
    else mentionsByCafe.set(mention.cafe_id, [mention]);
  }

  const ranked = cafes.map((cafe) => {
    const mentions = mentionsByCafe.get(cafe.id) ?? [];
    const confirmed = mentions.filter((mention) => !mention.needs_review);
    const verdicts = verdictsFor(cafe, confirmed);
    const tier: SearchResult["tier"] =
      confirmed.length > 0 || cafe.work_friendly === true
        ? 1
        : mentions.length > 0
          ? 2
          : 3;
    const score = wishes.reduce(
      (sum, wish) => sum + POINTS[verdicts[wish].verdict],
      0,
    );
    return {
      result: { cafe, tier, verdicts, score },
      work: cafe.work_friendly === true ? 1 : 0,
      yes: Object.values(verdicts).filter(({ verdict }) => verdict === "yes")
        .length,
      confirmed: confirmed.length,
      name: foldName(cafe.name),
    };
  });
  ranked.sort(
    (a, b) =>
      a.result.tier - b.result.tier ||
      b.result.score - a.result.score ||
      b.work - a.work ||
      b.yes - a.yes ||
      b.confirmed - a.confirmed ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      a.result.cafe.id - b.result.cafe.id,
  );
  return ranked.map(({ result }) => result);
}
