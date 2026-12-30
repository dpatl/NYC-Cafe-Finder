// Helpers for the search map tests (task 333). Test only.
import { act, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { expect, vi } from "vitest";
import {
  clickFeature,
  fake,
  loadMap,
  theClusteredSource,
  type FakeMap,
} from "./fake-maplibre";
import type { Theme } from "./design-css";
import { webPath } from "./repo";

/** One cafe as the task's spec gives it, restated. */
export interface SearchMapCafe {
  id: number;
  name: string;
  place: string;
  href: string;
  latitude: number | null;
  longitude: number | null;
  workFriendly: boolean;
}

export interface SearchMapProps {
  cafes: readonly SearchMapCafe[];
  openOnPhone: boolean;
}

/**
 * `SearchMap`, imported by file path so the type-check passes before the
 * component exists. The spec leaves the list's prop name open; `cafes` is the
 * name these tests fix.
 */
export async function loadSearchMap(): Promise<ComponentType<SearchMapProps>> {
  const file = webPath("src", "components", "search", "search-map.tsx");
  const mod = (await import(/* @vite-ignore */ file)) as {
    SearchMap?: unknown;
  };
  if (typeof mod.SearchMap !== "function") {
    throw new Error(
      "Expected web/src/components/search/search-map.tsx to export SearchMap",
    );
  }
  return mod.SearchMap as ComponentType<SearchMapProps>;
}

export function cafe(
  id: number,
  longitude: number | null,
  latitude: number | null,
  rest: Partial<SearchMapCafe> = {},
): SearchMapCafe {
  return {
    id,
    name: `Made-up cafe ${id}`,
    place: `${id} Example St, Brooklyn`,
    href: `/cafes/${id}`,
    latitude,
    longitude,
    workFriendly: false,
    ...rest,
  };
}

// Screen width ---------------------------------------------------------------

/** Tailwind's `lg` breakpoint (64rem) in px. */
export const LG = 1024;

let width = LG;
let theme: Theme = "light";
let reduced = false;
const queries = new Set<{
  update: () => void;
  media: string;
  listening: () => number;
}>();

function lengthPx(value: string, unit: string): number {
  return Number(value) * (unit === "px" ? 1 : 16);
}

/**
 * Answers width queries for the current width and `prefers-color-scheme` for
 * the current theme, and `prefers-reduced-motion` (task 451); other features
 * are "no".
 */
function matches(query: string): boolean {
  const text = query.trim().toLowerCase();
  const negated = /^not all and /.test(text);
  const conditions = [...text.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]!);
  const all = conditions.every((condition) => {
    const old = /^(min|max)-width:\s*([\d.]+)(px|rem|em)$/.exec(condition);
    if (old !== null) {
      const px = lengthPx(old[2]!, old[3]!);
      return old[1] === "min" ? width >= px : width <= px;
    }
    const range = /^width\s*(>=|<=|>|<)\s*([\d.]+)(px|rem|em)$/.exec(condition);
    if (range !== null) {
      const px = lengthPx(range[2]!, range[3]!);
      if (range[1] === ">=") return width >= px;
      if (range[1] === "<=") return width <= px;
      return range[1] === ">" ? width > px : width < px;
    }
    if (condition.includes("width")) {
      throw new Error(`The fake matchMedia cannot read "${query}"`);
    }
    if (condition.startsWith("prefers-reduced-motion")) {
      return condition.includes("no-preference") ? !reduced : reduced;
    }
    const scheme = /^prefers-color-scheme:\s*(light|dark)$/.exec(condition);
    return scheme !== null && scheme[1] === theme;
  });
  return all !== negated;
}

/**
 * Puts a `matchMedia` on `window` (jsdom has none) for a screen this wide, on
 * a device in this theme (task 411).
 */
export function installMatchMedia(px: number, device: Theme = "light"): void {
  width = px;
  theme = device;
  reduced = false;
  queries.clear();
  window.matchMedia = vi.fn((query: string) => {
    const listeners = new Set<(event: unknown) => void>();
    const add = (fn: unknown): void => {
      if (typeof fn === "function") listeners.add(fn as () => void);
    };
    const remove = (fn: unknown): void => {
      listeners.delete(fn as () => void);
    };
    let last = matches(query);
    const list = {
      get matches() {
        return matches(query);
      },
      media: query,
      onchange: null as ((event: unknown) => void) | null,
      addListener: add,
      removeListener: remove,
      addEventListener: (_type: string, fn: unknown) => add(fn),
      removeEventListener: (_type: string, fn: unknown) => remove(fn),
      dispatchEvent: () => true,
    };
    queries.add({
      media: query,
      listening: () => listeners.size + (list.onchange === null ? 0 : 1),
      update() {
        const now = matches(query);
        if (now === last) return;
        last = now;
        const event = { type: "change", matches: now, media: query };
        list.onchange?.(event);
        for (const fn of [...listeners]) fn(event);
      },
    });
    return list;
  }) as unknown as typeof window.matchMedia;
}

/** Turns the phone or drags the window to a new width. */
export async function resizeTo(px: number): Promise<void> {
  await changeDevice(() => (width = px));
}

/** The device goes to this theme, as when a phone goes dark in the evening. */
export async function changeTheme(device: Theme): Promise<void> {
  await changeDevice(() => (theme = device));
}

/** The device's "reduce motion" setting is turned on or off. */
export async function reduceMotion(on: boolean): Promise<void> {
  await changeDevice(() => (reduced = on));
}

/** How many listeners wait for any change of the device. */
export function deviceListeners(): number {
  return [...queries].reduce((sum, { listening }) => sum + listening(), 0);
}

/** How many listeners wait for a change of the device's theme. */
export function themeListeners(): number {
  return [...queries]
    .filter(({ media }) => media.includes("prefers-color-scheme"))
    .reduce((sum, { listening }) => sum + listening(), 0);
}

async function changeDevice(change: () => void): Promise<void> {
  await act(async () => {
    change();
    for (const query of [...queries]) query.update();
    await Promise.resolve();
  });
}

// The map --------------------------------------------------------------------

export function liveMaps(): FakeMap[] {
  return fake.maps.filter((map) => !map.removed);
}

/** The one live map, once the lazy component has made it and it has loaded. */
export async function readyMap(): Promise<FakeMap> {
  await waitFor(() => expect(liveMaps()).toHaveLength(1));
  const map = liveMaps()[0]!;
  await loadMap(map);
  return map;
}

/** Lets a wrongly started lazy map arrive before a test says there is none. */
export async function settle(ms = 100): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

export interface MapFeature {
  type: string;
  geometry: { type: string; coordinates: [number, number] };
  properties: { id: number; name: string; workFriendly: boolean };
}

export function featuresOn(map: FakeMap): MapFeature[] {
  return (theClusteredSource(map).data as { features: MapFeature[] }).features;
}

export function idsOn(map: FakeMap): number[] {
  return featuresOn(map)
    .map((feature) => feature.properties.id)
    .sort((a, b) => a - b);
}

/** Taps the pin of cafe `id`, which must be on the map. */
export async function tapPin(map: FakeMap, id: number): Promise<void> {
  const feature = featuresOn(map).find((f) => f.properties.id === id);
  if (feature === undefined) throw new Error(`No pin for cafe ${id}`);
  await clickFeature({ ...feature, id }, map);
}

// The camera -----------------------------------------------------------------

/** What the map was last asked to show: a box, or a centre and zoom. */
export interface View {
  box: { west: number; south: number; east: number; north: number } | null;
  center: [number, number] | null;
  /** The zoom asked for, or the highest zoom a box may be shown at. */
  zoom: number | null;
  padding: unknown;
}

function pair(value: unknown): [number, number] {
  if (Array.isArray(value)) return [Number(value[0]), Number(value[1])];
  const point = value as { lng?: number; lon?: number; lat?: number };
  return [Number(point.lng ?? point.lon), Number(point.lat)];
}

function boxOf(value: unknown): View["box"] {
  const given =
    value !== null && typeof value === "object" && "sw" in value
      ? [value.sw, (value as { ne?: unknown }).ne]
      : (value as unknown[]);
  const [sw, ne] =
    given.length === 4 ? [given.slice(0, 2), given.slice(2)] : given;
  const [west, south] = pair(sw);
  const [east, north] = pair(ne);
  return { west, south, east, north };
}

type Options = Record<string, unknown>;

function boxView(bounds: unknown, options: Options): View {
  return {
    box: boxOf(bounds),
    center: null,
    zoom: typeof options.maxZoom === "number" ? options.maxZoom : null,
    padding: options.padding,
  };
}

function pointView(options: Options, before: View): View {
  return {
    box: null,
    center: options.center === undefined ? before.center : pair(options.center),
    zoom: typeof options.zoom === "number" ? options.zoom : before.zoom,
    padding: options.padding,
  };
}

/** The view after the constructor's options and every camera call so far. */
export function viewOf(map: FakeMap): View {
  const none: View = { box: null, center: null, zoom: null, padding: null };
  const { options } = map;
  let view =
    options.bounds === undefined
      ? pointView(options, none)
      : boxView(options.bounds, (options.fitBoundsOptions ?? {}) as Options);
  for (const { method, args } of map.cameraCalls()) {
    if (method === "fitBounds")
      view = boxView(args[0], (args[1] ?? {}) as Options);
    else if (method === "zoomTo") view = pointView({ zoom: args[0] }, view);
    else view = pointView((args[0] ?? {}) as Options, view);
  }
  return view;
}

type Point = readonly [lng: number, lat: number];

/** About 100 m: a fitted box may be a little loose, not all of the city. */
const SLACK = 0.001;

/** The map shows exactly the box of `points`, padded, at zoom 15 or less. */
export function expectFittedTo(map: FakeMap, points: readonly Point[]): void {
  const view = viewOf(map);
  expect(view.box, "a view fitted to bounds").not.toBeNull();
  const box = view.box!;
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  const sides = [
    Math.min(...lngs) - box.west,
    Math.min(...lats) - box.south,
    box.east - Math.max(...lngs),
    box.north - Math.max(...lats),
  ];
  for (const side of sides) {
    expect(side, JSON.stringify(box)).toBeGreaterThanOrEqual(-1e-9);
    expect(side, JSON.stringify(box)).toBeLessThanOrEqual(SLACK);
  }
  expect(view.zoom, "maxZoom of the fit").not.toBeNull();
  expect(view.zoom!).toBeLessThanOrEqual(15);
  const paddings =
    typeof view.padding === "number"
      ? [view.padding]
      : ["top", "right", "bottom", "left"].map(
          (side) =>
            (view.padding as Record<string, number> | undefined)?.[side],
        );
  for (const padding of paddings) {
    expect(padding, "padding of about 40px").toBeGreaterThanOrEqual(30);
    expect(padding, "padding of about 40px").toBeLessThanOrEqual(50);
  }
}

/** The map is centred on one place, close in but at zoom 15 or less. */
export function expectCentredOn(map: FakeMap, [lng, lat]: Point): void {
  const view = viewOf(map);
  const [x, y] =
    view.box === null
      ? view.center!
      : [
          (view.box.west + view.box.east) / 2,
          (view.box.south + view.box.north) / 2,
        ];
  expect(x).toBeCloseTo(lng, 4);
  expect(y).toBeCloseTo(lat, 4);
  if (view.box !== null) {
    expect(view.box.east - view.box.west).toBeLessThanOrEqual(2 * SLACK);
    expect(view.box.north - view.box.south).toBeLessThanOrEqual(2 * SLACK);
  }
  expect(view.zoom, "a zoom, or a maxZoom for the box").not.toBeNull();
  expect(view.zoom!).toBeLessThanOrEqual(15);
  expect(view.zoom!, "close enough to see one cafe").toBeGreaterThanOrEqual(12);
}

/** The map shows all of NYC. */
export function expectAllOfNyc(map: FakeMap): void {
  const { box } = viewOf(map);
  expect(box, "a view fitted to NYC").not.toBeNull();
  expect(Math.abs(box!.west - -74.26)).toBeLessThan(0.1);
  expect(Math.abs(box!.south - 40.49)).toBeLessThan(0.1);
  expect(Math.abs(box!.east - -73.7)).toBeLessThan(0.1);
  expect(Math.abs(box!.north - 40.92)).toBeLessThan(0.1);
}

// Tap targets ----------------------------------------------------------------

/**
 * The height in px that an element's own phone classes promise (`min-h-11`,
 * `h-12`, `size-11`, `min-h-[44px]`), or 0. `--spacing` is 0.25rem.
 */
export function promisedHeight(element: Element): number {
  const sizes = [...element.classList].map((name) => {
    const match =
      /^(?:min-h|h|size)-(?:(\d+(?:\.\d+)?)|\[([\d.]+)(px|rem)\])$/.exec(name);
    if (match === null) return 0;
    if (match[1] !== undefined) return Number(match[1]) * 4;
    return Number(match[2]) * (match[3] === "rem" ? 16 : 1);
  });
  return Math.max(0, ...sizes);
}
