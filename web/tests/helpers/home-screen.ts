// The screen of the home page's map tests: a phone or a desktop window, what
// covers the map in it, and a hand that moves the map. Test-only. Task 452
// wrote the first half in home-map.test.tsx; task 453 moved it here.
import { act } from "@testing-library/react";
import { vi } from "vitest";
import type { FakeMap } from "./fake-maplibre";
import { listSheet, OPENING } from "./home-page";
import { installMatchMedia, resizeTo } from "./search-map";

export interface Size {
  width: number;
  height: number;
}

export type Point = readonly [longitude: number, latitude: number];

export const PHONE: Size = { width: 390, height: 844 };
export const DESKTOP: Size = { width: 1440, height: 900 };
/** Small phones on which the half sheet leaves little of the map. */
export const SHORT_PHONE: Size = { width: 320, height: 640 };
export const SHORTEST_PHONE: Size = { width: 320, height: 568 };
export const SCREENS = [
  ["a phone", PHONE],
  ["a desktop", DESKTOP],
] as const;

let screenSize: Size = PHONE;

/** The heights of the sheet on a phone, from the bottom of the window. */
const REACH: Record<string, number> = { peek: 104, half: 478, full: 834 };

/**
 * On a phone, from the top of the window: where the search bar ends, and where
 * the row of filter chips under it ends (its box is 64 to 116; task 455).
 */
export const BAR_END = 64;
export const CHIPS_END = 116;
/**
 * Where the half sheet leaves less than this under the chips, the chips' share
 * of the covered top gives way, down to the end of the search bar.
 */
export const LEAST_ROOM = 24;

/**
 * jsdom lays nothing out. The sheet, the search bar and the chips get the boxes the design
 * gives them, in case the padding is measured; anything else is as big as the
 * window.
 */
function boxOf(element: Element): DOMRect {
  const { width, height } = screenSize;
  const wide = width >= 900;
  const sheet = element.closest<HTMLElement>('[data-slot="sheet"]');
  if (sheet !== null) {
    if (wide) return new DOMRect(20, 84, 408, height - 104);
    const reach = REACH[sheet.dataset.position ?? "half"]!;
    return new DOMRect(8, height - reach, width - 16, reach - 8);
  }
  if (element.closest('[role="group"][aria-label="Filters"]') !== null) {
    return wide
      ? new DOMRect(436, 20, width - 436, 52)
      : new DOMRect(0, BAR_END, width, CHIPS_END - BAR_END);
  }
  const holdsBar =
    element.closest("form") !== null ||
    (element.querySelector("form") !== null &&
      element.querySelector('[data-slot="sheet"]') === null);
  if (holdsBar) return new DOMRect(20, 20, wide ? 408 : width - 40, 52);
  return new DOMRect(0, 0, width, height);
}

function sizeWindow(size: Size): void {
  screenSize = size;
  vi.stubGlobal("innerWidth", size.width);
  vi.stubGlobal("innerHeight", size.height);
}

export function setScreen(size: Size): void {
  sizeWindow(size);
  installMatchMedia(size.width);
}

/** The window changes under the open page, as when a tablet is turned. */
export async function changeScreen(map: FakeMap, size: Size): Promise<void> {
  sizeWindow(size);
  await resizeTo(size.width);
  await act(async () => void map.resize());
}

/** Call before each test; undone by `vi.restoreAllMocks()` and `unstubAllGlobals()`. */
export function installScreen(size: Size = PHONE): void {
  const proto = HTMLElement.prototype;
  for (const side of ["width", "height"] as const) {
    const name = side === "width" ? "Width" : "Height";
    for (const kind of ["client", "offset"] as const) {
      vi.spyOn(proto, `${kind}${name}`, "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return boxOf(this)[side];
      });
    }
  }
  vi.spyOn(proto, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return boxOf(this);
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  setScreen(size);
}

/** The part of the map that nothing covers. */
export function uncovered(position = "half") {
  const { width, height } = screenSize;
  if (width >= 900) return { left: 428, top: 0, right: width, bottom: height };
  const bottom = height - REACH[position]!;
  const top = Math.max(BAR_END, Math.min(CHIPS_END, bottom - LEAST_ROOM));
  return { left: 0, top, right: width, bottom };
}

/** Whether a place is drawn where nothing covers it. */
export function isUncovered(
  map: FakeMap,
  point: Point,
  position?: string,
): boolean {
  const { x, y } = map.project([...point]);
  const { left, top, right, bottom } = uncovered(position);
  return x > left && x < right && y > top && y < bottom;
}

export const grab = (root: HTMLElement): HTMLElement =>
  listSheet(root).querySelector<HTMLElement>('[data-slot="sheet-grab"]')!;

// Task 453 -------------------------------------------------------------------

// Degrees in one px at the opening zoom and latitude.
const LNG_PX = 360 / (512 * 2 ** OPENING.zoom);
const LAT_PX = LNG_PX * Math.cos((OPENING.center[1] * Math.PI) / 180);

/** The place drawn this many px right of and below the opening place. */
export const beside = (right: number, below: number): Point => [
  OPENING.center[0] + right * LNG_PX,
  OPENING.center[1] - below * LAT_PX,
];

/** Options that put a place in the middle of the uncovered part. */
function centred([lng, lat]: Point, zoom: number, position: string) {
  const { left, top, right, bottom } = uncovered(position);
  const offset = [
    (left + right - screenSize.width) / 2,
    (top + bottom - screenSize.height) / 2,
  ];
  return { center: [lng, lat], zoom, offset };
}

/** The map comes to rest with the place in the middle of the uncovered part. */
export async function restAt(
  map: FakeMap,
  place: Point,
  zoom: number = OPENING.zoom,
  position = "half",
): Promise<void> {
  await act(async () => {
    map.easeTo({ ...centred(place, zoom, position), duration: 0 });
  });
}

/** The map comes to rest with the place at this px of the window. */
export async function restWith(
  map: FakeMap,
  place: Point,
  [x, y]: readonly [x: number, y: number],
): Promise<void> {
  const offset = [x - screenSize.width / 2, y - screenSize.height / 2];
  await act(async () => {
    map.easeTo({
      center: [...place],
      zoom: OPENING.zoom,
      offset,
      duration: 0,
    });
  });
}

/** The same move, only begun: `stepGlide` and `endGlide` do the rest. */
export async function glideTo(map: FakeMap, place: Point): Promise<void> {
  await act(async () => {
    map.easeTo(centred(place, OPENING.zoom, "half"));
  });
}
