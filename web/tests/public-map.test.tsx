// @vitest-environment jsdom
//
// Task 173: the map component on free open tiles, with clustering and
// click-to-select. Acceptance criteria 1 to 6 (criterion 7's package and
// source checks are in `public-map-package.test.ts`).
//
// Surface assumed (spec): `web/src/components/map/public-map.tsx`, a client
// component, exporting `PublicMap` (named export, CODEBASE.md section 7) with
// props `{ geojson, selectedId, onSelectHref(id) }`. The owner chose MapLibre
// GL JS on the OpenFreeMap "liberty" style (2026-12-17).
//
// jsdom has no WebGL, so `maplibre-gl` is replaced by the recording fake in
// `helpers/fake-maplibre.ts`, and `next/navigation` by a fake router. The fake
// offers default and named exports and both forms of
// `getClusterExpansionZoom`, so these tests do not decide how the component
// imports the library, which layer ids it uses, or whether it highlights the
// selected cafe with a filter, paint expression, feature state or its own
// source: `isHighlighted` accepts any of them.
//
// Real data: the fixture's eligible mapped cafes (`fixtures/dataset.json`
// through `toPublicDataset` -> `mapPoints` -> `toGeoJson`) drive the sweeps.
// Live `cafes` was sampled read-only on 2026-12-17: 4,458 eligible cafes have
// coordinates, ids 1 to 4,648, latitudes 40.51 to 40.91, longitudes -74.25 to
// -73.70, 60 coordinate pairs shared by 2 to 4 cafes, names up to 76
// characters. `liveShapedPoints()` rebuilds that shape with made-up names; no
// row was copied.
//
// Writes: none (the component only navigates). "Same load twice" becomes:
// re-rendering does not create a second map or add the source twice.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PublicMap } from "@/components/map/public-map";
import {
  mapPoints,
  toGeoJson,
  type MapFeatureCollection,
  type MapPoint,
} from "@/lib/map/map";
import { toPublicDataset } from "@/lib/public/data";
import {
  CLUSTER_EXPANSION_ZOOM,
  type FakeMap,
  clickFeature,
  clusteredSources,
  theClusteredSource,
  fake,
  isClusterLayer,
  isHighlighted,
  loadMap,
  theMap,
} from "./helpers/fake-maplibre";
import { readWeb } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";

vi.mock("server-only", () => ({}));

vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const router = {
    push: nav.push,
    replace: nav.replace,
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return {
    ...actual,
    useRouter: () => router,
    usePathname: () => "/map",
    useSearchParams: () => new URLSearchParams(""),
  };
});

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

/** NYC as the spec gives it: lng -74.26..-73.70, lat 40.49..40.92. */
const NYC = { west: -74.26, south: 40.49, east: -73.7, north: 40.92 };

// Data ----------------------------------------------------------------------

function point(
  id: number,
  lng: number,
  lat: number,
  name = `Cafe ${id}`,
): MapPoint {
  return {
    id,
    name,
    lat,
    lng,
    workFriendly: true,
    category: null,
    borough: null,
  };
}

/** Three cafes with ids that no paint value or zoom level would spell. */
const THREE = (): MapFeatureCollection =>
  deepFreeze(
    toGeoJson([
      point(417, -73.9857, 40.7484, "Café Ñandú ☕"),
      point(2903, -73.9442, 40.6782, "Zero\u200bwidth"),
      point(3, -73.7949, 40.7282),
    ]),
  );

const EMPTY = (): MapFeatureCollection =>
  deepFreeze({ type: "FeatureCollection", features: [] });

function fixtureGeoJson(): MapFeatureCollection {
  const { points } = mapPoints(toPublicDataset(loadFixture()), {
    showAll: true,
  });
  return deepFreeze(toGeoJson(points));
}

/** 4,458 points shaped like the live eligible-with-coordinates cafes. */
function liveShapedPoints(): MapPoint[] {
  const points: MapPoint[] = [];
  let id = 1;
  for (let i = 0; points.length < 4458; i++) {
    // Deterministic spread over the live bounding box.
    const lng = -74.2485 + ((i * 7919) % 5457) / 10000;
    const lat = 40.5099 + ((i * 104729) % 4038) / 10000;
    // 60 coordinate pairs shared by 2 to 4 cafes, as in the live table.
    const copies = i < 60 ? 2 + (i % 3) : 1;
    for (let c = 0; c < copies && points.length < 4458; c++) {
      points.push(point(id++, lng, lat, `Made-up cafe ${i}-${c}`));
    }
    if (id === 400) id = 4000; // ids are not dense in the live table
  }
  return points;
}

/** A cluster as the real map delivers it: `cluster_id`, no cafe `id` property. */
function clusterFeature(clusterId = 9, count = 5): Record<string, unknown> {
  return {
    type: "Feature",
    id: clusterId,
    geometry: { type: "Point", coordinates: [-73.9857, 40.7484] },
    properties: {
      cluster: true,
      cluster_id: clusterId,
      point_count: count,
      point_count_abbreviated: String(count),
    },
  };
}

/** An unclustered cafe as the real map delivers it (promoted id). */
function pointFeature(
  geojson: MapFeatureCollection,
  id: number,
): Record<string, unknown> {
  const feature = geojson.features.find((f) => f.properties.id === id);
  if (feature === undefined) throw new Error(`No feature ${id}`);
  return {
    type: "Feature",
    id,
    geometry: { ...feature.geometry },
    properties: { ...feature.properties },
  };
}

// Rendering -----------------------------------------------------------------

type Props = ComponentProps<typeof PublicMap>;

const hrefFor = (id: number): string => `/map?cafe=${id}`;

function props(overrides: Partial<Props> = {}): Props {
  return {
    geojson: THREE(),
    selectedId: null,
    onSelectHref: vi.fn(hrefFor),
    ...overrides,
  } as Props;
}

async function renderMap(overrides: Partial<Props> = {}) {
  const p = props(overrides);
  const utils = render(<PublicMap {...p} />);
  await waitFor(() => expect(fake.MapCtor).toHaveBeenCalled());
  await loadMap();
  return { ...utils, props: p };
}

/** The tokens of `globals.css`, applied to the document like the real page. */
function rootTokens(): Map<string, string> {
  const css = readWeb("src", "app", "globals.css");
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const tokens = new Map<string, string>();
  for (const match of root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name = "", value = ""] = match;
    tokens.set(name, value.replace(/\s+/g, " ").trim());
  }
  return tokens;
}

beforeAll(() => {
  const style = document.createElement("style");
  style.textContent = `:root { ${[...rootTokens()]
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ")} }`;
  document.head.appendChild(style);
});

beforeEach(() => {
  fake.reset();
  nav.push.mockReset();
  nav.replace.mockReset();
});

afterEach(() => {
  cleanup();
});

/** Where the map starts: from `bounds`, `fitBounds`, or `center`. */
function initialBounds(map: FakeMap): number[] | null {
  const flat = (b: unknown): number[] | null => {
    if (
      Array.isArray(b) &&
      b.length === 4 &&
      b.every((n) => typeof n === "number")
    ) {
      return b as number[];
    }
    if (Array.isArray(b) && b.length === 2 && b.every(Array.isArray)) {
      const corners = (b as number[][]).flat();
      return corners.length === 4 ? corners : null;
    }
    if (b !== null && typeof b === "object" && "sw" in b && "ne" in b) {
      return flat([(b as { sw: unknown }).sw, (b as { ne: unknown }).ne]);
    }
    return null;
  };
  const fromOptions = flat(map.options.bounds);
  if (fromOptions !== null) return fromOptions;
  const fit = map.calls.find((c) => c.method === "fitBounds");
  return fit === undefined ? null : flat(fit.args[0]);
}

// Criterion 1 ---------------------------------------------------------------

describe("criterion 1: the map uses the OpenFreeMap style with no key", () => {
  it("creates the map with the OpenFreeMap liberty style URL", async () => {
    await renderMap();
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    expect(theMap().options.style).toBe(STYLE_URL);
  });

  it("the style URL has no key=, token= or access_token parameter", async () => {
    await renderMap();
    const style = String(theMap().options.style);
    expect(style).not.toMatch(/[?&](key|api_key|apikey)=/i);
    expect(style).not.toMatch(/token=/i);
    expect(style).not.toMatch(/access_token/i);
    expect(new URL(style).search).toBe("");
    expect(new URL(style).protocol).toBe("https:");
  });

  it("passes no access token or transformRequest that could add a key", async () => {
    await renderMap();
    const options = JSON.stringify(theMap().options, (_k, v: unknown) =>
      v instanceof HTMLElement ? "[element]" : v,
    );
    expect(options).not.toMatch(/accessToken|access_token|api_?key|token=/i);
  });

  it("draws into an element inside the rendered component", async () => {
    const { container } = await renderMap();
    expect(container.contains(theMap().container)).toBe(true);
  });

  it("starts fitted to NYC (about lng -74.26..-73.70, lat 40.49..40.92)", async () => {
    await renderMap();
    const map = theMap();
    const bounds = initialBounds(map);
    if (bounds !== null) {
      const [w = NaN, s = NaN, e = NaN, n = NaN] = bounds;
      expect(Math.abs(w - NYC.west)).toBeLessThan(0.1);
      expect(Math.abs(s - NYC.south)).toBeLessThan(0.1);
      expect(Math.abs(e - NYC.east)).toBeLessThan(0.1);
      expect(Math.abs(n - NYC.north)).toBeLessThan(0.1);
    } else {
      // A centre and zoom instead: the centre must be inside NYC.
      const center = map.options.center as
        [number, number] | { lng: number; lat: number } | undefined;
      expect(center, "no bounds, fitBounds or center given").toBeDefined();
      const [lng, lat] = Array.isArray(center)
        ? center
        : [center!.lng, center!.lat];
      expect(lng).toBeGreaterThan(NYC.west);
      expect(lng).toBeLessThan(NYC.east);
      expect(lat).toBeGreaterThan(NYC.south);
      expect(lat).toBeLessThan(NYC.north);
      expect(Number(map.options.zoom)).toBeGreaterThanOrEqual(9);
      expect(Number(map.options.zoom)).toBeLessThanOrEqual(12);
    }
  });

  it("starts on NYC even with no cafes (does not fit to an empty set)", async () => {
    await renderMap({ geojson: EMPTY() });
    const map = theMap();
    const fits = map.calls.filter((c) => c.method === "fitBounds");
    for (const fit of fits) {
      expect(JSON.stringify(fit.args[0])).not.toMatch(/null|NaN|Infinity/);
    }
    expect(initialBounds(map) ?? map.options.center).toBeTruthy();
  });
});

// Criterion 2 ---------------------------------------------------------------

describe("criterion 2: the GeoJSON becomes one clustered source", () => {
  it("adds exactly one geojson source with cluster: true", async () => {
    await renderMap();
    expect(clusteredSources()).toHaveLength(1);
  });

  it("the source holds the same number of features as the input (3)", async () => {
    await renderMap();
    const source = theClusteredSource();
    const data = source.data as MapFeatureCollection;
    expect(data.type).toBe("FeatureCollection");
    expect(data.features).toHaveLength(3);
    expect(
      data.features.map((f) => f.properties.id).sort((a, b) => a - b),
    ).toEqual([3, 417, 2903]);
  });

  it("0 features: still one clustered source, with 0 features, and no error", async () => {
    await renderMap({ geojson: EMPTY() });
    const sources = clusteredSources();
    expect(sources).toHaveLength(1);
    expect(
      (theClusteredSource().data as MapFeatureCollection).features,
    ).toHaveLength(0);
  });

  it("has a cluster layer and an unclustered point layer on that source", async () => {
    await renderMap();
    const map = theMap();
    const ours = map.layers.filter(
      (l) => typeof l.source === "string" && map.sources.has(l.source),
    );
    expect(ours.some((l) => isClusterLayer(l))).toBe(true);
    expect(ours.some((l) => !isClusterLayer(l) && l.type === "circle")).toBe(
      true,
    );
  });

  it("adds the source and layers once, even after the map fires idle and re-renders", async () => {
    const { rerender, props: p } = await renderMap();
    rerender(<PublicMap {...p} />);
    rerender(<PublicMap {...p} geojson={THREE()} />);
    // `styledata` and `idle` fire again on every tile and style change
    // (`load` fires once): neither may add the source or layers again.
    await act(async () => {
      theMap().fire("styledata");
      theMap().fire("idle");
      await Promise.resolve();
    });
    // The chosen cafe has a source of its own (task 456).
    const added = theMap()
      .calls.filter((c) => c.method === "addSource")
      .map(({ args }) => args[0]);
    expect(new Set(added).size).toBe(added.length);
    expect(clusteredSources()).toHaveLength(1);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("does not change the GeoJSON it is given (input is frozen)", async () => {
    const geojson = THREE();
    const before = JSON.stringify(geojson);
    await renderMap({ geojson });
    expect(JSON.stringify(geojson)).toBe(before);
  });

  it("new GeoJSON (show all / work-friendly toggle) updates the source without a new map", async () => {
    const { rerender, props: p } = await renderMap({ geojson: EMPTY() });
    const all = fixtureGeoJson();
    rerender(<PublicMap {...p} geojson={all} />);
    await waitFor(() => {
      const source = theClusteredSource();
      expect((source.data as MapFeatureCollection).features).toHaveLength(
        all.features.length,
      );
    });
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("sweep: the fixture's eligible mapped cafes all reach the source, none dropped or duplicated", async () => {
    const geojson = fixtureGeoJson();
    expect(geojson.features.length).toBeGreaterThan(0);
    await renderMap({ geojson });
    const source = theClusteredSource();
    const ids = (source.data as MapFeatureCollection).features.map(
      (f) => f.properties.id,
    );
    expect(ids).toHaveLength(geojson.features.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort((a, b) => a - b)).toEqual(
      geojson.features.map((f) => f.properties.id).sort((a, b) => a - b),
    );
  });

  it("sweep: 4,458 live-shaped cafes (with shared coordinates) all reach the source", async () => {
    const geojson = toGeoJson(liveShapedPoints());
    await renderMap({ geojson });
    const source = theClusteredSource();
    expect((source.data as MapFeatureCollection).features).toHaveLength(4458);
  });
});

// Criterion 3 ---------------------------------------------------------------

describe("criterion 3: clicking a cafe navigates to its href", () => {
  it("a click on the unclustered feature with id 417 calls router.push(onSelectHref(417))", async () => {
    const { props: p } = await renderMap();
    await clickFeature(pointFeature(p.geojson, 417));
    expect(p.onSelectHref).toHaveBeenCalledWith(417);
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith(
      "/map?cafe=417",
      expect.objectContaining({ scroll: false }),
    );
  });

  it("passes the id as a number, not a string", async () => {
    const { props: p } = await renderMap();
    await clickFeature(pointFeature(p.geojson, 2903));
    const ids = vi.mocked(p.onSelectHref).mock.calls.map(([id]) => id);
    expect(ids).toContain(2903);
    expect(ids).not.toContain("2903");
  });

  it("a click on a cluster zooms in to it and does not navigate", async () => {
    await renderMap();
    await clickFeature(clusterFeature(9, 5));
    const map = theMap();
    await waitFor(() => {
      const zooms = map.cameraCalls().map((c) => {
        const [first] = c.args;
        return typeof first === "number"
          ? first
          : (first as { zoom?: number } | undefined)?.zoom;
      });
      expect(zooms).toContain(CLUSTER_EXPANSION_ZOOM);
    });
    const source = theClusteredSource();
    expect(source.expansionRequests.map(Number)).toContain(9);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a cluster's own id (9) is never used as a cafe id", async () => {
    const { props: p } = await renderMap();
    await clickFeature(clusterFeature(9, 5));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(p.onSelectHref).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a click on empty map does not navigate", async () => {
    const { props: p } = await renderMap();
    await clickFeature(null);
    expect(p.onSelectHref).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a point with no usable id does not navigate to an undefined or NaN href", async () => {
    const { props: p } = await renderMap();
    await clickFeature({
      type: "Feature",
      geometry: { type: "Point", coordinates: [-73.98, 40.74] },
      properties: { name: "no id" },
    });
    for (const [id] of vi.mocked(p.onSelectHref).mock.calls) {
      expect(Number.isInteger(id) && id > 0).toBe(true);
    }
    for (const [href] of nav.push.mock.calls) {
      expect(String(href)).not.toMatch(/undefined|NaN|null/);
    }
  });

  it("uses the latest onSelectHref after a re-render, without a new map", async () => {
    const { rerender, props: p } = await renderMap();
    const next = vi.fn((id: number) => `/map?show=all&cafe=${id}`);
    rerender(<PublicMap {...p} onSelectHref={next} />);
    await clickFeature(pointFeature(p.geojson, 417));
    expect(nav.push).toHaveBeenLastCalledWith(
      "/map?show=all&cafe=417",
      expect.objectContaining({ scroll: false }),
    );
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("sweep: every fixture cafe navigates to its own href, exactly once", async () => {
    const geojson = fixtureGeoJson();
    await renderMap({ geojson });
    for (const feature of geojson.features) {
      nav.push.mockClear();
      const id = feature.properties.id;
      await clickFeature(pointFeature(geojson, id));
      expect(nav.push.mock.calls, `cafe ${id}`).toEqual([
        [hrefFor(id), expect.objectContaining({ scroll: false })],
      ]);
    }
  });
});

// Criterion 4 ---------------------------------------------------------------

describe("criterion 4: the selected cafe is highlighted without a new map", () => {
  it("highlights nothing when selectedId is null", async () => {
    await renderMap({ selectedId: null });
    expect(isHighlighted(417)).toBe(false);
    expect(isHighlighted(2903)).toBe(false);
  });

  it("highlights the selected cafe on first render", async () => {
    await renderMap({ selectedId: 417 });
    expect(isHighlighted(417)).toBe(true);
    expect(isHighlighted(2903)).toBe(false);
  });

  it("moves the highlight when selectedId changes, constructor called once", async () => {
    const { rerender, props: p } = await renderMap({ selectedId: null });
    rerender(<PublicMap {...p} selectedId={417} />);
    await waitFor(() => expect(isHighlighted(417)).toBe(true));
    rerender(<PublicMap {...p} selectedId={2903} />);
    await waitFor(() => expect(isHighlighted(2903)).toBe(true));
    expect(isHighlighted(417)).toBe(false);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    expect(fake.maps).toHaveLength(1);
    expect(theMap().removed).toBe(false);
  });

  it("clears the highlight when selectedId goes back to null", async () => {
    const { rerender, props: p } = await renderMap({ selectedId: 417 });
    rerender(<PublicMap {...p} selectedId={null} />);
    await waitFor(() => expect(isHighlighted(417)).toBe(false));
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("a selection made before the map has loaded is applied once it loads", async () => {
    const p = props({ selectedId: null });
    const { rerender } = render(<PublicMap {...p} />);
    await waitFor(() => expect(fake.MapCtor).toHaveBeenCalled());
    rerender(<PublicMap {...p} selectedId={2903} />);
    await loadMap();
    await waitFor(() => expect(isHighlighted(2903)).toBe(true));
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("a selectedId that is not on the map highlights nothing and does not throw", async () => {
    const { rerender, props: p } = await renderMap({ selectedId: 417 });
    rerender(<PublicMap {...p} selectedId={999999999} />);
    await waitFor(() => expect(isHighlighted(417)).toBe(false));
    expect(isHighlighted(2903)).toBe(false);
  });

  it("with 0 features, changing selectedId does not throw or re-create the map", async () => {
    const { rerender, props: p } = await renderMap({ geojson: EMPTY() });
    rerender(<PublicMap {...p} selectedId={417} />);
    rerender(<PublicMap {...p} selectedId={null} />);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("removes the map when the component unmounts", async () => {
    const { unmount } = await renderMap();
    unmount();
    expect(theMap().removed).toBe(true);
  });
});

// Criterion 5 ---------------------------------------------------------------

describe("criterion 5: visible attribution names OpenStreetMap", () => {
  it("the attribution text includes OpenStreetMap", async () => {
    const { container } = await renderMap();
    const map = theMap();
    const attribution = map.options.attributionControl;
    const texts = [
      container.textContent ?? "",
      JSON.stringify(attribution ?? null),
      JSON.stringify(fake.AttributionControlCtor.mock.calls),
    ];
    expect(texts.some((t) => t.includes("OpenStreetMap"))).toBe(true);
  });

  it("the attribution is not switched off without a visible replacement", async () => {
    const { container } = await renderMap();
    const map = theMap();
    if (map.options.attributionControl === false) {
      const hasControl = fake.AttributionControlCtor.mock.calls.length > 0;
      const inPage = (container.textContent ?? "").includes("OpenStreetMap");
      expect(hasControl || inPage).toBe(true);
    }
  });

  it("is shown with 0 features too", async () => {
    const { container } = await renderMap({ geojson: EMPTY() });
    const texts = [
      container.textContent ?? "",
      JSON.stringify(theMap().options.attributionControl ?? null),
      JSON.stringify(fake.AttributionControlCtor.mock.calls),
    ];
    expect(texts.some((t) => t.includes("OpenStreetMap"))).toBe(true);
  });
});

// Criterion 6 ---------------------------------------------------------------

describe("criterion 6: an accessible note gives the number of cafes shown", () => {
  it('reads "3 cafes on the map" for 3 features', async () => {
    await renderMap();
    expect(screen.getByText(/\b3 cafes on the map\b/i)).toBeTruthy();
  });

  it('reads "No cafes to show" for 0 features, never "0 cafes"', async () => {
    const { container } = render(
      <PublicMap {...props({ geojson: EMPTY() })} />,
    );
    await waitFor(() =>
      expect(screen.getByText(/No cafes to show/i)).toBeTruthy(),
    );
    expect(container.textContent).not.toMatch(/\b0 cafes?\b/i);
  });

  it('says "1 cafe on the map" for one feature, not "1 cafes"', async () => {
    await renderMap({ geojson: toGeoJson([point(417, -73.98, 40.74)]) });
    expect(screen.getByText(/\b1 cafe on the map\b/i)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b1 cafes\b/i);
  });

  it('formats a large count with a thousands separator ("4,458 cafes on the map")', async () => {
    await renderMap({ geojson: toGeoJson(liveShapedPoints()) });
    expect(screen.getByText(/\b4,458 cafes on the map\b/i)).toBeTruthy();
  });

  it("the note follows the features when the GeoJSON changes", async () => {
    const { rerender, props: p } = await renderMap();
    rerender(<PublicMap {...p} geojson={EMPTY()} />);
    await waitFor(() =>
      expect(screen.getByText(/No cafes to show/i)).toBeTruthy(),
    );
    expect(document.body.textContent).not.toMatch(/\b3 cafes on the map\b/i);
  });

  it("the note is text in the page, outside the canvas, and not hidden from screen readers", async () => {
    const { container } = await renderMap();
    const note = screen.getByText(/\b3 cafes on the map\b/i);
    expect(container.contains(note)).toBe(true);
    expect(theMap().container.contains(note)).toBe(false);
    for (
      let el: HTMLElement | null = note;
      el !== null;
      el = el.parentElement
    ) {
      expect(el.getAttribute("aria-hidden"), el.tagName).not.toBe("true");
      expect(el.hidden, el.tagName).toBe(false);
    }
  });

  it("the note is rendered before the map library has loaded", () => {
    render(<PublicMap {...props()} />);
    expect(screen.getByText(/\b3 cafes on the map\b/i)).toBeTruthy();
  });
});

// Spec: colours come from the design tokens ---------------------------------

/** Colour-looking leaves of a paint value (a string or an expression). */
function colourLeaves(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  const leaves: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (
      typeof v === "string" &&
      (v.trim() === "" ||
        /^\s*(#|rgba?\(|hsla?\(|ok(lch|lab)\(|lch\(|lab\(|color\(|var\()/i.test(
          v,
        ))
    ) {
      leaves.push(v);
    }
  };
  walk(value);
  return leaves;
}

describe("spec: point colours are read from the design tokens", () => {
  it("every colour in the map's layers is a token value from globals.css (no var(), no empty string)", async () => {
    await renderMap({ selectedId: 417 });
    const map = theMap();
    const tokenValues = new Set(rootTokens().values());
    const colours: string[] = [];
    for (const [, paint] of map.paint) {
      for (const [name, value] of Object.entries(paint)) {
        if (name.endsWith("-color")) colours.push(...colourLeaves(value));
      }
    }
    expect(colours.length).toBeGreaterThan(0);
    for (const colour of colours) {
      expect(colour.trim(), "empty colour").not.toBe("");
      expect(colour, "MapLibre cannot read var()").not.toMatch(/var\(/);
      expect(tokenValues.has(colour.replace(/\s+/g, " ").trim()), colour).toBe(
        true,
      );
    }
  });
});
