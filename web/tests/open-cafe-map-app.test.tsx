// @vitest-environment jsdom
//
// Task 465, criteria 2, 3, 5 and 6 in the app: at `/cafes/<id>` the home's map
// draws the open cafe's ring and display name and the other cafes as dots, and
// Close or Back brings the normal pins back. The map on its own is in
// `open-cafe-map.test.tsx`; the fake map draws nothing (criterion 7 needs a real
// browser). Writes: none.
import { cleanup, fireEvent, within } from "@testing-library/react";
// Loads the fake link and the fake map once, before `vi.resetModules()` gives
// the page new modules.
import "maplibre-gl";
import "next/link";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import { displayName } from "@/lib/public/display-name";
import { cafeSheetOn, listOn } from "./helpers/cafe-sheet";
import { resolveVars, rootVariables } from "./helpers/design-css";
import { endGlide, fake, type FakeMap } from "./helpers/fake-maplibre";
import { resetNavigation, visits } from "./helpers/home-navigation";
import { homeMap } from "./helpers/home-page";
import {
  installScreen,
  PHONE,
  SCREENS,
  setScreen,
} from "./helpers/home-screen";
import { openApp, type OpenApp } from "./helpers/map-app";
import { looksOf, pinFeatures, selectedPins, tap } from "./helpers/map-pins";
import { namesOn, pictureOf, ringsOn } from "./helpers/open-cafe-map";
import { installPinCanvas } from "./helpers/pin-canvas";
import { readWeb } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { settle, tapPin } from "./helpers/search-map";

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

const fixture: Dataset = deepFreeze(loadFixture());
const cafeOf = (id: number) => fixture.cafes.find((each) => each.id === id)!;
const placeOf = (id: number): [number, number] => [
  cafeOf(id).longitude!,
  cafeOf(id).latitude!,
];
const MAPPED = fixture.cafes
  .filter((cafe) => cafe.match_exclude === null && cafe.latitude !== null)
  .map(({ id }) => id);

const tokens = document.createElement("style");
const originalMatchMedia = window.matchMedia;
let removeCanvas = (): void => undefined;

beforeAll(() => {
  const variables = rootVariables(readWeb("src", "app", "globals.css"));
  const list = ["--card", "--foreground", "--background", "--primary"]
    .concat("--primary-foreground", "--card-foreground")
    .map((name) => `${name}: ${resolveVars(`var(${name})`, variables)};`);
  tokens.textContent = `:root { ${list.join(" ")} }`;
  document.head.append(tokens);
  removeCanvas = installPinCanvas();
});
afterAll(() => {
  tokens.remove();
  removeCanvas();
});
beforeEach(() => {
  state.data = fixture;
  fake.reset();
  resetNavigation();
  vi.resetModules();
  installScreen(PHONE);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openWithMap(
  address: string,
): Promise<{ app: OpenApp; map: FakeMap }> {
  const app = await openApp(address);
  const map = await homeMap();
  await endGlide(map);
  await settle(0);
  return { app, map };
}

/** Ring and name are this cafe's, and every other cafe is a dot. */
function expectOpen(map: FakeMap, id: number): void {
  // The page may round the stored place.
  const pin = pinFeatures(map).find(({ properties }) => properties.id === id);
  const place = pin!.geometry.coordinates;
  for (const side of [0, 1] as const) {
    expect(place[side]).toBeCloseTo(placeOf(id)[side], 4);
  }
  expect(
    namesOn(map).map(({ text, at }) => [text, at]),
    `cafe ${id}`,
  ).toEqual([[displayName(cafeOf(id).name), place]]);
  expect(ringsOn(map).map(({ at }) => at)).toEqual([place]);
  expect(selectedPins(map).map((pin) => pin.id)).toEqual([id]);
  for (const feature of pinFeatures(map)) {
    if (feature.properties.id === id) continue;
    const across = Math.max(...looksOf(feature, map).map((l) => l.across));
    expect(across, `the dot of ${String(feature.properties.id)}`).toBeLessThan(
      21,
    );
  }
}

function expectNormal(map: FakeMap): void {
  expect([namesOn(map), ringsOn(map), selectedPins(map)]).toEqual([[], [], []]);
  for (const feature of pinFeatures(map)) {
    const across = Math.max(...looksOf(feature, map).map((l) => l.across));
    expect(across).toBeGreaterThanOrEqual(26);
  }
}

function pressClose(root: HTMLElement): void {
  const sheet = within(cafeSheetOn(root));
  fireEvent.click(
    sheet.queryByRole("button", { name: /^Close/ }) ??
      sheet.getByRole("link", { name: /^Close/ }),
  );
}

describe("criteria 2 and 3: the home's map around an open cafe", () => {
  it.each(SCREENS)(
    "%s: opened from the list's map, then Back: the pins as before",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await openWithMap("/");
      expectNormal(map);
      const before = pictureOf(map);
      await tapPin(map, 611);
      await app.follow();
      await endGlide(map);
      expectOpen(map, 611);
      // The one with a close neighbour, by its dot.
      await tapPin(map, 2210);
      await app.follow();
      await endGlide(map);
      expectOpen(map, 2210);
      await app.back();
      listOn(app.root);
      expect(pictureOf(map)).toEqual(before);
      expect(fake.maps).toHaveLength(1);
    },
  );

  it("opened directly, then Close: the normal pins", async () => {
    const { app, map } = await openWithMap("/cafes/739");
    expectOpen(map, 739);
    pressClose(app.root);
    await app.follow();
    listOn(app.root);
    expectNormal(map);
  });

  it("a cafe without coordinates leaves the normal look", async () => {
    expect(cafeOf(163).latitude).toBeNull();
    const { app, map } = await openWithMap("/cafes/739");
    expectOpen(map, 739);
    await app.goTo("/cafes/163");
    cafeSheetOn(app.root);
    expectNormal(map);
  });

  it("sweep: every mapped cafe of the fixture has its display name", async () => {
    const { app, map } = await openWithMap("/");
    expect(MAPPED).toHaveLength(42);
    for (const id of MAPPED) {
      await tapPin(map, id);
      await app.follow();
      expectOpen(map, id);
    }
  }, 60_000);
});

describe("criterion 6: a tap on the open pin does nothing harmful", () => {
  it("the cafe stays open where it is, and Close still works", async () => {
    const { app, map } = await openWithMap("/");
    await tapPin(map, 739);
    await app.follow();
    await endGlide(map);
    expectOpen(map, 739);
    const [moves, entries] = [map.cameraCalls().length, history.length];
    const count = visits.length;
    await tap({ from: placeOf(739) }, map);
    for (const visit of visits.slice(count)) {
      expect(visit).toMatchObject({ href: "/cafes/739", history: "replace" });
    }
    if (visits.length > count) await app.follow();
    expectOpen(map, 739);
    expect(map.cameraCalls()).toHaveLength(moves);
    expect(history.length).toBe(entries);
    pressClose(app.root);
    await app.follow();
    listOn(app.root);
    expectNormal(map);
  });
});
