// The public map (task 173): MapLibre GL JS on the free OpenFreeMap styles
// (no key, no account), one clustered GeoJSON source, a cluster click
// zooms in, a cafe click navigates to `onSelectHref(id)`, and the selected
// cafe is drawn on top. Below the map, a text note gives the number of cafes
// shown, since screen readers cannot use the canvas.
//
// Cafes are pin images painted from the tokens (task 456), the plain circles
// where that fails. The selected cafe has a source of its own, so clustering
// never hides it. A click is matched to one thing: the selected pin, else the
// pin under it, else the cluster under it, else the nearest pin within 22px.
//
// With `focusSelected` (task 465) a chosen cafe also has a see-through ring
// under its pin and its name below it, and the other single cafes are small
// dots. The name has a source of its own: a source's icons wait for its font,
// and the pin must show also if the font never comes. It changes no camera.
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
// For a map-first page (task 451), all optional:
// - `fullScreen` fills the container: no border, corners, minimum height or
//   count note, and the credit lies on the map just above the covered part.
//   Below the desktop width it is folded into MapLibre's "i" button (task 508),
//   and `onView` says what lies under that button.
//   No gesture turns or tilts it (task 505): `onView` answers a box, which on a
//   turned or tilted map would hold places that are off screen.
// - `opening` (`{ center, zoom }`) is where the map starts; it then never fits
//   the features. `center` is the middle of the whole map, not of the uncovered
//   part, so a caller with padding should send a first `camera` request.
// - `padding` (`{ top, right, bottom, left }`, px) is the part of the map under
//   a search bar, sheet or panel. Changing it moves nothing; the next fit,
//   request or cluster click uses it. It is not left on the MapLibre map.
// - `onView` gets the box and zoom of the uncovered part: once the map has
//   loaded, after each move or zoom ends, and when `padding` changes.
// - `camera` (a `key` with `bounds`, or with `center` and `zoom`) moves the map
//   once for each new key, into the uncovered part; `bounds` go no closer than
//   zoom 15. MapLibre makes the move a jump when the device asks for less
//   motion. Only the last key is remembered, so use a fresh key per request (a
//   counter), not a fixed name. `onView` says nothing of where a request found
//   the map: not for a `padding` given with it, nor for a glide that it ends
//   (task 462).
// - `here` (`[lng, lat]`, task 458) draws the "you are here" dot: an HTML marker,
//   so it is no part of the style and stays through a change of theme.
// `fullScreen`, `opening` and `focusSelected` are read when the map is made.
//
// Client only: the page loads it with `next/dynamic` and `ssr: false`. The map
// is created once; `geojson`, `selectedId`, `onSelectHref`, `onSelect`,
// `padding`, `onView` and `camera` changes reach it through refs and effects.
// Colours are the design tokens of `globals.css`,
// resolved from the CSS custom properties (MapLibre cannot read `var()`) and
// converted to rgba (MapLibre cannot read the `lab()`/`oklch()` the browser
// returns). Without WebGL the map shows a short message instead of throwing.
"use client";

import {
  AttributionControl,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
} from "maplibre-gl";
import type {
  GeoJSONSource,
  LngLatBoundsLike,
  MapGeoJSONFeature,
  MapMouseEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { NEW_YORK } from "@/lib/home/near";
import { WIDE } from "@/lib/home/wide";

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
  /** Show the bounds of the features; read when the map is made. */
  fit?: boolean;
  onSelect?: (id: number) => void;
  fullScreen?: boolean;
  opening?: { center: [number, number]; zoom: number };
  padding?: MapPadding;
  onView?: (view: MapView) => void;
  camera?: MapCamera;
  /** Where the visitor is. */
  here?: [number, number];
  /** Make the chosen cafe stand out; read when the map is made. */
  focusSelected?: boolean;
}

export interface MapBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** The covered part of the map, in px from each side. */
export interface MapPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** What the uncovered part of the map shows. */
export interface MapView {
  bounds: MapBox;
  zoom: number;
  /** The part of `bounds` under the folded credit's button, if it is folded. */
  hidden?: MapBox;
}

export type MapCamera = { key: string | number } & (
  { bounds: MapBox } | { center: [number, number]; zoom: number }
);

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

const NYC_BOUNDS: LngLatBoundsLike = [
  [NEW_YORK.west, NEW_YORK.south],
  [NEW_YORK.east, NEW_YORK.north],
];

/** Street level: the closest a fit goes. */
const STREET_ZOOM = 15;

/** The room left around what is fitted, in px. */
const FIT_MARGIN = 40;

const FIT_OPTIONS = { padding: FIT_MARGIN, maxZoom: STREET_ZOOM };

const NO_PADDING: MapPadding = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The covered part plus a margin, which shrinks where little is uncovered, so
 * that a fit into a thin strip still works.
 */
function fitInsets(container: HTMLElement, covered: MapPadding): MapPadding {
  const margin = (room: number) => Math.max(0, Math.min(FIT_MARGIN, room / 4));
  const { top, right, bottom, left } = covered;
  const x = margin(container.clientWidth - left - right);
  const y = margin(container.clientHeight - top - bottom);
  return { top: top + y, right: right + x, bottom: bottom + y, left: left + x };
}

/** Fit options that keep out of the covered part, if anything is uncovered. */
function fitOptions(container: HTMLElement, covered: MapPadding) {
  const { top, right, bottom, left } = covered;
  const none = top + right + bottom + left === 0;
  const full =
    left + right >= container.clientWidth ||
    top + bottom >= container.clientHeight;
  if (none || full) return FIT_OPTIONS;
  return { padding: fitInsets(container, covered), maxZoom: STREET_ZOOM };
}

/**
 * From the middle of the map to the middle of its uncovered part. Given with a
 * move, instead of MapLibre's `padding`, which would stay on the map.
 */
function uncoveredOffset({
  top,
  right,
  bottom,
  left,
}: MapPadding): [number, number] {
  return [(left - right) / 2, (top - bottom) / 2];
}

function moveCamera(
  map: MapLibreMap,
  camera: MapCamera,
  covered: MapPadding,
): void {
  if (!("bounds" in camera)) {
    const { center, zoom } = camera;
    map.easeTo({ center, zoom, offset: uncoveredOffset(covered) });
    return;
  }
  const { west, south, east, north } = camera.bounds;
  // The centre it answers already allows for the padding.
  const fit = map.cameraForBounds(
    [
      [west, south],
      [east, north],
    ],
    {
      padding: fitInsets(map.getContainer(), covered),
      maxZoom: STREET_ZOOM,
      bearing: map.getBearing(),
    },
  );
  if (fit !== undefined) map.easeTo({ center: fit.center, zoom: fit.zoom });
}

/** The box around the four corners of a rectangle of the screen. */
function boxBetween(
  map: MapLibreMap,
  [left, top]: [number, number],
  [right, bottom]: [number, number],
): MapBox {
  const corners = [
    map.unproject([left, top]),
    map.unproject([right, top]),
    map.unproject([left, bottom]),
    map.unproject([right, bottom]),
  ];
  const lngs = corners.map(({ lng }) => lng);
  const lats = corners.map(({ lat }) => lat);
  return {
    west: Math.min(...lngs),
    south: Math.min(...lats),
    east: Math.max(...lngs),
    north: Math.max(...lats),
  };
}

/**
 * The box of the uncovered part, the zoom, and with a folded credit the box
 * under its button.
 */
function uncoveredView(
  map: MapLibreMap,
  covered: MapPadding,
  folded: boolean,
): MapView {
  const { clientWidth, clientHeight } = map.getContainer();
  const left = Math.min(covered.left, clientWidth);
  const top = Math.min(covered.top, clientHeight);
  const right = Math.max(left, clientWidth - covered.right);
  const bottom = Math.max(top, clientHeight - covered.bottom);
  const view: MapView = {
    bounds: boxBetween(map, [left, top], [right, bottom]),
    zoom: map.getZoom(),
  };
  if (folded) {
    const x = clientWidth - covered.right - CREDIT_GAP;
    const y = clientHeight - covered.bottom - CREDIT_GAP;
    view.hidden = boxBetween(
      map,
      [x - CREDIT_BUTTON, y - CREDIT_BUTTON],
      [x, y],
    );
  }
  return view;
}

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
 * Credit shown in our own attribution control. Both styles' tilejson
 * also credits OpenStreetMap, so the credit may appear twice; that is
 * intended, so the required OSM credit never depends on the remote style.
 */
const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> ' +
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>';

const CREDIT_OPTIONS = { compact: false, customAttribution: ATTRIBUTION };

// The folded credit, from MapLibre's CSS: a button this size, this far from the
// bottom right of the uncovered part.
const CREDIT_BUTTON = 24;
const CREDIT_GAP = 10;

/** Below the desktop width the full screen map's credit is folded. */
function watchWidth(changed: () => void): () => void {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
}
// Absent outside a browser (tests): the credit is then shown in full.
const isNarrow = () => window.matchMedia?.(WIDE).matches === false;

const SOURCE = "public-cafes";
const CLUSTERS = "public-cafes-clusters";
const CLUSTER_COUNT = "public-cafes-cluster-count";
const POINTS = "public-cafes-points";
const SELECTED = "public-cafes-selected";
/** The source of the selected cafe alone, never clustered. */
const CHOSEN = "public-cafes-chosen";
const PIN = "public-cafes-pin";
const SELECTED_PIN = "public-cafes-selected-pin";
/** `focusSelected`: the other cafes' image, the ring, and the name's source. */
const DOT = "public-cafes-dot";
const RING = "public-cafes-ring";
const NAME = "public-cafes-name";

/** How far from a pin's middle a tap still opens it: 44px across. */
const TAP_REACH = 22;

/** The cup of the b-home mockup, around the middle of a pin. */
const CUP =
  "M-4.5-3h7.5v3.5a3.75 3.75 0 0 1-7.5 0ZM3-2h1.2a2 2 0 0 1 0 4H2.6M-4.5 6.5h8";

/** Sizes in px on the map; `fill`, `ring` and `cup` are token names. */
interface PinStyle {
  size: number;
  radius: number;
  line: number;
  /** 0: a centre dot instead of the cup. */
  cupScale: number;
  fill: string;
  ring: string;
  cup: string;
}

/** 28px across. */
const CAFE_PIN: PinStyle = {
  size: 30,
  radius: 12.75,
  line: 2.5,
  cupScale: 1,
  fill: "--card",
  ring: "--primary",
  cup: "--primary",
};

/** 36px across. */
const CHOSEN_PIN: PinStyle = {
  size: 38,
  radius: 16.5,
  line: 3,
  cupScale: 1.3,
  fill: "--primary",
  ring: "--card",
  cup: "--primary-foreground",
};

/** 18.5px across, as the other cafes of the b-cafe mockup. */
const DOT_PIN: PinStyle = {
  ...CAFE_PIN,
  size: 20,
  radius: 8,
  cupScale: 0,
};

type Filter = NonNullable<Parameters<MapLibreMap["setFilter"]>[1]>;

const CLUSTERED: Filter = ["has", "point_count"];
const UNCLUSTERED: Filter = ["!", ["has", "point_count"]];

/** The selected cafe alone, or nothing when it is not among the features. */
function chosenData(
  { features }: PublicMapGeoJson,
  id: number | null,
): PublicMapGeoJson {
  return {
    type: "FeatureCollection",
    features: features.filter(({ properties }) => properties.id === id),
  };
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

/** Paints a pin, sharp on this screen. Throws where that cannot be done. */
function paintPin(style: PinStyle, ratio: number): ImageData {
  const paintOf = (name: string): string => {
    const value = token(name);
    const rgba = value === "" ? null : toRgba(value);
    if (!rgba) throw new Error(`No colour in ${name}`);
    return rgba;
  };
  const [fill, ring, cup] = [style.fill, style.ring, style.cup].map(paintOf);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = style.size * ratio;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("No 2D canvas");
  context.scale(ratio, ratio);
  context.translate(style.size / 2, style.size / 2);
  context.beginPath();
  context.arc(0, 0, style.radius, 0, 2 * Math.PI);
  context.fillStyle = fill!;
  context.fill();
  context.lineWidth = style.line;
  context.strokeStyle = ring!;
  context.stroke();
  if (style.cupScale === 0) {
    context.beginPath();
    context.arc(0, 0, 3, 0, 2 * Math.PI);
    context.fillStyle = cup!;
    context.fill();
  } else {
    context.scale(style.cupScale, style.cupScale);
    context.lineWidth = 1.9;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = cup!;
    context.stroke(new Path2D(CUP));
  }
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** Gives the style a pin image; false when it cannot be made or added. */
function addPin(map: MapLibreMap, name: string, style: PinStyle): boolean {
  const pixelRatio = Math.max(1, Math.ceil(window.devicePixelRatio || 1));
  try {
    map.addImage(name, paintPin(style, pixelRatio), { pixelRatio });
    return true;
  } catch {
    return false;
  }
}

/** A pin drawn whatever else is there, hiding no label and no cluster count. */
function pinLayout(image: string) {
  return {
    "icon-image": image,
    "icon-allow-overlap": true,
    "icon-ignore-placement": true,
  };
}

/** The feature whose place is nearest to the point, at most `reach` px away. */
function nearest(
  map: MapLibreMap,
  features: MapGeoJSONFeature[],
  { x, y }: { x: number; y: number },
  reach = Infinity,
): MapGeoJSONFeature | undefined {
  const away = ({ geometry }: MapGeoJSONFeature): number => {
    if (geometry.type !== "Point") return 0;
    const at = map.project(geometry.coordinates as [number, number]);
    return Math.hypot(at.x - x, at.y - y);
  };
  return features
    .map((feature) => ({ feature, distance: away(feature) }))
    .filter(({ distance }) => distance <= reach)
    .sort((one, other) => one.distance - other.distance)[0]?.feature;
}

/**
 * The "you are here" dot: smaller than a pin, with a halo and no cup, so that
 * its shape tells it from a pin and a cluster. A tap goes through to the map.
 */
function hereDot(): HTMLElement {
  const dot = document.createElement("div");
  dot.className =
    "pointer-events-none size-5 rounded-full border-3 border-card bg-foreground outline-8 outline-foreground/20";
  dot.setAttribute("role", "img");
  dot.setAttribute("aria-label", "Your location");
  return dot;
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
  if (addPin(map, PIN, CAFE_PIN)) {
    map.addLayer({
      id: POINTS,
      type: "symbol",
      source: SOURCE,
      filter: UNCLUSTERED,
      layout: pinLayout(PIN),
    });
  } else {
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
  }
}

/** The selected cafe's own source and layer, above all the others. */
function addChosenLayer(map: MapLibreMap, data: PublicMapGeoJson): void {
  map.addSource(CHOSEN, { type: "geojson", data });
  if (addPin(map, SELECTED_PIN, CHOSEN_PIN)) {
    map.addLayer({
      id: SELECTED,
      type: "symbol",
      source: CHOSEN,
      layout: pinLayout(SELECTED_PIN),
    });
  } else {
    map.addLayer({
      id: SELECTED,
      type: "circle",
      source: CHOSEN,
      paint: {
        ...colour("circle-color", "--primary"),
        ...colour("circle-stroke-color", "--card"),
        "circle-stroke-width": 3,
        "circle-radius": 10,
      },
    });
  }
}

/**
 * `focusSelected`: a ring under all of our cafes' layers, and the name over
 * them; a count is never dropped for it. Also the dot image.
 */
function addFocusLayers(map: MapLibreMap, data: PublicMapGeoJson): void {
  addPin(map, DOT, DOT_PIN);
  // Else the name would push out the count of a cluster.
  map.setLayoutProperty(CLUSTER_COUNT, "text-allow-overlap", true);
  map.addLayer(
    {
      id: RING,
      type: "circle",
      source: CHOSEN,
      paint: {
        ...colour("circle-color", "--primary"),
        "circle-opacity": 0.2,
        "circle-radius": 34,
      },
    },
    CLUSTERS,
  );
  map.addSource(NAME, { type: "geojson", data });
  map.addLayer({
    id: NAME,
    type: "symbol",
    source: NAME,
    layout: {
      "text-field": ["get", "name"],
      "text-font": GLYPH_FONT,
      "text-size": 14,
      "text-anchor": "top",
      // In ems: just under the pin.
      "text-offset": [0, 1.6],
      "text-max-width": 12,
      // Placed first, so a label of the map under it gives way.
      "text-allow-overlap": true,
    },
    paint: {
      ...colour("text-color", "--foreground"),
      ...colour("text-halo-color", "--card"),
      "text-halo-width": 2,
    },
  });
}

/**
 * Puts the chosen cafe in its source. With `focusSelected` (there is a name
 * source) also its name, and the other cafes turn into dots while it is shown.
 * The plain circles, where no image can be made, are small already.
 */
function showChosen(
  map: MapLibreMap,
  data: PublicMapGeoJson,
  id: number | null,
): void {
  const chosen = chosenData(data, id);
  map.getSource<GeoJSONSource>(CHOSEN)?.setData(chosen);
  const name = map.getSource<GeoJSONSource>(NAME);
  if (name === undefined) return;
  name.setData(chosen);
  if (map.getLayer(POINTS)?.type !== "symbol" || !map.hasImage(DOT)) return;
  const image = chosen.features.length > 0 ? DOT : PIN;
  map.setLayoutProperty(POINTS, "icon-image", image);
}

export function PublicMap({
  geojson,
  selectedId,
  onSelectHref,
  fit,
  onSelect,
  fullScreen = false,
  opening,
  padding = NO_PADDING,
  onView,
  camera,
  here,
  focusSelected = false,
}: PublicMapProps) {
  const router = useRouter();
  const mapRef = useRef<MapLibreMap | null>(null);
  const creditRef = useRef<HTMLDivElement>(null);
  const loadedRef = useRef(false);
  const geojsonRef = useRef(geojson);
  const selectedRef = useRef(selectedId);
  const hrefRef = useRef(onSelectHref);
  const routerRef = useRef(router);
  const fitRef = useRef(fit);
  const fittedRef = useRef("");
  const onSelectRef = useRef(onSelect);
  const [noWebGl, setNoWebGl] = useState(false);
  const [full] = useState(fullScreen);
  const [focus] = useState(focusSelected);
  const narrow = useSyncExternalStore(watchWidth, isNarrow, () => false);
  const folded = full && narrow;
  const foldedRef = useRef(folded);
  const openingRef = useRef(opening);
  const { top, right, bottom, left } = padding;
  const paddingRef = useRef<MapPadding>({ top, right, bottom, left });
  const onViewRef = useRef(onView);
  const readyRef = useRef(false);
  const movedRef = useRef<{ map: MapLibreMap; key: MapCamera["key"] }>(null);
  /** A glide is being ended for the next camera request. */
  const stoppingRef = useRef(false);

  const reportView = useCallback(() => {
    const map = mapRef.current;
    if (map === null || !readyRef.current || map.isMoving()) return;
    if (stoppingRef.current) return;
    onViewRef.current?.(
      uncoveredView(map, paddingRef.current, foldedRef.current),
    );
  }, []);

  useEffect(() => {
    hrefRef.current = onSelectHref;
    routerRef.current = router;
    onSelectRef.current = onSelect;
    onViewRef.current = onView;
  }, [onSelectHref, router, onSelect, onView]);

  // Create the map once, when its container mounts (a ref callback with a
  // cleanup, so a missing WebGL can be shown without a state update inside an
  // effect).
  const attachMap = useCallback(
    (container: HTMLDivElement | null) => {
      if (container === null) return;
      setWorkerUrl(WORKER_URL);
      const start = openingRef.current;
      // Absent outside a browser (tests): the map is then light and stays so.
      const darkTheme = window.matchMedia?.("(prefers-color-scheme: dark)");
      let map: MapLibreMap;
      fittedRef.current = placesKey(geojsonRef.current);
      try {
        map = new MapLibreMap({
          container,
          style: styleUrl(darkTheme?.matches ?? false),
          // Not both: MapLibre would use `bounds` instead of the center.
          ...(start !== undefined
            ? { center: start.center, zoom: start.zoom }
            : fitRef.current
              ? {
                  bounds: featureBounds(geojsonRef.current),
                  fitBoundsOptions: fitOptions(container, paddingRef.current),
                }
              : { bounds: NYC_BOUNDS }),
          // With `fit` or `fullScreen` the effect below places the credit.
          attributionControl: fitRef.current || full ? false : CREDIT_OPTIONS,
          // A turned or tilted map puts places that are off screen inside the
          // box of the uncovered part (task 505).
          ...(full ? { dragRotate: false, touchPitch: false } : {}),
        });
      } catch {
        // No WebGL (MapLibre throws while creating its context): show a note
        // instead of letting the page fall into the error boundary.
        setNoWebGl(true);
        return;
      }
      mapRef.current = map;
      if (full) {
        // Pinch zoom and the arrow keys stay.
        map.touchZoomRotate.disableRotation();
        map.keyboard.disableRotation();
      }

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
        const data = geojsonRef.current;
        const chosen = chosenData(data, selectedRef.current);
        addChosenLayer(map, chosen);
        if (focus) {
          addFocusLayers(map, chosen);
          showChosen(map, data, selectedRef.current);
        }
        loadedRef.current = true;
      });
      map.on("load", () => {
        readyRef.current = true;
        reportView();
      });
      // Also after a zoom: every zoom is a move too.
      map.on("moveend", reportView);

      const openCafe = (feature: MapGeoJSONFeature) => {
        const id = Number(feature.properties?.id);
        if (!Number.isInteger(id) || id <= 0) return;
        if (onSelectRef.current !== undefined) {
          onSelectRef.current(id);
          return;
        }
        routerRef.current.push(hrefRef.current(id), { scroll: false });
      };

      const openCluster = (
        { properties, geometry }: MapGeoJSONFeature,
        lngLat: MapMouseEvent["lngLat"],
      ) => {
        const clusterId = Number(properties?.cluster_id);
        if (!Number.isFinite(clusterId)) return;
        const center =
          geometry.type === "Point"
            ? (geometry.coordinates as [number, number])
            : lngLat;
        const source = map.getSource<GeoJSONSource>(SOURCE);
        if (source === undefined) return;
        void source
          .getClusterExpansionZoom(clusterId)
          .then((zoom: number) => {
            const offset = uncoveredOffset(paddingRef.current);
            map.easeTo({ center, zoom, offset });
          })
          .catch(() => undefined);
      };

      // One listener for the whole map, so that one tap does one thing.
      map.on("click", ({ point, lngLat }: MapMouseEvent) => {
        const { x, y } = point;
        /** What the layers draw at the point, or within `reach` px of it. */
        const find = (ids: string[], reach = 0) => {
          const layers = ids.filter((id) => map.getLayer(id) !== undefined);
          if (layers.length === 0) return [];
          return map.queryRenderedFeatures(
            reach === 0
              ? point
              : [
                  [x - reach, y - reach],
                  [x + reach, y + reach],
                ],
            { layers },
          );
        };
        const pin = find([SELECTED])[0] ?? nearest(map, find([POINTS]), point);
        if (pin !== undefined) return openCafe(pin);
        const [cluster] = find([CLUSTERS]);
        if (cluster !== undefined) return openCluster(cluster, lngLat);
        const around = find([SELECTED, POINTS], TAP_REACH);
        const near = nearest(map, around, point, TAP_REACH);
        if (near !== undefined) openCafe(near);
      });

      for (const layer of [CLUSTERS, POINTS, SELECTED]) {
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
        readyRef.current = false;
        mapRef.current = null;
        map.remove();
      };
    },
    [full, focus, reportView],
  );

  // Before the effects that move the map, so they use the padding of now.
  useEffect(() => {
    const old = paddingRef.current;
    if (
      old.top === top &&
      old.right === right &&
      old.bottom === bottom &&
      old.left === left
    ) {
      return;
    }
    paddingRef.current = { top, right, bottom, left };
    // A move that comes with it says the new box when it has arrived.
    const moved = movedRef.current;
    const next = camera !== undefined && moved?.key !== camera.key;
    if (!next) reportView();
  }, [top, right, bottom, left, camera, reportView]);

  // MapLibre's own control, so it still lists what the style's sources ask for.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || creditRef.current === null) return;
    const credit = new AttributionControl({
      ...CREDIT_OPTIONS,
      compact: folded,
    });
    const element = credit.onAdd(map);
    creditRef.current.append(element);
    // MapLibre starts a compact credit open.
    if (folded) {
      element.classList.remove("maplibregl-compact-show");
      element.removeAttribute("open");
    }
    foldedRef.current = folded;
    reportView();
    return () => credit.onRemove();
  }, [folded, reportView]);

  // New features (e.g. the show-all toggle) replace the source's data.
  useEffect(() => {
    geojsonRef.current = geojson;
    const map = mapRef.current;
    if (map === null) return;
    // The camera can move before the style has loaded; the data cannot.
    if (
      fitRef.current &&
      openingRef.current === undefined &&
      placesKey(geojson) !== fittedRef.current
    ) {
      fittedRef.current = placesKey(geojson);
      const options = fitOptions(map.getContainer(), paddingRef.current);
      map.fitBounds(featureBounds(geojson), options);
    }
    if (!loadedRef.current) return;
    map.getSource<GeoJSONSource>(SOURCE)?.setData(geojson);
    showChosen(map, geojson, selectedRef.current);
  }, [geojson]);

  // Move the highlight to the selected cafe.
  useEffect(() => {
    selectedRef.current = selectedId;
    const map = mapRef.current;
    if (map === null || !loadedRef.current) return;
    showChosen(map, geojsonRef.current, selectedId);
  }, [selectedId]);

  // One move for each new key, on each map (StrictMode makes a second one).
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || camera === undefined) return;
    const moved = movedRef.current;
    if (moved?.map === map && moved.key === camera.key) return;
    movedRef.current = { map, key: camera.key };
    if (map.isMoving()) {
      stoppingRef.current = true;
      map.stop();
      stoppingRef.current = false;
    }
    moveCamera(map, camera, paddingRef.current);
  }, [camera]);

  const [hereLng, hereLat] = here ?? [];
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || hereLng === undefined || hereLat === undefined) return;
    const marker = new Marker({ element: hereDot() })
      .setLngLat([hereLng, hereLat])
      .addTo(map);
    return () => {
      marker.remove();
    };
  }, [hereLng, hereLat]);

  return (
    <div
      className={
        full ? "relative h-full w-full" : "flex h-full min-h-80 flex-col gap-2"
      }
    >
      <div
        ref={attachMap}
        // MapLibre's own CSS is light only: it draws the credit half-white with
        // dark links. It takes the tokens, so they can be read in either theme.
        className={`w-full overflow-hidden [&_.maplibregl-ctrl-attrib]:bg-background! [&_.maplibregl-ctrl-attrib]:text-muted-foreground [&_.maplibregl-ctrl-attrib_a]:text-muted-foreground! ${full ? "h-full" : "min-h-80 flex-1 rounded-lg border border-border"}`}
      >
        {noWebGl ? (
          <p
            role="status"
            className="p-4 text-sm text-muted-foreground"
            // Clear of a search bar or panel.
            style={full ? { marginTop: top, marginLeft: left } : undefined}
          >
            {NO_WEBGL_MESSAGE}
          </p>
        ) : null}
      </div>
      {(fit || full) && !noWebGl ? (
        <div
          ref={creditRef}
          style={full ? { bottom, left, right } : undefined}
          className={`text-xs text-muted-foreground [&_a]:text-muted-foreground! ${
            full
              ? `pointer-events-none absolute flex justify-end [&_.maplibregl-ctrl-attrib]:pointer-events-auto [&_.maplibregl-ctrl-attrib]:bg-background! ${
                  folded
                    ? // Opened, it is at most two lines, ours first, so that it
                      // stays under the chips on a short phone; the rest
                      // scrolls. The button stays put, and its black "i" shows
                      // in the dark theme.
                      "[&_.maplibregl-ctrl-attrib]:text-muted-foreground! [&_.maplibregl-ctrl-attrib-inner]:max-h-8 [&_.maplibregl-ctrl-attrib-inner]:overflow-y-auto [&_.maplibregl-ctrl-attrib-button]:top-auto! [&_.maplibregl-ctrl-attrib-button]:bottom-0! dark:[&_.maplibregl-ctrl-attrib-button]:invert"
                    : "[&_.maplibregl-ctrl-attrib]:px-2! [&_.maplibregl-ctrl-attrib]:py-0.5!"
                }`
              : "[&_.maplibregl-ctrl-attrib]:bg-transparent! [&_.maplibregl-ctrl-attrib]:p-0!"
          }`}
        />
      ) : null}
      {full ? null : (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {cafeCountNote(geojson.features.length)}
        </p>
      )}
    </div>
  );
}
