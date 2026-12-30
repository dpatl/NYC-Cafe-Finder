// @vitest-environment jsdom
//
// Task 458, criteria 1 to 6: the "Near me" chip asks the browser where the
// visitor is, moves the map there and draws a dot. Criterion 7, and what the
// dot looks like, need a real browser. The documents are in home-docs.test.ts,
// the row of five chips in home-chips.test.tsx.
//
// Fixed here, because the spec leaves it open:
// - The chip is the last of the row. While it waits its text is another one.
// - Each line stands in a polite live region that was there before the press.
//   The five reasons (refused, unavailable, timed out, not supported, outside
//   New York) have a line each; a page that is not secure counts as not
//   supported. After a move away no line says that the map is centered there.
// - The page gives up by itself after 10 seconds: the browser's own `timeout`
//   does not run while its question is open. An answer that comes later
//   changes nothing.
// - The New York box is that of `public-map.tsx` (-74.26 to -73.70, 40.49 to
//   40.92). It holds a bit of New Jersey, which then counts as inside.
// - A second press may ask again or use the place it has.
// Left open: the wording; how the dot is drawn (helpers/near-me.ts); whether
// dragging the sheet or zooming in place turns the chip off; what a page with
// no map (no WebGL) says; whether the dot is there on Back from a cafe.
//
// Real data (read-only select on `cafes`, 2026-12-30): the outermost of the
// 4,458 places are those of helpers/cafe-map-sample.ts, and none is outside the
// box. Writes: none, the page only reads.
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
// Load the fake link and the fake map once, before `vi.resetModules()`.
import "next/link";
import "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeCafes } from "@/lib/home/home-cafes";
import { EDGE_CAFES, ORDINARY_CAFES } from "./helpers/cafe-map-sample";
import {
  arriveStyle,
  endGlide,
  fake,
  loadMap,
  type FakeMap,
} from "./helpers/fake-maplibre";
import {
  address,
  addressState,
  chip,
  press,
  pressed,
  submitSearch,
  travel,
} from "./helpers/home-chips";
import { resetNavigation, visits } from "./helpers/home-navigation";
import {
  asOwnerDataset,
  homeMap,
  listSheet,
  openHome,
  rowIds,
  textOf,
  visitHome,
  type SearchParams,
} from "./helpers/home-page";
import {
  beside,
  installScreen,
  isUncovered,
  PHONE,
  restAt,
  SCREENS,
  setScreen,
  uncovered,
  type Point,
} from "./helpers/home-screen";
import {
  allow,
  asked,
  breakLocation,
  BROWSER_MESSAGE,
  CENTRED,
  dotsOn,
  installLocation,
  INSTEAD,
  isOn,
  locationLines,
  locationRegions,
  looks,
  nearChip,
  notReady,
  politeRegions,
  pressNear,
  refuse,
  REFUSED,
  removeLocation,
  TIMED_OUT,
  UNAVAILABLE,
} from "./helpers/near-me";
import { deepFreeze } from "./helpers/rows";
import {
  dataset,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "./helpers/search-cafes";
import {
  changeTheme,
  idsOn,
  liveMaps,
  reduceMotion,
  settle,
} from "./helpers/search-map";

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

// Places and cafes -----------------------------------------------------------

/** Tompkins Square, about 347px right of and 155px below the opening place. */
const EAST_VILLAGE: Point = [-73.9815627, 40.7264813];
const ASTORIA: Point = [-73.9196324, 40.7643574];
const BOSTON: Point = [-71.0588801, 42.3600825];
const THERE = beside(4000, 0);

const at = (
  id: number,
  name: string,
  [longitude, latitude]: Point,
): SearchCafe => searchCafe({ id, name, longitude, latitude });

/** Around the East Village the nearest cafe is the last of the list. */
const SAMPLE = dataset(
  [
    at(11, "ALPHA", beside(0, 0)),
    at(12, "BETA", beside(-60, 40)),
    at(21, "ZEBRA", EAST_VILLAGE),
    at(22, "MIDDLE", beside(420, 200)),
    { ...at(23, "WORK", beside(250, 100)), work_friendly: true },
    at(31, "FAR AWAY", THERE),
    at(41, "BERRY ROOM", [-73.9571, 40.7081]),
  ],
  [
    searchMention(11, { wifi: "good", noise: "quiet" }),
    searchMention(22, { wifi: "good", noise: "quiet" }),
  ],
);

/** What the list should be: the cafes the map shows, best first. */
const inView = (map: FakeMap): number[] =>
  homeCafes(SAMPLE)
    .filter(({ latitude, longitude }) =>
      isUncovered(map, [longitude!, latitude!]),
    )
    .map(({ id }) => id);

// Opening, and what is seen --------------------------------------------------

async function openAtRest(params: SearchParams | string = {}) {
  const root = await openHome(params);
  const map = await homeMap();
  await endGlide(map);
  await waitFor(() => expect(rowIds(root)).not.toEqual([]));
  return { root, map };
}

/** The map stands at street level with the place in its uncovered middle. */
function expectCentred(map: FakeMap, place: Point): void {
  const { left, top, right, bottom } = uncovered();
  const { x, y } = map.project([...place]);
  expect(map.getZoom()).toBe(15);
  expect(Math.abs(x - (left + right) / 2), "px beside the middle").toBeLessThan(
    1,
  );
  expect(Math.abs(y - (top + bottom) / 2), "px off the middle").toBeLessThan(1);
}

function expectDot(map: FakeMap, place: Point): void {
  const dots = dotsOn(map);
  expect(dots, "one dot").toHaveLength(1);
  expect(dots[0]![0]).toBeCloseTo(place[0], 6);
  expect(dots[0]![1]).toBeCloseTo(place[1], 6);
}

/** Pressed, allowed and arrived. */
async function goNear(root: HTMLElement, map: FakeMap, place = EAST_VILLAGE) {
  await pressNear(root);
  await allow(place);
  await endGlide(map);
}

function expectThere(root: HTMLElement, map: FakeMap, place: Point): void {
  expectCentred(map, place);
  expectDot(map, place);
  expect(isOn(root)).toBe(true);
  expect(locationLines()).toEqual([expect.stringMatching(CENTRED)]);
}

/** The user's hand drags the map by this many px. */
async function drag(map: FakeMap, right: number): Promise<void> {
  const { x, y } = map.camera.center;
  await act(async () => {
    map.startGesture(false);
    const size = 512 * 2 ** map.getZoom();
    map.dragGesture({ center: { x: x - right / size, y } });
    map.endGesture();
  });
}

const originalMatchMedia = window.matchMedia;
const request = vi.fn((...args: unknown[]) => {
  void args;
  return Promise.reject(new Error("a request was made"));
});

beforeEach(() => {
  fake.reset();
  resetNavigation();
  // A new tab: what is kept in memory is gone.
  vi.resetModules();
  installScreen(PHONE);
  installLocation();
  request.mockClear();
  vi.stubGlobal("fetch", request);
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

describe("criterion 1: the location is asked for by a press only", () => {
  it.each<[string, SearchParams]>([
    ["/", {}],
    ["/?q=quiet+near+me", { q: "quiet near me" }],
    ["/?q=NEARBY", { q: "NEARBY" }],
    ["/?q=near+me+in+Williamsburg", { q: "near me in Williamsburg" }],
    ["/?with=near", { with: "near" }],
  ])("%s: none on load; a press makes exactly one", async (_label, params) => {
    const root = await openHome(params);
    const map = await homeMap();
    await endGlide(map);
    await settle();
    expect(asked).toEqual([]);
    expect(notReady(root)).toEqual([]);
    expect(locationLines()).toEqual([]);
    expect(dotsOn(map)).toEqual([]);

    await pressNear(root);
    expect(asked.map(({ method }) => method)).toEqual(["getCurrentPosition"]);
    await allow(EAST_VILLAGE);
    await endGlide(map);
    await settle();
    expect(asked).toHaveLength(1);
    expectThere(root, map, EAST_VILLAGE);
  });

  it("nor by Back, a link, another chip, a pan or a new theme", async () => {
    const { root, goTo } = await visitHome("near me");
    const map = await homeMap();
    await endGlide(map);
    await submitSearch(root, "quiet");
    await travel(-1);
    expect(addressState().q).toBe("near me");
    await press(root, "Wi-Fi");
    await restAt(map, THERE);
    await changeTheme("dark");
    await arriveStyle(map);
    await goTo("quiet near me");
    await endGlide(map);
    await settle();
    expect(asked).toEqual([]);
    expect(notReady(root)).toEqual([]);
  });

  it("while it waits the chip says so, and no press asks again", async () => {
    const { root, map } = await openAtRest();
    const moves = map.cameraCalls().length;
    const button = nearChip(root);
    // Two clicks before the page is drawn again.
    await act(async () => {
      button.click();
      button.click();
    });
    expect(asked).toHaveLength(1);
    expect(textOf(nearChip(root))).not.toBe("");
    expect(textOf(nearChip(root))).not.toBe("Near me");
    expect(isOn(root)).toBe(false);
    fireEvent.click(nearChip(root));
    await submitSearch(root, "near me");
    await settle(20);
    expect(asked).toHaveLength(1);
    expect(map.cameraCalls()).toHaveLength(moves);
    expect(dotsOn(map)).toEqual([]);

    await allow(EAST_VILLAGE);
    await endGlide(map);
    expect(textOf(nearChip(root))).toBe("Near me");
    expectThere(root, map, EAST_VILLAGE);
  });
});

describe("criterion 1: a search with near me is a press of the chip", () => {
  it.each(["near me", "quiet NEAR ME", "nearby", "close to me", "around me"])(
    "%s",
    async (q) => {
      const { root, map } = await openAtRest();
      await submitSearch(root, q);
      expect(asked).toHaveLength(1);
      expect(addressState().q).toBe(q);
      await allow(EAST_VILLAGE);
      await endGlide(map);
      expectThere(root, map, EAST_VILLAGE);
      expect(pressed(root)).toEqual(
        q.startsWith("quiet") ? ["Quiet", "Near me"] : ["Near me"],
      );
    },
  );

  it("with a neighborhood too: the map ends where the visitor is", async () => {
    const { root, map } = await openAtRest();
    await submitSearch(root, "near me in Williamsburg");
    expect(asked).toHaveLength(1);
    await allow(EAST_VILLAGE);
    await endGlide(map);
    expectCentred(map, EAST_VILLAGE);
    expect(isOn(root)).toBe(true);
  });

  it("the same search sent again centers again", async () => {
    const { root, map } = await openAtRest("near me");
    await submitSearch(root, "near me");
    expect(asked).toHaveLength(1);
    await allow(EAST_VILLAGE);
    await endGlide(map);
    await restAt(map, THERE);
    await submitSearch(root, "near me");
    if (asked.length === 2) await allow(EAST_VILLAGE);
    await endGlide(map);
    expectThere(root, map, EAST_VILLAGE);
  });

  it.each([
    ["nothing", ""],
    ["another wish", "wifi"],
    ["near alone", "near"],
    ["a name that begins so", "nearly me"],
    ["words after the 200th character, not read", `${"a".repeat(200)} near me`],
  ])("%s does not ask", async (_label, q) => {
    const { root } = await openAtRest("quiet");
    await submitSearch(root, q);
    await settle();
    expect(asked).toEqual([]);
    expect(notReady(root)).toEqual([]);
  });

  it("refused: the line, and the search is still made", async () => {
    const { root, map } = await openAtRest();
    await submitSearch(root, "quiet near me");
    await refuse(REFUSED);
    await endGlide(map);
    expect(addressState().q).toBe("quiet near me");
    expect(pressed(root)).toEqual(["Quiet"]);
    expect(idsOn(map)).toEqual([11, 22]);
    expect(notReady(root)).toEqual([]);
    expect(locationLines()).toEqual([expect.stringMatching(INSTEAD)]);
  });
});

describe("criterion 2: the map goes to the visitor", () => {
  it.each(SCREENS)(
    "%s: one move to zoom 15, dot, chip on",
    async (_l, size) => {
      setScreen(size);
      const { root, map } = await openAtRest();
      // From elsewhere and far out, so that both have to change.
      await restAt(map, THERE, 11);
      const moves = map.cameraCalls().length;
      const pins = idsOn(map);
      await goNear(root, map);
      expect(map.cameraCalls()).toHaveLength(moves + 1);
      expectThere(root, map, EAST_VILLAGE);
      expect(pressed(root)).toEqual(["Near me"]);
      // The dot is no cafe.
      expect(idsOn(map)).toEqual(pins);
      await waitFor(() => expect(rowIds(root)).toEqual(inView(map)));
      expect(rowIds(root)).toContain(21);
    },
  );

  it("a drag turns it off, the dot stays, a press centers again", async () => {
    const { root, map } = await openAtRest();
    await goNear(root, map);
    await drag(map, 200);
    await waitFor(() => expect(notReady(root)).toEqual([]));
    expectDot(map, EAST_VILLAGE);
    expect(locationLines().join()).not.toMatch(CENTRED);

    await pressNear(root);
    // Asked again, the visitor has walked on; the old dot must go.
    const place = asked.length === 2 ? ASTORIA : EAST_VILLAGE;
    if (asked.length === 2) await allow(ASTORIA);
    await endGlide(map);
    expect(asked.length).toBeLessThanOrEqual(2);
    expectThere(root, map, place);
  });

  it("a search that moves the map turns it off; a chip does not", async () => {
    const { root, map } = await openAtRest();
    await goNear(root, map);
    const moves = map.cameraCalls().length;
    await press(root, "Wi-Fi");
    await settle(20);
    expect(pressed(root)).toEqual(["Wi-Fi", "Near me"]);
    expect(map.cameraCalls()).toHaveLength(moves);
    await submitSearch(root, "Williamsburg");
    await endGlide(map);
    await press(root, "Wi-Fi");
    await submitSearch(root, "berry");
    await endGlide(map);
    await waitFor(() => expect(isOn(root)).toBe(false));
    expectDot(map, EAST_VILLAGE);
  });

  it("with reduced motion, where the map jumps, it is on as well", async () => {
    const { root, map } = await openAtRest();
    await reduceMotion(true);
    await pressNear(root);
    await allow(EAST_VILLAGE);
    await settle(20);
    expect(map.glide).toBeNull();
    expectThere(root, map, EAST_VILLAGE);
  });

  it("the dot is in the other theme's map too", async () => {
    const { root, map } = await openAtRest();
    await goNear(root, map);
    await changeTheme("dark");
    await arriveStyle(map);
    expectDot(map, EAST_VILLAGE);
    expect(isOn(root)).toBe(true);
  });

  it("an answer before the map has loaded is not lost", async () => {
    const root = await openHome();
    await waitFor(() => expect(liveMaps()).toHaveLength(1), { timeout: 5000 });
    const map = liveMaps()[0]!;
    await pressNear(root);
    await allow(EAST_VILLAGE);
    await loadMap(map);
    await endGlide(map);
    expectThere(root, map, EAST_VILLAGE);
  });

  it("a page that is left while it waits takes no harm", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { root } = await openAtRest();
    await pressNear(root);
    cleanup();
    await allow(EAST_VILLAGE);
    expect(errors).not.toHaveBeenCalled();
  });

  it.each([
    ...EDGE_CAFES.slice(0, 4).map(
      ([name, lat, lng]) => [name, [lng, lat] as Point] as const,
    ),
    ...ORDINARY_CAFES.slice(3, 5).map(
      ([name, lat, lng]) => [name, [lng, lat] as Point] as const,
    ),
    ["just inside, south west", [-74.259, 40.491] as Point] as const,
    ["just inside, north east", [-73.701, 40.919] as Point] as const,
  ])("at %s it is in New York", async (_name, place) => {
    const { root, map } = await openAtRest();
    await goNear(root, map, place);
    expectThere(root, map, place);
  });
});

describe("criterion 3: when there is no location to go to", () => {
  /** Each makes the press fail in its way. */
  const FAILURES: Record<string, (root: HTMLElement) => Promise<void>> = {
    refused: async (root) => {
      await pressNear(root);
      await refuse(REFUSED);
    },
    unavailable: async (root) => {
      await pressNear(root);
      await refuse(UNAVAILABLE);
    },
    "timed out": async (root) => {
      await pressNear(root);
      await refuse(TIMED_OUT);
    },
    "not in this browser": async (root) => {
      removeLocation();
      await pressNear(root);
    },
    Boston: async (root) => {
      await pressNear(root);
      await allow(BOSTON);
    },
  };

  /** Runs a failure on an open page: nothing moves, and one line says why. */
  async function lineOf(
    fail: (root: HTMLElement) => Promise<void>,
  ): Promise<string> {
    const { root, map } = await openAtRest();
    const regions = politeRegions();
    const moves = map.cameraCalls().length;
    const before = [rowIds(root), idsOn(map), address()];
    await fail(root);
    await settle(20);
    expect(map.cameraCalls()).toHaveLength(moves);
    expect([rowIds(root), idsOn(map), address()]).toEqual(before);
    expect(dotsOn(map)).toEqual([]);
    expect(notReady(root)).toEqual([]);
    expect(document.activeElement).not.toBe(document.body);
    const lines = locationLines();
    expect(lines).toEqual([expect.stringMatching(INSTEAD)]);
    expect(lines[0]).not.toMatch(CENTRED);
    expect(document.body.textContent).not.toContain(BROWSER_MESSAGE);
    // A new element says nothing to a screen reader.
    expect(regions).toContain(locationRegions()[0]);

    // Usable: the next press works, and the line goes.
    installLocation();
    await goNear(root, map);
    expectThere(root, map, EAST_VILLAGE);
    return lines[0]!;
  }

  it.each(Object.entries(FAILURES))(
    "%s: one line, and all stays as it was",
    async (_label, fail) => {
      await lineOf(fail);
    },
  );

  it("the lines differ, and that of Boston names New York", async () => {
    const lines: string[] = [];
    for (const fail of Object.values(FAILURES)) {
      installLocation();
      lines.push(await lineOf(fail));
    }
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.at(-1)).toMatch(/New York/);
  });

  it("a page that is not https says what a browser without it says", async () => {
    const missing = await lineOf(FAILURES["not in this browser"]!);
    const insecure = await lineOf(async (root) => {
      installLocation(navigator.geolocation, false);
      await pressNear(root);
      // Chrome has the API there, and refuses.
      if (asked.length > 0) await refuse(REFUSED);
    });
    expect(insecure).toBe(missing);
  });

  it.each<[string, (root: HTMLElement) => Promise<void>]>([
    [
      "`geolocation` is there but undefined",
      async (root) => {
        Object.defineProperty(navigator, "geolocation", {
          configurable: true,
          value: undefined,
        });
        await pressNear(root);
      },
    ],
    [
      "asking throws",
      async (root) => {
        breakLocation(new Error(BROWSER_MESSAGE));
        await pressNear(root);
      },
    ],
    [
      "an error code that does not exist",
      async (root) => {
        await pressNear(root);
        await refuse(99);
      },
    ],
    [
      "an answer that is no place",
      async (root) => {
        await pressNear(root);
        await allow([NaN, NaN]);
      },
    ],
  ])("%s", async (_label, fail) => {
    await lineOf(fail);
  });

  it.each<[string, Point]>([
    ["just south of the box", [-74.0, 40.489]],
    ["just north of the box", [-73.9, 40.921]],
    ["just west of the box", [-74.261, 40.6]],
    ["just east of the box", [-73.699, 40.75]],
    ["0, 0", [0, 0]],
    ["New York with its numbers swapped", [40.7264813, -73.9815627]],
    ["the other side of the world", [73.9815627, -40.7264813]],
  ])("%s is outside New York", async (_label, place) => {
    const line = await lineOf(async (root) => {
      await pressNear(root);
      await allow(place);
    });
    expect(line).toMatch(/New York/);
  });

  it("outside after a success: the map and the dot stay", async () => {
    const { root, map } = await openAtRest();
    await goNear(root, map);
    await restAt(map, THERE);
    await pressNear(root);
    // It may use the place it has, and then nothing can fail.
    if (asked.length === 1) return;
    const moves = map.cameraCalls().length;
    await allow(BOSTON);
    await settle(20);
    expect(map.cameraCalls()).toHaveLength(moves);
    expect(notReady(root)).toEqual([]);
    expect(dotsOn(map)).not.toContainEqual([...BOSTON]);
    expect(locationLines()).toEqual([expect.stringMatching(/New York/)]);
  });
});

describe("it gives up after 10 seconds", () => {
  const pass = (ms: number) =>
    act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  /** Open, with the clock in the hands of the test. */
  async function openWithClock() {
    const page = await openAtRest();
    vi.useFakeTimers();
    return page;
  }

  it("a browser that never answers: waits, then the line of a timeout", async () => {
    const { root, map } = await openWithClock();
    const moves = map.cameraCalls().length;
    await pressNear(root);
    await pass(9_900);
    expect(textOf(nearChip(root))).not.toBe("Near me");
    expect(locationLines().join()).not.toMatch(INSTEAD);
    await pass(200);
    expect(notReady(root)).toEqual([]);
    const given = locationLines();
    expect(given).toEqual([expect.stringMatching(INSTEAD)]);

    // The visitor answers the browser's question at last.
    await allow(EAST_VILLAGE);
    await pass(100);
    expect(map.cameraCalls()).toHaveLength(moves);
    expect(dotsOn(map)).toEqual([]);
    expect(notReady(root)).toEqual([]);
    expect(locationLines()).toEqual(given);

    // The browser's own timeout has the same line.
    await pressNear(root);
    expect(asked).toHaveLength(2);
    await refuse(TIMED_OUT);
    expect(locationLines()).toEqual(given);
  });

  it("not once the answer is there", async () => {
    const { root, map } = await openWithClock();
    await goNear(root, map);
    await pass(30_000);
    expectThere(root, map, EAST_VILLAGE);
  });

  it("a new press has 10 seconds of its own", async () => {
    const { root, map } = await openWithClock();
    await pressNear(root);
    await pass(8_000);
    await refuse(UNAVAILABLE);
    await pressNear(root);
    // 10 seconds after the first press.
    await pass(3_000);
    expect(textOf(nearChip(root))).not.toBe("Near me");
    await allow(EAST_VILLAGE);
    await endGlide(map);
    expectThere(root, map, EAST_VILLAGE);
  });
});

describe("criterion 4: the location stays in the memory of the tab", () => {
  it.each<[string, Point, RegExp]>([
    // Whole, cut or rounded to 3 decimals, or without the point.
    ["in New York", EAST_VILLAGE, /40\.726|73\.98[12]|4072648|7398156/],
    ["in Boston", BOSTON, /42\.36|71\.05[89]|4236008|7105888/],
  ])("%s: no trace of it", async (_label, place, trace) => {
    const written: unknown[] = [];
    const note = (...args: unknown[]) => void written.push(args);
    for (const how of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, how).mockImplementation(note);
    }
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(note);
    vi.spyOn(Document.prototype, "cookie", "set").mockImplementation(note);
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        open = note;
        send = note;
        setRequestHeader = note;
      },
    );
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: note,
    });
    try {
      const { root, map } = await openAtRest("near me");
      await pressNear(root);
      await allow(place);
      await endGlide(map);
      expect(locationLines()).toHaveLength(1);
      const look = () => {
        // What a link or the form would send to the server.
        const sent = [
          ...document.querySelectorAll("[href], [action], [src], input"),
        ].map((each) => [
          each.getAttribute("href"),
          each.getAttribute("action"),
          each.getAttribute("src"),
          (each as HTMLInputElement).value,
        ]);
        written.push(
          window.location.href,
          window.history.state,
          window.name,
          document.cookie,
          { ...localStorage },
          { ...sessionStorage },
          sent,
          visits,
          request.mock.calls,
        );
      };
      look();
      await press(root, "Wi-Fi");
      await drag(map, 200);
      look();
      await submitSearch(root, "quiet near me");
      if (asked.length === 2) await allow(place);
      await endGlide(map);
      look();
      await travel(-1);
      look();
      const text = written
        .map((each) => JSON.stringify(each) + String(each))
        .join("\n");
      expect(text).not.toMatch(trace);
      expect(request).not.toHaveBeenCalled();
      expect(visits).toEqual([]);
      expect(document.body.textContent).not.toMatch(trace);
    } finally {
      Reflect.deleteProperty(navigator, "sendBeacon");
    }
  });

  it("the address is as it was before the press", async () => {
    const { root, map } = await openAtRest({ q: "quiet", with: "wifi" });
    const [before, entries] = [address(), window.history.length];
    await goNear(root, map);
    expect(address()).toBe(before);
    expect(window.history.length).toBe(entries);
  });
});

describe("criterion 5: the dot in words, and unlike a pin", () => {
  it("a region that was there before says the map is centered", async () => {
    const { root, map } = await openAtRest();
    const before = politeRegions();
    await goNear(root, map);
    const saying = locationRegions();
    expect(saying.map(textOf)).toEqual([expect.stringMatching(CENTRED)]);
    expect(before).toContain(saying[0]);
  });

  it("it differs from every pin by more than colour", async () => {
    const { root, map } = await openAtRest();
    await goNear(root, map);
    const { dot, others } = looks(map);
    expect(dot).not.toEqual([]);
    expect(others).not.toEqual([]);
    for (const look of dot) expect(others).not.toContain(look);
  });

  it("the focus stays on the chip, also after the wait", async () => {
    const { root, map } = await openAtRest();
    await goNear(root, map);
    expect(document.activeElement).toBe(chip(root, "Near me"));
  });
});

describe("criterion 6: the list is best first, with no distances", () => {
  it.each(SCREENS)("%s", async (_label, size) => {
    setScreen(size);
    const { root, map } = await openAtRest();
    await goNear(root, map);
    await waitFor(() => expect(rowIds(root)).toEqual(inView(map)));
    // The work friendly cafe first; the one next to the visitor last.
    expect(rowIds(root)[0]).toBe(23);
    expect(rowIds(root).at(-1)).toBe(21);
    expect(textOf(listSheet(root))).not.toMatch(
      /\d\s*(?:m|km|mi|miles?|ft|feet|min|minutes?|blocks?)\b|\bwalk|\bdistance|\bclosest|\bnearest/i,
    );
  });
});
