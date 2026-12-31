// @vitest-environment jsdom
//
// Task 465, criteria 1 to 6 and 8: the map around an open cafe. With the opt-in
// prop `focusSelected` the chosen cafe has a see-through green ring and its name
// under its pin, and the other single cafes are small dots. In the app:
// `open-cafe-map-app.test.tsx`.
//
// Read from the fake MapLibre by `helpers/open-cafe-map.ts` and
// `helpers/map-pins.ts`, which name no layer, source or image. What the tests do
// fix: the prop's name, a circle layer for the ring, and a symbol layer's text
// (not an HTML marker) for the name. What it looks like, whether the font comes
// and what covers what need a real browser (criterion 7).
//
// Real data: `helpers/cafe-names.ts` (live names) and `helpers/pin-sample.ts`
// (live places). Writes: none.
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
import { MapView } from "@/components/map/map-view";
import { PublicMap, type PublicMapGeoJson } from "@/components/map/public-map";
import { LONGEST, namedPins, NAMED_ROWS } from "./helpers/cafe-names";
import { contrastRatio, isHex6 } from "./helpers/contrast";
import {
  resolveVars,
  rootVariables,
  THEMES,
  type Theme,
} from "./helpers/design-css";
import {
  arriveStyle,
  fake,
  loadMap,
  theClusteredSource,
  theMap,
} from "./helpers/fake-maplibre";
import {
  hover,
  leave,
  looksOf,
  pinFeatures,
  selectedPins,
  styleProblems,
  tap,
  type Look,
} from "./helpers/map-pins";
import {
  clusterLayers,
  isAlwaysDrawn,
  namesOn,
  pictureOf,
  ringsOn,
  type NameLabel,
} from "./helpers/open-cafe-map";
import {
  breakCanvas,
  hexOf,
  installPinCanvas,
  type CanvasFault,
} from "./helpers/pin-canvas";
import {
  AROUND_739,
  pinsAt,
  SAME_PLACE,
  type PinRow,
} from "./helpers/pin-sample";
import { readWeb } from "./helpers/repo";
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

/** Every token that is a plain colour, so the component may pick any. */
function coloursOf(theme: Theme): Map<string, string> {
  const variables = rootVariables(css, theme);
  return new Map(
    [...variables]
      .map(([name, value]) => [name, resolveVars(value, variables)] as const)
      .filter(([, value]) => isHex6(value))
      .map(([name, value]) => [name, hexOf(value)]),
  );
}
const COLOURS = { light: coloursOf("light"), dark: coloursOf("dark") };
const primary = (theme: Theme): string => COLOURS[theme].get("--primary")!;

const tokens = document.createElement("style");

function drawTokens(theme: Theme): void {
  const list = [...COLOURS[theme]].map(([name, value]) => `${name}: ${value};`);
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
const NEARBY = pinsAt(AROUND_739);
const LIVE = namedPins(NAMED_ROWS);
const CHOSEN = AROUND_739[0]!;
const NEIGHBOUR = AROUND_739[1]!;
const at = ([, lng, lat]: PinRow): [number, number] => [lng, lat];

const element = (props: Partial<Props> = {}) => (
  <PublicMap
    geojson={NEARBY}
    selectedId={null}
    onSelectHref={(id) => `/cafes/${id}`}
    fullScreen
    focusSelected
    {...props}
  />
);

async function show(props: Partial<Props> = {}) {
  const view = render(element(props));
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  await loadMap();
  return view;
}

/** One cafe with this name, chosen. */
const named = (name: string): PublicMapGeoJson => ({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: at(CHOSEN) },
      properties: { id: 739, name, workFriendly: true },
    },
  ],
});

// What the map shows ----------------------------------------------------------------

const widest = (looks: Look[]): Look =>
  [...looks].sort((one, other) => other.across - one.across)[0]!;

/** The colours a look is made of. */
const coloursIn = (look: Look): string[] =>
  look.kind === "image"
    ? [...look.painting.colours]
    : [look.fill, look.ring].filter((c): c is string => c !== null);

/** A see-through green disc at the cafe, larger than its pin and under it. */
function expectRing(place: [number, number], theme: Theme): void {
  const rings = ringsOn();
  expect(rings.map((ring) => ring.at)).toEqual([place]);
  const [ring] = rings;
  expect(ring!.colour).toBe(primary(theme));
  const order = theMap().layers.map(({ id }) => id);
  const [pin] = selectedPins();
  const solid = pin!.looks.filter((look) => look.layer !== ring!.layer);
  expect(solid, "the pin itself").toHaveLength(1);
  expect(ring!.across, "wider than the pin").toBeGreaterThan(solid[0]!.across);
  expect(
    order.indexOf(ring!.layer),
    "the ring lies under the pin",
  ).toBeLessThan(order.indexOf(solid[0]!.layer));
  // Clusters and dots do not cover the pin.
  const others = [
    ...clusterLayers().map((layer) => (layer as { id: string }).id),
    ...pinFeatures().flatMap((f) => looksOf(f).map(({ layer }) => layer)),
  ];
  for (const other of others) {
    expect(order.indexOf(other), other).toBeLessThan(
      order.indexOf(solid[0]!.layer),
    );
  }
}

/** The one name on the map, at the cafe, over all that can come over it. */
function expectName(place: [number, number], text: string): NameLabel {
  const names = namesOn();
  expect(names.map((name) => [name.text, name.at])).toEqual([[text, place]]);
  const [name] = names;
  expect(name!.clustered, "a cluster would hide the name").toBe(false);
  expect(name!.transform).toBe("none");
  expect(isAlwaysDrawn(name!.layer, "text"), "over other labels").toBe(true);
  const order = theMap().layers.map(({ id }) => id);
  for (const layer of clusterLayers() as { id: string }[]) {
    expect(order.indexOf(layer.id), layer.id).toBeLessThan(
      order.indexOf(name!.layer),
    );
  }
  return name!;
}

/** Every single cafe but the open one is a small dot with a green ring. */
function expectDots(openId: number, theme: Theme, count: number): void {
  const others = pinFeatures().filter(({ properties }) => {
    return properties.id !== openId;
  });
  expect(others).toHaveLength(count);
  for (const feature of others) {
    const what = `cafe ${String(feature.properties.id)} in ${theme}`;
    const looks = looksOf(feature);
    expect(looks, what).not.toEqual([]);
    const disc = widest(looks);
    // "about 16px"; the discs of b-cafe are 18.5px across.
    expect(disc.across, what).toBeGreaterThanOrEqual(14);
    expect(disc.across, what).toBeLessThanOrEqual(20);
    const colours = coloursIn(disc);
    expect(colours, what).toContain(primary(theme));
    const fills = colours.filter((colour) => colour !== primary(theme));
    expect(fills.length, `${what}: a ring around another colour`).toBe(1);
    expect([...COLOURS[theme].values()], what).toContain(fills[0]);
    expect(
      contrastRatio(primary(theme), fills[0]!),
      `${what}: ring on fill`,
    ).toBeGreaterThanOrEqual(3);
    for (const look of looks) {
      if (look.kind !== "image") continue;
      expect(isAlwaysDrawn(look.layer, "icon"), `${what}: dropped`).toBe(true);
    }
  }
}

/** All of the open look, for one of the rows around 739. */
function expectOpen(row: PinRow, theme: Theme, count = AROUND_739.length - 1) {
  expect(selectedPins().map(({ id }) => id)).toEqual([row[0]]);
  expectRing(at(row), theme);
  const name = expectName(at(row), `Cafe ${row[0]}`);
  expectReadable(name, theme);
  expectDots(row[0], theme, count);
  expect(styleProblems()).toEqual([]);
}

/** Text and outline are tokens of this theme, with enough contrast. */
function expectReadable(name: NameLabel, theme: Theme): void {
  const known = [...COLOURS[theme].values()];
  for (const colour of [name.colour, name.outline]) {
    expect(known, `a token in ${theme}`).toContain(hexOf(colour));
    expect(colour, "see-through").not.toMatch(/^rgba\(.*, ?0?\.\d+\)$/);
  }
  expect(name.outlineWidth).toBeGreaterThanOrEqual(1);
  expect(
    contrastRatio(hexOf(name.colour), hexOf(name.outline)),
    `the name on its outline in ${theme}`,
  ).toBeGreaterThanOrEqual(4.5);
}

/** The look of 456: the cup pins, and neither ring nor name. */
function expectNormal(count = AROUND_739.length): void {
  expect(ringsOn()).toEqual([]);
  expect(namesOn()).toEqual([]);
  expect(selectedPins()).toEqual([]);
  const features = pinFeatures();
  expect(features).toHaveLength(count);
  for (const feature of features) {
    const looks = looksOf(feature);
    expect(looks).toHaveLength(1);
    expect(looks[0]!.across).toBeGreaterThanOrEqual(26);
  }
  expect(styleProblems()).toEqual([]);
}

const moves = () => theMap().cameraCalls().length;

const originalMatchMedia = window.matchMedia;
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
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Criterion 1 ----------------------------------------------------------------

describe("criterion 1: without the prop nothing changes", () => {
  it.each([
    ["not given", undefined],
    ["false", false],
  ])(
    "%s: no ring, no name, no dots, also after a change of theme",
    async (_how, focusSelected) => {
      await show({ focusSelected });
      const before = pictureOf().cafes;
      cleanup();
      fake.reset();
      await show({ focusSelected, selectedId: 739 });
      expect(selectedPins().map(({ id }) => id)).toEqual([739]);
      for (const theme of [null, "dark", "light"] as const) {
        if (theme !== null) await turn(theme);
        expect(ringsOn()).toEqual([]);
        expect(namesOn()).toEqual([]);
      }
      expect(pictureOf().cafes).toEqual(before);
    },
  );

  it("`/map`'s own map view has the pins as before", async () => {
    render(<MapView geojson={NEARBY} selectedId={739} selectHrefBase="/map" />);
    await waitFor(() => expect(fake.maps).toHaveLength(1), { timeout: 5000 });
    await loadMap();
    expect(selectedPins().map(({ id }) => id)).toEqual([739]);
    expect(ringsOn()).toEqual([]);
    expect(namesOn()).toEqual([]);
    for (const feature of pinFeatures()) {
      expect(widest(looksOf(feature)).across).toBeGreaterThanOrEqual(26);
    }
  });
});

// Criterion 2 ----------------------------------------------------------------

describe("criterion 2: ring, name and dots while a cafe is open", () => {
  it.each(THEMES)("open from the start, in %s", async (theme) => {
    startIn(theme);
    await show({ selectedId: 739 });
    expectOpen(CHOSEN, theme);
  });

  it("with the prop but no cafe open: the normal look", async () => {
    await show();
    expectNormal();
  });

  it("opening and clearing brings back exactly what was drawn", async () => {
    const view = await show();
    const before = pictureOf();
    for (const row of [CHOSEN, NEIGHBOUR]) {
      view.rerender(element({ selectedId: row[0] }));
      expectOpen(row, "light");
      view.rerender(element());
      expect(pictureOf()).toEqual(before);
      expectNormal();
    }
  });

  it("chosen before the map has loaded", async () => {
    const view = render(element());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    view.rerender(element({ selectedId: 739 }));
    await loadMap();
    expectOpen(CHOSEN, "light");
  });

  it("closed before the map has loaded", async () => {
    const view = render(element({ selectedId: 739 }));
    await waitFor(() => expect(fake.maps).toHaveLength(1));
    view.rerender(element());
    await loadMap();
    expectNormal();
  });

  it("under StrictMode", async () => {
    render(<StrictMode>{element({ selectedId: 739 })}</StrictMode>);
    await waitFor(() =>
      expect(fake.maps.filter(({ removed }) => !removed)).toHaveLength(1),
    );
    await loadMap();
    expectOpen(CHOSEN, "light");
  });

  // A cafe without coordinates is not in the points. 73 and 7390 are a part of,
  // and longer than, an id on the map.
  it.each([163, 73, 7390, 0, -1, 739.5, NaN])(
    "an id without a place leaves the normal look: %s",
    async (selectedId) => {
      const view = await show({ selectedId });
      expectNormal();
      view.rerender(element({ selectedId: 739 }));
      expectOpen(CHOSEN, "light");
      view.rerender(element({ selectedId }));
      expectNormal();
      await turn("dark");
      expectNormal();
    },
  );

  it("follows the points: its cafe goes, returns, moves and is renamed", async () => {
    const view = await show({ selectedId: 739 });
    const without = pinsAt(AROUND_739.slice(1));
    view.rerender(element({ selectedId: 739, geojson: without }));
    expectNormal(AROUND_739.length - 1);
    view.rerender(element({ selectedId: 739 }));
    expectOpen(CHOSEN, "light");
    const moved: PinRow = [739, -73.95, 40.7];
    const rows = [moved, ...AROUND_739.slice(1, 4)];
    view.rerender(element({ selectedId: 739, geojson: pinsAt(rows) }));
    expectOpen(moved, "light", 3);
    view.rerender(element({ selectedId: 739, geojson: named("New name") }));
    expectName(at(CHOSEN), "New name");
  });

  it("no cafes at all, and the open cafe alone", async () => {
    const view = await show({ geojson: pinsAt([]), selectedId: 739 });
    expect([ringsOn(), namesOn(), pinFeatures()]).toEqual([[], [], []]);
    const alone = pinsAt([CHOSEN]);
    view.rerender(element({ geojson: alone, selectedId: 739 }));
    expectOpen(CHOSEN, "light", 0);
  });

  it("clusters stay as they are, and count the same cafes", async () => {
    const view = await show();
    const before = clusterLayers();
    expect(before.length).toBeGreaterThanOrEqual(2);
    const { spec } = theClusteredSource();
    view.rerender(element({ selectedId: 739 }));
    expectOpen(CHOSEN, "light");
    expect(clusterLayers()).toEqual(before);
    expect(theClusteredSource().data).toEqual(NEARBY);
    expect(theClusteredSource().spec).toMatchObject({
      clusterRadius: spec.clusterRadius,
      clusterMaxZoom: spec.clusterMaxZoom,
    });
  });

  it("the name does not push out the count of a cluster", async () => {
    await show({ selectedId: 739 });
    const map = theMap();
    const name = expectName(at(CHOSEN), "Cafe 739");
    const counts = (clusterLayers() as { id: string; type: string }[]).filter(
      ({ type }) => type === "symbol",
    );
    expect(
      map.layout.get(name.layer)?.["text-ignore-placement"] === true ||
        counts.every(({ id }) => isAlwaysDrawn(id, "text")),
    ).toBe(true);
  });

  it("the name is under the pin and wraps", async () => {
    await show({ selectedId: 739 });
    const name = expectName(at(CHOSEN), "Cafe 739");
    expect(name.anchor).toBe("top");
    // The pin reaches 18px down.
    expect(name.below).toBeGreaterThanOrEqual(16);
    expect(name.below).toBeLessThanOrEqual(44);
    expect(name.size).toBeGreaterThanOrEqual(11);
    expect(name.size).toBeLessThanOrEqual(17);
    expect(name.wraps).toBeGreaterThanOrEqual(80);
    expect(name.wraps).toBeLessThanOrEqual(260);
  });
});

// Criterion 3 ----------------------------------------------------------------

describe("criterion 3: the look never moves the map", () => {
  it("open, another cafe, close, theme: no camera call, one map", async () => {
    const view = await show();
    const camera = { ...theMap().camera };
    const before = moves();
    view.rerender(element({ selectedId: 739 }));
    expectOpen(CHOSEN, "light");
    for (const row of AROUND_739.slice(1)) {
      view.rerender(element({ selectedId: row[0] }));
      expectOpen(row, "light");
    }
    await turn("dark");
    view.rerender(element({ selectedId: 739 }));
    expectOpen(CHOSEN, "dark");
    view.rerender(element());
    expectNormal();
    expect(moves()).toBe(before);
    expect(theMap().camera).toEqual(camera);
    expect(fake.MapCtor).toHaveBeenCalledTimes(1);
    expect(theMap().removed).toBe(false);
  });

  it("a camera request that comes with the cafe moves once", async () => {
    const view = await show();
    const before = moves();
    view.rerender(
      element({
        selectedId: 739,
        camera: { key: 1, center: at(CHOSEN), zoom: 15 },
      }),
    );
    expectOpen(CHOSEN, "light");
    expect(moves()).toBe(before + 1);
  });
});

// Criterion 4 ----------------------------------------------------------------

describe("criterion 4: a change of theme with a cafe open", () => {
  it("draws ring, name and dots again from the new tokens", async () => {
    await show({ selectedId: 739 });
    expectOpen(CHOSEN, "light");
    for (const theme of ["dark", "light", "dark"] as const) {
      await turn(theme);
      expectOpen(CHOSEN, theme);
    }
    expect(primary("dark")).not.toBe(primary("light"));
  });

  it("two quick changes: the last theme's colours", async () => {
    await show({ selectedId: 739 });
    drawTokens("dark");
    await changeTheme("dark");
    await turn("light");
    expectOpen(CHOSEN, "light");
  });

  it.each([
    ["another cafe", 2337],
    ["none", null],
  ])("while the new style loads: %s", async (_what, selectedId) => {
    const view = await show({ selectedId: 739 });
    drawTokens("dark");
    await changeTheme("dark");
    view.rerender(element({ selectedId }));
    await arriveStyle();
    if (selectedId === null) expectNormal();
    else expectOpen(NEIGHBOUR, "dark");
  });

  it("opened while the new style loads, then closed", async () => {
    const view = await show();
    drawTokens("dark");
    await changeTheme("dark");
    view.rerender(element({ selectedId: 739 }));
    await arriveStyle();
    expectOpen(CHOSEN, "dark");
    view.rerender(element());
    expectNormal();
  });
});

// Criterion 5 ----------------------------------------------------------------

/** Adversarial names; the live ones are in the sweep. */
const ODD_NAMES = [
  '<b>Bold</b> & <img src="x" onerror="alert(1)">',
  "&lt;i&gt;Entities&lt;/i&gt; &amp; co",
  "{name}",
  "Cafe {id} {workFriendly}",
  '["get","id"]',
  "Café",
  "Cafe\u0301 combining",
  "Zero\u200bwidth",
  "☕️ Coffee 👩‍🍳",
  "100% $& $1 \\n",
  "0",
  "x".repeat(76),
];

describe("criterion 5: a name is text, whatever it holds", () => {
  it.each(ODD_NAMES)("%j is drawn as written", async (name) => {
    await show({ geojson: named(name), selectedId: 739 });
    expectName(at(CHOSEN), name);
    expectRing(at(CHOSEN), "light");
    expect(document.querySelector("img, b, i")).toBeNull();
    expect(styleProblems()).toEqual([]);
  });

  it.each(["", "   "])(
    "a blank name (%j): the pin and no text",
    async (name) => {
      await show({ geojson: named(name), selectedId: 739 });
      expect(namesOn()).toEqual([]);
      expectRing(at(CHOSEN), "light");
      expect(styleProblems()).toEqual([]);
    },
  );

  // Half of a phone's uncovered 242px, from the pin in its middle. 0.6em for
  // each character is more than Noto Sans needs on average.
  it("76 characters end above the sheet of a phone", async () => {
    await show({ geojson: namedPins([LONGEST]), selectedId: LONGEST[0] });
    const name = expectName([LONGEST[2], LONGEST[3]], LONGEST[1]);
    expect(name.text).toHaveLength(76);
    let [lines, used] = [1, 0];
    for (const word of name.text.split(" ")) {
      const width = word.length * 0.6 * name.size;
      if (used > 0 && used + width > name.wraps) {
        lines += 1;
        used = 0;
      }
      used += width + 0.6 * name.size;
    }
    expect(lines, "it wraps").toBeGreaterThan(1);
    expect(name.below + lines * name.lineHeight).toBeLessThanOrEqual(121);
  });

  // Another font would ask the glyph server for a file it does not have.
  it.each(THEMES)("%s: a font of the map's styles", async (theme) => {
    startIn(theme);
    await show({ selectedId: 739 });
    const { font } = expectName(at(CHOSEN), "Cafe 739");
    const fonts = ["Regular", "Bold", "Italic"].map((f) => [`Noto Sans ${f}`]);
    const plain = JSON.stringify(font).replace('["literal",', "");
    expect(fonts.some((each) => plain.includes(JSON.stringify(each)))).toBe(
      true,
    );
  });

  const FAULTS: CanvasFault[] = ["no context", "reading throws"];
  it.each(FAULTS)(
    "without images (%s): pin, ring, name and the other cafes",
    async (kind) => {
      breakCanvas(kind);
      const view = await show();
      const before = pictureOf();
      view.rerender(element({ selectedId: 739 }));
      expectOpen(CHOSEN, "light");
      view.rerender(element());
      expect(pictureOf()).toEqual(before);
    },
  );

  it("sweep: every live-sampled cafe has its own name at its own place", async () => {
    const view = await show({ geojson: LIVE });
    const before = pictureOf();
    for (const { geometry, properties } of LIVE.features) {
      view.rerender(element({ geojson: LIVE, selectedId: properties.id }));
      expectName(geometry.coordinates, properties.name);
      expectRing(geometry.coordinates, "light");
      expectDots(properties.id, "light", LIVE.features.length - 1);
    }
    expect(styleProblems()).toEqual([]);
    view.rerender(element({ geojson: LIVE }));
    expect(pictureOf()).toEqual(before);
  });
});

// Criterion 6 ----------------------------------------------------------------

/** Two cafes this many px apart at zoom 17, the first at 739's place. */
function apart(px: number): [PinRow, PinRow] {
  const [, lng, lat] = CHOSEN;
  return [
    [101, lng, lat],
    [202, lng + (px * 360) / (512 * 2 ** 17), lat],
  ];
}

const lookAt = (place: [number, number], zoom = 17): void => {
  theMap().jumpTo({ center: place, zoom });
};

describe("criterion 6: taps while a cafe is open", () => {
  it.each(THEMES)("a tap on each dot opens that cafe, in %s", async (theme) => {
    const onSelect = vi.fn();
    await show({ selectedId: 739, onSelect });
    if (theme === "dark") await turn("dark");
    expectOpen(CHOSEN, theme);
    lookAt(at(CHOSEN), 19);
    const before = moves();
    for (const row of AROUND_739.slice(1)) {
      onSelect.mockClear();
      await tap({ from: at(row) });
      expect(onSelect.mock.calls, `cafe ${row[0]}`).toEqual([[row[0]]]);
    }
    expect(moves()).toBe(before);
  });

  // 44px across.
  it.each([
    [20, 0],
    [-20, 0],
    [0, 21.5],
    [0, -21.5],
    [14, -14],
  ])("a lone dot is hit %i, %ipx from its middle", async (dx, dy) => {
    const rows = apart(200);
    const onSelect = vi.fn();
    await show({ geojson: pinsAt(rows), selectedId: 101, onSelect });
    expectOpen(rows[0], "light", 1);
    lookAt(at(rows[1]));
    await tap({ from: at(rows[1]), dx, dy });
    expect(onSelect.mock.calls).toEqual([[202]]);
  });

  it("a tap 40px from a lone dot hits nothing", async () => {
    const rows = apart(200);
    const onSelect = vi.fn();
    await show({ geojson: pinsAt(rows), selectedId: 101, onSelect });
    expectOpen(rows[0], "light", 1);
    lookAt(at(rows[1]));
    await tap({ from: at(rows[1]), dx: 40 });
    await tap({ from: at(rows[1]), dy: -40 });
    expect(onSelect).not.toHaveBeenCalled();
  });

  // The ring is wider than the pin, but it is no pin.
  it("a dot on the ring opens its own cafe", async () => {
    const rows = apart(28);
    const onSelect = vi.fn();
    await show({ geojson: pinsAt(rows), selectedId: 101, onSelect });
    expectOpen(rows[0], "light", 1);
    lookAt(at(rows[0]));
    await tap({ from: at(rows[1]) });
    expect(onSelect.mock.calls).toEqual([[202]]);
  });

  it("the open pin: at most its own cafe again, and the map stays", async () => {
    const onSelect = vi.fn();
    await show({ selectedId: 739, onSelect });
    expectOpen(CHOSEN, "light");
    lookAt(at(CHOSEN));
    const before = moves();
    await tap({ from: at(CHOSEN) });
    await tap({ from: at(CHOSEN), dy: -8 });
    for (const call of onSelect.mock.calls) expect(call).toEqual([739]);
    expect(onSelect.mock.calls.length).toBeLessThanOrEqual(2);
    expect(moves()).toBe(before);
    expect(theClusteredSource().expansionRequests).toEqual([]);
    expectOpen(CHOSEN, "light");
  });

  it("the open pin over cafes at the same place: never another", async () => {
    const onSelect = vi.fn();
    const geojson = pinsAt(SAME_PLACE);
    await show({ geojson, selectedId: 358, onSelect });
    expectOpen(SAME_PLACE[1]!, "light", 3);
    lookAt(at(SAME_PLACE[1]!));
    await tap({ from: at(SAME_PLACE[1]!) });
    for (const call of onSelect.mock.calls) expect(call).toEqual([358]);
  });

  it("the mouse shows a hand over a dot and over the open pin", async () => {
    await show({ selectedId: 739 });
    expectOpen(CHOSEN, "light");
    lookAt(at(CHOSEN));
    const { style } = theMap().canvas;
    for (const place of [at(AROUND_739[4]!), at(CHOSEN)]) {
      await hover({ from: place });
      expect(style.cursor).toBe("pointer");
      await leave({ from: place });
      expect(style.cursor).toBe("");
    }
  });
});

// Criterion 8 ----------------------------------------------------------------

describe("criterion 8: no new host, image file or colour", () => {
  it("opening, closing and a change of theme ask the network for nothing", async () => {
    const asked = vi.fn();
    vi.stubGlobal("fetch", asked);
    vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation(asked);
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(
      asked,
    );
    const view = await show({ selectedId: 739 });
    expectOpen(CHOSEN, "light");
    await turn("dark");
    view.rerender(element());
    expect(asked).not.toHaveBeenCalled();
    const methods = theMap().calls.map(({ method }) => method);
    for (const method of ["loadImage", "setGlyphs", "addSprite", "setSprite"]) {
      expect(methods).not.toContain(method);
    }
  });

  it("the source names the hosts it had, and no hex", () => {
    const source = readWeb("src", "components", "map", "public-map.tsx");
    const hosts = [...source.matchAll(/https?:\/\/([^/"'`\s$]+)/g)].map(
      ([, host]) => host,
    );
    expect([...new Set(hosts)].sort()).toEqual([
      "openfreemap.org",
      "tiles.openfreemap.org",
      "www.openstreetmap.org",
    ]);
    expect(source).not.toMatch(/["'`]#[0-9a-f]{3,8}["'`]/i);
  });
});

// The spec's documentation ----------------------------------------------------

it("DESIGN.md, Maps, says how an open cafe is drawn", () => {
  const maps = /### Maps\n([\s\S]*?)\n### /.exec(readWeb("DESIGN.md"))?.[1];
  const text = (maps ?? "").replace(/\s+/g, " ");
  expect(text).toContain("`focusSelected`");
  expect(text).toMatch(/\bdots?\b/i);
  expect(text).toMatch(/\b1[4-9]px|\b20px/);
  expect(text).toMatch(/\bname\b/i);
  expect(text).toMatch(/see-through|soft|translucent|halo/i);
});
