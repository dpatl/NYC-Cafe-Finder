// @vitest-environment jsdom
//
// Task 411, criteria 1 to 7: the map follows the device's theme. Light shows
// OpenFreeMap's `liberty` style and dark its `dark` style; a change while the
// map is open puts the other style on the same map, with our cafes, colours,
// selection and clicks. Criterion 8 is in `map-credit-contrast.test.tsx`, the
// source rules in `public-map-package.test.ts`, the cafe page's small map in
// `cafe-mini-map.test.tsx`.
//
// The fake follows how maplibre-gl 6.22.0 changes a style (see its header), so
// each race runs twice: the old style stays until the new one is there, or
// MapLibre drops it first. No test names a layer id, how the theme is watched
// or which `setStyle` options are used. No network: the tile host is only a
// string here.
//
// Task 456: the chosen cafe has a source of its own. jsdom has no canvas, so
// the pins here are the plain circles; the images are in `cafe-pins.test.tsx`.
//
// Real data: every mapped cafe of `fixtures/dataset.json`. Writes: none.
import { cleanup, render, waitFor } from "@testing-library/react";
import { StrictMode, type ComponentProps } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PublicMap, type PublicMapGeoJson } from "@/components/map/public-map";
import { mapPoints, toGeoJson } from "@/lib/map/map";
import { toPublicDataset } from "@/lib/public/data";
import { resolveVars, rootVariables, type Theme } from "./helpers/design-css";
import {
  arriveStyle,
  CLUSTER_EXPANSION_ZOOM,
  clickFeature,
  clusteredSources,
  fake,
  isClusterLayer,
  loadMap,
  theClusteredSource,
  theMap,
  type LayerSpec,
} from "./helpers/fake-maplibre";
import {
  hover,
  leave,
  looksOf,
  pinFeatures,
  pinLayers,
  selectedLayers,
  selectedPins,
} from "./helpers/map-pins";
import { readWeb } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";
import {
  changeTheme,
  installMatchMedia,
  resizeTo,
  themeListeners,
} from "./helpers/search-map";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

const STYLE: Record<Theme, string> = {
  light: "https://tiles.openfreemap.org/styles/liberty",
  dark: "https://tiles.openfreemap.org/styles/dark",
};
const other = (theme: Theme): Theme => (theme === "light" ? "dark" : "light");

// Data -----------------------------------------------------------------------

type Point = [lng: number, lat: number];
const MIDTOWN: Point = [-73.9857, 40.7484];
const CROWN_HEIGHTS: Point = [-73.9442, 40.6782];
const HARLEM: Point = [-73.9465, 40.8116];

function geo(...cafes: [id: number, at: Point][]): PublicMapGeoJson {
  return deepFreeze({
    type: "FeatureCollection",
    features: cafes.map(([id, coordinates]) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates },
      properties: { id, name: `Cafe ${id}`, workFriendly: false },
    })),
  });
}

const TWO = geo([417, MIDTOWN], [2903, CROWN_HEIGHTS]);
const NEXT = geo([2903, CROWN_HEIGHTS], [88, HARLEM], [417, MIDTOWN]);

const CLUSTER = {
  type: "Feature",
  id: 9,
  geometry: { type: "Point", coordinates: MIDTOWN },
  properties: { cluster: true, cluster_id: 9, point_count: 5 },
};

// The device's theme ---------------------------------------------------------

const tokens = document.createElement("style");
const css = readWeb("src", "app", "globals.css");
const COLOURS = [
  "--background",
  "--foreground",
  "--card",
  "--primary",
  "--primary-foreground",
  "--accent",
] as const;

function tokenOf(name: (typeof COLOURS)[number], theme: Theme): string {
  return resolveVars(`var(${name})`, rootVariables(css, theme));
}

/** jsdom does not read `prefers-color-scheme`, so its result is written out. */
function drawTokens(theme: Theme): void {
  const list = COLOURS.map((name) => `${name}: ${tokenOf(name, theme)};`);
  tokens.textContent = `:root { ${list.join(" ")} }`;
}

function startIn(theme: Theme): void {
  drawTokens(theme);
  installMatchMedia(1440, theme);
}

/** The page's colours are the new ones by the time a listener hears of it. */
async function turn(theme: Theme): Promise<void> {
  drawTokens(theme);
  await changeTheme(theme);
}

/** Every value given to `setStyle`, in order. */
const asked = (): unknown[] =>
  theMap()
    .calls.filter(({ method }) => method === "setStyle")
    .map(({ args }) => args[0]);

/** The device changes theme, and the map asks for that theme's style. */
async function turnAndAsk(theme: Theme): Promise<void> {
  const before = asked().length;
  await turn(theme);
  expect(
    asked().slice(before),
    `setStyle after the change to ${theme}`,
  ).toEqual([STYLE[theme]]);
}

// The map --------------------------------------------------------------------

type Props = ComponentProps<typeof PublicMap>;
const hrefFor = (id: number): string => `/map?cafe=${id}`;

const element = (props: Partial<Props> = {}) => (
  <PublicMap geojson={TWO} selectedId={417} onSelectHref={hrefFor} {...props} />
);

async function show(props: Partial<Props> = {}) {
  const view = render(element(props));
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  await loadMap();
  return view;
}

interface CafeLayers {
  clusters: LayerSpec;
  numbers: LayerSpec;
  /** Null when there is no cafe to see it by. */
  points: LayerSpec | null;
  selected: LayerSpec | null;
}

/** The layers that can be seen, told apart by what they draw. */
function cafeLayers(): CafeLayers {
  const { layers } = theMap();
  const one = (what: string, found: LayerSpec[]) => {
    expect(found, what).toHaveLength(1);
    return found[0]!;
  };
  /** The one layer that shows it: others may only widen its tap area. */
  const seen = (what: string, among: LayerSpec[], shown: string[]) =>
    one(
      what,
      among.filter(({ id }) => shown.includes(id)),
    );
  const clusters = layers.filter((layer) => isClusterLayer(layer));
  const [cafe] = pinFeatures();
  const [chosen] = selectedPins();
  const idsOf = (looks: { layer: string }[]) => looks.map((l) => l.layer);
  return {
    clusters: one(
      "clusters",
      clusters.filter(({ type }) => type === "circle"),
    ),
    numbers: one(
      "numbers",
      clusters.filter(({ type }) => type === "symbol"),
    ),
    points:
      cafe === undefined
        ? null
        : seen("cafes", pinLayers(), idsOf(looksOf(cafe))),
    selected:
      chosen === undefined
        ? null
        : seen("selected", selectedLayers(), idsOf(chosen.looks)),
  };
}

const paintOf = (layer: LayerSpec, prop: string): unknown =>
  theMap().paint.get(layer.id)?.[prop];

function expectColours(theme: Theme): void {
  const { clusters, numbers, points, selected } = cafeLayers();
  const discOf = (layer: LayerSpec | null) =>
    layer && {
      fill: paintOf(layer, "circle-color"),
      ring: paintOf(layer, "circle-stroke-color"),
    };
  expect({
    point: discOf(points),
    selected: discOf(selected),
    clusterFill: paintOf(clusters, "circle-color"),
    clusterText: paintOf(numbers, "text-color"),
  }).toEqual({
    point: points && {
      fill: tokenOf("--card", theme),
      ring: tokenOf("--primary", theme),
    },
    selected: selected && {
      fill: tokenOf("--primary", theme),
      ring: tokenOf("--card", theme),
    },
    clusterFill: tokenOf("--primary", theme),
    clusterText: tokenOf("--primary-foreground", theme),
  });
}

/** The whole state of a settled map: style, cafes, layers, selection. */
function expectShown(
  theme: Theme,
  geojson: PublicMapGeoJson = TWO,
  selectedId: number | null = 417,
): void {
  const map = theMap();
  expect(fake.MapCtor, "maps made").toHaveBeenCalledTimes(1);
  expect(map.shownStyle).toBe(STYLE[theme]);
  expect(map.requested, "a style still on its way").toBeNull();
  expect(theClusteredSource(map).data).toEqual(geojson);
  expectColours(theme);
  for (const layer of map.layers) {
    expect(map.sources.has(String(layer.source)), layer.id).toBe(true);
  }
  expect(cafeLayers().points === null, "cafes that can be seen").toBe(
    geojson.features.length === 0,
  );
  const chosen = geojson.features.filter(
    ({ properties }) => properties.id === selectedId,
  );
  expect(selectedPins().map(({ id, at }) => ({ id, at }))).toEqual(
    chosen.map(({ geometry, properties }) => ({
      id: properties.id,
      at: geometry.coordinates,
    })),
  );
  expect(map.styleErrors).toEqual([]);
}

/** Anything that moves the camera or limits where it can go. */
const cameraMoves = (): string[] =>
  theMap()
    .calls.map(({ method }) => method)
    .filter((method) =>
      /^(?:ease|fly|jump|zoom|pan|rotate|pitch|snap|fit|reset(?:North|Camera)|set(?:Center|Zoom|Bearing|Pitch|Roll|Padding|MaxBounds|MinZoom|MaxZoom))/.test(
        method,
      ),
    );

const cafeFeature = (geojson: PublicMapGeoJson, id: number) => ({
  ...geojson.features.find(({ properties }) => properties.id === id)!,
});

const original = window.matchMedia;

beforeAll(() => document.head.append(tokens));
afterAll(() => tokens.remove());
beforeEach(() => {
  fake.reset();
  vi.clearAllMocks();
  startIn("light");
});
afterEach(() => {
  cleanup();
  window.matchMedia = original;
  vi.restoreAllMocks();
});

const KINDS: [string, Partial<Props>][] = [
  ["the whole map", {}],
  ["the one-cafe map (focus)", { focus: MIDTOWN }],
  ["the search map (fit)", { fit: true }],
];

/** The two ways MapLibre goes from one style to the next. */
const WAYS: [string, () => void][] = [
  ["the old style stays until the new one is there", () => undefined],
  ["MapLibre drops the old style first", () => theMap().dropOldStyle()],
];

// Criterion 1 ----------------------------------------------------------------

describe("criterion 1: the map starts in the device's theme", () => {
  describe.each(KINDS)("%s", (_kind, props) => {
    it.each(["light", "dark"] as const)("%s", async (theme) => {
      startIn(theme);
      await show(props);
      expect(theMap().options.style).toBe(STYLE[theme]);
      expect(asked(), "no second style is loaded at the start").toEqual([]);
      expectShown(theme);
    });
  });

  it("reads the theme when a map is made, not once for the page", async () => {
    (await show()).unmount();
    fake.reset();
    startIn("dark");
    await show();
    expect(theMap().options.style).toBe(STYLE.dark);
  });

  it("without `matchMedia`: `liberty`, no error, and it unmounts", async () => {
    Reflect.deleteProperty(window, "matchMedia");
    expect(window.matchMedia).toBeUndefined();
    const { unmount } = await show();
    expectShown("light");
    expect(() => unmount()).not.toThrow();
    expect(theMap().removed).toBe(true);
  });
});

// Criterion 2 ----------------------------------------------------------------

describe("criterion 2: a theme change puts the other style on the same map", () => {
  describe.each(KINDS)("%s", (_kind, props) => {
    it.each(["light", "dark"] as const)("from %s", async (theme) => {
      startIn(theme);
      await show(props);
      const order = theMap().layers.map(({ id }) => id);
      await turnAndAsk(other(theme));
      await arriveStyle();
      expectShown(other(theme));
      expect(
        theMap().layers.map(({ id }) => id),
        "the same layers in the same order",
      ).toEqual(order);
      expect(theMap().removed).toBe(false);
    });
  });

  it("there and back, four times", async () => {
    await show();
    for (const theme of ["dark", "light", "dark", "light"] as const) {
      await turnAndAsk(theme);
      await arriveStyle();
      expectShown(theme);
    }
  });

  it("later map events add nothing again", async () => {
    await show();
    await turnAndAsk("dark");
    // The old style still draws tiles while the new one is on its way.
    theMap().fire("styledata");
    theMap().fire("idle");
    await arriveStyle();
    theMap().fire("styledata");
    theMap().fire("idle");
    expectShown("dark");
  });

  it("a turn or resize of the window is not a theme change", async () => {
    await show();
    await resizeTo(390);
    await resizeTo(1440);
    expect(asked()).toEqual([]);
  });

  it("no cafes: an empty source, and no error", async () => {
    const none = geo();
    await show({ geojson: none, selectedId: null });
    await turnAndAsk("dark");
    await arriveStyle();
    expectShown("dark", none, null);
  });
});

// Criterion 3 ----------------------------------------------------------------

describe("criterion 3: cafes, selection and camera are kept", () => {
  it("what changed before the theme did is kept", async () => {
    const view = await show();
    view.rerender(element({ geojson: NEXT, selectedId: 88 }));
    await turnAndAsk("dark");
    await arriveStyle();
    expectShown("dark", NEXT, 88);
  });

  describe.each(WAYS)("%s", (_way, startLoading) => {
    it("cafes that change while the style loads are the ones shown", async () => {
      const view = await show();
      await turnAndAsk("dark");
      startLoading();
      view.rerender(element({ geojson: NEXT }));
      await arriveStyle();
      expectShown("dark", NEXT);
    });

    it.each([2903, null])(
      "a selection of %s made while the style loads is the one shown",
      async (selectedId) => {
        const view = await show();
        await turnAndAsk("dark");
        startLoading();
        view.rerender(element({ selectedId }));
        await arriveStyle();
        expectShown("dark", TWO, selectedId);
      },
    );

    it("both change, twice, while the style loads: the last ones", async () => {
      const view = await show();
      await turnAndAsk("dark");
      startLoading();
      view.rerender(element({ geojson: geo(), selectedId: null }));
      view.rerender(element({ geojson: NEXT, selectedId: 88 }));
      await arriveStyle();
      expectShown("dark", NEXT, 88);
    });
  });

  it("changes after the new style has loaded reach the new source", async () => {
    const view = await show();
    await turnAndAsk("dark");
    await arriveStyle();
    view.rerender(element({ geojson: NEXT, selectedId: 88 }));
    expectShown("dark", NEXT, 88);
    view.rerender(element({ geojson: NEXT, selectedId: null }));
    expectShown("dark", NEXT, null);
  });

  it.each(KINDS)("%s: the camera is not touched", async (_kind, props) => {
    await show(props);
    const before = cameraMoves();
    for (const theme of ["dark", "light"] as const) {
      await turnAndAsk(theme);
      await arriveStyle();
    }
    expect(cameraMoves()).toEqual(before);
  });

  it("`fit`: new places while the style loads are fitted once, not twice", async () => {
    const view = await show({ fit: true });
    const before = cameraMoves().length;
    await turnAndAsk("dark");
    view.rerender(element({ fit: true, geojson: NEXT }));
    await arriveStyle();
    expect(cameraMoves().slice(before)).toEqual(["fitBounds"]);
    expectShown("dark", NEXT);
  });

  it("sweep: every mapped cafe of the fixture survives the change", async () => {
    const { points } = mapPoints(toPublicDataset(loadFixture()), {
      showAll: true,
    });
    const geojson = deepFreeze(toGeoJson(points));
    expect(geojson.features.length).toBeGreaterThan(30);
    await show({ geojson, selectedId: null });
    await turnAndAsk("dark");
    await arriveStyle();
    expectShown("dark", geojson, null);
    for (const { properties } of geojson.features) {
      nav.push.mockClear();
      await clickFeature(cafeFeature(geojson, properties.id));
      expect(nav.push.mock.calls, properties.name).toEqual([
        [hrefFor(properties.id), { scroll: false }],
      ]);
    }
  });
});

// Criterion 4 ----------------------------------------------------------------

describe("criterion 4: clicks work once after a theme change", () => {
  describe.each([1, 2, 5])("after %i changes", (changes) => {
    async function change(): Promise<void> {
      let theme: Theme = "light";
      for (let i = 0; i < changes; i += 1) {
        theme = other(theme);
        await turnAndAsk(theme);
        await arriveStyle();
      }
    }

    it("a click on a cafe selects it once", async () => {
      const onSelect = vi.fn();
      await show({ onSelect });
      await change();
      await clickFeature(cafeFeature(TWO, 2903));
      expect(onSelect.mock.calls).toEqual([[2903]]);
      expect(nav.push).not.toHaveBeenCalled();
    });

    it("without `onSelect` it navigates once", async () => {
      await show();
      await change();
      await clickFeature(cafeFeature(TWO, 2903));
      expect(nav.push.mock.calls).toEqual([[hrefFor(2903), { scroll: false }]]);
    });

    it("a click on a cluster zooms in once and selects nothing", async () => {
      const onSelect = vi.fn();
      await show({ onSelect });
      await change();
      const before = theMap().cameraCalls().length;
      await clickFeature(CLUSTER);
      const moves = theMap().cameraCalls().slice(before);
      expect(moves).toHaveLength(1);
      expect(moves[0]!.args[0]).toMatchObject({
        center: MIDTOWN,
        zoom: CLUSTER_EXPANSION_ZOOM,
      });
      expect(theClusteredSource().expansionRequests).toEqual([9]);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("the pointer still shows what can be clicked", async () => {
      await show({ selectedId: null });
      await change();
      const cursor = () => theMap().canvas.style.cursor;
      const cluster = { feature: { ...CLUSTER }, ids: [417, 2903] };
      for (const place of [
        { from: CROWN_HEIGHTS },
        { from: MIDTOWN, clusters: [cluster] },
      ]) {
        await hover(place);
        expect(cursor()).toBe("pointer");
        await leave(place);
        expect(cursor()).toBe("");
      }
    });
  });

  it("a newer `onSelect`, given while the style loads, is the one called", async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const view = await show({ onSelect: first });
    await turnAndAsk("dark");
    view.rerender(element({ onSelect: second }));
    await arriveStyle();
    await clickFeature(cafeFeature(TWO, 417));
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([[417]]);
  });

  it("the one-cafe map still goes nowhere on a click", async () => {
    await show({ focus: MIDTOWN });
    await turnAndAsk("dark");
    await arriveStyle();
    await clickFeature(cafeFeature(TWO, 417));
    expect(nav.push).not.toHaveBeenCalled();
  });
});

// Criterion 5 ----------------------------------------------------------------

describe("criterion 5: the last theme wins", () => {
  describe.each(WAYS)("%s", (_way, startLoading) => {
    it("back to light before dark has loaded", async () => {
      await show();
      await turnAndAsk("dark");
      startLoading();
      await turnAndAsk("light");
      await arriveStyle();
      expectShown("light");
      await clickFeature(cafeFeature(TWO, 417));
      expect(nav.push).toHaveBeenCalledTimes(1);
    });

    it("three changes before any has loaded, with new cafes between", async () => {
      const view = await show();
      await turnAndAsk("dark");
      startLoading();
      view.rerender(element({ geojson: NEXT }));
      await turnAndAsk("light");
      view.rerender(element({ geojson: NEXT, selectedId: 88 }));
      await turnAndAsk("dark");
      await arriveStyle();
      expectShown("dark", NEXT, 88);
    });
  });

  it("a change before the first style has loaded, which then never does", async () => {
    render(element());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    await turnAndAsk("dark");
    await arriveStyle();
    expectShown("dark");
  });

  it("a change before the first style has loaded, which still does", async () => {
    render(element());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    await turnAndAsk("dark");
    await loadMap();
    await arriveStyle();
    expectShown("dark");
  });

  it("two changes before the first style has loaded", async () => {
    startIn("dark");
    render(element());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    await turnAndAsk("light");
    await turnAndAsk("dark");
    await arriveStyle();
    expectShown("dark");
  });
});

// Criterion 6 ----------------------------------------------------------------

describe("criterion 6: colours are the current theme's", () => {
  it.each(["light", "dark"] as const)(
    "%s: cards ringed in primary, the selected one the other way round",
    async (theme) => {
      startIn(theme);
      await show();
      expectColours(theme);
      const { points, selected } = cafeLayers();
      const [small, large] = [points, selected].map((layer) =>
        paintOf(layer!, "circle-radius"),
      );
      expect(large, "the selected cafe is larger").toBeGreaterThan(
        small as number,
      );
      for (const layer of [points, selected]) {
        expect(
          paintOf(layer!, "circle-stroke-width"),
          "the ring is drawn",
        ).toBeGreaterThan(0);
      }
    },
  );

  it("no colour of the old theme is left on any layer", async () => {
    await show();
    await turnAndAsk("dark");
    await arriveStyle();
    const dark = COLOURS.filter((name) => name !== "--accent").map((name) =>
      tokenOf(name, "dark"),
    );
    const colours = [...theMap().paint.values()].flatMap((paint) =>
      Object.entries(paint).filter(([name]) => name.endsWith("-color")),
    );
    expect(colours.length).toBeGreaterThanOrEqual(6);
    for (const [name, value] of colours) expect(dark, name).toContain(value);
  });
});

// Criterion 7 ----------------------------------------------------------------

describe("criterion 7: unmounting leaves nothing behind", () => {
  it("removes the theme listener and the map", async () => {
    const { unmount } = await show();
    expect(themeListeners(), "while the map is open").toBeGreaterThan(0);
    unmount();
    expect(themeListeners()).toBe(0);
    expect(theMap().removed).toBe(true);
    await turn("dark");
    expect(asked()).toEqual([]);
  });

  it("re-renders and theme changes add no listeners", async () => {
    const view = await show();
    const before = themeListeners();
    expect(before).toBeGreaterThan(0);
    view.rerender(element({ geojson: NEXT, selectedId: 88 }));
    await turnAndAsk("dark");
    await arriveStyle();
    expect(themeListeners()).toBe(before);
  });

  it.each(WAYS)("while a style loads: %s", async (_way, startLoading) => {
    const { unmount } = await show();
    await turnAndAsk("dark");
    startLoading();
    unmount();
    expect(themeListeners()).toBe(0);
    const map = theMap();
    expect(map.removed).toBe(true);
    const calls = map.calls.length;
    await arriveStyle();
    await turn("light");
    expect(map.calls.slice(calls)).toEqual([]);
  });

  it("under StrictMode only the map that is left follows the theme", async () => {
    const view = render(<StrictMode>{element()}</StrictMode>);
    await waitFor(() =>
      expect(fake.maps.filter(({ removed }) => !removed)).toHaveLength(1),
    );
    await loadMap();
    await turnAndAsk("dark");
    await arriveStyle();
    expect(clusteredSources()).toHaveLength(1);
    expectColours("dark");
    for (const map of fake.maps.filter(({ removed }) => removed)) {
      expect(map.calls.map(({ method }) => method)).not.toContain("setStyle");
    }
    view.unmount();
    expect(themeListeners()).toBe(0);
  });

  it("without WebGL a theme change does nothing and nothing is left", async () => {
    fake.constructorError = new Error("no WebGL");
    const view = render(element());
    expect(await view.findByRole("status")).toBeTruthy();
    await turn("dark");
    expect(view.getByRole("status").textContent).toMatch(/needs WebGL/);
    expect(() => view.unmount()).not.toThrow();
    expect(themeListeners()).toBe(0);
  });
});
