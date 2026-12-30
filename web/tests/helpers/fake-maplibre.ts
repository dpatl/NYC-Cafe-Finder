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

const CAMERA_METHODS = ["easeTo", "flyTo", "jumpTo", "zoomTo", "fitBounds"];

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
    this.keepLayer(layer);
    return this;
  }

  private keepLayer(layer: LayerSpec): void {
    this.layers.push(layer);
    if (layer.filter !== undefined) this.filters.set(layer.id, layer.filter);
    this.paint.set(layer.id, { ...(layer.paint ?? {}) });
    this.layout.set(layer.id, { ...(layer.layout ?? {}) });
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
    return 10;
  }

  getCenter(): { lng: number; lat: number } {
    return { lng: -73.98, lat: 40.73 };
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

  /** Every camera move (easeTo, flyTo, jumpTo, zoomTo, fitBounds) in order. */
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
  reset(): void {
    fake.MapCtor.mockClear();
    fake.AttributionControlCtor.mockClear();
    fake.setWorkerUrl.mockClear();
    fake.constructorError = null;
    fake.maps.length = 0;
  },
};

class FakeAttributionControl {
  options: unknown;
  constructor(options?: unknown) {
    this.options = options;
    fake.AttributionControlCtor(options);
  }
  /** The credit element, with the custom credit as MapLibre draws it. */
  onAdd(): HTMLElement {
    const element = document.createElement("div");
    element.className = "maplibregl-ctrl-attrib";
    const { customAttribution } = (this.options ?? {}) as {
      customAttribution?: string;
    };
    element.innerHTML = customAttribution ?? "";
    return element;
  }
  onRemove(): void {}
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

const named = {
  Map: FakeMap,
  AttributionControl: FakeAttributionControl,
  NavigationControl: FakeControl,
  GeolocateControl: FakeControl,
  ScaleControl: FakeControl,
  FullscreenControl: FakeControl,
  LngLatBounds: FakeLngLatBounds,
  Popup: FakePopup,
  Marker: FakePopup,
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
