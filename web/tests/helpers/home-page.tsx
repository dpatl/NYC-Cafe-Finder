// Task 284: opening and reading the home page for its tests
// (tests/home-page.test.tsx, tests/home-page-sweep.test.tsx). Test-only.
//
// The page is opened as Next opens it: an async function that gets
// `searchParams` as a promise. It is found by what a visitor meets (roles,
// names, addresses), never by a component or class name of its own.
import { cleanup, render, within } from "@testing-library/react";
import type { ReactElement } from "react";
import type { Dataset } from "@/lib/data/types";
import type { PublicDataset } from "@/lib/public/data";
import { makeDataset } from "@/lib/data/testing";
import { cafeRow, mentionRow } from "./rows";
import { installMatchMedia } from "./search-map";

export type SearchParams = Record<string, string | string[] | undefined>;

export const EXAMPLE = "quiet cafe with outlets in Williamsburg";
export const H1 = "Find a cafe to work from";
export const NO_SEARCH_HEADING = "Good places to start";
/** What "/" lists on the fixture, in order (task 334). */
export const STARTER_IDS = [611, 20, 417, 1049, 3194, 1201, 739, 2562];

/**
 * The page element, as the server would render it. Task 335: the page has a
 * map that asks `matchMedia` for the width, which jsdom lacks; a test that sets
 * no width gets a phone.
 */
export async function homeElement(params: SearchParams): Promise<ReactElement> {
  if (typeof window.matchMedia !== "function") installMatchMedia(390);
  const page = (await import("@/app/page")).default as unknown as (props: {
    searchParams: Promise<SearchParams>;
  }) => Promise<ReactElement>;
  return await page({ searchParams: Promise.resolve(params) });
}

/** Opens the page in an empty document. */
export async function openHome(
  params: SearchParams | string = {},
): Promise<HTMLElement> {
  cleanup();
  const element = await homeElement(
    typeof params === "string" ? { q: params } : params,
  );
  return render(element).container;
}

/** The query of a link on the home page. Fails for any other address. */
export function homeParams(link: Element): Record<string, string> {
  const url = new URL(link.getAttribute("href") ?? "", "http://home.test/");
  if (url.origin !== "http://home.test" || url.pathname !== "/") {
    throw new Error(`Not a home page link: ${link.outerHTML}`);
  }
  return Object.fromEntries(url.searchParams);
}

export const follow = (link: Element): Promise<HTMLElement> =>
  openHome(homeParams(link));

export const textOf = (element: Element): string =>
  (element.textContent ?? "").replace(/\s+/g, " ").trim();

export function searchInput(root: HTMLElement): HTMLInputElement {
  const inputs = root.querySelectorAll<HTMLInputElement>('input[name="q"]');
  if (inputs.length !== 1) {
    throw new Error(`Expected one input named q, found ${inputs.length}`);
  }
  return inputs[0]!;
}

export interface Item {
  id: number;
  kind: "card" | "row";
  element: HTMLElement;
}

/** The results: the items of the page's one ordered list. */
export function resultItems(root: HTMLElement): Item[] {
  const lists = root.querySelectorAll("ol");
  if (lists.length > 1) throw new Error(`${lists.length} ordered lists`);
  return [...(lists[0]?.children ?? [])].map((element) => {
    const link = element.querySelector('a[href^="/cafes/"]');
    return {
      id: Number(link?.getAttribute("href")?.slice("/cafes/".length)),
      // A card names its cafe in a heading, a row does not (task 282).
      kind: element.querySelector("h3") ? "card" : "row",
      element: element as HTMLElement,
    };
  });
}

export const resultIds = (root: HTMLElement): number[] =>
  resultItems(root).map(({ id }) => id);

/** The links of the chips, in order. None when there is no chip list. */
export function chipLinks(root: HTMLElement): HTMLElement[] {
  const list = within(root).queryByRole("list", { name: "Your filters" });
  return list ? within(list).getAllByRole("link") : [];
}

export const chipLabels = (root: HTMLElement): string[] =>
  chipLinks(root).map(textOf);

/** The text of the h2 that stands above the results. */
export const resultsHeading = (root: HTMLElement): string =>
  [...root.querySelectorAll("h2")].map(textOf).join(" | ");

/** The lines that say a wish is confirmed for none of the cafes. */
export const notConfirmedLines = (root: HTMLElement): string[] =>
  [...root.querySelectorAll("p")]
    .map(textOf)
    .filter((text) => /^No cafe here is confirmed\b/.test(text));

/** The link under the results that lists more of them (task 332). */
export const showMoreLink = (root: HTMLElement): HTMLElement | null =>
  within(root).queryByRole("link", { name: /^show more\b/i });

/** The phone's link to the map, and the one back to the list (task 335). */
export const mapLink = (root: HTMLElement): HTMLElement | null =>
  within(root).queryByRole("link", { name: "Map" });
export const listLink = (root: HTMLElement): HTMLElement | null =>
  within(root).queryByRole("link", { name: "List" });

/** The ids listed at first and after each "Show more", opened as a page. */
export async function listsByShowingMore(
  params: SearchParams | string,
): Promise<number[][]> {
  const lists: number[][] = [];
  let root = await openHome(params);
  for (;;) {
    lists.push(resultIds(root));
    if (lists.length > 50) throw new Error("Show more never ends");
    const more = showMoreLink(root);
    if (more === null) return lists;
    root = await follow(more);
  }
}

/** Public rows as the owner's dataset, which the page reads. */
export function asOwnerDataset({ cafes, mentions }: PublicDataset): Dataset {
  return makeDataset({
    cafes: cafes.map((cafe) => cafeRow(cafe)),
    mentions: mentions.map((mention) => mentionRow(mention)),
    matchReviews: [],
  });
}
