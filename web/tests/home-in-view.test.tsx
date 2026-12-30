// @vitest-environment jsdom
//
// Task 453, criteria 2 to 7: the list of the home page follows the map. The
// pure part (criterion 1) is in src/lib/home/in-view.test.ts, the documents in
// home-docs.test.ts. Criteria 8 to 10 need a real browser: the fake map draws
// nothing, so what is seen, gestures and long tasks are for the UX check.
//
// Fixed here, because the spec leaves it open:
// - Until the map has reported a view (scripts off, no WebGL, still loading)
//   the list is all matches of the search, as before; home-page.test.tsx has
//   those cases. A page opened again may start with the remembered list.
// - The way to show the matches without a place is a button in the list.
// - A search that matches nothing keeps its own message: zooming out is no help.
// Left open: how many rows show after the cafes changed, and the few px at the
// edges of the covered part (`problems` below allows for them).
//
// Real data (read-only selects on `cafes`): helpers/home-area.ts,
// cafe-map-sample.ts, search-cafes.ts, and a place shared by four cafes, read
// 2026-12-30. Writes: none, the page only reads.
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
// Loads the fake link once, before `vi.resetModules()` gives the page new modules.
import "next/link";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_WEBGL_MESSAGE } from "@/components/map/public-map";
import { homeCafes } from "@/lib/home/home-cafes";
import type { PublicDataset } from "@/lib/public/data";
import { EDGE_CAFES, ORDINARY_CAFES } from "./helpers/cafe-map-sample";
import {
  endGlide,
  fake,
  stepGlide,
  type FakeMap,
} from "./helpers/fake-maplibre";
import { AREA, FAR, UNMAPPED } from "./helpers/home-area";
import { resetNavigation, visits } from "./helpers/home-navigation";
import {
  aroundRows,
  asOwnerDataset,
  expectedMatches,
  headerNumbers,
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
  visitHome,
  type SearchParams,
} from "./helpers/home-page";
import {
  BAR_END,
  beside,
  changeScreen,
  CHIPS_END,
  DESKTOP,
  glideTo,
  grab,
  installScreen,
  PHONE,
  restAt,
  restWith,
  SCREENS,
  setScreen,
  SHORT_PHONE,
  SHORTEST_PHONE,
  uncovered,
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

// Amended by task 457 (was: No cafes here. Try zooming out.).
const EMPTY = "No cafes here.";
const MORE = "Show 30 more";
/** About how long the list may take after the map has stopped (criterion 8). */
const LATE = 350;

function serve(data: PublicDataset): PublicDataset {
  state.data = deepFreeze(asOwnerDataset(data));
  return data;
}

// Places, in px from the opening place at the opening zoom -------------------

const HERE: Point = OPENING.center;
/** Far outside every window that shows HERE. */
const THERE = beside(4000, 0);
const SEA: Point = [-73.2, 40.2];

function cafeAt(id: number, name: string, [longitude, latitude]: Point) {
  return searchCafe({ id, name, longitude, latitude });
}

/** `count` cafes close around a place, named in the order of their ids. */
const crowd = (count: number, first: number, right = 0): SearchCafe[] =>
  Array.from({ length: count }, (_, i) =>
    cafeAt(
      first + i,
      `CAFE ${String(first + i).padStart(5, "0")}`,
      beside(right + (i % 10) * 6 - 30, (Math.floor(i / 10) % 10) * 6 - 30),
    ),
  );

/** Confirmed Wi-Fi for all of them: since task 455 a wish filters. */
const withWifi = (cafes: readonly SearchCafe[]): PublicDataset =>
  dataset(
    [...cafes],
    cafes.map(({ id }) => searchMention(id, { wifi: "good" })),
  );

/** Three cafes HERE, best first 13, 11, 12, and two THERE, 21 and 22. */
const TWO_PLACES: readonly SearchCafe[] = [
  // The nearest is the last by name: distance does not count.
  cafeAt(12, "ZEBRA", beside(0, 0)),
  cafeAt(11, "MIDDLE", beside(-60, 40)),
  { ...cafeAt(13, "WORK", beside(120, -60)), work_friendly: true },
  cafeAt(22, "BETA", beside(4040, 30)),
  cafeAt(21, "ALPHA", beside(3950, -30)),
];
const AT_HERE = [13, 11, 12];
const AT_THERE = [21, 22];

// Reading and moving ---------------------------------------------------------

/** The page with a map at rest at the opening place. */
async function openAtRest(params: SearchParams | string = {}) {
  const root = await openHome(params);
  const map = await homeMap();
  await endGlide(map);
  return { root, map };
}

const expectRows = (root: HTMLElement, ids: readonly number[]) =>
  waitFor(() => expect(rowIds(root)).toEqual(ids));

/** The header's "N in view", or "N matches" when something is on (task 455). */
function inView(root: HTMLElement): number | null {
  const found = /(\d[\d,]*) (?:in view|match)/.exec(sheetHeader(root));
  return found === null ? null : Number(found[1]!.replaceAll(",", ""));
}

async function expectInView(root: HTMLElement, ids: readonly number[]) {
  await expectRows(root, ids);
  expect(inView(root)).toBe(ids.length);
}

const moreButton = (root: HTMLElement) =>
  within(listSheet(root)).queryByRole("button", { name: MORE });

const heading = (root: HTMLElement) =>
  within(listSheet(root)).getByRole("heading", { name: "Cafes nearby" });

const rowOf = (root: HTMLElement, id: number) =>
  rowLinks(root).find((link) => link.getAttribute("href") === `/cafes/${id}`)!;

/** The part of the sheet that scrolls: beside the header, with the rows. */
function scroller(root: HTMLElement): HTMLElement {
  const found = [...listSheet(root).children].find((each) =>
    /\boverflow-y-auto\b/.test(each.className),
  );
  if (found === undefined) throw new Error("The sheet has no scrolling part");
  return found as HTMLElement;
}

function scrollList(root: HTMLElement, top: number): void {
  const part = scroller(root);
  part.scrollTop = top;
  fireEvent.scroll(part);
}

async function setSheet(root: HTMLElement, position: "peek" | "half" | "full") {
  const order = ["peek", "half", "full"];
  for (let i = 0; i < 2; i += 1) {
    const by =
      order.indexOf(position) -
      order.indexOf(listSheet(root).dataset.position!);
    if (by === 0) break;
    fireEvent.keyDown(grab(root), { key: by > 0 ? "ArrowUp" : "ArrowDown" });
  }
  await act(async () => Promise.resolve());
  expect(listSheet(root).dataset.position).toBe(position);
}

beforeEach(() => {
  fake.reset();
  resetNavigation();
  // A new tab: the place is remembered in memory.
  vi.resetModules();
  installScreen(PHONE);
  // jsdom has none on elements.
  Element.prototype.scrollTo = function (
    this: Element,
    to?: ScrollToOptions | number,
    y?: number,
  ) {
    this.scrollTop = typeof to === "object" ? (to.top ?? this.scrollTop) : y!;
  } as typeof Element.prototype.scrollTo;
  serve(dataset([...TWO_PLACES]));
});

const originalMatchMedia = window.matchMedia;
const originalScrollTo = Element.prototype.scrollTo;

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  Element.prototype.scrollTo = originalScrollTo;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("criterion 2: the list is what the map shows", () => {
  it.each(SCREENS)("%s: box A, then box B, best first", async (_l, size) => {
    setScreen(size);
    const { root, map } = await openAtRest();
    await expectInView(root, AT_HERE);
    expect(textOf(heading(root))).toBe("Cafes nearby");
    await restAt(map, THERE);
    await expectInView(root, AT_THERE);
    await restAt(map, HERE);
    await expectInView(root, AT_HERE);
  });

  it("zooming out adds cafes and zooming in takes them away", async () => {
    const { root, map } = await openAtRest();
    await expectInView(root, AT_HERE);
    await restAt(map, beside(2000, 0), 10);
    // All five, in the one order of the whole list.
    await expectInView(root, [13, 21, 22, 11, 12]);
    await restAt(map, beside(0, 0), 18);
    await expectInView(root, [12]);
  });

  it("nothing changes while the map glides", async () => {
    const { root, map } = await openAtRest();
    await expectInView(root, AT_HERE);
    const changed = vi.fn();
    const watcher = new MutationObserver(changed);
    watcher.observe(listSheet(root), {
      childList: true,
      characterData: true,
      subtree: true,
    });
    await glideTo(map, THERE);
    for (const t of [0.2, 0.5, 0.8, 0.99]) {
      await stepGlide(t, map);
      await settle(LATE / 4);
    }
    expect(changed).not.toHaveBeenCalled();
    watcher.disconnect();
    await endGlide(map);
    await expectInView(root, AT_THERE);
  });

  it("nor while a hand is on it, at a stop of the finger", async () => {
    const { root, map } = await openAtRest();
    await expectInView(root, AT_HERE);
    const { x, y } = map.camera.center;
    act(() => map.startGesture(false));
    for (const step of [1000, 4000]) {
      act(() =>
        map.dragGesture({ center: { x: x + step / (512 * 2 ** 15), y } }),
      );
      await settle(LATE);
      expect(rowIds(root)).toEqual(AT_HERE);
      expect(inView(root)).toBe(3);
    }
    act(() => map.endGesture());
    await expectInView(root, AT_THERE);
  });

  it("a search filters both: only its matches, wherever the map is", async () => {
    const { root, map } = await openAtRest("alpha");
    await expectInView(root, [21]);
    await restAt(map, HERE);
    await expectInView(root, []);
    await restAt(map, beside(2000, 0), 10);
    await expectInView(root, [21]);
  });

  it("the last of several searches wins, also in the middle of a glide", async () => {
    const { root, goTo } = await visitHome();
    const map = await homeMap();
    await endGlide(map);
    await goTo("alpha");
    await stepGlide(0.5, map);
    await goTo("middle");
    await endGlide(map);
    await expectInView(root, [11]);
    await goTo({});
    await endGlide(map);
    await expectInView(root, AT_HERE);
  });

  it("the pins stay all matches, in view or not", async () => {
    const { map } = await openAtRest();
    await restAt(map, THERE);
    await settle();
    expect(idsOn(map)).toEqual([11, 12, 13, 21, 22]);
  });

  it("cafes at one place, one cluster on the map, are all counted", async () => {
    const mall = [
      [788, "GLORIA JEANS COFFEE"],
      [809, "GONG CHA"],
      [1531, "REAL FRUIT BUBBLE TEA"],
      [2201, "YUMMY BOBA AND DESSERTS"],
    ] as const;
    const place: Point = [-74.169052592685, 40.582297419955];
    serve(
      dataset([
        ...TWO_PLACES,
        ...mall.map(([id, name]) => cafeAt(id, name, place)),
      ]),
    );
    const { root, map } = await openAtRest();
    await restAt(map, place, 11);
    await expectInView(root, [788, 809, 1531, 2201]);
  });
});

describe("criterion 3: the covered part of the map does not count", () => {
  it("a phone: not under the search bar or the sheet; peek uncovers more", async () => {
    serve(
      dataset([
        cafeAt(1, "A OPEN", beside(0, 0)),
        cafeAt(2, "B UNDER THE BAR", beside(0, -190)),
        cafeAt(3, "C UNDER HALF", beside(0, 300)),
        cafeAt(4, "D UNDER PEEK", beside(0, 590)),
      ]),
    );
    const { root } = await openAtRest();
    await expectInView(root, [1]);
    await setSheet(root, "peek");
    await expectInView(root, [1, 3]);
    await setSheet(root, "half");
    await expectInView(root, [1]);
  });

  it("a desktop: not under the panel", async () => {
    setScreen(DESKTOP);
    serve(
      dataset([
        cafeAt(1, "A OPEN", beside(0, 0)),
        cafeAt(2, "B BESIDE THE PANEL", beside(-450, 0)),
        cafeAt(3, "C UNDER THE PANEL", beside(-600, 0)),
        cafeAt(4, "D AT THE FAR SIDE", beside(480, 380)),
        cafeAt(5, "E PAST THE WINDOW", beside(560, 0)),
      ]),
    );
    const { root } = await openAtRest();
    await expectInView(root, [1, 2, 4]);
  });

  // Task 455: the row of chips lies on the map under the search bar.
  it.each(["half", "peek"] as const)(
    "a phone at %s: a cafe under the chips is not counted nor listed",
    async (position) => {
      serve(dataset([cafeAt(1, "ALONE", HERE)]));
      const { root, map } = await openAtRest();
      await setSheet(root, position);
      const sheet = PHONE.height - (position === "half" ? 478 : 104);
      for (const [y, ids] of [
        [BAR_END - 10, []],
        [BAR_END + 6, []],
        [90, []],
        // Where the pin of the UX check was.
        [104, []],
        [CHIPS_END - 5, []],
        [CHIPS_END + 5, [1]],
        [sheet - 5, [1]],
        [sheet + 5, []],
      ] as const) {
        await restWith(map, HERE, [195, y]);
        await settle();
        expect([y, rowIds(root), inView(root)]).toEqual([y, ids, ids.length]);
      }
    },
  );

  it("a desktop: the chips beside the bar take nothing away", async () => {
    setScreen(DESKTOP);
    serve(dataset([cafeAt(1, "ALONE", HERE)]));
    const { root, map } = await openAtRest();
    for (const [x, y, ids] of [
      [900, 5, [1]],
      [500, 46, [1]],
      [900, 104, [1]],
      [900, 895, [1]],
      [433, 450, [1]],
      [423, 450, []],
    ] as const) {
      await restWith(map, HERE, [x, y]);
      await settle();
      expect([x, y, rowIds(root)]).toEqual([x, y, ids]);
      expect(inView(root)).toBe(ids.length);
    }
  });

  // The sheet is 478px at half on every phone. Where it leaves less than 24px
  // under the chips, their share gives way, so that the list is not always
  // empty: a strip of 24px above the sheet counts as uncovered.
  it.each([
    ["320 x 640", SHORT_PHONE, true],
    ["320 x 600", { width: 320, height: 600 }, false],
    ["320 x 568", SHORTEST_PHONE, false],
  ])("%s: a strip above the half sheet still counts", async (_l, size, row) => {
    setScreen(size);
    serve(dataset([cafeAt(1, "ALONE", HERE)]));
    const { root, map } = await openAtRest();
    await expectInView(root, [1]);
    const sheet = size.height - 478;
    for (const [y, ids] of [
      [BAR_END - 6, []],
      [sheet - 20, [1]],
      [sheet - 4, [1]],
      [sheet + 4, []],
      ...(row ? ([[CHIPS_END - 5, []]] as const) : []),
    ] as const) {
      await restWith(map, HERE, [160, y]);
      await settle();
      expect([y, rowIds(root), inView(root)]).toEqual([y, ids, ids.length]);
    }
  });

  it.each([
    ["320 x 480", { width: 320, height: 480 }],
    ["667 x 375, on its side", { width: 667, height: 375 }],
  ])(
    "%s: a half sheet over all of the map; peek uncovers it",
    async (_l, size) => {
      setScreen(size);
      serve(dataset([cafeAt(1, "ALONE", HERE)]));
      const { root, map } = await openAtRest();
      await restWith(map, HERE, [160, 200]);
      await expectInView(root, []);
      const { lng, lat } = map.getCenter();
      expect([lng, lat, map.getZoom()].every(Number.isFinite)).toBe(true);
      await setSheet(root, "peek");
      await expectInView(root, [1]);
      await restWith(map, HERE, [160, 90]);
      await expectInView(root, []);
    },
  );

  it("full keeps the last list, from half and back", async () => {
    const { root, map } = await openAtRest();
    await restAt(map, THERE);
    await expectInView(root, AT_THERE);
    for (const position of ["full", "half", "full"] as const) {
      await setSheet(root, position);
      await settle(LATE);
      expect(rowIds(root), position).toEqual(AT_THERE);
      expect(inView(root), position).toBe(2);
    }
  });

  it("a new search with the sheet at full does not keep the old rows", async () => {
    const { root, goTo } = await visitHome();
    const map = await homeMap();
    await endGlide(map);
    await setSheet(root, "full");
    await goTo("alpha");
    await endGlide(map);
    await expectInView(root, [21]);
  });

  it("a full sheet that becomes a panel follows the map again", async () => {
    const { root, map } = await openAtRest();
    await expectInView(root, AT_HERE);
    await setSheet(root, "full");
    await changeScreen(map, DESKTOP);
    await restAt(map, THERE);
    await expectInView(root, AT_THERE);
  });
});

describe("criterion 4: 30 rows, then 30 more", () => {
  const firstRows = (count: number) =>
    Array.from({ length: count }, (_, i) => i + 1);

  it.each(SCREENS)("%s: 45 in view", async (_label, size) => {
    setScreen(size);
    serve(dataset([...crowd(45, 1), ...crowd(5, 900, 4000)]));
    const { root } = await openAtRest();
    await expectRows(root, firstRows(30));
    expect(inView(root)).toBe(45);
    const more = moreButton(root)!;
    more.focus();
    fireEvent.click(more);
    await expectRows(root, firstRows(45));
    expect(inView(root)).toBe(45);
    expect(document.activeElement).toBe(rowLinks(root)[30]);
    expect(moreButton(root)).toBeNull();
  });

  it.each([
    [29, 29, false],
    [30, 30, false],
    [31, 30, true],
  ])("%i in view: %i rows, more: %s", async (count, rows, more) => {
    serve(dataset(crowd(count, 1)));
    const { root } = await openAtRest();
    await waitFor(() => expect(inView(root)).toBe(count));
    expect(rowIds(root)).toEqual(firstRows(rows));
    expect(moreButton(root) !== null).toBe(more);
  });

  it("250 in view: no limit of 200, the focus on each first new row", async () => {
    serve(dataset(crowd(250, 1)));
    const { root } = await openAtRest();
    await waitFor(() => expect(inView(root)).toBe(250));
    for (let shown = 30; shown < 250; shown += 30) {
      expect(rowIds(root)).toHaveLength(shown);
      fireEvent.click(moreButton(root)!);
      await expectRows(root, firstRows(Math.min(shown + 30, 250)));
      expect(document.activeElement).toBe(rowLinks(root)[shown]);
    }
    expect(moreButton(root)).toBeNull();
  });

  it("4,500 in view: all counted, 30 drawn", async () => {
    serve(dataset(crowd(4500, 1)));
    const { root } = await openAtRest();
    await waitFor(() => expect(sheetHeader(root)).toContain("4,500 in view"));
    expect(rowIds(root)).toEqual(firstRows(30));
  });

  it("without a map the button works too", async () => {
    fake.constructorError = new Error("Failed to initialize WebGL");
    serve(withWifi(crowd(45, 1)));
    const root = await openHome("wifi");
    await waitFor(() => expect(textOf(root)).toContain(NO_WEBGL_MESSAGE));
    expect(rowIds(root)).toEqual(firstRows(30));
    fireEvent.click(moreButton(root)!);
    await expectRows(root, firstRows(45));
  });
});

describe("the list goes back to its top when its cafes change", () => {
  it("another area: the top; the same cafes: where it was", async () => {
    serve(dataset([...crowd(45, 1), ...crowd(45, 100, 4000)]));
    const { root, map } = await openAtRest();
    await waitFor(() => expect(inView(root)).toBe(45));
    fireEvent.click(moreButton(root)!);
    await waitFor(() => expect(rowIds(root)).toHaveLength(45));
    scrollList(root, 900);

    await restAt(map, beside(8, 8));
    await settle(LATE);
    expect(scroller(root).scrollTop, "the same cafes").toBe(900);
    expect(rowIds(root)).toHaveLength(45);

    await restAt(map, THERE);
    await waitFor(() => expect(rowIds(root)[0]).toBe(100));
    await waitFor(() => expect(scroller(root).scrollTop).toBe(0));
  });

  it("also when only cafes below the rows shown changed", async () => {
    // One more cafe comes in at the right, last by name.
    const last = cafeAt(999, "ZZZ", beside(230, 0));
    serve(dataset([...crowd(45, 1), last]));
    const { root, map } = await openAtRest();
    await waitFor(() => expect(inView(root)).toBe(45));
    scrollList(root, 900);
    await restAt(map, beside(80, 0));
    await waitFor(() => expect(inView(root)).toBe(46));
    await waitFor(() => expect(scroller(root).scrollTop).toBe(0));
  });
});

describe("criterion 5: the count is announced, the focus stays", () => {
  /** The polite live regions that say the count. */
  const counts = () =>
    [
      ...document.querySelectorAll('[aria-live], [role="status"], output'),
    ].filter(
      (each) =>
        (each.getAttribute("aria-live") ?? "polite") === "polite" &&
        /\bin view\b/.test(textOf(each)),
    );

  it("one polite live region says the count, once per stop, and no rows", async () => {
    const { root, map } = await openAtRest();
    await expectInView(root, AT_HERE);
    expect(counts()).toHaveLength(1);
    const [region] = counts();
    expect(textOf(region!)).toContain("3 in view");
    expect(region!.querySelector("a, button")).toBeNull();

    const said: string[] = [];
    const watcher = new MutationObserver(() => {
      const text = textOf(region!);
      if (said.at(-1) !== text) said.push(text);
    });
    watcher.observe(region!, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    await glideTo(map, THERE);
    await stepGlide(0.4, map);
    await stepGlide(0.9, map);
    await endGlide(map);
    await expectInView(root, AT_THERE);
    await settle(LATE);
    watcher.disconnect();
    // The same element, or a screen reader says nothing.
    expect(region!.isConnected).toBe(true);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("2 in view");
  });

  it("the search box keeps the focus and what was typed", async () => {
    const { root, map } = await openAtRest();
    const box = searchInput(root);
    box.focus();
    fireEvent.input(box, { target: { value: "esp" } });
    for (const [place, ids] of [
      [THERE, AT_THERE],
      [SEA, []],
      [HERE, AT_HERE],
    ] as const) {
      await restAt(map, place);
      await expectRows(root, ids);
      expect(document.activeElement).toBe(box);
    }
    expect(box.value).toBe("esp");
  });

  it("the grab bar keeps it while it changes the list", async () => {
    serve(dataset([...TWO_PLACES, cafeAt(31, "UNDER HALF", beside(0, 300))]));
    const { root } = await openAtRest();
    await expectRows(root, AT_HERE);
    grab(root).focus();
    await setSheet(root, "peek");
    await waitFor(() => expect(rowIds(root)).toContain(31));
    expect(document.activeElement).toBe(grab(root));
  });

  it("the focus is not taken when nothing had it", async () => {
    const { root, map } = await openAtRest();
    await restAt(map, THERE);
    await expectRows(root, AT_THERE);
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it("a focused row that is still in the list keeps it", async () => {
    const { root, map } = await openAtRest();
    await expectRows(root, AT_HERE);
    rowOf(root, 12).focus();
    await restAt(map, beside(2000, 0), 10);
    await expectRows(root, [13, 21, 22, 11, 12]);
    expect(document.activeElement).toBe(rowOf(root, 12));
  });

  it.each([
    ["other cafes", THERE, AT_THERE],
    ["no cafes", SEA, []],
  ])(
    "a focused row that leaves for %s: the heading",
    async (_l, place, ids) => {
      const { root, map } = await openAtRest();
      await expectRows(root, AT_HERE);
      rowOf(root, 11).focus();
      await restAt(map, place);
      await expectRows(root, ids);
      await waitFor(() => expect(document.activeElement).toBe(heading(root)));
    },
  );

  it("a focused row pushed out of the first 30, though in view: the heading", async () => {
    // Better ones come in from the right, and 1 is no longer among the first.
    const better = crowd(40, 100, 330).map((cafe) => ({
      ...cafe,
      work_friendly: true,
    }));
    serve(dataset([cafeAt(1, "ALONE", beside(0, 0)), ...better]));
    const { root, map } = await openAtRest();
    await expectRows(root, [1]);
    rowOf(root, 1).focus();
    await restAt(map, beside(165, 0));
    await waitFor(() => expect(inView(root)).toBe(41));
    await settle(LATE);
    if (rowIds(root).includes(1)) {
      expect(document.activeElement).toBe(rowOf(root, 1));
    } else {
      expect(document.activeElement).toBe(heading(root));
    }
  });

  it('"Show 30 more" that goes away does not drop the focus on the page', async () => {
    serve(dataset([...crowd(45, 1), ...crowd(3, 100, 4000)]));
    const { root, map } = await openAtRest();
    await waitFor(() => expect(moreButton(root)).not.toBeNull());
    moreButton(root)!.focus();
    await restAt(map, THERE);
    await expectRows(root, [100, 101, 102]);
    await settle();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('"Show 30 more" that stays keeps it', async () => {
    serve(dataset([...crowd(45, 1), ...crowd(45, 100, 4000)]));
    const { root, map } = await openAtRest();
    await waitFor(() => expect(moreButton(root)).not.toBeNull());
    moreButton(root)!.focus();
    await restAt(map, THERE);
    await waitFor(() => expect(rowIds(root)[0]).toBe(100));
    await settle();
    expect(document.activeElement).toBe(moreButton(root));
  });
});

describe("a match that is not on the map", () => {
  /**
   * The buttons that show or hide them. Amended by task 457 (was: every button
   * but the grab bar and "Show 30 more"): a short list now has offers too.
   */
  const otherButtons = (root: HTMLElement) =>
    within(listSheet(root)).queryAllByRole("button", {
      name: /^(?:show|hide) (?:it|them)$/i,
    });

  it("is not in view; a line says how many, and a button shows them", async () => {
    serve(withWifi([...TWO_PLACES, ...UNMAPPED]));
    const { root } = await openAtRest("wifi");
    await expectInView(root, AT_HERE);
    expect(aroundRows(root)).toMatch(/\b3\b[^.]*\bnot on the map\b/i);
    expect(otherButtons(root)).toHaveLength(1);
    const [show] = otherButtons(root);
    show!.focus();
    fireEvent.click(show!);
    await waitFor(() =>
      expect(rowIds(root)).toEqual(
        expect.arrayContaining(UNMAPPED.map(({ id }) => id)),
      ),
    );
    expect(new Set(rowIds(root)).size).toBe(rowIds(root).length);
    // Shown, but still not in view.
    expect(inView(root)).toBe(3);
    await settle();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("one alone, the only match of a search, can still be reached", async () => {
    serve(dataset([...TWO_PLACES, ...UNMAPPED]));
    const { root } = await openAtRest("birch coffee");
    await waitFor(() => expect(inView(root)).toBe(0));
    expect(rowIds(root)).toEqual([]);
    expect(aroundRows(root)).toMatch(/\b1\b[^.]*\bnot on the map\b/i);
    fireEvent.click(otherButtons(root)[0]!);
    await waitFor(() => expect(rowIds(root)).toEqual([161]));
  });

  it.each([
    ["no search", {}, [...TWO_PLACES, ...UNMAPPED]],
    ["a search whose matches all have a place", "alpha", [...TWO_PLACES]],
  ])("%s: no such line", async (_label, params, cafes) => {
    serve(dataset(cafes));
    const { root } = await openAtRest(params);
    await waitFor(() => expect(inView(root)).not.toBeNull());
    expect(aroundRows(root)).not.toMatch(/not on the map/i);
    expect(otherButtons(root)).toEqual([]);
  });
});

describe("criterion 6: the place is kept in memory only", () => {
  /** Another page and Back: the page is made anew in the same tab. */
  async function awayAndBack(params: SearchParams | string = {}) {
    cleanup();
    return openAtRest(params);
  }

  /** The place in the middle of the uncovered part. */
  function middle(map: FakeMap, position: string): Point {
    const { left, top, right, bottom } = uncovered(position);
    const { lng, lat } = map.unproject([
      (left + right) / 2,
      (top + bottom) / 2,
    ]);
    return [lng, lat];
  }

  function expectPlace(map: FakeMap, place: Point, zoom: number, at: string) {
    const [lng, lat] = middle(map, at);
    expect(lng).toBeCloseTo(place[0], 4);
    expect(lat).toBeCloseTo(place[1], 4);
    expect(map.getZoom()).toBeCloseTo(zoom, 2);
  }

  it("not in the address, the history, a storage or a cookie", async () => {
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    const store = vi.spyOn(Storage.prototype, "setItem");
    const address = window.location.href;
    const { root, map } = await openAtRest();
    await restAt(map, THERE);
    await expectRows(root, AT_THERE);
    await setSheet(root, "peek");
    await setSheet(root, "full");
    scrollList(root, 120);
    await restAt(map, HERE, 16);
    await settle(LATE);
    cleanup();
    expect(window.location.href).toBe(address);
    expect(visits).toEqual([]);
    for (const spy of [push, replace, store]) {
      expect(spy).not.toHaveBeenCalled();
    }
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
    expect(document.cookie).toBe("");
  });

  it.each(["peek", "half", "full"] as const)(
    "Back on a phone at %s: the same map, sheet, rows and scroll",
    async (position) => {
      serve(dataset([...crowd(3, 1), ...crowd(45, 100, 4000)]));
      const { root, map } = await openAtRest();
      // At full the map is not touched: it counts as half.
      const at = position === "peek" ? "peek" : "half";
      if (at === "peek") await setSheet(root, "peek");
      await restAt(map, THERE, 15.4, at);
      await waitFor(() => expect(inView(root)).toBe(45));
      await setSheet(root, position);
      fireEvent.click(moreButton(root) ?? expect.fail("no Show 30 more"));
      await waitFor(() => expect(rowIds(root)).toHaveLength(45));
      scrollList(root, 900);
      await settle();
      const rows = rowIds(root);

      const back = await awayAndBack();
      expect(back.map).not.toBe(map);
      expect(listSheet(back.root).dataset.position).toBe(position);
      await waitFor(() => expect(rowIds(back.root)).toEqual(rows));
      await settle(LATE);
      expect(rowIds(back.root)).toEqual(rows);
      expect(inView(back.root)).toBe(45);
      expectPlace(back.map, THERE, 15.4, at);
      expect(scroller(back.root).scrollTop).toBe(900);
    },
  );

  it("Back on a desktop, to a search: not fitted to its matches again", async () => {
    setScreen(DESKTOP);
    const { root, map } = await openAtRest("alpha");
    await expectInView(root, [21]);
    await restAt(map, beside(3700, 100), 14);
    await settle();
    const back = await awayAndBack("alpha");
    await expectInView(back.root, [21]);
    expectPlace(back.map, beside(3700, 100), 14, "half");
  });

  it("and twice in a row, with a move in between", async () => {
    const first = await openAtRest();
    await restAt(first.map, THERE);
    const second = await awayAndBack();
    await expectInView(second.root, AT_THERE);
    await restAt(second.map, SEA);
    const third = await awayAndBack();
    await expectInView(third.root, []);
    expectPlace(third.map, SEA, 15, "half");
  });

  it("another search is not held to the old place", async () => {
    const { map } = await openAtRest();
    await restAt(map, SEA);
    const { root } = await awayAndBack("alpha");
    await expectInView(root, [21]);
  });

  it("a reload opens the default area", async () => {
    const before = await openAtRest();
    await restAt(before.map, THERE);
    await expectRows(before.root, AT_THERE);
    await setSheet(before.root, "peek");
    cleanup();
    vi.resetModules();
    const { root, map } = await openAtRest();
    expect(listSheet(root).dataset.position).toBe("half");
    await expectInView(root, AT_HERE);
    // The bar's share of the opening is left open, by a few px.
    const [lng, lat] = middle(map, "half");
    expect(lng).toBeCloseTo(HERE[0], 3);
    expect(lat).toBeCloseTo(HERE[1], 3);
    expect(map.getZoom()).toBeCloseTo(OPENING.zoom, 2);
  });
});

describe("criterion 7: nothing in view", () => {
  it.each(SCREENS)("%s: one plain line and a way back", async (_l, size) => {
    setScreen(size);
    const { root, map } = await openAtRest();
    await restAt(map, SEA);
    await expectInView(root, []);
    expect(aroundRows(root).split(EMPTY)).toHaveLength(2);
    expect(moreButton(root)).toBeNull();
    expect(within(root).queryByRole("alert")).toBeNull();
    expect(
      within(listSheet(root)).getByRole("link", { name: "Owner" }),
    ).toBeTruthy();
    // Task 457: what the button does is in home-few.test.tsx.
    const back = { name: "Back to New York cafes" };
    expect(within(listSheet(root)).getByRole("button", back)).toBeTruthy();
    expect(aroundRows(root)).not.toMatch(/zooming out/i);
    await restAt(map, HERE);
    await expectInView(root, AT_HERE);
    expect(aroundRows(root)).not.toContain(EMPTY);
    expect(within(listSheet(root)).queryByRole("button", back)).toBeNull();
  });

  it("a search that matches nothing keeps its own message and way out", async () => {
    const { root } = await openAtRest("Astoria");
    await settle(LATE);
    expect(rowIds(root)).toEqual([]);
    expect(listSheet(root).querySelector('a[href="/"]')).not.toBeNull();
    expect(aroundRows(root)).not.toContain(EMPTY);
  });

  it("no cafes at all: no crash", async () => {
    serve(dataset([]));
    const { root, map } = await openAtRest();
    await restAt(map, THERE);
    await settle();
    expect(rowIds(root)).toEqual([]);
    expect(headerNumbers(root).filter((each) => each !== 0)).toEqual([]);
  });
});

describe("sweep over real cafes: the list is what the map shows", () => {
  const sampled = (): PublicDataset => {
    const live = liveSample();
    const used = new Set(live.cafes.map(({ id }) => id));
    const more = [
      ...AREA,
      ...FAR,
      ...UNMAPPED,
      ...[...EDGE_CAFES, ...ORDINARY_CAFES].map(([name, lat, lng], i) =>
        cafeAt(20_000 + i, name, [lng, lat]),
      ),
    ].filter(({ id }) => !used.has(id));
    return { ...live, cafes: [...live.cafes, ...more] };
  };

  /** What is wrong with the list for where the map stands; [] when nothing. */
  function problems(
    root: HTMLElement,
    map: FakeMap,
    data: PublicDataset,
    q: string,
  ): string[] {
    const box = uncovered();
    const cafes = homeCafes(data);
    const places = new Map(cafes.map((cafe) => [cafe.id, cafe]));
    const ranked = q === "" ? [...places.keys()] : expectedMatches(data, q);
    /** In the uncovered part made this much smaller; the credit is left open. */
    const within = (px: number, credit: number) =>
      ranked.filter((id) => {
        const { latitude, longitude } = places.get(id)!;
        if (latitude === null || longitude === null) return false;
        const { x, y } = map.project([longitude, latitude]);
        return (
          x > box.left + px &&
          x < box.right - px &&
          y > box.top + px &&
          y < box.bottom - px - credit
        );
      });
    const sure = within(14, 40);
    const maybe = new Set(within(-14, 0));
    const rows = rowIds(root);
    const count = inView(root);
    const found: string[] = [];
    if (count === null) return ["no count in view"];
    if (count < sure.length || count > maybe.size) {
      found.push(`counts ${count}, not ${sure.length} to ${maybe.size}`);
    }
    if (rows.length !== Math.min(count, 30)) {
      found.push(`${rows.length} rows for ${count}`);
    }
    const extra = rows.filter((id) => !maybe.has(id));
    if (extra.length > 0) found.push(`not in view: ${extra.join()}`);
    const inOrder = ranked.filter((id) => rows.includes(id));
    if (inOrder.join() !== rows.join()) found.push("not best first");
    const end = count > 30 ? ranked.indexOf(rows.at(-1)!) + 1 : ranked.length;
    const missing = sure.filter(
      (id) => ranked.indexOf(id) < end && !rows.includes(id),
    );
    if (missing.length > 0) found.push(`missing: ${missing.join()}`);
    return found;
  }

  const STOPS: readonly (readonly [Point, number])[] = [
    [[-73.989, 40.729], 15],
    [[-73.989, 40.729], 13],
    [[-73.9571, 40.7081], 14],
    [[-73.98, 40.75], 12],
    [[-74.169052592685, 40.582297419955], 16],
    [[-73.95, 40.7], 10],
    [[-74.2485, 40.5105], 13],
    [[-73.7028, 40.7518], 14],
    [[-73.9, 40.9137], 13],
    [[-73.2, 40.2], 15],
    [[-74, 40.7166976928711], 17],
  ];

  it.each(
    SCREENS.flatMap(([label, size]) =>
      ["", "wifi", "quiet outlets", "coffee", "Manhattan"].map(
        (q) => [label, q, size] as const,
      ),
    ),
  )(
    "%s, %j",
    async (_label, q, size) => {
      setScreen(size);
      for (const data of [sampled(), loadFixture() as PublicDataset]) {
        serve(data);
        const { root, map } = await openAtRest(q);
        await waitFor(() => expect(problems(root, map, data, q)).toEqual([]));
        for (const [place, zoom] of STOPS) {
          await restAt(map, place, zoom);
          await waitFor(() =>
            expect(problems(root, map, data, q), `${place} ${zoom}`).toEqual(
              [],
            ),
          );
        }
      }
    },
    60_000,
  );
});

it("the same page drawn again changes nothing", async () => {
  const view = render(await homeElement({}));
  const root = view.container;
  const map = await homeMap();
  await endGlide(map);
  await restAt(map, THERE);
  await expectInView(root, AT_THERE);
  scrollList(root, 40);
  // As `router.refresh()` gives it: equal data, new objects.
  view.rerender(await homeElement({}));
  await settle(LATE);
  expect(rowIds(root)).toEqual(AT_THERE);
  expect(scroller(root).scrollTop).toBe(40);
});
