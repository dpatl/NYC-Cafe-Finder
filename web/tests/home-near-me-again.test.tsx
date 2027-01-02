// @vitest-environment jsdom
//
// Task 519: "Near me" found the visitor, is pressed again, and that request
// fails. The chip and the status line must then say the same thing. The first
// press, and everything else of the chip, is in home-near-me.test.tsx (458).
//
// The spec allows two behaviours while the map still stands on the last place:
//   A. the chip is off until the next success, and the failure line is shown;
//   B. the chip stays on, and no failure line is shown.
// Both pass here, but it must be the same one for every failure. Where the map
// has been moved away there is only one: off, with the failure line.
// The app was built with A (see "Near me" in README.md and DESIGN.md).
// With A, "until the next success" is taken at its word: no other chip, pan or
// wait turns it on again.
//
// Real data: none is needed, the page decides nothing about cafes here. Writes:
// none. Parsing: none, the only input is the browser's answer.
import { act, cleanup, waitFor } from "@testing-library/react";
// Load the fake link and the fake map once, before `vi.resetModules()`.
import "next/link";
import "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endGlide, fake, type FakeMap } from "./helpers/fake-maplibre";
import { address, press, submitSearch } from "./helpers/home-chips";
import { resetNavigation } from "./helpers/home-navigation";
import {
  asOwnerDataset,
  homeMap,
  openHome,
  rowIds,
  textOf,
} from "./helpers/home-page";
import {
  beside,
  installScreen,
  PHONE,
  restAt,
  SCREENS,
  setScreen,
  type Point,
} from "./helpers/home-screen";
import {
  allow,
  asked,
  BROWSER_MESSAGE,
  CENTRED,
  dotsOn,
  installLocation,
  INSTEAD,
  isOn,
  locationLines,
  nearChip,
  notReady,
  pressNear,
  refuse,
  REFUSED,
  removeLocation,
  TIMED_OUT,
  UNAVAILABLE,
} from "./helpers/near-me";
import { deepFreeze } from "./helpers/rows";
import { dataset, searchCafe, searchMention } from "./helpers/search-cafes";
import { idsOn, settle } from "./helpers/search-map";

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

const EAST_VILLAGE: Point = [-73.9815627, 40.7264813];
const ASTORIA: Point = [-73.9196324, 40.7643574];
const BOSTON: Point = [-71.0588801, 42.3600825];
const ELSEWHERE = beside(4000, 0);

const at = (id: number, name: string, [longitude, latitude]: Point) =>
  searchCafe({ id, name, longitude, latitude });

const SAMPLE = dataset(
  [
    at(11, "ALPHA", beside(0, 0)),
    at(21, "ZEBRA", EAST_VILLAGE),
    at(22, "MIDDLE", beside(420, 200)),
    at(31, "FAR AWAY", ELSEWHERE),
    at(41, "QUEENS ROOM", ASTORIA),
  ],
  [
    searchMention(21, { wifi: "good", noise: "quiet" }),
    searchMention(22, { wifi: "good", noise: "quiet" }),
  ],
);

/** The three of the spec: how the browser answers the second press. */
const FAILURES: [string, number][] = [
  ["refused", REFUSED],
  ["unavailable", UNAVAILABLE],
  ["timed out", TIMED_OUT],
];

/** Open, pressed, allowed and arrived: the chip is on. */
async function openNear() {
  const root = await openHome();
  const map = await homeMap();
  await endGlide(map);
  await pressNear(root);
  await allow(EAST_VILLAGE);
  await endGlide(map);
  await waitFor(() => expect(rowIds(root)).toContain(21));
  expectOn(root);
  return { root, map };
}

/** A press that asks the browser, which does not answer yet. */
async function ask(root: HTMLElement): Promise<void> {
  const before = asked.length;
  await pressNear(root);
  expect(asked, "the press asks the browser").toHaveLength(before + 1);
}

async function fail(root: HTMLElement, code: number): Promise<void> {
  await ask(root);
  await refuse(code);
  await settle(20);
}

const everything = (root: HTMLElement, map: FakeMap) => ({
  moves: map.cameraCalls().length,
  camera: structuredClone(map.camera),
  rows: rowIds(root),
  pins: idsOn(map),
  dots: dotsOn(map),
  address: address(),
});

function expectOn(root: HTMLElement): void {
  expect({ on: isOn(root), lines: locationLines() }).toEqual({
    on: true,
    lines: [expect.stringMatching(CENTRED)],
  });
}

/** Off and ready, and the line says why. */
function expectFailed(root: HTMLElement): void {
  expect({ on: isOn(root), lines: locationLines() }).toEqual({
    on: false,
    lines: [expect.stringMatching(INSTEAD)],
  });
  expect(notReady(root)).toEqual([]);
}

/** The chip is on exactly when the line says "centered", never beside a failure. */
function expectAgreed(root: HTMLElement): void {
  const said = locationLines().join(" | ");
  expect(
    { centred: CENTRED.test(said), failure: isOn(root) && INSTEAD.test(said) },
    `the chip is ${isOn(root) ? "on" : "off"}, the line says "${said}"`,
  ).toEqual({ centred: isOn(root), failure: false });
}

/**
 * After a failure with the map still on the last place: A or B, and the chip can
 * be pressed. Says which one it is.
 */
function outcome(root: HTMLElement): "A" | "B" {
  expectAgreed(root);
  expect(document.body.textContent).not.toContain(BROWSER_MESSAGE);
  if (!isOn(root)) {
    expectFailed(root);
    return "A";
  }
  expectOn(root);
  expect(notReady(root)).toEqual(["is on"]);
  return "B";
}

/** With A the chip waits for a success; B has no such rule. */
function expectStillOff(root: HTMLElement, was: "A" | "B"): void {
  expectAgreed(root);
  if (was === "A") expect(isOn(root), "off until a success").toBe(false);
}

/** A press that succeeds turns the chip on, and the failure's line goes. */
async function expectSuccess(
  root: HTMLElement,
  map: FakeMap,
  place: Point,
): Promise<void> {
  await ask(root);
  await allow(place);
  await endGlide(map);
  await settle(20);
  expectOn(root);
  const dots = dotsOn(map);
  expect(dots).toHaveLength(1);
  expect(dots[0]![0]).toBeCloseTo(place[0], 6);
  expect(dots[0]![1]).toBeCloseTo(place[1], 6);
}

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  fake.reset();
  resetNavigation();
  vi.resetModules();
  installScreen(PHONE);
  installLocation();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("a request was made"))),
  );
  state.data = deepFreeze(asOwnerDataset(SAMPLE));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  document.body.innerHTML = "";
  removeLocation();
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(SCREENS)("a second press that fails, %s", (_label, size) => {
  beforeEach(() => setScreen(size));

  it.each(FAILURES)(
    "criteria 1 and 2, %s: chip and line agree, all stays, the next press works",
    async (_kind, code) => {
      const { root, map } = await openNear();
      const before = everything(root, map);
      await fail(root, code);
      outcome(root);
      expect(everything(root, map)).toEqual(before);
      expect(document.activeElement).toBe(nearChip(root));
      // The visitor has not moved, so the map may have nowhere to go.
      await expectSuccess(root, map, EAST_VILLAGE);
    },
  );

  it.each(FAILURES)(
    "criteria 1 and 2, %s after the map was moved away: off, with the line",
    async (_kind, code) => {
      const { root, map } = await openNear();
      await restAt(map, ELSEWHERE);
      await waitFor(() => expect(rowIds(root)).toEqual([31]));
      const before = everything(root, map);
      await fail(root, code);
      expectFailed(root);
      expect(everything(root, map)).toEqual(before);
      await expectSuccess(root, map, EAST_VILLAGE);
    },
  );
});

describe("criterion 1: one behaviour, whatever fails", () => {
  it("failure after failure, then a success at another place", async () => {
    const { root, map } = await openNear();
    const before = everything(root, map);
    const seen: string[] = [];
    for (const [, code] of [...FAILURES, ...FAILURES]) {
      await fail(root, code);
      seen.push(outcome(root));
      expect(everything(root, map)).toEqual(before);
    }
    expect(new Set(seen).size, seen.join()).toBe(1);
    await expectSuccess(root, map, ASTORIA);
    // And round again: the success has wiped out what failed before.
    await fail(root, REFUSED);
    expect(outcome(root)).toBe(seen[0]);
    await expectSuccess(root, map, EAST_VILLAGE);
  });

  it("the two failures that are no error of the browser", async () => {
    const { root, map } = await openNear();
    const before = everything(root, map);
    await fail(root, REFUSED);
    const first = outcome(root);

    await ask(root);
    await allow(BOSTON);
    await settle(20);
    expect(outcome(root), "outside New York").toBe(first);

    removeLocation();
    await pressNear(root);
    await settle(20);
    expect(outcome(root), "no location in this browser").toBe(first);
    expect(everything(root, map)).toEqual(before);

    installLocation();
    await expectSuccess(root, map, EAST_VILLAGE);
  });

  it("a second request by a search that says near me", async () => {
    const { root, map } = await openNear();
    const moves = map.cameraCalls().length;
    await submitSearch(root, "near me");
    expect(asked).toHaveLength(2);
    await refuse(UNAVAILABLE);
    await settle(20);
    outcome(root);
    expect(map.cameraCalls()).toHaveLength(moves);
    await expectSuccess(root, map, EAST_VILLAGE);
  });

  it("a browser that never answers, and then does, too late", async () => {
    const { root, map } = await openNear();
    const before = everything(root, map);
    vi.useFakeTimers();
    const pass = (ms: number) =>
      act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    await ask(root);
    await pass(9_900);
    expect(textOf(nearChip(root))).not.toBe("Near me");
    await pass(200);
    const was = outcome(root);
    await allow(ASTORIA);
    await pass(100);
    expect(outcome(root)).toBe(was);
    expect(everything(root, map)).toEqual(before);
  });
});

describe("criterion 1: they still agree after what comes next", () => {
  it("another chip, which takes a failure's line away", async () => {
    const { root } = await openNear();
    await fail(root, UNAVAILABLE);
    const was = outcome(root);
    await press(root, "Wi-Fi");
    await settle(20);
    expectStillOff(root, was);
    await press(root, "Wi-Fi");
    await settle(20);
    expectStillOff(root, was);
  });

  it("the next wait, and a pan away and back", async () => {
    const { root, map } = await openNear();
    const spot = structuredClone(map.camera);
    await fail(root, TIMED_OUT);
    const was = outcome(root);

    await ask(root);
    expect(locationLines().join()).not.toMatch(INSTEAD);
    if (was === "A") expect(isOn(root), "off while it waits").toBe(false);
    await refuse(REFUSED);
    await settle(20);
    expect(outcome(root)).toBe(was);

    await restAt(map, ELSEWHERE);
    await waitFor(() => expect(rowIds(root)).toEqual([31]));
    expect(isOn(root)).toBe(false);
    expectAgreed(root);

    await restAt(map, EAST_VILLAGE, 15);
    await waitFor(() => expect(rowIds(root)).toContain(21));
    expect(map.camera.center.x).toBeCloseTo(spot.center.x, 9);
    expect(map.camera.center.y).toBeCloseTo(spot.center.y, 9);
    expectStillOff(root, was);
  });

  it("a failure elsewhere, and a pan back to the last place", async () => {
    const { root, map } = await openNear();
    await restAt(map, ELSEWHERE);
    await waitFor(() => expect(rowIds(root)).toEqual([31]));
    await fail(root, REFUSED);
    expectFailed(root);
    await restAt(map, EAST_VILLAGE, 15);
    await waitFor(() => expect(rowIds(root)).toContain(21));
    outcome(root);
  });
});
