// The ring and the name of the open cafe on the map (task 465), read from the
// fake MapLibre as `map-pins.ts` reads the pins. It names no layer, source or
// image id: the ring is a see-through circle, and a name is the text of a symbol
// layer, each at a cafe that is not drawn from the clustered source.
import { isClusterLayer, theMap, type FakeMap } from "./fake-maplibre";
import type { LayerSpec } from "./fake-maplibre";
import {
  featuresOf,
  isClustered,
  looksOf,
  passes,
  pinFeatures,
  selectedPins,
  valueOf,
  type PinFeature,
} from "./map-pins";
import { hexOf } from "./pin-canvas";

type At = [lng: number, lat: number];

export interface Ring {
  at: At;
  layer: string;
  colour: string;
  /** Above 0 and below 1. */
  opacity: number;
  across: number;
}

export interface NameLabel {
  at: At;
  layer: string;
  text: string;
  /** Drawn from the clustered source, where a cluster would swallow it. */
  clustered: boolean;
  font: unknown;
  /** px */
  size: number;
  anchor: string;
  /** px from the cafe's place down to the top of the text. */
  below: number;
  /** px at which a line wraps. */
  wraps: number;
  lineHeight: number;
  colour: string;
  outline: string;
  outlineWidth: number;
  transform: string;
}

/** The last number of `rgba()`; 1 for any other colour. */
function alphaOf(colour: unknown): number {
  const found = /^rgba\(.*[,/]\s*([\d.]+)\s*\)$/.exec(String(colour));
  return found === null ? 1 : Number(found[1]);
}

const reader =
  (map: FakeMap, layer: LayerSpec, feature: PinFeature) =>
  (name: string, unset: unknown): unknown =>
    valueOf(map, layer, name, feature, unset);

/** Each feature that a layer draws, unless the layer is hidden. */
function drawnBy(map: FakeMap, layer: LayerSpec): PinFeature[] {
  return featuresOf(map, layer).filter(
    (feature) =>
      passes(map, layer, feature) &&
      reader(map, layer, feature)("visibility", "visible") !== "none",
  );
}

export function ringsOn(map: FakeMap = theMap()): Ring[] {
  return map.layers
    .filter((layer) => layer.type === "circle" && !isClustered(map, layer))
    .flatMap((layer) =>
      drawnBy(map, layer).flatMap((feature) => {
        const read = reader(map, layer, feature);
        const paintOf = (part: "circle" | "circle-stroke") => {
          const colour = read(`${part}-color`, "#000000");
          const opacity = Number(read(`${part}-opacity`, 1)) * alphaOf(colour);
          return { colour, opacity };
        };
        const radius = Number(read("circle-radius", 5));
        const line = Number(read("circle-stroke-width", 0));
        const [disc, edge] = [paintOf("circle"), paintOf("circle-stroke")];
        const seen = disc.opacity > 0 && radius > 0 ? disc : edge;
        if (seen === edge && line === 0) return [];
        if (seen.opacity <= 0 || seen.opacity >= 1) return [];
        return {
          at: feature.geometry.coordinates,
          layer: layer.id,
          colour: hexOf(seen.colour),
          opacity: seen.opacity,
          across: 2 * (radius + (edge.opacity > 0 ? line : 0)),
        };
      }),
    );
}

/**
 * A `text-field` as MapLibre reads it: in a plain string `{name}` stands for
 * the property, also when the string is itself a cafe's name.
 */
function fieldOf(map: FakeMap, layer: LayerSpec, feature: PinFeature): string {
  const given = map.layout.get(layer.id)?.["text-field"];
  if (typeof given === "string") {
    return given.replace(/\{([^{}]+)\}/g, (_, key: string) =>
      String(feature.properties[key] ?? ""),
    );
  }
  return String(reader(map, layer, feature)("text-field", "") ?? "");
}

const pair = (value: unknown): [number, number] => value as [number, number];

/** Every text that is drawn at a cafe; the counts of clusters are left out. */
export function namesOn(map: FakeMap = theMap()): NameLabel[] {
  return map.layers
    .filter((layer) => layer.type === "symbol" && !isClusterLayer(layer))
    .flatMap((layer) =>
      drawnBy(map, layer).flatMap((feature) => {
        const read = reader(map, layer, feature);
        const text = fieldOf(map, layer, feature);
        if (text.trim() === "" || Number(read("text-opacity", 1)) === 0) {
          return [];
        }
        const size = Number(read("text-size", 16));
        const radial = read("text-radial-offset", undefined);
        const down =
          radial === undefined
            ? pair(read("text-offset", [0, 0]))[1]
            : Number(radial);
        return {
          at: feature.geometry.coordinates,
          layer: layer.id,
          text,
          clustered: isClustered(map, layer),
          font: map.layout.get(layer.id)?.["text-font"],
          size,
          anchor: String(read("text-anchor", "center")),
          below: down * size + pair(read("text-translate", [0, 0]))[1],
          wraps: Number(read("text-max-width", 10)) * size,
          lineHeight: Number(read("text-line-height", 1.2)) * size,
          colour: String(read("text-color", "#000000")),
          outline: String(read("text-halo-color", "rgba(0, 0, 0, 0)")),
          outlineWidth: Number(read("text-halo-width", 0)),
          transform: String(read("text-transform", "none")),
        };
      }),
    );
}

/** Whether a symbol layer draws its icon or text also where others are. */
export function isAlwaysDrawn(
  layer: string,
  part: "icon" | "text",
  map: FakeMap = theMap(),
): boolean {
  const layout = map.layout.get(layer) ?? {};
  return (
    layout[`${part}-overlap`] === "always" ||
    (layout[`${part}-overlap`] === undefined &&
      layout[`${part}-allow-overlap`] === true)
  );
}

/** The layers of the clusters, with all that is set on them. */
export function clusterLayers(map: FakeMap = theMap()): unknown[] {
  return map.layers.filter(isClusterLayer).map(({ id, type }) => ({
    id,
    type,
    filter: map.getFilter(id),
    paint: map.paint.get(id),
    layout: map.layout.get(id),
  }));
}

/** All that is drawn of our cafes, to compare one moment with another. */
export function pictureOf(map: FakeMap = theMap()) {
  return {
    cafes: pinFeatures(map).map((feature) => [
      feature.properties.id,
      looksOf(feature, map),
    ]),
    chosen: selectedPins(map),
    rings: ringsOn(map),
    names: namesOn(map),
    clusters: clusterLayers(map),
  };
}
