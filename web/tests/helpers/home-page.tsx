// Opening and reading the home page for its tests. Test-only.
//
// The page is opened as Next opens it: an async function that gets
// `searchParams` as a promise. It is found by what a visitor meets (roles,
// names, addresses) and by the `Sheet` that holds the list, never by a class.
//
// Task 452 (the map-first home) replaced the helpers for the old result cards,
// chips, "Show more" and the "Map" and "List" links.
import { act, cleanup, render, waitFor } from "@testing-library/react";
import {
  isValidElement,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { expect } from "vitest";
import type { Dataset } from "@/lib/data/types";
import { makeDataset } from "@/lib/data/testing";
import { homeCafes, type HomeCafe } from "@/lib/home/home-cafes";
import { matches, readHomeState } from "@/lib/home/home-state";
import type { PublicDataset } from "@/lib/public/data";
import { loadMap, type FakeMap } from "./fake-maplibre";
import { arrivedAt, type Visit } from "./home-navigation";
import { webPath } from "./repo";
import { cafeRow, mentionRow } from "./rows";
import { installMatchMedia, liveMaps } from "./search-map";

export type SearchParams = Record<string, string | string[] | undefined>;

export const EXAMPLE = "quiet cafe in Williamsburg";
export const H1 = "Find a cafe to work from";
/** The opening place of the spec, `[longitude, latitude]`, and its zoom. */
export const OPENING = { center: [-73.989, 40.729], zoom: 15 } as const;

/** The address with these parameters. */
export function addressOf(params: SearchParams): string {
  const query = new URLSearchParams(
    Object.entries(params).flatMap(([name, value]) =>
      [value ?? []].flat().map((each) => [name, each]),
    ),
  ).toString();
  return query === "" ? "/" : `/?${query}`;
}

/** What the server answers, whatever address the browser is at. */
export async function serverElement(
  params: SearchParams,
): Promise<ReactElement> {
  if (typeof window.matchMedia !== "function") installMatchMedia(390);
  const page = (await import("@/app/page")).default as unknown as (props: {
    searchParams: Promise<SearchParams>;
  }) => Promise<ReactElement>;
  return await page({ searchParams: Promise.resolve(params) });
}

/**
 * The page element, as the server would render it, at its own address. The page
 * asks `matchMedia` for the width, which jsdom lacks; a test that sets none
 * gets a phone.
 */
export async function homeElement(
  params: SearchParams,
  history: Visit["history"] = "replace",
): Promise<ReactElement> {
  const element = await serverElement(params);
  arrivedAt(addressOf(params), history);
  return element;
}

const paramsOf = (params: SearchParams | string): SearchParams =>
  typeof params === "string" ? { q: params } : params;

/** Opens the page in an empty document. */
export async function openHome(
  params: SearchParams | string = {},
): Promise<HTMLElement> {
  cleanup();
  return render(await homeElement(paramsOf(params))).container;
}

/** Opens the page, and lets a link or search change it as Next does. */
export async function visitHome(params: SearchParams | string = {}) {
  cleanup();
  const view = render(await homeElement(paramsOf(params)));
  return {
    root: view.container,
    goTo: async (next: SearchParams | string) => {
      const element = await serverElement(paramsOf(next));
      await act(async () => {
        arrivedAt(addressOf(paramsOf(next)), "push");
        view.rerender(element);
      });
    },
  };
}

export const textOf = (element: Element): string =>
  (element.textContent ?? "").replace(/\s+/g, " ").trim();

export function searchInput(root: HTMLElement): HTMLInputElement {
  const inputs = root.querySelectorAll<HTMLInputElement>('input[name="q"]');
  if (inputs.length !== 1) {
    throw new Error(`Expected one input named q, found ${inputs.length}`);
  }
  return inputs[0]!;
}

// The list -------------------------------------------------------------------

/** The `Sheet` with the list. */
export function listSheet(root: ParentNode): HTMLElement {
  const sheets = root.querySelectorAll<HTMLElement>('[data-slot="sheet"]');
  if (sheets.length !== 1) {
    throw new Error(`Expected one sheet with the list, found ${sheets.length}`);
  }
  return sheets[0]!;
}

/** The links of the rows, in order. */
export const rowLinks = (root: ParentNode): HTMLAnchorElement[] => [
  ...listSheet(root).querySelectorAll<HTMLAnchorElement>('a[href^="/cafes/"]'),
];

export const rowIds = (root: ParentNode): number[] =>
  rowLinks(root).map((link) =>
    Number(link.getAttribute("href")!.slice("/cafes/".length)),
  );

/** The text of the sheet without its rows: header, notes, messages, Owner. */
export function aroundRows(root: ParentNode): string {
  const copy = listSheet(root).cloneNode(true) as HTMLElement;
  for (const link of copy.querySelectorAll('a[href^="/cafes/"]')) link.remove();
  return [...copy.querySelectorAll("*")]
    .flatMap((each) => [...each.childNodes])
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The header of the sheet, which also shows at peek. */
export function sheetHeader(root: ParentNode): string {
  const grab = listSheet(root).querySelector('[data-slot="sheet-grab"]');
  if (grab?.parentElement == null) throw new Error("The sheet has no header");
  return textOf(grab.parentElement);
}

/** The numbers in the header: "1,234 cafes" gives [1234]. */
export const headerNumbers = (root: ParentNode): number[] =>
  (sheetHeader(root).match(/\d[\d,]*/g) ?? []).map((text) =>
    Number(text.replaceAll(",", "")),
  );

// What is expected -----------------------------------------------------------

/**
 * All matches of a typed search, best first, on no pages. Task 455: `matches`
 * of lib/home/home-state.ts decides, so a wish filters; before, it only ranked.
 */
export function expectedMatches(data: PublicDataset, q: string): number[] {
  return matches(homeCafes(data), readHomeState({ q })).map(({ id }) => id);
}

const ICONS = [
  ["wifi", "Wi-Fi"],
  ["outlets", "Outlets"],
  ["quiet", "Quiet"],
] as const;

/** What a row says of a cafe, and nothing else. */
export function expectedRow(cafe: HomeCafe): { text: string; icons: string[] } {
  return {
    text: [cafe.name, cafe.area, cafe.summary]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
    icons: ICONS.filter(([wish]) => cafe.wishes?.includes(wish)).map(
      ([, label]) => label,
    ),
  };
}

export function readRow(link: Element): { text: string; icons: string[] } {
  return {
    text: textOf(link),
    icons: [...link.querySelectorAll('[role="img"]')].map(
      (icon) => icon.getAttribute("aria-label") ?? "",
    ),
  };
}

export const homeCafesById = (data: PublicDataset): Map<number, HomeCafe> =>
  new Map(homeCafes(data).map((cafe) => [cafe.id, cafe]));

// HomeView -------------------------------------------------------------------

type HomeViewProps = { selectedId: number | null } & Record<string, unknown>;

/**
 * The page's `HomeView` element (`components/home/home-view.tsx`). Only its
 * name and its `selectedId` are fixed: the seam for the cafe sheet (127).
 */
export async function homeViewOf(
  page: ReactElement,
): Promise<ReactElement<HomeViewProps>> {
  const file = webPath("src", "components", "home", "home-view.tsx");
  const { HomeView } = (await import(/* @vite-ignore */ file)) as {
    HomeView?: ComponentType<HomeViewProps>;
  };
  if (HomeView === undefined) throw new Error(`${file} exports no HomeView`);
  const find = (node: ReactNode): ReactElement<HomeViewProps> | undefined => {
    if (Array.isArray(node)) {
      for (const each of node as ReactNode[]) {
        const found = find(each);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    if (!isValidElement<HomeViewProps & { children?: ReactNode }>(node)) {
      return undefined;
    }
    return node.type === HomeView ? node : find(node.props.children);
  };
  const found = find(page);
  if (found === undefined) throw new Error("The page renders no HomeView");
  return found;
}

// The map --------------------------------------------------------------------

/** The one live map, loaded; also after a link gave the page a new one. */
export async function homeMap(): Promise<FakeMap> {
  await waitFor(() => expect(liveMaps()).toHaveLength(1), { timeout: 5000 });
  const map = liveMaps()[0]!;
  if (!map.loadFired) await loadMap(map);
  return map;
}

// Data -----------------------------------------------------------------------

/** Public rows as the owner's dataset, which the page reads. */
export function asOwnerDataset({ cafes, mentions }: PublicDataset): Dataset {
  return makeDataset({
    cafes: cafes.map((cafe) => cafeRow(cafe)),
    mentions: mentions.map((mention) => mentionRow(mention)),
    matchReviews: [],
  });
}
