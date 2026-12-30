// @vitest-environment jsdom
//
// Task 457, criteria 1 to 7: what the home list says and offers when few or no
// cafes are in view, and the lines about what a search could not do. Criterion
// 8 (touch, keyboard, light and dark, 44px, axe) needs a real browser; the
// documents are in home-docs.test.ts.
//
// Fixed here, because the spec leaves it open:
// - "Few" is none, 1 or 2 in view. From 3 on nothing is offered, no "Drop"
//   either. With nothing on, 1 or 2 cafes in view get no offer.
// - "Drop" is offered for any few, also with no match elsewhere. Its number is
//   the cafes that would be in view where the map stands, and a filter is
//   offered only when that is more than now. It never moves the map.
// - "Drop <text of the chip>", then the number, such as "Drop Wi-Fi (12)". For
//   a name both "Drop Name: devocion" and "Drop devocion" will do.
// - "Clear all" is offered only when nothing matches anywhere, and is a link to
//   "/" there: the server sends it, so it works without scripts.
// - "Open now", "near me" and negations filter nothing: with only those on, an
//   empty view says "No cafes here." and offers the way back.
// - "The nearest matches" include those in view. They are measured over the
//   ground, from the middle of the part of the map that nothing covers.
// - Matches that are only off the map: "No matches here.", without "Show the
//   nearest"; the button that shows them (task 453) is the way on.
// - Until the map has said what it shows, or without WebGL, nothing is offered
//   that needs it: no "Show the nearest", no "Drop", no "No matches here.".
// Left open: the wording for one match alone ("Show the nearest 1"), the order
// of equal counts, whether "Clear all" adds a history entry, and the lines
// about wishes that no cafe is confirmed for.
//
// Real data (read-only select, 2026-12-30): helpers/known-cafes.ts, with the
// cafes of helpers/home-area.ts; the searches of helpers/searches.ts over the
// fixture. Writes: none, the page only reads.
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
// Load the fake link and the fake map once, before `vi.resetModules()` gives the
// page new modules: a second copy of the fake map would not be the one read here.
import "next/link";
import "maplibre-gl";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_WEBGL_MESSAGE } from "@/components/map/public-map";
import { homeCafes } from "@/lib/home/home-cafes";
import { matches } from "@/lib/home/home-state";
import type { PublicDataset } from "@/lib/public/data";
import { endGlide, fake, type FakeMap } from "./helpers/fake-maplibre";
import { AREA, FAR, UNMAPPED } from "./helpers/home-area";
import {
  address,
  addressState,
  expectState,
  HOURS_LINE,
  matchCount,
  press,
  pressed,
  submitSearch,
} from "./helpers/home-chips";
import { resetNavigation, visits } from "./helpers/home-navigation";
import {
  asOwnerDataset,
  homeElement,
  homeMap,
  listSheet,
  OPENING,
  openHome,
  rowIds,
  rowLinks,
  searchInput,
  sheetHeader,
  textOf,
  type SearchParams,
} from "./helpers/home-page";
import {
  BACK,
  boxOf,
  CLAIMS,
  CLEAR_ALL,
  drops,
  expectedOffers,
  inView,
  listContent,
  mappedOf,
  metres,
  middleOfView,
  NEAREST,
  nearestCount,
  nearestTo,
  NO_CAFES_HERE,
  NONE_ANYWHERE,
  NONE_HERE,
  offer,
  offerNames,
  offerProblems,
  offers,
  surelyNearestTo,
  toggle,
} from "./helpers/home-offers";
import {
  beside,
  installScreen,
  isUncovered,
  PHONE,
  restAt,
  SCREENS,
  setScreen,
  type Point,
} from "./helpers/home-screen";
import { knownCafes } from "./helpers/known-cafes";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  dataset,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "./helpers/search-cafes";
import { stylesOf } from "./helpers/search-items";
import { idsOn, settle } from "./helpers/search-map";
import {
  CAFE_NAMES,
  COLLIDING_NAMES,
  LOCATION_HINTS,
} from "./helpers/searches";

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

function serve(data: PublicDataset): PublicDataset {
  state.data = deepFreeze(asOwnerDataset(data));
  return data;
}

// Cafes ----------------------------------------------------------------------

const HERE: Point = OPENING.center;
/** Far outside every window that shows HERE. */
const THERE = beside(4000, 0);
const SEA: Point = [-73.2, 40.2];
const WILLIAMSBURG: Point = [-73.9571, 40.7081];

type Known = Readonly<Record<string, string>>;
const WIFI: Known = { wifi: "good" };
const OUTLETS: Known = { outlets: "many" };
const QUIET: Known = { noise: "quiet" };
const LAPTOP: Known = { laptop_friendly: "yes" };

type Entry = readonly [id: number, place: Point, known?: Known, name?: string];

const cafesOf = (entries: readonly Entry[]): SearchCafe[] =>
  entries.map(([id, [longitude, latitude], , name]) =>
    searchCafe({
      id,
      name: name ?? `PLACE ${String.fromCharCode(64 + id)}`,
      longitude,
      latitude,
    }),
  );

const build = (
  entries: readonly Entry[],
  off: readonly Entry[] = [],
): PublicDataset =>
  dataset(
    [
      ...cafesOf(entries),
      ...cafesOf(off).map((cafe) => ({
        ...cafe,
        latitude: null,
        longitude: null,
      })),
    ],
    [...entries, ...off].flatMap(([id, , known]) =>
      known === undefined ? [] : [searchMention(id, known)],
    ),
  );

/** `count` cafes in view at HERE, or at another place, 20px apart. */
const row = (
  first: number,
  count: number,
  known?: Known,
  [right, below]: readonly [number, number] = [-90, 0],
): Entry[] =>
  Array.from({ length: count }, (_, i) => [
    first + i,
    beside(right + i * 20, below),
    known,
  ]);

/** Out of view from HERE, each further to the right. */
const away = (first: number, count: number, known?: Known): Entry[] =>
  row(first, count, known, [3900, 0]);

// Opening and reading --------------------------------------------------------

async function openAtRest(params: SearchParams | string = {}) {
  const root = await openHome(params);
  const map = await homeMap();
  await endGlide(map);
  return { root, map };
}

const listText = (root: HTMLElement) => textOf(listContent(root));
const times = (text: string, part: string) => text.split(part).length - 1;

const expectRows = (root: HTMLElement, ids: readonly number[]) =>
  waitFor(() =>
    expect([...rowIds(root)].sort((a, b) => a - b)).toEqual(
      [...ids].sort((a, b) => a - b),
    ),
  );

const heading = (root: HTMLElement) =>
  within(listSheet(root)).getByRole("heading", { level: 2 });

/** Uses an offer as a hand or the Enter key does; the map comes to rest. */
async function choose(
  root: HTMLElement,
  map: FakeMap,
  start: string,
): Promise<void> {
  const target = offer(root, start);
  target.focus();
  await act(async () => {
    // False: the browser must not follow the link.
    const follows = fireEvent.click(target);
    if (target.tagName === "A") expect(follows, "a page load").toBe(false);
  });
  if (map.glide !== null) await endGlide(map);
  await settle(20);
}

/** The offers, with each "Drop" as its label and number. */
const offered = (root: HTMLElement) => ({
  nearest: nearestCount(root),
  drops: drops(root).map(({ label, count }) => `${label} ${count}`),
  other: offerNames(root).filter((name) => !/^(?:Drop|Show the)/.test(name)),
});

/** The header's number: "3 matches" or "3 in view". */
function headerCount(root: HTMLElement): number | null {
  const found = /(\d[\d,]*) (?:in view|match)/.exec(sheetHeader(root));
  return found === null ? null : Number(found[1]!.replaceAll(",", ""));
}

const originalMatchMedia = window.matchMedia;
const globalWindow = window;
const request = vi.fn(() => Promise.reject(new Error("a request was made")));

beforeEach(() => {
  fake.reset();
  resetNavigation();
  // A new tab: the place is remembered in memory.
  vi.resetModules();
  installScreen(PHONE);
  request.mockClear();
  vi.stubGlobal("fetch", request);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function expectNoRequest(): void {
  expect(visits, "asked for through Next's router").toEqual([]);
  expect(request).not.toHaveBeenCalled();
}

describe("criterion 1: the text and the buttons of each state", () => {
  /** One message at most, once. */
  function expectMessage(root: HTMLElement, wanted: string | null): void {
    for (const each of [NONE_HERE, NO_CAFES_HERE, NONE_ANYWHERE]) {
      expect(times(listText(root), each), each).toBe(each === wanted ? 1 : 0);
    }
    expect(listText(root)).not.toMatch(/try zooming out|show all cafes/i);
    expect(listText(root)).not.toMatch(CLAIMS);
    // The header stays small.
    expect(sheetHeader(root)).not.toMatch(/no matches|no cafes|drop|nearest/i);
  }

  it.each(SCREENS)("%s: none in view, matches elsewhere", async (_l, size) => {
    setScreen(size);
    serve(build([...row(1, 4), ...away(11, 7, WIFI)]));
    const { root } = await openAtRest({ with: "wifi" });
    await expectRows(root, []);
    expectMessage(root, NONE_HERE);
    expect(offered(root)).toEqual({
      nearest: 5,
      drops: ["Wi-Fi 4"],
      other: [],
    });
    expect(offerNames(root)[0]).toMatch(/^Show the nearest 5\b/);
  });

  it.each([1, 2])("%i in view, more elsewhere", async (count) => {
    serve(
      build([
        ...row(1, count, WIFI),
        ...row(5, 3, undefined, [-90, 40]),
        ...away(11, 7, WIFI),
      ]),
    );
    const { root } = await openAtRest({ with: "wifi" });
    await expectRows(
      root,
      row(1, count).map(([id]) => id),
    );
    expectMessage(root, null);
    expect(offered(root)).toEqual({
      nearest: 5,
      drops: [`Wi-Fi ${count + 3}`],
      other: [],
    });
    // Under the rows.
    const last = rowLinks(root).at(-1)!;
    for (const each of offers(root)) {
      expect(
        last.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("3 in view: nothing is offered, though there are more elsewhere", async () => {
    serve(
      build([
        ...row(1, 3, WIFI),
        ...row(5, 3, undefined, [-90, 40]),
        ...away(11, 7, WIFI),
      ]),
    );
    const { root } = await openAtRest({ with: "wifi" });
    await expectRows(root, [1, 2, 3]);
    expectMessage(root, null);
    expect(offerNames(root)).toEqual([]);
  });

  it.each([
    ["1 elsewhere", 0, 1, 1],
    ["4 elsewhere", 0, 4, 4],
    ["5 elsewhere", 0, 5, 5],
    ["6 elsewhere", 0, 6, 5],
    ["2 here, 1 elsewhere", 2, 1, 3],
    ["2 here, 3 elsewhere", 2, 3, 5],
    ["2 here, 4 elsewhere", 2, 4, 5],
    ["1 here, none elsewhere", 1, 0, null],
    ["2 here, none elsewhere", 2, 0, null],
  ])("%s: the N of the nearest", async (_label, here, there, nearest) => {
    serve(build([...row(1, here, WIFI), ...away(11, there, WIFI)]));
    const { root } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(matchCount(root)).toBe(here));
    await waitFor(() => expect(nearestCount(root)).toBe(nearest));
    expectMessage(root, here === 0 ? NONE_HERE : null);
  });

  it("no match anywhere: Drop for what helps, and Clear all", async () => {
    serve(
      build([
        ...row(1, 2, WIFI),
        ...row(5, 3, QUIET, [-90, 40]),
        ...away(11, 4, OUTLETS),
      ]),
    );
    const { root } = await openAtRest({ with: "wifi,quiet,open" });
    await expectRows(root, []);
    expectMessage(root, NONE_ANYWHERE);
    expect(offered(root)).toEqual({
      nearest: null,
      drops: ["Wi-Fi 3", "Quiet 2"],
      other: [CLEAR_ALL],
    });
  });

  it("no match anywhere, and no one filter to blame: Clear all alone", async () => {
    serve(build([...row(1, 3), ...away(11, 2, WIFI)]));
    // Without Quiet 2 match, but not here.
    const { root } = await openAtRest({ with: "wifi,quiet" });
    await expectRows(root, []);
    expectMessage(root, NONE_ANYWHERE);
    expect(offerNames(root)).toEqual([CLEAR_ALL]);
  });

  it.each<[string, SearchParams]>([
    ["nothing on", {}],
    ["Open now alone", { with: "open" }],
    ["near me", { q: "near me" }],
    ["a negation", { q: "no wifi" }],
  ])("%s, at sea: the way back to the cafes", async (_label, params) => {
    serve(build(row(1, 4, WIFI)));
    const { root, map } = await openAtRest(params);
    expect(offerNames(root)).toEqual([]);
    expectMessage(root, null);
    await restAt(map, SEA);
    await expectRows(root, []);
    expectMessage(root, NO_CAFES_HERE);
    expect(offerNames(root)).toEqual([BACK]);
  });

  it("nothing on, 1 or 2 cafes in view: no offer", async () => {
    serve(build([...row(1, 2), ...away(11, 1)]));
    const { root, map } = await openAtRest();
    await expectRows(root, [1, 2]);
    expect(offerNames(root)).toEqual([]);
    await restAt(map, THERE);
    await expectRows(root, [11]);
    expect(offerNames(root)).toEqual([]);
    expectMessage(root, null);
  });

  it("the offers follow the map", async () => {
    serve(build([...row(1, 4), ...away(11, 3, WIFI)]));
    const { root, map } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(offerNames(root)).toHaveLength(2));
    await restAt(map, THERE);
    await expectRows(root, [11, 12, 13]);
    expect(offerNames(root)).toEqual([]);
    await restAt(map, SEA);
    await expectRows(root, []);
    expectMessage(root, NONE_HERE);
    // Nothing at sea, with or without Wi-Fi.
    expect(offered(root)).toEqual({ nearest: 3, drops: [], other: [] });
  });

  it("Show the nearest is the main button; the others are not", async () => {
    serve(build([...row(1, 4), ...away(11, 7, WIFI)]));
    const { root } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(nearestCount(root)).toBe(5));
    const fill = async (start: string) =>
      (await stylesOf(offer(root, start))).get("background-color");
    const main = await fill(NEAREST);
    expect(main).toBeTruthy();
    expect(await fill("Drop ")).not.toBe(main);
    for (const each of offers(root)) {
      expect(each.tagName).toBe("BUTTON");
    }
  });
});

describe("Drop: at most 3, most cafes first, only those that help", () => {
  const all = { ...WIFI, ...OUTLETS, ...QUIET, ...LAPTOP };
  const but = (key: string): Known =>
    Object.fromEntries(Object.entries(all).filter(([each]) => each !== key));

  it("four filters on: the one that adds least is left out", async () => {
    serve(
      build([
        ...row(1, 1, but("wifi"), [-90, -60]),
        ...row(5, 2, but("outlets"), [-90, -30]),
        ...row(10, 3, but("noise"), [-90, 0]),
        ...row(15, 4, but("laptop_friendly"), [-90, 30]),
        // `work_friendly` is null, so nothing says laptop for the last four.
        ...away(21, 1, all),
      ]),
    );
    const { root } = await openAtRest({
      q: "laptop",
      with: "wifi,outlets,quiet,open",
    });
    await waitFor(() =>
      expect(offered(root)).toEqual({
        nearest: 1,
        drops: ["Laptop friendly 4", "Quiet 3", "Outlets 2"],
        other: [],
      }),
    );
  });

  it("a filter that would add only cafes elsewhere is not offered", async () => {
    serve(
      build([
        ...row(1, 1, { ...WIFI, ...QUIET }),
        ...row(5, 2, WIFI, [-90, 40]),
        ...away(11, 6, QUIET),
      ]),
    );
    const { root } = await openAtRest({ with: "wifi,quiet" });
    await waitFor(() =>
      expect(offered(root)).toEqual({
        nearest: null,
        drops: ["Quiet 3"],
        other: [],
      }),
    );
  });

  it("nor one that would add only a cafe without a place", async () => {
    serve(build(row(1, 1, WIFI), [[31, HERE, QUIET]]));
    const { root } = await openAtRest({ with: "wifi" });
    await expectRows(root, [1]);
    expect(offerNames(root)).toEqual([]);
  });

  it("a place and a name, by the words of their chips", async () => {
    serve(
      build([
        ...row(1, 4),
        [21, WILLIAMSBURG, WIFI, "BERRY ROOM"],
        [22, [WILLIAMSBURG[0], WILLIAMSBURG[1] + 0.001], WIFI, "GRAND"],
      ]),
    );
    const { root, map } = await openAtRest("Williamsburg");
    await expectRows(root, [21, 22]);
    expect(offerNames(root)).toEqual([]);
    await restAt(map, HERE);
    await waitFor(() =>
      expect(offered(root)).toEqual({
        nearest: 2,
        drops: ["Williamsburg 4"],
        other: [],
      }),
    );
    await submitSearch(root, "berry room");
    await endGlide(map);
    await restAt(map, HERE);
    await waitFor(() => expect(offered(root).drops).toEqual(["berry room 4"]));
    await choose(root, map, "Drop ");
    expectState(root, { q: "", with: [] });
    await expectRows(root, [1, 2, 3, 4]);
  });

  it("a number of thousands is the number in view", async () => {
    const many = Array.from({ length: 1234 }, (_, i): Entry => [
      i + 1,
      beside((i % 40) * 4 - 80, (i % 23) * 4 - 44),
      undefined,
      `CAFE ${i}`,
    ]);
    serve(build([...many, [5000, THERE, WIFI, "FAR"]]));
    const { root, map } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(offered(root).drops).toEqual(["Wi-Fi 1234"]));
    expect(offerNames(root).join()).toContain("1,234");
    await choose(root, map, "Drop Wi-Fi");
    expect(sheetHeader(root)).toContain("1,234 in view");
  });
});

describe("criterion 2: Show the nearest N", () => {
  /** Uses the button and says what the map was asked for. */
  async function showNearest(root: HTMLElement, map: FakeMap) {
    const before = map.cameraCalls().length;
    const fits = vi.spyOn(map, "cameraForBounds");
    await choose(root, map, NEAREST);
    const asked = fits.mock.calls.map(([bounds]) =>
      (bounds as number[][]).flat(),
    );
    fits.mockRestore();
    return { asked, moves: map.cameraCalls().length - before };
  }

  /** The five nearest of these places are 1 to 5; the others are 11 and up. */
  const CASES: ReadonlyArray<[string, readonly Point[], readonly Point[]]> = [
    [
      "the middle of what is uncovered counts, across",
      [
        beside(0, 1000),
        beside(10, 1000),
        beside(20, 1000),
        beside(-10, 1000),
        beside(1050, 0),
      ],
      // Nearer to the middle of a desktop's whole window.
      [beside(-1150, 0), beside(-2000, 0)],
    ],
    [
      "and down",
      [
        beside(700, 0),
        beside(710, 0),
        beside(720, 0),
        beside(-700, 0),
        beside(0, -750),
      ],
      // Nearer to the middle of a phone's whole window.
      [beside(0, 850)],
    ],
    [
      "metres, not degrees",
      [
        beside(700, 0),
        beside(705, 0),
        beside(-700, 0),
        beside(-705, 0),
        [HERE[0] + 0.03, HERE[1]],
      ],
      [[HERE[0], HERE[1] + 0.026]],
    ],
    [
      "over the whole city",
      [
        [-73.95, 40.78],
        [-73.92, 40.76],
        [-73.99, 40.67],
        [-73.93, 40.7],
        [-73.96, 40.69],
      ],
      [
        [-74.2445, 40.5099],
        [-73.7028, 40.7519],
        [-73.9, 40.9137],
      ],
    ],
    [
      "five at one address",
      Array.from({ length: 5 }, () => beside(900, 0)),
      [beside(2000, 0)],
    ],
  ];

  it.each(
    SCREENS.flatMap(([label, size]) =>
      CASES.map(([name, near, far]) => [label, name, size, near, far] as const),
    ),
  )("%s: %s", async (_l, _n, size, near, far) => {
    setScreen(size);
    const data = serve(
      build([
        ...near.map((place, i): Entry => [i + 1, place, WIFI]),
        ...far.map((place, i): Entry => [i + 11, place, WIFI]),
        // Nearer, but no match.
        ...row(21, 3, undefined, [-90, 0]),
      ]),
    );
    const { root, map } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(nearestCount(root)).toBe(5));
    const found = matches(homeCafes(data), addressState());
    const nearest = nearestTo(middleOfView(map), found);
    expect(
      nearest.map(({ id }) => id).sort((a, b) => a - b),
      "the case itself",
    ).toEqual([1, 2, 3, 4, 5]);
    const entries = window.history.length;

    const { asked, moves } = await showNearest(root, map);
    expect(moves, "one move").toBe(1);
    const { west, south, east, north } = boxOf(nearest);
    expect(asked).toEqual([[west, south, east, north]]);
    for (const { id, longitude, latitude } of nearest) {
      expect(isUncovered(map, [longitude, latitude]), `cafe ${id}`).toBe(true);
    }
    await waitFor(() =>
      expect(rowIds(root)).toEqual(expect.arrayContaining([1, 2, 3, 4, 5])),
    );
    // The chips stay on, and only matches are pins.
    expectState(root, { q: "", with: ["wifi"] });
    expect(idsOn(map)).toEqual(found.map(({ id }) => id).sort((a, b) => a - b));
    expect(window.history.length).toBe(entries);
    expectNoRequest();
  });

  it("those in view count among the nearest", async () => {
    serve(build([...row(1, 2, WIFI), ...away(11, 7, WIFI)]));
    const { root, map } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(nearestCount(root)).toBe(5));
    const { moves } = await showNearest(root, map);
    expect(moves).toBe(1);
    await waitFor(() =>
      expect(rowIds(root)).toEqual(expect.arrayContaining([1, 2, 11, 12, 13])),
    );
  });

  it("one match alone: near enough to see its street", async () => {
    serve(build([...row(1, 3), ...away(11, 1, WIFI)]));
    const { root, map } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(nearestCount(root)).toBe(1));
    await showNearest(root, map);
    await expectRows(root, [11]);
    expect(map.getZoom()).toBeGreaterThanOrEqual(12);
    expect(map.getZoom()).toBeLessThanOrEqual(15);
  });

  it("works again after the map was moved away, and from there", async () => {
    serve(
      build([
        ...away(1, 5, WIFI),
        ...row(11, 5, WIFI, [-4100, 0]),
        ...row(21, 3),
      ]),
    );
    const { root, map } = await openAtRest({ with: "wifi" });
    for (const [from, ids] of [
      [beside(300, 0), [1, 2, 3, 4, 5]],
      [beside(300, 0), [1, 2, 3, 4, 5]],
      [beside(-300, 0), [11, 12, 13, 14, 15]],
    ] as const) {
      await restAt(map, from);
      await waitFor(() => expect(nearestCount(root)).toBe(5));
      expect((await showNearest(root, map)).moves).toBe(1);
      await expectRows(root, ids);
    }
  });

  it("matches without a place are never among them", async () => {
    serve(
      build(
        [...row(1, 3), ...away(11, 2, WIFI)],
        [
          [31, HERE, WIFI],
          [32, HERE, WIFI],
        ],
      ),
    );
    const { root, map } = await openAtRest({ with: "wifi" });
    await waitFor(() => expect(nearestCount(root)).toBe(2));
    await showNearest(root, map);
    await expectRows(root, [11, 12]);
  });
});

describe("criterion 3: Drop turns off one filter", () => {
  const FEW = build([
    ...row(1, 3, OUTLETS),
    ...row(5, 2, { ...WIFI, ...OUTLETS }, [-90, 40]),
    ...away(11, 3, { ...WIFI, ...OUTLETS }),
    ...row(15, 4, WIFI, [-90, -40]),
    ...row(21, 1, undefined, [90, 40]),
  ]);

  it.each<[string, SearchParams, string, string, string[]]>([
    ["tapped", { with: "wifi,outlets" }, "", "outlets", ["Outlets"]],
    ["typed", { q: "wifi outlets" }, "outlets", "", ["Outlets"]],
    [
      "typed and tapped",
      { q: "WiFi", with: "wifi,outlets" },
      "",
      "outlets",
      ["Outlets"],
    ],
    [
      "typed in three ways",
      { q: "internet cafe with wi-fi wireless", with: "outlets,open" },
      "cafe with",
      "outlets,open",
      ["Outlets", "Open now"],
    ],
  ])("Wi-Fi, %s", async (_label, params, q, tapped, on) => {
    serve(FEW);
    const { root, map } = await openAtRest(params);
    await expectRows(root, [5, 6]);
    const wanted = drops(root).find(({ label }) => label === "Wi-Fi")!;
    expect(wanted).toEqual({ label: "Wi-Fi", count: 5 });
    const [moves, entries] = [map.cameraCalls().length, window.history.length];
    await choose(root, map, "Drop Wi-Fi");
    expectState(root, {
      q,
      with: tapped === "" ? [] : (tapped.split(",") as never),
    });
    expect(pressed(root)).toEqual(on);
    await expectRows(root, [1, 2, 3, 5, 6]);
    expect(matchCount(root)).toBe(5);
    expect(map.cameraCalls().slice(moves), "the map stays").toEqual([]);
    expect(window.history.length, "a chip replaces the entry").toBe(entries);
    expectNoRequest();
  });

  it("every Drop there is: its number is the number in view afterwards", async () => {
    serve(FEW);
    for (const label of ["Wi-Fi", "Outlets"]) {
      const { root, map } = await openAtRest({ with: "wifi,outlets" });
      await waitFor(() => expect(drops(root)).toHaveLength(2));
      const { count } = drops(root).find((each) => each.label === label)!;
      await choose(root, map, `Drop ${label}`);
      await waitFor(() => expect(headerCount(root)).toBe(count));
      expect(rowIds(root)).toHaveLength(count);
    }
  });
});

describe("criterion 4: Clear all", () => {
  const NOTHING = build([...row(1, 3, WIFI), ...away(11, 2, QUIET)]);

  it.each<[string, SearchParams]>([
    ["chips", { with: "wifi,quiet,open" }],
    ["words", { q: "quiet wifi zzyzx" }],
    ["words and chips", { q: "quiet", with: "wifi,outlets" }],
    ["a place without a cafe", { q: "Astoria" }],
  ])("%s: everything is off, the map stays", async (_label, params) => {
    serve(NOTHING);
    const { root, map } = await openAtRest(params);
    await restAt(map, beside(10, 10), 14.5);
    const [moves, center] = [map.cameraCalls().length, map.getCenter()];
    await choose(root, map, CLEAR_ALL);
    expect(address()).toBe("/");
    expectState(root, { q: "", with: [] });
    await settle();
    expect(map.cameraCalls().slice(moves)).toEqual([]);
    expect(map.getCenter()).toEqual(center);
    await expectRows(root, [1, 2, 3]);
    expect(idsOn(map)).toEqual([1, 2, 3, 11, 12]);
    expectNoRequest();
  });

  it("words typed but not sent go too", async () => {
    serve(NOTHING);
    const { root, map } = await openAtRest({ with: "wifi,quiet" });
    fireEvent.input(searchInput(root), { target: { value: "half a wo" } });
    await choose(root, map, CLEAR_ALL);
    expect(searchInput(root).value).toBe("");
    expect(address()).toBe("/");
  });

  it("the server sends it as a link, and nothing that needs the map", async () => {
    serve(NOTHING);
    for (const params of [{ with: "wifi,quiet" }, { q: "Astoria" }, {}]) {
      const element = await homeElement(params);
      vi.stubGlobal("window", undefined);
      let html: string;
      try {
        html = renderToString(element);
      } finally {
        vi.stubGlobal("window", globalWindow);
      }
      const body = new DOMParser().parseFromString(html, "text/html").body;
      const nothing = Object.keys(params).length > 0;
      expect(offerNames(body)).toEqual(nothing ? [CLEAR_ALL] : []);
      expect(times(listText(body), NONE_ANYWHERE)).toBe(nothing ? 1 : 0);
      if (nothing) {
        expect(offer(body, CLEAR_ALL).getAttribute("href")).toBe("/");
      }
    }
  });
});

describe("Back to New York cafes", () => {
  it.each(SCREENS)("%s: the opening area, each time", async (_l, size) => {
    setScreen(size);
    serve(build([...row(1, 4), ...away(11, 2)]));
    const { root, map } = await openAtRest({ with: "open" });
    for (const [place, zoom] of [
      [SEA, 15],
      [[-76, 40.5], 9],
      [SEA, 15],
    ] as const) {
      await restAt(map, place, zoom);
      await expectRows(root, []);
      const moves = map.cameraCalls().length;
      await choose(root, map, BACK);
      expect(map.cameraCalls()).toHaveLength(moves + 1);
      const [lng, lat] = middleOfView(map);
      expect(lng).toBeCloseTo(HERE[0], 4);
      expect(lat).toBeCloseTo(HERE[1], 4);
      expect(map.getZoom()).toBeCloseTo(OPENING.zoom, 2);
      await expectRows(root, [1, 2, 3, 4]);
      expect(offerNames(root)).toEqual([]);
    }
    expect(address(), "Open now stays on").toBe("/?with=open");
    expectNoRequest();
  });
});

describe("criterion 6: the focus and the new count", () => {
  const polite = () =>
    [
      ...document.querySelectorAll('[aria-live], [role="status"], output'),
    ].filter((each) => (each.getAttribute("aria-live") ?? "polite") !== "off");

  const CASES: ReadonlyArray<
    [string, SearchParams, Point | null, string, RegExp]
  > = [
    [NEAREST, { with: "wifi" }, null, NEAREST, /(?<!\d)5 matches/],
    ["Drop", { with: "wifi" }, null, "Drop Wi-Fi", /(?<!\d)4 in view/],
    [
      "a Drop that leaves another",
      { with: "wifi,quiet" },
      null,
      "Drop Wi-Fi",
      /(?<!\d)1 match(?!e)/,
    ],
    [CLEAR_ALL, { with: "wifi,quiet" }, null, CLEAR_ALL, /(?<!\d)4 in view/],
    [BACK, {}, SEA, BACK, /(?<!\d)4 in view/],
  ];

  it.each(
    SCREENS.flatMap(([label, size]) =>
      CASES.map((each) => [label, each[0], size, each] as const),
    ),
  )("%s, %s", async (_l, _n, size, [, params, from, start, said]) => {
    setScreen(size);
    serve(
      build([
        ...row(1, 3),
        ...row(5, 1, QUIET, [0, 40]),
        ...away(11, 5, WIFI),
        // Not among the nearest 5: a list of all matches in between is heard.
        [21, beside(30_000, 0), WIFI],
      ]),
    );
    const { root, map } = await openAtRest(params);
    if (from !== null) await restAt(map, from);
    await waitFor(() => offer(root, start));
    const regions = polite();
    const heard: string[] = [];
    const watcher = new MutationObserver(() => {
      const now = polite().map(textOf).join(" / ");
      if (heard.at(-1) !== now) heard.push(now);
    });
    watcher.observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    const before = polite().map(textOf).join(" / ");
    await choose(root, map, start);
    await settle(350);
    watcher.disconnect();
    expect(document.activeElement).toBe(heading(root));
    // Once, in one region that was there before.
    const news = heard.filter((each, i) => each !== (heard[i - 1] ?? before));
    expect(news).toHaveLength(1);
    expect(news[0]).toMatch(said);
    const saying = polite().filter((each) => said.test(textOf(each)));
    expect(saying).toHaveLength(1);
    expect(regions).toContain(saying[0]);
    expect(saying[0]!.querySelector("a, button")).toBeNull();
  });
});

describe("the lines on what a search could not do", () => {
  const CAFES = build([...row(1, 4, WIFI), ...away(11, 2, QUIET)]);

  /** The words stand in one paragraph of the list, once. */
  async function lineWith(q: string, words: readonly string[]) {
    serve(CAFES);
    const { root } = await openAtRest(q);
    const lines = [...listContent(root).querySelectorAll("p")]
      .map(textOf)
      .filter((text) => words.some((word) => text.includes(word)));
    expect(lines).toHaveLength(1);
    for (const word of words) expect(times(lines[0]!, word), word).toBe(1);
    expect(sheetHeader(root)).not.toContain(words[0]);
    expect(listText(root)).not.toMatch(CLAIMS);
    return { root, line: lines[0]! };
  }

  it.each([
    ["a name", "zzyzx", ["zzyzx"]],
    ["two words, one twice", "cozy vintage cozy", ["cozy", "vintage"]],
    ["a negation", "no wifi", ["no wifi"]],
    [
      "two negations, one twice",
      "no wifi without laptops no wifi",
      ["no wifi", "without laptops"],
    ],
    ["a name with accents and an emoji", "Zzÿzx ☕", ["zzyzx"]],
  ])("%s: one line, and the cafes are there", async (_label, q, words) => {
    const { root, line } = await lineWith(q, words);
    expect(line).toMatch(/left|ignored|not used/i);
    await expectRows(root, [1, 2, 3, 4]);
    // Before the rows, so that it is read first.
    const shown = [...listSheet(root).querySelectorAll("p")].find((each) =>
      textOf(each).includes(words[0]!),
    )!;
    expect(
      shown.compareDocumentPosition(rowLinks(root)[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("a name and a negation: a line each", async () => {
    serve(CAFES);
    const { root } = await openAtRest("zzyzx no laptops");
    expect(times(listText(root), "zzyzx")).toBe(1);
    expect(times(listText(root), "no laptops")).toBe(1);
  });

  it.each(["", "   ", "place", "cafe in nyc", "茶水站", "wifi"])(
    "%j has none",
    async (q) => {
      serve(CAFES);
      const { root } = await openAtRest(q);
      expect(listText(root)).not.toMatch(/left (?:it|them) out|ignored/i);
    },
  );

  it("a word of 200 letters breaks, so a phone does not scroll sideways", async () => {
    const word = "z".repeat(200);
    const { root } = await lineWith(word, [word]);
    let element: Element | null = [
      ...listSheet(root).querySelectorAll("p"),
    ].find((each) => textOf(each).includes(word))!;
    let breaks = false;
    while (element !== null && element !== root) {
      const styles = await stylesOf(element);
      breaks ||=
        /^(?:break-word|anywhere)$/.test(styles.get("overflow-wrap") ?? "") ||
        styles.get("word-break") === "break-all";
      element = element.parentElement;
    }
    expect(breaks).toBe(true);
  });

  it("matches only off the map: one line, and the way to them", async () => {
    serve(build(row(1, 3), [[31, HERE, WIFI]]));
    const { root } = await openAtRest({ with: "wifi" });
    await expectRows(root, []);
    expect(times(listText(root), NONE_HERE)).toBe(1);
    expect(listText(root)).not.toContain(NONE_ANYWHERE);
    expect(listText(root).match(/not on the map/gi)).toHaveLength(1);
    expect(offered(root)).toMatchObject({ nearest: null, drops: ["Wi-Fi 3"] });
    fireEvent.click(toggle(root)!);
    await expectRows(root, [31]);
  });
});

describe("before the map has said what it shows", () => {
  it("nothing is offered that needs it", async () => {
    serve(build([...row(1, 4), ...away(11, 1, WIFI)]));
    const root = await openHome({ with: "wifi" });
    expect(rowIds(root)).toEqual([11]);
    expect(offerNames(root)).toEqual([]);
    expect(listText(root)).not.toContain(NONE_HERE);
    const map = await homeMap();
    await endGlide(map);
    await waitFor(() => expect(nearestCount(root)).toBe(1));
  });

  it("without WebGL: no offer but Clear all, and that works", async () => {
    fake.constructorError = new Error("Failed to initialize WebGL");
    serve(build([...row(1, 4), ...away(11, 1, WIFI)]));
    const root = await openHome({ with: "wifi" });
    await waitFor(() => expect(textOf(root)).toContain(NO_WEBGL_MESSAGE));
    expect(offerNames(root)).toEqual([]);
    await press(root, "Quiet");
    expect(offerNames(root)).toEqual([CLEAR_ALL]);
    await act(async () => void fireEvent.click(offer(root, CLEAR_ALL)));
    expect(address()).toBe("/");
    await expectRows(root, [1, 2, 3, 4]);
    expect(document.activeElement).toBe(heading(root));
  });

  it("no cafes at all: no crash and no claim", async () => {
    serve(dataset([]));
    const { root, map } = await openAtRest({ with: "wifi" });
    await restAt(map, SEA);
    expect(rowIds(root)).toEqual([]);
    expect(offerNames(root)).toEqual([CLEAR_ALL]);
    expect(listText(root)).not.toMatch(CLAIMS);
  });
});

describe("sweep over the real cafes that something is known of", () => {
  const STOPS: readonly (readonly [string, Point, number])[] = [
    ["the opening", HERE, 15],
    ["closer", [-73.9887, 40.7262], 16.5],
    ["Williamsburg", WILLIAMSBURG, 15],
    ["Astoria", [-73.92, 40.764], 14],
    ["Staten Island", [-74.15, 40.58], 13],
    ["Kew Gardens", [-73.83, 40.71], 14],
    ["at sea", SEA, 14],
    ["the whole city", [-73.95, 40.72], 10],
  ];
  /** Each is one chip from the one before: all 8 sets of the three. */
  const PRESSES = [
    null,
    "Quiet",
    "Outlets",
    "Quiet",
    "Wi-Fi",
    "Quiet",
    "Outlets",
    "Quiet",
  ];

  // No cafe of Queens is known to be quiet and to have outlets.
  it.each(
    SCREENS.flatMap(([label, size]) =>
      ["", "Queens"].map((q) => [label, q, size] as const),
    ),
  )(
    "%s, %j: criteria 1, 2, 3 and 5 for every set of chips and place",
    async (_label, q, size) => {
      setScreen(size);
      const data = serve(knownCafes([...AREA, ...FAR, ...UNMAPPED]));
      const cafes = homeCafes(data);
      const { root, map } = await openAtRest(q);
      const seen = { nearest: 0, drops: 0, clear: 0, back: 0, plain: 0 };
      const wrong: string[] = [];
      for (const chip of PRESSES) {
        if (chip !== null) await press(root, chip);
        for (const [name, place, zoom] of STOPS) {
          await restAt(map, place, zoom);
          const of = addressState();
          const at = `${address()} ${name}`;
          const found = matches(cafes, of);
          await waitFor(() =>
            expect(rowIds(root), at).toEqual(
              inView(map, found)
                .slice(0, 30)
                .map(({ id }) => id),
            ),
          );
          const wanted = expectedOffers(cafes, of, map);
          const problems = offerProblems(root, wanted);
          wrong.push(...problems.map((each) => `${at}: ${each}`));
          if (problems.length > 0) continue;
          seen.nearest += wanted.nearest === null ? 0 : 1;
          seen.clear += wanted.other.includes(CLEAR_ALL) ? 1 : 0;
          seen.back += wanted.other.includes(BACK) ? 1 : 0;
          seen.plain += offers(root).length === 0 ? 1 : 0;

          for (const { label, count } of drops(root)) {
            seen.drops += 1;
            await choose(root, map, `Drop ${label}`);
            if (headerCount(root) !== count) {
              wrong.push(`${at}: Drop ${label} gives ${headerCount(root)}`);
            }
            if (label === q) {
              await submitSearch(root, q);
              if (map.glide !== null) await endGlide(map);
              await restAt(map, place, zoom);
            } else await press(root, label);
            expect(addressState(), at).toEqual(of);
          }
          if (wanted.nearest !== null) {
            const nearest = surelyNearestTo(middleOfView(map), found);
            await choose(root, map, NEAREST);
            const shown = nearest.filter(({ longitude, latitude }) =>
              isUncovered(map, [longitude, latitude]),
            );
            // Not by the rows: a fit seen from the sea holds more than 30.
            if (shown.length < nearest.length) wrong.push(`${at}: nearest`);
            if (headerCount(root) !== inView(map, found).length) {
              wrong.push(`${at}: counts ${headerCount(root)} after nearest`);
            }
          }
        }
      }
      expect(wrong).toEqual([]);
      // The sweep met every state.
      for (const [what, times] of Object.entries(seen)) {
        const never = q === "" ? "clear" : "back";
        if (what !== never) expect(times, what).toBeGreaterThan(0);
      }
      expectNoRequest();
    },
    120_000,
  );
});

describe("criterion 7: no fixture search is a dead end", () => {
  const SEARCHES = [
    ...COLLIDING_NAMES.map(({ search }) => search),
    ...CAFE_NAMES,
    ...LOCATION_HINTS,
  ];

  /** Follows the first way on until there are rows; what it met. */
  async function follow(root: HTMLElement, map: FakeMap): Promise<string[]> {
    const met: string[] = [];
    while (rowIds(root).length === 0 && met.length < 3) {
      const [name] = offerNames(root);
      if (name !== undefined) {
        met.push(name);
        await choose(root, map, name);
      } else if (toggle(root) !== null) {
        met.push("the matches off the map");
        fireEvent.click(toggle(root)!);
        await settle(5);
      } else {
        return [...met, "nothing to press"];
      }
    }
    return met;
  }

  it.each([
    ["from the opening", HERE],
    ["from the sea", SEA],
  ])(
    "%s: rows, or a message with a way to them",
    async (_label, from) => {
      const data = serve(loadFixture() as PublicDataset);
      const cafes = homeCafes(data);
      const { root, map } = await openAtRest();
      const wrong: string[] = [];
      let empty = 0;
      for (const q of SEARCHES) {
        await submitSearch(root, "");
        await restAt(map, from);
        await submitSearch(root, q);
        await act(async () => Promise.resolve());
        if (map.glide !== null) await endGlide(map);
        await settle(5);
        const wanted = expectedOffers(cafes, addressState(), map);
        for (const each of offerProblems(root, wanted)) {
          wrong.push(`${q}: ${each}`);
        }
        if (/undefined|\bnull\b|NaN/.test(listText(root))) {
          wrong.push(`${q}: says null`);
        }
        if (rowIds(root).length > 0) continue;
        empty += 1;
        const met = await follow(root, map);
        if (rowIds(root).length === 0) wrong.push(`${q}: ${met.join(", ")}`);
      }
      expect(wrong).toEqual([]);
      expect(empty).toBeGreaterThan(0);
    },
    120_000,
  );
});

it("the hours line stays, once, beside the offers (task 455)", async () => {
  serve(build([...row(1, 4), ...away(11, 7, WIFI)]));
  const { root } = await openAtRest({ with: "wifi,open" });
  await waitFor(() => expect(nearestCount(root)).toBe(5));
  expect(times(listText(root), HOURS_LINE)).toBe(1);
  expect(offerNames(root).join()).not.toMatch(/open now/i);
});

it("the measure of this file: a degree of longitude is shorter here", () => {
  const north = metres(HERE, [HERE[0], HERE[1] + 0.01]);
  const east = metres(HERE, [HERE[0] + 0.01, HERE[1]]);
  expect(east / north).toBeCloseTo(Math.cos((HERE[1] * Math.PI) / 180), 3);
  expect(mappedOf(homeCafes(knownCafes())).length).toBe(119);
});
