// @vitest-environment jsdom
//
// Task 455, criteria 1 to 6: the filter chips and the search box filter the
// pins and the list together, in the browser, and the address keeps it. The
// state itself (`lib/home/home-state.ts`) has its own tests beside it; here the
// page is compared with it. Criterion 7 is in smoke.test.ts, the documents in
// home-docs.test.ts. Criteria 8 to 10 (touch, keyboard, axe, the look and the
// sideways scroll of the row) need a real browser.
//
// Fixed here, because the spec leaves it open:
// - "No request to the server" also means none through Next's router: the
//   address is written with `history.pushState` and `replaceState`, which
//   `useSearchParams` follows (helpers/home-navigation.tsx does as Next does).
// - The address decides, not the props of the first load: Next shows the page
//   of that load again on Back from a cafe, at the address with the chips.
// - A new search keeps the chips turned on by tapping.
// - "Showing only cafes where this is confirmed" stands there when a wish is on
//   (Wi-Fi, outlets, quiet, laptop, seating): not for a place, a name or "Open
//   now" alone, which confirm nothing.
// - The header never names "Open now": "12 matches, open now" would say that
//   the cafes listed are open.
// - A pressed chip or a sent search never drops the focus on the page body.
// Left open: how the header words anything but fixed chips; whether it counts
// "matches" or "in view" when only "Open now" is on; where the map goes on Back
// after it was moved by hand; what Clear does to tapped chips; how the chips
// are held back without scripts (disabled, hidden or left out by CSS).
//
// Real data (read-only selects, 2026-12-30): names and places of `cafes`, and
// the values that confirmed `cafe_mentions` have for the four subjects; the
// live sample of helpers/search-cafes.ts and the fixture for the sweeps.
// Writes: none, the page only reads.
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
// Load the fake link and the fake map once, before `vi.resetModules()` gives the
// page new modules: a second copy of the fake map would not be the one read here.
import "next/link";
import "maplibre-gl";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeCafes } from "@/lib/home/home-cafes";
import {
  homeStateHref,
  matches,
  readHomeState,
  turnOff,
  turnOn,
  type HomeState,
  type StoredChip,
} from "@/lib/home/home-state";
import type { PublicDataset } from "@/lib/public/data";
import { endGlide, fake, type FakeMap } from "./helpers/fake-maplibre";
import {
  address,
  addressState,
  chip,
  chips,
  CONFIRMED_LINE,
  expectPins,
  expectState,
  FIXED_LABELS,
  HOURS_LINE,
  labelsOn,
  matchCount,
  press,
  pressed,
  ROW_LABELS,
  submitSearch,
  travel,
} from "./helpers/home-chips";
import { arrivedAt, resetNavigation, visits } from "./helpers/home-navigation";
import {
  aroundRows,
  asOwnerDataset,
  homeElement,
  homeMap,
  listSheet,
  OPENING,
  openHome,
  rowIds,
  rowLinks,
  searchInput,
  serverElement,
  sheetHeader,
  textOf,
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
  type Point,
} from "./helpers/home-screen";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "./helpers/search-cafes";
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

const EXAMPLE = "quiet cafe with outlets in Williamsburg";

function serve(data: PublicDataset): PublicDataset {
  state.data = deepFreeze(asOwnerDataset(data));
  return data;
}

// Cafes ----------------------------------------------------------------------

const HERE: Point = OPENING.center;
/** Far outside every window that shows HERE. */
const THERE = beside(4000, 0);
const WILLIAMSBURG: Point = [-73.9571, 40.7081];

const at = (
  id: number,
  name: string,
  [longitude, latitude]: Point,
): SearchCafe => searchCafe({ id, name, longitude, latitude });

/** Every value is one that confirmed live mentions have. */
const SAMPLE = dataset(
  [
    at(1, "GOOD WIFI", beside(0, 0)),
    at(2, "WIFI AND OUTLETS", beside(-60, 40)),
    at(3, "OUTLETS AND QUIET", beside(60, -40)),
    at(4, "ALL THREE", beside(100, 30)),
    at(5, "NOTHING KNOWN", beside(20, 60)),
    at(6, "SAYS NO", beside(-30, -50)),
    at(7, "NEEDS REVIEW", beside(-100, 0)),
    at(8, "ONLY PARTLY", beside(-90, 60)),
    at(9, "WIFI FAR AWAY", THERE),
    { ...at(10, "WIFI NOT ON THE MAP", HERE), latitude: null, longitude: null },
    at(31, "BERRY ROOM", WILLIAMSBURG),
    at(32, "GRAND ROOM", [WILLIAMSBURG[0] + 0.002, WILLIAMSBURG[1]]),
    at(33, "ONLY QUIET", [WILLIAMSBURG[0], WILLIAMSBURG[1] + 0.001]),
  ],
  [
    searchMention(1, { wifi: "good" }),
    searchMention(2, { wifi: "available", outlets: "many" }),
    searchMention(3, { outlets: "many", noise: "quiet" }),
    searchMention(4, { wifi: "good", outlets: "many", noise: "quiet" }),
    searchMention(6, { wifi: "none", outlets: "none", noise: "loud" }),
    searchMention(7, { wifi: "good", outlets: "many", noise: "quiet" }, true),
    searchMention(8, { wifi: "unreliable", outlets: "few", noise: "moderate" }),
    searchMention(9, { wifi: "available" }),
    searchMention(10, { wifi: "good" }),
    searchMention(31, { outlets: "many", noise: "quiet" }),
    searchMention(32, { outlets: "many", noise: "quiet" }),
    searchMention(33, { noise: "quiet" }),
  ],
);

const eligible = (data: PublicDataset) => homeCafes(data);
const expected = (data: PublicDataset, of: HomeState) =>
  matches(eligible(data), of);
const mapped = (data: PublicDataset, of: HomeState) =>
  expected(data, of)
    .filter(({ latitude }) => latitude !== null)
    .map(({ id }) => id);

// Opening and reading --------------------------------------------------------

/** The page with a map at rest. */
async function openAtRest(params: SearchParams | string = {}) {
  const root = await openHome(params);
  const map = await homeMap();
  await endGlide(map);
  return { root, map };
}

const expectRows = (root: HTMLElement, ids: readonly number[]) =>
  waitFor(() =>
    expect([...rowIds(root)].sort((a, b) => a - b)).toEqual(
      [...ids].sort((a, b) => a - b),
    ),
  );

const times = (text: string, part: string) => text.split(part).length - 1;

/** What the chips are called: their label, or the text. */
const nameOf = (each: Element) =>
  each.getAttribute("aria-label") ?? textOf(each);

/** The HTML the server sends, where there is no window. */
async function served(params: SearchParams): Promise<string> {
  const element = await homeElement(params);
  vi.stubGlobal("window", undefined);
  try {
    return renderToString(element);
  } finally {
    vi.stubGlobal("window", globalWindow);
  }
}

const globalWindow = window;
const originalMatchMedia = window.matchMedia;
const request = vi.fn(() => Promise.reject(new Error("a request was made")));

beforeEach(() => {
  fake.reset();
  resetNavigation();
  // A new tab: the place is remembered in memory.
  vi.resetModules();
  installScreen(PHONE);
  request.mockClear();
  vi.stubGlobal("fetch", request);
  serve(SAMPLE);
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

describe("the row of chips", () => {
  // Amended by task 458 (was: the four): "Near me" is the fifth and last.
  it("the five, off, in order, between the box and the list", async () => {
    const root = await openHome();
    const row = chips(root);
    expect(row.map(textOf)).toEqual(ROW_LABELS);
    for (const each of row) {
      expect(each.tagName).toBe("BUTTON");
      // It must not send the search form.
      expect(each.getAttribute("type")).toBe("button");
      expect(each.getAttribute("aria-pressed")).toBe("false");
      expect(each).toHaveProperty("disabled", false);
      expect(each.tabIndex).toBe(0);
      expect(listSheet(root).contains(each)).toBe(false);
      // The order of the Tab key.
      expect(
        searchInput(root).compareDocumentPosition(each) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        listSheet(root).compareDocumentPosition(each) &
          Node.DOCUMENT_POSITION_PRECEDING,
      ).toBeTruthy();
    }
  });

  it("extra chips stand first, on, and say that a press removes them", async () => {
    serve(liveSample());
    const root = await openHome(
      "laptop friendly devocion in Williamsburg wifi",
    );
    expect(chips(root).map(textOf)).toEqual([
      "Laptop friendly",
      "Williamsburg",
      "Name: devocion",
      "Wi-Fi",
      "Outlets",
      "Quiet",
      "Open now",
      "Near me",
    ]);
    expect(pressed(root)).toEqual([
      "Laptop friendly",
      "Williamsburg",
      "Name: devocion",
      "Wi-Fi",
    ]);
    for (const label of ["Laptop friendly", "Williamsburg", "Name: devocion"]) {
      const name = nameOf(chip(root, label));
      expect(name).toContain(label);
      expect(name).toMatch(/\bremove/i);
      expect(within(root).getByRole("button", { name })).toBe(
        chip(root, label),
      );
    }
    for (const label of ROW_LABELS) {
      expect(nameOf(chip(root, label))).toBe(label);
    }
  });

  it("typed words, one or many times, light one chip; a negation none", async () => {
    let root = await openHome("wifi internet WI-FI plugs open now");
    expect(chips(root)).toHaveLength(5);
    expect(pressed(root)).toEqual(["Wi-Fi", "Outlets", "Open now"]);
    root = await openHome("no wifi");
    expect(pressed(root)).toEqual([]);
  });
});

describe("criterion 1: a press filters pins and list, and asks no server", () => {
  it.each(SCREENS)("%s: Wi-Fi", async (_label, size) => {
    setScreen(size);
    const { root, map } = await openAtRest();
    const entries = window.history.length;
    await press(root, "Wi-Fi");
    expect(chip(root, "Wi-Fi").getAttribute("aria-pressed")).toBe("true");
    expect(pressed(root)).toEqual(["Wi-Fi"]);
    await expectPins(map, [1, 2, 4, 9]);
    // 9 is out of view; 10 has no place.
    await expectRows(root, [1, 2, 4]);
    expect(matchCount(root)).toBe(3);
    expect(address()).toBe("/?with=wifi");
    expect(window.history.length, "a chip replaces the entry").toBe(entries);
    expectNoRequest();

    await restAt(map, THERE);
    await expectRows(root, [9]);
    expect(matchCount(root)).toBe(1);
  });

  it("each more chip narrows, and off again gives back what was there", async () => {
    const { root, map } = await openAtRest();
    const before = rowIds(root);
    const pins = idsOn(map);
    for (const [label, ids, href] of [
      ["Outlets", [2, 3, 4], "/?with=outlets"],
      ["Wi-Fi", [2, 4], "/?with=wifi,outlets"],
      ["Quiet", [4], "/?with=wifi,outlets,quiet"],
      ["Wi-Fi", [3, 4], "/?with=outlets,quiet"],
      ["Outlets", [3, 4], "/?with=quiet"],
    ] as const) {
      await press(root, label);
      await expectRows(root, ids);
      expect(address()).toBe(href);
    }
    await press(root, "Quiet");
    await waitFor(() => expect(rowIds(root)).toEqual(before));
    expect(idsOn(map)).toEqual(pins);
    expect(address()).toBe("/");
    expect(sheetHeader(root)).toContain("Cafes nearby");
    expect(sheetHeader(root)).toContain(`${before.length} in view`);
    expectNoRequest();
  });

  it("five times on and off: the same each time, one history entry", async () => {
    const { root, map } = await openAtRest();
    const all = rowIds(root);
    const entries = window.history.length;
    for (let i = 0; i < 5; i += 1) {
      await press(root, "Quiet");
      await expectPins(map, [3, 4, 31, 32, 33]);
      await expectRows(root, [3, 4]);
      await press(root, "Quiet");
      await expectRows(root, all);
      expect(idsOn(map)).toHaveLength(12);
    }
    expect(window.history.length).toBe(entries);
    expectNoRequest();
  });

  it("two presses before the page is drawn again both count", async () => {
    const { root, map } = await openAtRest();
    await act(async () => {
      chip(root, "Wi-Fi").click();
      chip(root, "Outlets").click();
    });
    expect(pressed(root)).toEqual(["Wi-Fi", "Outlets"]);
    expect(address()).toBe("/?with=wifi,outlets");
    await expectPins(map, [2, 4]);
  });

  it("a chip of a typed word: the word leaves the box", async () => {
    const { root } = await openAtRest("wifi outlets");
    await press(root, "Wi-Fi");
    expect(searchInput(root).value).toBe("outlets");
    expect(address()).toBe("/?q=outlets");
    expect(pressed(root)).toEqual(["Outlets"]);
    await expectRows(root, [2, 3, 4]);
  });

  it("typed and tapped at once: one press turns it off", async () => {
    const { root } = await openAtRest({ q: "wifi", with: "wifi,quiet" });
    expect(pressed(root)).toEqual(["Wi-Fi", "Quiet"]);
    await press(root, "Wi-Fi");
    expectState(root, { q: "", with: ["quiet"] });
    await expectRows(root, [3, 4]);
  });

  it("an address with values that do not exist is as without them", async () => {
    const { root, map } = await openAtRest({
      with: "near,WIFI?,<b>,,quiet,quiet,constructor",
    });
    expect(pressed(root)).toEqual(["Quiet"]);
    await expectPins(map, [3, 4, 31, 32, 33]);
    await press(root, "Outlets");
    expect(address()).toBe("/?with=outlets,quiet");
  });

  it("nothing matches: 0, a message with a way to all cafes, no old rows", async () => {
    const plain = { noise: "quiet" } as const;
    serve(
      dataset(
        [at(1, "ONE", HERE), at(2, "TWO", beside(30, 0))],
        [searchMention(1, plain), searchMention(2, { wifi: "good" })],
      ),
    );
    const { root, map } = await openAtRest();
    await press(root, "Quiet");
    await press(root, "Wi-Fi");
    await expectPins(map, []);
    expect(rowIds(root)).toEqual([]);
    expect(matchCount(root)).toBe(0);
    expect(aroundRows(root)).toMatch(/\bno cafes?\b/i);
    expect(aroundRows(root)).not.toContain("Try zooming out");
    expect(listSheet(root).querySelector('a[href="/"]')).not.toBeNull();
    await press(root, "Wi-Fi");
    await expectRows(root, [1]);
  });

  it("a match without a place is not lost: the line on the map counts it", async () => {
    const { root } = await openAtRest();
    expect(aroundRows(root)).not.toMatch(/not on the map/i);
    await press(root, "Wi-Fi");
    await waitFor(() =>
      expect(aroundRows(root)).toMatch(/\b1\b[^.]*\bnot on the map\b/i),
    );
    await press(root, "Quiet");
    await waitFor(() =>
      expect(aroundRows(root)).not.toMatch(/not on the map/i),
    );
  });
});

describe("criterion 2: a typed search lights the chips and fits the map", () => {
  it.each(SCREENS)("%s: %s", async (_label, size) => {
    setScreen(size);
    const { root, map } = await openAtRest();
    const entries = window.history.length;
    await submitSearch(root, EXAMPLE);
    expect(pressed(root)).toEqual(["Williamsburg", "Outlets", "Quiet"]);
    expectState(root, { q: EXAMPLE, with: [] });
    expect(window.history.length, "a new entry").toBe(entries + 1);
    expectNoRequest();

    await endGlide(map);
    await expectPins(map, [31, 32]);
    await expectRows(root, [31, 32]);
    expect(matchCount(root)).toBe(2);
    for (const id of [31, 32]) {
      const cafe = SAMPLE.cafes.find((each) => each.id === id)!;
      expect(
        isUncovered(map, [cafe.longitude!, cafe.latitude!]),
        `cafe ${id} is in the uncovered part`,
      ).toBe(true);
    }

    await press(root, "Williamsburg");
    expect(chips(root).map(textOf)).toEqual(ROW_LABELS);
    expect(pressed(root)).toEqual(["Outlets", "Quiet"]);
    expect(searchInput(root).value).not.toMatch(/williamsburg/i);
    expect(searchInput(root).value).toBe(addressState().q);
    await expectPins(map, [3, 4, 31, 32]);
    expect(window.history.length).toBe(entries + 1);
    expectNoRequest();
  });

  it("a cafe's name fits its matches too", async () => {
    const { root, map } = await openAtRest();
    await submitSearch(root, "far away");
    await endGlide(map);
    await expectPins(map, [9]);
    await expectRows(root, [9]);
    expect(isUncovered(map, THERE)).toBe(true);
    expect(pressed(root)).toEqual(["Name: far away"]);
  });

  it("the same place again in other words: the list is still that place", async () => {
    const { root, map } = await openAtRest();
    for (const q of ["Williamsburg", "cafes in Williamsburg"]) {
      await submitSearch(root, q);
      await endGlide(map);
      await settle();
      await expectRows(root, [31, 32, 33]);
      expect(matchCount(root)).toBe(3);
    }
  });

  // No place, no name that there is.
  it.each(["wifi", "quiet outlets", "open now", "zzyzx", "zzyzx wifi", "cafe"])(
    "%s: the map stays where it is",
    async (q) => {
      const { root, map } = await openAtRest();
      await restAt(map, THERE);
      await expectRows(root, [9]);
      const moves = map.cameraCalls().length;
      await submitSearch(root, q);
      await settle();
      expect(map.cameraCalls().slice(moves)).toEqual([]);
      await expectPins(map, mapped(SAMPLE, readHomeState({ q })));
      // Only what is in view there.
      await expectRows(root, /quiet/.test(q) ? [] : [9]);
    },
  );

  it("the chips tapped before stay on, and the map fits what is left", async () => {
    const { root, map } = await openAtRest();
    await press(root, "Outlets");
    await submitSearch(root, "Williamsburg");
    expectState(root, { q: "Williamsburg", with: ["outlets"] });
    await endGlide(map);
    await expectPins(map, [31, 32]);
    await expectRows(root, [31, 32]);
  });

  it.each([
    ["spaces around", "  wifi \t", "wifi"],
    ["only spaces", " \t ", ""],
    ["200 characters are kept", "wifi ".repeat(60), "wifi ".repeat(40).trim()],
    ["signs of an address", "a&with=quiet#x=%26+b", "a&with=quiet#x=%26+b"],
    ["accents, an emoji, Chinese", "Devoción ☕ 茶水站", "Devoción ☕ 茶水站"],
    ["a script", "</script><b>wifi", "</script><b>wifi"],
  ])("%s: the box shows the search as read", async (_label, typed, q) => {
    const { root } = await openAtRest();
    await submitSearch(root, typed);
    expectState(root, { q, with: [] });
    expect(homeStateHref(addressState())).toBe(address());
    expect(root.querySelector("script, b")).toBeNull();
  });

  it("the search of now with more spaces: the box shows it as it is", async () => {
    const { root } = await openAtRest("wifi");
    await submitSearch(root, "  wifi ");
    expect(searchInput(root).value).toBe("wifi");
    expect(addressState()).toEqual({ q: "wifi", with: [] });
  });

  it("an emptied box gives all cafes back", async () => {
    const { root, map } = await openAtRest("wifi");
    await submitSearch(root, "");
    expect(address()).toBe("/");
    await expectPins(map, mapped(SAMPLE, { q: "", with: [] }));
    expect(pressed(root)).toEqual([]);
    expectNoRequest();
  });
});

describe("criterion 3: a chip never moves the map", () => {
  it.each(SCREENS)("%s: on, off, fixed and extra", async (_label, size) => {
    setScreen(size);
    const { root, map } = await openAtRest(EXAMPLE);
    // By hand, somewhere else: a fit would be seen.
    await restAt(map, beside(300, 200), 14);
    const [moves, center, zoom] = [
      map.cameraCalls().length,
      map.getCenter(),
      map.getZoom(),
    ];
    for (const label of [
      "Wi-Fi",
      "Quiet",
      "Williamsburg",
      "Open now",
      "Wi-Fi",
      "Outlets",
      "Open now",
    ]) {
      await press(root, label);
      await settle(30);
      expect(map.cameraCalls().slice(moves), label).toEqual([]);
      expect(map.glide, label).toBeNull();
    }
    expect(map.getCenter()).toEqual(center);
    expect(map.getZoom()).toBe(zoom);
    expect(pressed(root)).toEqual([]);
  });

  it("nor when a name goes", async () => {
    const { root, map } = await openAtRest("far away");
    const moves = map.cameraCalls().length;
    await press(root, "Name: far away");
    await settle();
    expect(map.cameraCalls().slice(moves)).toEqual([]);
    expect(idsOn(map)).toHaveLength(12);
    await expectRows(root, [9]);
  });
});

describe("criterion 4: Back, Forward, a reload and a shared link", () => {
  /** All that a visitor sees of the state. */
  const seen = (root: HTMLElement, map: FakeMap) => ({
    address: address(),
    box: searchInput(root).value,
    chips: chips(root).map((each) => [
      textOf(each),
      each.getAttribute("aria-pressed"),
    ]),
    pins: idsOn(map),
    rows: rowIds(root),
    header: sheetHeader(root),
  });

  it.each(SCREENS)("%s: there and back, twice", async (_label, size) => {
    setScreen(size);
    const { root, map } = await openAtRest();
    await press(root, "Outlets");
    await expectRows(root, [2, 3, 4]);
    const first = seen(root, map);

    await submitSearch(root, "quiet in Williamsburg");
    await endGlide(map);
    await expectRows(root, [31, 32]);
    // Pressed after the search: Forward must come back to it.
    await press(root, "Outlets");
    await endGlide(map);
    await expectRows(root, [31, 32, 33]);
    const second = seen(root, map);
    expect(second.box).toBe("quiet in Williamsburg");

    for (let i = 0; i < 2; i += 1) {
      await travel(-1);
      await endGlide(map);
      await waitFor(() => expect(seen(root, map)).toEqual(first));
      await travel(1);
      await endGlide(map);
      await waitFor(() => expect(seen(root, map)).toEqual(second));
    }
    expectNoRequest();
  });

  it("words typed but not sent do not outlive Back", async () => {
    const { root } = await openAtRest("outlets");
    await submitSearch(root, "quiet");
    fireEvent.input(searchInput(root), { target: { value: "half a wo" } });
    await travel(-1);
    expectState(root, { q: "outlets", with: [] });
  });

  /** Each with something the others have not. */
  const ADDRESSES: ReadonlyArray<[string, SearchParams]> = [
    ["/?with=wifi", { with: "wifi" }],
    ["two chips", { with: "outlets,quiet" }],
    ["a search and a chip", { q: "Williamsburg", with: "outlets" }],
    ["the example", { q: EXAMPLE }],
    ["Open now", { with: "open" }],
    ["an extra wish", { q: "laptop wifi" }],
    ["a name that is not there", { q: "zzyzx", with: "quiet" }],
  ];

  it.each(ADDRESSES)(
    "%s: whole in the server's HTML",
    async (_label, params) => {
      const html = await served(params);
      const body = new DOMParser().parseFromString(html, "text/html").body;
      const of = readHomeState(params);
      expect(searchInput(body).getAttribute("value") ?? "").toBe(of.q);
      expect(pressed(body)).toEqual(labelsOn(of));
      if (of.with.join() === "open") return;
      const all = expected(SAMPLE, of).map(({ id }) => id);
      expect(rowIds(body)).toEqual(all);
      expect(matchCount(body)).toBe(all.length);
      expect(html).not.toMatch(/no info/i);
    },
  );

  it.each(
    SCREENS.flatMap(([label, size]) =>
      ADDRESSES.map(([name, params]) => [label, name, size, params] as const),
    ),
  )("%s, %s: the browser takes over as it is", async (_l, _n, size, params) => {
    const html = await served(params);
    setScreen(size);
    const page = await homeElement(params);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();
    const box = document.createElement("div");
    box.innerHTML = html;
    document.body.append(box);
    let app: Root;
    await act(async () => {
      app = hydrateRoot(box, page, { onRecoverableError });
    });
    const map = await homeMap();
    expect(onRecoverableError.mock.calls).toEqual([]);
    expect(errors.mock.calls).toEqual([]);
    expectState(box, readHomeState(params));
    await expectPins(map, mapped(SAMPLE, readHomeState(params)));
    act(() => app.unmount());
  });

  it("Back from a cafe: the page of the first load, the address with chips", async () => {
    const { root } = await openAtRest();
    await press(root, "Wi-Fi");
    await expectRows(root, [1, 2, 4]);
    cleanup();
    const first = await serverElement({});
    arrivedAt("/cafes/1", "push");
    await travel(-1);
    expect(address()).toBe("/?with=wifi");
    const back = render(first).container;
    const map = await homeMap();
    await endGlide(map);
    expectState(back, { q: "", with: ["wifi"] });
    await expectPins(map, [1, 2, 4, 9]);
    await expectRows(back, [1, 2, 4]);
  });

  it("without scripts the form is there, and chips do not look ready", async () => {
    const html = await served({ with: "wifi" });
    // Read as a browser without scripts does: <noscript> counts.
    const page = new DOMParser().parseFromString(html, "text/html");
    const form = searchInput(page.body).form!;
    expect(form.getAttribute("action")).toBe("/");
    expect((form.getAttribute("method") ?? "get").toLowerCase()).toBe("get");
    const styled = [...page.querySelectorAll("noscript style")].some((each) =>
      /display:\s*none|visibility:\s*hidden/.test(each.textContent ?? ""),
    );
    const heldBack = (each: Element): boolean =>
      each.matches("[disabled], [aria-disabled='true']") ||
      each.closest("[hidden], [inert]") !== null ||
      each.closest('[class*="noscript:"], [class*="scripting"]') !== null;
    expect(chips(page.body)).not.toEqual([]);
    expect(
      styled || chips(page.body).every(heldBack),
      "chips look as if they work without scripts",
    ).toBe(true);
  });
});

describe("the header and the lines of a filtered list", () => {
  it("nothing on: Cafes nearby, N in view, and no line", async () => {
    const { root } = await openAtRest();
    expect(sheetHeader(root)).toContain("Cafes nearby");
    expect(sheetHeader(root)).toMatch(/(?<!\d)8 in view/);
    expect(matchCount(root)).toBeNull();
    expect(aroundRows(root)).not.toContain(CONFIRMED_LINE);
    expect(aroundRows(root)).not.toContain(HOURS_LINE);
  });

  it.each([
    [{ with: "wifi,outlets" }, "2 matches", ["Wi-Fi and outlets"]],
    [{ with: "wifi" }, "3 matches", ["Wi-Fi"]],
    [{ with: "wifi,outlets,quiet" }, "1 match", ["Wi-Fi, outlets and quiet"]],
    [{ q: "outlets", with: "wifi" }, "2 matches", ["Wi-Fi and outlets"]],
    [{ q: EXAMPLE }, "2 matches", ["Williamsburg"]],
    [{ q: "far away" }, "1 match", ["far away"]],
  ])("%j: %s", async (params, count, said) => {
    const { root } = await openAtRest(params);
    await waitFor(() =>
      expect(sheetHeader(root)).toMatch(new RegExp(`(?<!\\d)${count}(?!e)`)),
    );
    for (const each of said) expect(sheetHeader(root)).toContain(each);
    expect(sheetHeader(root)).not.toMatch(/cafes nearby|in view/i);
  });

  it("the new count is said by a polite region that was there before", async () => {
    const polite = () =>
      [
        ...document.querySelectorAll('[aria-live], [role="status"], output'),
      ].filter(
        (each) => (each.getAttribute("aria-live") ?? "polite") === "polite",
      );
    const { root } = await openAtRest();
    const before = polite();
    await press(root, "Wi-Fi");
    await expectRows(root, [1, 2, 4]);
    const saying = polite().filter((each) => /\b3\b/.test(textOf(each)));
    expect(saying).toHaveLength(1);
    // A new element says nothing.
    expect(before).toContain(saying[0]);
    expect(saying[0]!.querySelector("a, button")).toBeNull();
  });

  it.each<[string, SearchParams, boolean]>([
    ["a chip", { with: "quiet" }, true],
    ["a typed wish", { q: "outlets" }, true],
    ["an extra wish", { q: "laptop", with: "wifi" }, true],
    ["a wish in a place", { q: EXAMPLE }, true],
    ["a wish and Open now", { with: "quiet,open" }, true],
    ["a place", { q: "Williamsburg" }, false],
    ["a name", { q: "room" }, false],
    ["Open now", { with: "open" }, false],
    ["a negation, which is ignored", { q: "no wifi" }, false],
    ["near me", { q: "near me" }, false],
  ])("%s: only confirmed: %s", async (_label, params, wanted) => {
    serve({
      ...SAMPLE,
      mentions: [
        ...SAMPLE.mentions,
        { ...searchMention(1, { laptop_friendly: "yes" }), id: 900 },
      ],
    });
    const { root } = await openAtRest(params);
    await settle();
    expect(times(aroundRows(root), CONFIRMED_LINE)).toBe(wanted ? 1 : 0);
    if (!wanted) return;
    const line = [...listSheet(root).querySelectorAll("p")].find((each) =>
      textOf(each).includes(CONFIRMED_LINE),
    )!;
    expect(sheetHeader(root)).not.toContain(CONFIRMED_LINE);
    expect(rowLinks(root).length).toBeGreaterThan(0);
    expect(
      line.compareDocumentPosition(rowLinks(root)[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("criterion 5: Open now filters nothing and says so", () => {
  /** What is said on the page besides the chip and the hours line. */
  const rest = (root: HTMLElement) => {
    const copy = root.cloneNode(true) as HTMLElement;
    for (const each of chips(copy)) each.remove();
    return textOf(copy).replace(HOURS_LINE, "");
  };

  it.each(SCREENS)("%s: by a press", async (_label, size) => {
    setScreen(size);
    const { root, map } = await openAtRest();
    const [rows, pins] = [rowIds(root), idsOn(map)];
    await press(root, "Open now");
    expect(pressed(root)).toEqual(["Open now"]);
    expect(address()).toBe("/?with=open");
    await settle();
    expect(rowIds(root)).toEqual(rows);
    expect(idsOn(map)).toEqual(pins);
    expect(times(textOf(root), HOURS_LINE)).toBe(1);
    expect(listSheet(root).textContent).toContain(HOURS_LINE);
    expect(sheetHeader(root)).not.toMatch(/open/i);
    expect(document.body.innerHTML).not.toMatch(/closed/i);
    expect(rest(root)).not.toMatch(/\bopen\b/i);
    await press(root, "Open now");
    expect(textOf(root)).not.toContain(HOURS_LINE);
  });

  it.each<[string, SearchParams]>([
    ["typed", { q: "open now" }],
    ["typed and tapped", { q: "open now", with: "open" }],
    ["with Wi-Fi", { with: "wifi,open" }],
    ["with near me", { q: "near me open now" }],
    ["in a place", { q: "Williamsburg open now" }],
  ])("%s: the hours line once, no closed", async (_label, params) => {
    const { root, map } = await openAtRest(params);
    expect(pressed(root)).toContain("Open now");
    expect(times(textOf(root), HOURS_LINE)).toBe(1);
    expect(document.body.innerHTML).not.toMatch(/closed/i);
    expect(sheetHeader(root)).not.toMatch(/open/i);
    // The old note.
    expect(textOf(root)).not.toMatch(/Open now” do/);
    await expectPins(map, mapped(SAMPLE, readHomeState(params)));
  });

  it("the server says it too, with the same rows", async () => {
    const read = async (params: SearchParams) =>
      new DOMParser().parseFromString(await served(params), "text/html").body;
    const plain = rowIds(await read({}));
    const open = await read({ with: "open" });
    expect(rowIds(open)).toEqual(plain);
    expect(times(textOf(open), HOURS_LINE)).toBe(1);
    expect(open.innerHTML).not.toMatch(/closed/i);
  });
});

describe("the focus", () => {
  it("stays on the chip that is pressed", async () => {
    const { root } = await openAtRest("quiet");
    for (const label of ["Wi-Fi", "Quiet", "Open now", "Wi-Fi", "Quiet"]) {
      chip(root, label).focus();
      await press(root, label);
      await settle(20);
      expect(document.activeElement, label).toBe(chip(root, label));
    }
  });

  it("does not drop on the page when an extra chip goes", async () => {
    const { root } = await openAtRest("Williamsburg wifi");
    chip(root, "Williamsburg").focus();
    await press(root, "Williamsburg");
    await settle(20);
    expect(document.activeElement).not.toBe(document.body);
  });

  // A tap focuses the chip at mousedown. If the row scrolls then, the chip is
  // gone from under the finger at mouseup, and the click misses it.
  it("scrolls a chip into view for the keyboard, never for a tap", async () => {
    const { root } = await openAtRest();
    const proto = Element.prototype;
    const own = Object.getOwnPropertyDescriptor(proto, "scrollIntoView");
    const scrolled = vi.fn();
    proto.scrollIntoView = scrolled;
    // jsdom does not know which device moved the focus; a browser does.
    let byKeyboard = false;
    const real = proto.matches;
    const spy = vi.spyOn(proto, "matches").mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      return selector === ":focus-visible"
        ? byKeyboard && this === document.activeElement
        : real.call(this, selector);
    });
    try {
      act(() => chip(root, "Wi-Fi").focus());
      expect(document.activeElement).toBe(chip(root, "Wi-Fi"));
      expect(scrolled).not.toHaveBeenCalled();

      byKeyboard = true;
      act(() => chip(root, "Outlets").focus());
      expect(scrolled).toHaveBeenCalledTimes(1);
      expect(scrolled.mock.contexts[0]).toBe(chip(root, "Outlets"));
    } finally {
      spy.mockRestore();
      if (own) Object.defineProperty(proto, "scrollIntoView", own);
      else Reflect.deleteProperty(proto, "scrollIntoView");
    }
  });

  it("nor when a search is sent", async () => {
    const { root } = await openAtRest();
    await submitSearch(root, "wifi");
    await settle(20);
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("sweeps over real cafes", () => {
  /** Real rows that chips and words could trip over: read 2026-12-30. */
  const ODD_ROWS: readonly SearchCafe[] = [
    // "Power" is a word for outlets.
    at(2955, "Flower Power Coffee House Nyc", [-73.892284, 40.700745]),
    at(1236, "MATCHAFUL", [-73.996158, 40.722252]),
    at(
      434,
      "CHA CHA MATCHA (LOCATED INSIDE MOYNIHAN TRAIN HALL)",
      [-73.994622, 40.750608],
    ),
    at(
      2541,
      "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering",
      [-74.027203, 40.632511],
    ),
    at(1975, "TEAROOM BY CALMPLEX", [-73.970002, 40.755507]),
    at(2534, "Yu Lin Tea 御麟茶", [-73.882507, 40.74157]),
    at(2933, "Lēna Coffee&Wine", [-73.991558, 40.719284]),
    at(7, "260‘S NEW YORK", [-73.989984, 40.75481]),
  ];
  const live = (): PublicDataset => {
    const sample = liveSample();
    const used = new Set(sample.cafes.map(({ id }) => id));
    return {
      ...sample,
      cafes: [...sample.cafes, ...ODD_ROWS.filter(({ id }) => !used.has(id))],
    };
  };
  const SETS = [
    ["the fixture", () => loadFixture() as PublicDataset],
    ["the live sample", live],
  ] as const;

  /** All of the city in view, so that the list is every match on the map. */
  const zoomOut = (map: FakeMap) => restAt(map, [-73.95, 40.7], 8);

  /** What is wrong with the page for the address it is at; [] when nothing. */
  function problems(
    root: HTMLElement,
    map: FakeMap,
    data: PublicDataset,
  ): string[] {
    const of = addressState();
    const wanted = mapped(data, of);
    const found: string[] = [];
    const differ = (what: string, is: unknown, should: unknown) => {
      if (JSON.stringify(is) !== JSON.stringify(should)) {
        found.push(
          `${what}: ${JSON.stringify(is)}, not ${JSON.stringify(should)}`,
        );
      }
    };
    differ(
      "pins",
      idsOn(map),
      [...wanted].sort((a, b) => a - b),
    );
    differ("rows", rowIds(root), wanted.slice(0, 30));
    differ("chips", pressed(root), labelsOn(of));
    differ("box", searchInput(root).value, of.q);
    if (labelsOn(of).some((label) => label !== "Open now")) {
      differ("count", matchCount(root), wanted.length);
    }
    const text = document.body.innerHTML;
    if (/no info/i.test(text)) found.push("says No info");
    if (/closed/i.test(text)) found.push("says closed");
    if (/\bnull\b|undefined|NaN/.test(textOf(root))) found.push("says null");
    return found;
  }

  it.each(SETS)(
    "%s: all 16 sets of chips, each a press from the last",
    async (_label, load) => {
      const data = serve(load());
      const { root, map } = await openAtRest();
      await zoomOut(map);
      const moves = map.cameraCalls().length;
      let of: HomeState = { q: "", with: [] };
      const seen = new Set<string>();
      for (let step = 1; step <= 16; step += 1) {
        // A Gray code: one chip changes at each step.
        const bit = step === 16 ? 3 : 31 - Math.clz32(step & -step);
        const [key, label] = FIXED_LABELS[bit]!;
        of = of.with.includes(key as StoredChip)
          ? turnOff(of, key)
          : turnOn(of, key);
        await press(root, label);
        expect(address()).toBe(homeStateHref(of));
        await waitFor(() =>
          expect(problems(root, map, data), address()).toEqual([]),
        );
        seen.add(address());
      }
      expect(seen.size).toBe(16);
      expect(address()).toBe("/");
      expect(map.cameraCalls().slice(moves)).toEqual([]);
      expectNoRequest();
    },
    60_000,
  );

  const SEARCHES = [
    EXAMPLE,
    "laptop friendly with seating in the East Village",
    "quiet work spot in Queens near me open now",
    "wifi Staten Island",
    "Williamsburg or SoHo",
    "starbucks no wifi in Williamsburg",
    "devocion in Flatiron with wifi",
    "Joe & The Juice",
    "CAFÉ MIGUEL",
    "flower power coffee house",
    "matchaful",
    "calmplex calm",
    "御麟茶",
    "Lēna Coffee&Wine",
    "260‘S NEW YORK",
    "zzyzx quiet",
  ];

  it.each(SETS)(
    "%s: each search, then each of its chips pressed off",
    async (_label, load) => {
      const data = serve(load());
      const { root, map } = await openAtRest();
      for (const q of SEARCHES) {
        await submitSearch(root, q);
        await endGlide(map);
        await zoomOut(map);
        expect(addressState(), q).toEqual({ q, with: [] });
        // It ends: every press takes at least one word away.
        for (let left = 12; left >= 0; left -= 1) {
          await waitFor(() =>
            expect(problems(root, map, data), address()).toEqual([]),
          );
          const [next] = pressed(root);
          if (next === undefined) break;
          expect(left, `${q}: chips that do not go away`).toBeGreaterThan(0);
          const before = address();
          await press(root, next);
          expect(address(), `${q}: ${next}`).not.toBe(before);
          expect(pressed(root), q).not.toContain(next);
        }
      }
      expectNoRequest();
    },
    60_000,
  );
});
