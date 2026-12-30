// Loading the search components for their tests, and reading what a rendered
// part says and how its classes look (tasks 282 and 337). Test-only. Task 452
// removed the parts for the old result cards, rows and chips.
//
// Props assumed: SearchNotes { parsed, textUsed }, as `searchCafes` returns them.
import { existsSync } from "node:fs";
import type { ComponentType } from "react";
import type { ParsedSearch } from "@/lib/search/parse";
import {
  compileCss,
  declarationsFor,
  radiusPx,
  resolveVars,
  rootVariables,
} from "./design-css";
import { readWeb, webPath } from "./repo";
import { searchCafe, type SearchCafe } from "./search-cafes";

export interface NotesProps {
  parsed: ParsedSearch;
  textUsed: boolean;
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
