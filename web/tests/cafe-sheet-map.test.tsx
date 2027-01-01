// @vitest-environment jsdom
//
// Task 461: a cafe opened over the live map (criteria 1 and 4, and what a fake
// map can say of 9 to 11): from a row, from a pin and by its address. What the
// sheet says is in `cafe-sheet.test.tsx`.
//
// The map is the fake MapLibre, which has a camera, and the pages come and go as
// in Next (`helpers/map-app.tsx`). Neither draws anything: that the page is not
// reloaded, that the real canvas stays, dragging, and what covers what need a
// real browser (criteria 9 to 12). Writes: none (the page only reads).
//
// Task 462: what Close and Back bring back is in `cafe-sheet-return.test.tsx`.
import { act, cleanup, fireEvent, within } from "@testing-library/react";
// Loads the fake link and the fake map once, before `vi.resetModules()` gives
// the page new modules.
import "maplibre-gl";
import "next/link";
import { hydrateRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import { displayName } from "@/lib/public/display-name";
import {
  cafeSheetOn,
  headOf,
  isShown,
  listOn,
  oneSpace,
  seen,
} from "./helpers/cafe-sheet";
import {
  endGlide,
  fake,
  isHighlighted,
  type FakeMap,
} from "./helpers/fake-maplibre";
import {
  arrivedAt,
  resetNavigation,
  travelLate,
  visits,
} from "./helpers/home-navigation";
import { homeMap, OPENING, rowIds, sheetHeader } from "./helpers/home-page";
import {
  cafeHeights,
  changeScreen,
  DESKTOP,
  grab,
  installScreen,
  isUncovered,
  PHONE,
  reachOf,
  SCREENS,
  setScreen,
  type Point,
  type Size,
} from "./helpers/home-screen";
import {
  openApp,
  pageElement,
  servedHtml,
  type OpenApp,
} from "./helpers/map-app";
import { selectedPins } from "./helpers/map-pins";
import { cafeRow, deepFreeze, loadFixture } from "./helpers/rows";
import { idsOn, liveMaps, settle, tapPin } from "./helpers/search-map";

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
const pointOf = (id: number): Point => [
  cafeOf(id).longitude!,
  cafeOf(id).latitude!,
];
const nameOf = (id: number) => displayName(cafeOf(id).name);
const MAPPED = fixture.cafes
  .filter((cafe) => cafe.match_exclude === null && cafe.latitude !== null)
  .map(({ id }) => id);

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  state.data = fixture;
  fake.reset();
  resetNavigation();
  // A new tab: the page remembers its last place in memory (task 453).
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

/** The open app with its map loaded and at rest. */
async function openWithMap(
  address: string,
): Promise<{ app: OpenApp; map: FakeMap }> {
  const app = await openApp(address);
  const map = await homeMap();
  await endGlide(map);
  await settle(0);
  return { app, map };
}

const nameShown = (root: HTMLElement): string =>
  oneSpace(
    within(cafeSheetOn(root)).getByRole("heading", { level: 1 }).textContent,
  );

/** The row of a cafe in the list that shows. */
function rowOf(root: HTMLElement, id: number): HTMLAnchorElement {
  const row = listOn(root).querySelector<HTMLAnchorElement>(
    `a[href="/cafes/${id}"]`,
  );
  if (row === null) throw new Error(`No row for cafe ${id}`);
  return row;
}

const chosen = (map: FakeMap) => selectedPins(map).map(({ id }) => id);

/** The part of the map that nothing covers while a cafe is open. */
function uncoveredBy(sheet: HTMLElement, { width, height }: Size) {
  if (width >= 900) return { left: 428, top: 0, right: width, bottom: height };
  return { left: 0, top: 0, right: width, bottom: height - reachOf(sheet) };
}

/** Criterion 9: within 10px of the middle of the uncovered part. */
function expectInTheMiddle(
  map: FakeMap,
  place: Point,
  sheet: HTMLElement,
  size: Size,
): void {
  const { x, y } = map.project([...place]);
  const { left, top, right, bottom } = uncoveredBy(sheet, size);
  const where = `the cafe is at ${x}, ${y}; uncovered to ${right}, ${bottom}`;
  expect(Math.abs(x - (left + right) / 2), where).toBeLessThan(10);
  expect(Math.abs(y - (top + bottom) / 2), where).toBeLessThan(10);
}

describe("criterion 1: a row and a pin open the cafe over the same map", () => {
  it.each(SCREENS)(
    "%s: list, cafe, list, another cafe: one map, made once",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await openWithMap("/");
      listOn(app.root);
      const frame = map.getContainer();

      fireEvent.click(rowOf(app.root, 20));
      // Neither a row nor a pin scrolls the page.
      expect(visits.at(-1)).toMatchObject({
        href: "/cafes/20",
        history: "push",
        scroll: false,
      });
      await app.follow();
      await endGlide(map);
      expect(nameShown(app.root)).toBe(nameOf(20));
      expect(chosen(map)).toEqual([20]);

      await app.back();
      listOn(app.root);
      expect(app.root.querySelectorAll("h1")).toHaveLength(1);
      expect(chosen(map)).toEqual([]);

      await tapPin(map, 142);
      expect(visits.at(-1)).toMatchObject({
        href: "/cafes/142",
        history: "push",
        scroll: false,
      });
      await app.follow();
      await endGlide(map);
      expect(nameShown(app.root)).toBe(nameOf(142));
      expect(chosen(map)).toEqual([142]);

      expect(fake.maps).toHaveLength(1);
      expect(liveMaps()).toEqual([map]);
      expect(frame.isConnected).toBe(true);
    },
  );

  // Task 462: a cafe opened from another takes its place in the history (was:
  // Back led from the second cafe to the first).
  it("from one cafe to another by a pin, then Back: the list", async () => {
    const { app, map } = await openWithMap("/");
    await tapPin(map, 611);
    await app.follow();
    await tapPin(map, 287);
    expect(visits.at(-1)).toMatchObject({
      href: "/cafes/287",
      history: "replace",
    });
    await app.follow();
    expect(nameShown(app.root)).toBe("Bright Side");
    expect(chosen(map)).toEqual([287]);
    await app.back();
    listOn(app.root);
    expect(chosen(map)).toEqual([]);
    expect(fake.maps).toHaveLength(1);
  });

  it("sweep: every pin of the fixture opens its own cafe, on the one map", async () => {
    const { app, map } = await openWithMap("/");
    expect(MAPPED).toHaveLength(42);
    for (const id of MAPPED) {
      await tapPin(map, id);
      await app.follow();
      expect(nameShown(app.root), `cafe ${id}`).toBe(nameOf(id));
      expect(chosen(map), `cafe ${id}`).toEqual([id]);
    }
    expect(fake.maps).toHaveLength(1);
  }, 60_000);

  it("Close leads back to the list", async () => {
    const { app, map } = await openWithMap("/");
    fireEvent.click(rowOf(app.root, 20));
    await app.follow();
    const sheet = cafeSheetOn(app.root);
    const [close] = [
      ...within(sheet).queryAllByRole("button", { name: /^Close/ }),
      ...within(sheet).queryAllByRole("link", { name: /^Close/ }),
    ];
    fireEvent.click(close!);
    await app.follow();
    listOn(app.root);
    expect(window.location.pathname).toBe("/");
    expect(chosen(map)).toEqual([]);
    expect(fake.maps).toHaveLength(1);
  });

  it("Close after a direct link: the list, with every pin", async () => {
    const { app, map } = await openWithMap("/cafes/611");
    const sheet = cafeSheetOn(app.root);
    fireEvent.click(
      within(sheet).queryByRole("button", { name: /^Close/ }) ??
        within(sheet).getByRole("link", { name: /^Close/ }),
    );
    await app.follow();
    listOn(app.root);
    expect(idsOn(map)).toHaveLength(42);
    expect(fake.maps).toHaveLength(1);
  });

  it("an unknown cafe from the list, then Back: the list again", async () => {
    const { app } = await openWithMap("/");
    await app.goTo("/cafes/999999");
    expect(app.root.querySelector("h1")!.textContent).toBe(
      "Nothing at this address",
    );
    await app.back();
    listOn(app.root);
  });
});

describe("what stays behind an open cafe", () => {
  it("the search, the chips and the pins are as they were", async () => {
    const { app, map } = await openWithMap("/?q=devocion&with=outlets");
    expect(idsOn(map)).toEqual([611]);
    fireEvent.click(rowOf(app.root, 611));
    expect(visits.at(-1)?.href).toBe("/cafes/611");
    await app.follow();
    // Not the pins of an empty search, which the address now has.
    expect(idsOn(map)).toEqual([611]);

    await app.back();
    const list = listOn(app.root);
    expect(
      [...list.querySelectorAll('a[href^="/cafes/"]')].map((row) =>
        row.getAttribute("href"),
      ),
    ).toEqual(["/cafes/611"]);
    expect(
      app.root.querySelector<HTMLInputElement>('input[name="q"]')!.value,
    ).toBe("devocion");
    expect(
      within(app.root)
        .getByRole("button", { name: /^Outlets/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("a cafe the filter leaves out gets its pin, and only while it is open", async () => {
    const { app, map } = await openWithMap("/?q=devocion");
    expect(idsOn(map)).toEqual([608, 611]);
    await app.goTo("/cafes/739");
    expect(idsOn(map)).toEqual([608, 611, 739]);
    expect(chosen(map)).toEqual([739]);
    await app.goTo("/cafes/608");
    expect(idsOn(map)).toEqual([608, 611]);
    expect(chosen(map)).toEqual([608]);
  });

  it("a cafe the filter has already: its pin is there once", async () => {
    const { map } = await openWithMap("/cafes/611");
    expect(idsOn(map)).toEqual([...MAPPED].sort((a, b) => a - b));
    expect(isHighlighted(611, map)).toBe(true);
  });

  // The picked picture; opportunity 140 may change it.
  it.each(SCREENS)(
    "%s: no search bar, chips or list while a cafe is open",
    async (_label, size) => {
      setScreen(size);
      const { app } = await openWithMap("/");
      const parts = () =>
        [
          ...app.root.querySelectorAll(
            'form, input[name="q"], [role="group"][aria-label="Filters"], [data-slot="cafe-row"]',
          ),
        ].filter(isShown);
      expect(parts().length).toBeGreaterThan(3);
      fireEvent.click(rowOf(app.root, 20));
      await app.follow();
      expect(parts()).toEqual([]);
      const sheet = cafeSheetOn(app.root);
      expect(sheet.style.getPropertyValue("--sheet-top")).toBe("20px");
      await app.back();
      expect(parts().length).toBeGreaterThan(3);
    },
  );
});

describe("where the map goes (criteria 9 and 11)", () => {
  it.each(SCREENS)(
    "%s: a direct link opens on the cafe, in the middle of what is uncovered",
    async (_label, size) => {
      setScreen(size);
      const { app, map } = await openWithMap("/cafes/611");
      const sheet = cafeSheetOn(app.root);
      expectInTheMiddle(map, pointOf(611), sheet, size);
      expect(map.getZoom()).toBe(15);
      expect(chosen(map)).toEqual([611]);
    },
  );

  it.each(SCREENS)("%s: so does a pin far from the view", async (_l, size) => {
    setScreen(size);
    const { app, map } = await openWithMap("/");
    // Staten Island, from Union Square.
    await tapPin(map, 2368);
    await app.follow();
    await settle(0);
    await endGlide(map);
    expectInTheMiddle(map, pointOf(2368), cafeSheetOn(app.root), size);
    expect(map.getZoom()).toBeGreaterThanOrEqual(15);
  });

  it.each([
    [12, 15],
    [14.99, 15],
    [15, 15],
    [15.01, 15.01],
    [17.5, 17.5],
  ])("from zoom %f to %f", async (before, after) => {
    const { app, map } = await openWithMap("/");
    await act(
      async () => void map.jumpTo({ center: [-73.98, 40.73], zoom: before }),
    );
    await app.goTo("/cafes/142");
    await settle(0);
    await endGlide(map);
    expect(map.getZoom()).toBeCloseTo(after, 6);
    expectInTheMiddle(map, pointOf(142), cafeSheetOn(app.root), PHONE);
  });

  // The sheet is as high as its cafe needs, so the middle is not a fixed place.
  it.each([
    ["a short sheet", { head: 90, content: 150 }, PHONE],
    ["a long one", { head: 120, content: 2000 }, PHONE],
    [
      "a phone with its toolbars",
      { head: 100, content: 300 },
      { width: 390, height: 664 },
    ],
  ])("%s: in the middle of what it leaves", async (_label, heights, size) => {
    setScreen(size);
    Object.assign(cafeHeights, heights);
    const { app, map } = await openWithMap("/cafes/739");
    await endGlide(map);
    expectInTheMiddle(map, pointOf(739), cafeSheetOn(app.root), size);
  });

  it("the visitor moves the map: neither the sheet nor a new render takes it back", async () => {
    const { app, map } = await openWithMap("/cafes/611");
    act(() => void map.jumpTo({ center: [-73.95, 40.65], zoom: 13 }));
    for (const change of [
      () => fireEvent.keyDown(grab(app.root), { key: "ArrowUp" }),
      () => fireEvent.keyDown(grab(app.root), { key: "ArrowDown" }),
      () => fireEvent.keyDown(grab(app.root), { key: "ArrowDown" }),
      () => app.goTo("/cafes/611"),
    ]) {
      await change();
      await settle(0);
      await endGlide(map);
      expect(map.getCenter().lng).toBeCloseTo(-73.95, 6);
      expect(map.getCenter().lat).toBeCloseTo(40.65, 6);
      expect(map.getZoom()).toBe(13);
    }
  });
});

// The map moves with the list's padding, not that of the cafe being left.
describe("Back from a cafe to a list with another search", () => {
  // A short sheet, as 611 has, leaves far more of the map than the list does.
  beforeEach(() => {
    Object.assign(cafeHeights, { head: 90, content: 150 });
    travelLate();
  });

  const inOrder = (ids: number[]) => ids.sort((a, b) => a - b);

  function expectDevocion(app: OpenApp, map: FakeMap): void {
    listOn(app.root);
    for (const id of [608, 611]) {
      expect(isUncovered(map, pointOf(id)), `pin ${id}`).toBe(true);
    }
    expect(inOrder(rowIds(app.root))).toEqual([608, 611]);
    expect(sheetHeader(app.root)).toContain("2 matches");
  }

  it.each(SCREENS)("%s: after a reload of the cafe", async (_label, size) => {
    setScreen(size);
    arrivedAt("/?q=devocion");
    arrivedAt("/cafes/611", "push");
    const { app, map } = await openWithMap("/cafes/611");
    await app.back();
    // While the map is on its way: every match, not those near the cafe.
    expect(inOrder(rowIds(app.root))).toEqual([608, 611]);
    await endGlide(map);
    await settle(0);
    expectDevocion(app, map);
  });

  it.each(SCREENS)("%s: to a search left before", async (_label, size) => {
    setScreen(size);
    const { app, map } = await openWithMap("/?q=devocion");
    const before = map.getCenter();
    const input = app.root.querySelector<HTMLInputElement>('input[name="q"]')!;
    fireEvent.input(input, { target: { value: "staten island" } });
    fireEvent.submit(input.form!);
    await endGlide(map);
    await settle(0);
    await app.goTo("/cafes/2368");
    await settle(0);
    await endGlide(map);

    act(() => window.history.go(-2));
    await app.follow();
    expect(inOrder(rowIds(app.root))).toEqual([608, 611]);
    await endGlide(map);
    await settle(0);
    expectDevocion(app, map);
    expect(map.getCenter().lng).toBeCloseTo(before.lng, 6);
    expect(map.getCenter().lat).toBeCloseTo(before.lat, 6);
  });
});

describe("criterion 4: a cafe that is not on the map", () => {
  it("163 by its address: a sheet, the opening view, no chosen pin", async () => {
    const { app, map } = await openWithMap("/cafes/163");
    expect(nameShown(app.root)).toBe("Birch Coffee");
    expect(chosen(map)).toEqual([]);
    expect(idsOn(map)).toHaveLength(42);
    expect(map.getZoom()).toBe(OPENING.zoom);
    const { lng, lat } = map.getCenter();
    expect(Math.abs(lng - OPENING.center[0])).toBeLessThan(0.02);
    expect(Math.abs(lat - OPENING.center[1])).toBeLessThan(0.02);
  });

  it.each(SCREENS)(
    "%s, from the list: the map is not asked to move",
    async (_l, size) => {
      setScreen(size);
      const { app, map } = await openWithMap("/");
      const before = map.cameraCalls().length;
      await app.goTo("/cafes/163");
      await settle(0);
      expect(nameShown(app.root)).toBe("Birch Coffee");
      expect(map.cameraCalls()).toHaveLength(before);
      expect(chosen(map)).toEqual([]);
    },
  );

  it("after a cafe that is: its pin is no longer the chosen one", async () => {
    const { app, map } = await openWithMap("/cafes/611");
    const before = map.cameraCalls().length;
    await app.goTo("/cafes/163");
    await settle(0);
    expect(chosen(map)).toEqual([]);
    expect(map.cameraCalls()).toHaveLength(before);
  });

  // None of the live cafes is like this; MapLibre throws on such a place.
  it.each([
    [140, -73.9],
    [40.7, -190],
    [40.7, null],
    [null, -73.9],
  ])("coordinates %j, %j", async (latitude, longitude) => {
    state.data = deepFreeze({
      ...fixture,
      cafes: [
        ...fixture.cafes,
        cafeRow({ id: 9461, name: "ODD PLACE", latitude, longitude }),
      ],
    });
    const { app, map } = await openWithMap("/");
    const before = map.cameraCalls().length;
    await app.goTo("/cafes/9461");
    await settle(0);
    expect(nameShown(app.root)).toBe("Odd Place");
    expect(chosen(map)).toEqual([]);
    expect(map.cameraCalls()).toHaveLength(before);
  });
});

describe("the sheet on a phone (criterion 10)", () => {
  // Task 462: between two cafes the height is kept, and peek becomes half; see
  // `cafe-sheet-return.test.tsx`.
  it("opens at half from a list at full, and from a cafe at peek", async () => {
    const { app } = await openWithMap("/");
    fireEvent.keyDown(grab(app.root), { key: "ArrowUp" });
    expect(listOn(app.root).dataset.position).toBe("full");
    fireEvent.click(rowOf(app.root, 20));
    await app.follow();
    expect(cafeSheetOn(app.root).dataset.position).toBe("half");
    fireEvent.keyDown(grab(app.root), { key: "ArrowDown" });
    expect(cafeSheetOn(app.root).dataset.position).toBe("peek");
    await app.goTo("/cafes/142");
    expect(cafeSheetOn(app.root).dataset.position).toBe("half");
  });

  it("goes between peek, half and full", async () => {
    const { app } = await openWithMap("/cafes/739");
    const at = () => cafeSheetOn(app.root).dataset.position;
    expect(at()).toBe("half");
    for (const [key, position] of [
      ["ArrowUp", "full"],
      ["ArrowDown", "half"],
      ["ArrowDown", "peek"],
      ["ArrowUp", "half"],
    ] as const) {
      fireEvent.keyDown(grab(app.root), { key });
      expect(at()).toBe(position);
    }
  });

  it.each([
    // Under 602px it is as high as its content, with at most 40px to spare.
    [90, 150],
    [100, 300],
    [100, 493],
    // From here up it stays at 602px.
    [100, 494],
    [100, 495],
    [130, 2000],
  ])("half, with a header of %ipx and %ipx under it", async (head, content) => {
    Object.assign(cafeHeights, { head, content });
    const { app } = await openWithMap("/cafes/2210");
    await settle(0);
    const reach = reachOf(cafeSheetOn(app.root));
    expect(reach).toBeLessThanOrEqual(602);
    // 8px are the gap under the sheet.
    const needed = Math.min(602, 8 + head + content);
    expect(reach).toBeGreaterThanOrEqual(needed);
    expect(reach).toBeLessThanOrEqual(needed + 40);
  });

  it("peek has the name and the area whole, also a name of 76 characters", async () => {
    const name =
      "Cheesecake Diva Dessert l Delicious Pastries, Freshly Made Coffee & Catering";
    expect(name).toHaveLength(76);
    state.data = deepFreeze({
      ...fixture,
      cafes: [
        ...fixture.cafes,
        cafeRow({
          id: 9462,
          name,
          borough: "Brooklyn",
          latitude: 40.7148,
          longitude: -73.9621,
        }),
      ],
    });
    const { app } = await openWithMap("/cafes/9462");
    fireEvent.keyDown(grab(app.root), { key: "ArrowDown" });
    const sheet = cafeSheetOn(app.root);
    expect(sheet.dataset.position).toBe("peek");
    const head = headOf(sheet);
    expect(seen(head)).toContain(displayName(name));
    expect(seen(head)).toContain("Williamsburg");
    // Nothing in it cuts a text off.
    const cut = [head, ...head.querySelectorAll("*")].flatMap((each) =>
      [...each.classList].filter((name) =>
        /(?:^|:)(?:truncate|line-clamp-|text-ellipsis|whitespace-nowrap|overflow-(?:x-)?(?:hidden|clip))/.test(
          name,
        ),
      ),
    );
    expect(cut).toEqual([]);
  });
});

describe("the server cannot know the width", () => {
  it.each(
    SCREENS.flatMap(([label, size]) =>
      ["/cafes/739", "/cafes/163", "/?q=devocion"].map(
        (address) => [address, label, size] as const,
      ),
    ),
  )("%s: %s takes over without a mismatch", async (address, _l, size) => {
    const page = await pageElement(address);
    const box = document.createElement("div");
    box.innerHTML = await servedHtml(address);
    document.body.append(box);
    const served = seen(box);
    setScreen(size);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();
    let root: Root;
    await act(async () => {
      root = hydrateRoot(box, page, { onRecoverableError });
    });
    expect(seen(box)).toContain(served.slice(0, 40));
    expect(onRecoverableError.mock.calls).toEqual([]);
    expect(errors.mock.calls).toEqual([]);
    act(() => root.unmount());
  });
});

it("a desktop that becomes a phone keeps the cafe and the map", async () => {
  setScreen(DESKTOP);
  const { app, map } = await openWithMap("/cafes/611");
  await changeScreen(map, PHONE);
  expect(nameShown(app.root)).toBe("Devocion");
  expect(chosen(map)).toEqual([611]);
  expect(fake.maps).toHaveLength(1);
});
