// @vitest-environment jsdom
//
// Task 451: the optional props `PublicMap` gets for the map-first home.
// Names fixed by these tests (the spec leaves them open):
//
// - `fullScreen?: boolean`
// - `opening?: { center: [lng, lat]; zoom: number }`
// - `padding?: { top, right, bottom, left }` in px, the covered part
// - `onView?: (view: { bounds: Box; zoom: number }) => void`, where `Box` is
//   `{ west, south, east, north }` of the uncovered part
// - `camera?: { key: string | number } & ({ bounds: Box } | { center; zoom })`
//
// Criterion 1 is the older map tests, which are not changed. Criterion 8 needs
// a real browser. The fake map has the camera of maplibre-gl 6.22.0 (see its
// header), so these tests ask where a place lands on the screen and never
// which MapLibre method put it there.
//
// Real data: positions in `helpers/cafe-map-sample.ts`, read from live
// `cafes`; the live range and the shared points were checked again on
// 2026-12-30 and are the same. Writes: none, the component only draws.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicMap, type PublicMapGeoJson } from "@/components/map/public-map";
import {
  EDGE_CAFES,
  ORDINARY_CAFES,
  type SampleCafe,
} from "./helpers/cafe-map-sample";
import {
  arriveStyle,
  clickFeature,
  CLUSTER_EXPANSION_ZOOM,
  fake,
  FakeAttributionControl,
  endGlide,
  isHighlighted,
  loadMap,
  stepGlide,
  theMap,
  type FakeMap,
  type Insets,
} from "./helpers/fake-maplibre";
import { readWeb } from "./helpers/repo";
import { deepFreeze } from "./helpers/rows";
import {
  changeTheme,
  deviceListeners,
  featuresOn,
  installMatchMedia,
  liveMaps,
  reduceMotion,
  tapPin,
} from "./helpers/search-map";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

// Props ----------------------------------------------------------------------

type Point = [lng: number, lat: number];
interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}
interface MapView {
  bounds: Box;
  zoom: number;
}
type CameraRequest = { key: string | number } & (
  { bounds: Box } | { center: Point; zoom: number }
);

/** The new props are added by the task, so they are named here by hand. */
type Props = ComponentProps<typeof PublicMap> & {
  fullScreen?: boolean;
  opening?: { center: Point; zoom: number };
  padding?: Insets;
  onView?: (view: MapView) => void;
  camera?: CameraRequest;
};

const MIDTOWN: Point = [-73.9857, 40.7484];
const CROWN_HEIGHTS: Point = [-73.9442, 40.6782];
const JAMAICA: Point = [-73.7949, 40.7282];
const ASTORIA: Point = [-73.9117, 40.7753];
const HARLEM: Point = [-73.9465, 40.8116];

const OPENING = { center: MIDTOWN, zoom: 13 };

/** A phone with the sheet of the mockups, and a desktop with its panel. */
const PHONE = { width: 390, height: 844 };
const PHONE_PADDING: Insets = { top: 112, right: 0, bottom: 478, left: 0 };
const DESKTOP = { width: 1440, height: 900 };
const DESKTOP_PADDING: Insets = { top: 0, right: 0, bottom: 0, left: 448 };
const NO_PADDING: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

const SCREENS = [
  ["a phone", PHONE, PHONE_PADDING],
  ["a desktop", DESKTOP, DESKTOP_PADDING],
] as const;

/** Cafes with ids 417, 418, ... at these places. */
function geo(...points: Point[]): PublicMapGeoJson {
  return deepFreeze({
    type: "FeatureCollection",
    features: points.map((coordinates, i) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates },
      properties: { id: 417 + i, name: `Cafe ${i}`, workFriendly: false },
    })),
  });
}

const THREE = geo(MIDTOWN, CROWN_HEIGHTS, JAMAICA);
const TWO = geo(ASTORIA, HARLEM);

// The screen -----------------------------------------------------------------

let size: { width: number; height: number } = PHONE;
const observers = new Set<object>();

/** jsdom lays nothing out: every element is as big as the map. */
function installSize(): void {
  const proto = HTMLElement.prototype;
  for (const name of ["clientWidth", "offsetWidth"] as const) {
    vi.spyOn(proto, name, "get").mockImplementation(() => size.width);
  }
  for (const name of ["clientHeight", "offsetHeight"] as const) {
    vi.spyOn(proto, name, "get").mockImplementation(() => size.height);
  }
  vi.spyOn(proto, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, size.width, size.height),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        observers.add(this);
      }
      unobserve() {
        observers.delete(this);
      }
      disconnect() {
        observers.delete(this);
      }
    },
  );
  // A phone's canvas has more pixels than the map is wide.
  vi.stubGlobal("devicePixelRatio", 3);
}

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  fake.reset();
  vi.clearAllMocks();
  observers.clear();
  size = PHONE;
  installSize();
  installMatchMedia(390);
});
afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The map --------------------------------------------------------------------

function element(props: Partial<Props> = {}) {
  const all: Props = {
    geojson: THREE,
    selectedId: null,
    onSelectHref: (id) => `/map?cafe=${id}`,
    fullScreen: true,
    opening: OPENING,
    ...props,
  };
  return <PublicMap {...all} />;
}

async function show(props: Partial<Props> = {}) {
  const view = render(element(props));
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  await loadMap();
  return view;
}

/** An `onView` that also notes whether the map was moving when it was called. */
function viewLog() {
  const views: MapView[] = [];
  const whileMoving: MapView[] = [];
  const onView = (view: MapView): void => {
    views.push(view);
    if (theMap().isMoving()) whileMoving.push(view);
  };
  return { views, whileMoving, onView };
}

/** The part of the screen that is not covered. */
function uncovered(padding: Insets) {
  return {
    left: padding.left,
    top: padding.top,
    right: size.width - padding.right,
    bottom: size.height - padding.bottom,
  };
}

/** The place lies in the middle of the uncovered part, to the pixel. */
function expectInMiddle(place: Point, padding: Insets, map = theMap()): void {
  const { left, top, right, bottom } = uncovered(padding);
  const { x, y } = map.project(place);
  const label = `${place.join()} is at ${x}, ${y}`;
  expect(Math.abs(x - (left + right) / 2), label).toBeLessThan(1);
  expect(Math.abs(y - (top + bottom) / 2), label).toBeLessThan(1);
}

/** The view is what the uncovered part shows now, to the pixel. */
function expectView(
  view: MapView | undefined,
  padding: Insets,
  map: FakeMap = theMap(),
): void {
  expect(view, "a reported view").toBeDefined();
  const { left, top, right, bottom } = uncovered(padding);
  const corners = [
    [left, top],
    [right, top],
    [left, bottom],
    [right, bottom],
  ].map((corner) => map.unproject(corner));
  const lngs = corners.map(({ lng }) => lng);
  const lats = corners.map(({ lat }) => lat);
  const pixel = 360 / (512 * 2 ** map.getZoom());
  const { west, south, east, north } = view!.bounds;
  const off = [
    west - Math.min(...lngs),
    south - Math.min(...lats),
    east - Math.max(...lngs),
    north - Math.max(...lats),
  ].map((degrees) => Math.abs(degrees) / pixel);
  expect(Math.max(...off), `px off: ${off.join()}`).toBeLessThan(1);
  expect(view!.zoom).toBeCloseTo(map.getZoom(), 6);
}

/** The box is wholly in the uncovered part, in its middle, and fills it. */
function expectFitted(box: Box, padding: Insets, map = theMap()): void {
  const { left, top, right, bottom } = uncovered(padding);
  const nw = map.project([box.west, box.north]);
  const se = map.project([box.east, box.south]);
  const label = JSON.stringify({ nw, se, left, top, right, bottom });
  expect(nw.x, label).toBeGreaterThanOrEqual(left - 0.5);
  expect(nw.y, label).toBeGreaterThanOrEqual(top - 0.5);
  expect(se.x, label).toBeLessThanOrEqual(right + 0.5);
  expect(se.y, label).toBeLessThanOrEqual(bottom + 0.5);
  expect(Math.abs((nw.x + se.x - left - right) / 2), label).toBeLessThan(1);
  expect(Math.abs((nw.y + se.y - top - bottom) / 2), label).toBeLessThan(1);
  expect(map.getZoom()).toBeLessThanOrEqual(15);
  if (map.getZoom() < 14.99) {
    const filled = Math.max(
      (se.x - nw.x) / (right - left),
      (se.y - nw.y) / (bottom - top),
    );
    expect(filled, `not zoomed out too far: ${label}`).toBeGreaterThan(0.4);
  }
}

function boxAround(...points: Point[]): Box {
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  return {
    west: Math.min(...lngs),
    south: Math.min(...lats),
    east: Math.max(...lngs),
    north: Math.max(...lats),
  };
}

const moves = (): number => theMap().cameraCalls().length;
const cameraNow = () => structuredClone(theMap().camera);

/** The user drags or pinches the map to a place, in three frames. */
async function gesture(
  change: { zoom?: number; bearing?: number; by?: Point },
  during?: () => void,
): Promise<void> {
  const map = theMap();
  const { center, zoom, bearing } = map.camera;
  const [dx, dy] = change.by ?? [0, 0];
  await act(async () => {
    map.startGesture(change.zoom !== undefined);
    for (const t of [0.3, 0.7, 1]) {
      map.dragGesture({
        center: { x: center.x + dx * t, y: center.y + dy * t },
        zoom: zoom + ((change.zoom ?? zoom) - zoom) * t,
        bearing: bearing + ((change.bearing ?? bearing) - bearing) * t,
      });
      during?.();
    }
    map.endGesture();
    await Promise.resolve();
  });
}

/** About 2 km to the east and 1 km to the south. */
const A_DRAG: Point = [0.00007, 0.00003];

// Criterion 2 ----------------------------------------------------------------

/** The HTML of every credit there is, wherever it is drawn. */
function credits(container: HTMLElement): string[] {
  const map = theMap();
  const given = [
    map.options.attributionControl,
    ...map.controls
      .filter((one) => one instanceof FakeAttributionControl)
      .map(({ options }) => options),
  ].filter((one) => one !== false);
  return [
    ...given.map((options) =>
      String(
        (options as { customAttribution?: unknown } | undefined)
          ?.customAttribution ?? "",
      ),
    ),
    ...[...container.querySelectorAll(".maplibregl-ctrl-attrib")].map(
      (one) => one.innerHTML,
    ),
  ];
}

/** The map's element and all around it that the component draws. */
function frames(container: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  let at: HTMLElement | null = theMap().container;
  while (at !== null && at !== container) {
    found.push(at);
    at = at.parentElement;
  }
  expect(at, "the map is in the component").toBe(container);
  return found;
}

describe("criterion 2: full-screen mode", () => {
  const KINDS: [string, Partial<Props>][] = [
    ["alone", { opening: undefined }],
    ["with an opening view and padding", { padding: PHONE_PADDING }],
    ["with `fit`", { opening: undefined, fit: true }],
    ["without cafes", { geojson: geo() }],
  ];

  describe.each(KINDS)("%s", (_kind, props) => {
    it("has no count note", async () => {
      const { container } = await show(props);
      expect(container.textContent).not.toMatch(/on the map|no cafes/i);
      expect(container.querySelector("[aria-live]")).toBeNull();
    });

    it("has no border, corners or minimum height", async () => {
      const { container } = await show(props);
      for (const { className, style } of frames(container)) {
        const own = className
          .split(/\s+/)
          .filter((name) => /^(?:[\w-]+:)*(?:border|rounded|min-h)/.test(name))
          .filter((name) => !/-(?:0|none)$/.test(name));
        expect(own, className).toEqual([]);
        expect(style.border + style.borderRadius + style.minHeight).toBe("");
      }
    });

    it("has one credit, with links to both names", async () => {
      const { container } = await show(props);
      const found = credits(container);
      expect(found).toHaveLength(1);
      const credit = document.createElement("div");
      credit.innerHTML = found[0]!;
      const links = [...credit.querySelectorAll("a")].map((link) => [
        link.textContent?.replace(/^©\s*/, ""),
        link.getAttribute("href"),
      ]);
      expect(links).toEqual(
        expect.arrayContaining([
          ["OpenFreeMap", "https://openfreemap.org"],
          [
            "OpenStreetMap contributors",
            "https://www.openstreetmap.org/copyright",
          ],
        ]),
      );
    });
  });

  it("without it the note, border and minimum height stay", async () => {
    const { container } = await show({ fullScreen: false });
    expect(container.textContent).toContain("3 cafes on the map");
    const classes = frames(container).map(({ className }) => className);
    expect(classes.join(" ")).toMatch(/\bborder\b.*\bmin-h-80\b/);
  });

  it("a pin tap still selects its cafe", async () => {
    const onSelect = vi.fn();
    await show({ onSelect });
    await tapPin(theMap(), 418);
    expect(onSelect.mock.calls).toEqual([[418]]);
  });

  it("without WebGL: the message, no view, and no error", async () => {
    fake.constructorError = new Error("no WebGL");
    const { views, onView } = viewLog();
    const props = { onView, padding: PHONE_PADDING };
    const view = render(element(props));
    expect((await screen.findByRole("status")).textContent).toMatch(/WebGL/);
    view.rerender(
      element({
        ...props,
        padding: NO_PADDING,
        camera: { key: "a", center: HARLEM, zoom: 14 },
      }),
    );
    expect(() => view.unmount()).not.toThrow();
    expect(views).toEqual([]);
  });
});

// Criterion 3 ----------------------------------------------------------------

describe("criterion 3: the opening view", () => {
  function expectOpen({ center, zoom } = OPENING): void {
    const now = theMap().getCenter();
    expect(now.lng).toBeCloseTo(center[0], 6);
    expect(now.lat).toBeCloseTo(center[1], 6);
    expect(theMap().getZoom()).toBe(zoom);
  }

  it.each<[string, Partial<Props>]>([
    ["alone", {}],
    ["instead of a fit", { fit: true }],
    ["outside full-screen mode", { fullScreen: false }],
    ["without cafes", { geojson: geo() }],
  ])("%s: the map starts there, without a glide", async (_kind, props) => {
    render(element(props));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    expect(theMap().isMoving()).toBe(false);
    expectOpen();
    await loadMap();
    expectOpen();
  });

  it("a zoom of more than 15, or of 0, is taken as given", async () => {
    (await show({ opening: { center: HARLEM, zoom: 17.5 } })).unmount();
    expectOpen({ center: HARLEM, zoom: 17.5 });
    fake.reset();
    await show({ opening: { center: HARLEM, zoom: 0 } });
    expectOpen({ center: HARLEM, zoom: 0 });
  });

  it.each([false, true])(
    "new points do not move the map (fit: %s)",
    async (fit) => {
      const view = await show({ fit });
      for (const geojson of [TWO, geo(), geo(JAMAICA), THREE]) {
        view.rerender(element({ fit, geojson }));
        expect(featuresOn(theMap())).toEqual(geojson.features);
      }
      expect(moves()).toBe(0);
      expectOpen();
    },
  );

  it("points that come before the map has loaded do not move it", async () => {
    const view = render(element({ fit: true }));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    view.rerender(element({ fit: true, geojson: TWO }));
    await loadMap();
    expect(featuresOn(theMap())).toEqual(TWO.features);
    expectOpen();
  });

  it("it is where the map starts: a later one does not move it", async () => {
    const view = await show();
    view.rerender(element({ opening: { center: HARLEM, zoom: 11 } }));
    expect(moves()).toBe(0);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    expectOpen();
  });
});

// Criterion 4 ----------------------------------------------------------------

describe("criterion 4: the view callback", () => {
  it("is called once when the map is ready, not before", async () => {
    const { views, onView } = viewLog();
    render(element({ onView }));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    expect(views).toHaveLength(0);
    await loadMap();
    expect(views).toHaveLength(1);
    expectView(views[0], NO_PADDING);
    await act(async () => {
      for (const event of ["styledata", "sourcedata", "render", "idle"]) {
        theMap().fire(event);
      }
    });
    expect(views).toHaveLength(1);
  });

  it.each<[string, Parameters<typeof gesture>[0]]>([
    ["a drag", { by: A_DRAG }],
    ["a zoom, which fires two end events", { zoom: 15.25 }],
    ["a drag and zoom at once", { by: A_DRAG, zoom: 11 }],
  ])("%s: once at the end, never on the way", async (_kind, change) => {
    const { views, onView } = viewLog();
    await show({ onView, padding: PHONE_PADDING });
    await gesture(change, () => expect(views).toHaveLength(1));
    expect(views).toHaveLength(2);
    expectView(views[1], PHONE_PADDING);
    expect(views[1]).not.toEqual(views[0]);
    await gesture({ by: A_DRAG });
    expect(views).toHaveLength(3);
    expectView(views[2], PHONE_PADDING);
  });

  it("a glide the page asked for: once, at its end", async () => {
    const { views, onView } = viewLog();
    const view = await show({ onView });
    const camera = { key: 1, center: HARLEM, zoom: 15 };
    view.rerender(element({ onView, camera }));
    for (const t of [0.2, 0.9]) {
      await stepGlide(t);
      expect(views).toHaveLength(1);
    }
    await endGlide();
    expect(views).toHaveLength(2);
    expectView(views[1], NO_PADDING);
  });

  // Worked out apart from the fake: a box around Midtown of 390 x 254px at
  // zoom 14, and of 992 x 900px at zoom 13.
  it.each([
    [
      ...SCREENS[0],
      14,
      {
        west: -73.994068,
        south: 40.744271,
        east: -73.977332,
        north: 40.752529,
      },
    ],
    [
      ...SCREENS[1],
      13,
      {
        west: -74.028272,
        south: 40.719133,
        east: -73.943128,
        north: 40.777654,
      },
    ],
  ] as const)(
    "%s: the box leaves out what is covered, in numbers",
    async (_name, screenSize, padding, zoom, box) => {
      size = screenSize;
      const { views, onView } = viewLog();
      const props = { onView, padding };
      const view = await show(props);
      expectView(views[0], padding);
      view.rerender(
        element({ ...props, camera: { key: "a", center: MIDTOWN, zoom } }),
      );
      await endGlide();
      const last = views.at(-1)!;
      expect(last.zoom).toBe(zoom);
      for (const side of ["west", "south", "east", "north"] as const) {
        expect(last.bounds[side], side).toBeCloseTo(box[side], 4);
      }
    },
  );

  it("each side counts on its own", async () => {
    const { views, onView } = viewLog();
    const padding = { top: 10, right: 20.5, bottom: 300, left: 40 };
    await show({ onView, padding });
    expectView(views[0], padding);
  });

  it("a turned map: the box holds all four corners", async () => {
    const { views, onView } = viewLog();
    await show({ onView, padding: PHONE_PADDING });
    await gesture({ bearing: 30 });
    expectView(views.at(-1), PHONE_PADDING);
  });

  it("a new size of the map: the box follows", async () => {
    const { views, onView } = viewLog();
    await show({ onView, padding: PHONE_PADDING });
    size = { width: 844, height: 700 };
    await act(async () => void theMap().resize());
    expectView(views.at(-1), PHONE_PADDING);
  });

  it.each([
    ["exactly all", { top: 112, right: 0, bottom: 732, left: 0 }],
    ["more than all", { top: 300, right: 300, bottom: 800, left: 300 }],
  ])("%s is covered: no upside-down box", async (_kind, padding) => {
    const { views, onView } = viewLog();
    const view = await show({ onView });
    view.rerender(element({ onView, padding }));
    await gesture({ by: A_DRAG });
    for (const { bounds, zoom } of views) {
      const { west, south, east, north } = bounds;
      for (const one of [west, south, east, north, zoom]) {
        expect(one).toSatisfy(Number.isFinite);
      }
      expect(west).toBeLessThanOrEqual(east);
      expect(south).toBeLessThanOrEqual(north);
    }
  });

  it("only the newest callback is called; a new one alone is no news", async () => {
    const [first, second] = [viewLog(), viewLog()];
    const view = await show({ onView: first.onView });
    view.rerender(element({ onView: second.onView }));
    expect(second.views).toHaveLength(0);
    await gesture({ by: A_DRAG });
    expect(first.views).toHaveLength(1);
    expect(second.views).toHaveLength(1);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("a page that keeps the view and writes its props inline settles", async () => {
    const seen: MapView[] = [];
    function Page() {
      const [view, setView] = useState<MapView | null>(null);
      return (
        <>
          <output>{view?.zoom}</output>
          {element({
            opening: { ...OPENING },
            padding: { ...PHONE_PADDING },
            camera: { key: "a", center: [...HARLEM], zoom: 14 },
            onView: (next) => {
              seen.push(next);
              // A loop would never end; stop it so that the test can fail.
              if (seen.length < 20) setView(next);
            },
          })}
        </>
      );
    }
    render(<Page />);
    await loadMap();
    await endGlide();
    await gesture({ zoom: 12 });
    expect(seen.length).toBeLessThanOrEqual(4);
    expect(screen.getByText("12")).toBeTruthy();
    expect(moves()).toBeLessThanOrEqual(1);
  });

  it("under StrictMode: one map, one call", async () => {
    const { views, onView } = viewLog();
    render(<StrictMode>{element({ onView })}</StrictMode>);
    await waitFor(() => expect(liveMaps()).toHaveLength(1));
    await loadMap(liveMaps()[0]);
    expect(views).toHaveLength(1);
  });
});

// Criterion 5 ----------------------------------------------------------------

describe("criterion 5: changing the padding", () => {
  it.each(SCREENS)(
    "%s: moves nothing and gives the new box",
    async (_name, screenSize, padding) => {
      size = screenSize;
      const { views, onView } = viewLog();
      const view = await show({ onView });
      const before = cameraNow();
      const steps = [padding, { ...padding, bottom: 600 }, NO_PADDING];
      for (const [i, next] of steps.entries()) {
        view.rerender(element({ onView, padding: next }));
        expect(views).toHaveLength(i + 2);
        expectView(views.at(-1), next);
      }
      view.rerender(element({ onView, padding }));
      view.rerender(element({ onView }));
      expectView(views.at(-1), NO_PADDING);
      expect(moves()).toBe(0);
      expect(cameraNow()).toEqual(before);
    },
  );

  it("the same numbers in a new object are no change", async () => {
    const { views, onView } = viewLog();
    const view = await show({ onView, padding: PHONE_PADDING });
    view.rerender(element({ onView, padding: { ...PHONE_PADDING } }));
    expect(views).toHaveLength(1);
  });

  it("before the map is ready: the first box has the new padding", async () => {
    const { views, onView } = viewLog();
    const view = render(element({ onView, padding: NO_PADDING }));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    view.rerender(element({ onView, padding: PHONE_PADDING }));
    await loadMap();
    expectView(views.at(-1), PHONE_PADDING);
    expect(moves()).toBe(0);
  });

  it("during a glide: the glide goes on, and ends with the new box", async () => {
    const { views, onView } = viewLog();
    const props = { onView, camera: { key: 1, center: HARLEM, zoom: 14 } };
    const view = await show({ onView });
    view.rerender(element(props));
    await stepGlide(0.5);
    view.rerender(element({ ...props, padding: PHONE_PADDING }));
    expect(theMap().isMoving()).toBe(true);
    await endGlide();
    // The glide was asked for without padding.
    expectInMiddle(HARLEM, NO_PADDING);
    expectView(views.at(-1), PHONE_PADDING);
  });

  it("a fit of new points uses the padding of now", async () => {
    const props = { opening: undefined, fit: true };
    const view = await show({ ...props, padding: PHONE_PADDING });
    expectFitted(boxAround(MIDTOWN, CROWN_HEIGHTS, JAMAICA), PHONE_PADDING);
    const padding = { ...PHONE_PADDING, bottom: 300 };
    view.rerender(element({ ...props, padding }));
    expect(moves()).toBe(0);
    view.rerender(element({ ...props, padding, geojson: TWO }));
    await endGlide();
    expectFitted(boxAround(ASTORIA, HARLEM), padding);
  });

  it("a tapped cluster opens in the middle of the uncovered part", async () => {
    await show({ padding: PHONE_PADDING });
    await clickFeature({
      type: "Feature",
      id: 9,
      geometry: { type: "Point", coordinates: ASTORIA },
      properties: { cluster: true, cluster_id: 9, point_count: 3 },
    });
    await waitFor(() => expect(moves()).toBe(1));
    await endGlide();
    expect(theMap().getZoom()).toBe(CLUSTER_EXPANSION_ZOOM);
    expectInMiddle(ASTORIA, PHONE_PADDING);
  });
});

// Criterion 6 ----------------------------------------------------------------

describe("criterion 6: a camera request", () => {
  const CITY: Box = { west: -74.26, south: 40.49, east: -73.7, north: 40.92 };
  const NEAR = boxAround(MIDTOWN, ASTORIA);

  describe.each(SCREENS)("%s", (_name, screenSize, padding) => {
    beforeEach(() => void (size = screenSize));

    it("a place: one move, into the middle of the uncovered part", async () => {
      const view = await show({ padding });
      const camera = { key: "near-me", center: HARLEM, zoom: 16.5 };
      view.rerender(element({ padding, camera }));
      expect(moves()).toBe(1);
      expect(theMap().isMoving(), "it glides").toBe(true);
      await endGlide();
      expect(moves()).toBe(1);
      expectInMiddle(HARLEM, padding);
      expect(theMap().getZoom()).toBe(16.5);
    });

    it.each([
      ["the city", CITY],
      ["a neighbourhood", NEAR],
      ["a street", { ...boxAround(MIDTOWN), east: -73.9847, north: 40.7489 }],
      ["one point", boxAround(MIDTOWN)],
    ])("%s as a box: all of it uncovered, zoom 15 at most", async (_n, box) => {
      const view = await show({ padding });
      view.rerender(element({ padding, camera: { key: 1, bounds: box } }));
      expect(moves()).toBe(1);
      await endGlide();
      expectFitted(box, padding);
    });

    it("many in a row: the padding is never counted twice", async () => {
      const view = await show({ padding });
      const wider = { ...padding, bottom: padding.bottom + 60, right: 30 };
      const steps: [Insets, CameraRequest][] = [
        [padding, { key: 1, center: HARLEM, zoom: 14 }],
        [padding, { key: 2, bounds: NEAR }],
        [wider, { key: 3, bounds: CITY }],
        [wider, { key: 4, center: JAMAICA, zoom: 12 }],
        [NO_PADDING, { key: 5, center: ASTORIA, zoom: 12 }],
        [padding, { key: 6, bounds: NEAR }],
      ];
      for (const [i, [now, camera]] of steps.entries()) {
        view.rerender(element({ padding: now, camera }));
        await endGlide();
        expect(moves()).toBe(i + 1);
        if ("bounds" in camera) expectFitted(camera.bounds, now);
        else expectInMiddle(camera.center, now);
      }
    });
  });

  it("the same key again does nothing, whatever comes with it", async () => {
    const camera: CameraRequest = { key: "a", center: HARLEM, zoom: 14 };
    const view = await show({ camera });
    await endGlide();
    await gesture({ by: A_DRAG });
    const [made, before] = [moves(), cameraNow()];
    for (const props of [
      { camera: { ...camera } },
      { camera: { key: "a", center: JAMAICA, zoom: 12 } },
      { camera: { key: "a", bounds: CITY } },
      { camera, geojson: TWO, selectedId: 418 },
      { camera, padding: PHONE_PADDING },
    ] satisfies Partial<Props>[]) {
      view.rerender(element(props));
    }
    expect(moves()).toBe(made);
    expect(cameraNow()).toEqual(before);
  });

  it("a new key for the same place brings the map back to it", async () => {
    const view = await show({ camera: { key: 1, center: HARLEM, zoom: 14 } });
    await endGlide();
    await gesture({ by: A_DRAG, zoom: 11 });
    view.rerender(element({ camera: { key: 2, center: HARLEM, zoom: 14 } }));
    await endGlide();
    expectInMiddle(HARLEM, NO_PADDING);
    expect(theMap().getZoom()).toBe(14);
  });

  it.each([0, ""])("%j is a key like any other", async (key) => {
    const view = await show();
    view.rerender(element({ camera: { key, center: HARLEM, zoom: 14 } }));
    expect(moves()).toBe(1);
  });

  it("no request any more moves nothing", async () => {
    const view = await show({ camera: { key: 1, center: HARLEM, zoom: 14 } });
    await endGlide();
    const made = moves();
    view.rerender(element());
    expect(moves()).toBe(made);
    expectInMiddle(HARLEM, NO_PADDING);
  });

  it.each(["with the map", "before the map has loaded"])(
    "a request that comes %s is kept",
    async (when) => {
      const { views, onView } = viewLog();
      const props = { onView, padding: PHONE_PADDING };
      const camera = { key: 1, center: HARLEM, zoom: 14 };
      const early = when === "with the map";
      const view = render(element(early ? { ...props, camera } : props));
      await waitFor(() => expect(fake.maps).toHaveLength(1));
      if (!early) view.rerender(element({ ...props, camera }));
      await loadMap();
      await endGlide();
      expect(moves()).toBeLessThanOrEqual(1);
      expectInMiddle(HARLEM, PHONE_PADDING);
      expect(theMap().getZoom()).toBe(14);
      expectView(views.at(-1), PHONE_PADDING);
    },
  );

  it("under StrictMode the map that is left gets the first request", async () => {
    const camera = { key: 1, center: HARLEM, zoom: 14 };
    render(
      <StrictMode>{element({ padding: PHONE_PADDING, camera })}</StrictMode>,
    );
    await waitFor(() => expect(liveMaps()).toHaveLength(1));
    const map = liveMaps()[0]!;
    await loadMap(map);
    await endGlide(map);
    expect(map.cameraCalls().length).toBeLessThanOrEqual(1);
    expectInMiddle(HARLEM, PHONE_PADDING, map);
  });

  it("a request with a new padding goes inside the new one", async () => {
    const { views, whileMoving, onView } = viewLog();
    const view = await show({ onView });
    const camera = { key: 1, center: HARLEM, zoom: 14 };
    view.rerender(element({ onView, padding: PHONE_PADDING, camera }));
    await endGlide();
    expect(moves()).toBe(1);
    expectInMiddle(HARLEM, PHONE_PADDING);
    expectView(views.at(-1), PHONE_PADDING);
    expect(whileMoving).toEqual([]);
  });

  it("a request during a glide takes its place", async () => {
    const { views, onView } = viewLog();
    const props = { onView, padding: PHONE_PADDING };
    const view = await show(props);
    view.rerender(
      element({ ...props, camera: { key: 1, center: JAMAICA, zoom: 12 } }),
    );
    await stepGlide(0.5);
    view.rerender(element({ ...props, camera: { key: 2, bounds: NEAR } }));
    await endGlide();
    expect(moves()).toBe(2);
    expectFitted(NEAR, PHONE_PADDING);
    expectView(views.at(-1), PHONE_PADDING);
  });

  it("a thin strip uncovered: the map still goes there", async () => {
    const padding = { top: 112, right: 0, bottom: 672, left: 0 };
    const view = await show({ padding });
    view.rerender(element({ padding, camera: { key: 1, bounds: NEAR } }));
    await endGlide();
    expectFitted(NEAR, padding);
    view.rerender(
      element({ padding, camera: { key: 2, center: HARLEM, zoom: 14 } }),
    );
    await endGlide();
    expectInMiddle(HARLEM, padding);
  });

  it("nothing uncovered: no error, and the map keeps a real place", async () => {
    const padding = { top: 400, right: 200, bottom: 500, left: 200 };
    const view = await show({ padding });
    view.rerender(element({ padding, camera: { key: 1, bounds: NEAR } }));
    await endGlide();
    view.rerender(
      element({ padding, camera: { key: 2, center: HARLEM, zoom: 14 } }),
    );
    await endGlide();
    const { lng, lat } = theMap().getCenter();
    for (const one of [lng, lat, theMap().getZoom()]) {
      expect(one).toSatisfy(Number.isFinite);
    }
  });

  describe("with reduced motion", () => {
    it.each<[string, CameraRequest]>([
      ["a place", { key: 1, center: HARLEM, zoom: 14 }],
      ["a box", { key: 1, bounds: NEAR }],
    ])("%s: the map is there at once", async (_kind, camera) => {
      const { views, onView } = viewLog();
      const props = { onView, padding: PHONE_PADDING };
      const view = await show(props);
      // Turned on while the map is open: the setting of now counts.
      await reduceMotion(true);
      view.rerender(element({ ...props, camera }));
      expect(theMap().isMoving()).toBe(false);
      expect(moves()).toBe(1);
      if ("bounds" in camera) expectFitted(camera.bounds, PHONE_PADDING);
      else expectInMiddle(camera.center, PHONE_PADDING);
      expect(views).toHaveLength(2);
      expectView(views[1], PHONE_PADDING);
    });
  });

  it("without `matchMedia` a request still works", async () => {
    Reflect.deleteProperty(window, "matchMedia");
    const view = await show();
    view.rerender(element({ camera: { key: 1, center: HARLEM, zoom: 14 } }));
    await endGlide();
    expectInMiddle(HARLEM, NO_PADDING);
  });

  it("sweep: every sampled cafe lands in the middle, and the box agrees", async () => {
    const { views, whileMoving, onView } = viewLog();
    const places = [...EDGE_CAFES, ...ORDINARY_CAFES].map(
      ([, lat, lng]: SampleCafe): Point => [lng, lat],
    );
    const view = await show({ onView });
    for (const [i, place] of places.entries()) {
      const padding = [PHONE_PADDING, { ...PHONE_PADDING, bottom: 90.5 }][
        i % 2
      ]!;
      const camera = { key: i, center: place, zoom: 10 + (i % 8) };
      view.rerender(element({ onView, padding, camera }));
      await endGlide();
      expectInMiddle(place, padding);
      expectView(views.at(-1), padding);
      const trio = boxAround(...places.slice(i, i + 3));
      view.rerender(
        element({ onView, padding, camera: { key: `b${i}`, bounds: trio } }),
      );
      await endGlide();
      expectFitted(trio, padding);
      expectView(views.at(-1), padding);
    }
    expect(moves()).toBe(places.length * 2);
    expect(whileMoving).toEqual([]);
  });
});

// Criterion 7 ----------------------------------------------------------------

describe("criterion 7: theme changes and unmounting", () => {
  it("a theme change keeps camera, cafes, selection and padding", async () => {
    const { views, onView } = viewLog();
    const props = {
      onView,
      padding: PHONE_PADDING,
      geojson: TWO,
      selectedId: 418,
      camera: { key: 1, center: HARLEM, zoom: 14 },
    };
    const view = await show(props);
    await endGlide();
    await gesture({ by: A_DRAG });
    const [made, before, reported] = [moves(), cameraNow(), views.length];

    await changeTheme("dark");
    await arriveStyle();
    expect(theMap().shownStyle).toMatch(/\/dark$/);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    expect(moves()).toBe(made);
    expect(cameraNow()).toEqual(before);
    expect(featuresOn(theMap())).toEqual(TWO.features);
    expect(isHighlighted(418)).toBe(true);
    expect(credits(view.container)).toHaveLength(1);
    expect(views, "the view is the same: no call").toHaveLength(reported);

    await gesture({ by: A_DRAG });
    expect(views, "one call for one move").toHaveLength(reported + 1);
    expectView(views.at(-1), PHONE_PADDING);
    view.rerender(
      element({ ...props, camera: { key: 2, center: ASTORIA, zoom: 13 } }),
    );
    await endGlide();
    expectInMiddle(ASTORIA, PHONE_PADDING);
  });

  it("padding and a request that come while the style loads count", async () => {
    const { views, onView } = viewLog();
    const view = await show({ onView });
    await changeTheme("dark");
    const camera = { key: 1, center: HARLEM, zoom: 14 };
    view.rerender(element({ onView, padding: PHONE_PADDING, camera }));
    await arriveStyle();
    await endGlide();
    expect(moves()).toBe(1);
    expectInMiddle(HARLEM, PHONE_PADDING);
    expectView(views.at(-1), PHONE_PADDING);
  });

  /** Counts what is added to and taken from a target, by type and function. */
  function listenersOn(target: Window | Document) {
    const open: [string, unknown][] = [];
    type Args = Parameters<Window["addEventListener"]>;
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation(((
      ...[type, fn, options]: Args
    ) => {
      // React's own, once for the whole document.
      if (type !== "selectionchange") open.push([type, fn]);
      add(type, fn, options);
    }) as Window["addEventListener"]);
    vi.spyOn(target, "removeEventListener").mockImplementation(((
      ...[type, fn, options]: Args
    ) => {
      const at = open.findIndex((one) => one[0] === type && one[1] === fn);
      if (at !== -1) open.splice(at, 1);
      remove(type, fn, options);
    }) as Window["removeEventListener"]);
    return open;
  }

  it.each(["at rest", "during a glide"])(
    "unmounting %s leaves no listener, and no later call",
    async (when) => {
      const open = [listenersOn(window), listenersOn(document)];
      const { views, onView } = viewLog();
      const props = { onView, padding: PHONE_PADDING };
      const view = await show(props);
      view.rerender(
        element({ ...props, camera: { key: 1, center: HARLEM, zoom: 14 } }),
      );
      await stepGlide(0.5);
      if (when === "at rest") await endGlide();
      const [map, seen] = [theMap(), views.length];

      view.unmount();
      expect(map.removed).toBe(true);
      expect(deviceListeners()).toBe(0);
      expect(observers.size).toBe(0);
      expect(open).toEqual([[], []]);
      const calls = map.calls.length;
      await changeTheme("dark");
      await reduceMotion(true);
      await arriveStyle(map);
      await endGlide(map);
      expect(map.calls.slice(calls)).toEqual([]);
      expect(views).toHaveLength(seen);
    },
  );

  it("changes of the new props add no listeners", async () => {
    const { onView } = viewLog();
    const view = await show({ onView });
    const device = deviceListeners();
    const own = theMap().handlers.length;
    for (let i = 0; i < 5; i++) {
      view.rerender(
        element({
          onView: () => onView,
          padding: { ...PHONE_PADDING, bottom: 100 + i },
          camera: { key: i, center: HARLEM, zoom: 10 + i },
        }),
      );
      await endGlide();
    }
    expect(deviceListeners()).toBe(device);
    expect(theMap().handlers.length).toBe(own);
  });
});

// The docs the spec asks for ---------------------------------------------------

describe("the new props are written down", () => {
  const names = ["fullScreen", "opening", "padding", "onView", "camera"];

  it("in the component's header comment", () => {
    const source = readWeb("src", "components", "map", "public-map.tsx");
    const header = source.slice(0, source.indexOf('"use client"'));
    for (const name of names) expect(header).toContain(`\`${name}\``);
  });

  it('in DESIGN.md, under "Maps"', () => {
    const section = /^### Maps$([\s\S]*?)^##/m.exec(readWeb("DESIGN.md"))?.[1];
    for (const name of names) expect(section).toContain(`\`${name}\``);
  });
});
