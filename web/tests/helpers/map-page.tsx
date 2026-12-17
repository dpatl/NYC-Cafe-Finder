// Helpers for the `/map` page tests (task 174). Test only.
//
// The page loads `PublicMap` with `next/dynamic` (`ssr: false`), so the tests
// replace `next/dynamic` (and, in case of a direct import, the component
// module itself) with `RecordingMap`, a stub that records the props it gets
// and renders a placeholder. The record lives on `globalThis`, so it survives
// `vi.resetModules()` (a fresh page import gets the same record).
import { createElement, type ReactElement } from "react";
import { webPath } from "./repo";

export interface RecordedMapProps {
  geojson: {
    type: string;
    features: Array<{
      type: string;
      geometry: { type: string; coordinates: number[] };
      properties: { id: number; name: string; workFriendly: boolean };
    }>;
  };
  selectedId: number | null;
  onSelectHref: (id: number) => string;
}

interface MapRecord {
  props: RecordedMapProps[];
  dynamicOptions: unknown[];
}

const KEY = "__task174MapRecord";

export function mapRecord(): MapRecord {
  const store = globalThis as unknown as Record<string, MapRecord | undefined>;
  store[KEY] ??= { props: [], dynamicOptions: [] };
  return store[KEY];
}

/** Forgets the recorded props (not the `dynamic()` options: those are
 * recorded once, when the module calling `dynamic()` is first loaded). */
export function resetMapRecord(): void {
  mapRecord().props.length = 0;
}

/** The props of the last PublicMap rendered, or undefined if none was. */
export function lastMapProps(): RecordedMapProps | undefined {
  return mapRecord().props.at(-1);
}

/** Stands in for `PublicMap`: records its props, renders a placeholder. */
export function RecordingMap(props: RecordedMapProps): ReactElement {
  mapRecord().props.push(props);
  return createElement("div", {
    "data-testid": "public-map",
    "data-features": String(props.geojson?.features?.length ?? -1),
  });
}

/** The `next/dynamic` replacement: records the options, returns the stub. */
export const dynamicModule = {
  __esModule: true,
  default: (_loader: unknown, options?: unknown) => {
    mapRecord().dynamicOptions.push(options);
    return RecordingMap;
  },
};

export const publicMapModule = {
  PublicMap: RecordingMap,
  NO_WEBGL_MESSAGE: "The map needs WebGL, which this browser does not have.",
};

export type SearchParams = Record<string, string | string[] | undefined>;
type MapPage = (props: {
  searchParams: Promise<SearchParams>;
}) => Promise<ReactElement> | ReactElement;

export const MAP_PAGE_FILE = webPath("src", "app", "map", "page.tsx");

/**
 * The `/map` page module as a newly started server would load it. Imported
 * by file path so the type-check passes before the page exists.
 */
export async function loadMapPage(): Promise<{
  default: MapPage;
  dynamic?: unknown;
}> {
  const mod = (await import(/* @vite-ignore */ MAP_PAGE_FILE)) as {
    default: unknown;
    dynamic?: unknown;
  };
  if (typeof mod.default !== "function") {
    throw new Error("Expected web/src/app/map/page.tsx to export a page");
  }
  return mod as { default: MapPage; dynamic?: unknown };
}

/** Renders `/map` with `params` and returns the element to render. */
export async function mapElement(params: SearchParams): Promise<ReactElement> {
  const page = (await loadMapPage()).default;
  return await page({ searchParams: Promise.resolve(params) });
}

/** Whitespace collapsed, so text split across elements still matches. */
export function bodyText(): string {
  return (document.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function hrefs(): string[] {
  return Array.from(document.querySelectorAll("a[href]")).map(
    (a) => a.getAttribute("href") ?? "",
  );
}

/** Links whose visible text matches `pattern`. */
export function linksByText(pattern: RegExp): HTMLAnchorElement[] {
  return Array.from(document.querySelectorAll("a")).filter((a) =>
    pattern.test(
      `${a.textContent ?? ""} ${a.getAttribute("aria-label") ?? ""}`.replace(
        /\s+/g,
        " ",
      ),
    ),
  );
}

/** The one show-all / work-friendly-only toggle link. */
export function toggleLink(): HTMLAnchorElement {
  const found = linksByText(/show all|work-friendly only/i);
  if (found.length !== 1) {
    throw new Error(
      `Expected one toggle link ("Show all N cafes" or "Show work-friendly only"), found ${found.length}`,
    );
  }
  return found[0]!;
}

/** The detail panel's close link (text "Close", any case), or undefined. */
export function closeLink(): HTMLAnchorElement | undefined {
  const found = linksByText(/\bclose\b/i);
  if (found.length > 1) {
    throw new Error(`Expected at most one close link, found ${found.length}`);
  }
  return found[0];
}
