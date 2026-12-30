// The public map (task 173): MapLibre GL JS on the free OpenFreeMap styles
// (no key, no account), one clustered GeoJSON source, a cluster click
// zooms in, a cafe click navigates to `onSelectHref(id)`, and the selected
// cafe is drawn on top. Below the map, a text note gives the number of cafes
// shown, since screen readers cannot use the canvas.
//
// With `focus` (task 309, the one-cafe map of the public page) it starts at
// street level on that point, asks for two fingers or a modifier key to move
// (`cooperativeGestures`), so the page still scrolls, has no count note and
// takes its height from the caller.
//
// With `fit` (task 333) it shows the bounds of the features, at the start and
// again when their places change, and the map credit sits under the map instead
// of over it, where it would cover the southernmost pins of a narrow map. With
// `onSelect` a cafe click calls it
// instead of navigating.
//
// The style follows the device theme (task 411): "liberty" in light, "dark" in
// dark. A change puts the other style on the same map, and each style that
// loads gets our source and layers again, in the colours of that theme.
//
// Client only: the page loads it with `next/dynamic` and `ssr: false`. The map
// is created once; `geojson`, `selectedId`, `onSelectHref` and `onSelect`
// changes reach it through refs and effects. Colours are the design tokens of `globals.css`,
// resolved from the CSS custom properties (MapLibre cannot read `var()`) and
// converted to rgba (MapLibre cannot read the `lab()`/`oklch()` the browser
// returns). Without WebGL the map shows a short message instead of throwing.
"use client";

import {
  AttributionControl,
  Map as MapLibreMap,
  setWorkerUrl,
} from "maplibre-gl";
import type {
  GeoJSONSource,
  LngLatBoundsLike,
  MapLayerMouseEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The shape of `MapFeatureCollection` (`@/lib/map/map`), restated here: that
 * module reaches server-only code through a type import, and the client-file
 * guard (`src/lib/data/server-only.test.ts`) follows type imports too.
 */
export interface PublicMapGeoJson {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    geometry: { type: "Point"; coordinates: [number, number] };
    properties: { id: number; name: string; workFriendly: boolean };
  }[];
}

export interface PublicMapProps {
  geojson: PublicMapGeoJson;
  selectedId: number | null;
  onSelectHref: (id: number) => string;
  /**
   * `[longitude, latitude]` of the one-cafe map, read when the map is made.
   * A click then goes nowhere: `onSelectHref` is never called.
   */
  focus?: [number, number];
  /** Show the bounds of the features; read when the map is made. */
  fit?: boolean;
  onSelect?: (id: number) => void;
}

const STYLES = "https://tiles.openfreemap.org/styles/";

const styleUrl = (dark: boolean): string =>
  `${STYLES}${dark ? "dark" : "liberty"}`;

/**
 * MapLibre finds its worker next to its own module (`import.meta.url`), which
 * the Next bundle moves, so the worker 404s. This asset reference makes the
 * bundler emit the pinned package's worker and gives its served URL.
 */
const WORKER_URL = new URL(
  "maplibre-gl/dist/maplibre-gl-worker.mjs",
  import.meta.url,
).href;

/** A font both styles' glyph server has (MapLibre's default is not). */
const GLYPH_FONT = ["Noto Sans Regular"];

export const NO_WEBGL_MESSAGE =
  "The map needs WebGL, which this browser does not have.";

/** NYC: lng -74.26..-73.70, lat 40.49..40.92. */
const NYC_BOUNDS: LngLatBoundsLike = [
  [-74.26, 40.49],
  [-73.7, 40.92],
];

/** Street level, for the one-cafe map and the closest a fit goes. */
const FOCUS_ZOOM = 15;

const FIT_OPTIONS = { padding: 40, maxZoom: FOCUS_ZOOM };

/** The box around the features, or all of NYC when there are none. */
function featureBounds({ features }: PublicMapGeoJson): LngLatBoundsLike {
  if (features.length === 0) return NYC_BOUNDS;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { geometry } of features) {
    const [lng, lat] = geometry.coordinates;
    west = Math.min(west, lng);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    north = Math.max(north, lat);
  }
  return [
    [west, south],
    [east, north],
  ];
}

/** The features' places in any order: the map refits only when this changes. */
function placesKey({ features }: PublicMapGeoJson): string {
  return features
    .map(({ geometry }) => geometry.coordinates.join())
    .sort()
    .join(";");
}

/**
 * Credit shown in our own attribution control. The liberty style's tilejson
 * also credits OpenStreetMap, so the credit may appear twice; that is
 * intended, so the required OSM credit never depends on the remote style.
 */
const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> ' +
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>';

const CREDIT_OPTIONS = { compact: false, customAttribution: ATTRIBUTION };

const SOURCE = "public-cafes";
const CLUSTERS = "public-cafes-clusters";
const CLUSTER_COUNT = "public-cafes-cluster-count";
const POINTS = "public-cafes-points";
const SELECTED = "public-cafes-selected";

type Filter = NonNullable<Parameters<MapLibreMap["setFilter"]>[1]>;

const CLUSTERED: Filter = ["has", "point_count"];
const UNCLUSTERED: Filter = ["!", ["has", "point_count"]];

/** The selected layer's filter: the one cafe, or nothing (ids are positive). */
function selectedFilter(id: number | null): Filter {
  return [
    "all",
    ["!", ["has", "point_count"]],
    ["==", ["get", "id"], id ?? -1],
  ];
}

/** A token's resolved value, e.g. the colour behind `--primary`. */
function token(name: string): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A CSS colour as `rgba(r, g, b, a)`, which MapLibre parses, read back from a
 * 1x1 canvas painted with it. `undefined` when the browser has no 2D canvas
 * (the value is then passed on as written), `null` when it is not a colour.
 */
function toRgba(value: string): string | null | undefined {
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function") {
    if (!CSS.supports("color", value)) return null;
  }
  const context = colourContext();
  if (context === null) return undefined;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = value;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
}

/** The 1x1 canvas `toRgba` paints on, made once (null: no 2D canvas). */
let colourCanvas: CanvasRenderingContext2D | null | undefined;

function colourContext(): CanvasRenderingContext2D | null {
  if (colourCanvas !== undefined) return colourCanvas;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    colourCanvas = canvas.getContext("2d", { willReadFrequently: true });
  } catch {
    colourCanvas = null;
  }
  return colourCanvas;
}

/**
 * `{ [prop]: colour }` for a token, or nothing (MapLibre's default colour)
 * when the token is missing or not a colour, so a bad token never costs the
 * layer.
 */
function colour(prop: string, name: string): Record<string, string> {
  const value = token(name);
  if (value === "") return {};
  const rgba = toRgba(value);
  if (rgba === null) return {};
  return { [prop]: rgba ?? value };
}

function cafeCountNote(count: number): string {
  if (count === 0) return "No cafes to show";
  const n = count.toLocaleString("en-US");
  return `${n} ${count === 1 ? "cafe" : "cafes"} on the map`;
}

function addCafeLayers(map: MapLibreMap, data: PublicMapGeoJson): void {
  map.addSource(SOURCE, {
    type: "geojson",
    data,
    cluster: true,
    clusterRadius: 50,
    clusterMaxZoom: 14,
  });
  map.addLayer({
    id: CLUSTERS,
    type: "circle",
    source: SOURCE,
    filter: CLUSTERED,
    paint: {
      ...colour("circle-color", "--primary"),
      ...colour("circle-stroke-color", "--primary-foreground"),
      "circle-stroke-width": 2,
      "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
    },
  });
  map.addLayer({
    id: CLUSTER_COUNT,
    type: "symbol",
    source: SOURCE,
    filter: CLUSTERED,
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": GLYPH_FONT,
      "text-size": 12,
    },
    paint: { ...colour("text-color", "--primary-foreground") },
  });
  map.addLayer({
    id: POINTS,
    type: "circle",
    source: SOURCE,
    filter: UNCLUSTERED,
    paint: {
      ...colour("circle-color", "--card"),
      ...colour("circle-stroke-color", "--primary"),
      "circle-stroke-width": 2.5,
      "circle-radius": 7,
    },
  });
  map.addLayer({
    id: SELECTED,
    type: "circle",
    source: SOURCE,
    filter: selectedFilter(null),
    paint: {
      ...colour("circle-color", "--primary"),
      ...colour("circle-stroke-color", "--card"),
      "circle-stroke-width": 3,
      "circle-radius": 10,
    },
  });
}

export function PublicMap({
  geojson,
  selectedId,
  onSelectHref,
  focus,
  fit,
  onSelect,
}: PublicMapProps) {
  const router = useRouter();
  const mapRef = useRef<MapLibreMap | null>(null);
  const creditRef = useRef<HTMLDivElement>(null);
  const loadedRef = useRef(false);
  const geojsonRef = useRef(geojson);
  const selectedRef = useRef(selectedId);
  const hrefRef = useRef(onSelectHref);
  const routerRef = useRef(router);
  const focusRef = useRef(focus);
  const fitRef = useRef(fit);
  const fittedRef = useRef("");
  const onSelectRef = useRef(onSelect);
  const [noWebGl, setNoWebGl] = useState(false);

  useEffect(() => {
    hrefRef.current = onSelectHref;
    routerRef.current = router;
    onSelectRef.current = onSelect;
  }, [onSelectHref, router, onSelect]);

  // Create the map once, when its container mounts (a ref callback with a
  // cleanup, so a missing WebGL can be shown without a state update inside an
  // effect).
  const attachMap = useCallback((container: HTMLDivElement | null) => {
    if (container === null) return;
    setWorkerUrl(WORKER_URL);
    const center = focusRef.current;
    // Absent outside a browser (tests): the map is then light and stays so.
    const darkTheme = window.matchMedia?.("(prefers-color-scheme: dark)");
    let map: MapLibreMap;
    fittedRef.current = placesKey(geojsonRef.current);
    try {
      map = new MapLibreMap({
        container,
        style: styleUrl(darkTheme?.matches ?? false),
        // Not both: MapLibre would use `bounds` instead of the center.
        ...(center === undefined
          ? fitRef.current
            ? {
                bounds: featureBounds(geojsonRef.current),
                fitBoundsOptions: FIT_OPTIONS,
              }
            : { bounds: NYC_BOUNDS }
          : { center, zoom: FOCUS_ZOOM, cooperativeGestures: true }),
        // With `fit` the credit is put under the map, by the effect below.
        attributionControl: fitRef.current ? false : CREDIT_OPTIONS,
      });
    } catch {
      // No WebGL (MapLibre throws while creating its context): show a note
      // instead of letting the page fall into the error boundary.
      setNoWebGl(true);
      return;
    }
    mapRef.current = map;

    // Not the default diff: MapLibre can then lose track of an aborted style
    // request, and an earlier theme's style could arrive last. A rebuild drops
    // our source and layers, which `style.load` below adds again.
    const followTheme = (event: MediaQueryListEvent) => {
      map.setStyle(styleUrl(event.matches), { diff: false });
    };
    darkTheme?.addEventListener("change", followTheme);

    // `style.load` fires for every style (`load` only for the first).
    map.on("style.load", () => {
      if (map.getSource(SOURCE) !== undefined) return;
      addCafeLayers(map, geojsonRef.current);
      if (map.getLayer(SELECTED) !== undefined) {
        map.setFilter(SELECTED, selectedFilter(selectedRef.current));
      }
      loadedRef.current = true;
    });

    map.on("click", CLUSTERS, (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      const clusterId = Number(feature?.properties?.cluster_id);
      if (feature === undefined || !Number.isFinite(clusterId)) return;
      const geometry = feature.geometry;
      const center =
        geometry.type === "Point"
          ? (geometry.coordinates as [number, number])
          : event.lngLat;
      const source = map.getSource<GeoJSONSource>(SOURCE);
      if (source === undefined) return;
      void source
        .getClusterExpansionZoom(clusterId)
        .then((zoom: number) => map.easeTo({ center, zoom }))
        .catch(() => undefined);
    });

    map.on("click", POINTS, (event: MapLayerMouseEvent) => {
      const id = Number(event.features?.[0]?.properties?.id);
      if (center !== undefined || !Number.isInteger(id) || id <= 0) return;
      if (onSelectRef.current !== undefined) {
        onSelectRef.current(id);
        return;
      }
      routerRef.current.push(hrefRef.current(id), { scroll: false });
    });

    // No pointer cursor where a click does nothing.
    for (const layer of center === undefined ? [CLUSTERS, POINTS] : []) {
      map.on("mouseenter", layer, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    return () => {
      darkTheme?.removeEventListener("change", followTheme);
      loadedRef.current = false;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // MapLibre's own control, so it still lists what the style's sources ask for.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || creditRef.current === null) return;
    const credit = new AttributionControl(CREDIT_OPTIONS);
    creditRef.current.append(credit.onAdd(map));
    return () => credit.onRemove();
  }, []);

  // New features (e.g. the show-all toggle) replace the source's data.
  useEffect(() => {
    geojsonRef.current = geojson;
    const map = mapRef.current;
    if (map === null) return;
    // The camera can move before the style has loaded; the data cannot.
    if (fitRef.current && placesKey(geojson) !== fittedRef.current) {
      fittedRef.current = placesKey(geojson);
      map.fitBounds(featureBounds(geojson), FIT_OPTIONS);
    }
    if (!loadedRef.current) return;
    map.getSource<GeoJSONSource>(SOURCE)?.setData(geojson);
  }, [geojson]);

  // Move the highlight to the selected cafe.
  useEffect(() => {
    selectedRef.current = selectedId;
    const map = mapRef.current;
    if (map === null || !loadedRef.current) return;
    if (map.getLayer(SELECTED) === undefined) return;
    map.setFilter(SELECTED, selectedFilter(selectedId));
  }, [selectedId]);

  return (
    <div
      className={`flex h-full flex-col gap-2 ${focus ? "" : "min-h-80"}`.trim()}
    >
      <div
        ref={attachMap}
        // MapLibre's own CSS is light only: it draws the credit half-white with
        // dark links, and its "use Ctrl + scroll" hint white on a thin shade.
        // Both take the tokens, so they can be read in either theme.
        className={`w-full flex-1 overflow-hidden rounded-lg border border-border [&_.maplibregl-ctrl-attrib]:bg-background! [&_.maplibregl-ctrl-attrib]:text-muted-foreground [&_.maplibregl-ctrl-attrib_a]:text-muted-foreground! [&_.maplibregl-cooperative-gesture-screen]:bg-background/85! [&_.maplibregl-cooperative-gesture-screen]:text-foreground! ${focus ? "" : "min-h-80"}`.trim()}
      >
        {noWebGl ? (
          <p role="status" className="p-4 text-sm text-muted-foreground">
            {NO_WEBGL_MESSAGE}
          </p>
        ) : null}
      </div>
      {fit && !noWebGl ? (
        <div
          ref={creditRef}
          className="text-xs text-muted-foreground [&_.maplibregl-ctrl-attrib]:bg-transparent! [&_.maplibregl-ctrl-attrib]:p-0! [&_a]:text-muted-foreground!"
        />
      ) : null}
      {focus ? null : (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {cafeCountNote(geojson.features.length)}
        </p>
      )}
    </div>
  );
}
