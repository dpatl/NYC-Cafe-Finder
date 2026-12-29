// Task 282: loading, building and reading the search components for their
// tests (tests/search-chips.test.tsx, tests/search-results.test.tsx).
// Test-only.
//
// Props assumed (the spec names none):
//   SearchChips  { q, chips, textUsed }   chips as `parseSearch(q).chips`
//   SearchNotes  { parsed, textUsed }     both as `searchCafes` returns them
//   ResultCard   { result, wishes }       one of `searchCafes(...).results`,
//   ResultRow    { result, wishes }       and `parsed.wishes`
// Task 337: both are also given `places` (`parsed.places`), so that a
// neighborhood named in the search can come first. A card may take it under
// another name if it is optional; the page's own tests cover the wiring.
import { existsSync } from "node:fs";
import type { ComponentType } from "react";
import type { Chip, ParsedSearch, Wish } from "@/lib/search/parse";
import { neighborhoodOf, type Place } from "@/lib/search/places";
import type { SearchResult, Verdict, VerdictName } from "@/lib/search/search";
import {
  compileCss,
  declarationsFor,
  radiusPx,
  resolveVars,
  rootVariables,
} from "./design-css";
import { readWeb, webPath } from "./repo";
import { searchCafe, type SearchCafe } from "./search-cafes";

export interface ChipsProps {
  q: string;
  chips: Chip[];
  textUsed: boolean;
}
export interface NotesProps {
  parsed: ParsedSearch;
  textUsed: boolean;
}
export interface ItemProps {
  result: SearchResult;
  wishes: Wish[];
  places: Place[];
}

/**
 * A component of src/components/search/. While the file or the export is
 * missing, rendering it throws, so that each test fails by itself.
 */
export async function loadComponent<Props>(
  file: string,
  name: string,
): Promise<ComponentType<Props>> {
  const full = webPath("src", "components", "search", file);
  const loaded = existsSync(full)
    ? ((await import(/* @vite-ignore */ full)) as Record<string, unknown>)
    : {};
  const found = loaded[name];
  if (typeof found === "function") return found as ComponentType<Props>;
  return function Missing(): never {
    throw new Error(
      `Expected web/src/components/search/${file} to export ${name}`,
    );
  };
}

export const WISHES: readonly Wish[] = [
  "quiet",
  "outlets",
  "wifi",
  "laptop",
  "seating",
];

/** The wording list of the spec, typed out by hand. */
export const WORDING: Readonly<
  Record<Wish, Readonly<Record<VerdictName | "varies", string>>>
> = {
  quiet: {
    yes: "Quiet",
    partly: "Moderate noise",
    no: "Loud",
    unknown: "No info on noise",
    varies: "Reports vary on noise",
  },
  outlets: {
    yes: "Outlets",
    partly: "Few outlets",
    no: "No outlets",
    unknown: "No info on outlets",
    varies: "Reports vary on outlets",
  },
  wifi: {
    yes: "Wi-Fi",
    partly: "Limited Wi-Fi",
    no: "No Wi-Fi",
    unknown: "No info on Wi-Fi",
    varies: "Reports vary on Wi-Fi",
  },
  laptop: {
    yes: "Laptop friendly",
    partly: "Laptops limited",
    no: "No laptops",
    unknown: "No info on laptops",
    varies: "Reports vary on laptops",
  },
  seating: {
    yes: "Plenty of seats",
    partly: "Limited seating",
    no: "Very few seats",
    unknown: "No info on seating",
    varies: "Reports vary on seating",
  },
};

export const NO_DETAILS =
  "Mentioned by our sources, with no details on working there yet.";
export const WORK_FRIENDLY = "Work friendly";

export function wordingOf(wish: Wish, { verdict, varies }: Verdict): string {
  return WORDING[wish][varies ? "varies" : verdict];
}

/** "noise", "noise or outlets", "noise, outlets or Wi-Fi". */
export function noInfoLine(unknown: readonly Wish[]): string {
  const names = unknown.map((wish) =>
    WORDING[wish].unknown.replace("No info on ", ""),
  );
  const last = names.pop();
  return `No info on ${names.length > 0 ? `${names.join(", ")} or ` : ""}${last}`;
}

/** A result with every verdict unknown, apart from `known`. */
export function resultOf(
  cafe: Partial<SearchCafe> = {},
  known: Partial<Record<Wish, VerdictName | "varies">> = {},
  tier: SearchResult["tier"] = 1,
): SearchResult {
  const verdict = (wish: Wish): Verdict => {
    const name = known[wish] ?? "unknown";
    return name === "varies"
      ? { verdict: "partly", varies: true, value: null }
      : { verdict: name, varies: false, value: null };
  };
  return {
    cafe: searchCafe(cafe),
    tier,
    verdicts: {
      quiet: verdict("quiet"),
      outlets: verdict("outlets"),
      wifi: verdict("wifi"),
      laptop: verdict("laptop"),
      seating: verdict("seating"),
    },
    score: 0,
  };
}

export interface Run {
  text: string;
  element: Element;
}

/** Each piece of text and the element it is directly in, in page order. */
export function textRuns(root: Element): Run[] {
  const runs: Run[] = [];
  const visit = (element: Element): void => {
    let text = "";
    const flush = () => {
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean !== "") runs.push({ text: clean, element });
      text = "";
    };
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
      else if (node.nodeType === Node.ELEMENT_NODE) {
        flush();
        visit(node as Element);
      }
    }
    flush();
  };
  visit(root);
  return runs;
}

const VOCABULARY: ReadonlySet<string> = new Set([
  ...WISHES.flatMap((wish) => Object.values(WORDING[wish])),
  NO_DETAILS,
  WORK_FRIENDLY,
]);
const isSaid = (text: string) =>
  VOCABULARY.has(text) || text.startsWith("No info on ");

/** What a card or row says: its link, its verdicts in order, and the rest. */
export function readItem(root: Element) {
  const links = [...root.querySelectorAll("a")];
  const runs = textRuns(root).filter(
    ({ element }) => element.closest("a") === null,
  );
  return {
    links,
    said: runs.filter(({ text }) => isSaid(text)),
    /** Everything else: only the place line belongs here. */
    place: runs
      .filter(({ text }) => !isSaid(text))
      .map(({ text }) => text)
      .join(" "),
  };
}

const squeeze = (text: string | null): string =>
  (text ?? "").replace(/\s+/g, " ").trim();

/**
 * The place line of task 337: the neighborhood (one named in the search
 * first), else the borough, then the address. "" when nothing is known.
 */
export function placeLine(
  cafe: SearchCafe,
  places: readonly Place[] = [],
): string {
  const asked = places.filter((place) => place.kind === "neighborhood");
  const area = neighborhoodOf(cafe, asked)?.name ?? squeeze(cafe.borough);
  return [area, squeeze(cafe.address)]
    .filter((part) => part !== "")
    .join(" · ");
}

/** All text and all attribute values: what a reader of the HTML could find. */
export function everythingIn(root: Element): string {
  const values = [...root.querySelectorAll("*")].flatMap((element) =>
    [...element.attributes].map(({ value }) => value),
  );
  return [root.textContent ?? "", ...values].join("\n");
}

/** The utilities of an element that apply without a state such as hover. */
const plainClasses = (element: Element): string[] =>
  [...element.classList].filter((name) => !/:(?![^[(]*[\])])/.test(name));

const selectorOf = (name: string): string =>
  `.${name.replace(/[^\w-]/g, "\\$&")}`;

/** What the plain classes of an element declare in the app's own theme. */
export async function stylesOf(element: Element): Promise<Map<string, string>> {
  const names = plainClasses(element);
  const css = await compileCss(readWeb("src/app/globals.css"), names);
  const variables = rootVariables(css);
  const styles = new Map<string, string>();
  for (const name of names) {
    for (const [prop, value] of declarationsFor(css, selectorOf(name))) {
      if (/^(?:min-height|display|white-space|text-overflow)$/.test(prop)) {
        styles.set(prop, resolveVars(value, variables));
      } else styles.set(prop, value);
    }
  }
  return styles;
}

/** The min height in pixels, or 0 when the element cannot take one. */
export async function minHeightOf(element: Element): Promise<number> {
  const own = await stylesOf(element);
  const minHeight = own.get("min-height");
  if (minHeight === undefined) return 0;
  // An inline box ignores min-height, unless its parent lays it out.
  const display = own.get("display") ?? "inline";
  if (display === "inline" && element.parentElement !== null) {
    const outer = (await stylesOf(element.parentElement)).get("display") ?? "";
    if (!/flex|grid/.test(outer)) return 0;
  }
  return radiusPx(minHeight);
}

/** Classes of the tree that the app's Tailwind theme does not know. */
export async function unknownClasses(root: Element): Promise<string[]> {
  const names = [
    ...new Set(
      [...root.querySelectorAll("*")].flatMap((each) => [...each.classList]),
    ),
  ].filter((name) => !/^lucide(?:-|$)/.test(name));
  const css = await compileCss(readWeb("src/app/globals.css"), names);
  return names.filter((name) => !css.includes(selectorOf(name)));
}

/**
 * True when text in `element` can go on to a next line: nothing from it up to
 * `root` keeps it on one line or cuts it.
 */
export async function wraps(element: Element, root: Element): Promise<boolean> {
  for (
    let each: Element | null = element;
    each !== null && each !== root;
    each = each.parentElement
  ) {
    const styles = await stylesOf(each);
    if (/^(?:nowrap|pre)$/.test(styles.get("white-space") ?? "")) return false;
    if (styles.has("text-overflow")) return false;
    if (styles.has("-webkit-line-clamp")) return false;
  }
  return true;
}

/**
 * Real `cafes` rows (read-only select, 2026-12-28, not excluded): the longest
 * and shortest names, the longest addresses, quotes, "&", accents, CJK, a
 * double space, an address naming its borough, and a null address or borough.
 */
export const ODD_CAFES: readonly SearchCafe[] = (
  [
    [
      2541,
      "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
      "7309 3rd Ave",
      "Brooklyn",
    ],
    [
      1156,
      "LICENSE TO CHILL / JOE MERCHANT'S COFFEE & PROVISIONS",
      "560 7 AVENUE",
      "Manhattan",
    ],
    [1335, "N25", "135-37 40 ROAD", "Queens"],
    [2615, "茶水站", "47-16 Bell Blvd", "Queens"],
    [3006, "灵魂密室", "32-17 College Point Blvd", "Queens"],
    [722, 'ESPRESSO BAR ,,TIGER"', "145 EAST 27 STREET", "Manhattan"],
    [
      4141,
      'Ninja Bubble Tea "Williamsburg Brooklyn"',
      "265 Graham Ave",
      "Brooklyn",
    ],
    [
      4609,
      "NYC Manhattan Chinatown -  紐約 華埠 唐人街",
      "Mott & Bayard Streets",
      "Manhattan",
    ],
    [2483, "Wafels & Dinges", "6th Avenue &, W 42nd St", "Manhattan"],
    [2400, "Isadora’s Cafe", "16 E 52nd St", "Manhattan"],
    [4429, "Kávé Espresso Bar", "1087 Flushing Ave Apt 121", "Brooklyn"],
    [2631, "Càphê Đen", "134-16 36th Rd", "Queens"],
    [4458, "El Rincón  Naranjaleño", "103-18 Roosevelt Ave", "Queens"],
    [
      4143,
      "Starbucks",
      "HMS Host - Terminal one JFK Airport Buil, Central Terminal Area",
      "Queens",
    ],
    [
      4321,
      "Starbucks",
      "378 Avenue Of The Americas (6th & Wave, Rly (Waverly Place))",
      "Manhattan",
    ],
    [115, "AURA CAFE", "37-04 QUEENS BOULEVARD", "Queens"],
    [3676, "Pueblo Querido Coffee Roasters Café de Colombia", null, "Queens"],
    [163, "BIRCH COFFEE", "8 SPRUCE ST", null],
  ] as const
).map(([id, name, address, borough]) =>
  searchCafe({ id, name, address, borough }),
);
