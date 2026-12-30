// @vitest-environment jsdom
//
// Task 456, criteria 1 to 5: how cafes are drawn on the map. A single cafe is a
// white disc with a green ring and cup, drawn on a canvas from the tokens of
// the theme; the chosen cafe is a larger green pin from a source of its own, on
// top of everything; without a usable canvas both are the plain circles.
//
// Read from the fake MapLibre by `helpers/map-pins.ts`, which names no layer,
// source or image. What the tests do fix: the pins are painted on a 2D canvas
// from `document.createElement`, read back with `getImageData` and given to
// `map.addImage` while the style loads, and the disc is a round shape (`arc`,
// `ellipse` or an SVG arc). Criteria 6 and 7 need a real browser: whether the
// pins are sharp and look right cannot be seen here.
//
// Real data: `helpers/pin-sample.ts` (live places) and every mapped cafe of
// `fixtures/dataset.json`. Writes: none.
import { cleanup, render, waitFor } from "@testing-library/react";
import { readdirSync } from "node:fs";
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
import { contrastRatio } from "./helpers/contrast";
import {
  resolveVars,
  rootVariables,
  THEMES,
  type Theme,
} from "./helpers/design-css";
import {
  arriveStyle,
  CLUSTER_EXPANSION_ZOOM,
  fake,
  loadMap,
  theClusteredSource,
  theMap,
} from "./helpers/fake-maplibre";
import {
  hover,
  layersOverSelected,
  leave,
  looksOf,
  pinFeatures,
  pinLayers,
  selectedPins,
  styleProblems,
  tap,
  type CircleLook,
  type ImageLook,
  type Look,
  type PinFeature,
} from "./helpers/map-pins";
import {
  breakCanvas,
  hexOf,
  installPinCanvas,
  type CanvasFault,
} from "./helpers/pin-canvas";
import {
  AROUND_739,
  LIVE_ROWS,
  NEAR_PAIRS,
  pinsAt,
  SAME_PLACE,
  type PinRow,
} from "./helpers/pin-sample";
import { readWeb, webPath } from "./helpers/repo";
import { deepFreeze, loadFixture } from "./helpers/rows";
import { changeTheme, installMatchMedia } from "./helpers/search-map";

vi.mock("server-only", () => ({}));
vi.mock(
  "maplibre-gl",
  async () => (await import("./helpers/fake-maplibre")).maplibreModule,
);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

// The device's theme -----------------------------------------------------------

const css = readWeb("src", "app", "globals.css");
const TOKENS = [
  "--background",
  "--foreground",
  "--card",
  "--primary",
  "--primary-foreground",
] as const;
type Token = (typeof TOKENS)[number];

const tokenOf = (name: Token, theme: Theme): string =>
  hexOf(resolveVars(`var(${name})`, rootVariables(css, theme)));

const tokens = document.createElement("style");

function drawTokens(theme: Theme): void {
  const list = TOKENS.map((name) => `${name}: ${tokenOf(name, theme)};`);
  tokens.textContent = `:root { ${list.join(" ")} }`;
}

function startIn(theme: Theme): void {
  drawTokens(theme);
  installMatchMedia(1440, theme);
}

/** The device changes theme and the map's new style arrives. */
async function turn(theme: Theme): Promise<void> {
  drawTokens(theme);
  await changeTheme(theme);
  await arriveStyle();
}

// The map ------------------------------------------------------------------------

type Props = ComponentProps<typeof PublicMap>;
const hrefFor = (id: number): string => `/map?cafe=${id}`;
const CHOSEN = AROUND_739[0]!;
const NEARBY = pinsAt(AROUND_739);
const LIVE = pinsAt(LIVE_ROWS);
const at = ([, lng, lat]: PinRow): [number, number] => [lng, lat];

const element = (props: Partial<Props> = {}) => (
  <PublicMap
    geojson={NEARBY}
    selectedId={null}
    onSelectHref={hrefFor}
    {...props}
  />
);

async function show(props: Partial<Props> = {}) {
  const view = render(element(props));
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  await loadMap();
  return view;
}

const USERS: [string, Partial<Props>][] = [
  ["/map", {}],
  ["the one-cafe map (focus)", { focus: at(CHOSEN) }],
  ["the search map (fit)", { fit: true }],
  ["a full-screen map", { fullScreen: true }],
];

function fixtureCafes(): PublicMapGeoJson {
  const { points } = mapPoints(toPublicDataset(loadFixture()), {
    showAll: true,
  });
  return deepFreeze(toGeoJson(points));
}

// What the map shows ----------------------------------------------------------------

const imageIn = (looks: Look[], what: string): ImageLook => {
  const images = looks.filter((look) => look.kind === "image");
  expect(images, `${what}: images drawn`).toHaveLength(1);
  return images[0]!;
};

const circlesIn = (looks: Look[]): CircleLook[] =>
  looks.filter((look) => look.kind === "circle");

/** A cafe is the cup image, painted in the disc and ring colour of the theme. */
function expectCupPin(feature: PinFeature, theme: Theme): ImageLook {
  const name = `cafe ${String(feature.properties.id)} in ${theme}`;
  const image = imageIn(looksOf(feature), name);
  expect([...image.painting.colours].sort(), `${name}: its colours`).toEqual(
    [tokenOf("--card", theme), tokenOf("--primary", theme)].sort(),
  );
  return image;
}

function expectCupPins(theme: Theme, count = AROUND_739.length): void {
  const features = pinFeatures();
  expect(features).toHaveLength(count);
  for (const feature of features) expectCupPin(feature, theme);
  expect(styleProblems()).toEqual([]);
}

/** The plain circle of a cafe, as before this task. */
function expectPlainPins(theme: Theme, count = AROUND_739.length): void {
  const features = pinFeatures();
  expect(features).toHaveLength(count);
  for (const feature of features) {
    const looks = looksOf(feature);
    expect(looks.filter(({ kind }) => kind === "image")).toEqual([]);
    expect(circlesIn(looks), "plain circles").toEqual([
      expect.objectContaining({
        fill: tokenOf("--card", theme),
        ring: tokenOf("--primary", theme),
      }),
    ]);
  }
  expect(styleProblems()).toEqual([]);
}

/** Exactly this cafe is drawn as the chosen one, there, over all others. */
function expectChosen([id, lng, lat]: PinRow, theme: Theme): ImageLook {
  const pins = selectedPins();
  expect(pins.map((pin) => [pin.id, ...pin.at])).toEqual([[id, lng, lat]]);
  const image = imageIn(pins[0]!.looks, "the chosen cafe");
  const { colours } = image.painting;
  expect(colours, "a green pin").toContain(tokenOf("--primary", theme));
  const cup = [
    tokenOf("--card", theme),
    tokenOf("--primary-foreground", theme),
  ];
  expect(
    [...colours].some((colour) => cup.includes(colour)),
    "a light cup",
  ).toBe(true);
  for (const colour of colours) {
    expect([tokenOf("--primary", theme), ...cup]).toContain(colour);
  }
  expect(layersOverSelected(), "layers over the chosen cafe").toEqual([]);
  expect(styleProblems()).toEqual([]);
  return image;
}

function expectNoneChosen(): void {
  expect(selectedPins()).toEqual([]);
  expect(styleProblems()).toEqual([]);
}

const originalMatchMedia = window.matchMedia;
const originalRatio = window.devicePixelRatio;
const setRatio = (value: number): void => {
  Object.defineProperty(window, "devicePixelRatio", {
    configurable: true,
    writable: true,
    value,
  });
};
let removeCanvas = (): void => undefined;

beforeAll(() => {
  document.head.append(tokens);
  removeCanvas = installPinCanvas();
});
afterAll(() => {
  tokens.remove();
  removeCanvas();
});
beforeEach(() => {
  fake.reset();
  vi.clearAllMocks();
  startIn("light");
});
afterEach(() => {
  cleanup();
  breakCanvas(null);
  setRatio(originalRatio);
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Criterion 1 ----------------------------------------------------------------

describe("criterion 1: a single cafe is the cup image in the theme's colours", () => {
  describe.each(USERS)("%s", (_user, props) => {
    it.each(THEMES)("%s", async (theme) => {
      startIn(theme);
      await show(props);
      expectCupPins(theme);
    });

    it("a change of theme while open, there and back", async () => {
      await show(props);
      for (const theme of ["dark", "light", "dark"] as const) {
        await turn(theme);
        expectCupPins(theme);
      }
      expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    });
  });

  it("a change before the first style has loaded", async () => {
    render(element());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    await turn("dark");
    expectCupPins("dark");
  });

  it("two quick changes: the images are the last theme's", async () => {
    await show();
    drawTokens("dark");
    await changeTheme("dark");
    await turn("light");
    expectCupPins("light");
  });

  it("under StrictMode the map that is left has its images", async () => {
    render(<StrictMode>{element()}</StrictMode>);
    await waitFor(() =>
      expect(fake.maps.filter(({ removed }) => !removed)).toHaveLength(1),
    );
    await loadMap();
    expectCupPins("light");
  });

  it.each([1, 2])(
    "is 26 to 30px across, and sharp on a %ix screen",
    async (ratio) => {
      setRatio(ratio);
      await show();
      const image = expectCupPin(pinFeatures()[0]!, "light");
      expect(image.across).toBeGreaterThanOrEqual(26);
      expect(image.across).toBeLessThanOrEqual(30);
      expect(image.sharpness).toBeGreaterThanOrEqual(ratio);
      for (const side of [image.width, image.height]) {
        expect(side, "the disc is not cut off").toBeGreaterThanOrEqual(
          image.across,
        );
      }
    },
  );

  it("sweep: every live-sampled and fixture cafe, work friendly or not", async () => {
    const view = await show({ geojson: LIVE });
    expectCupPins("light", LIVE_ROWS.length);
    const fixture = fixtureCafes();
    expect(fixture.features.length).toBeGreaterThan(30);
    view.rerender(element({ geojson: fixture }));
    expectCupPins("light", fixture.features.length);
  });

  // An icon gives way to another by default; a circle never did.
  it("no pin and no cluster count is dropped where pins crowd", async () => {
    await show({ geojson: pinsAt(SAME_PLACE), selectedId: 83 });
    const map = theMap();
    const layoutOf = (id: string) => map.layout.get(id) ?? {};
    const always = (id: string, part: "icon" | "text") =>
      layoutOf(id)[`${part}-allow-overlap`] === true ||
      layoutOf(id)[`${part}-overlap`] === "always";
    const icons = map.layers.filter(({ id }) => "icon-image" in layoutOf(id));
    expect(icons.length, "layers with a pin image").toBeGreaterThan(0);
    for (const { id } of icons) expect(always(id, "icon"), id).toBe(true);
    const counts = map.layers.filter(({ id }) => "text-field" in layoutOf(id));
    expect(counts).toHaveLength(1);
    expect(
      always(counts[0]!.id, "text") ||
        icons.every(({ id }) => layoutOf(id)["icon-ignore-placement"] === true),
      "a count cannot be pushed out by a pin",
    ).toBe(true);
  });

  it("asks the network for nothing, also after a change of theme", async () => {
    const asked = vi.fn();
    vi.stubGlobal("fetch", asked);
    vi.stubGlobal(
      "Image",
      class {
        constructor() {
          asked("Image");
        }
      },
    );
    vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation(asked);
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(
      asked,
    );
    await show({ selectedId: 739 });
    await turn("dark");
    expectCupPins("dark");
    expect(asked).not.toHaveBeenCalled();
    expect(theMap().calls.map(({ method }) => method)).not.toContain(
      "loadImage",
    );
  });

  it("the map's source files name no image file or data URL", () => {
    const files = readdirSync(webPath("src", "components", "map"));
    expect(files).toContain("public-map.tsx");
    for (const file of files) {
      const source = readWeb("src", "components", "map", file);
      expect(source, file).not.toMatch(
        /\.(?:png|svg|webp|jpe?g|gif|avif)\b|data:image|loadImage\(/i,
      );
    }
  });
});

// Criterion 2 ----------------------------------------------------------------

const FAULTS: CanvasFault[] = [
  "no context",
  "getContext throws",
  "painting throws",
  "reading throws",
];

/** The map still works: taps, clusters, the chosen cafe and new cafes. */
async function expectWorkingMap(
  view: Awaited<ReturnType<typeof show>>,
  theme: Theme,
): Promise<void> {
  const onSelect = vi.fn();
  view.rerender(element({ onSelect, selectedId: 739 }));
  await lookAt(at(CHOSEN), 17);
  await tap({ from: at(AROUND_739[4]!) });
  expect(onSelect.mock.calls).toEqual([[1841]]);
  const [chosen, ...others] = selectedPins();
  expect(others).toEqual([]);
  expect([chosen?.id, chosen?.at]).toEqual([739, at(CHOSEN)]);
  const [circle] = circlesIn(chosen!.looks);
  expect(circle).toMatchObject({
    fill: tokenOf("--primary", theme),
    ring: tokenOf("--card", theme),
  });
  const plain = circlesIn(looksOf(pinFeatures()[1]!))[0]!;
  expect(circle!.across, "the chosen cafe is larger").toBeGreaterThan(
    plain.across,
  );
  expect(layersOverSelected()).toEqual([]);
  view.rerender(element({ geojson: LIVE, onSelect }));
  expect(theClusteredSource().data).toEqual(LIVE);
  expectNoneChosen();
}

describe("criterion 2: without the image, the plain circle", () => {
  it.each(FAULTS)("the canvas: %s", async (kind) => {
    breakCanvas(kind);
    const view = await show();
    expectPlainPins("light");
    await expectWorkingMap(view, "light");
  });

  it.each(FAULTS)("the canvas: %s, in dark after a change", async (kind) => {
    breakCanvas(kind);
    const view = await show();
    await turn("dark");
    expectPlainPins("dark");
    await expectWorkingMap(view, "dark");
  });

  it("`addImage` throws", async () => {
    const view = render(element());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    const refuse = vi.fn(() => {
      throw new RangeError("mismatched image size.");
    });
    theMap().addImage = refuse;
    await loadMap();
    expect(refuse, "the image was offered to the map").toHaveBeenCalled();
    expectPlainPins("light");
    await expectWorkingMap(view, "light");
  });

  it("only the second `addImage` throws: every cafe is still drawn", async () => {
    render(element({ selectedId: 739 }));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    const map = theMap();
    const add = map.addImage.bind(map);
    let count = 0;
    map.addImage = (...args) => {
      count += 1;
      if (count === 2) throw new Error("No room for the image");
      return add(...args);
    };
    await loadMap();
    expect(count, "images offered to the map").toBeGreaterThanOrEqual(2);
    for (const feature of pinFeatures()) {
      expect(looksOf(feature), "a cafe").not.toEqual([]);
    }
    expect(selectedPins().map(({ id }) => id)).toEqual([739]);
    expect(styleProblems()).toEqual([]);
  });

  it("a canvas that works again at the next theme gives the cup", async () => {
    breakCanvas("reading throws");
    await show();
    expectPlainPins("light");
    breakCanvas(null);
    await turn("dark");
    expectCupPins("dark");
    breakCanvas("reading throws");
    await turn("light");
    expectPlainPins("light");
  });
});

// Criterion 3 ----------------------------------------------------------------

describe("criterion 3: the chosen cafe is always drawn, on top", () => {
  // Clusters are made inside MapLibre from the clustered source. Whatever has a
  // source of its own is drawn also while the clustered one hides it.
  describe.each(USERS)("%s", (_user, props) => {
    it.each(THEMES)("from the start, in %s", async (theme) => {
      startIn(theme);
      await show({ ...props, selectedId: 739 });
      expectChosen(CHOSEN, theme);
    });
  });

  it("is larger than the other pins", async () => {
    await show({ selectedId: 739 });
    const chosen = expectChosen(CHOSEN, "light");
    const other = expectCupPin(pinFeatures()[1]!, "light");
    expect(chosen.name).not.toBe(other.name);
    expect(chosen.across).toBeGreaterThan(other.across);
  });

  it("changing the id moves it, clearing the id removes it", async () => {
    const view = await show({ selectedId: 739 });
    view.rerender(element({ selectedId: 2337 }));
    expectChosen(AROUND_739[1]!, "light");
    view.rerender(element({ selectedId: null }));
    expectNoneChosen();
    view.rerender(element({ selectedId: 1363 }));
    expectChosen(AROUND_739.at(-1)!, "light");
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
  });

  it("chosen before the map has loaded", async () => {
    const view = render(element());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    view.rerender(element({ selectedId: 739 }));
    await loadMap();
    expectChosen(CHOSEN, "light");
  });

  it("survives changes of theme", async () => {
    await show({ selectedId: 739 });
    for (const theme of ["dark", "light"] as const) {
      await turn(theme);
      expectChosen(CHOSEN, theme);
    }
  });

  it.each([
    ["another cafe", 2337, AROUND_739[1]!],
    ["none", null, null],
  ] as const)(
    "chosen while the new style loads: %s",
    async (_what, selectedId, row) => {
      const view = await show({ selectedId: 739 });
      drawTokens("dark");
      await changeTheme("dark");
      view.rerender(element({ selectedId }));
      await arriveStyle();
      if (row === null) expectNoneChosen();
      else expectChosen(row, "dark");
    },
  );

  it("survives new points, and follows the cafe when it moves", async () => {
    const view = await show({ selectedId: 739 });
    view.rerender(element({ selectedId: 739, geojson: LIVE }));
    expectChosen(CHOSEN, "light");
    const moved: PinRow = [739, -73.95, 40.7];
    view.rerender(element({ selectedId: 739, geojson: pinsAt([moved]) }));
    expectChosen(moved, "light");
  });

  it("goes when its cafe leaves the points and returns with it", async () => {
    const view = await show({ selectedId: 739 });
    const without = pinsAt(AROUND_739.slice(1));
    view.rerender(element({ selectedId: 739, geojson: without }));
    expectNoneChosen();
    view.rerender(element({ selectedId: 739, geojson: pinsAt([]) }));
    expectNoneChosen();
    view.rerender(element({ selectedId: 739, geojson: NEARBY }));
    expectChosen(CHOSEN, "light");
  });

  it("points that change while the new style loads", async () => {
    const view = await show({ selectedId: 739 });
    drawTokens("dark");
    await changeTheme("dark");
    const moved: PinRow = [739, -73.95, 40.7];
    view.rerender(element({ selectedId: 739, geojson: pinsAt([moved]) }));
    await arriveStyle();
    expectChosen(moved, "dark");
  });

  // 73 and 7390 are a part of, and longer than, the id 739 on the map.
  it.each([0, -1, 73, 7390, 739.5, NaN, Infinity, 999999999])(
    "an id that is not in the points draws nothing: %s",
    async (selectedId) => {
      const view = await show({ selectedId });
      expectNoneChosen();
      view.rerender(element({ selectedId: 739 }));
      expectChosen(CHOSEN, "light");
      view.rerender(element({ selectedId }));
      expectNoneChosen();
      await turn("dark");
      expectNoneChosen();
    },
  );

  it("no cafes at all", async () => {
    await show({ geojson: pinsAt([]), selectedId: 739 });
    expectNoneChosen();
    expect(pinFeatures()).toEqual([]);
  });

  it("the cafes it gets stay in the clustered source, unchanged", async () => {
    await show({ selectedId: 739 });
    expect(theClusteredSource().data).toEqual(NEARBY);
  });

  it("sweep: every live-sampled and fixture cafe, each drawn alone", async () => {
    const fixture = fixtureCafes();
    const view = await show({ geojson: LIVE });
    for (const geojson of [LIVE, fixture]) {
      for (const { geometry, properties } of geojson.features) {
        view.rerender(element({ geojson, selectedId: properties.id }));
        expectChosen([properties.id, ...geometry.coordinates], "light");
      }
    }
  });
});

// Criterion 4 ----------------------------------------------------------------

/** Puts the map there without counting it as a move of the component. */
async function lookAt(center: [number, number], zoom: number): Promise<void> {
  const map = theMap();
  map.jumpTo({ center, zoom });
  await Promise.resolve();
}

/** Two cafes this many px apart at zoom 17, the first at 739's place. */
async function apart(px: number): Promise<[PinRow, PinRow]> {
  const [, lng, lat] = CHOSEN;
  const step = (px * 360) / (512 * 2 ** 17);
  return [
    [101, lng, lat],
    [202, lng + step, lat],
  ];
}

const cluster = (row: PinRow, ids: number[]) => ({
  feature: {
    type: "Feature",
    geometry: { type: "Point", coordinates: at(row) },
    properties: {
      cluster: true,
      cluster_id: 9,
      point_count: ids.length,
      point_count_abbreviated: String(ids.length),
    },
  },
  ids,
});

const moves = () => theMap().cameraCalls().length;

describe("criterion 4: a tap does what it did before", () => {
  const LONE = pinsAt([CHOSEN]);

  it.each(["light", "dark"] as const)(
    "a tap on a lone pin selects it once, in %s",
    async (theme) => {
      const onSelect = vi.fn();
      await show({ geojson: LONE, onSelect });
      if (theme === "dark") await turn("dark");
      await lookAt(at(CHOSEN), 17);
      const before = moves();
      await tap({ from: at(CHOSEN) });
      expect(onSelect.mock.calls).toEqual([[739]]);
      expect(nav.push).not.toHaveBeenCalled();
      expect(moves()).toBe(before);
    },
  );

  it("without `onSelect` it goes to the cafe's address once", async () => {
    await show({ geojson: LONE });
    await lookAt(at(CHOSEN), 17);
    await tap({ from: at(CHOSEN) });
    expect(nav.push.mock.calls).toEqual([[hrefFor(739), { scroll: false }]]);
  });

  // 44px across: a finger may land up to 22px from the centre.
  it.each([
    [20, 0],
    [-21.5, 0],
    [0, 21.5],
    [0, -21.5],
    [14, 14],
    [-14, -14],
  ])("a lone pin is hit %i, %ipx from its centre", async (dx, dy) => {
    const onSelect = vi.fn();
    await show({ geojson: LONE, onSelect });
    await lookAt(at(CHOSEN), 17);
    await tap({ from: at(CHOSEN), dx, dy });
    expect(onSelect.mock.calls).toEqual([[739]]);
  });

  it("the plain circle of a map without images is as easy to hit", async () => {
    breakCanvas("no context");
    const onSelect = vi.fn();
    await show({ geojson: LONE, onSelect });
    await lookAt(at(CHOSEN), 17);
    await tap({ from: at(CHOSEN), dx: 20 });
    expect(onSelect.mock.calls).toEqual([[739]]);
  });

  it("a tap 40px away hits nothing", async () => {
    const onSelect = vi.fn();
    await show({ geojson: LONE, onSelect });
    await lookAt(at(CHOSEN), 17);
    for (const [dx, dy] of [
      [40, 0],
      [0, 40],
      [0, -40],
    ] as const) {
      await tap({ from: at(CHOSEN), dx, dy });
    }
    expect(onSelect).not.toHaveBeenCalled();
  });

  // The larger tap area must not take the tap from the pin under the finger.
  describe.each([34, 24, 18])("two pins %ipx apart", (px) => {
    it.each([
      ["listed first", false],
      ["listed last", true],
    ])(
      "a tap on the middle of each opens that one: %s",
      async (_how, turned) => {
        const rows = await apart(px);
        const onSelect = vi.fn();
        const geojson = pinsAt(turned ? [...rows].reverse() : rows);
        await show({ geojson, onSelect });
        await lookAt(at(CHOSEN), 17);
        for (const row of rows) {
          onSelect.mockClear();
          await tap({ from: at(row) });
          expect(onSelect.mock.calls, `cafe ${row[0]}`).toEqual([[row[0]]]);
        }
      },
    );
  });

  it.each([
    ["the same place", SAME_PLACE],
    ["0.3 m apart", NEAR_PAIRS[0]!],
    ["8 m apart", NEAR_PAIRS[1]!],
  ])("live cafes at %s: one tap opens one of them", async (_what, rows) => {
    const onSelect = vi.fn();
    await show({ geojson: pinsAt(rows), onSelect });
    await lookAt(at(rows[0]!), 17);
    await tap({ from: at(rows[0]!) });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(rows.map(([id]) => id)).toContain(onSelect.mock.calls[0]![0]);
  });

  it.each([
    ["with", true],
    ["without", false],
  ])("a tap on the chosen pin, %s images, selects it once", async (_w, ok) => {
    if (!ok) breakCanvas("no context");
    const onSelect = vi.fn();
    await show({ geojson: LONE, selectedId: 739, onSelect });
    expect(selectedPins(), "the chosen pin").toHaveLength(1);
    await lookAt(at(CHOSEN), 17);
    // Just above the place: on the pin, whether a disc or a drop.
    await tap({ from: at(CHOSEN), dy: -8 });
    expect(onSelect.mock.calls).toEqual([[739]]);
  });

  it("the chosen pin inside a cluster: selected, and the map stays", async () => {
    const onSelect = vi.fn();
    await show({ selectedId: 739, onSelect });
    await lookAt(at(CHOSEN), 12);
    const before = moves();
    const ids = AROUND_739.map(([id]) => id);
    await tap({
      from: at(CHOSEN),
      dy: -6,
      clusters: [cluster(CHOSEN, ids)],
    });
    expect(onSelect.mock.calls).toEqual([[739]]);
    expect(moves()).toBe(before);
    expect(theClusteredSource().expansionRequests).toEqual([]);
  });

  it("the chosen pin over a neighbour: the chosen one, not the neighbour", async () => {
    const [chosen, other] = await apart(10);
    const onSelect = vi.fn();
    const geojson = pinsAt([chosen, other]);
    await show({ geojson, selectedId: chosen[0], onSelect });
    await lookAt(at(CHOSEN), 17);
    await tap({ from: at(chosen), dy: -8 });
    expect(onSelect.mock.calls).toEqual([[chosen[0]]]);
  });

  it("a tap on a cluster zooms in once and selects nothing", async () => {
    const onSelect = vi.fn();
    await show({ onSelect });
    await turn("dark");
    await lookAt(at(CHOSEN), 12);
    const before = moves();
    const ids = AROUND_739.map(([id]) => id);
    await tap({ from: at(CHOSEN), dx: 10, clusters: [cluster(CHOSEN, ids)] });
    const after = theMap().cameraCalls().slice(before);
    expect(after).toHaveLength(1);
    expect(after[0]!.args[0]).toMatchObject({
      center: at(CHOSEN),
      zoom: CLUSTER_EXPANSION_ZOOM,
    });
    expect(theClusteredSource().expansionRequests).toEqual([9]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("the mouse shows a hand over a pin and over the chosen one", async () => {
    await show({ selectedId: 739 });
    await lookAt(at(CHOSEN), 17);
    const { style } = theMap().canvas;
    for (const place of [
      { from: at(AROUND_739[4]!) },
      { from: at(CHOSEN), dy: -8 },
    ]) {
      await hover(place);
      expect(style.cursor).toBe("pointer");
      await leave(place);
      expect(style.cursor).toBe("");
    }
  });

  it("on the one-cafe map a tap goes nowhere and there is no hand", async () => {
    await show({ geojson: LONE, focus: at(CHOSEN), selectedId: 739 });
    expect(selectedPins(), "the chosen pin").toHaveLength(1);
    await lookAt(at(CHOSEN), 17);
    const before = moves();
    await tap({ from: at(CHOSEN), dy: -8 });
    await hover({ from: at(CHOSEN), dy: -8 });
    expect(nav.push).not.toHaveBeenCalled();
    expect(theMap().canvas.style.cursor).toBe("");
    expect(moves()).toBe(before);
  });
});

// Criterion 5 ----------------------------------------------------------------

describe("criterion 5: ring, cup and count can be seen in both themes", () => {
  it.each(THEMES)("%s: at least 3:1", (theme) => {
    for (const [on, under] of [
      ["--primary", "--card"],
      ["--primary-foreground", "--primary"],
    ] as const) {
      expect(
        contrastRatio(tokenOf(on, theme), tokenOf(under, theme)),
        `${on} on ${under}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(THEMES)(
    "%s: a cluster is green with a legible count",
    async (theme) => {
      startIn(theme);
      await show();
      const paints = [...theMap().paint];
      const isPin = new Set(pinLayers().map(({ id }) => id));
      const count = paints.find(([, paint]) => "text-color" in paint)?.[1];
      const disc = paints.find(
        ([id, paint]) => "circle-color" in paint && !isPin.has(id),
      )?.[1];
      const [text, ground] = [
        hexOf(count?.["text-color"]),
        hexOf(disc?.["circle-color"]),
      ];
      expect(ground).toBe(tokenOf("--primary", theme));
      expect(contrastRatio(text, ground)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

// The spec's documentation ----------------------------------------------------

describe("DESIGN.md, Maps, says how cafes are drawn", () => {
  it("names the cup, the tokens and the chosen cafe's own source", () => {
    const maps = /### Maps\n([\s\S]*?)\n### /.exec(readWeb("DESIGN.md"))?.[1];
    const text = (maps ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(/\bcup\b/i);
    expect(text).toMatch(/`--card`/);
    expect(text).toMatch(/`--primary`/);
    expect(text).toMatch(/own source/i);
    expect(text).toMatch(/44px/);
  });
});
