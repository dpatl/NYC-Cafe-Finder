// @vitest-environment jsdom
//
// Task 309: the small one-cafe map for the public cafe page. Criteria 1 to 5;
// criterion 6 is in `cafe-mini-map-height.test.tsx`,
// what the server sends (and so what a visitor without scripts gets) and the
// source rules are in `cafe-mini-map-server.test.tsx`, a map file that fails
// to load in `cafe-mini-map-load-failure.test.tsx`.
//
// Surface assumed (spec): `web/src/components/cafe/cafe-mini-map.tsx` exports
// `CafeMiniMap` with props `{ name, latitude, longitude }`. The prop it gives
// `PublicMap` is only "for example `focus`" in the spec, so no test names it:
// everything is asserted through `CafeMiniMap`, the fake MapLibre and the DOM.
//
// Real data: `helpers/cafe-map-sample.ts` (live `cafes`) and every cafe of
// `fixtures/dataset.json` that `publicCafePage` gives a location.
// Writes: none. "Same load twice" becomes: a re-render makes no second map.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicMap } from "@/components/map/public-map";
import { publicCafePage } from "@/lib/public/cafe-page";
import { toPublicDataset } from "@/lib/public/data";
import {
  expectPageIntact,
  heightClasses,
  liveMaps,
  loadMiniMap,
  onPage,
  readyMap,
  settle,
  type MiniMapProps,
} from "./helpers/cafe-mini-map";
import {
  EDGE_CAFES,
  ORDINARY_CAFES,
  type SampleCafe,
} from "./helpers/cafe-map-sample";
import {
  arriveStyle,
  clickFeature,
  fake,
  isClusterLayer,
  loadMap,
  theMap,
  type FakeMap,
} from "./helpers/fake-maplibre";
import { loadFixture } from "./helpers/rows";
import { changeTheme, installMatchMedia } from "./helpers/search-map";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/dynamic", async () =>
  (await import("./helpers/cafe-mini-map")).appRouterDynamic(),
);

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/cafes/1",
  useSearchParams: () => new URLSearchParams(""),
}));

const NO_WEBGL = "The map needs WebGL, which this browser does not have.";

const CAFE: MiniMapProps = {
  name: "Café Ñandú",
  latitude: 40.7484,
  longitude: -73.9857,
};

const propsOf = ([name, latitude, longitude]: SampleCafe): MiniMapProps => ({
  name,
  latitude,
  longitude,
});

beforeEach(() => {
  fake.reset();
  for (const method of Object.values(router)) method.mockReset();
});

afterEach(() => {
  cleanup();
  fake.MapCtor.mockReset();
  vi.restoreAllMocks();
});

interface Feature {
  geometry: { type: string; coordinates: number[] };
  properties: Record<string, unknown>;
}

/** Every feature of every source the component added. */
function features(map: FakeMap): Feature[] {
  return [...map.sources.values()].flatMap(
    (source) => (source.data as { features: Feature[] }).features,
  );
}

/** Layers drawing single cafes whose current filter picks this feature's id. */
function layersSelecting(map: FakeMap, id: unknown): string[] {
  const wanted = `["==",["get","id"],${JSON.stringify(id)}]`;
  return map.layers
    .filter((layer) => !isClusterLayer(layer))
    .filter((layer) =>
      JSON.stringify(map.getFilter(layer.id) ?? null).includes(wanted),
    )
    .map((layer) => layer.id);
}

/** Elements exposed under `name`, in a role that may carry one. */
function namedBoxes(name: string): HTMLElement[] {
  // Not `img`: it would hide the attribution links inside the map.
  return ["region", "group", "figure", "application"].flatMap((role) =>
    screen.queryAllByRole(role, {
      name: (accessibleName) => accessibleName === name,
    }),
  );
}

async function show(props: MiniMapProps = CAFE) {
  const MiniMap = await loadMiniMap();
  const view = render(onPage(MiniMap, props));
  const map = await readyMap();
  return { ...view, MiniMap, map };
}

function expectShows(map: FakeMap, props: MiniMapProps): void {
  const point = [props.longitude, props.latitude];
  expect(map.options.center, props.name).toEqual(point);
  const found = features(map);
  expect(found, props.name).toHaveLength(1);
  expect(found[0]!.geometry, props.name).toEqual({
    type: "Point",
    coordinates: point,
  });
  expect(
    layersSelecting(map, found[0]!.properties.id),
    `${props.name}: the selected layer's filter`,
  ).toHaveLength(1);
}

describe("criterion 1: one map, centred on the one selected cafe", () => {
  it("creates one map with center [longitude, latitude]", async () => {
    const { map } = await show();
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    expect(map.options.center).toEqual([-73.9857, 40.7484]);
  });

  it("starts at street level, zoom 14 to 17", async () => {
    const { map } = await show();
    expect(map.options.zoom).toBeGreaterThanOrEqual(14);
    expect(map.options.zoom).toBeLessThanOrEqual(17);
  });

  it("passes no bounds, which MapLibre would use instead of the center", async () => {
    const { map } = await show();
    expect(map.options.bounds).toBeUndefined();
    expect(map.cameraCalls()).toEqual([]);
  });

  it("sets cooperativeGestures to true", async () => {
    const { map } = await show();
    expect(map.options.cooperativeGestures).toBe(true);
  });

  it("uses the same OpenFreeMap style as /map, with no key", async () => {
    const { map } = await show();
    expect(map.options.style).toBe(
      "https://tiles.openfreemap.org/styles/liberty",
    );
  });

  it("the source holds exactly one feature, at the cafe, and it is selected", async () => {
    const { map } = await show();
    expect(map.sources.size).toBe(1);
    expectShows(map, CAFE);
    // -1 is the filter's "nothing is selected" value.
    expect(features(map)[0]!.properties.id).not.toBe(-1);
  });

  it("a re-render with the same cafe makes no second map or source", async () => {
    const { map, MiniMap, rerender } = await show();
    rerender(onPage(MiniMap, { ...CAFE }));
    await settle();
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    expect(map.calls.filter((c) => c.method === "addSource")).toHaveLength(1);
    expectShows(map, CAFE);
  });

  it("another cafe in the same place shows that cafe, not the first one", async () => {
    const { MiniMap, rerender } = await show();
    const next = propsOf(EDGE_CAFES[0]!);
    rerender(onPage(MiniMap, next));
    await settle();
    // Either a new map or the old one moved: both are fine.
    expect(liveMaps()).toHaveLength(1);
    const map = liveMaps()[0]!;
    if (map.sources.size === 0) await loadMap(map);
    const point = [next.longitude, next.latitude];
    expect(features(map).map((f) => f.geometry.coordinates)).toEqual([point]);
    expect(layersSelecting(map, features(map)[0]!.properties.id)).toHaveLength(
      1,
    );
    const moved = map.cameraCalls().at(-1)?.args[0] as
      { center?: unknown } | undefined;
    expect(moved?.center ?? map.options.center).toEqual(point);
    expect(namedBoxes(`Map showing ${next.name}`)).toHaveLength(1);
    expect(namedBoxes(`Map showing ${CAFE.name}`)).toHaveLength(0);
  });

  it("under StrictMode one map is left, and none after unmounting", async () => {
    const MiniMap = await loadMiniMap();
    const view = render(<StrictMode>{onPage(MiniMap, CAFE)}</StrictMode>);
    expectShows(await readyMap(), CAFE);
    view.unmount();
    expect(liveMaps()).toHaveLength(0);
  });
});

describe("task 411: the small map follows the device's theme", () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  it("starts dark, and goes light with its cafe, place and gestures", async () => {
    installMatchMedia(390, "dark");
    const { map } = await show();
    expect(map.options.style).toBe("https://tiles.openfreemap.org/styles/dark");
    expect(map.options.cooperativeGestures).toBe(true);
    expectShows(map, CAFE);
    await changeTheme("light");
    await arriveStyle(map);
    expect(map.shownStyle).toBe("https://tiles.openfreemap.org/styles/liberty");
    expectShows(map, CAFE);
    expect(map.cameraCalls()).toEqual([]);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });
});

describe("criterion 1, real data: every cafe is shown where it is", () => {
  it.each(EDGE_CAFES)("%s (%d, %d)", async (...cafe) => {
    const { map } = await show(propsOf(cafe));
    expectShows(map, propsOf(cafe));
  });

  it("sweep: ordinary live cafes, and every fixture cafe with a location", async () => {
    const data = toPublicDataset(loadFixture());
    const fromFixture = data.cafes.flatMap((cafe): MiniMapProps[] => {
      const page = publicCafePage(data, cafe.id);
      return page?.location ? [{ name: page.name, ...page.location }] : [];
    });
    expect(fromFixture.length).toBeGreaterThan(30);
    for (const props of [...ORDINARY_CAFES.map(propsOf), ...fromFixture]) {
      const { map, unmount } = await show(props);
      expectShows(map, props);
      expect(namedBoxes(`Map showing ${props.name}`), props.name).toHaveLength(
        1,
      );
      unmount();
      expect(map.removed, props.name).toBe(true);
      fake.reset();
    }
  });
});

describe("criterion 2: a click on the point goes nowhere", () => {
  it("calls no router method and leaves the address alone", async () => {
    const { map } = await show();
    const before = window.location.href;
    await clickFeature(
      features(map)[0] as unknown as Record<string, unknown>,
      map,
    );
    for (const [name, method] of Object.entries(router)) {
      expect(method, name).not.toHaveBeenCalled();
    }
    expect(window.location.href).toBe(before);
  });

  it("a click on the empty map goes nowhere either", async () => {
    const { map } = await show();
    await clickFeature(null, map);
    for (const [name, method] of Object.entries(router)) {
      expect(method, name).not.toHaveBeenCalled();
    }
  });

  it("has no link into the app (/map is the owner's page)", async () => {
    const { container } = await show();
    const internal = [...container.querySelectorAll("a[href]")]
      .map((a) => a.getAttribute("href") ?? "")
      .filter((href) => !href.startsWith("https://"));
    expect(internal).toEqual([]);
  });
});

describe("criterion 3: what the visitor reads", () => {
  it("has no count line", async () => {
    const { container } = await show();
    expect(container.textContent).not.toMatch(/on the map/i);
    expect(container.textContent).not.toMatch(/no cafes to show/i);
  });

  it('the box around the map is exposed as "Map showing <name>"', async () => {
    const { map } = await show();
    const boxes = namedBoxes("Map showing Café Ñandú");
    expect(boxes).toHaveLength(1);
    expect(boxes[0]!.contains(map.container)).toBe(true);
  });

  it.each([
    "E&A’S BAKE N BREW",
    `Joe "The Bean" <b>O'Neil</b>`,
    "咖啡 ☕ Cafe\u0301",
    "x".repeat(300),
  ])("keeps the name as text: %s", async (name) => {
    const { container } = await show({ ...CAFE, name });
    expect(namedBoxes(`Map showing ${name}`)).toHaveLength(1);
    expect(container.querySelector("b")).toBeNull();
  });

  it("the attribution given to MapLibre names OpenFreeMap and OpenStreetMap", async () => {
    const { map } = await show();
    const given = JSON.stringify([
      map.options.attributionControl ?? null,
      fake.AttributionControlCtor.mock.calls,
    ]);
    expect(given).toContain("OpenFreeMap");
    expect(given).toContain("OpenStreetMap");
  });

  it("does not ask for the visitor's location or fetch anything itself", async () => {
    const ask = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    vi.stubGlobal("navigator", {
      ...window.navigator,
      userAgent: window.navigator.userAgent,
      geolocation: { getCurrentPosition: ask, watchPosition: ask },
    });
    try {
      await show();
      expect(ask).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("criterion 4: failures stay inside the map box", () => {
  it("shows the no-WebGL message when the constructor throws", async () => {
    fake.constructorError = new Error("Failed to initialize WebGL");
    const MiniMap = await loadMiniMap();
    const { container, unmount, rerender } = render(onPage(MiniMap, CAFE));
    expect(await screen.findByText(NO_WEBGL)).toBeTruthy();
    expectPageIntact();
    expect(container.textContent).not.toMatch(/on the map/i);
    rerender(onPage(MiniMap, propsOf(EDGE_CAFES[0]!)));
    expect(screen.getByText(NO_WEBGL)).toBeTruthy();
    expect(() => unmount()).not.toThrow();
  });

  it("removes the map on unmount", async () => {
    const { map, unmount } = await show();
    expect(map.removed).toBe(false);
    unmount();
    expect(map.removed).toBe(true);
  });

  it("removes the map when unmounted before it has loaded", async () => {
    const MiniMap = await loadMiniMap();
    const { unmount } = render(onPage(MiniMap, CAFE));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    unmount();
    expect(liveMaps()).toHaveLength(0);
  });

  it("a style or tiles that never load leave the named box and the page", async () => {
    const MiniMap = await loadMiniMap();
    const { unmount } = render(onPage(MiniMap, CAFE));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    // No `load` event ever comes; MapLibre reports the failed requests.
    theMap().fire("error", { error: new Error("Failed to fetch") });
    await settle();
    expectPageIntact();
    expect(namedBoxes(`Map showing ${CAFE.name}`)).toHaveLength(1);
    unmount();
    expect(liveMaps()).toHaveLength(0);
  });

  // `publicCafePage` only gives finite numbers, but it does not check their
  // range, and MapLibre throws on these (seen with maplibre-gl 6.22.0).
  it.each<[string, number, number]>([
    ["NaN latitude", NaN, -73.98],
    ["NaN longitude", 40.74, NaN],
    ["infinite latitude", Infinity, -73.98],
    ["latitude just over 90", 90.0001, -73.98],
    ["latitude just under -90", -90.0001, -73.98],
    ["latitude and longitude swapped, out of range", -173.98, 40.74],
    ["missing latitude", undefined as unknown as number, -73.98],
  ])("%s does not break the page", async (_case, latitude, longitude) => {
    // A good cafe first, so the bad one is not judged by its placeholder.
    (await show()).unmount();
    fake.reset();
    fake.MapCtor.mockImplementation((options) => {
      const [lng, lat] = options.center as [number, number];
      if (Number.isNaN(Number(lng)) || !(Math.abs(Number(lat)) <= 90)) {
        throw new Error("Invalid LngLat");
      }
    });
    const MiniMap = await loadMiniMap();
    const { unmount } = render(
      onPage(MiniMap, { name: "Nowhere", latitude, longitude }),
    );
    await settle();
    expectPageIntact();
    expect(document.body.textContent).not.toMatch(/loading/i);
    expect(liveMaps()).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
    expect(() => unmount()).not.toThrow();
  });
});

describe("criterion 5: PublicMap without the new prop is as before", () => {
  it("has the same map options, height, count line and no name", async () => {
    const { container } = render(
      <PublicMap
        geojson={{
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-73.9857, 40.7484] },
              properties: { id: 417, name: "Cafe 417", workFriendly: true },
            },
          ],
        }}
        selectedId={417}
        onSelectHref={(id) => `/map?cafe=${id}`}
      />,
    );
    const map = await readyMap();
    expect(map.options).toEqual({
      container: map.container,
      style: "https://tiles.openfreemap.org/styles/liberty",
      bounds: [
        [-74.26, 40.49],
        [-73.7, 40.92],
      ],
      attributionControl: {
        compact: false,
        customAttribution: expect.stringContaining("OpenStreetMap") as string,
      },
    });
    expect(screen.getByText("1 cafe on the map")).toBeTruthy();
    expect(heightClasses(container.innerHTML)).toEqual(["min-h-80"]);
    expect(container.querySelector("[aria-label]")).toBeNull();
    await clickFeature(
      features(map)[0] as unknown as Record<string, unknown>,
      map,
    );
    expect(router.push).toHaveBeenCalledWith("/map?cafe=417", {
      scroll: false,
    });
  });
});
