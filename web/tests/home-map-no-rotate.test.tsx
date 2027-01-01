// @vitest-environment jsdom
//
// Task 505: the home map cannot be turned or tilted by hand, so the list (the
// box around the uncovered part) holds only cafes that are on screen. Here on
// the fake map, whose `byHand` says what its options and handlers allow;
// home-map-no-rotate-real.test.tsx sends the gestures to the real MapLibre.
//
// Left open: which options or handler methods do it. The `/map` page of the
// owner is not part of the task.
//
// Real data: the cafes of helpers/home-area.ts and cafe-map-sample.ts, read
// 2026-12-30 and 2026-12-28. Writes: none, the page only reads.
import { act, cleanup, waitFor } from "@testing-library/react";
// Load the fake link and the fake map once, before `vi.resetModules()`.
import "next/link";
import "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicDataset } from "@/lib/public/data";
import { EDGE_CAFES, ORDINARY_CAFES } from "./helpers/cafe-map-sample";
import {
  arriveStyle,
  endGlide,
  fake,
  type FakeMap,
} from "./helpers/fake-maplibre";
import { AREA, FAR, UNMAPPED } from "./helpers/home-area";
import { resetNavigation } from "./helpers/home-navigation";
import {
  asOwnerDataset,
  homeMap,
  OPENING,
  openHome,
  rowIds,
  sheetHeader,
} from "./helpers/home-page";
import {
  beside,
  changeScreen,
  DESKTOP,
  installScreen,
  isUncovered,
  PHONE,
  restAt,
  SCREENS,
  setScreen,
  type Point,
} from "./helpers/home-screen";
import { deepFreeze } from "./helpers/rows";
import { dataset, searchCafe } from "./helpers/search-cafes";
import { changeTheme } from "./helpers/search-map";

const state = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDataset: () => Promise.resolve(state.data),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...(await import("./helpers/home-navigation")).fakeNavigation,
}));
vi.mock(
  "next/link",
  async () => (await import("./helpers/home-navigation")).fakeLink,
);

/** The real cafes, and a grid of them around the opening place. */
const GRID = Array.from({ length: 41 * 41 }, (_, i) => {
  const place = beside(((i % 41) - 20) * 40, (Math.floor(i / 41) - 20) * 40);
  return searchCafe({
    id: 100_000 + i,
    name: `GRID ${i}`,
    longitude: place[0],
    latitude: place[1],
  });
});
const SAMPLE: PublicDataset = dataset([
  ...AREA,
  ...FAR,
  ...UNMAPPED,
  ...[...EDGE_CAFES, ...ORDINARY_CAFES].map(([name, latitude, longitude], i) =>
    searchCafe({ id: 90_000 + i, name, latitude, longitude }),
  ),
  ...GRID,
]);

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  fake.reset();
  resetNavigation();
  // A new tab: the place is remembered in memory.
  vi.resetModules();
  installScreen(PHONE);
  state.data = deepFreeze(asOwnerDataset(SAMPLE));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openAtRest() {
  const root = await openHome();
  const map = await homeMap();
  await endGlide(map);
  return { root, map };
}

/** Nothing turns or tilts the map, and all that moves it still does. */
const ONLY_MOVES = {
  turn: {
    "two-finger twist": false,
    "right-drag": false,
    "shift+left or right": false,
  },
  tilt: {
    "two-finger push": false,
    "right-drag up or down": false,
    "shift+up or down": false,
  },
  move: { pinch: true, drag: true, arrows: true },
};

describe("criteria 1 and 2: what a hand can do to the home map", () => {
  it.each(SCREENS)("%s: move and zoom, not turn or tilt", async (_l, size) => {
    setScreen(size);
    const { map } = await openAtRest();
    expect(map.byHand()).toEqual(ONLY_MOVES);
    expect(map.getBearing()).toBe(0);
  });

  it("so it stays when the theme, the screen and the place change", async () => {
    const { map } = await openAtRest();
    await changeTheme("dark");
    await arriveStyle(map);
    expect(map.byHand(), "dark").toEqual(ONLY_MOVES);
    await changeScreen(map, DESKTOP);
    await restAt(map, beside(500, 0), 13);
    expect(map.byHand(), "desktop").toEqual(ONLY_MOVES);
    expect(map.getBearing()).toBe(0);
  });
});

/** A hand turns the map this far, if any gesture lets it. */
async function turnByHand(map: FakeMap, bearing: number): Promise<void> {
  if (!Object.values(map.byHand().turn).includes(true)) return;
  await act(async () => {
    map.startGesture(false);
    map.dragGesture({ bearing });
    map.endGesture();
  });
}

/** The mapped cafes that are drawn where nothing covers the map. */
const drawn = (map: FakeMap): number[] =>
  SAMPLE.cafes
    .filter(
      ({ longitude, latitude }) =>
        longitude !== null &&
        latitude !== null &&
        isUncovered(map, [longitude, latitude]),
    )
    .map(({ id }) => id);

const PLACES: readonly (readonly [Point, number])[] = [
  [OPENING.center, 15],
  [beside(300, 200), 16],
  [beside(0, 0), 11],
];

describe("the list holds no cafe that is off screen", () => {
  it.each(SCREENS)(
    "%s: after every try to turn the map",
    async (_label, size) => {
      setScreen(size);
      const { root, map } = await openAtRest();
      for (const [place, zoom] of PLACES) {
        await restAt(map, place, zoom);
        for (const bearing of [45, -30, 170]) {
          await turnByHand(map, bearing);
          const seen = drawn(map);
          const label = `zoom ${zoom}, ${bearing} degrees`;
          expect(seen.length, label).toBeGreaterThan(0);
          await waitFor(() => {
            const count = /([\d,]+) in view/.exec(sheetHeader(root))?.[1];
            expect(Number(count?.replaceAll(",", "")), label).toBe(seen.length);
          });
          const rows = rowIds(root);
          expect(rows.length, label).toBeGreaterThan(0);
          expect(
            rows.filter((id) => !seen.includes(id)),
            label,
          ).toEqual([]);
        }
      }
    },
    30_000,
  );
});
