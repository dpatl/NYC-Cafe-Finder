// @vitest-environment jsdom
//
// Task 505, criteria 1 and 2, on the real `maplibre-gl` (helpers/real-maplibre.ts):
// touch, mouse and key events on the home map go through MapLibre's own
// handlers. home-map-no-rotate.test.tsx has the fake map and the list. What a
// browser makes of a real finger is for the UX check.
//
// The first tests show that each gesture does turn or tilt a plain map, so a
// gesture that the tests get wrong cannot pass for one that is switched off.
//
// Left open: how the gestures are switched off. Ctrl+drag is a right-drag to
// MapLibre, and two fingers pushed up tilt the map, so both are here too.
import { cleanup, render, waitFor } from "@testing-library/react";
import "next/link";
import { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetNavigation } from "./helpers/home-navigation";
import { asOwnerDataset, homeElement } from "./helpers/home-page";
import {
  beside,
  DESKTOP,
  installScreen,
  PHONE,
  SCREENS,
  setScreen,
} from "./helpers/home-screen";
import {
  arrow,
  ARROWS,
  fingers,
  installRealMap,
  mouse,
  realMaps,
  type Arrow,
} from "./helpers/real-maplibre";
import { deepFreeze } from "./helpers/rows";
import { dataset, searchCafe } from "./helpers/search-cafes";
import { changeTheme } from "./helpers/search-map";

const state = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("maplibre-gl", async (importOriginal) =>
  (await import("./helpers/real-maplibre")).realMaplibre(
    await importOriginal<typeof import("maplibre-gl")>(),
  ),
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

// Gestures take real time: MapLibre moves frame by frame and swings on.
vi.setConfig({ testTimeout: 20_000 });

const [longitude, latitude] = beside(0, 0);
const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  resetNavigation();
  installScreen(PHONE);
  installRealMap();
  state.data = deepFreeze(
    asOwnerDataset(
      dataset([searchCafe({ id: 11, name: "ALPHA", longitude, latitude })]),
    ),
  );
});

afterEach(() => {
  cleanup();
  for (const map of plain.splice(0)) map.remove();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The maps -------------------------------------------------------------------

const plain: MapLibreMap[] = [];

/** A map as MapLibre makes it when told nothing about gestures. */
function plainMap(): MapLibreMap {
  const container = document.createElement("div");
  document.body.append(container);
  const map = new MapLibreMap({
    container,
    style: { version: 8, sources: {}, layers: [] },
    center: [longitude, latitude],
    zoom: 15,
  });
  plain.push(map);
  return map;
}

async function homeRealMap(): Promise<MapLibreMap> {
  render(await homeElement({}));
  await waitFor(() => expect(realMaps).toHaveLength(1), { timeout: 5000 });
  const map = realMaps[0]!;
  // The page's own first move, into the uncovered part.
  await waitFor(() => expect(map.isMoving()).toBe(false), { timeout: 5000 });
  return map;
}

const angles = (map: MapLibreMap) => ({
  bearing: map.getBearing(),
  pitch: map.getPitch(),
});
const LEVEL = { bearing: 0, pitch: 0 };

/** The most the map is turned and tilted, also if it is undone afterwards. */
function watchAngles(map: MapLibreMap) {
  const most = { ...LEVEL };
  map.on("move", () => {
    most.bearing = Math.max(most.bearing, Math.abs(map.getBearing()));
    most.pitch = Math.max(most.pitch, Math.abs(map.getPitch()));
  });
  return most;
}

// The gestures, in the uncovered part of a phone and a desktop ---------------

type Gesture = (map: MapLibreMap) => Promise<void>;

const TURNS: readonly (readonly [string, Gesture])[] = [
  [
    "a two-finger twist",
    (map) =>
      fingers(
        map,
        [
          [200, 150],
          [200, 300],
        ],
        [
          [150, 175],
          [250, 275],
        ],
        [
          [125, 225],
          [275, 225],
        ],
      ),
  ],
  [
    "a right-drag to the side",
    (map) => mouse(map, { right: true }, [150, 200], [250, 200], [350, 200]),
  ],
  [
    "a ctrl+drag to the side",
    (map) => mouse(map, { ctrlKey: true }, [150, 200], [250, 200], [350, 200]),
  ],
  ["shift+left", (map) => arrow(map, "ArrowLeft", true)],
  ["shift+right", (map) => arrow(map, "ArrowRight", true)],
];

const TILTS: readonly (readonly [string, Gesture])[] = [
  [
    "two fingers pushed up",
    (map) =>
      fingers(
        map,
        [
          [150, 320],
          [250, 320],
        ],
        [
          [150, 260],
          [250, 260],
        ],
        [
          [150, 200],
          [250, 200],
        ],
      ),
  ],
  [
    "a right-drag up",
    (map) => mouse(map, { right: true }, [200, 320], [200, 250], [200, 180]),
  ],
  ["shift+up", (map) => arrow(map, "ArrowUp", true)],
];

describe("the gestures of these tests are real ones", () => {
  it.each(TURNS)("%s turns a plain map", async (_name, gesture) => {
    const map = plainMap();
    await gesture(map);
    expect(Math.abs(map.getBearing())).toBeGreaterThan(5);
  });

  it.each(TILTS)("%s tilts a plain map", async (_name, gesture) => {
    const map = plainMap();
    await gesture(map);
    expect(map.getPitch()).toBeGreaterThan(5);
  });
});

describe("criterion 1: no gesture turns or tilts the home map", () => {
  describe.each(SCREENS)("%s", (_label, size) => {
    it.each([...TURNS, ...TILTS])("%s", async (_name, gesture) => {
      setScreen(size);
      const map = await homeRealMap();
      const most = watchAngles(map);
      await gesture(map);
      expect(angles(map)).toEqual(LEVEL);
      expect(most, "on the way").toEqual(LEVEL);
    });
  });

  it("all of them, one after another, also in the other theme", async () => {
    setScreen(DESKTOP);
    const map = await homeRealMap();
    const most = watchAngles(map);
    for (const theme of ["light", "dark"] as const) {
      await changeTheme(theme);
      for (const [, gesture] of [...TURNS, ...TILTS]) await gesture(map);
    }
    expect(most).toEqual(LEVEL);
    expect(realMaps).toHaveLength(1);
  }, 30_000);
});

describe("criterion 2: pinch and pan still work", () => {
  /** Where a place is drawn: it goes along with a pan. */
  const drawnAt = (map: MapLibreMap) => map.project([longitude, latitude]);

  it.each([
    ["apart zooms in", 50, 100, 1],
    ["together zooms out", 100, 50, -1],
  ])("two fingers %s", async (_name, from, to, change) => {
    const map = await homeRealMap();
    const zoom = map.getZoom();
    const apart = (half: number) =>
      [
        [200 - half, 220],
        [200 + half, 220],
      ] as const;
    await fingers(map, apart(from), apart((from + to) / 2), apart(to));
    // The swing at the end may add to it.
    expect((map.getZoom() - zoom) * change).toBeGreaterThan(0.7);
    expect(angles(map)).toEqual(LEVEL);
  });

  it("a twist with a pinch in it zooms and does not turn", async () => {
    const map = await homeRealMap();
    const zoom = map.getZoom();
    const most = watchAngles(map);
    await fingers(
      map,
      [
        [200, 190],
        [200, 250],
      ],
      [
        [140, 180],
        [260, 260],
      ],
      [
        [90, 220],
        [310, 220],
      ],
    );
    expect(map.getZoom() - zoom).toBeGreaterThan(1);
    expect(most).toEqual(LEVEL);
  });

  it("one finger pans", async () => {
    const map = await homeRealMap();
    const zoom = map.getZoom();
    const before = drawnAt(map);
    await fingers(map, [[200, 300]], [[240, 260]], [[300, 200]]);
    const after = drawnAt(map);
    expect(after.x - before.x).toBeGreaterThan(70);
    expect(after.y - before.y).toBeLessThan(-70);
    expect(map.getZoom()).toBe(zoom);
    expect(angles(map)).toEqual(LEVEL);
  });

  it("two fingers pan too", async () => {
    const map = await homeRealMap();
    const before = drawnAt(map);
    const at = (x: number) =>
      [
        [x, 200],
        [x + 100, 200],
      ] as const;
    await fingers(map, at(60), at(110), at(180));
    expect(drawnAt(map).x - before.x).toBeGreaterThan(70);
    expect(angles(map)).toEqual(LEVEL);
  });

  it("a left-drag with the mouse pans", async () => {
    setScreen(DESKTOP);
    const map = await homeRealMap();
    const before = drawnAt(map);
    await mouse(map, {}, [700, 300], [760, 300], [820, 300]);
    expect(drawnAt(map).x - before.x).toBeGreaterThan(70);
    expect(angles(map)).toEqual(LEVEL);
  });

  const STEPS: Record<Arrow, readonly [number, number]> = {
    ArrowLeft: [100, 0],
    ArrowRight: [-100, 0],
    ArrowUp: [0, 100],
    ArrowDown: [0, -100],
  };

  it.each(ARROWS)("%s without shift pans", async (key) => {
    const map = await homeRealMap();
    const before = drawnAt(map);
    await arrow(map, key);
    const after = drawnAt(map);
    expect(after.x - before.x).toBeCloseTo(STEPS[key][0], 0);
    expect(after.y - before.y).toBeCloseTo(STEPS[key][1], 0);
    expect(angles(map)).toEqual(LEVEL);
  });
});
