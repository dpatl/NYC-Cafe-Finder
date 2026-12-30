// @vitest-environment jsdom
//
// Task 173, UX review in real Chromium (Playwright): four failures the jsdom
// acceptance tests could not see, each pinned here with the fake map.
//
// 1. The worker: MapLibre derives its worker URL from `import.meta.url`,
//    which the Next bundle rewrites, so the worker 404s. The component must
//    call `setWorkerUrl` with the pinned package's worker before the map.
// 2. Colours: the browser returns the oklch tokens as `lab(...)`, which
//    MapLibre rejects, dropping every cafe layer. With a 2D canvas the
//    component hands MapLibre `rgba(...)`; a token that is not a colour costs
//    only that colour, never the layer, and nothing filters a missing layer.
// 3. Glyphs: the cluster count needs a font the OpenFreeMap glyph server has.
// 4. No WebGL: the constructor throws; the component shows a message and the
//    count note instead of falling into the error boundary.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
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
import { fake, loadMap, theMap } from "./helpers/fake-maplibre";
import { pinLayers, selectedLayers } from "./helpers/map-pins";
import { webPath } from "./helpers/repo";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

// The tokens the component reads, set on the document as the page does.
const TOKENS: Record<string, string> = {
  "--primary": "oklch(0.62 0.24 20)",
  "--primary-foreground": "oklch(0.99 0.01 90)",
  "--card": "oklch(0.86 0.12 190)",
};

/** What the stub canvas reads back for each painted value: [r, g, b, a]. */
const PIXELS: Record<string, [number, number, number, number]> = {
  [TOKENS["--primary"] ?? ""]: [231, 30, 74, 255],
  [TOKENS["--primary-foreground"] ?? ""]: [254, 251, 240, 255],
  [TOKENS["--card"] ?? ""]: [28, 24, 48, 128],
};

const RGBA = /^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (0|1|0?\.\d+)\)$/;

const geojson = (): PublicMapGeoJson => ({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-73.9857, 40.7484] },
      properties: { id: 417, name: "Cafe 417", workFriendly: true },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-73.9442, 40.6782] },
      properties: { id: 2903, name: "Cafe 2903", workFriendly: false },
    },
  ],
});

const originalGetContext = HTMLCanvasElement.prototype.getContext;
let painted: string[] = [];

beforeAll(() => {
  for (const [name, value] of Object.entries(TOKENS)) {
    document.documentElement.style.setProperty(name, value);
  }
  // A 2D canvas like the browser's: paints the last fillStyle, reads it back.
  HTMLCanvasElement.prototype.getContext = function getContext(
    this: HTMLCanvasElement,
    kind: string,
  ) {
    if (kind !== "2d") return null;
    let fill = "";
    return {
      set fillStyle(value: string) {
        fill = value;
      },
      get fillStyle() {
        return fill;
      },
      clearRect: () => undefined,
      fillRect: () => {
        painted.push(fill);
      },
      getImageData: () => ({
        data: Uint8ClampedArray.from(PIXELS[fill] ?? [0, 0, 0, 0]),
      }),
    };
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

afterAll(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

beforeEach(() => {
  fake.reset();
  painted = [];
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderMap(selectedId: number | null = 417) {
  render(
    <PublicMap
      geojson={geojson()}
      selectedId={selectedId}
      onSelectHref={(id) => `/map?cafe=${id}`}
    />,
  );
  await waitFor(() => expect(fake.MapCtor).toHaveBeenCalled());
  await loadMap();
}

function colourPaint(): [string, string, unknown][] {
  return [...theMap().paint].flatMap(([layer, paint]) =>
    Object.entries(paint)
      .filter(([name]) => name.endsWith("-color"))
      .map(([name, value]): [string, string, unknown] => [layer, name, value]),
  );
}

describe("UX 1: the worker URL points at the pinned package's worker", () => {
  it("calls setWorkerUrl before creating the map", async () => {
    await renderMap();
    expect(fake.setWorkerUrl).toHaveBeenCalled();
    const [workerOrder] = fake.setWorkerUrl.mock.invocationCallOrder;
    const [mapOrder] = fake.MapCtor.mock.invocationCallOrder;
    expect(workerOrder).toBeLessThan(mapOrder ?? 0);
  });

  it("names the production worker of maplibre-gl, not the page URL", async () => {
    await renderMap();
    const url = fake.setWorkerUrl.mock.calls.at(-1)?.[0] ?? "";
    expect(url).toMatch(/maplibre-gl\/dist\/maplibre-gl-worker\.mjs$/);
    expect(url).not.toBe(window.location.href);
  });

  it("the referenced worker ships in the installed package", () => {
    const worker = webPath(
      "node_modules",
      "maplibre-gl",
      "dist",
      "maplibre-gl-worker.mjs",
    );
    expect(existsSync(worker)).toBe(true);
    const pkg = JSON.parse(
      readFileSync(
        webPath("node_modules", "maplibre-gl", "package.json"),
        "utf8",
      ),
    ) as { version: string };
    expect(readFileSync(worker, "utf8")).toContain(`v${pkg.version}`);
  });
});

describe("UX 2: colours reach MapLibre as rgba, and no layer is lost", () => {
  it("converts every token colour to rgba through the canvas", async () => {
    await renderMap();
    const colours = colourPaint();
    expect(colours.length).toBeGreaterThan(0);
    for (const [layer, name, value] of colours) {
      expect(String(value), `${layer} ${name}`).toMatch(RGBA);
    }
    for (const token of Object.values(TOKENS)) {
      expect(painted).toContain(token);
    }
  });

  it("gives the exact pixel the canvas read, alpha as 0..1", async () => {
    await renderMap();
    const values = colourPaint().map(([, , v]) => v);
    expect(values).toContain("rgba(231, 30, 74, 1)");
    expect(values).toContain("rgba(28, 24, 48, 0.502)");
  });

  it("a token that is not a colour drops only that colour, never the layer", async () => {
    const supports = CSS.supports.bind(CSS);
    vi.spyOn(CSS, "supports").mockImplementation(
      (property: string, value?: string) =>
        value === TOKENS["--card"] ? false : supports(property, value ?? ""),
    );
    await renderMap();
    // This stub cannot paint a pin, so both are plain circles (task 456).
    expect(pinLayers().map(({ type }) => type)).toContain("circle");
    const selected = selectedLayers().find(
      ({ paint }) => paint?.["circle-color"] !== undefined,
    );
    expect(selected).toBeDefined();
    // The selected cafe is a primary disc with a card ring (task 411).
    expect(selected?.paint?.["circle-stroke-color"]).toBeUndefined();
    expect(selected?.paint?.["circle-color"]).toMatch(RGBA);
  });

  it("never filters a layer MapLibre did not keep", async () => {
    const view = render(
      <PublicMap
        geojson={geojson()}
        selectedId={417}
        onSelectHref={(id) => `/map?cafe=${id}`}
      />,
    );
    await waitFor(() => expect(fake.MapCtor).toHaveBeenCalled());
    const map = theMap();
    // MapLibre rejects a layer with an error event and keeps no layer.
    const addLayer = map.addLayer.bind(map);
    map.addLayer = (layer, beforeId) =>
      layer.type === "circle" &&
      map.sources.get(String(layer.source))?.spec.cluster !== true
        ? map
        : addLayer(layer, beforeId);
    await loadMap(map);
    view.rerender(
      <PublicMap
        geojson={geojson()}
        selectedId={2903}
        onSelectHref={(id) => `/map?cafe=${id}`}
      />,
    );
    expect(map.styleErrors).toEqual([]);
    const filtered = map.calls
      .filter((c) => c.method === "setFilter")
      .map((c) => c.args[0]);
    for (const id of filtered) {
      expect(map.getLayer(String(id)), String(id)).toBeDefined();
    }
  });
});

describe("UX 3: the cluster count uses a font the glyph server has", () => {
  it('every symbol layer sets text-font ["Noto Sans Regular"]', async () => {
    await renderMap();
    const symbols = theMap().layers.filter((l) => l.type === "symbol");
    expect(symbols.length).toBeGreaterThan(0);
    for (const layer of symbols) {
      expect(layer.layout?.["text-font"], layer.id).toEqual([
        "Noto Sans Regular",
      ]);
    }
  });
});

describe("UX 4: without WebGL the map says so and the page keeps working", () => {
  it("shows the message and the count note instead of throwing", async () => {
    fake.constructorError = new Error(
      "Failed to initialize WebGL: GPUInitializationError",
    );
    render(
      <PublicMap
        geojson={geojson()}
        selectedId={null}
        onSelectHref={(id) => `/map?cafe=${id}`}
      />,
    );
    expect(
      await screen.findByText(
        "The map needs WebGL, which this browser does not have.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("2 cafes on the map")).toBeTruthy();
  });

  it("changing props after the failure does not throw", async () => {
    fake.constructorError = new Error("no WebGL");
    const view = render(
      <PublicMap
        geojson={geojson()}
        selectedId={null}
        onSelectHref={(id) => `/map?cafe=${id}`}
      />,
    );
    await screen.findByRole("status");
    view.rerender(
      <PublicMap
        geojson={{ type: "FeatureCollection", features: [] }}
        selectedId={417}
        onSelectHref={(id) => `/map?cafe=${id}`}
      />,
    );
    expect(screen.getByText("No cafes to show")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/needs WebGL/);
  });
});
