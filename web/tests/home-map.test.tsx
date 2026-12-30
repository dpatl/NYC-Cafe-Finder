// @vitest-environment jsdom
//
// Task 452: the map of the home page and what it shares with the search bar and
// the sheet. Criterion 2 (pins), the map half of 7 (no WebGL), and the spec's
// opening place, fits, pin tap, padding and seam for the cafe sheet (127).
//
// The map is the fake MapLibre (helpers/fake-maplibre.ts), which has a camera:
// these tests ask where a place lands on the screen, never which call put it
// there. What is drawn, gestures and overlap (criteria 8 and 9) need a real
// browser.
//
// Fixed here because the spec leaves it open: `HomeView` is a named export of
// `components/home/home-view.tsx`, and its selected cafe is the prop
// `selectedId` (null for now). Its other props are free.
//
// Writes: none (the page only reads).
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { cloneElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_WEBGL_MESSAGE } from "@/components/map/public-map";
import type { Dataset } from "@/lib/data/types";
import type { PublicDataset } from "@/lib/public/data";
import { displayName } from "@/lib/public/display-name";
import {
  clickFeature,
  endGlide,
  fake,
  isHighlighted,
  type FakeMap,
} from "./helpers/fake-maplibre";
import { AREA, FAR, UNMAPPED } from "./helpers/home-area";
import { resetNavigation, visits } from "./helpers/home-navigation";
import {
  asOwnerDataset,
  EXAMPLE,
  expectedMatches,
  homeElement,
  homeMap,
  homeViewOf,
  listSheet,
  OPENING,
  openHome,
  rowIds,
  rowLinks,
  searchInput,
  textOf,
  visitHome,
} from "./helpers/home-page";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { dataset, searchCafe } from "./helpers/search-cafes";
import {
  featuresOn,
  idsOn,
  installMatchMedia,
  liveMaps,
  settle,
  tapPin,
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

const fixture: Dataset = deepFreeze(loadFixture());
const DEVOCION = [608, 611];

function serve(data: PublicDataset): void {
  state.data = deepFreeze(asOwnerDataset(data));
}

const byNumber = (ids: readonly number[]) => [...ids].sort((a, b) => a - b);

// The screen -----------------------------------------------------------------

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const SCREENS = [
  ["a phone", PHONE],
  ["a desktop", DESKTOP],
] as const;

let screenSize: { width: number; height: number } = PHONE;

/** The heights of the sheet on a phone, from the bottom of the window. */
const REACH: Record<string, number> = { peek: 104, half: 478, full: 834 };

/**
 * jsdom lays nothing out. The sheet and the search bar get the boxes the design
 * gives them, in case the padding is measured; anything else is as big as the
 * window.
 */
function boxOf(element: Element): DOMRect {
  const { width, height } = screenSize;
  const wide = width >= 900;
  const sheet = element.closest<HTMLElement>('[data-slot="sheet"]');
  if (sheet !== null) {
    if (wide) return new DOMRect(20, 84, 408, height - 104);
    const reach = REACH[sheet.dataset.position ?? "half"]!;
    return new DOMRect(8, height - reach, width - 16, reach - 8);
  }
  const holdsBar =
    element.closest("form") !== null ||
    (element.querySelector("form") !== null &&
      element.querySelector('[data-slot="sheet"]') === null);
  if (holdsBar) return new DOMRect(20, 20, wide ? 408 : width - 40, 52);
  return new DOMRect(0, 0, width, height);
}

function setScreen(size: { width: number; height: number }): void {
  screenSize = size;
  installMatchMedia(size.width);
  vi.stubGlobal("innerWidth", size.width);
  vi.stubGlobal("innerHeight", size.height);
}

/** The part of the map that nothing covers. */
function uncovered(position = "half") {
  const { width, height } = screenSize;
  return width >= 900
    ? { left: 428, top: 0, right: width, bottom: height }
    : { left: 0, top: 72, right: width, bottom: height - REACH[position]! };
}

type Point = readonly [longitude: number, latitude: number];

/** Whether a place is drawn where nothing covers it. */
function isUncovered(map: FakeMap, point: Point, position?: string): boolean {
  const { x, y } = map.project([...point]);
  const { left, top, right, bottom } = uncovered(position);
  return x > left && x < right && y > top && y < bottom;
}

function expectAtOpening(map: FakeMap): void {
  expect(map.getZoom()).toBeCloseTo(OPENING.zoom, 6);
  const { x, y } = map.project([...OPENING.center]);
  const { left, top, right, bottom } = uncovered();
  const where = `the opening place is at ${x}, ${y}`;
  // In the middle of what is uncovered; the bar's exact share is left open.
  expect(Math.abs(x - (left + right) / 2), where).toBeLessThan(40);
  expect(Math.abs(y - (top + bottom) / 2), where).toBeLessThan(60);
}

const pointOf = (id: number): Point => {
  const cafe = fixture.cafes.find((each) => each.id === id)!;
  return [cafe.longitude!, cafe.latitude!];
};

const grab = (root: HTMLElement) =>
  listSheet(root).querySelector<HTMLElement>('[data-slot="sheet-grab"]')!;

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  state.data = fixture;
  fake.reset();
  resetNavigation();
  const proto = HTMLElement.prototype;
  for (const side of ["width", "height"] as const) {
    const name = side === "width" ? "Width" : "Height";
    for (const kind of ["client", "offset"] as const) {
      vi.spyOn(proto, `${kind}${name}`, "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return boxOf(this)[side];
      });
    }
  }
  vi.spyOn(proto, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return boxOf(this);
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  setScreen(PHONE);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("criterion 2: every mapped cafe that matches is a pin", () => {
  it.each(SCREENS)("%s, no search: all 42 of the fixture", async (_l, size) => {
    setScreen(size);
    const root = await openHome();
    const ids = idsOn(await homeMap());
    expect(ids).toHaveLength(42);
    expect(ids).toEqual(
      byNumber(
        fixture.cafes
          .filter((cafe) => cafe.match_exclude === null && cafe.latitude)
          .map(({ id }) => id),
      ),
    );
    // More pins than rows: the list is the opening area only.
    expect(rowIds(root).length).toBeLessThan(42);
  });

  it("devocion: the two, on the map and in the list", async () => {
    const root = await openHome("devocion");
    expect(idsOn(await homeMap())).toEqual(DEVOCION);
    expect(byNumber(rowIds(root))).toEqual(DEVOCION);
  });

  it.each(["wifi", "Brooklyn", "Williamsburg or SoHo", EXAMPLE, "zzyzx"])(
    "%s: the mapped ones of its matches",
    async (q) => {
      await openHome(q);
      const mapped = expectedMatches(fixture, q).filter((id) => id !== 163);
      expect(idsOn(await homeMap())).toEqual(byNumber(mapped));
    },
  );

  it("more than 200, and four at one point", async () => {
    const cafes = Array.from({ length: 1000 }, (_, i) =>
      searchCafe({
        id: i + 1,
        name: `CAFE ${i + 1}`,
        latitude: 40.6 + Math.floor(i / 4) / 1000,
        longitude: -73.9,
      }),
    );
    serve(dataset(cafes));
    await openHome();
    expect(new Set(idsOn(await homeMap())).size).toBe(1000);
  });

  it("each pin is at its cafe, under the name the list shows", async () => {
    await openHome();
    for (const { geometry, properties } of featuresOn(await homeMap())) {
      const cafe = fixture.cafes.find(({ id }) => id === properties.id)!;
      const [lng, lat] = geometry.coordinates;
      // About a metre.
      expect(Math.abs(lng - cafe.longitude!)).toBeLessThan(2e-5);
      expect(Math.abs(lat - cafe.latitude!)).toBeLessThan(2e-5);
      expect(properties.name).toBe(displayName(cafe.name));
      expect(properties.workFriendly).toBe(cafe.work_friendly === true);
    }
  });

  it("a cafe without usable coordinates has no pin and breaks nothing", async () => {
    const good = AREA[0]!;
    serve(
      dataset([
        good,
        ...UNMAPPED,
        searchCafe({ id: 9101, latitude: 40.7, longitude: null }),
        searchCafe({ id: 9102, latitude: null, longitude: -73.9 }),
        searchCafe({ id: 9103, latitude: 140, longitude: -73.9 }),
      ]),
    );
    await openHome();
    expect(idsOn(await homeMap())).toEqual([good.id]);
  });
});

describe("where the map stands", () => {
  it.each(SCREENS)(
    "%s: opens at the named place, clear of the bar and sheet",
    async (_label, size) => {
      setScreen(size);
      await openHome();
      const map = await homeMap();
      await endGlide(map);
      expectAtOpening(map);
    },
  );

  // Nothing here names a place or a cafe that there is.
  it.each(["wifi", "quiet outlets", "zzyzx", "near me", "no wifi", "cafe"])(
    "%s stays at the opening area",
    async (q) => {
      await openHome(q);
      const map = await homeMap();
      await endGlide(map);
      expectAtOpening(map);
    },
  );

  it.each(
    SCREENS.flatMap(([label, size]) =>
      ["devocion", "Williamsburg", "wifi in Williamsburg", "Staten Island"].map(
        (q) => [q, label, size] as const,
      ),
    ),
  )("%s on %s: every match is in the uncovered part", async (q, _l, size) => {
    setScreen(size);
    await openHome(q);
    const map = await homeMap();
    await endGlide(map);
    const ids = idsOn(map);
    expect(ids.length).toBeGreaterThan(1);
    const hidden = ids.filter((id) => !isUncovered(map, pointOf(id)));
    expect(hidden).toEqual([]);
    expect(map.getZoom()).toBeLessThanOrEqual(15);
    // A fit, not all of the city.
    expect(map.getZoom()).toBeGreaterThan(9);
  });

  it("one match: near enough to see its street, at zoom 15 at most", async () => {
    await openHome("bright side");
    const map = await homeMap();
    await endGlide(map);
    expect(idsOn(map)).toEqual([287]);
    expect(isUncovered(map, pointOf(287))).toBe(true);
    expect(map.getZoom()).toBeGreaterThanOrEqual(12);
    expect(map.getZoom()).toBeLessThanOrEqual(15);
  });

  it("matches that are not on the map, or none at all: a map still", async () => {
    for (const [q, cafes] of [
      ["birch coffee", [...AREA, ...UNMAPPED]],
      ["Astoria", AREA],
      ["", []],
    ] as const) {
      serve(dataset([...cafes]));
      await openHome(q);
      const map = await homeMap();
      await endGlide(map);
      const { lng, lat } = map.getCenter();
      expect(idsOn(map), q).toEqual([]);
      expect(Math.abs(lng + 73.98), q).toBeLessThan(0.5);
      expect(Math.abs(lat - 40.7), q).toBeLessThan(0.5);
    }
  });

  it("does not ask for the location", async () => {
    const geolocation = {
      getCurrentPosition: vi.fn(),
      watchPosition: vi.fn(),
    };
    vi.stubGlobal("navigator", {
      ...window.navigator,
      userAgent: window.navigator.userAgent,
      geolocation,
    });
    for (const q of ["", "near me"]) {
      await openHome(q);
      await homeMap();
    }
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(geolocation.watchPosition).not.toHaveBeenCalled();
  });
});

describe("a pin tap", () => {
  it.each(SCREENS)("%s: goes to the cafe's page", async (_label, size) => {
    setScreen(size);
    await openHome("devocion");
    const map = await homeMap();
    await tapPin(map, 611);
    expect(visits.map(({ href, history }) => [href, history])).toEqual([
      ["/cafes/611", "push"],
    ]);
  });
});

describe("the sheet and the map", () => {
  const CLUSTER = {
    type: "Feature",
    geometry: { type: "Point", coordinates: [...pointOf(20)] },
    properties: { cluster: true, cluster_id: 5, point_count: 3 },
  };

  it("a cluster opens where the sheet leaves room, at half and at peek", async () => {
    const root = await openHome();
    const map = await homeMap();
    await endGlide(map);
    const heightAfterTap = async (position: string) => {
      expect(listSheet(root).dataset.position).toBe(position);
      await clickFeature(CLUSTER, map);
      await endGlide(map);
      expect(isUncovered(map, pointOf(20), position), position).toBe(true);
      return map.project([...pointOf(20)]).y;
    };
    const half = await heightAfterTap("half");
    fireEvent.keyDown(grab(root), { key: "ArrowDown" });
    const peek = await heightAfterTap("peek");
    expect(peek - half).toBeGreaterThan(100);
  });

  it("on a desktop it opens beside the panel", async () => {
    setScreen(DESKTOP);
    await openHome();
    const map = await homeMap();
    await clickFeature(CLUSTER, map);
    await endGlide(map);
    const { x } = map.project([...pointOf(20)]);
    expect(Math.abs(x - (428 + 1440) / 2)).toBeLessThan(40);
  });

  it("neither the sheet nor a new render takes a moved map back", async () => {
    const { root, goTo } = await visitHome();
    const map = await homeMap();
    await endGlide(map);
    act(() => void map.jumpTo({ center: [-73.95, 40.65], zoom: 13 }));
    for (const change of [
      () => fireEvent.keyDown(grab(root), { key: "ArrowUp" }),
      () => fireEvent.keyDown(grab(root), { key: "ArrowDown" }),
      // The same address again, as `router.refresh()` gives it.
      () => goTo({}),
    ]) {
      await change();
      await endGlide(map);
      expect(liveMaps()[0]).toBe(map);
      expect(map.getCenter().lng).toBeCloseTo(-73.95, 6);
      expect(map.getCenter().lat).toBeCloseTo(40.65, 6);
      expect(map.getZoom()).toBe(13);
    }
  });
});

describe("a new search without a page load", () => {
  it("the box, the rows, the pins and the view all follow", async () => {
    const { root, goTo } = await visitHome();
    const opening = rowIds(root);
    await homeMap();

    await goTo("devocion");
    let map = await homeMap();
    await endGlide(map);
    expect(searchInput(root).value).toBe("devocion");
    expect(byNumber(rowIds(root))).toEqual(DEVOCION);
    expect(idsOn(map)).toEqual(DEVOCION);
    for (const id of DEVOCION) {
      expect(isUncovered(map, pointOf(id)), `${id}`).toBe(true);
    }

    // The way back to all cafes: its list is that of the opening area again.
    await goTo({});
    map = await homeMap();
    await endGlide(map);
    expect(searchInput(root).value).toBe("");
    expect(rowIds(root)).toEqual(opening);
    expect(idsOn(map)).toHaveLength(42);
    expectAtOpening(map);
  });
});

describe("criterion 7: the list works without the map", () => {
  it("no WebGL: its message once, and the rows and the form", async () => {
    fake.constructorError = new Error("Failed to initialize WebGL");
    const root = await openHome("devocion");
    await waitFor(() => expect(textOf(root)).toContain(NO_WEBGL_MESSAGE), {
      timeout: 5000,
    });
    expect(textOf(root).split(NO_WEBGL_MESSAGE)).toHaveLength(2);
    expect(byNumber(rowIds(root))).toEqual(DEVOCION);
    expect(searchInput(root).form).not.toBeNull();
    expect(within(root).queryByRole("alert")).toBeNull();
    fireEvent.click(rowLinks(root)[0]!);
    expect(visits.map(({ href }) => href)).toEqual(["/cafes/611"]);
  });

  it("the map's style never comes: the rows are there all the same", async () => {
    const root = await openHome();
    const before = rowIds(root);
    expect(before.length).toBeGreaterThanOrEqual(3);
    await waitFor(() => expect(liveMaps()).toHaveLength(1), { timeout: 5000 });
    await settle();
    expect(rowIds(root)).toEqual(before);
  });
});

describe("the seam for the cafe sheet (127)", () => {
  it("the page selects no cafe", async () => {
    const view = await homeViewOf(await homeElement({}));
    expect(view.props.selectedId).toBeNull();
    const root = await openHome();
    const map = await homeMap();
    expect(root.querySelector("[aria-current]")).toBeNull();
    expect(DEVOCION.filter((id) => isHighlighted(id, map))).toEqual([]);
  });

  it("selectedId marks the cafe's row and its pin, and no other", async () => {
    const view = await homeViewOf(await homeElement({ q: "devocion" }));
    const { container } = render(cloneElement(view, { selectedId: 608 }));
    const map = await homeMap();
    const marked = rowLinks(container).filter(
      (link) => link.getAttribute("aria-current") === "true",
    );
    expect(marked.map((link) => link.getAttribute("href"))).toEqual([
      "/cafes/608",
    ]);
    expect(isHighlighted(608, map)).toBe(true);
    expect(isHighlighted(611, map)).toBe(false);
  });
});

describe("the server cannot know the width", () => {
  it.each(SCREENS)("%s takes over without a mismatch", async (_l, size) => {
    const page = await homeElement({});
    vi.stubGlobal("window", undefined);
    let html: string;
    try {
      html = renderToString(page);
    } finally {
      vi.unstubAllGlobals();
    }
    setScreen(size);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();
    const box = document.createElement("div");
    box.innerHTML = html;
    document.body.append(box);
    const served = rowIds(box);
    expect(served.length).toBeGreaterThanOrEqual(3);
    let root: Root;
    await act(async () => {
      root = hydrateRoot(box, page, { onRecoverableError });
    });
    await homeMap();
    expect(rowIds(box)).toEqual(served);
    expect(onRecoverableError.mock.calls).toEqual([]);
    expect(errors.mock.calls).toEqual([]);
    act(() => root.unmount());
  });
});

it("far cafes are pins but not rows of the opening area", async () => {
  serve(dataset([...AREA, ...FAR]));
  const root = await openHome();
  const pins = idsOn(await homeMap());
  for (const { id } of FAR) {
    expect(pins).toContain(id);
    expect(rowIds(root)).not.toContain(id);
  }
});
