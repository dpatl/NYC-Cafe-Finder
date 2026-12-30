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
export const SCREENS = [
  ["a phone", PHONE],
  ["a desktop", DESKTOP],
] as const;

let screenSize: Size = PHONE;

/** The heights of the sheet on a phone, from the bottom of the window. */
const REACH: Record<string, number> = { peek: 104, half: 478, full: 834 };

/**
 * jsdom lays nothing out. The sheet and the search bar get the boxes the design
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
  return width >= 900
    ? { left: 428, top: 0, right: width, bottom: height }
    : { left: 0, top: 72, right: width, bottom: height - REACH[position]! };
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

/** The same move, only begun: `stepGlide` and `endGlide` do the rest. */
export async function glideTo(map: FakeMap, place: Point): Promise<void> {
  await act(async () => {
    map.easeTo(centred(place, OPENING.zoom, "half"));
  });
}
