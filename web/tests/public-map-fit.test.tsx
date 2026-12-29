// @vitest-environment jsdom
//
// Task 333, the two optional props of `PublicMap`: `fit` (criterion 1) and
// `onSelect` (criterion 2), and that nothing changes without them
// (criterion 7; the older tests of /map, public-map and the small cafe map
// check the rest and are not changed).
//
// Real data: names and positions in `helpers/cafe-map-sample.ts`, read from
// live `cafes`. Writes: none, the component only draws.
import { cleanup, render, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicMap, type PublicMapGeoJson } from "@/components/map/public-map";
import {
  EDGE_CAFES,
  ORDINARY_CAFES,
  type SampleCafe,
} from "./helpers/cafe-map-sample";
import { clickFeature, fake, loadMap, theMap } from "./helpers/fake-maplibre";
import { deepFreeze } from "./helpers/rows";
import {
  expectAllOfNyc,
  expectCentredOn,
  expectFittedTo,
  featuresOn,
  tapPin,
  viewOf,
} from "./helpers/search-map";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

type Point = [lng: number, lat: number];

const MIDTOWN: Point = [-73.9857, 40.7484];
const CROWN_HEIGHTS: Point = [-73.9442, 40.6782];
const JAMAICA: Point = [-73.7949, 40.7282];
const ASTORIA: Point = [-73.9117, 40.7753];
const HARLEM: Point = [-73.9465, 40.8116];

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

/** The new props are added by the task, so they are named here by hand. */
type Props = ComponentProps<typeof PublicMap> & {
  fit?: boolean;
  onSelect?: (id: number) => void;
};

const hrefFor = vi.fn((id: number) => `/map?cafe=${id}`);

function element(props: Partial<Props>) {
  const all: Props = {
    geojson: geo(MIDTOWN, CROWN_HEIGHTS, JAMAICA),
    selectedId: null,
    onSelectHref: hrefFor,
    ...props,
  };
  return <PublicMap {...all} />;
}

async function show(props: Partial<Props>) {
  const view = render(element(props));
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  await loadMap();
  return view;
}

beforeEach(() => {
  fake.reset();
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("criterion 1: `fit` shows the bounds of the features", () => {
  it("starts at the box of three cafes, padded, at zoom 15 or less", async () => {
    await show({ fit: true });
    expect(featuresOn(theMap())).toHaveLength(3);
    expectFittedTo(theMap(), [MIDTOWN, CROWN_HEIGHTS, JAMAICA]);
  });

  it("two others in their place: the same map moves to them", async () => {
    const view = await show({ fit: true });
    view.rerender(element({ fit: true, geojson: geo(ASTORIA, HARLEM) }));
    expectFittedTo(theMap(), [ASTORIA, HARLEM]);
    expect(featuresOn(theMap())).toHaveLength(2);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("features that change before the map has loaded are fitted too", async () => {
    const view = render(element({ fit: true }));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    view.rerender(element({ fit: true, geojson: geo(ASTORIA, HARLEM) }));
    await loadMap();
    expectFittedTo(theMap(), [ASTORIA, HARLEM]);
    expect(featuresOn(theMap())).toHaveLength(2);
  });

  it("one cafe: centres on it at zoom 15 or less, first or later", async () => {
    const view = await show({ fit: true, geojson: geo(ASTORIA) });
    expectCentredOn(theMap(), ASTORIA);
    view.rerender(element({ fit: true, geojson: geo(HARLEM) }));
    expectCentredOn(theMap(), HARLEM);
  });

  it("several cafes at one address count as one place", async () => {
    // Four live cafes share this point.
    const mall: Point = [-74.169052592685, 40.582297419955];
    await show({ fit: true, geojson: geo(mall, mall, mall, mall) });
    expectCentredOn(theMap(), mall);
  });

  it("no cafes: all of NYC, first or later, without an error", async () => {
    const view = await show({ fit: true, geojson: geo() });
    expectAllOfNyc(theMap());
    view.rerender(element({ fit: true, geojson: geo(MIDTOWN, HARLEM) }));
    expectFittedTo(theMap(), [MIDTOWN, HARLEM]);
    view.rerender(element({ fit: true, geojson: geo() }));
    expectAllOfNyc(theMap());
  });

  it("a new selection or a plain re-render does not move the map", async () => {
    const geojson = geo(MIDTOWN, CROWN_HEIGHTS);
    const view = await show({ fit: true, geojson });
    const moves = theMap().cameraCalls().length;
    view.rerender(element({ fit: true, geojson, selectedId: 417 }));
    view.rerender(element({ fit: true, geojson, selectedId: null }));
    expect(theMap().cameraCalls()).toHaveLength(moves);
  });

  it("sweep: real places, all together and in every run of three", async () => {
    const sample = [...EDGE_CAFES, ...ORDINARY_CAFES];
    const at = ([, lat, lng]: SampleCafe): Point => [lng, lat];
    const view = await show({ fit: true, geojson: geo(...sample.map(at)) });
    expectFittedTo(theMap(), sample.map(at));
    for (let i = 0; i + 3 <= sample.length; i++) {
      const three = sample.slice(i, i + 3).map(at);
      view.rerender(element({ fit: true, geojson: geo(...three) }));
      expectFittedTo(theMap(), three);
    }
  });
});

// UX check of task 333: on a narrow map the credit wraps to 40-60px and covered
// the southernmost fitted pin, so a tap on it opened nothing.
describe("the map credit never covers a fitted pin", () => {
  it("`fit`: the credit is shown under the map, not over it", async () => {
    const { container } = await show({ fit: true });
    expect(theMap().options.attributionControl).toBe(false);
    const credits = container.querySelectorAll(".maplibregl-ctrl-attrib");
    expect(credits).toHaveLength(1);
    const credit = credits[0]!;
    expect(credit.textContent).toContain("OpenFreeMap");
    expect(credit.textContent).toContain("OpenStreetMap");
    const area = theMap().options.container as HTMLElement;
    expect(area.contains(credit)).toBe(false);
    expect(
      area.compareDocumentPosition(credit) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("without `fit` the credit stays on the map", async () => {
    const { container } = await show({});
    expect(theMap().options.attributionControl).toMatchObject({
      compact: false,
    });
    expect(container.querySelector(".maplibregl-ctrl-attrib")).toBeNull();
  });
});

describe("criterion 2: `onSelect` takes the place of navigating", () => {
  it("a pin tap calls it with the id, and nothing navigates", async () => {
    const onSelect = vi.fn();
    await show({ onSelect });
    await tapPin(theMap(), 418);
    expect(onSelect.mock.calls).toEqual([[418]]);
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(hrefFor).not.toHaveBeenCalled();
  });

  it("the newest `onSelect` is called, on the same map", async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const geojson = geo(MIDTOWN);
    const view = await show({ geojson, onSelect: first });
    view.rerender(element({ geojson, onSelect: second }));
    await tapPin(theMap(), 417);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("a cluster still zooms in and selects nothing", async () => {
    const onSelect = vi.fn();
    await show({ fit: true, onSelect });
    const moves = theMap().cameraCalls().length;
    await clickFeature({
      type: "Feature",
      id: 9,
      geometry: { type: "Point", coordinates: MIDTOWN },
      properties: { cluster: true, cluster_id: 9, point_count: 3 },
    });
    await waitFor(() =>
      expect(theMap().cameraCalls().length).toBeGreaterThan(moves),
    );
    expect(onSelect).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "abc", 0, -1, 1.5])(
    "a feature with the bad id %s selects nothing",
    async (id) => {
      const onSelect = vi.fn();
      await show({ onSelect });
      await clickFeature({
        type: "Feature",
        geometry: { type: "Point", coordinates: MIDTOWN },
        properties: { id, name: "x", workFriendly: false },
      });
      expect(onSelect).not.toHaveBeenCalled();
      expect(nav.push).not.toHaveBeenCalled();
    },
  );
});

describe("criterion 7: without the new props nothing changes", () => {
  it("starts on NYC, stays there when features change, and a tap navigates", async () => {
    const view = await show({});
    expectAllOfNyc(theMap());
    view.rerender(element({ geojson: geo(ASTORIA, HARLEM) }));
    expect(theMap().cameraCalls()).toEqual([]);
    await tapPin(theMap(), 418);
    expect(nav.push).toHaveBeenCalledWith("/map?cafe=418", { scroll: false });
  });

  it("`focus` still starts at street level on its point", async () => {
    await show({ geojson: geo(ASTORIA), focus: ASTORIA });
    expect(viewOf(theMap())).toMatchObject({ center: ASTORIA, zoom: 15 });
    expect(theMap().options.cooperativeGestures).toBe(true);
  });
});
