// @vitest-environment jsdom
//
// Task 508: on a phone the map credit hides no pin that the list counts. Below
// 900px, where the list is a bottom sheet; the desktop layout is not in the task.
//
// Left open: whether the credit folds into a button, counts as covered, or goes
// elsewhere. Only what follows is asked: where it lies (helpers/map-credit.ts
// reads the CSS, as jsdom lays nothing out), which cafes the list has, where
// their pins are, and how many taps the names of the credit are away. The credit
// that a visitor has opened may lie over pins until it is closed.
//
// The control is the real `AttributionControl` of maplibre-gl, on the fake map:
// up to 640px wide it starts open by itself, also after a phone is turned.
//
// What a real browser makes of it (criteria 1 and 2: the pin is seen, a finger
// on it opens the cafe) is for the UX check.
//
// Real data: the fixture, and helpers/opening-area-cafes.ts, the live cafes
// around the opening place (read-only select, 2026-12-31). Writes: none.
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
// Both load their mock once, before `vi.resetModules()` gives the page new modules.
import "maplibre-gl";
import "next/link";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  arriveStyle,
  endGlide,
  fake,
  type FakeMap,
} from "./helpers/fake-maplibre";
import { resetNavigation, visits } from "./helpers/home-navigation";
import {
  asOwnerDataset,
  homeMap,
  listSheet,
  OPENING,
  openHome,
  rowIds,
  sheetHeader,
} from "./helpers/home-page";
import {
  beside,
  changeScreen,
  grab,
  installScreen,
  PHONE,
  restAt,
  restWith,
  setScreen,
  SHORT_PHONE,
  uncovered,
  type Point,
  type Size,
} from "./helpers/home-screen";
import {
  creditBox,
  installCredit,
  isDrawn,
  readCreditCss,
} from "./helpers/map-credit";
import { OPENING_AREA_CAFES } from "./helpers/opening-area-cafes";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { dataset, searchCafe } from "./helpers/search-cafes";
import { changeTheme, idsOn, settle, tapPin } from "./helpers/search-map";

const state = vi.hoisted(() => ({ data: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("maplibre-gl", async (importOriginal) => {
  // It gives jsdom what the real module looks for.
  await import("./helpers/real-maplibre");
  const real = await importOriginal<typeof import("maplibre-gl")>();
  return {
    ...(await import("./helpers/fake-maplibre")).maplibreModule,
    AttributionControl: real.AttributionControl,
  };
});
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

const TABLET: Size = { width: 768, height: 1024 };
/** The widest window with a bottom sheet. */
const WIDEST: Size = { width: 899, height: 900 };
/** Just under and over the 640px at which MapLibre folds the credit itself. */
const SIZES: readonly (readonly [string, Size])[] = [
  ["390 x 844", PHONE],
  ["320 x 640", SHORT_PHONE],
  ["640 x 900", { width: 640, height: 900 }],
  ["641 x 900", { width: 641, height: 900 }],
  ["768 x 1024", TABLET],
  ["899 x 900", WIDEST],
];
const POSITIONS = ["half", "peek"] as const;
type Position = (typeof POSITIONS)[number];

/** Half of the 28px that a pin is across. */
const PIN = 14;
const HERE: Point = OPENING.center;

const fixture = loadFixture();
const PLACES = new Map<number, Point>(
  [...fixture.cafes, ...OPENING_AREA_CAFES].flatMap(
    ({ id, longitude, latitude }) =>
      longitude === null || latitude === null
        ? []
        : [[id, [longitude, latitude] as const] as const],
  ),
);
PLACES.delete(1);

const ALONE = dataset([
  searchCafe({ id: 1, name: "ALONE", longitude: HERE[0], latitude: HERE[1] }),
]);

beforeAll(readCreditCss);

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  fake.reset();
  resetNavigation();
  // A new tab: the place is remembered in memory.
  vi.resetModules();
  installScreen(PHONE);
  installCredit();
  state.data = deepFreeze(fixture);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Reading the page -----------------------------------------------------------

async function openAtRest(size: Size, q = "") {
  setScreen(size);
  const root = await openHome(q);
  const map = await homeMap();
  await endGlide(map);
  await settle();
  return { root, map };
}

async function setSheet(root: HTMLElement, position: Position): Promise<void> {
  if (position === "peek") {
    fireEvent.keyDown(grab(root), { key: "ArrowDown" });
    await settle();
  }
  expect(listSheet(root).dataset.position).toBe(position);
}

/** The one credit of the page. */
function theCredit(root: HTMLElement): HTMLElement {
  const found = root.querySelectorAll<HTMLElement>(".maplibregl-ctrl-attrib");
  expect(found, "credits on the page").toHaveLength(1);
  return found[0]!;
}

/** Plain numbers: `toEqual` sees no difference between two `DOMRect`s. */
function boxNow(root: HTMLElement) {
  const { x, y, width, height } = creditBox(theCredit(root));
  return { x, y, width, height };
}

type XY = readonly [x: number, y: number];

const at = (map: FakeMap, place: Point): XY => {
  const { x, y } = map.project([...place]);
  return [x, y];
};

/** How far a point is from a box; 0 on it and in it. */
function away([x, y]: XY, box: DOMRect): number {
  if (box.width === 0 || box.height === 0) return Infinity;
  return Math.hypot(
    Math.max(box.left - x, 0, x - box.right),
    Math.max(box.top - y, 0, y - box.bottom),
  );
}

const said = ([x, y]: XY): string => `(${Math.round(x)}, ${Math.round(y)})`;

/** The listed cafes whose pin has its middle behind the credit. */
function behindCredit(root: HTMLElement, map: FakeMap): string[] {
  const box = creditBox(theCredit(root));
  return rowIds(root)
    .map((id) => [id, at(map, PLACES.get(id)!)] as const)
    .filter(([, point]) => away(point, box) === 0)
    .map(([id, point]) => `${id} at ${said(point)}`);
}

/** What takes a part of a pin away: the chips, the sheet, a side, the credit. */
function cutBy(root: HTMLElement, map: FakeMap, id: number): string[] {
  const point = at(map, PLACES.get(id)!);
  const [x, y] = point;
  const { left, top, right, bottom } = uncovered(
    listSheet(root).dataset.position,
  );
  const found: string[] = [];
  if (x - PIN < left || x + PIN > right) found.push("a side");
  if (y - PIN < top) found.push("the chips");
  if (y + PIN > bottom) found.push("the sheet");
  if (away(point, creditBox(theCredit(root))) < PIN) found.push("the credit");
  return found.map((by) => `${by}, at ${said(point)}`);
}

const linksOf = (credit: HTMLElement): string[] =>
  [...credit.querySelectorAll<HTMLAnchorElement>("a[href]")]
    .filter(isDrawn)
    .map(({ href }) => href);

const NAMES = [
  "https://openfreemap.org/",
  "https://www.openstreetmap.org/copyright",
];

/** The button the credit is folded into, or null while its names are shown. */
function foldedInto(credit: HTMLElement): HTMLElement | null {
  if (linksOf(credit).length > 0) return null;
  const buttons = [
    ...credit.querySelectorAll<HTMLElement>("summary, button"),
  ].filter(isDrawn);
  expect(buttons, "a button in place of the names").toHaveLength(1);
  return buttons[0]!;
}

// The layout that the other tests stand on ----------------------------------

describe("the boxes of these tests are those of the browser", () => {
  /** The credit as it was: all of it, in a row at the bottom right. */
  const before = (style: string, classes = ""): DOMRect => {
    document.body.innerHTML = `<div class="pointer-events-none absolute flex justify-end" style="${style}"><details class="maplibregl-ctrl maplibregl-ctrl-attrib ${classes}" open><summary class="maplibregl-ctrl-attrib-button"></summary><div class="maplibregl-ctrl-attrib-inner"><a href="https://openfreemap.org">OpenFreeMap</a></div></details></div>`;
    return creditBox(document.querySelector(".maplibregl-ctrl-attrib")!);
  };
  const ABOVE_SHEET = "position: absolute; bottom: 478px; left: 0; right: 0";

  it("all of the credit is two lines at 390 and fills the gap at 320", () => {
    setScreen(PHONE);
    let box = before(ABOVE_SHEET);
    expect(box.bottom).toBe(366);
    // The UX check saw 36px, with 2px of padding that only the app adds.
    expect(Math.abs(box.top - 330)).toBeLessThanOrEqual(4);
    // Where the opening pin was hidden.
    expect(away([213, 346], box)).toBe(0);
    setScreen(SHORT_PHONE);
    box = before(ABOVE_SHEET);
    expect(box.top).toBeLessThanOrEqual(116);
  });

  it("MapLibre's own button is 24px across, 10px from the corner", () => {
    setScreen(PHONE);
    const { left, top, right, bottom } = before(
      ABOVE_SHEET,
      "maplibregl-compact",
    );
    expect([left, top, right, bottom]).toEqual([356, 332, 380, 356]);
    const open = before(
      ABOVE_SHEET,
      "maplibregl-compact maplibregl-compact-show",
    );
    expect(open.width).toBeGreaterThan(300);
  });
});

// Criterion 1 ----------------------------------------------------------------

describe("criterion 1: the opening pin on the fixture, 390 x 844", () => {
  const OPENING_PIN = 20;

  it.each(["light", "dark"] as const)(
    "%s: it is listed, and nothing lies over any part of it",
    async (theme) => {
      const { root, map } = await openAtRest(PHONE);
      if (theme === "dark") {
        await changeTheme("dark");
        await arriveStyle();
        await settle();
      }
      expect(rowIds(root)).toContain(OPENING_PIN);
      expect(cutBy(root, map, OPENING_PIN)).toEqual([]);
    },
  );

  it("a tap on it opens its cafe", async () => {
    const { root, map } = await openAtRest(PHONE);
    expect(behindCredit(root, map)).toEqual([]);
    await tapPin(map, OPENING_PIN);
    expect(visits.map(({ href }) => href)).toEqual([`/cafes/${OPENING_PIN}`]);
  });
});

// Criterion 2 ----------------------------------------------------------------

describe("criterion 2: 320 x 640 with the half sheet", () => {
  it("most of the map between the chips and the sheet is free", async () => {
    const { root } = await openAtRest(SHORT_PHONE);
    await setSheet(root, "half");
    const { top, bottom } = uncovered();
    expect([top, bottom]).toEqual([116, 162]);
    const box = creditBox(theCredit(root));
    const points: XY[] = [];
    for (let x = 1; x < 320; x += 2) {
      for (let y = top + 1; y < bottom; y += 2) points.push([x, y]);
    }
    const free = points.filter((point) => away(point, box) > 0);
    expect(free.length / points.length).toBeGreaterThan(0.5);
  });

  it("one match: its pin is whole, listed, and opens by a tap", async () => {
    const { root, map } = await openAtRest(SHORT_PHONE, "bright side");
    expect(idsOn(map)).toEqual([287]);
    expect(rowIds(root)).toEqual([287]);
    expect(cutBy(root, map, 287)).toEqual([]);
    await tapPin(map, 287);
    expect(visits.map(({ href }) => href)).toEqual(["/cafes/287"]);
  });

  it.each(["devocion", "gong cha", "787 coffee", "dunkin", "Williamsburg"])(
    "%s: every fitted pin is listed and can be tapped",
    async (q) => {
      const { root, map } = await openAtRest(SHORT_PHONE, q);
      const ids = idsOn(map);
      expect(ids.length).toBeGreaterThan(0);
      expect([...rowIds(root)].sort((a, b) => a - b)).toEqual(ids);
      expect(behindCredit(root, map)).toEqual([]);
    },
  );
});

// Criterion 3 ----------------------------------------------------------------

describe("criterion 3: no cafe in view is behind the credit", () => {
  describe.each(SIZES)("%s", (_label, size) => {
    it.each(POSITIONS)("at %s: one pin, moved about", async (position) => {
      state.data = deepFreeze(asOwnerDataset(ALONE));
      const { root, map } = await openAtRest(size);
      await setSheet(root, position);
      const box = creditBox(theCredit(root));
      const { top, bottom } = uncovered(position);

      // In the middle and just inside each corner.
      const middle: XY = [
        (box.left + box.right) / 2,
        (box.top + box.bottom) / 2,
      ];
      const under: XY[] = [
        middle,
        [box.left + 2, box.top + 2],
        [box.right - 2, box.top + 2],
        [box.left + 2, box.bottom - 2],
        [box.right - 2, box.bottom - 2],
      ];
      const counted: string[] = [];
      for (const point of box.width === 0 ? [] : under) {
        await restWith(map, HERE, point);
        await settle();
        const listed = rowIds(root).length > 0;
        if (listed || / [1-9]\d* in view/.test(` ${sheetHeader(root)}`)) {
          counted.push(said(point));
        }
      }
      expect(counted, "behind the credit, and in view").toEqual([]);

      // The rest of the map is not given up for it: the middle still counts.
      await restWith(map, HERE, [size.width / 2, (top + bottom) / 2]);
      await settle();
      expect(rowIds(root)).toEqual([1]);
    });
  });

  const PANS: readonly Point[] = [
    [0, 0],
    [0, -60],
    [0, 60],
    [-150, 0],
    [150, 0],
    [-150, -90],
    [150, 90],
    [90, -150],
  ].map(([x, y]) => beside(x!, y!));

  it.each(SIZES)(
    "live cafes, %s: panned and zoomed",
    async (_l, size) => {
      state.data = deepFreeze(
        asOwnerDataset(
          dataset(OPENING_AREA_CAFES.map((cafe) => searchCafe(cafe))),
        ),
      );
      const { root, map } = await openAtRest(size);
      const hidden: string[] = [];
      let seen = 0;
      const look = (where: string) => {
        seen += rowIds(root).length;
        hidden.push(
          ...behindCredit(root, map).map((one) => `${where}: ${one}`),
        );
      };
      look("opening");
      for (const position of POSITIONS) {
        await setSheet(root, position);
        for (const zoom of [15, 16]) {
          for (const [i, place] of PANS.entries()) {
            await restAt(map, place, zoom, position);
            await settle();
            look(`${position}, zoom ${zoom}, pan ${i}`);
          }
        }
      }
      expect(seen).toBeGreaterThan(20);
      expect(hidden).toEqual([]);
    },
    20_000,
  );

  it.each([
    ["a phone on its side", { width: 844, height: 390 }],
    ["a tablet", TABLET],
    ["a desktop window", { width: 1440, height: 900 }],
  ])("%s becomes 390 x 844: as if opened there", async (_label, from) => {
    const turned = await openAtRest(from);
    await changeScreen(turned.map, PHONE);
    await settle();
    expect(behindCredit(turned.root, turned.map)).toEqual([]);
    // MapLibre opens a credit that it folds only now.
    const box = boxNow(turned.root);
    const { root } = await openAtRest(PHONE);
    expect(box).toEqual(boxNow(root));
  });
});

// Criterion 4 ----------------------------------------------------------------

describe("criterion 4: the credit is shown or one tap away", () => {
  describe.each(SIZES)("%s", (_label, size) => {
    it.each(POSITIONS)("at %s", async (position) => {
      const { root } = await openAtRest(size);
      await setSheet(root, position);
      const credit = theCredit(root);
      expect(isDrawn(credit)).toBe(true);

      // It, or its button, is not itself under the chips or the sheet.
      const box = creditBox(credit);
      const { top, bottom } = uncovered(position);
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(16);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(size.width);
      expect(box.top).toBeGreaterThanOrEqual(top);
      expect(box.bottom).toBeLessThanOrEqual(bottom);

      const button = foldedInto(credit);
      if (button !== null) {
        const name =
          button.getAttribute("aria-label") ?? button.textContent ?? "";
        expect(name.trim(), "the name of the button").not.toBe("");
        expect(button.tabIndex).toBe(0);
        await act(async () => button.click());
      }
      expect(linksOf(theCredit(root))).toEqual(expect.arrayContaining(NAMES));
    });
  });

  it("a credit that was opened can be closed, and frees the pins", async () => {
    const { root, map } = await openAtRest(PHONE);
    const button = foldedInto(theCredit(root));
    if (button !== null) {
      await act(async () => button.click());
      expect(linksOf(theCredit(root))).not.toEqual([]);
      await act(async () => button.click());
    }
    await settle();
    await waitFor(() => expect(rowIds(root)).toContain(20));
    expect(cutBy(root, map, 20)).toEqual([]);
  });
});
