// A fake of `maplibre-gl` for the map component tests (task 173). jsdom has
// no WebGL, so the real library cannot run here. The fake records what the
// component asks the map to do (sources, layers, filters, paint, feature
// state, camera moves, controls, event handlers) and lets a test fire events
// the way the real map does: `style.load`, then `load`, then `idle`, and
// clicks either on a layer (`map.on("click", layerId, fn)`) or on the whole
// map (`map.on("click", fn)` + `queryRenderedFeatures`).
//
// It does not decide how the component is written: it offers the module as a
// default export and as named exports, both callback and promise forms of
// `getClusterExpansionZoom`, and treats any method it does not know as a
// recorded no-op.
//
// `setStyle` (task 411) follows maplibre-gl 6.22.0. The new style is asked for
// and only the last request counts: an earlier one that has not arrived never
// does, so it fires nothing. Until it arrives the old style, with our source
// and layers, stays. Then all that is not in the new style goes, ours too, and
// `style.load` fires (`load` only once in a map's life). With `diff: false`, or
// when MapLibre cannot turn one style into the other (`dropOldStyle`), the old
// style goes first, and until the new one is there adding to it throws. Tests
// say when a style arrives: `loadMap` for the first, `arriveStyle` for others.
// Not modelled: on the real default (diff) path, after three or more quick
// changes an earlier request can still arrive last. The component passes
// `diff: false`, which avoids that.
//
// The camera (task 451) is a flat Web Mercator one with a size, centre, zoom,
// bearing and padding, after `ui/camera.ts` of 6.22.0:
// - `padding` given to `jumpTo`, `easeTo`, `flyTo` or `setPadding` stays on the
//   map and moves its centre point; `fitBounds` adds its own padding to that
//   for one move only, and does not move when nothing is left to fit into.
// - `setPadding`, `setCenter` and `setZoom` are jumps: they end a glide.
// - A glide waits for the test: `stepGlide` draws a frame, `endGlide` the last.
//   Without a duration, or with reduced motion (unless `essential`), a move is
//   over at once. A new move first ends the old one, with its `moveend`.
// - A zoom fires both `zoomend` and `moveend`.
// Pitch, terrain, limits of the world and `around` are not modelled.
//
// What a hand can do (task 505): the handlers of 6.22.0 that turn, tilt, pan or
// zoom are there, switched on or off by the map's options and by their own
// methods; `byHand` says which gestures then work. It turns nothing itself: see
// `real-maplibre.ts` for the real handlers.
//
// Images (task 456) belong to the style and go with it. As in 6.22.0, a second
// image of one name and a value that is no image are `error` events, and data
// of the wrong length throws.
import { act } from "@testing-library/react";
import { vi } from "vitest";

export type Listener = (event: Record<string, unknown>) => unknown;

interface Handler {
  event: string;
  layer: string | null;
  fn: Listener;
  once: boolean;
}

export interface LayerSpec {
  id: string;
  type?: string;
  source?: string;
  filter?: unknown;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SourceSpec {
  type?: string;
  data?: unknown;
  cluster?: boolean;
  [key: string]: unknown;
}

interface StyleJson {
  version: number;
  sources: Record<string, SourceSpec>;
  layers: LayerSpec[];
}

interface StyleRequest {
  url: unknown;
  transformStyle?: (previous: StyleJson, next: StyleJson) => StyleJson;
}

/** An image given to `addImage`. */
export interface StyleImage {
  width: number;
  height: number;
  data: ArrayLike<number>;
  pixelRatio: number;
}

export interface Call {
  method: string;
  args: unknown[];
}

/** The zoom the fake answers for any cluster's expansion. */
export const CLUSTER_EXPANSION_ZOOM = 14.5;

export class FakeSource {
  spec: SourceSpec;
  data: unknown;
  expansionRequests: unknown[] = [];

  constructor(spec: SourceSpec) {
    this.spec = spec;
    this.data = spec.data;
  }

  setData(data: unknown): this {
    this.data = data;
    return this;
  }

  getClusterExpansionZoom(
    clusterId: unknown,
    callback?: (error: unknown, zoom: number) => void,
  ): Promise<number> {
    this.expansionRequests.push(clusterId);
    if (typeof callback === "function") callback(null, CLUSTER_EXPANSION_ZOOM);
    return Promise.resolve(CLUSTER_EXPANSION_ZOOM);
  }

  getClusterLeaves(): Promise<unknown[]> {
    return Promise.resolve([]);
  }

  getClusterChildren(): Promise<unknown[]> {
    return Promise.resolve([]);
  }
}

const CAMERA_METHODS = [
  "easeTo",
  "flyTo",
  "jumpTo",
  "zoomTo",
  "fitBounds",
  "fitScreenCoordinates",
  "panBy",
  "panTo",
  "zoomIn",
  "zoomOut",
  "setCenter",
  "setZoom",
  "setPadding",
  "setBearing",
  "rotateTo",
];

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Xy {
  x: number;
  y: number;
}

interface CameraState {
  /** The centre in world units: 0 to 1, x to the east and y to the south. */
  center: Xy;
  zoom: number;
  bearing: number;
  padding: Insets;
}

type MoveOptions = Record<string, unknown>;

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

function insets(value: unknown): Insets {
  const all =
    typeof value === "number"
      ? { top: value, right: value, bottom: value, left: value }
      : { ...NO_INSETS, ...(value as Partial<Insets> | undefined) };
  for (const side of Object.values(all)) {
    if (!(side >= 0)) throw new Error("Invalid value for edge-insets");
  }
  return all;
}

function toWorld([lng, lat]: Corner): Xy {
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: (lng + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  };
}

function fromWorld({ x, y }: Xy): FakeLngLat {
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
  return new FakeLngLat(x * 360 - 180, lat);
}

/** A step on the ground (east, south) as a step on a map turned by `bearing`. */
function turned({ x, y }: Xy, bearing: number): Xy {
  const angle = (bearing * Math.PI) / 180;
  return {
    x: x * Math.cos(angle) + y * Math.sin(angle),
    y: -x * Math.sin(angle) + y * Math.cos(angle),
  };
}

function screenPoint(value: unknown): Xy {
  if (Array.isArray(value)) return { x: Number(value[0]), y: Number(value[1]) };
  return value as Xy;
}

/** The size of the world in px at a zoom. */
const worldPx = (zoom: number): number => 512 * 2 ** zoom;

const between = (from: number, to: number, t: number): number =>
  from + (to - from) * t;

function reducedMotion(): boolean {
  return (
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
  );
}

/** One of MapLibre's interaction handlers, on unless the option is `false`. */
class FakeHandler {
  #on: boolean;
  #rotates = true;
  constructor(option: unknown) {
    this.#on = option === undefined || Boolean(option);
  }
  enable(): void {
    this.#on = true;
  }
  disable(): void {
    this.#on = false;
  }
  isEnabled(): boolean {
    return this.#on;
  }
  isActive(): boolean {
    return false;
  }
  /** Only `keyboard` and `touchZoomRotate` have these two. */
  disableRotation(): void {
    this.#rotates = false;
  }
  enableRotation(): void {
    this.#rotates = true;
  }
  /** For tests. */
  canRotate(): boolean {
    return this.#on && this.#rotates;
  }
}

/** Keys the Proxy must not invent: they would make the map look like a promise or a React element. */
const NOT_METHODS = new Set(["then", "catch", "finally", "toJSON", "$$typeof"]);

export class FakeMap {
  options: Record<string, unknown>;
  container: HTMLElement;
  handlers: Handler[] = [];
  sources = new Map<string, FakeSource>();
  layers: LayerSpec[] = [];
  filters = new Map<string, unknown>();
  paint = new Map<string, Record<string, unknown>>();
  layout = new Map<string, Record<string, unknown>>();
  featureState = new Map<string, Record<string, unknown>>();
  images = new Map<string, StyleImage>();
  controls: unknown[] = [];
  calls: Call[] = [];
  styleLoaded = false;
  /** The style the map shows, once it has loaded. */
  shownStyle: unknown = null;
  /** The last `setStyle` that has not arrived. */
  requested: StyleRequest | null = null;
  loadFired = false;
  /** What MapLibre reports with an `error` event instead of throwing. */
  styleErrors: string[] = [];
  removed = false;
  canvas: HTMLCanvasElement;
  width = 0;
  height = 0;
  camera: CameraState = {
    center: toWorld([-73.98, 40.73]),
    zoom: 10,
    bearing: 0,
    padding: NO_INSETS,
  };
  /** The glide the map is in, waiting for `stepGlide` or `endGlide`. */
  glide: { from: CameraState; to: CameraState; zooming: boolean } | null = null;
  /** The user's hand is on the map. */
  gesture: { zooming: boolean } | null = null;
  dragPan: FakeHandler;
  dragRotate: FakeHandler;
  keyboard: FakeHandler;
  touchPitch: FakeHandler;
  touchZoomRotate: FakeHandler;
  private maxPitch: number;
  private waiting: string[] = [];
  private delivering = false;

  constructor(options: Record<string, unknown>) {
    this.options = options ?? {};
    const container = this.options.container;
    this.container =
      container instanceof HTMLElement
        ? container
        : typeof container === "string"
          ? (document.getElementById(container) ??
            document.createElement("div"))
          : document.createElement("div");
    this.canvas = document.createElement("canvas");
    const { interactive } = this.options;
    const handler = (name: string) =>
      new FakeHandler(interactive === false ? false : this.options[name]);
    this.dragPan = handler("dragPan");
    this.dragRotate = handler("dragRotate");
    this.keyboard = handler("keyboard");
    this.touchPitch = handler("touchPitch");
    this.touchZoomRotate = handler("touchZoomRotate");
    this.maxPitch = Number(this.options.maxPitch ?? 60);
    fake.MapCtor(options);
    if (fake.constructorError !== null) throw fake.constructorError;
    const proxy = new Proxy(this, {
      get(target, key, receiver) {
        if (typeof key !== "string" || key in target || NOT_METHODS.has(key)) {
          return Reflect.get(target, key, receiver) as unknown;
        }
        return (...args: unknown[]) => {
          target.calls.push({ method: key, args });
          return receiver as unknown;
        };
      },
    });
    this.readSize();
    if (this.options.center !== undefined) {
      this.camera.center = toWorld(corner(this.options.center));
    }
    if (this.options.zoom !== undefined) {
      this.camera.zoom = Number(this.options.zoom);
    }
    if (this.options.bearing !== undefined) {
      this.camera.bearing = Number(this.options.bearing);
    }
    if (this.options.bounds !== undefined && this.options.bounds !== null) {
      const fit = this.cameraForBounds(
        this.options.bounds,
        (this.options.fitBoundsOptions ?? {}) as MoveOptions,
      );
      if (fit !== undefined) this.camera = this.target(fit);
    }
    fake.maps.push(proxy);
    return proxy;
  }

  private record(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
  }

  // Events ---------------------------------------------------------------

  private addHandler(once: boolean, args: unknown[]): this | Promise<unknown> {
    const [event, second, third] = args;
    if (typeof second === "function") {
      this.handlers.push({
        event: String(event),
        layer: null,
        fn: second as Listener,
        once,
      });
      return this;
    }
    if (typeof third === "function") {
      const layers = Array.isArray(second) ? second : [second];
      for (const layer of layers) {
        this.handlers.push({
          event: String(event),
          layer: String(layer),
          fn: third as Listener,
          once,
        });
      }
      return this;
    }
    // `map.once("load")` with no listener returns a promise.
    return new Promise((resolve) => {
      this.handlers.push({
        event: String(event),
        layer: null,
        fn: resolve as Listener,
        once: true,
      });
    });
  }

  on(...args: unknown[]): this | Promise<unknown> {
    this.record("on", args);
    return this.addHandler(false, args);
  }

  once(...args: unknown[]): this | Promise<unknown> {
    this.record("once", args);
    return this.addHandler(true, args);
  }

  off(...args: unknown[]): this {
    this.record("off", args);
    const [event, second, third] = args;
    const fn = typeof second === "function" ? second : third;
    this.handlers = this.handlers.filter(
      (h) => !(h.event === event && h.fn === fn),
    );
    return this;
  }

  /** Calls the map-wide listeners for `event` (not the layer ones). */
  fire(event: string, data: Record<string, unknown> = {}): void {
    for (const handler of [...this.handlers]) {
      if (handler.event !== event || handler.layer !== null) continue;
      if (handler.once)
        this.handlers = this.handlers.filter((h) => h !== handler);
      handler.fn({ type: event, target: this, ...data });
    }
  }

  fireOnLayer(
    event: string,
    layer: string,
    data: Record<string, unknown>,
  ): void {
    for (const handler of [...this.handlers]) {
      if (handler.event !== event || handler.layer !== layer) continue;
      if (handler.once)
        this.handlers = this.handlers.filter((h) => h !== handler);
      handler.fn({ type: event, target: this, ...data });
    }
  }

  // Style ------------------------------------------------------------------

  setStyle(url: unknown, options: Record<string, unknown> = {}): this {
    this.record("setStyle", [url, options]);
    this.requested = {
      url,
      transformStyle: options.transformStyle as StyleRequest["transformStyle"],
    };
    if (options.diff === false) this.dropOldStyle();
    return this;
  }

  /** The style as JSON, with our source and layers as they are now. */
  getStyle(): StyleJson {
    return {
      version: 8,
      sources: Object.fromEntries(
        [...this.sources].map(([id, { spec, data }]) => [
          id,
          { ...spec, data },
        ]),
      ),
      layers: this.layers.map((layer) => ({
        ...layer,
        ...(this.filters.has(layer.id)
          ? { filter: this.filters.get(layer.id) }
          : {}),
        paint: { ...this.paint.get(layer.id) },
        layout: { ...this.layout.get(layer.id) },
      })),
    };
  }

  /** MapLibre rebuilds: the old style is gone, the new one not yet there. */
  dropOldStyle(): void {
    this.styleLoaded = false;
    this.sources.clear();
    this.images.clear();
    this.layers = [];
    for (const part of [
      this.filters,
      this.paint,
      this.layout,
      this.featureState,
    ]) {
      part.clear();
    }
  }

  /** The last requested style arrives; without one, or a map, nothing does. */
  installRequested(): void {
    const request = this.requested;
    if (request === null || this.removed) return;
    this.requested = null;
    const empty: StyleJson = { version: 8, sources: {}, layers: [] };
    const next = request.transformStyle?.(this.getStyle(), empty) ?? empty;
    this.dropOldStyle();
    this.styleLoaded = true;
    this.shownStyle = request.url;
    for (const [id, spec] of Object.entries(next.sources)) {
      this.sources.set(id, new FakeSource(spec));
    }
    for (const layer of next.layers) this.keepLayer(layer);
    this.fire("styledata");
    this.fire("style.load");
    if (!this.loadFired) {
      this.loadFired = true;
      this.fire("load");
    }
    this.fire("idle");
  }

  private checkLoaded(): void {
    if (!this.styleLoaded) throw new Error("Style is not done loading.");
  }

  /** False, with the error MapLibre reports, when there is no such layer. */
  private hasLayer(id: string): boolean {
    this.checkLoaded();
    if (this.getLayer(id) !== undefined) return true;
    this.styleErrors.push(`There is no layer "${id}".`);
    return false;
  }

  loaded(): boolean {
    return this.styleLoaded;
  }

  isStyleLoaded(): boolean {
    return this.styleLoaded;
  }

  // Sources and layers ---------------------------------------------------

  addSource(id: string, spec: SourceSpec): this {
    this.record("addSource", [id, spec]);
    this.checkLoaded();
    if (this.sources.has(id)) {
      throw new Error(`There is already a source with ID "${id}".`);
    }
    this.sources.set(id, new FakeSource(spec));
    return this;
  }

  getSource(id: string): FakeSource | undefined {
    return this.sources.get(id);
  }

  removeSource(id: string): this {
    this.record("removeSource", [id]);
    this.checkLoaded();
    this.sources.delete(id);
    return this;
  }

  addLayer(layer: LayerSpec, beforeId?: string): this {
    this.record("addLayer", [layer, beforeId]);
    this.checkLoaded();
    if (this.layers.some((l) => l.id === layer.id)) {
      throw new Error(
        `Layer with id "${layer.id}" already exists on this map.`,
      );
    }
    this.keepLayer(layer, beforeId);
    return this;
  }

  private keepLayer(layer: LayerSpec, beforeId?: string): void {
    const at = this.layers.findIndex(({ id }) => id === beforeId);
    this.layers.splice(at === -1 ? this.layers.length : at, 0, layer);
    if (layer.filter !== undefined) this.filters.set(layer.id, layer.filter);
    this.paint.set(layer.id, { ...(layer.paint ?? {}) });
    this.layout.set(layer.id, { ...(layer.layout ?? {}) });
  }

  /** Under `beforeId`, or without one on top. */
  moveLayer(id: string, beforeId?: string): this {
    this.record("moveLayer", [id, beforeId]);
    if (!this.hasLayer(id)) return this;
    const layer = this.getLayer(id)!;
    const rest = this.layers.filter((l) => l !== layer);
    const at = rest.findIndex((l) => l.id === beforeId);
    rest.splice(at === -1 ? rest.length : at, 0, layer);
    this.layers = rest;
    return this;
  }

  // Images ---------------------------------------------------------------

  addImage(
    id: string,
    image: Partial<StyleImage> | null | undefined,
    options: { pixelRatio?: number } = {},
  ): this {
    this.record("addImage", [id, image, options]);
    const { width, height, data } = image ?? {};
    if (width === undefined || height === undefined || data === undefined) {
      this.styleErrors.push("Invalid arguments to map.addImage().");
      return this;
    }
    if (data.length !== width * height * 4) {
      throw new RangeError("mismatched image size.");
    }
    if (this.images.has(id)) {
      this.styleErrors.push(`An image named "${id}" already exists.`);
      return this;
    }
    const { pixelRatio = 1 } = options;
    this.images.set(id, { width, height, data, pixelRatio });
    return this;
  }

  updateImage(id: string, image: Omit<StyleImage, "pixelRatio">): this {
    this.record("updateImage", [id, image]);
    const old = this.images.get(id);
    if (old === undefined) {
      this.styleErrors.push("The map has no image with that id.");
    } else if (old.width !== image.width || old.height !== image.height) {
      this.styleErrors.push("The updated image has another size.");
    } else {
      this.images.set(id, { ...old, data: image.data });
    }
    return this;
  }

  hasImage(id: string): boolean {
    return this.images.has(id);
  }

  getImage(id: string): StyleImage | undefined {
    return this.images.get(id);
  }

  listImages(): string[] {
    return [...this.images.keys()];
  }

  removeImage(id: string): void {
    this.record("removeImage", [id]);
    if (!this.images.delete(id)) {
      this.styleErrors.push(`An image named "${id}" does not exist.`);
    }
  }

  getLayer(id: string): LayerSpec | undefined {
    return this.layers.find((l) => l.id === id);
  }

  removeLayer(id: string): this {
    this.record("removeLayer", [id]);
    if (!this.hasLayer(id)) return this;
    this.layers = this.layers.filter((l) => l.id !== id);
    this.filters.delete(id);
    this.paint.delete(id);
    this.layout.delete(id);
    return this;
  }

  setFilter(id: string, filter: unknown): this {
    this.record("setFilter", [id, filter]);
    if (!this.hasLayer(id)) return this;
    this.filters.set(id, filter);
    return this;
  }

  getFilter(id: string): unknown {
    return this.filters.get(id);
  }

  setPaintProperty(id: string, name: string, value: unknown): this {
    this.record("setPaintProperty", [id, name, value]);
    if (!this.hasLayer(id)) return this;
    this.paint.set(id, { ...(this.paint.get(id) ?? {}), [name]: value });
    return this;
  }

  setLayoutProperty(id: string, name: string, value: unknown): this {
    this.record("setLayoutProperty", [id, name, value]);
    if (!this.hasLayer(id)) return this;
    this.layout.set(id, { ...(this.layout.get(id) ?? {}), [name]: value });
    return this;
  }

  setFeatureState(
    feature: { source?: string; id?: unknown },
    state: Record<string, unknown>,
  ): this {
    this.record("setFeatureState", [feature, state]);
    const key = String(feature.id);
    this.featureState.set(key, {
      ...(this.featureState.get(key) ?? {}),
      ...state,
    });
    return this;
  }

  removeFeatureState(
    feature: { source?: string; id?: unknown },
    key?: string,
  ): this {
    this.record("removeFeatureState", [feature, key]);
    if (feature.id === undefined) {
      this.featureState.clear();
    } else if (key === undefined) {
      this.featureState.delete(String(feature.id));
    } else {
      const state = { ...(this.featureState.get(String(feature.id)) ?? {}) };
      delete state[key];
      this.featureState.set(String(feature.id), state);
    }
    return this;
  }

  getFeatureState(feature: { id?: unknown }): Record<string, unknown> {
    return this.featureState.get(String(feature.id)) ?? {};
  }

  /** Features under the pointer: the one under the last simulated click. */
  pointerFeatures: Record<string, unknown>[] = [];

  queryRenderedFeatures(...args: unknown[]): Record<string, unknown>[] {
    this.record("queryRenderedFeatures", args);
    const options = args.find(
      (a): a is { layers?: unknown } =>
        a !== null &&
        typeof a === "object" &&
        !Array.isArray(a) &&
        "layers" in a,
    );
    const wanted = Array.isArray(options?.layers)
      ? (options.layers as unknown[]).map(String)
      : null;
    return this.pointerFeatures.flatMap((feature) => {
      const layer = layerFor(this, feature, wanted);
      return layer === null ? [] : [{ ...feature, layer: { id: layer } }];
    });
  }

  // Camera, controls, lifecycle -----------------------------------------

  getZoom(): number {
    return this.camera.zoom;
  }

  getBearing(): number {
    return this.camera.bearing;
  }

  getPitch(): number {
    return 0;
  }

  getMaxPitch(): number {
    return this.maxPitch;
  }

  setMaxPitch(degrees?: number | null): this {
    this.record("setMaxPitch", [degrees]);
    this.maxPitch = degrees ?? 60;
    return this;
  }

  /** For tests: the gestures that now turn, tilt, zoom or pan the map. */
  byHand() {
    const tilts = this.maxPitch > 0;
    const keys = this.keyboard.canRotate();
    const drag = this.dragRotate.isEnabled();
    return {
      turn: {
        "two-finger twist": this.touchZoomRotate.canRotate(),
        "right-drag": drag,
        "shift+left or right": keys,
      },
      tilt: {
        "two-finger push": this.touchPitch.isEnabled() && tilts,
        "right-drag up or down":
          drag && this.options.pitchWithRotate !== false && tilts,
        "shift+up or down": keys && tilts,
      },
      move: {
        pinch: this.touchZoomRotate.isEnabled(),
        drag: this.dragPan.isEnabled(),
        arrows: this.keyboard.isEnabled(),
      },
    };
  }

  getCenter(): FakeLngLat {
    return fromWorld(this.camera.center);
  }

  getPadding(): Insets {
    return { ...this.camera.padding };
  }

  /** The container's size, or MapLibre's 400 x 300 where it has none. */
  private readSize(): void {
    this.width = this.container.clientWidth || 400;
    this.height = this.container.clientHeight || 300;
    this.canvas.width = this.width * window.devicePixelRatio;
    this.canvas.height = this.height * window.devicePixelRatio;
  }

  /** The point of the screen the camera's centre is drawn at. */
  private centerPoint({ padding }: CameraState): Xy {
    const middle = (from: number, to: number, size: number): number =>
      Math.min(Math.max((from + size - to) / 2, 0), size);
    return {
      x: middle(padding.left, padding.right, this.width),
      y: middle(padding.top, padding.bottom, this.height),
    };
  }

  project(lngLat: unknown): Xy {
    const { center, zoom, bearing } = this.camera;
    const at = toWorld(corner(lngLat));
    const size = worldPx(zoom);
    const step = turned(
      { x: (at.x - center.x) * size, y: (at.y - center.y) * size },
      bearing,
    );
    const middle = this.centerPoint(this.camera);
    return { x: middle.x + step.x, y: middle.y + step.y };
  }

  unproject(point: unknown): FakeLngLat {
    const { x, y } = screenPoint(point);
    const { center, zoom, bearing } = this.camera;
    const middle = this.centerPoint(this.camera);
    const step = turned({ x: x - middle.x, y: y - middle.y }, -bearing);
    const size = worldPx(zoom);
    return fromWorld({
      x: center.x + step.x / size,
      y: center.y + step.y / size,
    });
  }

  /** The box around the whole canvas, padding or not. */
  getBounds(): FakeLngLatBounds {
    const { width, height } = this;
    const bounds = new FakeLngLatBounds();
    for (const x of [0, width]) {
      for (const y of [0, height]) bounds.extend(this.unproject([x, y]));
    }
    return bounds;
  }

  cameraForBounds(
    value: unknown,
    options: MoveOptions = {},
  ): MoveOptions | undefined {
    const box =
      value instanceof FakeLngLatBounds ? value : new FakeLngLatBounds(value);
    const own = insets(options.padding);
    const absolute = options.absolutePadding === true;
    const fit = absolute ? NO_INSETS : own;
    const kept = absolute ? own : this.camera.padding;
    const bearing = Number(options.bearing ?? 0);
    const [w, s] = box.sw!;
    const [e, n] = box.ne!;
    const corners = [
      [w, s],
      [w, n],
      [e, s],
      [e, n],
    ].map((one) => turned(toWorld(one as Corner), bearing));
    const xs = corners.map(({ x }) => x);
    const ys = corners.map(({ y }) => y);
    const wide = Math.max(...xs) - Math.min(...xs);
    const high = Math.max(...ys) - Math.min(...ys);
    const roomX = this.width - kept.left - kept.right - fit.left - fit.right;
    const roomY = this.height - kept.top - kept.bottom - fit.top - fit.bottom;
    // MapLibre warns and answers nothing.
    if (roomX < 0 || roomY < 0) return undefined;
    const zoom = Math.max(
      0,
      Math.min(
        Math.log2(Math.min(roomX / wide, roomY / high) / 512),
        Number(options.maxZoom ?? 22),
      ),
    );
    const size = worldPx(zoom);
    const offset = screenPoint(options.offset ?? [0, 0]);
    const middle = turned(
      {
        x:
          (Math.max(...xs) + Math.min(...xs)) / 2 -
          (offset.x + (fit.left - fit.right) / 2) / size,
        y:
          (Math.max(...ys) + Math.min(...ys)) / 2 -
          (offset.y + (fit.top - fit.bottom) / 2) / size,
      },
      -bearing,
    );
    return {
      center: fromWorld(middle),
      zoom,
      bearing,
      ...(absolute ? { padding: own } : {}),
    };
  }

  /** Where a move with these options ends. */
  private target(options: MoveOptions): CameraState {
    const { camera } = this;
    const next: CameraState = {
      center:
        options.center === undefined
          ? camera.center
          : toWorld(corner(options.center)),
      zoom: Math.min(Math.max(Number(options.zoom ?? camera.zoom), 0), 22),
      bearing: Number(options.bearing ?? camera.bearing),
      padding:
        options.padding === undefined || options.padding === null
          ? camera.padding
          : insets(options.padding),
    };
    if (options.offset !== undefined) {
      const { x, y } = screenPoint(options.offset);
      const step = turned({ x, y }, -next.bearing);
      const size = worldPx(next.zoom);
      next.center = {
        x: next.center.x - step.x / size,
        y: next.center.y - step.y / size,
      };
    }
    return next;
  }

  /** Fires in order; what a listener causes comes after what is waiting. */
  private emit(...events: string[]): void {
    this.waiting.push(...events);
    if (this.delivering) return;
    this.delivering = true;
    try {
      while (this.waiting.length > 0) this.fire(this.waiting.shift()!);
    } finally {
      this.waiting = [];
      this.delivering = false;
    }
  }

  isMoving(): boolean {
    return this.glide !== null || this.gesture !== null;
  }

  isZooming(): boolean {
    return this.glide?.zooming === true || this.gesture?.zooming === true;
  }

  /** Ends a glide where it is. */
  private interrupt(): void {
    if (this.glide === null) return;
    const { zooming } = this.glide;
    this.glide = null;
    this.emit(...(zooming ? ["zoomend"] : []), "moveend");
  }

  private jump(options: MoveOptions): void {
    this.interrupt();
    const next = this.target({ ...options, offset: undefined });
    const zooms = next.zoom !== this.camera.zoom;
    this.camera = next;
    this.emit(
      "movestart",
      "move",
      ...(zooms ? ["zoomstart", "zoom", "zoomend"] : []),
      "moveend",
    );
  }

  private move(options: MoveOptions, flies: boolean): void {
    this.interrupt();
    const to = this.target(options);
    const zooming = flies || to.zoom !== this.camera.zoom;
    this.glide = { from: this.camera, to, zooming };
    this.emit("movestart", ...(zooming ? ["zoomstart"] : []));
    const atOnce =
      options.animate === false ||
      options.duration === 0 ||
      (options.essential !== true && reducedMotion());
    if (atOnce) this.finish();
  }

  private frame(t: number): void {
    if (this.glide === null || this.removed) return;
    const { from, to, zooming } = this.glide;
    const side = (name: keyof Insets) =>
      between(from.padding[name], to.padding[name], t);
    this.camera =
      t === 1
        ? to
        : {
            center: {
              x: between(from.center.x, to.center.x, t),
              y: between(from.center.y, to.center.y, t),
            },
            zoom: between(from.zoom, to.zoom, t),
            bearing: between(from.bearing, to.bearing, t),
            padding: {
              top: side("top"),
              right: side("right"),
              bottom: side("bottom"),
              left: side("left"),
            },
          };
    this.emit("move", ...(zooming ? ["zoom"] : []));
  }

  private finish(): void {
    const { glide } = this;
    this.frame(1);
    // A listener may have started another move.
    if (this.glide === glide && !this.removed) this.interrupt();
  }

  /** For tests: a frame of the glide, `t` of the way (0 to 1). */
  drawGlide(t: number): void {
    if (t === 1) this.finish();
    else this.frame(t);
  }

  /** For tests: the user's hand moves the map to this camera, frame by frame. */
  startGesture(zooming: boolean): void {
    this.interrupt();
    this.gesture = { zooming };
    this.emit("movestart", ...(zooming ? ["zoomstart"] : []));
  }

  dragGesture(change: Partial<CameraState>): void {
    this.camera = { ...this.camera, ...change };
    this.emit("move", ...(this.gesture?.zooming ? ["zoom"] : []));
  }

  endGesture(): void {
    const zooming = this.gesture?.zooming;
    this.gesture = null;
    this.emit(...(zooming ? ["zoomend"] : []), "moveend");
  }

  jumpTo(options: MoveOptions): this {
    this.record("jumpTo", [options]);
    this.jump(options);
    return this;
  }

  easeTo(options: MoveOptions): this {
    this.record("easeTo", [options]);
    this.move(options, false);
    return this;
  }

  flyTo(options: MoveOptions): this {
    this.record("flyTo", [options]);
    this.move(options, true);
    return this;
  }

  fitBounds(bounds: unknown, options: MoveOptions = {}): this {
    this.record("fitBounds", [bounds, options]);
    const fit = this.cameraForBounds(bounds, options);
    if (fit === undefined) return this;
    const { padding, offset, ...rest } = options;
    void padding;
    void offset;
    this.move({ ...rest, ...fit }, options.linear !== true);
    return this;
  }

  setPadding(padding: unknown): this {
    this.record("setPadding", [padding]);
    this.jump({ padding });
    return this;
  }

  setCenter(center: unknown): this {
    this.record("setCenter", [center]);
    this.jump({ center });
    return this;
  }

  setZoom(zoom: unknown): this {
    this.record("setZoom", [zoom]);
    this.jump({ zoom });
    return this;
  }

  panTo(center: unknown, options: MoveOptions = {}): this {
    this.record("panTo", [center, options]);
    this.move({ ...options, center }, false);
    return this;
  }

  panBy(offset: unknown, options: MoveOptions = {}): this {
    this.record("panBy", [offset, options]);
    const { x, y } = screenPoint(offset);
    const center = this.getCenter();
    this.move({ ...options, center, offset: [-x, -y] }, false);
    return this;
  }

  zoomTo(zoom: unknown, options: MoveOptions = {}): this {
    this.record("zoomTo", [zoom, options]);
    this.move({ ...options, zoom }, false);
    return this;
  }

  stop(): this {
    this.record("stop", []);
    this.interrupt();
    return this;
  }

  /** The container has a new size: MapLibre keeps the centre and zoom. */
  resize(): this {
    this.record("resize", []);
    this.readSize();
    const moving = this.isMoving();
    if (moving) this.emit("resize");
    else this.emit("movestart", "move", "resize", "moveend");
    return this;
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  getCanvasContainer(): HTMLElement {
    return this.container;
  }

  getContainer(): HTMLElement {
    return this.container;
  }

  addControl(control: unknown, position?: string): this {
    this.record("addControl", [control, position]);
    this.controls.push(control);
    return this;
  }

  remove(): void {
    this.record("remove", []);
    this.removed = true;
  }

  /** Every call that moves the camera (`CAMERA_METHODS`), in order. */
  cameraCalls(): Call[] {
    return this.calls.filter((c) => CAMERA_METHODS.includes(c.method));
  }
}

/** True when a layer only draws clusters (its filter needs `point_count`). */
export function isClusterLayer(layer: LayerSpec): boolean {
  const filter = JSON.stringify(layer.filter ?? null);
  const needsCount =
    /\["has","point_count"\]/.test(filter) ||
    /\["has",\["literal","point_count"\]\]/.test(filter) ||
    /"point_count"/.test(filter);
  const negated = /"!"|"!has"/.test(filter);
  return needsCount && !negated;
}

/** The layer of ours that would draw `feature`, or null. */
function layerFor(
  map: FakeMap,
  feature: Record<string, unknown>,
  wanted: string[] | null,
): string | null {
  const props = (feature.properties ?? {}) as Record<string, unknown>;
  const isCluster = props.cluster === true || "point_count" in props;
  const candidates = map.layers.filter(
    (l) =>
      (wanted === null || wanted.includes(l.id)) &&
      typeof l.source === "string" &&
      map.sources.has(l.source) &&
      isClusterLayer(l) === isCluster,
  );
  return candidates[0]?.id ?? null;
}

export const fake = {
  MapCtor: vi.fn<(options: Record<string, unknown>) => void>(),
  AttributionControlCtor: vi.fn<(options?: unknown) => void>(),
  /** `setWorkerUrl(url)` calls, in order. */
  setWorkerUrl: vi.fn<(url: string) => void>(),
  /** When set, `new Map()` throws it (e.g. no WebGL), after recording the call. */
  constructorError: null as Error | null,
  maps: [] as FakeMap[],
  /** Every marker made, also those not on a map. */
  markers: [] as FakeMarker[],
  reset(): void {
    fake.MapCtor.mockClear();
    fake.AttributionControlCtor.mockClear();
    fake.setWorkerUrl.mockClear();
    fake.constructorError = null;
    fake.maps.length = 0;
    fake.markers.length = 0;
  },
};

export class FakeAttributionControl {
  options: unknown;
  constructor(options?: unknown) {
    this.options = options;
    fake.AttributionControlCtor(options);
  }
  /**
   * The credit element, with the custom credit as MapLibre draws it. Task 508:
   * in MapLibre's own parts, and folding as in 6.22.0. Up to 640px, or with
   * `compact: true`, it starts open and has a button that folds it; a drag of
   * the map folds it too. `compact: false` keeps all of it.
   */
  onAdd(map?: FakeMap): HTMLElement {
    const { customAttribution, compact } = (this.options ?? {}) as {
      customAttribution?: string;
      compact?: boolean;
    };
    const element = document.createElement("details");
    element.className = "maplibregl-ctrl maplibregl-ctrl-attrib";
    element.open = true;
    const button = document.createElement("summary");
    button.className = "maplibregl-ctrl-attrib-button";
    button.setAttribute("aria-label", "Toggle attribution");
    const words = document.createElement("div");
    words.className = "maplibregl-ctrl-attrib-inner";
    words.innerHTML = customAttribution ?? "";
    element.append(button, words);
    const { classList } = element;
    button.addEventListener("click", () => {
      if (!classList.contains("maplibregl-compact")) return;
      classList.toggle("maplibregl-compact-show");
    });
    const update = () => {
      const narrow = window.innerWidth <= 640;
      if (compact === false) return;
      if (!narrow && !compact) {
        classList.remove("maplibregl-compact", "maplibregl-compact-show");
      } else if (!classList.contains("maplibregl-compact")) {
        classList.add("maplibregl-compact", "maplibregl-compact-show");
      }
    };
    const fold = () => classList.remove("maplibregl-compact-show");
    update();
    map?.on("resize", update);
    map?.on("drag", fold);
    this.#remove = () => {
      element.remove();
      map?.off("resize", update);
      map?.off("drag", fold);
    };
    return element;
  }
  #remove = () => {};
  onRemove(): void {
    this.#remove();
  }
}

class FakeControl {
  options: unknown;
  constructor(options?: unknown) {
    this.options = options;
  }
  onAdd(): HTMLElement {
    return document.createElement("div");
  }
  onRemove(): void {}
}

type Corner = [lng: number, lat: number];

/** `[lng, lat]` of a pair, `{ lng, lat }` or `{ lon, lat }`; throws as MapLibre does. */
function corner(value: unknown): Corner {
  const point = value as { lng?: number; lon?: number; lat?: number };
  const [lng, lat] = Array.isArray(value)
    ? (value as number[])
    : [point.lng ?? point.lon, point.lat];
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat!) > 90) {
    throw new Error(`Invalid LngLat object: (${lng}, ${lat})`);
  }
  return [lng!, lat!];
}

class FakeLngLat {
  lng: number;
  lat: number;

  constructor(lng: number, lat: number) {
    [this.lng, this.lat] = corner([lng, lat]);
  }

  static convert(value: unknown): FakeLngLat {
    return new FakeLngLat(...corner(value));
  }

  toArray(): Corner {
    return [this.lng, this.lat];
  }
}

/** Grows like the real one (task 333), so tests can read the box it holds. */
class FakeLngLatBounds {
  sw?: Corner;
  ne?: Corner;

  constructor(sw?: unknown, ne?: unknown) {
    if (sw === undefined) return;
    const flat = sw as unknown[];
    const [first, second] =
      ne !== undefined
        ? [sw, ne]
        : flat.length === 4
          ? [flat.slice(0, 2), flat.slice(2)]
          : flat;
    this.sw = corner(first);
    this.ne = corner(second);
  }

  extend(value: unknown): this {
    const isBox =
      value instanceof FakeLngLatBounds ||
      (Array.isArray(value) && value.every(Array.isArray));
    const box =
      value instanceof FakeLngLatBounds ? [value.sw, value.ne] : value;
    const points = isBox ? (box as unknown[]) : [value];
    for (const point of points) {
      if (point === undefined) continue;
      const [lng, lat] = corner(point);
      const [w, s] = this.sw ?? [lng, lat];
      const [e, n] = this.ne ?? [lng, lat];
      this.sw = [Math.min(w, lng), Math.min(s, lat)];
      this.ne = [Math.max(e, lng), Math.max(n, lat)];
    }
    return this;
  }

  isEmpty(): boolean {
    return this.sw === undefined;
  }

  getWest(): number {
    return this.sw![0];
  }

  getSouth(): number {
    return this.sw![1];
  }

  getEast(): number {
    return this.ne![0];
  }

  getNorth(): number {
    return this.ne![1];
  }

  getSouthWest(): FakeLngLat {
    return new FakeLngLat(...this.sw!);
  }

  getNorthEast(): FakeLngLat {
    return new FakeLngLat(...this.ne!);
  }

  getNorthWest(): FakeLngLat {
    return new FakeLngLat(this.getWest(), this.getNorth());
  }

  getSouthEast(): FakeLngLat {
    return new FakeLngLat(this.getEast(), this.getSouth());
  }

  toArray(): (Corner | undefined)[] {
    return [this.sw, this.ne];
  }

  getCenter(): { lng: number; lat: number } {
    const [w, s] = this.sw!;
    const [e, n] = this.ne!;
    return { lng: (w + e) / 2, lat: (s + n) / 2 };
  }
}

class FakePopup {
  setLngLat(): this {
    return this;
  }
  setHTML(): this {
    return this;
  }
  setText(): this {
    return this;
  }
  addTo(): this {
    return this;
  }
  remove(): this {
    return this;
  }
}

/**
 * A marker (task 458): an HTML element the map keeps over a place. As in
 * 6.22.0 it is no part of the style, so a new style leaves it, and the element
 * goes into the map's container. Drawn nowhere: jsdom has no layout.
 */
export class FakeMarker {
  options: Record<string, unknown>;
  element: HTMLElement;
  place: Corner | null = null;
  map: FakeMap | null = null;

  constructor(options: Record<string, unknown> = {}) {
    this.options = options;
    const { element } = options;
    this.element =
      element instanceof HTMLElement ? element : document.createElement("div");
    this.element.classList.add("maplibregl-marker");
    fake.markers.push(this);
  }
  setLngLat(value: unknown): this {
    this.place = corner(value);
    return this;
  }
  getLngLat(): FakeLngLat | undefined {
    return this.place === null ? undefined : new FakeLngLat(...this.place);
  }
  getElement(): HTMLElement {
    return this.element;
  }
  addTo(map: FakeMap): this {
    this.remove();
    this.map = map;
    map.getCanvasContainer().append(this.element);
    return this;
  }
  remove(): this {
    this.map = null;
    this.element.remove();
    return this;
  }
  setOffset(): this {
    return this;
  }
  setPopup(): this {
    return this;
  }
}

const named = {
  Map: FakeMap,
  AttributionControl: FakeAttributionControl,
  NavigationControl: FakeControl,
  GeolocateControl: FakeControl,
  ScaleControl: FakeControl,
  FullscreenControl: FakeControl,
  LngLat: FakeLngLat,
  LngLatBounds: FakeLngLatBounds,
  Popup: FakePopup,
  Marker: FakeMarker,
  setRTLTextPlugin: () => undefined,
  setWorkerUrl: (url: string) => fake.setWorkerUrl(url),
  getWorkerUrl: () => fake.setWorkerUrl.mock.calls.at(-1)?.[0] ?? "",
  getRTLTextPluginStatus: () => "unavailable",
  supported: () => true,
};

/** What `vi.mock("maplibre-gl", ...)` returns: default and named exports. */
export const maplibreModule = { ...named, default: named };

// Helpers for tests ---------------------------------------------------------

/** The one map the component made; fails clearly if there is none. */
export function theMap(): FakeMap {
  const map = fake.maps.at(-1);
  if (map === undefined) throw new Error("The component did not create a map");
  return map;
}

/** Fires the real map's start-up events in their real order. */
export async function loadMap(map: FakeMap = theMap()): Promise<void> {
  await act(async () => {
    map.styleLoaded = true;
    map.shownStyle = map.options.style;
    map.loadFired = true;
    map.fire("styledata");
    map.fire("style.load");
    map.fire("load");
    map.fire("idle");
    await Promise.resolve();
  });
}

/** The style last given to `setStyle` arrives (nothing waits: no change). */
export async function arriveStyle(map: FakeMap = theMap()): Promise<void> {
  await act(async () => {
    map.installRequested();
    await Promise.resolve();
  });
}

/** Draws a frame of the glide, `t` of the way. Fails if the map is still. */
export async function stepGlide(t: number, map = theMap()): Promise<void> {
  if (map.glide === null) throw new Error("The map is not gliding");
  await act(async () => {
    map.drawGlide(t);
    await Promise.resolve();
  });
}

/** Lets a glide run to its end; a map that is still stays as it is. */
export async function endGlide(map: FakeMap = theMap()): Promise<void> {
  await act(async () => {
    if (map.glide !== null) map.drawGlide(1);
    await Promise.resolve();
  });
}

/** The clustered GeoJSON sources the component added. */
export function clusteredSources(map: FakeMap = theMap()): FakeSource[] {
  return [...map.sources.values()].filter(
    (s) => s.spec.type === "geojson" && s.spec.cluster === true,
  );
}

/** The single clustered source; fails clearly if there is not exactly one. */
export function theClusteredSource(map: FakeMap = theMap()): FakeSource {
  const sources = clusteredSources(map);
  const [source] = sources;
  if (sources.length !== 1 || source === undefined) {
    throw new Error(`Expected one clustered source, found ${sources.length}`);
  }
  return source;
}

/**
 * Simulates a click on `feature` as the real map would deliver it: to the
 * click listeners of the layer that draws it, and to map-wide click listeners
 * (which find it with `queryRenderedFeatures`).
 */
export async function clickFeature(
  feature: Record<string, unknown> | null,
  map: FakeMap = theMap(),
): Promise<void> {
  const coordinates = ((feature?.geometry as { coordinates?: number[] })
    ?.coordinates ?? [-73.98, 40.73]) as number[];
  const event = {
    point: { x: 100, y: 100 },
    lngLat: { lng: coordinates[0], lat: coordinates[1] },
    originalEvent: new MouseEvent("click"),
    preventDefault: () => undefined,
    defaultPrevented: false,
  };
  await act(async () => {
    map.pointerFeatures = feature === null ? [] : [feature];
    if (feature !== null) {
      const props = (feature.properties ?? {}) as Record<string, unknown>;
      const isCluster = props.cluster === true || "point_count" in props;
      const layerIds = map.layers
        .filter(
          (l) =>
            typeof l.source === "string" &&
            map.sources.has(l.source) &&
            isClusterLayer(l) === isCluster,
        )
        .map((l) => l.id);
      // A real click reaches one listener per layer under the pointer; the
      // feature is drawn by the first matching layer only.
      const hit = layerIds.find((id) =>
        map.handlers.some((h) => h.event === "click" && h.layer === id),
      );
      if (hit !== undefined) {
        map.fireOnLayer("click", hit, {
          ...event,
          features: [{ ...feature, layer: { id: hit } }],
        });
      }
    }
    map.fire("click", event);
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** True when the map's current filters, paint, layout or feature state single out `id`. */
export function isHighlighted(id: number, map: FakeMap = theMap()): boolean {
  const state = map.featureState.get(String(id));
  if (
    state !== undefined &&
    Object.values(state).some((v) => v === true || v === 1)
  ) {
    return true;
  }
  const token = new RegExp(`(?<![\\d.])"?${id}"?(?![\\d.])`);
  const exprs = [
    ...map.filters.values(),
    ...map.paint.values(),
    ...map.layout.values(),
  ];
  if (exprs.some((expr) => token.test(JSON.stringify(expr ?? null)))) {
    return true;
  }
  // A separate, unclustered source holding only the selected cafe.
  return [...map.sources.values()].some((source) => {
    if (source.spec.cluster === true) return false;
    const data = source.data as { features?: unknown[] } | null | undefined;
    return (data?.features ?? []).some(
      (f) =>
        (f as { properties?: { id?: unknown } }).properties?.id === id ||
        (f as { id?: unknown }).id === id,
    );
  });
}
