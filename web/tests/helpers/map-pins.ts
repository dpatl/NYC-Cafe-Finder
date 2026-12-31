// What the map would show of our cafes, read from the fake MapLibre (task 456).
// It names no layer, source or image id: a layer is told apart by the source it
// draws. The clustered source holds all cafes; the chosen cafe has a source of
// its own. Filters and expressions are evaluated by MapLibre's own style-spec
// package, so any way of writing them will do.
//
// `tap` finds what lies under a finger as `queryRenderedFeatures` of 6.22.0
// does: a circle by its radius and line, also when it is see-through, an icon
// by its whole image, empty edges included. Every layer under the point
// answers, the top one first, and each `map.on` call hears of it once.
import {
  createExpression,
  featureFilter,
  validateStyleMin,
  type StyleSpecification,
} from "@maplibre/maplibre-gl-style-spec";
import { act } from "@testing-library/react";
import {
  isClusterLayer,
  theMap,
  type FakeMap,
  type LayerSpec,
} from "./fake-maplibre";
import { hexOf, paintingOf, type Painting } from "./pin-canvas";

type At = [lng: number, lat: number];

export interface PinFeature {
  type: string;
  geometry: { type: string; coordinates: At };
  properties: Record<string, unknown>;
}

const ZOOM = 15;

// Reading layers --------------------------------------------------------------

/** The value of a paint or layout property for this feature. */
export function valueOf(
  map: FakeMap,
  layer: LayerSpec,
  name: string,
  feature: PinFeature,
  unset: unknown,
): unknown {
  const given =
    map.paint.get(layer.id)?.[name] ?? map.layout.get(layer.id)?.[name];
  if (given === undefined) return unset;
  if (!Array.isArray(given) || typeof given[0] !== "string") return given;
  const made = createExpression(given, `${layer.id}.${name}`);
  if (made.result === "error") {
    throw new Error(`${layer.id} ${name}: ${JSON.stringify(made.value)}`);
  }
  return made.value.evaluate(
    { zoom: ZOOM },
    { type: 1, properties: feature.properties },
  ) as unknown;
}

export function passes(
  map: FakeMap,
  layer: LayerSpec,
  feature: PinFeature,
): boolean {
  const filter = map.getFilter(layer.id);
  if (filter === undefined || filter === null) return true;
  return featureFilter(filter as never, `${layer.id}.filter`).filter(
    { zoom: ZOOM },
    { type: 1, properties: feature.properties },
  );
}

export function featuresOf(map: FakeMap, layer: LayerSpec): PinFeature[] {
  const data = map.sources.get(String(layer.source))?.data as
    PinFeature | { features?: PinFeature[] } | null | undefined;
  if (data === null || data === undefined) return [];
  if ("geometry" in data) return [data];
  return (data as { features?: PinFeature[] }).features ?? [];
}

export const isClustered = (map: FakeMap, layer: LayerSpec): boolean =>
  map.sources.get(String(layer.source))?.spec.cluster === true;

/** Layers that draw single cafes from the clustered source. */
export function pinLayers(map: FakeMap = theMap()): LayerSpec[] {
  return map.layers.filter(
    (layer) => isClustered(map, layer) && !isClusterLayer(layer),
  );
}

/** Layers of the chosen cafe's own source. */
export function selectedLayers(map: FakeMap = theMap()): LayerSpec[] {
  return map.layers.filter(
    (layer) =>
      map.sources.has(String(layer.source)) && !isClustered(map, layer),
  );
}

// What is drawn -----------------------------------------------------------------

export interface ImageLook {
  kind: "image";
  layer: string;
  name: string;
  painting: Painting;
  /** The image's own px for each px on the map. */
  sharpness: number;
  /** On the map, in px: the image, and its largest round shape. */
  width: number;
  height: number;
  across: number;
}

export interface CircleLook {
  kind: "circle";
  layer: string;
  fill: string;
  ring: string | null;
  across: number;
}

export type Look = ImageLook | CircleLook;

const imageName = (value: unknown): string =>
  typeof value === "string"
    ? value
    : String((value as { name?: unknown } | null)?.name ?? "");

/** How this layer shows the feature; null when it shows nothing of it. */
function lookIn(
  map: FakeMap,
  layer: LayerSpec,
  feature: PinFeature,
): Look | null {
  if (!passes(map, layer, feature)) return null;
  const read = (name: string, unset: unknown) =>
    valueOf(map, layer, name, feature, unset);
  if (read("visibility", "visible") === "none") return null;
  if (layer.type === "symbol") {
    const name = imageName(read("icon-image", ""));
    const image = map.images.get(name);
    if (image === undefined || Number(read("icon-opacity", 1)) === 0) {
      return null;
    }
    const size = Number(read("icon-size", 1));
    const scale = size / image.pixelRatio;
    const painting = paintingOf(image);
    return {
      kind: "image",
      layer: layer.id,
      name,
      painting,
      sharpness: 1 / scale,
      width: image.width * scale,
      height: image.height * scale,
      across: painting.across * scale,
    };
  }
  if (layer.type !== "circle") return null;
  const clear = (name: string) =>
    Number(read(`${name}-opacity`, 1)) === 0 ||
    /^transparent$|^rgba\(.*,\s*0\)$/.test(String(read(`${name}-color`, "")));
  const line = clear("circle-stroke")
    ? 0
    : Number(read("circle-stroke-width", 0));
  const radius = Number(read("circle-radius", 5));
  const filled =
    !clear("circle") && Number(read("circle-opacity", 1)) !== 0 && radius > 0;
  if (!filled && line === 0) return null;
  return {
    kind: "circle",
    layer: layer.id,
    fill: filled ? hexOf(read("circle-color", "#000000")) : "none",
    ring: line === 0 ? null : hexOf(read("circle-stroke-color", "#000000")),
    across: 2 * (radius + line),
  };
}

/** Every way the map shows this single cafe, the lowest layer first. */
export function looksOf(feature: PinFeature, map: FakeMap = theMap()): Look[] {
  return pinLayers(map).flatMap((layer) => {
    if (!featuresOf(map, layer).includes(feature)) return [];
    return lookIn(map, layer, feature) ?? [];
  });
}

/** The cafes of the clustered source. */
export function pinFeatures(map: FakeMap = theMap()): PinFeature[] {
  const layer = pinLayers(map)[0];
  return layer === undefined ? [] : featuresOf(map, layer);
}

export interface SelectedPin {
  id: unknown;
  at: At;
  looks: Look[];
}

/** What the chosen cafe's own source draws: each feature that can be seen. */
export function selectedPins(map: FakeMap = theMap()): SelectedPin[] {
  const pins = new Map<PinFeature, SelectedPin>();
  for (const layer of selectedLayers(map)) {
    for (const feature of featuresOf(map, layer)) {
      const look = lookIn(map, layer, feature);
      if (look === null) continue;
      const pin = pins.get(feature) ?? {
        id: feature.properties.id,
        at: feature.geometry.coordinates,
        looks: [],
      };
      pin.looks.push(look);
      pins.set(feature, pin);
    }
  }
  return [...pins.values()];
}

/** Layers of the other cafes and the clusters that lie over the chosen cafe. */
export function layersOverSelected(map: FakeMap = theMap()): string[] {
  const shown = new Set(
    selectedPins(map).flatMap((pin) => pin.looks.map((l) => l.layer)),
  );
  const lowest = map.layers.findIndex(({ id }) => shown.has(id));
  return map.layers
    .slice(lowest)
    .filter((layer) => isClustered(map, layer))
    .map(({ id }) => id);
}

/** What MapLibre's own style check says of our sources, layers and filters. */
export function styleProblems(map: FakeMap = theMap()): string[] {
  const { sources, layers } = map.getStyle();
  const style = {
    version: 8,
    glyphs: "https://example.test/{fontstack}/{range}.pbf",
    sources,
    layers,
  };
  return [
    ...map.styleErrors,
    ...validateStyleMin(style as unknown as StyleSpecification).map(
      ({ message }) => message,
    ),
  ];
}

// A tap ---------------------------------------------------------------------------

interface Spot {
  x: number;
  y: number;
}

export interface Tap {
  /** Where the finger lands: this far, in px, from this place. */
  from: At;
  dx?: number;
  dy?: number;
  /** Clusters on the map now; the cafes in `ids` are inside and not drawn. */
  clusters?: { feature: PinFeature; ids: number[] }[];
}

/** How far `value` lies outside `from` to `to`. */
const outside = (value: number, from: number, to: number): number =>
  Math.max(from - value, 0, value - to);

function isUnder(
  map: FakeMap,
  layer: LayerSpec,
  feature: PinFeature,
  [low, high]: [Spot, Spot],
): boolean {
  const { x, y } = map.project(feature.geometry.coordinates);
  const read = (name: string, unset: unknown) =>
    valueOf(map, layer, name, feature, unset);
  if (read("visibility", "visible") === "none") return false;
  if (layer.type === "circle") {
    const reach =
      Number(read("circle-radius", 5)) + Number(read("circle-stroke-width", 0));
    return (
      Math.hypot(outside(x, low.x, high.x), outside(y, low.y, high.y)) <= reach
    );
  }
  if (layer.type !== "symbol") return false;
  const image = map.images.get(imageName(read("icon-image", "")));
  if (image === undefined) return false;
  const size = Number(read("icon-size", 1));
  const [w, h] = [image.width, image.height].map(
    (side) => (side * size) / image.pixelRatio,
  ) as [number, number];
  const [ox, oy] = (read("icon-offset", [0, 0]) as number[]).map(
    (step) => step * size,
  ) as [number, number];
  const anchor = String(read("icon-anchor", "center"));
  const left =
    x +
    ox -
    (anchor.includes("left") ? 0 : anchor.includes("right") ? w : w / 2);
  const top =
    y +
    oy -
    (anchor.includes("top") ? 0 : anchor.includes("bottom") ? h : h / 2);
  return (
    left <= high.x && left + w >= low.x && top <= high.y && top + h >= low.y
  );
}

type Found = PinFeature & { layer: { id: string }; source: string };

function under(
  map: FakeMap,
  box: [Spot, Spot],
  clusters: NonNullable<Tap["clusters"]>,
  wanted: string[] | null,
): Found[] {
  const inside = new Set(clusters.flatMap(({ ids }) => ids));
  return [...map.layers].reverse().flatMap((layer) => {
    if (wanted !== null && !wanted.includes(layer.id)) return [];
    const drawn = isClustered(map, layer)
      ? [
          ...featuresOf(map, layer).filter(
            ({ properties }) => !inside.has(Number(properties.id)),
          ),
          ...clusters.map(({ feature }) => feature),
        ]
      : featuresOf(map, layer);
    return drawn
      .filter((feature) => passes(map, layer, feature))
      .filter((feature) => isUnder(map, layer, feature, box))
      .reverse()
      .map((feature) => ({
        ...feature,
        layer: { id: layer.id },
        source: String(layer.source),
      }));
  });
}

const spot = (value: unknown): Spot =>
  Array.isArray(value)
    ? { x: Number(value[0]), y: Number(value[1]) }
    : (value as Spot);

/** `queryRenderedFeatures(point | [low, high], { layers })`. */
function query(
  map: FakeMap,
  clusters: NonNullable<Tap["clusters"]>,
  args: unknown[],
): Found[] {
  const [first, second] = args;
  const isShape =
    Array.isArray(first) || (first as Spot | undefined)?.x !== undefined;
  const options = (isShape ? second : first) as
    { layers?: string[] } | undefined;
  const all: [Spot, Spot] = [
    { x: 0, y: 0 },
    { x: map.width, y: map.height },
  ];
  const isBox = Array.isArray(first) && typeof first[0] === "object";
  const ends = isBox
    ? (first as unknown[]).map(spot)
    : [spot(first), spot(first)];
  const box = !isShape
    ? all
    : ([
        {
          x: Math.min(...ends.map((p) => p.x)),
          y: Math.min(...ends.map((p) => p.y)),
        },
        {
          x: Math.max(...ends.map((p) => p.x)),
          y: Math.max(...ends.map((p) => p.y)),
        },
      ] as [Spot, Spot]);
  return under(map, box, clusters, options?.layers ?? null);
}

async function send(
  events: string[],
  { from, dx = 0, dy = 0, clusters = [] }: Tap,
  map: FakeMap,
): Promise<void> {
  const middle = map.project(from);
  const point = { x: middle.x + dx, y: middle.y + dy };
  const lngLat = map.unproject([point.x, point.y]);
  const seen = map.queryRenderedFeatures;
  map.queryRenderedFeatures = (...args) =>
    query(map, clusters, args) as unknown as Record<string, unknown>[];
  try {
    await act(async () => {
      for (const { method, args } of [...map.calls]) {
        if (method !== "on" && method !== "once") continue;
        const [name, second, third] = args;
        if (!events.includes(String(name))) continue;
        const fn = (third ?? second) as (event: unknown) => void;
        if (!map.handlers.some((h) => h.event === name && h.fn === fn))
          continue;
        const event = {
          type: name,
          target: map,
          point,
          lngLat,
          originalEvent: new MouseEvent(String(name)),
          preventDefault: () => undefined,
          defaultPrevented: false,
        };
        if (third === undefined) {
          fn(event);
          continue;
        }
        const layers = [second].flat().map(String);
        const features = under(map, [point, point], clusters, layers);
        if (features.length > 0) fn({ ...event, features });
      }
      await Promise.resolve();
      await Promise.resolve();
    });
  } finally {
    map.queryRenderedFeatures = seen;
  }
}

/** A tap or click on the map, as MapLibre passes it on. */
export async function tap(at: Tap, map: FakeMap = theMap()): Promise<void> {
  await send(["click"], at, map);
}

/** The mouse comes over this place, from an empty part of the map. */
export async function hover(at: Tap, map: FakeMap = theMap()): Promise<void> {
  await send(["mouseenter", "mouseover", "mousemove"], at, map);
}

/** The mouse goes from this place to an empty part of the map. */
export async function leave(at: Tap, map: FakeMap = theMap()): Promise<void> {
  await send(["mouseleave", "mouseout"], at, map);
}
