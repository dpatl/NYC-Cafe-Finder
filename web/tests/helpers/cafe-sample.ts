// Task 106: real cafe rows for the list-page tests, and small helpers that do
// not depend on choices the implementer has yet to make.
//
// REAL_CAFES was read from the live `cafes` table on 2026-12-08 with read-only
// selects (the Supabase MCP tool; nothing was written). The rows were picked
// for being awkward, not for being typical:
// - the four rows whose name contains "parad" in any case (criterion 3);
// - accented and curly-quote names, an ampersand, brackets, a hash;
// - the longest name (76 characters) and the shortest (2);
// - three cafes all called "Dunkin'" (442 rows share that name in the table);
// - case twins of fixture rows ("787 Coffee", "Barnes & Noble Cafe");
// - a null address, a null borough, a double space inside an address;
// - an exclude reason holding an apostrophe, and one holding quotes.
// Cafe names and street addresses are public business listings; no personal
// data is here. The long tracking links of the three Dunkin' rows were
// replaced with null; every other value is as stored.
import type { Cafe, Dataset, Mention } from "../../src/lib/data/types";

const DOHMH = "nyc_dohmh_inspections";
const OVERTURE = "overture";

function real(
  row: Pick<Cafe, "id" | "name" | "address" | "borough" | "zipcode"> &
    Partial<Cafe>,
): Cafe {
  return {
    chain: null,
    category: null,
    work_friendly: null,
    match_exclude: null,
    match_exclude_reason: null,
    source: OVERTURE,
    website: null,
    is_airport: false,
    latitude: null,
    longitude: null,
    ...row,
  };
}

export const REAL_CAFES: readonly Cafe[] = [
  real({
    id: 138,
    name: "BARNES & NOBLE CAFE",
    chain: "Barnes & Noble Cafe",
    address: "555 5 AVENUE",
    borough: "Manhattan",
    zipcode: "10017",
    category: "coffee",
    source: DOHMH,
  }),
  real({
    id: 400,
    name: "CAFFE PARADISO",
    address: "202 ELIZABETH STREET",
    borough: "Manhattan",
    zipcode: "10012",
    category: "coffee",
    source: DOHMH,
  }),
  real({
    id: 407,
    name: "CAFFEINE UNDERGROUND",
    address: "447 CENTRAL AVE",
    borough: null,
    zipcode: "07307",
    category: "coffee",
    source: DOHMH,
  }),
  real({
    id: 433,
    name: "CHA &",
    address: "355 GRAND STREET",
    borough: "Manhattan",
    zipcode: "10002",
    category: "tea",
    source: DOHMH,
  }),
  real({
    id: 593,
    name: "DAWN’S TIL DUSK",
    address: "33 MAIN STREET",
    borough: "Brooklyn",
    zipcode: "11201",
    category: "coffee",
    source: DOHMH,
    website: "dawnstildusk.com",
  }),
  real({
    id: 1102,
    name: "LA NAZIONALE SOCCER CLUB",
    address: "80-13 MYRTLE AVENUE",
    borough: "Queens",
    zipcode: "11385",
    category: "coffee",
    match_exclude: "not_a_cafe",
    match_exclude_reason: "members' soccer club",
    source: DOHMH,
  }),
  real({
    id: 1116,
    name: "L'AVION CAFÉ",
    address: "338 EAST 92 STREET",
    borough: "Manhattan",
    zipcode: "10128",
    category: "coffee",
    source: DOHMH,
  }),
  real({
    id: 1707,
    name: "STARBUCKS (Fordham University)",
    chain: "Starbucks",
    address: "441 EAST FORDHAM ROAD",
    borough: "Bronx",
    zipcode: "10458",
    category: "coffee",
    work_friendly: true,
    source: DOHMH,
  }),
  real({
    id: 1830,
    name: "STARBUCKS #7358",
    chain: "Starbucks",
    address: "50 COURT STREET",
    borough: "Brooklyn",
    zipcode: "11201",
    category: "coffee",
    work_friendly: true,
    source: DOHMH,
    website: "starbucks.com/store-locator/store/13498",
  }),
  real({
    id: 2217,
    name: "BAMcafé",
    address: "30 Lafayette Ave",
    borough: "Brooklyn",
    zipcode: "11217",
    website: "bamcafe.square.site",
  }),
  real({
    id: 2222,
    name: "Dunkin'",
    address: "8924 3rd Ave",
    borough: "Brooklyn",
    zipcode: "11209-5706",
  }),
  real({
    id: 2223,
    name: "Dunkin'",
    address: "610 Utica Ave",
    borough: "Brooklyn",
    zipcode: "11203-1917",
  }),
  real({
    id: 2237,
    name: "Dunkin'",
    address: "1752 Shore Pkwy BJs Wholesale Club",
    borough: "Brooklyn",
    zipcode: "11214",
  }),
  real({
    id: 2243,
    name: "Sorrento Espresso Bar",
    address: null,
    borough: "Brooklyn",
    zipcode: "11214",
  }),
  real({
    id: 2273,
    name: "Café Brume",
    address: "80 Montague St",
    borough: "Brooklyn",
    zipcode: "11201",
    website: "brume.nyc",
  }),
  real({
    id: 2297,
    name: "Cha-an",
    address: "230 E 9th St  Fl 2",
    borough: "Manhattan",
    zipcode: "10003-7503",
    website: "chaanteahouse.com",
  }),
  real({
    id: 2399,
    name: "787 Coffee",
    address: "66 Pearl St",
    borough: "Manhattan",
    zipcode: "10004-2397",
    website: "coffeeshops.787coffee.com",
  }),
  real({
    id: 2541,
    name: "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
    address: "7309 3rd Ave",
    borough: "Brooklyn",
    zipcode: "11209",
    website: "cheesecakedivanyc.com",
  }),
  real({
    id: 2597,
    name: "Paradis in the Park",
    address: "Hudson Yards, 524 W 36th St.",
    borough: "Manhattan",
    zipcode: "10018",
  }),
  real({
    id: 3397,
    name: "Paradis To Go",
    address: "114 4th Ave",
    borough: "Manhattan",
    zipcode: "10003-5232",
    website: "paradistogo.com",
  }),
  real({
    id: 3625,
    name: "Cafe Paradiso",
    address: "144 W 65th St",
    borough: "Manhattan",
    zipcode: "10023",
    website: "cafeparadisonyc.com",
  }),
  real({
    id: 3934,
    name: "NA",
    address: "168-68 9th Ave",
    borough: "Queens",
    zipcode: "11357",
    match_exclude: "not_a_cafe",
    match_exclude_reason: "placeholder name 'NA'",
  }),
  real({
    id: 4497,
    name: "Barnes & Noble Cafe",
    address: "97 Warren St",
    borough: "Manhattan",
    zipcode: "10007-1003",
    website: "bn.com",
  }),
];

/** Ids of the real rows whose name contains "parad" in any case. */
export const PARAD_IDS: readonly number[] = [400, 2597, 3397, 3625];

/** What the URL carries: Next's awaited `searchParams`. */
export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The cafe behind a row of `filterCafes(...).rows`. The spec does not fix the
 * row shape, so both a cafe with extra fields and `{ cafe, ... }` are read.
 */
export function cafeOf(row: unknown): Cafe {
  const candidate = row as { cafe?: unknown };
  if (typeof candidate.cafe === "object" && candidate.cafe !== null) {
    return candidate.cafe as Cafe;
  }
  return row as Cafe;
}

export function idsOf(rows: readonly unknown[]): number[] {
  return rows.map((row) => cafeOf(row).id);
}

export function sortedNumbers(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

/** Matched mentions per cafe id. Every mention in a Dataset is live. */
export function mentionCounts(dataset: Dataset): Map<number, number> {
  const counts = new Map<number, number>();
  for (const mention of dataset.mentions) {
    if (mention.cafe_id === null) continue;
    counts.set(mention.cafe_id, (counts.get(mention.cafe_id) ?? 0) + 1);
  }
  return counts;
}

const NAME_ORDERS: readonly ((a: string, b: string) => number)[] = [
  (a, b) => (a < b ? -1 : a > b ? 1 : 0),
  (a, b) => a.localeCompare(b),
  (a, b) => a.localeCompare(b, "en", { sensitivity: "base" }),
  (a, b) => {
    const [x, y] = [a.toLowerCase(), b.toLowerCase()];
    return x < y ? -1 : x > y ? 1 : 0;
  },
];

/**
 * True when the names ascend under a usual ordering. The spec says "then
 * name" without fixing how case is compared, so code-unit order, locale order
 * and case-blind order are all accepted; a jumble is not.
 */
export function namesAscend(names: readonly string[]): boolean {
  return NAME_ORDERS.some((order) =>
    names.every((name, index) => {
      const previous = names[index - 1];
      return previous === undefined || order(previous, name) <= 0;
    }),
  );
}

/** A matched or unmatched live mention with only the fields a test needs. */
export function mentionFor(id: number, cafeId: number | null): Mention {
  return {
    id,
    document_id: 1,
    cafe_id: cafeId,
    raw_name: `mention ${id}`,
    location_hint: null,
    attributes: {},
    sentiment: "positive",
    evidence: null,
    match_score: cafeId === null ? 0 : 100,
    needs_review: cafeId === null,
    match_reasons: {
      rule: cafeId === null ? "review_no_candidates" : "address_match",
    },
    match_candidates: null,
  };
}

const COUNT_LINE =
  /(\d[\d,.\u00a0\u202f]*)\s+of\s+(\d[\d,.\u00a0\u202f]*)\s+cafes(?![a-z])/i;

/**
 * The "N of M cafes" line of the rendered page, as numbers, or null when the
 * page has none. It is read from the smallest element that holds the whole
 * phrase, so text in a neighbouring element cannot run into the numbers.
 */
export function readCountLine(
  root: ParentNode = document,
): { shown: number; all: number } | null {
  let best: string | null = null;
  for (const element of Array.from(root.querySelectorAll("*"))) {
    const text = element.textContent ?? "";
    if (!COUNT_LINE.test(text)) continue;
    if (best === null || text.length < best.length) best = text;
  }
  const match = best === null ? null : COUNT_LINE.exec(best);
  if (!match) return null;
  const number = (text: string | undefined) =>
    Number((text ?? "").replace(/[^\d]/g, ""));
  return { shown: number(match[1]), all: number(match[2]) };
}
